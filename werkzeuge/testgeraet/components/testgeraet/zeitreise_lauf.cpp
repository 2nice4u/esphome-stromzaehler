// Testgerät – Zeitreise: Ablauf der Testpläne "Zeitreise …" (Sprünge mit der Testzeit, Stromausfälle, nach jeder
// Mitternacht /tage.csv und "Monate" des Prüflings abrufen und mit den eigenen Soll-Werten vergleichen).
// Vergleichslogik: zeitreise.h. Debug-Ausgabe: http://<testgerät>:8080/zeitreise.csv
#include "testgeraet.h"
#include <cstdarg>
#include <pthread.h>
#include <esp_heap_caps.h>

namespace esphome::testgeraet {

static const char *const TAG = "zeitreise";

// Aktionen (a, b, c je nach Typ)
enum : uint8_t {
  ZA_VORAB,         // Prüfling erreichbar, liefert "Monate"? (ESP32 mit Dashboard)
  ZA_ZEITSERVER,    // Prüfling: Zeitserver = Testgerät
  ZA_AUF,           // Sprung auf a.b.(Basisjahr) 23:58:00 (Start, auch rückwärts)
  ZA_ZIEL,          // Sprung auf a.b.(Basisjahr + c) 23:59
  ZA_ZIEL_UMST,     // Sprung auf den Tag vor der Zeitumstellung 23:58 (a = 1 Sommer, 0 Winter)
  ZA_SPRUNG,        // tsim::Sprung a (1 min vor das nächste Ereignis)
  ZA_TAGE_SPRUNG,   // a Tage weiter, b Uhr (während der Prüfling aus ist)
  ZA_UHR,           // Uhrzeit des Prüflings = Testzeit?
  ZA_LOESCHEN,      // Statistik löschen, Starttag merken
  ZA_MITTERNACHT,   // auf die Mitternacht warten (Schnappschuss macht zr_loop_), a = 1: danach prüfen
  ZA_STROM_AUS,     // Strom aus um a:b:c (Testzeit)
  ZA_WARTE_BIS,     // warten bis a:b (Testzeit)
  ZA_STROM_AN,      // Strom an, warten bis der Prüfling wieder läuft
  ZA_PRUEFEN,       // /tage.csv und "Monate" abrufen und vergleichen
  ZA_UMSTELLUNG,    // nach dem Sprung vor die Zeitumstellung: 2½ min warten
};

static const uint32_t ZR_NACH_MITT_MS = 45000;   // so lange nach Mitternacht warten, bis abgerufen wird
static const int ZR_TAGE_MAX = 1827, ZR_MONATE_MAX = 25;   // Ringspeicher des Prüflings (tage.h, monate.yaml + laufender)

struct Testgeraet::ZrJob {
  int art = 0;                       // 0 Anfrage (methode, pfad), 1 Uhrzeit lesen, 2 Tage + Monate abrufen und vergleichen
  tsim::Ziel z;
  std::string methode, pfad;
  std::vector<tsim::ZrSchnapp> soll;
  tsim::ZrErwartung erw;
  std::atomic<bool> fertig{false};
  int code = 0;
  std::string text;                  // Antwort bzw. Uhrzeit bzw. Fehlertext
  tsim::ZrErgebnis erg;
  std::string roh;                   // Rohdaten bei Abweichungen (für die Debug-Ausgabe)
  int tage_n = 0, monate_n = 0;
};

static std::string uhr_text(int64_t t) {
  const struct tm l = tsim::lokal(t);
  char b[24];
  snprintf(b, sizeof(b), "%02d.%02d.%04d %02d:%02d", l.tm_mday, l.tm_mon + 1, l.tm_year + 1900, l.tm_hour, l.tm_min);
  return b;
}
static std::string uhr_sek(int64_t t) {
  const struct tm l = tsim::lokal(t);
  char b[28];
  snprintf(b, sizeof(b), "%02d.%02d.%04d %02d:%02d:%02d", l.tm_mday, l.tm_mon + 1, l.tm_year + 1900, l.tm_hour, l.tm_min, l.tm_sec);
  return b;
}
static int64_t tag_von(int64_t t) {
  const struct tm l = tsim::lokal(t);
  return tsim::tage_aus_datum(l.tm_year + 1900, (unsigned) l.tm_mon + 1, (unsigned) l.tm_mday);
}
static int64_t lokal_um(int y, int m, int d, int h, int mi, int s) {
  struct tm t {};
  t.tm_year = y - 1900; t.tm_mon = m - 1; t.tm_mday = d; t.tm_hour = h; t.tm_min = mi; t.tm_sec = s;
  return tsim::aus_lokal(t);
}
static int64_t naechste_mitternacht(int64_t t) {
  struct tm l = tsim::lokal(t);
  l.tm_hour = l.tm_min = l.tm_sec = 0;
  l.tm_mday += 1;
  return tsim::aus_lokal(l);
}

void Testgeraet::zr_log_(const char *fmt, ...) {
  char m[300];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(m, sizeof(m), fmt, ap);
  va_end(ap);
  ESP_LOGI(TAG, "%s", m);
  const struct tm e = tsim::lokal(tsim::ZeitServer::echt());
  char z[400];
  snprintf(z, sizeof(z), "%02d:%02d:%02d;%s;%s\r\n", e.tm_hour, e.tm_min, e.tm_sec,
           zeit_.modus == 2 ? uhr_sek(zeit_.jetzt()).c_str() : "", m);
  std::lock_guard<std::mutex> l(zr_m_);
  zr_log_text_ += z;
  if (zr_log_text_.size() > 40000) {   // älteste Zeilen verwerfen
    const size_t k = zr_log_text_.find('\n', 8000);
    zr_log_text_.erase(0, k == std::string::npos ? 8000 : k + 1);
    zr_log_text_.insert(0, "…;;(ältere Einträge verworfen)\r\n");
  }
}

void Testgeraet::zr_job_(int art, const std::string &methode, const std::string &pfad) {
  auto j = std::make_shared<ZrJob>();
  j->art = art;
  j->z = p_.ziel();
  j->methode = methode;
  j->pfad = pfad;
  if (art == 2) {
    { std::lock_guard<std::mutex> l(zr_m_); j->soll = zr_soll_; }
    j->erw.erster_tag = zr_start_tag_;
    j->erw.monate_max = ZR_MONATE_MAX;
    const int64_t heute = tag_von(zeit_.jetzt());
    if (zr_start_tag_ && heute > zr_start_tag_) j->erw.tage_anzahl = (int) std::min<int64_t>(heute - zr_start_tag_, ZR_TAGE_MAX);
  }
  zr_job_p_ = j;
  auto *h = new std::shared_ptr<ZrJob>(j);
  pthread_attr_t at;
  pthread_attr_init(&at);
  pthread_attr_setstacksize(&at, 12288);
  pthread_attr_setdetachstate(&at, PTHREAD_CREATE_DETACHED);
  pthread_t t;
  if (pthread_create(&t, &at, [](void *p) -> void * {
        auto *h = static_cast<std::shared_ptr<ZrJob> *>(p);
        zr_job_lauf_(h->get());
        (*h)->fertig = true;
        delete h;
        return nullptr;
      }, h) != 0) {
    delete h;
    j->code = -2;
    j->text = "Hintergrund-Aufgabe nicht gestartet (Speicher?)";
    j->fertig = true;
  }
  pthread_attr_destroy(&at);
}

void Testgeraet::zr_job_lauf_(ZrJob *j) {
  if (j->art == 0) {
    tsim::Antwort r = tsim::anfrage(j->z, j->methode, j->pfad);
    j->code = r.code;
    j->text = r.body.substr(0, 400);
    return;
  }
  if (j->art == 1) {
    tsim::Antwort r = tsim::anfrage(j->z, "GET", "/text_sensor/Uhrzeit");
    j->code = r.code;
    if (r.code != 200 || !tsim::json_text_wert(r.body, j->text)) j->text = r.body.substr(0, 120);
    return;
  }
  // Tage und Monate: Antwort und Tageswerte liegen im PSRAM (ESPHome nutzt für new/malloc nur den internen RAM)
  tsim::ZrTagVec ist;
  tsim::PsramString csv_roh;
  bool roh_weg = false;
  {
    tsim::Optionen o;
    o.max_body = 140000;
    o.timeout_ms = 30000;
    // Erwartete Größe (ca. 48 Byte je Tag samt Chunk-Köpfen): Platz einmal anlegen statt beim Wachsen zu verdoppeln
    const size_t tage_erw = j->erw.tage_anzahl > 0 ? (size_t) j->erw.tage_anzahl : 40;
    o.reserve = std::min<size_t>(o.max_body, tage_erw * 48 + 4096);
    o.ziel = &csv_roh;
    const size_t vek = tage_erw * sizeof(tsim::ZrTagIst) + 1024;
    const bool psram = heap_caps_get_total_size(MALLOC_CAP_SPIRAM) > 0;
    const uint32_t kap = psram ? MALLOC_CAP_SPIRAM : MALLOC_CAP_INTERNAL;   // ohne PSRAM geht alles in den internen RAM
    const size_t block = heap_caps_get_largest_free_block(kap), frei = heap_caps_get_free_size(kap);
    const size_t noetig_block = std::max(o.reserve, vek) + 4096, noetig_frei = o.reserve + vek + 16384;
    const size_t intern = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
    if (block < noetig_block || frei < noetig_frei || intern < 32768) {
      // std::bad_alloc würde den ESP abstürzen lassen (Ausnahmen sind abgeschaltet): lieber sauber abbrechen
      char m[160];
      snprintf(m, sizeof(m), "zu wenig Speicher für /tage.csv: %s Block %u kB (nötig %u), frei %u kB (nötig %u), intern frei %u kB (nötig 32)",
               psram ? "PSRAM" : "RAM", (unsigned) (block / 1024), (unsigned) (noetig_block / 1024), (unsigned) (frei / 1024),
               (unsigned) (noetig_frei / 1024), (unsigned) (intern / 1024));
      j->code = -3;
      j->text = m;
      return;
    }
    tsim::Antwort r = tsim::anfrage(j->z, "GET", "/tage.csv", o);
    if (r.code != 200) { j->code = r.code; j->text = "/tage.csv: HTTP " + std::to_string(r.code); return; }
    if (csv_roh.compare(0, 5, "Datum") != 0) tsim::entchunken_inplace(csv_roh);
    ist = tsim::tage_csv_lesen(csv_roh);
    // Bei vielen Tagen die Rohdaten nicht festhalten (Speicher): die Ist-Werte stehen auch in der Ablauf-CSV
    if (ist.size() > 400) { tsim::PsramString().swap(csv_roh); roh_weg = true; }
  }
  tsim::Optionen o;
  o.max_body = 16384;
  tsim::Antwort r = tsim::anfrage(j->z, "GET", "/text_sensor/Monate", o);
  std::string mj;
  if (r.code != 200 || !tsim::json_text_wert(r.body, mj)) { j->code = r.code ? r.code : -1; j->text = "/text_sensor/Monate: HTTP " + std::to_string(r.code); return; }
  const std::vector<tsim::ZrMonat> mon = tsim::monate_lesen(mj);
  j->tage_n = (int) ist.size();
  j->monate_n = (int) mon.size();
  j->erg = tsim::zr_vergleich(j->soll, ist, mon, j->erw);
  j->code = 200;
  if (j->erg.fehler) {
    j->roh = roh_weg ? std::string("# /tage.csv: bei vielen Tagen nicht aufgehoben (Speicher), Ist-Werte stehen in /zeitreise.csv\r\n")
                     : "# /tage.csv\r\n" + std::string(csv_roh.c_str(), csv_roh.size()) + "\r\n";
    j->roh += "# Monate (JSON)\r\n" + mj + "\r\n";
  }
}

// Speicherstand für den Ablauf-Log: interner RAM und PSRAM getrennt
static std::string heap_text() {
  char b[200];
  snprintf(b, sizeof(b), "Heap intern: frei %u kB, Block %u kB, Minimum %u kB · PSRAM: frei %u kB, Block %u kB",
           (unsigned) (heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024),
           (unsigned) (heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL) / 1024),
           (unsigned) (heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL) / 1024),
           (unsigned) (heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024),
           (unsigned) (heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM) / 1024));
  return b;
}

bool Testgeraet::zr_plan_() const { return plan_ >= 0 && zr_ablauf_.size() > 0; }

void Testgeraet::zr_schnapp_(uint8_t art, int64_t tag, bool an) {
  tsim::ZrSchnapp s{tag, w_.bezug_wh / 1000, w_.einsp_wh / 1000, dtu_.gesamt_kwh, an, art};
  {
    std::lock_guard<std::mutex> l(zr_m_);
    zr_soll_.push_back(s);
  }
  zr_log_("Soll %s %s: Bezug %.3f, Einsp. %.3f, PV %.3f kWh%s", art == 0 ? "Mitternacht" : "Wiederkehr/Monatsanfang",
          tsim::datum_text(tag).c_str(), s.bez, s.ein, s.pv, an ? "" : " (Prüfling aus – nicht gewertet)");
}

void Testgeraet::zr_springen_(int64_t ziel, const char *was) {
  const int64_t vorher = zeit_.jetzt();
  zeit_springen_auf(ziel, was);
  zr_mitt_ = naechste_mitternacht(ziel);
  zr_log_("%s → %s", zt_msg_.c_str(), uhr_sek(ziel).c_str());
  // In einen neuen Monat gesprungen (nicht auf Mitternacht am 1.): der Prüfling holt den Monatsanfang nach
  if (tsim::tag_ym(tag_von(vorher)) != tsim::tag_ym(tag_von(ziel)) && strom_an_) zr_schnapp_(1, tag_von(ziel), true);
}

// ---------------------------------------------------------------- Pläne
void Testgeraet::zr_start_() {
  const std::string name = plan_name_(plan_);
  zr_ablauf_.clear();
  zr_i_ = 0; zr_phase_ = 0; zr_versuche_ = 0; zr_mitt_ = 0; zr_mitt_ms_ = 0; zr_an_ms_ = 0;
  zr_start_tag_ = 0; zr_pruefungen_ = 0; zr_ablauf_fehler_ = 0; zr_erste_fehl_ = 0; zr_uhr_ok_ = 0;
  zr_start_ms_ = millis();
  zr_start_echt_ = tsim::ZeitServer::echt();
  zr_hinweis_.clear();
  {
    std::lock_guard<std::mutex> l(zr_m_);
    zr_log_text_.clear();
    zr_roh_.clear();
    zr_soll_.clear();
    zr_plan_name_ = name;
    zr_ergebnis_text_.clear();
    zr_stand_.clear();
    zr_erg_ = tsim::ZrErgebnis();
  }
  // Basisjahr: das nächste Schaltjahr nach dem laufenden Jahr (29. Februar, Datum sicher in der Zukunft)
  int y = tsim::lokal(tsim::ZeitServer::echt()).tm_year + 1900 + 1;
  while (!((y % 4 == 0 && y % 100 != 0) || y % 400 == 0)) y++;
  zr_basisjahr_ = y;

  const bool pin = strom_pin_ != nullptr;
  auto add = [&](uint8_t t, int a = 0, int b = 0, int c = 0) { zr_ablauf_.push_back({t, (int16_t) a, (int16_t) b, (int16_t) c}); };
  auto weiter = [&](int art, int n) { for (int i = 0; i < n; i++) { add(ZA_SPRUNG, art); add(ZA_UHR); add(ZA_MITTERNACHT, 1); } };
  auto tage = [&](int n) { weiter(tsim::S_MITTERNACHT, n); };
  auto monate = [&](int n) { weiter(tsim::S_MONAT, n); };
  auto jahre = [&](int n) { weiter(tsim::S_JAHR, n); };
  auto start = [&](int m, int d) {
    add(ZA_VORAB); add(ZA_ZEITSERVER); add(ZA_AUF, m, d); add(ZA_UHR); add(ZA_LOESCHEN); add(ZA_MITTERNACHT, 1);
  };
  auto ziel = [&](int m, int d) { add(ZA_ZIEL, m, d, 0); add(ZA_UHR); add(ZA_MITTERNACHT, 1); };
  auto umstellung = [&](bool sommer) {   // Mitternacht vor dem Umstellungstag, Sprung vor 2 bzw. 3 Uhr, danach ein Tag
    add(ZA_ZIEL_UMST, sommer); add(ZA_UHR); add(ZA_MITTERNACHT, 1);
    add(ZA_SPRUNG, sommer ? tsim::S_SOMMER : tsim::S_WINTER); add(ZA_UHR); add(ZA_UMSTELLUNG); add(ZA_UHR);
    tage(1);   // Tag mit 23 bzw. 25 Stunden
  };
  bool ohne_strom = false;
  auto strom_nacht = [&]() {   // Strom aus 23:59 bis 0:03 – Mitternacht verpasst
    if (!pin) { ohne_strom = true; return; }
    add(ZA_SPRUNG, tsim::S_MITTERNACHT); add(ZA_STROM_AUS, 23, 59, 10); add(ZA_MITTERNACHT, 0);
    add(ZA_WARTE_BIS, 0, 3); add(ZA_STROM_AN); add(ZA_UHR); add(ZA_PRUEFEN);
  };
  auto strom_tage = [&](int n) {   // Strom aus vor Mitternacht, erst n Tage später um 10 Uhr wieder an
    if (!pin) { ohne_strom = true; return; }
    add(ZA_SPRUNG, tsim::S_MITTERNACHT); add(ZA_STROM_AUS, 23, 59, 10); add(ZA_TAGE_SPRUNG, n, 10);
    add(ZA_STROM_AN); add(ZA_UHR); add(ZA_PRUEFEN);
  };
  const int nr = plan_ - ZR_PLAN_ERSTER_;
  if (nr == 0) {          // kurz: Tage, Monatswechsel, Stromausfall über Nacht
    start(1, 26); tage(3); monate(1); tage(2); strom_nacht(); tage(2);
  } else if (nr == 1) {   // Kalender: Schalttag, Sommer-/Winterzeit, Stromausfälle, Jahreswechsel
    start(1, 24); tage(1); monate(1);
    ziel(2, 27); tage(2);                 // 28.02., 29.02., 1.3.
    umstellung(true);                     // 23-Stunden-Tag
    strom_nacht(); tage(2);
    ziel(6, 29); strom_tage(3); tage(2);  // Monatswechsel verpasst: 1.7. nachträglich am 3.7.
    umstellung(false);                    // 25-Stunden-Tag
    monate(1);
    ziel(12, 30); tage(2);                // Jahreswechsel
  } else {                // Überlauf: Monats- und Tagesspeicher laufen über
    start(1, 28); monate(15); jahre(5); tage(2);
  }
  if (ohne_strom) zr_hinweis_ = "ohne Strom-Pin: Stromausfälle übersprungen";
  z_an_ = true;
  modus_ = tsim::M_GUT;
  dtu_.an = true;
  dtu_.modus = tsim::D_OK;
  p_.last_an = false;
  zyk_soll_ = 0;
  if (!strom_an_) strom(true);
  zt_auto_ = false;
  zr_log_("Testplan „%s“ gestartet · Basisjahr %d · %u Schritte%s%s", name.c_str(), zr_basisjahr_,
          (unsigned) zr_ablauf_.size(), zr_hinweis_.empty() ? "" : " · ", zr_hinweis_.c_str());
}

std::string Testgeraet::zr_aktion_text_() const {
  if (zr_i_ >= zr_ablauf_.size()) return "Auswertung";
  const ZrAktion &a = zr_ablauf_[zr_i_];
  char b[100];
  switch (a.typ) {
    case ZA_VORAB: return "Prüfling prüfen";
    case ZA_ZEITSERVER: return "Prüfling: Zeitserver = Testgerät";
    case ZA_AUF: snprintf(b, sizeof(b), "Start: Sprung auf %02d.%02d.%d", a.b, a.a, zr_basisjahr_); return b;
    case ZA_ZIEL: snprintf(b, sizeof(b), "Sprung auf %02d.%02d.%d", a.b, a.a, zr_basisjahr_ + a.c); return b;
    case ZA_ZIEL_UMST: return a.a ? "Sprung vor die Sommerzeit" : "Sprung vor die Winterzeit";
    case ZA_SPRUNG: { static const char *const N[] = {"Sprung vor Mitternacht", "Sprung vor Monatsende", "Sprung vor Jahresende", "Sprung vor 2 Uhr (Sommerzeit)", "Sprung vor 3 Uhr (Winterzeit)"}; return N[a.a < 0 || a.a > 4 ? 0 : a.a]; }
    case ZA_TAGE_SPRUNG: snprintf(b, sizeof(b), "%d Tage ohne Strom", a.a); return b;
    case ZA_UHR: return "Uhr des Prüflings prüfen";
    case ZA_LOESCHEN: return "Statistik löschen";
    case ZA_MITTERNACHT:
      if (zr_mitt_) { snprintf(b, sizeof(b), "warte auf Mitternacht %s", tsim::datum_text(tag_von(zr_mitt_)).c_str()); return b; }
      return zr_phase_ ? "Tage und Monate vergleichen" : "warte, bis der Prüfling abgeschlossen hat";
    case ZA_STROM_AUS: snprintf(b, sizeof(b), "Strom aus um %02d:%02d", a.a, a.b); return b;
    case ZA_WARTE_BIS: snprintf(b, sizeof(b), "Strom aus, warte bis %02d:%02d", a.a, a.b); return b;
    case ZA_STROM_AN: return "Strom an, Prüfling startet";
    case ZA_PRUEFEN: return "Tage und Monate vergleichen";
    case ZA_UMSTELLUNG: return "Zeitumstellung läuft";
  }
  return "";
}

// grobe Restdauer: Mitternacht ~105 s, Stromausfall ~4 min, Umstellung 150 s, Rest ~15 s
int Testgeraet::zr_rest_s_() const {
  int s = 0;
  for (size_t i = zr_i_; i < zr_ablauf_.size(); i++) {
    switch (zr_ablauf_[i].typ) {
      case ZA_MITTERNACHT: s += 105; break;
      case ZA_WARTE_BIS: s += 200; break;
      case ZA_STROM_AN: s += 85; break;
      case ZA_UMSTELLUNG: s += 150; break;
      case ZA_UHR: s += 16; break;
      default: s += 3; break;
    }
  }
  return s;
}

// ---------------------------------------------------------------- Ablauf
void Testgeraet::zr_loop_(uint32_t jetzt) {
  // Mitternacht der Testzeit erreicht: Soll-Schnappschuss (auch wenn gerade eine andere Aktion läuft)
  if (zr_mitt_ && zeit_.modus == 2 && zeit_.jetzt() >= zr_mitt_) {
    const bool an = strom_an_ && (zr_an_ms_ == 0 || jetzt - zr_an_ms_ > 90000);
    const int64_t spaet = zeit_.jetzt() - zr_mitt_;
    if (spaet > 5) zr_log_("Warnung: Mitternacht %lld s zu spät bemerkt%s", (long long) spaet, spaet > 30 ? " – Soll ungenau" : "");
    if (spaet > 30) zr_ablauf_fehler_++;
    zr_schnapp_(0, tag_von(zr_mitt_), an);
    zr_mitt_ = 0;
    zr_mitt_ms_ = jetzt;
  }
  if (jetzt - zr_stand_ms_ >= 1000) {
    zr_stand_ms_ = jetzt;
    char b[200];
    snprintf(b, sizeof(b), "Schritt %u von %u: %s · noch etwa %d min", (unsigned) zr_i_ + 1, (unsigned) zr_ablauf_.size(),
             zr_aktion_text_().c_str(), (zr_rest_s_() + 59) / 60);
    std::lock_guard<std::mutex> l(zr_m_);
    zr_stand_ = b;
  }
  if (zr_job_p_ && !zr_job_p_->fertig) return;   // Abruf läuft noch
  if (zr_i_ >= zr_ablauf_.size()) { zr_ende_(); return; }
  const ZrAktion a = zr_ablauf_[zr_i_];
  ZrJob *j = zr_job_p_.get();
  switch (a.typ) {
    case ZA_VORAB:
      if (zr_phase_ == 0) {
        if (p_.ziel().host.empty()) { zr_abbruch_("Prüfling-Adresse fehlt"); return; }
        if (!tsim::ZeitServer::echt_gueltig()) { zr_abbruch_("Uhr des Testgeräts nicht gestellt (kein Internet?)"); return; }
        if (eigene_ip_.empty()) { zr_abbruch_("eigene IP-Adresse unbekannt"); return; }
        zr_job_(0, "GET", "/text_sensor/Monate");
        zr_phase_ = 1;
      } else {
        if (zr_phase_ == 1 && j->code == 200 && j->text.find("\\\"k\\\"") != std::string::npos) {
          zr_log_("Prüfling %s liefert Monatswerte", p_.ziel().host.c_str());
          pr_firmware_.clear();
          zr_job_(0, "GET", "/text_sensor/Projektversion");   // Version und Bauzeit des Prüflings für die Debug-Ausgabe (nicht kritisch)
          zr_phase_ = 2;
        } else if (zr_phase_ == 2) {
          std::string v;
          if (j->code == 200 && tsim::json_text_wert(j->text, v)) pr_firmware_ = v;
          zr_job_(0, "GET", "/text_sensor/Firmware%20gebaut");
          zr_phase_ = 3;
        } else if (zr_phase_ == 3) {
          std::string v;
          if (j->code == 200 && tsim::json_text_wert(j->text, v)) pr_firmware_ += (pr_firmware_.empty() ? "" : " · gebaut ") + v;
          if (pr_firmware_.empty()) pr_firmware_ = "unbekannt";
          zr_log_("Prüfling-Firmware: %s · Testgerät-Firmware: gebaut %s", pr_firmware_.c_str(), firmware_.c_str());
          zr_weiter_();
        } else if (j->code == 401) zr_abbruch_("Prüfling verlangt Anmeldung – Benutzer/Passwort für den Prüfling eintragen");
        else zr_abbruch_("Prüfling liefert keine Monatswerte (HTTP " + std::to_string(j->code) +
                         ") – nötig ist ein ESP32-Prüfling mit Dashboard (Version ab 1.6)");
      }
      return;
    case ZA_ZEITSERVER:
      if (zr_phase_ == 0) { zr_job_(0, "POST", "/text/Zeitserver/set?value=" + eigene_ip_); zr_phase_ = 1; }
      else if (j->code == 200) { zr_log_("Prüfling: Zeitserver = %s (Testgerät)", eigene_ip_.c_str()); zr_weiter_(); }
      else zr_abbruch_("Zeitserver am Prüfling nicht gesetzt (HTTP " + std::to_string(j->code) + ") – Firmware ab 1.6?");
      return;
    case ZA_AUF:
      zr_springen_(lokal_um(zr_basisjahr_, a.a, a.b, 23, 58, 0), "zum Start");
      zr_weiter_();
      return;
    case ZA_ZIEL:
    case ZA_ZIEL_UMST: {
      int64_t z;
      if (a.typ == ZA_ZIEL) z = lokal_um(zr_basisjahr_ + a.c, a.a, a.b, 23, 59, 0);
      else {   // Vortag der Umstellung im laufenden Testjahr
        const int jahr = tsim::lokal(zeit_.jetzt()).tm_year + 1900;
        const struct tm u = tsim::lokal(tsim::eu_umstellung_utc(jahr, a.a != 0));
        z = lokal_um(u.tm_year + 1900, u.tm_mon + 1, u.tm_mday - 1, 23, 59, 0);
      }
      if (z <= zeit_.jetzt()) { zr_abbruch_("Ziel " + uhr_text(z) + " liegt nicht in der Zukunft (Planfehler)"); return; }
      zr_springen_(z, a.typ == ZA_ZIEL ? "auf festes Datum" : "vor den Umstellungstag");
      zr_weiter_();
      return;
    }
    case ZA_SPRUNG: {
      static const char *const N[] = {"vor Mitternacht", "vor Monatsende", "vor Jahresende", "vor Sommerzeit", "vor Winterzeit"};
      zr_springen_(tsim::sprung_ziel(zeit_.jetzt(), a.a), N[a.a < 0 || a.a > 4 ? 0 : a.a]);
      zr_weiter_();
      return;
    }
    case ZA_TAGE_SPRUNG: {
      const struct tm l = tsim::lokal(zeit_.jetzt());
      zr_springen_(lokal_um(l.tm_year + 1900, l.tm_mon + 1, l.tm_mday + a.a, a.b, 0, 0), "ohne Strom");
      zr_weiter_();
      return;
    }
    case ZA_UHR:
      // nach einem Sprung holt der Prüfling die Zeit nach 1,5 s neu, "Uhrzeit" aktualisiert er alle 10 s
      if (zr_phase_ == 0) { zr_ms_ = jetzt + 15000; zr_phase_ = 1; return; }
      if (zr_phase_ == 1) { if ((int32_t) (jetzt - zr_ms_) >= 0) { zr_job_(1); zr_phase_ = 2; } return; }
      {
        const int64_t t = zeit_.jetzt();
        bool ok = false;
        for (int d = -80; d <= 5 && !ok; d += 5) ok = j->text == uhr_text(t + d);
        if (ok) { zr_uhr_ok_++; zr_log_("Uhr des Prüflings ✓ %s", j->text.c_str()); zr_weiter_(); return; }
        if (++zr_versuche_ < 8) { zr_ms_ = jetzt + 10000; zr_phase_ = 1; return; }
        zr_abbruch_("Uhr des Prüflings zeigt „" + j->text + "“ (HTTP " + std::to_string(j->code) + "), erwartet „" + uhr_text(t) +
                    "“ – fragt er das Testgerät als Zeitserver (UDP 123)?");
      }
      return;
    case ZA_LOESCHEN:
      if (zr_phase_ == 0) { zr_job_(0, "POST", "/button/Statistik%20l%C3%B6schen/press"); zr_phase_ = 1; return; }
      if (j->code != 200) { zr_abbruch_("Statistik löschen am Prüfling fehlgeschlagen (HTTP " + std::to_string(j->code) + ")"); return; }
      zr_start_tag_ = tag_von(zeit_.jetzt());
      { std::lock_guard<std::mutex> l(zr_m_); zr_soll_.clear(); }   // alles davor zählt nicht mehr
      zr_log_("Statistik am Prüfling gelöscht – Starttag %s (wird als unvollständig erwartet)", tsim::datum_text(zr_start_tag_).c_str());
      zr_schnapp_(1, zr_start_tag_, true);   // der Prüfling setzt den Monatsanfang nachträglich mit dem heutigen Tag
      zr_weiter_();
      return;
    case ZA_MITTERNACHT:
      if (zr_phase_ == 0) {
        if (zr_mitt_) {
          if (zr_ms_ == 0) zr_ms_ = jetzt;
          if (jetzt - zr_ms_ > 400000) zr_abbruch_("Mitternacht nicht erreicht (Testzeit steht?)");
          return;
        }
        zr_ms_ = 0;
        if (!a.a) { zr_weiter_(); return; }
        if (jetzt - zr_mitt_ms_ < ZR_NACH_MITT_MS) return;
        zr_job_(2);
        zr_phase_ = 1;
        return;
      }
      zr_pruefung_fertig_();
      zr_weiter_();
      return;
    case ZA_PRUEFEN:
      if (zr_phase_ == 0) { zr_job_(2); zr_phase_ = 1; return; }
      zr_pruefung_fertig_();
      zr_weiter_();
      return;
    case ZA_STROM_AUS:
    case ZA_WARTE_BIS: {
      const struct tm l = tsim::lokal(zeit_.jetzt());
      if (zr_phase_ == 0) {
        zr_ziel_t_ = lokal_um(l.tm_year + 1900, l.tm_mon + 1, l.tm_mday, a.a, a.b, a.c);
        if (a.typ == ZA_WARTE_BIS && zr_ziel_t_ < zeit_.jetzt() - 60) zr_ziel_t_ += 86400;
        zr_phase_ = 1;
      }
      if (zeit_.jetzt() < zr_ziel_t_) return;
      if (a.typ == ZA_STROM_AUS) {
        if (zr_mitt_ && zeit_.jetzt() >= zr_mitt_ - 3) { zr_abbruch_("Strom nicht rechtzeitig vor Mitternacht ausgeschaltet"); return; }
        strom(false);
        zr_log_("Strom des Prüflings aus");
      }
      zr_weiter_();
      return;
    }
    case ZA_STROM_AN:
      if (zr_phase_ == 0) {
        strom(true);
        zr_an_ms_ = jetzt;
        zr_log_("Strom des Prüflings an");
        zr_schnapp_(2, tag_von(zeit_.jetzt()), true);   // Wiederkehr nach Stromausfall: in einem neuen Monat holt er den Anfang nach
        zr_phase_ = 1;
        return;
      }
      if (zr_phase_ == 1) {
        if (jetzt - zr_an_ms_ < 20000) return;
        if (!p_.erreichbar) {
          if (jetzt - zr_an_ms_ > 240000) zr_abbruch_("Prüfling nach dem Einschalten nicht erreichbar (4 min)");
          return;
        }
        zr_log_("Prüfling läuft wieder (%u s nach dem Einschalten)", (unsigned) ((jetzt - zr_an_ms_) / 1000));
        zr_ms_ = jetzt + 60000;   // Nachhol-Intervalle des Prüflings (20 s) abwarten
        zr_phase_ = 2;
        return;
      }
      if ((int32_t) (jetzt - zr_ms_) >= 0) zr_weiter_();
      return;
    case ZA_UMSTELLUNG:
      if (zr_phase_ == 0) { zr_ms_ = jetzt + 150000; zr_phase_ = 1; return; }
      if ((int32_t) (jetzt - zr_ms_) >= 0) { zr_log_("Zeitumstellung vorbei"); zr_weiter_(); }
      return;
  }
  zr_weiter_();
}

void Testgeraet::zr_pruefung_fertig_() {
  ZrJob *j = zr_job_p_.get();
  zr_pruefungen_++;
  if (j == nullptr || j->code != 200) {
    zr_ablauf_fehler_++;
    if (!zr_erste_fehl_) zr_erste_fehl_ = zr_pruefungen_;
    zr_log_("Prüfung %d: Abruf fehlgeschlagen – %s", zr_pruefungen_, j ? j->text.c_str() : "?");
    zr_log_("  %s", heap_text().c_str());
    return;
  }
  zr_log_("Prüfung %d: %d Tage und %d Monate gelesen · geprüft %d Tage, %d Monatsanfänge, %d Monatssummen · %d Abweichung(en)%s",
          zr_pruefungen_, j->tage_n, j->monate_n, j->erg.tage_geprueft, j->erg.monate_geprueft, j->erg.summen_geprueft,
          j->erg.fehler, j->erg.pv ? " · PV mit" : "");
  if (j->erg.hinweise) zr_log_("  Hinweis: %d Monatsanfang(e) mit PV-Stand von vor dem Sprung (Simulation, kein Fehler)", j->erg.hinweise);
  zr_log_("  %s", heap_text().c_str());
  if (j->erg.fehler) {
    size_t a = 0;
    for (int n = 0; n < 4 && a < j->erg.meldungen.size(); n++) {
      size_t e = j->erg.meldungen.find('\n', a);
      zr_log_("  %s", j->erg.meldungen.substr(a, e == std::string::npos ? std::string::npos : e - a).c_str());
      if (e == std::string::npos) break;
      a = e + 1;
    }
    if (!zr_erste_fehl_) {
      zr_erste_fehl_ = zr_pruefungen_;
      std::lock_guard<std::mutex> l(zr_m_);
      zr_roh_ = "# Rohdaten der ersten Prüfung mit Abweichung (Nr. " + std::to_string(zr_pruefungen_) + ")\r\n" + j->roh;
    }
  }
  std::lock_guard<std::mutex> l(zr_m_);
  zr_erg_ = j->erg;
}

void Testgeraet::zr_abbruch_(const std::string &grund) {
  zr_log_("ABBRUCH: %s", grund.c_str());
  plan_bestanden_ = false;
  plan_ergebnis_ = "NICHT BESTANDEN: " + grund + " · Ablauf: http://" + eigene_ip_ + ":" + std::to_string(dtu_port_) + "/zeitreise.csv";
  { std::lock_guard<std::mutex> l(zr_m_); zr_ergebnis_text_ = plan_ergebnis_; zr_stand_.clear(); }
  zr_ablauf_.clear();
  zr_mitt_ = 0;
  plan_ = -1;
  p_.phase = 0;
  if (!strom_an_) strom(true);
  spur_setzen_(false);
}

void Testgeraet::zr_ende_() {
  const tsim::ZrErgebnis &e = zr_erg_;
  const bool ok = zr_ablauf_fehler_ == 0 && zr_erste_fehl_ == 0 && e.fehler == 0 && e.tage_geprueft > 0;
  char b[300];
  snprintf(b, sizeof(b), "%s: %d Prüfungen · %d Tage, %d Monatsanfänge, %d Monatssummen geprüft%s · Uhr %d× ✓",
           ok ? "BESTANDEN" : "NICHT BESTANDEN", zr_pruefungen_, e.tage_geprueft, e.monate_geprueft, e.summen_geprueft,
           e.pv ? " · mit PV" : " · ohne PV", zr_uhr_ok_);
  std::string r = b;
  if (!ok) {
    if (e.fehler) r += " · " + std::to_string(e.fehler) + " Abweichung(en), erste: " + e.meldungen.substr(0, e.meldungen.find('\n'));
    else if (zr_erste_fehl_) r += " · Abweichung in Prüfung " + std::to_string(zr_erste_fehl_);
    if (zr_ablauf_fehler_) r += " · " + std::to_string(zr_ablauf_fehler_) + " Ablauf-Fehler";
    if (e.tage_geprueft == 0) r += " · kein Tag geprüft";
  }
  if (!zr_hinweis_.empty()) r += " · " + zr_hinweis_;
  r += " · Details: http://" + eigene_ip_ + ":" + std::to_string(dtu_port_) + "/zeitreise.csv";
  zr_log_("%s", r.c_str());
  plan_bestanden_ = ok;
  plan_ergebnis_ = r;
  { std::lock_guard<std::mutex> l(zr_m_); zr_ergebnis_text_ = r; zr_stand_.clear(); }
  zr_ablauf_.clear();
  zr_mitt_ = 0;
  plan_ = -1;
  p_.phase = 0;
  spur_setzen_(false);
  // Testzeit und Prüfling bleiben so, damit man im Dashboard des Prüflings nachsehen kann – "Zeitreise aufräumen"
}

// Zurück auf echte Zeit: Prüfling auf den Standard-Zeitserver, Testzeit = echt, nach 20 s Statistik löschen
void Testgeraet::zeitreise_aufraeumen() {
  if (zr_plan_()) plan_stop("abgebrochen (aufräumen)");
  pruefling_zeitserver("");
  zeit_echt();
  zeit_.modus = 1;
  zr_aufr_ms_ = millis() + 20000;
  zt_msg_ = "Aufräumen: Prüfling holt die echte Zeit, in 20 s wird seine Statistik gelöscht";
  zr_log_("Aufräumen gestartet");
}

// läuft im HTTP-Thread des OpenDTU-Simulators: nur Daten unter zr_m_ lesen
std::string Testgeraet::zr_csv_() {
  std::lock_guard<std::mutex> l(zr_m_);
  std::string o;
  o.reserve(8192 + zr_log_text_.size() + zr_erg_.csv.size() + zr_roh_.size());
  char b[300];
  o += "# Zeitreise – Debug-Ausgabe des Testgeräts\r\n";
  snprintf(b, sizeof(b), "Plan;%s\r\nGestartet;%s\r\nBasisjahr;%d\r\n", zr_plan_name_.c_str(),
           zr_start_echt_ ? uhr_sek(zr_start_echt_).c_str() : "", zr_basisjahr_);
  o += b;
  o += "Testgerät-Firmware;gebaut " + firmware_ + "\r\nPrüfling-Firmware;" + (pr_firmware_.empty() ? std::string("(noch nicht abgefragt)") : pr_firmware_) + "\r\n";
  if (!zr_stand_.empty()) o += "Stand;" + zr_stand_ + "\r\n";
  o += "Ergebnis;" + (zr_ergebnis_text_.empty() ? std::string("(läuft)") : zr_ergebnis_text_) + "\r\n";
  o += "\r\n# Abweichungen der letzten Prüfung\r\n" + (zr_erg_.meldungen.empty() ? std::string("keine\r\n") : zr_erg_.meldungen);
  o += "\r\n# Ablauf\r\nZeit (echt);Testzeit;Ereignis\r\n" + zr_log_text_;
  o += "\r\n# Letzte Prüfung (Soll = Testgerät, Ist = Prüfling)\r\n" + zr_erg_.csv;
  o += "\r\n# Soll-Schnappschüsse des Testgeräts\r\nDatum;Art;Prüfling an;Bezug;Einsp.;PV\r\n";
  for (auto &s : zr_soll_) {
    snprintf(b, sizeof(b), "%s;%s;%s;%.3f;%.3f;%.3f\r\n", tsim::datum_text(s.tag).c_str(), s.art ? "Wiederkehr/Monat" : "Mitternacht",
             s.an ? "ja" : "nein", s.bez, s.ein, s.pv);
    o += b;
  }
  if (!zr_roh_.empty()) o += "\r\n" + zr_roh_;
  return o;
}

}  // namespace esphome::testgeraet
