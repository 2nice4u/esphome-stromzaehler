// Testgerät – Beobachten und Belasten des Prüflings über sein Webinterface (REST), Protokoll als CSV.
// Läuft in eigenen Threads (pthread), damit langsame Antworten das Testgerät nicht aufhalten.
#pragma once
#include "http.h"
#include <pthread.h>
#include <atomic>
#include <cmath>
#include <cstdlib>
#include <mutex>
#include <random>
#include <string>
#include <vector>
#ifdef USE_ESP32
#include <esp_heap_caps.h>
#endif

namespace tsim {

struct Messung {
  uint32_t zeit;          // Sekunden seit Start des Testgeräts
  uint32_t laufzeit;      // Laufzeit des Prüflings in s (0 = keine Antwort)
  uint16_t antwort_ms;
  uint16_t frei_kb, min_kb, block_kb;
  uint16_t loop_ms;
  int16_t chip_x10;       // °C × 10, -32768 = unbekannt
  uint32_t telegramme, fehler;
  uint16_t glaett_s;      // Einstellung "Glättung" in s (0xFFFF = unbekannt)
  uint8_t live_s;         // Einstellung "Sendeintervall Live-Werte" in s (0xFF = unbekannt)
  uint8_t phase;          // Schritt des Testplans (0 = kein Plan)
  uint8_t flags;          // 1 = Neustart erkannt, 2 = keine Antwort, 4 = Strom aus
};

class Pruefling {
 public:
  // ---- Einstellungen
  void ziel(const std::string &adr, const std::string &user, const std::string &pw) {
    std::lock_guard<std::mutex> l(m_);
    std::string a = adr;
    if (a.rfind("http://", 0) == 0) a.erase(0, 7);
    while (!a.empty() && (a.back() == '/' || a.back() == ' ')) a.pop_back();
    size_t c = a.find(':');
    z_.host = c == std::string::npos ? a : a.substr(0, c);
    z_.port = c == std::string::npos ? 80 : (uint16_t) atoi(a.c_str() + c + 1);
    z_.user = user;
    z_.pw = pw;
  }
  Ziel ziel() { std::lock_guard<std::mutex> l(m_); return z_; }
  std::atomic<bool> beob_an{true};
  std::atomic<int> beob_takt_s{10};
  std::atomic<uint8_t> phase{0};
  std::atomic<bool> strom_aus{false};
  // Prüfling antwortet, obwohl der Strom-Schalter aus ist (≥ 15 s danach): hängt nicht am MOSFET. Dann zählen
  // Aussetzer wieder als "keine Antwort" und die CSV-Spalte strom_aus bleibt 0.
  std::atomic<bool> trotz_aus{false};
  void strom_aus_gesetzt() { aus_seit_ = jetzt_ms(); trotz_aus = false; }

  // ---- Belastung
  std::atomic<bool> last_an{false};
  std::atomic<int> parallel{6};      // höchstens 8 (kleiner Prüfling: höchstens 3)
  // Kleiner Prüfling (ESP8266-Light): kein "Speicher Minimum" und unter 60 kB frei. Dann mildere Belastung und
  // eine relative Speichergrenze in der Auswertung.
  std::atomic<bool> klein{false};
  std::atomic<int> art{1};           // 0 sanft, 1 mix, 2 fies
  std::atomic<int> profil{0};        // 0 konstant, 1 ramp, 2 burst
  std::atomic<uint32_t> last_start_ms{0}, last_dauer_s{300};
  // Zähler der Belastung: normale Anfragen gesamt / beantwortet / ohne Antwort / 5xx, unfreundliche gesamt
  std::atomic<uint32_t> n_norm{0}, n_ok{0}, n_weg{0}, n_5xx{0}, n_fies{0};

  // ---- Zustand (zuletzt gemessen)
  std::atomic<bool> erreichbar{false};
  std::atomic<uint32_t> laufzeit{0}, neustarts_erkannt{0}, frei_kb{0}, min_kb{0}, block_kb{0}, loop_ms{0};
  std::atomic<uint32_t> telegramme{0}, fehler{0}, antwort_ms{0}, ohne_antwort{0};
  std::atomic<int> chip_x10{-32768};
  std::atomic<double> bezug{NAN};
  std::string grund() { std::lock_guard<std::mutex> l(m_); return grund_; }

  // ---- Stromzyklen-Prüfung
  std::atomic<uint32_t> boot_ms_letzt{0}, boot_ms_max{0}, zyk_ok{0}, zyk_fehler{0};
  std::string zyk_meldung() { std::lock_guard<std::mutex> l(m_); return zyk_msg_; }
  void strom_wieder_an() {   // vom Testgerät beim Einschalten aufgerufen
    std::lock_guard<std::mutex> l(m_);
    an_seit_ = jetzt_ms(); warte_boot_ = true; bezug_vorher_ = bezug.load(); tele_vorher_ = telegramme.load();
  }
  void zyk_null() { boot_ms_letzt = boot_ms_max = zyk_ok = zyk_fehler = 0; std::lock_guard<std::mutex> l(m_); zyk_msg_.clear(); }

  void starten() {
    if (gestartet_) return;
    gestartet_ = true;
    size_t n = 20000;
#ifdef USE_ESP32
    log_ = (Messung *) heap_caps_malloc(n * sizeof(Messung), MALLOC_CAP_SPIRAM);
    if (!log_) { n = 1500; log_ = (Messung *) malloc(n * sizeof(Messung)); }
#else
    log_ = (Messung *) malloc(n * sizeof(Messung));
#endif
    log_max_ = log_ ? n : 0;
    t0_ = jetzt_ms();
    pthread_t t;
    thread_(&t, &Pruefling::beob_thread_, this, 6144);
    for (int i = 0; i < 8; i++) { arg_[i] = {this, i}; thread_(&t, &Pruefling::last_thread_, &arg_[i], 6144); }
  }

  size_t log_anzahl() { std::lock_guard<std::mutex> l(m_); return log_n_; }
  void log_leeren() {
    std::lock_guard<std::mutex> l(m_);
    log_n_ = 0; log_kopf_ = 0; neustarts_.clear(); aenderungen_.clear();
    par_ms_ = 0; par_erst_ = true;   // nächste Abfrage schreibt die Einstellungen wieder als Startzeile
  }
  // letzter Absturzbericht des Prüflings (beim zuletzt erkannten Neustart gelesen)
  std::string absturz() { std::lock_guard<std::mutex> l(m_); return neustarts_.empty() ? std::string() : neustarts_.back().absturz; }
  // CSV in Stücken an fn(text) – Semikolon, deutsche Tabellenkalkulation
  template<typename F> void csv(F fn) {
    fn("zeit_s;phase;laufzeit_s;antwort_ms;frei_kB;minimum_kB;block_kB;loop_ms;chip_C;telegramme;fehler;neustart;keine_antwort;strom_aus;"
       "glaettung_s;live_s;einstellung;grund;absturz\r\n");
    size_t n, kopf;
    { std::lock_guard<std::mutex> l(m_); n = log_n_; kopf = log_kopf_; }
    char b[160];
    for (size_t i = 0; i < n; i++) {
      Messung m;
      { std::lock_guard<std::mutex> l(m_); m = log_[(kopf + log_max_ - n + i) % log_max_]; }
      char chip[12] = "";
      if (m.chip_x10 != -32768) snprintf(chip, sizeof(chip), "%.1f", m.chip_x10 / 10.0);
      snprintf(b, sizeof(b), "%u;%u;%u;%u;%u;%u;%u;%u;%s;%u;%u;%d;%d;%d;", (unsigned) m.zeit, (unsigned) m.phase,
               (unsigned) m.laufzeit, (unsigned) m.antwort_ms, (unsigned) m.frei_kb, (unsigned) m.min_kb, (unsigned) m.block_kb,
               (unsigned) m.loop_ms, chip, (unsigned) m.telegramme, (unsigned) m.fehler, (m.flags & 1) != 0, (m.flags & 2) != 0, (m.flags & 4) != 0);
      fn(b);
      // Einstellungen: Werte in jeder Zeile (zuletzt bekannt), Änderungen nur in der Zeile, in der sie auffielen
      char gl[8] = "", lv[8] = "";
      if (m.glaett_s != 0xFFFF) snprintf(gl, sizeof(gl), "%u", (unsigned) m.glaett_s);
      if (m.live_s != 0xFF) snprintf(lv, sizeof(lv), "%u", (unsigned) m.live_s);
      std::string e;
      {
        std::lock_guard<std::mutex> l(m_);
        for (auto &ae : aenderungen_) if (ae.zeit == m.zeit) { if (!e.empty()) e += ", "; e += csv_feld_(ae.text); }
      }
      fn(gl); fn(";"); fn(lv); fn(";"); fn(e.c_str()); fn(";");
      // Grund und Absturzbericht nur in der Zeile, in der der Neustart erkannt wurde
      std::string g, a;
      if (m.flags & 1) {
        std::lock_guard<std::mutex> l(m_);
        for (auto &ni : neustarts_) if (ni.zeit == m.zeit) { g = csv_feld_(ni.grund); a = csv_feld_(ni.absturz); break; }
      }
      fn(g.c_str()); fn(";"); fn(a.c_str()); fn("\r\n");
    }
  }
  // Auswertung eines Zeitraums [von, bis] (Sekunden): Mittel frei, Minimum frei, Max Loop, Neustarts, ohne Antwort
  struct Bilanz { uint32_t n = 0, neustarts = 0, weg = 0, loop_max = 0, frei_min = 0, frei_letzt = 0; double frei_mittel = 0;
                  uint32_t tele_von = 0, tele_bis = 0, feh_von = 0, feh_bis = 0; };
  Bilanz bilanz(uint32_t von, uint32_t bis) {
    std::lock_guard<std::mutex> l(m_);
    Bilanz b;
    double s = 0;
    for (size_t i = 0; i < log_n_; i++) {
      const Messung &m = log_[(log_kopf_ + log_max_ - log_n_ + i) % log_max_];
      if (m.zeit < von || m.zeit > bis) continue;
      if (m.flags & 1) b.neustarts++;
      if (m.flags & 2) { if (!(m.flags & 4)) b.weg++; continue; }
      b.n++;
      s += m.frei_kb;
      if (!b.frei_min || m.frei_kb < b.frei_min) b.frei_min = m.frei_kb;
      b.frei_letzt = m.frei_kb;
      if (m.loop_ms > b.loop_max) b.loop_max = m.loop_ms;
      if (!b.tele_von) { b.tele_von = m.telegramme; b.feh_von = m.fehler; }
      b.tele_bis = m.telegramme; b.feh_bis = m.fehler;
    }
    b.frei_mittel = b.n ? s / b.n : 0;
    return b;
  }
  uint32_t sekunden() { return (jetzt_ms() - t0_) / 1000; }

 private:
  struct Arg { Pruefling *p; int nr; };
  static void thread_(pthread_t *t, void *(*f)(void *), void *a, size_t stack) {
    pthread_attr_t at;
    pthread_attr_init(&at);
    pthread_attr_setstacksize(&at, stack);
    pthread_create(t, &at, f, a);
    pthread_attr_destroy(&at);
  }
  static void *beob_thread_(void *p) { static_cast<Pruefling *>(p)->beob_(); return nullptr; }
  static void *last_thread_(void *p) { auto *a = static_cast<Arg *>(p); a->p->last_(a->nr); return nullptr; }

  bool wert_(const Ziel &z, const char *pfad, double &v, uint32_t *ms = nullptr) {
    Optionen o; o.timeout_ms = 5000;
    Antwort a = anfrage(z, "GET", url(pfad), o);
    if (ms) *ms = a.ms;
    return a.code == 200 && json_zahl(a.body, v);
  }

  void beob_() {
    uint32_t alt_lz = 0;
    for (;;) {
      const uint32_t t_start = jetzt_ms();
      Ziel z = ziel();
      const bool boot_warten = warte_boot_;
      const int takt = boot_warten ? 1 : std::max(2, beob_takt_s.load());
      if (!beob_an || z.host.empty()) { usleep(500000); continue; }
      Messung m{};
      m.zeit = sekunden();
      m.phase = phase;
      m.chip_x10 = -32768;
      double v;
      uint32_t ms = 0;
      if (wert_(z, "/sensor/Laufzeit", v, &ms)) {
        erreichbar = true;
        if (strom_aus && !trotz_aus && jetzt_ms() - aus_seit_ > 15000) trotz_aus = true;
        m.laufzeit = (uint32_t) v;
        m.antwort_ms = (uint16_t) std::min<uint32_t>(ms, 65535);
        antwort_ms = ms;
        if (alt_lz && m.laufzeit + 5 < alt_lz) {   // Laufzeit gesprungen: Neustart
          m.flags |= 1;
          neustarts_erkannt++;
          Optionen o; o.timeout_ms = 5000;
          Antwort g = anfrage(z, "GET", url("/text_sensor/Neustart Grund"), o);
          // Absturzbericht: ESP8266-Light "Letzter Absturz", ESP32 "Diagnose Absturz" (volle Fassung des Dashboards)
          std::string abs;
          Antwort a8 = anfrage(z, "GET", url("/text_sensor/Letzter Absturz"), o);
          if (a8.code == 200) abs = json_text_voll(a8.body);
          if (abs.empty()) {
            Antwort a32 = anfrage(z, "GET", url("/text_sensor/Diagnose Absturz"), o);
            if (a32.code == 200) abs = json_text_voll(a32.body);
          }
          std::lock_guard<std::mutex> l(m_);
          grund_ = json_text(g.body);
          if (neustarts_.size() >= 200) neustarts_.erase(neustarts_.begin());
          neustarts_.push_back({m.zeit, grund_, abs});
        }
        alt_lz = m.laufzeit;
        laufzeit = m.laufzeit;
        // Speicher, Loop, Temperatur, Zähler (fehlende Einträge sind kein Fehler)
        if (wert_(z, "/sensor/Speicher frei", v)) frei_kb = (uint32_t) (v / 1024);
        const bool min_da = wert_(z, "/sensor/Speicher Minimum", v);
        if (min_da) min_kb = (uint32_t) (v / 1024);
        klein = !min_da && frei_kb > 0 && frei_kb < 60;
        if (wert_(z, "/sensor/Speicher größter Block", v)) block_kb = (uint32_t) (v / 1024);
        if (wert_(z, "/sensor/Loop Zeit max", v)) loop_ms = (uint32_t) v;
        if (wert_(z, "/sensor/Chip-Temperatur", v)) { chip_x10 = (int) std::lround(v * 10); m.chip_x10 = (int16_t) chip_x10.load(); }
        if (wert_(z, "/sensor/Zähler Telegramme", v)) telegramme = (uint32_t) v;
        if (wert_(z, "/sensor/Zähler Fehler", v)) fehler = (uint32_t) v;
        if (wert_(z, "/sensor/Bezug gesamt", v)) bezug = v;
        if (boot_warten) alter_ = wert_(z, "/sensor/Zählerdaten Alter", v) ? v : NAN;
        // Einstellungen einmal pro Minute und direkt nach einem Neustart (schont kleine Prüflinge)
        if (!par_ms_ || (m.flags & 1) || jetzt_ms() - par_ms_ >= 60000) einstellungen_lesen_(z, m.zeit);
        m.frei_kb = frei_kb; m.min_kb = min_kb; m.block_kb = block_kb; m.loop_ms = (uint16_t) std::min<uint32_t>(loop_ms, 65535);
        m.telegramme = telegramme; m.fehler = fehler;
        if (boot_warten) boot_pruefen_();
      } else {
        erreichbar = false;
        m.flags |= 2;
        if (!strom_wirkt_()) ohne_antwort++;
      }
      if (strom_wirkt_()) m.flags |= 4;
      m.glaett_s = (uint16_t) par_glaett_.load();
      m.live_s = (uint8_t) par_live_.load();
      {
        std::lock_guard<std::mutex> l(m_);
        if (log_max_) { log_[log_kopf_] = m; log_kopf_ = (log_kopf_ + 1) % log_max_; if (log_n_ < log_max_) log_n_++; }
      }
      const uint32_t dauer = jetzt_ms() - t_start;
      if (dauer < (uint32_t) takt * 1000) usleep((takt * 1000 - dauer) * 1000);
    }
  }

  // Glättung, Live-Intervall, Zählerauswahl und Lesekopf-Anschluss lesen; Änderungen als Text merken.
  // Fehlt ein Eintrag (z. B. Lesekopf-Anschluss am ESP32) oder antwortet der Prüfling nicht, bleibt der alte Wert.
  void einstellungen_lesen_(const Ziel &z, uint32_t zeit) {
    par_ms_ = std::max<uint32_t>(1, jetzt_ms());
    double v;
    int gl = par_glaett_, lv = par_live_;
    if (wert_(z, "/number/Glättung", v) && v >= 0 && v < 65535) gl = (int) std::lround(v);
    if (wert_(z, "/number/Sendeintervall Live-Werte", v) && v >= 0 && v < 255) lv = (int) std::lround(v);
    Optionen o; o.timeout_ms = 5000;
    std::string zs = zaehler_, an = anschluss_;
    Antwort a = anfrage(z, "GET", url("/select/Zähler"), o);
    if (a.code == 200) zs = json_text(a.body);
    a = anfrage(z, "GET", url("/select/Lesekopf-Anschluss"), o);
    if (a.code == 200) an = json_text(a.body);
    auto zahl = [](int x, int leer) { return x == leer ? std::string("?") : std::to_string(x); };
    std::string t;
    auto dazu = [&](const std::string &s) { if (!t.empty()) t += ", "; t += s; };
    std::lock_guard<std::mutex> l(m_);
    if (par_erst_) {
      t = "Start: Glättung " + zahl(gl, 0xFFFF) + " s, Live " + zahl(lv, 0xFF) + " s";
      if (!zs.empty()) t += ", Zähler: " + zs;
      if (!an.empty()) t += ", Anschluss: " + an;
      par_erst_ = false;
    } else {
      if (gl != par_glaett_) dazu("Glättung " + zahl(par_glaett_, 0xFFFF) + "→" + zahl(gl, 0xFFFF) + " s");
      if (lv != par_live_) dazu("Live " + zahl(par_live_, 0xFF) + "→" + zahl(lv, 0xFF) + " s");
      if (zs != zaehler_) dazu("Zähler: " + zaehler_ + " → " + zs);
      if (an != anschluss_) dazu("Anschluss: " + anschluss_ + " → " + an);
    }
    par_glaett_ = gl; par_live_ = lv; zaehler_ = zs; anschluss_ = an;
    if (!t.empty()) {
      if (aenderungen_.size() >= 500) aenderungen_.erase(aenderungen_.begin());
      aenderungen_.push_back({zeit, t});
    }
  }

  // Nach dem Einschalten: erreichbar? Zähler liest wieder? Zählerstand nicht rückwärts?
  void boot_pruefen_() {
    std::lock_guard<std::mutex> l(m_);
    const uint32_t t = jetzt_ms() - an_seit_;
    const double al = alter_.load();
    const bool zaehler_da = !std::isnan(al) && al < 10 && !std::isnan(bezug.load());
    if (!zaehler_da && t < 120000) return;
    warte_boot_ = false;
    boot_ms_letzt = t;
    if (t > boot_ms_max) boot_ms_max = t;
    char b[120];
    if (!zaehler_da) { zyk_fehler++; snprintf(b, sizeof(b), "nach %u s noch keine Zählerdaten", (unsigned) (t / 1000)); }
    else if (!std::isnan(bezug_vorher_) && bezug.load() + 0.001 < bezug_vorher_) {
      zyk_fehler++; snprintf(b, sizeof(b), "Zählerstand rückwärts: %.3f → %.3f kWh", bezug_vorher_, bezug.load());
    } else { zyk_ok++; snprintf(b, sizeof(b), "ok – erster Wert nach %.1f s", t / 1000.0); }
    zyk_msg_ = b;
  }

  // ---------------- Belastung
  int soll_() {
    if (!last_an) return 0;
    const uint32_t t = (jetzt_ms() - last_start_ms) / 1000, d = std::max<uint32_t>(1, last_dauer_s);
    const int p = std::min(klein ? 3 : 8, std::max(1, parallel.load()));
    if (profil == 1) return std::min(p, 1 + (int) (t * p / d));
    if (profil == 2) return (t % 90) < 30 ? p : 0;
    return p;
  }
  void last_(int nr) {
    std::minstd_rand rng(1000 + nr * 7919);
    static const char *SENS[] = {"/sensor/Leistung gesamt", "/sensor/Laufzeit", "/sensor/Bezug gesamt", "/text_sensor/Zähler-Status",
                                 "/text_sensor/Zähler-Rohdaten", "/text_sensor/PV Status", "/select/Zähler", "/number/Glättung"};
    for (;;) {
      if (nr >= soll_()) { usleep(500000); continue; }
      Ziel z = ziel();
      if (z.host.empty()) { usleep(500000); continue; }
      const int a = art;
      const bool fies = a == 2 || (a == 1 && rng() % 2);
      Optionen o;
      if (!fies) {
        Antwort r;
        switch (rng() % 5) {
          case 0: o.max_body = 0; r = anfrage(z, "GET", "/", o); break;
          case 1: o.max_body = 0; o.timeout_ms = 15000; r = anfrage(z, "GET", klein ? "/" : "/0.js", o); break;   // Light: kein Dashboard
          case 2: o.abbruch_ms = 3000 + rng() % 8000; o.max_body = 0; r = anfrage(z, "GET", "/events", o); if (r.code == 0 && r.bytes) r.code = 200; break;
          default: r = anfrage(z, "GET", url(SENS[rng() % 8]), o); break;
        }
        n_norm++;
        if (r.code >= 200 && r.code < 300) n_ok++;
        else if (r.code == 0) n_weg++;
        else if (r.code >= 500) n_5xx++;
      } else {
        n_fies++;
        switch (rng() % 9) {
          case 0: o.abbruch_ms = 100 + rng() % 700; anfrage(z, "GET", "/0.js", o); break;          // Download abbrechen
          case 1: o.bytes_pro_s = 1000 + rng() % 2000; o.abbruch_ms = 20000; anfrage(z, "GET", "/0.js", o); break;   // Schneckentempo
          case 2: o.nur_verbinden = true; o.abbruch_ms = 5000 + rng() % 10000; anfrage(z, "GET", "/", o); break;    // leere Verbindung
          case 3: o.tropfen_ms = 1500; anfrage(z, "GET", "/", o, "X-A: 1\r\nX-B: 2\r\nX-C: 3\r\nX-D: 4\r\n"); break;  // tröpfeln
          // kleiner Prüfling (ESP8266, ~20 kB frei): gleiche Arten, aber realistische Größen
          case 4: anfrage(z, "GET", "/sensor/" + std::string(klein ? 1000 : 4000, 'x'), o); break;     // langer Pfad
          case 5: anfrage(z, "GET", "/", o, "Cookie: " + std::string(klein ? 1500 : 6000, 'k') + "\r\n"); break;   // riesiger Kopf
          case 6: { static const char *M[] = {"PUT", "DELETE", "PATCH", "OPTIONS"}; anfrage(z, M[rng() % 4], "/", o); break; }
          case 7: { std::string m(klein ? 2000 : 20000, 0); for (auto &c : m) c = (char) rng(); anfrage(z, "POST", "/button/gibts_nicht/press", o, "", m); break; }
          default: anfrage(z, "POST", url("/select/Gibt es nicht/set") + "?option=x", o); break;                // nie eine echte Einstellung
        }
      }
      if (last_an && (jetzt_ms() - last_start_ms) / 1000 >= last_dauer_s) last_an = false;
    }
  }

  std::mutex m_;
  Ziel z_;
  std::string grund_, zyk_msg_;
  struct NeustartInfo { uint32_t zeit; std::string grund, absturz; };
  std::vector<NeustartInfo> neustarts_;   // erkannte Neustarts mit Grund und Absturzbericht (für die CSV)
  struct Aenderung { uint32_t zeit; std::string text; };
  std::vector<Aenderung> aenderungen_;    // geänderte Einstellungen des Prüflings (für die CSV)
  std::atomic<int> par_glaett_{0xFFFF}, par_live_{0xFF};
  std::string zaehler_, anschluss_;
  std::atomic<uint32_t> par_ms_{0};
  bool par_erst_ = true;
  // Feld für die CSV: Semikolon und Zeilenumbrüche ersetzen, damit die Tabelle nicht zerfällt
  static std::string csv_feld_(const std::string &t) {
    std::string o;
    for (char c : t) {
      if (c == ';') o += ',';
      else if (c == '\n') o += " | ";
      else if (c == '\r' || c == '"') o += ' ';
      else o += c;
    }
    return o;
  }
  Messung *log_ = nullptr;
  size_t log_max_ = 0, log_n_ = 0, log_kopf_ = 0;
  uint32_t t0_ = 0, an_seit_ = 0, tele_vorher_ = 0;
  double bezug_vorher_ = NAN;
  std::atomic<bool> warte_boot_{false};
  bool gestartet_ = false;
  std::atomic<double> alter_{NAN};
  std::atomic<uint32_t> aus_seit_{0};
  bool strom_wirkt_() const { return strom_aus && !trotz_aus; }
  Arg arg_[8];
};

}  // namespace tsim
