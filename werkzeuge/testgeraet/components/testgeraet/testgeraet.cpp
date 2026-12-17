#include "testgeraet.h"
#include "esphome/components/logger/logger.h"
#include <cstdarg>
#ifdef USE_ESP32_CRASH_HANDLER
#include "esphome/components/esp32/crash_handler.h"
#endif
#ifdef USE_ESP32
#include <esp_attr.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#endif

namespace esphome::testgeraet {

static const char *const TAG = "testgeraet";

#ifdef USE_ESP32
// Spur im RTC-Speicher (ohne Initialisierung, übersteht einen Neustart, nicht aber Stromlosigkeit):
// welcher Testplan gerade lief und – falls der Watchdog zuschlug – welche Prozesse auf den Kernen liefen
struct Spur {
  uint32_t magic;
  int16_t plan, schritt;
  uint32_t wdt;
  char kern[2][16];
};
static const uint32_t SPUR_MAGIC = 0x54475350, WDT_MAGIC = 0x57445431;
static RTC_NOINIT_ATTR Spur spur;

static const char *grund_text(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON: return "Strom eingeschaltet";
    case ESP_RST_EXT: return "Reset-Pin";
    case ESP_RST_SW: return "Software (Neustart, Update)";
    case ESP_RST_PANIC: return "Absturz (Panic)";
    case ESP_RST_INT_WDT: return "Watchdog (Interrupt)";
    case ESP_RST_TASK_WDT: return "Watchdog (Task)";
    case ESP_RST_WDT: return "Watchdog (sonstiger)";
    case ESP_RST_DEEPSLEEP: return "Tiefschlaf";
    case ESP_RST_BROWNOUT: return "Unterspannung (Brownout) – Stromversorgung prüfen";
    case ESP_RST_SDIO: return "SDIO";
    case ESP_RST_USB: return "USB-Reset";
    case ESP_RST_JTAG: return "JTAG";
    case ESP_RST_PWR_GLITCH: return "Spannungseinbruch – Stromversorgung prüfen";
    default: return "unbekannt";
  }
}
#endif

void Testgeraet::setup() {
  spur_pruefen_();
  absturz_lesen_();
  if (strom_pin_ != nullptr) {
    strom_pin_->setup();
    strom(true);                     // Prüfling nach dem Start immer mit Strom versorgen
  }
  protokoll(prot_);
  // Protokoll des Beobachters als CSV unter http://<testgerät>:8080/protokoll.csv (…?leeren löscht es)
  dtu_.extra = [this](int c, const char *req) -> bool {
    if (strncmp(req, "GET /zeitreise.csv", 18) == 0) {   // Zeitreise: Ablauf, letzte Prüfung, Rohdaten
      const std::string t = zr_csv_();
      dtu_.senden(c, "HTTP/1.1 200 OK\r\nContent-Type: text/csv; charset=utf-8\r\nContent-Disposition: attachment; "
                     "filename=\"testgeraet-zeitreise.csv\"\r\nContent-Length: " + std::to_string(t.size()) + "\r\nConnection: close\r\n\r\n");
      for (size_t i = 0; i < t.size(); i += 1400) dtu_.senden(c, t.substr(i, 1400));
      return true;
    }
    if (strncmp(req, "GET /protokoll.csv", 18) != 0) return false;
    if (strstr(req, "?leeren") != nullptr) { p_.log_leeren(); dtu_.senden(c, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok"); return true; }
    dtu_.senden(c, "HTTP/1.1 200 OK\r\nContent-Type: text/csv; charset=utf-8\r\n"
                   "Content-Disposition: attachment; filename=\"testgeraet-protokoll.csv\"\r\nConnection: close\r\n\r\n");
    p_.csv([&](const char *t) { dtu_.senden(c, t); });
    return true;
  };
  if (!dtu_.starten(dtu_port_)) ESP_LOGE(TAG, "OpenDTU-Simulator: Port %u nicht verfügbar", dtu_port_);
  if (!zeit_.starten(123)) ESP_LOGE(TAG, "Zeitserver: UDP-Port 123 nicht verfügbar");
  p_.starten();
}

void Testgeraet::dump_config() {
  ESP_LOGCONFIG(TAG, "Testgerät: OpenDTU-Simulator auf Port %u", dtu_port_);
  if (strom_pin_ != nullptr) LOG_PIN("  Strom-Pin: ", strom_pin_);
}

void Testgeraet::konfig_(uint32_t baud, uint8_t bits, bool gerade) {
  warte_.clear();   // halb gesendetes Telegramm verwerfen, sonst ginge der Rest mit der neuen Einstellung raus
  warte_pos_ = 0;
  auto *u = this->parent_;
  u->set_baud_rate(baud);
  u->set_data_bits(bits);
  u->set_parity(gerade ? uart::UART_CONFIG_PARITY_EVEN : uart::UART_CONFIG_PARITY_NONE);
  u->set_stop_bits(1);
#ifdef USE_ESP32
  u->load_settings(false);   // Baudrate/Parität sofort übernehmen
#endif
  baud_ = baud;
}

void Testgeraet::protokoll(int p) {
  prot_ = p;
  a_zust_ = A_RUHE;
  a_puffer_.clear();
  if (p == P_SML) konfig_(9600, 8, false);
  else if (p == P_D0_PUSH) konfig_(9600, 7, true);
  else konfig_(300, 7, true);
  naechste_ = 0;
}

// Telegramme gehen nicht in einem Stück an uart_write_bytes: Passt ein großes Telegramm nicht sofort in den
// Ringpuffer des Treibers, wartet der in einer Dauerschleife auf Platz und blockiert die Hauptschleife bis in den
// Watchdog (bei 9600 Baud ~1 ms pro Byte). Deshalb ein eigener Zwischenspeicher, aus dem ausgeben_() pro Durchlauf
// höchstens STUECK Byte weitergibt – und nur, wenn dafür reichlich Platz frei ist.
static const size_t STUECK = 256, RESERVE = 256;

bool Testgeraet::senden_(const uint8_t *d, size_t n) {
  if (warte_pos_ < warte_.size()) {
    ausgelassen_++;
    ESP_LOGW(TAG, "Vorheriges Telegramm noch nicht gesendet (%u Byte offen) – Telegramm ausgelassen (bisher %u)",
             (unsigned) (warte_.size() - warte_pos_), (unsigned) ausgelassen_);
    sende_bis_ = millis() + 200;   // kurz warten, dann neuer Versuch
    return false;
  }
  warte_.assign(d, d + n);
  warte_pos_ = 0;
  bytes_ += n;
  ausgeben_();
  // Sendedauer: 10 bzw. 11 Bit pro Zeichen (7E1/8N1 + Start/Stopp), dazu kurze Pause
  sende_bis_ = millis() + (uint32_t) ((uint64_t) n * 11000 / baud_) + 30;
  return true;
}

void Testgeraet::ausgeben_() {
  for (int runde = 0; runde < 2 && warte_pos_ < warte_.size(); runde++) {
    const size_t n = std::min(STUECK, warte_.size() - warte_pos_);
    if (this->parent_->available_for_write() < n + RESERVE) break;   // später weiter, nie warten
    write_array(warte_.data() + warte_pos_, n);
    warte_pos_ += n;
  }
  if (warte_pos_ >= warte_.size() && !warte_.empty()) { warte_.clear(); warte_pos_ = 0; }
}

int Testgeraet::waehle_modus_() {
  if (modus_ != MODUS_MIX) return modus_;
  std::discrete_distribution<int> mix(std::begin(tsim::MIX_GEWICHT), std::end(tsim::MIX_GEWICHT));
  return mix(rng_);
}

void Testgeraet::loop() {
  const uint32_t jetzt = millis();
  // Zeitserver: Automatik (jeden Durchgang ein Tag weiter) und Prüfling nach einem Sprung die Zeit neu holen lassen
  if (zt_auto_ && zeit_.modus == 2 && (zt_auto_naechste_ == 0 || (int32_t) (jetzt - zt_auto_naechste_) >= 0)) {
    zt_auto_naechste_ = jetzt + zt_auto_min_ * 60000;
    zeit_springen(tsim::S_MITTERNACHT);
  }
  if (zt_holen_ms_ && (int32_t) (jetzt - zt_holen_ms_) >= 0) {
    zt_holen_ms_ = 0;
    pruefling_post_("/button/Uhrzeit%20neu%20holen/press");
  }
  if (zr_aufr_ms_ && (int32_t) (jetzt - zr_aufr_ms_) >= 0) {
    zr_aufr_ms_ = 0;
    pruefling_post_("/button/Statistik%20l%C3%B6schen/press");
    zt_msg_ = "Aufräumen: Prüfling zurück auf echte Zeit, Statistik gelöscht";
  }
  zyklus_loop_(jetzt);
  plan_loop_(jetzt);
  // Werte laufen immer weiter, auch in der Pause – so springen die Zählerstände danach wie bei einem echten Zähler
  const uint32_t dt = zuletzt_ms_ ? jetzt - zuletzt_ms_ : 0;
  if (dt >= 200 || !zuletzt_ms_) {
    tsim::fortschreiben(w_, tsim::leistung(profil_, basis_w_, jetzt, rng_), dt, rng_);
    zuletzt_ms_ = jetzt;
  }
  ausgeben_();
  if (prot_ == P_D0_ABFRAGE) { d0_abfrage_loop_(jetzt); return; }
  while (available()) { uint8_t c; read_byte(&c); }   // nichts erwartet
  if (!z_an_ || modus_ == MODUS_PAUSE) return;
  if ((int32_t) (jetzt - naechste_) < 0 || (int32_t) (jetzt - sende_bis_) < 0) return;
  const int m = waehle_modus_();
  letzter_modus_ = m;
  bool ok;
  if (prot_ == P_SML) {
    tsim::Bytes b = tsim::sml_telegramm(m, w_, rng_);
    ok = senden_(b.data(), b.size());
  } else {
    std::string s = tsim::d0_push(m, w_, rng_);
    ok = senden_((const uint8_t *) s.data(), s.size());
  }
  if (!ok) return;                       // nicht gezählt, nächster Versuch nach kurzer Pause
  gesendet_[tsim::erwartung(m)]++;
  tele_++;
  naechste_ = jetzt + takt_ms_;
}

// Modus C nach IEC 62056-21: Prüfling fragt "/?!", wir antworten mit Kennung, nach Quittung auf 9600 Baud
// der Datenblock (ohne Quittung innerhalb 2,5 s: Datenblock mit 300 Baud)
void Testgeraet::d0_abfrage_loop_(uint32_t jetzt) {
  while (available()) {
    uint8_t c;
    read_byte(&c);
    c &= 0x7f;
    a_puffer_ += (char) c;
    if (a_puffer_.size() > 64) a_puffer_.erase(0, a_puffer_.size() - 64);
    if (a_zust_ == A_RUHE && a_puffer_.find("/?") != std::string::npos && a_puffer_.find("!\r\n") != std::string::npos) {
      a_puffer_.clear();
      a_anfragen_++;
      if (z_an_ && modus_ != MODUS_PAUSE) { a_zust_ = A_KENNUNG; a_zeit_ = jetzt + 200; }
    } else if (a_zust_ == A_WARTE_ACK && a_puffer_.size() >= 6) {
      size_t i = a_puffer_.find('\x06');
      if (i != std::string::npos && a_puffer_.size() >= i + 6) {
        const char z = a_puffer_[i + 2];
        a_puffer_.clear();
        a_zust_ = A_UMSCHALTEN;
        a_zeit_ = jetzt + 300;
        if (z != '5') a_zust_ = A_SENDEN;   // bleibt bei 300 Baud
      }
    }
  }
  switch (a_zust_) {
    case A_KENNUNG:
      if ((int32_t) (jetzt - a_zeit_) >= 0) {
        senden_((const uint8_t *) tsim::D0_KENNUNG, strlen(tsim::D0_KENNUNG));
        a_zust_ = A_WARTE_ACK;
        a_zeit_ = jetzt + 2500;
      }
      break;
    case A_WARTE_ACK:
      if ((int32_t) (jetzt - a_zeit_) >= 0) { a_zust_ = A_SENDEN; a_zeit_ = jetzt; }   // keine Quittung: 300 Baud
      break;
    case A_UMSCHALTEN:
      if ((int32_t) (jetzt - a_zeit_) >= 0) { konfig_(9600, 7, true); a_zust_ = A_SENDEN; a_zeit_ = jetzt + 50; }
      break;
    case A_SENDEN:
      if ((int32_t) (jetzt - a_zeit_) >= 0 && (int32_t) (jetzt - sende_bis_) >= 0) {
        const int m = waehle_modus_();
        letzter_modus_ = m;
        std::string s = tsim::d0_datenblock(m, w_, rng_);
        if (!senden_((const uint8_t *) s.data(), s.size())) { a_zust_ = A_ZURUECK; break; }
        gesendet_[m == tsim::M_GUT ? 0 : (m == tsim::M_CRC || m == tsim::M_OHNE_ENDE) ? 1 : 2]++;
        tele_++;
        a_zust_ = A_ZURUECK;
      }
      break;
    case A_ZURUECK:
      if ((int32_t) (jetzt - sende_bis_) >= 0) {
        if (baud_ != 300) konfig_(300, 7, true);
        a_zust_ = A_RUHE;
        a_puffer_.clear();
      }
      break;
    default:
      break;
  }
}

void Testgeraet::strom(bool an) {
  if (an && !strom_an_) p_.strom_wieder_an();
  if (!an && strom_an_) p_.strom_aus_gesetzt();
  p_.strom_aus = !an;
  strom_an_ = an;
  if (strom_pin_ != nullptr) strom_pin_->digital_write(an);
  ESP_LOGI(TAG, "Prüfling: Strom %s", an ? "an" : "aus");
}

void Testgeraet::zyklus_start(uint32_t n, uint32_t aus_s, uint32_t an_s) {
  zyk_soll_ = n;
  zyk_ist_ = 0;
  p_.zyk_null();
  zyk_aus_ms_ = aus_s * 1000;
  zyk_an_ms_ = an_s * 1000;
  strom(false);
  zyk_naechste_ = millis() + zyk_aus_ms_;
  ESP_LOGI(TAG, "Stromzyklen: %u × (%u s aus, %u s an)", (unsigned) n, (unsigned) aus_s, (unsigned) an_s);
}

void Testgeraet::zyklus_loop_(uint32_t jetzt) {
  if (zyk_soll_ == 0 || (int32_t) (jetzt - zyk_naechste_) < 0) return;
  if (!strom_an_) {
    strom(true);
    zyk_ist_++;
    zyk_naechste_ = jetzt + zyk_an_ms_;
  } else if (zyk_ist_ < zyk_soll_) {
    strom(false);
    zyk_naechste_ = jetzt + zyk_aus_ms_;
  } else {
    zyk_soll_ = 0;   // fertig, Strom bleibt an
    ESP_LOGI(TAG, "Stromzyklen fertig: %u", (unsigned) zyk_ist_);
  }
}

// ---------------------------------------------------------------- Testpläne
// Schritt: Name, Dauer (s), Zähler-Modus (-1 = unverändert), Belastung (-1 aus, sonst Profil), Art der Belastung,
// OpenDTU-Modus (-1 = unverändert), Rolle (0 normal, 1 Referenz, 2 Erholung, 3 Stromzyklen)
struct Schritt { const char *name; uint32_t dauer; int8_t zmodus, lprofil, lart; int16_t dtu; uint8_t rolle; uint8_t parallel; };
struct Plan { const char *name; const Schritt *s; uint8_t n; };
static const Schritt P_SCHNELL[] = {{"Referenz", 120, tsim::M_GUT, -1, 0, tsim::D_OK, 1, 0},
                                    {"Zähler-Fehler", 300, MODUS_MIX, -1, 0, -1, 0, 0},
                                    {"Belastung", 300, tsim::M_GUT, 1, 1, -1, 0, 6},
                                    {"Erholung", 180, tsim::M_GUT, -1, 0, -1, 2, 0}};
static const Schritt P_ZAEHLER[] = {{"Referenz", 60, tsim::M_GUT, -1, 0, -1, 1, 0},
                                    {"Zähler-Fehler", 480, MODUS_MIX, -1, 0, -1, 0, 0},
                                    {"Erholung", 60, tsim::M_GUT, -1, 0, -1, 2, 0}};
static const Schritt P_DTU[] = {{"Referenz", 60, tsim::M_GUT, -1, 0, tsim::D_OK, 1, 0},
                                {"OpenDTU-Fehler", 720, tsim::M_GUT, -1, 0, tsim::D_WECHSEL, 0, 0},
                                {"Erholung", 120, tsim::M_GUT, -1, 0, tsim::D_OK, 2, 0}};
static const Schritt P_LAST[] = {{"Referenz", 60, tsim::M_GUT, -1, 0, -1, 1, 0},
                                 {"Belastung steigend", 600, tsim::M_GUT, 1, 1, -1, 0, 8},
                                 {"Lastspitzen", 300, tsim::M_GUT, 2, 1, -1, 0, 8},
                                 {"Erholung", 240, tsim::M_GUT, -1, 0, -1, 2, 0}};
static const Schritt P_STROM[] = {{"Referenz", 60, tsim::M_GUT, -1, 0, -1, 1, 0},
                                  {"Stromzyklen", 0, tsim::M_GUT, -1, 0, -1, 3, 0},
                                  {"Erholung", 120, tsim::M_GUT, -1, 0, -1, 2, 0}};
static const Schritt P_NACHT[] = {{"Referenz", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 1, 0},
                                  {"Dauerlast", 43200, MODUS_MIX, 0, 0, tsim::D_ZUFALL, 0, 2},
                                  {"Erholung", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 2, 0}};
// kürzere Dauertests: gleicher Ablauf, Dauerlast 3 h bzw. 6 h
static const Schritt P_DAUER3[] = {{"Referenz", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 1, 0},
                                   {"Dauerlast", 10800, MODUS_MIX, 0, 0, tsim::D_ZUFALL, 0, 2},
                                   {"Erholung", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 2, 0}};
static const Schritt P_DAUER6[] = {{"Referenz", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 1, 0},
                                   {"Dauerlast", 21600, MODUS_MIX, 0, 0, tsim::D_ZUFALL, 0, 2},
                                   {"Erholung", 300, tsim::M_GUT, -1, 0, tsim::D_OK, 2, 0}};
static const Schritt P_ZEITREISE[] = {{"Zeitreise", 0, -1, -1, 0, -1, 9, 0}};
static const Plan PLAENE[] = {{"Schnelltest (15 min)", P_SCHNELL, 4}, {"Zähler-Fehler (10 min)", P_ZAEHLER, 3},
                              {"OpenDTU-Fehler (15 min)", P_DTU, 3}, {"Belastung (20 min)", P_LAST, 4},
                              {"Stromausfall (Zyklen)", P_STROM, 3}, {"Dauertest (12 h)", P_NACHT, 3},
                              {"Dauertest (3 h)", P_DAUER3, 3}, {"Dauertest (6 h)", P_DAUER6, 3},
                              // Zeitreise: eigener Ablauf in zeitreise_lauf.cpp (ab ZR_PLAN_ERSTER_)
                              {"Zeitreise kurz (25 min)", P_ZEITREISE, 1}, {"Zeitreise Kalender (50 min)", P_ZEITREISE, 1},
                              {"Zeitreise Überlauf (40 min)", P_ZEITREISE, 1}};   // neue Pläne hinten anfügen (Auswahl merkt sich die Nummer)
static const int PLAN_ANZAHL = sizeof(PLAENE) / sizeof(PLAENE[0]);
#ifndef TG_PLAN_TEILER
#define TG_PLAN_TEILER 1   // nur für Tests: Pläne im Zeitraffer (z. B. -DTG_PLAN_TEILER=60)
#endif

void Testgeraet::spur_pruefen_() {
#ifdef USE_ESP32
  const esp_reset_reason_t r = esp_reset_reason();
  start_grund_ = grund_text(r);
  std::string wdt;
  if (r == ESP_RST_TASK_WDT && spur.wdt == WDT_MAGIC) {
    spur.kern[0][15] = spur.kern[1][15] = 0;
    wdt = std::string(" · Watchdog: K0 ") + spur.kern[0] + ", K1 " + spur.kern[1];
    start_grund_ += wdt;
  }
  spur.wdt = 0;
  if (r != ESP_RST_POWERON && spur.magic == SPUR_MAGIC && spur.plan >= 0 && spur.plan < PLAN_ANZAHL &&
      spur.schritt >= 0 && spur.schritt < PLAENE[spur.plan].n) {
    char b[200];
    snprintf(b, sizeof(b), "NICHT BESTANDEN: Testplan „%s“ in Schritt %d „%s“ abgebrochen – Testgerät neu gestartet (Grund: %s)",
             PLAENE[spur.plan].name, spur.schritt + 1, PLAENE[spur.plan].s[spur.schritt].name, start_grund_.c_str());
    plan_ergebnis_ = b;
    plan_bestanden_ = false;
    ESP_LOGW(TAG, "%s", b);
  }
  spur.magic = 0;
  ESP_LOGI(TAG, "Start-Grund: %s", start_grund_.c_str());
#else
  start_grund_ = "Start";
#endif
}

// ESPHome hebt den Absturzbericht über den Neustart auf, gibt ihn aber nur einmal an einen Log-Client weiter.
// Hier wird er beim Start einmal ins Log geschrieben und dabei mitgelesen, damit er im Webinterface steht –
// der Bericht selbst bleibt für den ESPHome-Log-Client erhalten.
void Testgeraet::absturz_lesen_() {
#if defined(USE_ESP32_CRASH_HANDLER) && defined(USE_LOG_LISTENERS)
  if (!esp32::crash_handler_has_data() || logger::global_logger == nullptr) return;
  logger::global_logger->add_log_callback(this, [](void *self, uint8_t, const char *tag, const char *msg, size_t n) {
    auto *t = static_cast<Testgeraet *>(self);
    if (!t->absturz_sammeln_ || tag == nullptr || strcmp(tag, esp32::CRASH_LOG_TAG) != 0) return;
    std::string z(msg, n);
    // Farbcodes und Kopf "[E][esp32.crash:123]: " entfernen
    std::string r;
    for (size_t i = 0; i < z.size(); i++) {
      if (z[i] == '\033') { while (i < z.size() && z[i] != 'm') i++; continue; }
      r += z[i];
    }
    size_t k = r.find("]: ");
    if (k != std::string::npos) r.erase(0, k + 3);
    while (!r.empty() && (r.back() == '\n' || r.back() == '\r')) r.pop_back();
    if (t->absturz_.size() < 3000) t->absturz_ += r + "\n";
  });
  absturz_sammeln_ = true;
  esp32::crash_handler_log();
  absturz_sammeln_ = false;
  if (!absturz_.empty()) ESP_LOGW(TAG, "Absturzbericht des letzten Starts im Webinterface verfügbar");
#endif
}

void Testgeraet::spur_setzen_(bool aktiv) {
#ifdef USE_ESP32
  if (aktiv && plan_ >= 0) { spur.plan = (int16_t) plan_; spur.schritt = (int16_t) plan_schritt_nr_; spur.magic = SPUR_MAGIC; }
  else spur.magic = 0;
#endif
}


std::string Testgeraet::plan_name_(int nr) const { return nr >= 0 && nr < PLAN_ANZAHL ? PLAENE[nr].name : ""; }

void Testgeraet::plan_start(int nr) {
  if (nr < 0 || nr >= PLAN_ANZAHL) return;
  if (plan_ >= 0) plan_stop("abgebrochen (neuer Plan)");
  if (nr >= ZR_PLAN_ERSTER_) {   // Zeitreise
    plan_ = nr;
    plan_schritt_nr_ = 0;
    plan_ergebnis_.clear();
    plan_bestanden_ = false;
    p_.phase = 1;
    spur_setzen_(true);
    ESP_LOGI(TAG, "Testplan „%s“ gestartet", PLAENE[nr].name);
    zr_start_();
    return;
  }
  plan_ = nr;
  plan_start_s_ = p_.sekunden();
  plan_ref_von_ = plan_ref_bis_ = plan_erh_von_ = 0;
  plan_ergebnis_.clear();
  p_.zyk_null();
  ESP_LOGI(TAG, "Testplan „%s“ gestartet", PLAENE[nr].name);
  plan_schritt_(0);
}

void Testgeraet::plan_stop(const char *grund) {
  if (plan_ < 0) return;
  if (zr_plan_()) {
    zr_log_("Plan gestoppt: %s", grund);
    zr_ablauf_.clear();
    zr_mitt_ = 0;
    std::lock_guard<std::mutex> l(zr_m_);
    zr_ergebnis_text_ = grund;
    zr_stand_.clear();
  }
  p_.last_an = false;
  zyk_soll_ = 0;
  if (!strom_an_) strom(true);
  p_.phase = 0;
  if (plan_ergebnis_.empty()) plan_ergebnis_ = grund;
  plan_ = -1;
  spur_setzen_(false);
}

void Testgeraet::plan_schritt_(int i) {
  const Plan &pl = PLAENE[plan_];
  if (i >= pl.n) { plan_auswerten_(); plan_ = -1; p_.phase = 0; p_.last_an = false; spur_setzen_(false); return; }
  const Schritt &s = pl.s[i];
  plan_schritt_nr_ = i;
  p_.phase = i + 1;
  spur_setzen_(true);
  const uint32_t t = p_.sekunden();
  if (s.rolle == 1) plan_ref_von_ = t + 20 / TG_PLAN_TEILER;           // die ersten 20 s nicht werten (Einschwingen)
  if (i > 0 && pl.s[i - 1].rolle == 1) plan_ref_bis_ = t;
  if (s.rolle == 2) plan_erh_von_ = t + s.dauer / 2 / TG_PLAN_TEILER;  // Erholung: zweite Hälfte werten
  if (i == 0 || pl.s[i - 1].rolle == 1) { plan_gut_start_ = gesendet_[0]; plan_gut_von_s_ = t; }
  z_an_ = true;
  dtu_.an = true;
  if (s.zmodus >= 0) modus_ = s.zmodus;
  if (s.dtu >= 0) dtu_.modus = s.dtu;
  if (s.lprofil >= 0) {
    p_.profil = s.lprofil; p_.art = s.lart;
    if (s.parallel) p_.parallel = s.parallel;
    belastung(true, std::max<uint32_t>(s.dauer / TG_PLAN_TEILER, 3));
  } else p_.last_an = false;
  uint32_t dauer = s.dauer;
  if (s.rolle == 3) {   // Stromzyklen mit den eingestellten Werten
    zyklus_start(zyk_soll_cfg_, zyk_aus_cfg_, zyk_an_cfg_);
    dauer = zyk_soll_cfg_ * (zyk_aus_cfg_ + zyk_an_cfg_) + 30;
  }
  plan_schritt_ende_ = millis() + std::max<uint32_t>(dauer / TG_PLAN_TEILER, 3) * 1000;
  ESP_LOGI(TAG, "Testplan: Schritt %d „%s“ (%u s)", i + 1, s.name, (unsigned) dauer);
}

void Testgeraet::plan_loop_(uint32_t jetzt) {
  if (plan_ < 0) return;
  if (zr_plan_()) { zr_loop_(jetzt); return; }
  const Schritt &s = PLAENE[plan_].s[plan_schritt_nr_];
  if (s.rolle == 3 && zyk_soll_ != 0) return;   // warten, bis die Zyklen durch sind
  if ((int32_t) (jetzt - plan_schritt_ende_) >= 0) plan_schritt_(plan_schritt_nr_ + 1);
}

void Testgeraet::plan_auswerten_() {
  const Plan &pl = PLAENE[plan_];
  const uint32_t ende = p_.sekunden();
  const bool strom_plan = pl.s[1].rolle == 3;
  auto ges = p_.bilanz(plan_start_s_, ende), ref = p_.bilanz(plan_ref_von_, plan_ref_bis_), erh = p_.bilanz(plan_erh_von_, ende);
  std::string r;
  bool ok = true;
  char b[160];
  // 1) keine ungeplanten Neustarts
  if (!strom_plan && ges.neustarts) { ok = false; snprintf(b, sizeof(b), "✗ %u Neustart(s), Grund: %s · ", (unsigned) ges.neustarts, p_.grund().c_str()); r += b; }
  else if (!strom_plan) r += "✓ kein Neustart · ";
  // 2) Speicher erholt (Mittel Erholung gegen Mittel Referenz, Toleranz 10 % bzw. 15 kB; kleiner Prüfling mit unter
  //    60 kB frei, z. B. ESP8266: 25 % bzw. 4 kB – die 15 kB könnten dort nie fehlen)
  if (ref.n && erh.n) {
    const double d = ref.frei_mittel - erh.frei_mittel;
    const bool wenig = ref.frei_mittel < 60;
    if (wenig ? (d > 4 && d > ref.frei_mittel * 0.25) : (d > 15 && d > ref.frei_mittel * 0.1)) { ok = false; snprintf(b, sizeof(b), "✗ Speicher %.0f kB unter Referenz · ", d); }
    else snprintf(b, sizeof(b), "✓ Speicher erholt (%.0f/%.0f kB) · ", erh.frei_mittel, ref.frei_mittel);
    r += b;
  }
  // 3) Hauptschleife nie länger als 3 s blockiert
  if (ges.loop_max >= 3000) { ok = false; snprintf(b, sizeof(b), "✗ Loop bis %u ms · ", (unsigned) ges.loop_max); }
  else snprintf(b, sizeof(b), "✓ Loop max %u ms · ", (unsigned) ges.loop_max);
  r += b;
  // 4) Zählerauslesung: Telegramme am Prüfling passen zu den gesendeten (nur wenn der Prüfling sie meldet)
  if (!strom_plan && ges.tele_bis > ges.tele_von) {
    // empfangene Telegramme im selben Zeitfenster wie die gesendeten zählen (ohne Referenzphase)
    const auto tb = p_.bilanz(plan_gut_von_s_, ende);
    const int32_t soll = (int32_t) (gesendet_[0] - plan_gut_start_), ist = (int32_t) (tb.tele_bis - tb.tele_von);
    const int32_t tol = 3 + soll / 100 + (int32_t) (p_.beob_takt_s * 1000 / std::max<uint32_t>(takt_ms_, 50)) * 2;
    if (std::abs(ist - soll) > tol) { ok = false; snprintf(b, sizeof(b), "✗ Telegramme %d statt %d · ", (int) ist, (int) soll); }
    else snprintf(b, sizeof(b), "✓ Telegramme %d (gesendet %d) · ", (int) ist, (int) soll);
    r += b;
  }
  // 5) Stromzyklen: jedes Mal wieder hochgekommen, Zählerstand nicht rückwärts
  if (strom_plan) {
    if (p_.zyk_fehler) ok = false;
    snprintf(b, sizeof(b), "%s Zyklen %u ok, %u Fehler, Hochlauf max %.1f s · ", p_.zyk_fehler ? "✗" : "✓", (unsigned) p_.zyk_ok,
             (unsigned) p_.zyk_fehler, p_.boot_ms_max / 1000.0);
    r += b;
  }
  if (ges.weg > 2 && !strom_plan) { snprintf(b, sizeof(b), "· %u× keine Antwort", (unsigned) ges.weg); r += b; }
  plan_bestanden_ = ok;
  plan_ergebnis_ = std::string(ok ? "BESTANDEN: " : "NICHT BESTANDEN: ") + r;
  ESP_LOGI(TAG, "Testplan „%s“: %s", pl.name, plan_ergebnis_.c_str());
}

static void js_esc(std::string &o, const std::string &t) {
  for (char c : t) {
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if (c == '\n') o += "\\n";
    else if ((unsigned char) c >= 0x20) o += c;
  }
}

int64_t Testgeraet::zeit_springen(int art) {
  if (!tsim::ZeitServer::echt_gueltig()) { zt_msg_ = "Uhr des Testgeräts noch nicht gestellt (kein Internet?)"; return 0; }
  static const char *const N[] = {"vor Mitternacht", "vor Monatsende", "vor Jahresende", "vor Sommerzeit", "vor Winterzeit"};
  const int64_t ziel = tsim::sprung_ziel(zeit_.modus == 2 ? zeit_.jetzt() : tsim::ZeitServer::echt(), art);
  zeit_springen_auf(ziel, N[art < 0 || art > 4 ? 0 : art]);
  return ziel;
}

void Testgeraet::zeit_springen_auf(int64_t ziel, const char *was) {
  if (!tsim::ZeitServer::echt_gueltig()) { zt_msg_ = "Uhr des Testgeräts noch nicht gestellt (kein Internet?)"; return; }
  const int64_t vorher = zeit_.modus == 2 ? zeit_.jetzt() : tsim::ZeitServer::echt();
  zeit_.modus = 2;
  // Übersprungene Zeit wie ein echter Haushalt nachzählen: Zählerstände und PV-Gesamtertrag (rückwärts: nichts)
  const tsim::Tagesenergie e = tsim::energie_zwischen(vorher, ziel);
  w_.bezug_wh += e.bezug * 1000;
  w_.einsp_wh += e.einsp * 1000;
  dtu_.gesamt_kwh += e.pv;
  zeit_.versatz_s = ziel - tsim::ZeitServer::echt();
  zt_spruenge_++;
  zt_holen_ms_ = millis() + 1500;
  char b[200];
  snprintf(b, sizeof(b), "Sprung %s: %.1f Tage weiter, nachgezählt Bezug %.1f / Einsp. %.1f / PV %.1f kWh", was,
           (ziel - vorher) / 86400.0, e.bezug, e.einsp, e.pv);
  zt_msg_ = b;
  ESP_LOGI(TAG, "Zeitserver: %s", b);
}

void Testgeraet::zeit_echt() {
  zeit_.versatz_s = 0;
  zt_auto_ = false;
  zt_holen_ms_ = millis() + 1500;
  zt_msg_ = "Testzeit = echte Zeit. Am Prüfling danach „Statistik löschen“ (Einträge mit Datum in der Zukunft).";
}

void Testgeraet::pruefling_zeitserver(const std::string &wert) {
  pruefling_post_("/text/Zeitserver/set?value=" + wert);
  zt_msg_ = wert.empty() ? "Prüfling: Zeitserver zurück auf Standard" : "Prüfling: Zeitserver = " + wert;
}

void Testgeraet::pruefling_post_(const std::string &pfad) {
  struct Auftrag { tsim::Ziel z; std::string pfad; };
  auto *a = new Auftrag{p_.ziel(), pfad};
  if (a->z.host.empty()) { delete a; zt_msg_ = "Prüfling-Adresse fehlt"; return; }
  pthread_attr_t at;
  pthread_attr_init(&at);
  pthread_attr_setstacksize(&at, 6144);
  pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED);
  pthread_t t;
  if (pthread_create(&t, &at, [](void *p) -> void * {
        auto *a = static_cast<Auftrag *>(p);
        tsim::Antwort r = tsim::anfrage(a->z, "POST", a->pfad);
        ESP_LOGI(TAG, "Prüfling %s → %d", a->pfad.c_str(), r.code);
        delete a;
        return nullptr;
      }, a) != 0) delete a;
  pthread_attr_destroy(&at);
}

std::string Testgeraet::status_json() {
  static const char *PROT[] = {"sml", "d0_push", "d0_abfrage"};
  static const char *AZ[] = {"ruhe", "kennung", "warte_ack", "umschalten", "senden", "zurueck"};
  const uint32_t jetzt = millis();
  char b[700];
  std::string o;
  o.reserve(1400);
  snprintf(b, sizeof(b),
           "{\"z\":{\"an\":%d,\"prot\":\"%s\",\"modus\":%d,\"letzt\":\"%s\",\"takt\":%u,\"baud\":%u,\"p\":%.0f,"
           "\"bez\":%.3f,\"ein\":%.3f,\"gut\":%u,\"feh\":%u,\"still\":%u,\"tele\":%u,\"bytes\":%u,\"ausgel\":%u,\"abfr\":%u,\"az\":\"%s\"},"
           "\"d\":{\"an\":%d,\"modus\":\"%s\",\"letzt\":\"%s\",\"anfr\":%u,\"w\":%d,\"port\":%u},"
           "\"s\":{\"an\":%d,\"trotz\":%d,\"soll\":%u,\"ist\":%u,\"rest\":%d,\"pin\":%d,\"ok\":%u,\"feh\":%u,\"boot\":%u,\"bootmax\":%u,\"msg\":\"",
           z_an_, PROT[prot_], modus_, letzter_modus_ >= 0 ? tsim::modus_name(letzter_modus_) : "", (unsigned) takt_ms_, (unsigned) baud_, w_.p,
           w_.bezug_wh / 1000, w_.einsp_wh / 1000, (unsigned) gesendet_[0], (unsigned) gesendet_[1], (unsigned) gesendet_[2], (unsigned) tele_, (unsigned) bytes_, (unsigned) ausgelassen_, (unsigned) a_anfragen_,
           AZ[a_zust_], (bool) dtu_.an, tsim::dtu_name(dtu_.modus), dtu_.letzter >= 0 ? tsim::dtu_name(dtu_.letzter) : "",
           (unsigned) dtu_.anfragen, (int) dtu_.leistung_w, (unsigned) dtu_port_, strom_an_, (bool) p_.trotz_aus, (unsigned) zyk_soll_, (unsigned) zyk_ist_,
           zyk_soll_ ? (int) ((int32_t) (zyk_naechste_ - jetzt) / 1000) : 0, strom_pin_ != nullptr, (unsigned) p_.zyk_ok,
           (unsigned) p_.zyk_fehler, (unsigned) p_.boot_ms_letzt, (unsigned) p_.boot_ms_max);
  o += b;
  js_esc(o, p_.zyk_meldung());
  const tsim::Ziel z = p_.ziel();
  const double bez = p_.bezug;
  snprintf(b, sizeof(b),
           "\"},\"p\":{\"adr\":\"%s:%u\",\"auth\":%d,\"ok\":%d,\"lz\":%u,\"ms\":%u,\"frei\":%u,\"min\":%u,\"block\":%u,\"loop\":%u,"
           "\"chip\":%.1f,\"tele\":%u,\"feh\":%u,\"bez\":%.3f,\"ns\":%u,\"weg\":%u,\"log\":%u,\"klein\":%d,\"grund\":\"",
           z.host.c_str(), z.port, !z.user.empty(), (bool) p_.erreichbar, (unsigned) p_.laufzeit, (unsigned) p_.antwort_ms,
           (unsigned) p_.frei_kb, (unsigned) p_.min_kb, (unsigned) p_.block_kb, (unsigned) p_.loop_ms,
           p_.chip_x10 == -32768 ? -1.0 : p_.chip_x10 / 10.0, (unsigned) p_.telegramme, (unsigned) p_.fehler, std::isnan(bez) ? -1.0 : bez,
           (unsigned) p_.neustarts_erkannt, (unsigned) p_.ohne_antwort, (unsigned) p_.log_anzahl(), (bool) p_.klein);
  o += b;
  js_esc(o, p_.grund());
  const uint32_t lt = p_.last_an ? (tsim::jetzt_ms() - p_.last_start_ms) / 1000 : 0;
  int plan_schritt = 0, plan_von = 0, plan_rest = 0;
  std::string plan_sname;
  if (zr_plan_()) {   // Zeitreise: Aktionen statt Schritte, Rest geschätzt
    plan_schritt = (int) zr_i_ + 1; plan_von = (int) zr_ablauf_.size(); plan_sname = zr_aktion_text_(); plan_rest = zr_rest_s_();
  } else if (plan_ >= 0) {
    plan_schritt = plan_schritt_nr_ + 1; plan_von = PLAENE[plan_].n; plan_sname = PLAENE[plan_].s[plan_schritt_nr_].name;
    plan_rest = (int) ((int32_t) (plan_schritt_ende_ - jetzt) / 1000);
  }
  snprintf(b, sizeof(b),
           "\"},\"l\":{\"an\":%d,\"t\":%u,\"dauer\":%u,\"par\":%d,\"art\":%d,\"profil\":%d,\"norm\":%u,\"ok\":%u,\"weg\":%u,\"f5\":%u,\"fies\":%u},"
           "\"plan\":{\"nr\":%d,\"name\":\"%s\",\"schritt\":%d,\"von\":%d,\"sname\":\"%s\",\"rest\":%d,\"ok\":%d,\"erg\":\"",
           (bool) p_.last_an, (unsigned) lt, (unsigned) p_.last_dauer_s, (int) p_.parallel, (int) p_.art, (int) p_.profil, (unsigned) p_.n_norm,
           (unsigned) p_.n_ok, (unsigned) p_.n_weg, (unsigned) p_.n_5xx, (unsigned) p_.n_fies, plan_,
           plan_ >= 0 ? PLAENE[plan_].name : "", plan_schritt, plan_von, plan_sname.c_str(), plan_rest, plan_bestanden_);
  o += b;
  js_esc(o, plan_ergebnis_);
  {
    const int64_t zj = zeit_.jetzt();
    const struct tm lt = tsim::lokal(zj);
    snprintf(b, sizeof(b),
             "\"},\"zt\":{\"m\":%d,\"ok\":%d,\"lauf\":%d,\"jetzt\":\"%02d.%02d.%04d %02d:%02d:%02d\",\"vs\":%lld,\"auto\":%d,\"amin\":%u,"
             "\"rest\":%d,\"n\":%u,\"spr\":%u,\"msg\":\"",
             (int) zeit_.modus, tsim::ZeitServer::echt_gueltig(), zeit_.laeuft(), lt.tm_mday, lt.tm_mon + 1, lt.tm_year + 1900,
             lt.tm_hour, lt.tm_min, lt.tm_sec, (long long) (zeit_.modus == 2 ? zeit_.versatz_s.load() : 0), zt_auto_,
             (unsigned) zt_auto_min_, zt_auto_ && zt_auto_naechste_ ? (int) ((int32_t) (zt_auto_naechste_ - jetzt) / 1000) : 0,
             (unsigned) zeit_.anfragen, (unsigned) zt_spruenge_);
    o += b;
    js_esc(o, zt_msg_);
  }
  snprintf(b, sizeof(b), "\"},\"tg\":{\"lz\":%u,\"grund\":\"", (unsigned) (millis() / 1000));
  o += b;
  js_esc(o, start_grund_);
  o += "\",\"abs\":\"";
  js_esc(o, absturz_);
  o += "\",\"fw\":\"";
  js_esc(o, firmware_);
  o += "\"}}";
  return o;
}

}  // namespace esphome::testgeraet

#ifdef USE_ESP32
// Vom ESP-IDF im Watchdog-Interrupt aufgerufen, kurz vor dem Neustart: Prozesse auf den Kernen merken
extern "C" void esp_task_wdt_isr_user_handler(void) {
  using esphome::testgeraet::spur;
  for (int k = 0; k < 2; k++) {
    spur.kern[k][0] = '-'; spur.kern[k][1] = 0;
    if (k >= CONFIG_FREERTOS_NUMBER_OF_CORES) continue;
    TaskHandle_t t = xTaskGetCurrentTaskHandleForCore(k);
    const char *n = t ? pcTaskGetName(t) : nullptr;
    int i = 0;
    if (n) for (; n[i] && i < 15; i++) spur.kern[k][i] = n[i];
    spur.kern[k][i] = 0;
  }
  spur.wdt = esphome::testgeraet::WDT_MAGIC;
}
#endif
