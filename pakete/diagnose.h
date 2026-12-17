// esphome-stromzaehler – Diagnose: Ereignisprotokoll (pakete/diagnose.yaml)
//
// Die letzten 20 Ereignisse (Neustart, Netzwerk, Home Assistant, MQTT, Zähler, PV, Hänger, Speicher) mit Uhrzeit.
// Liegt in einem Global mit restore_value und bleibt so über Neustarts erhalten. Geschrieben wird nur bei einem
// neuen Ereignis – das passiert selten, der Flash wird dadurch nicht abgenutzt.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <string>
#ifdef USE_ESP32
#include <esp_attr.h>
#include <esp_heap_caps.h>
#include <esp_timer.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include "esphome/core/application.h"
#endif
#include "esphome/core/hal.h"
#include <atomic>
#ifdef USE_ETHERNET
#include <esp_eth.h>
#endif
#ifdef USE_ESP32_CRASH_HANDLER
#include "esphome/components/esp32/crash_handler.h"
#endif

namespace diag {

// millis() ohne "esphome::" davor: beim ESP8266 ist millis() ein Makro, das selbst esphome::millis() einsetzt
inline uint32_t ms_jetzt() { using namespace esphome; return millis(); }


#ifdef USE_ESP8266
static const int N = 8;            // ESP8266: wird nicht gespeichert, nur seit dem Start – spart RAM
#else
static const int N = 20;
#endif

struct Ereignis {
  uint32_t t;        // Unix-Zeit, 0 = Uhrzeit noch unbekannt
  uint32_t ms;       // millis() beim Ereignis (zum Nachtragen der Uhrzeit nach dem Zeitabgleich)
  uint8_t typ;       // 0 Info, 1 gut, 2 Warnung, 3 Fehler
  uint8_t boot;      // Startnummer (untere 8 Bit), zu der das Ereignis gehört
  char txt[46];
};

struct Log {
  uint8_t kopf;      // nächster Schreibplatz
  uint8_t anzahl;
  uint8_t boot;      // aktuelle Startnummer
  uint8_t res;
  Ereignis e[N];
};

// Das Global (diagnose.yaml) ist ein schlichtes uint32_t[290], weil ESPHome die Globals vor den includes
// anlegt und den Typ Log dort noch nicht kennt. L() macht daraus wieder das Protokoll.
// Beim ESP8266 ist das Global kleiner (light.yaml: uint32_t[114]).
template<size_t W> inline Log &L(uint32_t (&roh)[W]) {
  static_assert(sizeof(Log) <= W * sizeof(uint32_t), "Log passt nicht in das Global");
  return *reinterpret_cast<Log *>(roh);
}

// Läuft nur im RAM: hat sich das Protokoll geändert? (für die Anzeige bzw. zum sofortigen Speichern im Flash)
inline bool &geaendert() { static bool g = true; return g; }
inline bool &sichern() { static bool g = false; return g; }

inline uint32_t jetzt() {
  time_t t = ::time(nullptr);
  return t > 1600000000 ? (uint32_t) t : 0;   // vor dem ersten Zeitabgleich steht die Uhr auf 1970
}

// neues Ereignis; liefert seine Kennung (millis, eindeutig gemacht) für serie_*()
inline uint32_t neu(Log &l, uint8_t typ, const char *txt) {
  static uint32_t zuletzt = 0;
  if (l.kopf >= N) l.kopf = 0;
  Ereignis &e = l.e[l.kopf];
  e.t = jetzt();
  uint32_t ms = ms_jetzt();
  if (ms == 0 || ms == zuletzt) ms = zuletzt + 1;
  zuletzt = ms;
  e.ms = ms;
  e.typ = typ;
  e.boot = l.boot;
  strncpy(e.txt, txt, sizeof(e.txt) - 1);
  e.txt[sizeof(e.txt) - 1] = 0;
  l.kopf = (l.kopf + 1) % N;
  if (l.anzahl < N) l.anzahl++;
  geaendert() = true;
  sichern() = true;
  return ms;
}

// Wiederkehrende Aus/An-Paare zusammenfassen, damit sie das Protokoll nicht volllaufen lassen (und Neustarts
// verdrängen): fällt dieselbe Sache innerhalb von 10 min nach der letzten Rückkehr wieder aus, wird kein neues
// Paar geschrieben, sondern ein Sammeleintrag oben gehalten, z. B. "Zähler: 14× weg, max 95 s".
// Gruppen: 0 Netzwerk, 1 Home Assistant, 2 MQTT, 3 Zähler, 4 PV. Nur im RAM – nach einem Neustart beginnt es neu.
struct Serie {
  uint32_t ms;       // Kennung des Eintrags, der fortgeschrieben wird
  uint32_t ende;     // millis der letzten Rückkehr
  uint16_t n;        // Ausfälle in der Serie
  uint32_t max_s;    // längster Ausfall
};
static const uint32_t SERIE_FENSTER = 600000;
inline Serie &serie(int g) { static Serie s[5] = {}; return s[g]; }

inline int finde(Log &l, uint32_t ms) {
  if (ms == 0) return -1;
  for (int k = 0; k < l.anzahl && k < N; k++) {
    const int i = (l.kopf - 1 - k + 2 * N) % N;
    if (l.e[i].ms == ms && l.e[i].boot == l.boot) return i;
  }
  return -1;
}

// Eintrag i herausnehmen (die anderen behalten ihre Reihenfolge)
inline void entfernen(Log &l, int i) {
  Ereignis tmp[N];
  int n = 0;
  const int start = (l.kopf - l.anzahl + 2 * N) % N;
  for (int k = 0; k < l.anzahl && k < N; k++) {
    const int j = (start + k) % N;
    if (j != i) tmp[n++] = l.e[j];
  }
  memset(l.e, 0, sizeof(l.e));
  for (int k = 0; k < n; k++) l.e[k] = tmp[k];
  l.anzahl = n;
  l.kopf = n % N;
}

inline void serie_weg(Log &l, int g, const char *name, const char *txt) {
  Serie &s = serie(g);
  const int i = finde(l, s.ms);
  if (s.n >= 1 && s.ende != 0 && ms_jetzt() - s.ende < SERIE_FENSTER && i >= 0) {
    if (s.n < 9999) s.n++;
    entfernen(l, i);
    char b[46];
    snprintf(b, sizeof(b), "%s: %u× weg, max %u s · jetzt weg", name, (unsigned) s.n, (unsigned) s.max_s);
    s.ms = neu(l, 2, b);
  } else {
    s = Serie{};
    s.n = 1;
    s.ms = neu(l, 2, txt);
  }
}

inline void serie_da(Log &l, int g, const char *name, uint32_t dauer_s, const char *txt) {
  Serie &s = serie(g);
  if (dauer_s > s.max_s) s.max_s = dauer_s;
  s.ende = ms_jetzt();
  if (s.ende == 0) s.ende = 1;
  const int i = finde(l, s.ms);
  if (s.n >= 2 && i >= 0) {
    entfernen(l, i);
    char b[46];
    snprintf(b, sizeof(b), "%s: %u× weg, max %u s", name, (unsigned) s.n, (unsigned) s.max_s);
    s.ms = neu(l, 2, b);
  } else {
    s.ms = neu(l, 1, txt);
  }
}

// Absturzbericht: ESPHome hebt ihn nur bis zum nächsten Neustart auf und gibt ihn einmal an einen Log-Client.
// Beim Start wird er einmal ausgegeben und dabei mitgelesen (logger on_message in diagnose.yaml), gekürzt auf
// Grund, Kern, PC und Backtrace, und im Flash gespeichert – bis zum nächsten Absturz oder "Diagnose zurücksetzen".
inline bool &absturz_sammeln() { static bool b = false; return b; }
inline std::string &absturz_text() { static std::string s; return s; }
inline void absturz_zeile(const char *m) {
  std::string r;
  for (const char *p = m; *p; p++) {
    if (*p == '\033') { while (*p && *p != 'm') p++; if (!*p) break; continue; }   // Farbcodes
    r += *p;
  }
  size_t k = r.find("]: ");
  if (k != std::string::npos) r.erase(0, k + 3);
  while (!r.empty() && (r.back() == '\n' || r.back() == '\r' || r.back() == ' ')) r.pop_back();
  while (!r.empty() && r[0] == ' ') r.erase(0, 1);
  if (r.empty() || r.rfind("Use:", 0) == 0 || r.find("addr2line") != std::string::npos || r[0] == '*') return;
  size_t q = r.find("  (");                       // "(backtrace)", "(fault location)" weglassen
  if (q != std::string::npos) r.erase(q);
  if (absturz_text().size() + r.size() < 560) absturz_text() += r + "\n";
}

// Protokoll leeren (Knopf "Diagnose zurücksetzen"); boot = Startnummer, zu der neue Einträge gehören
inline void leeren(Log &l, uint8_t boot) {
  memset(&l, 0, sizeof(l));
  l.boot = boot;
  geaendert() = true;
  sichern() = true;
}

// Ereignisse dieses Starts ohne Uhrzeit nachtragen, sobald die Uhr stimmt
inline void zeit_nachtragen(Log &l) {
  const uint32_t t = jetzt();
  if (!t) return;
  for (int i = 0; i < l.anzahl && i < N; i++) {
    Ereignis &e = l.e[i];
    if (e.t == 0 && e.boot == l.boot) {
      e.t = t - (ms_jetzt() - e.ms) / 1000;
      geaendert() = true;
    }
  }
}

// Grund des letzten Neustarts: Text und Schwere
inline const char *neustart_grund(uint8_t &typ) {
  typ = 0;
#ifndef USE_ESP32
  return "unbekannt";
#else
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:   return "Strom eingeschaltet";
    case ESP_RST_SW:        return "Software (Update, Neustart-Knopf)";
    case ESP_RST_EXT:       return "Reset-Taste";
    case ESP_RST_DEEPSLEEP: return "Aufwachen aus Tiefschlaf";
    case ESP_RST_PANIC:     typ = 3; return "Absturz (Panic)";
    case ESP_RST_INT_WDT:   typ = 3; return "Watchdog (Interrupt)";
    case ESP_RST_TASK_WDT:  typ = 3; return "Watchdog (Task) – hing fest";
    case ESP_RST_WDT:       typ = 3; return "Watchdog";
    case ESP_RST_BROWNOUT:  typ = 3; return "Spannungseinbruch (Brownout)";
    default:                typ = 2; return "unbekannt";
  }
#endif
}

inline void js_text(std::string &s, const char *t) {
  for (const char *p = t; *p; p++) {
    if (*p == '"' || *p == '\\') { s += '\\'; s += *p; }
    else if ((unsigned char) *p < 0x20) s += ' ';
    else s += *p;
  }
}

// Fürs Dashboard: {"b":Startnummer,"e":[[zeit,typ,"text",boot],…]} – neuestes zuerst
inline std::string json(const Log &l) {
  std::string s;
  s.reserve(80 + l.anzahl * 70);
  char b[40];
  snprintf(b, sizeof(b), "{\"b\":%u,\"e\":[", l.boot);
  s += b;
  for (int i = 0; i < l.anzahl && i < N; i++) {
    const Ereignis &e = l.e[(l.kopf - 1 - i + 2 * N) % N];
    snprintf(b, sizeof(b), "%s[%u,%u,\"", i ? "," : "", (unsigned) e.t, e.typ);
    s += b;
    js_text(s, e.txt);
    snprintf(b, sizeof(b), "\",%u]", e.boot);
    s += b;
  }
  s += "]}";
  return s;
}

#ifdef USE_ESP32
// Watchdog-Spur: Schlägt der Task-Watchdog zu, merkt sich der ESP im Moment davor, welche Prozesse auf den
// Kernen liefen und welcher Programmteil der Hauptschleife zuletzt dran war. Der Speicherbereich (RTC, ohne
// Initialisierung) übersteht den Neustart; diagnose.yaml schreibt die Spur danach ins Ereignisprotokoll.
//   loopTask  = die Hauptschleife hing (zusammen mit "zuletzt: …" der Programmteil)
//   IDLE0/1   = der Kern kam nicht mehr zur Ruhe, ein anderer Prozess (z. B. Netzwerk) hat ihn belegt
struct WdtSpur {
  uint32_t magic;
  char kern[2][16];
  char teil[24];
};
static const uint32_t WDT_MAGIC = 0x57445431;   // "WDT1"

inline WdtSpur &wdt_spur() {
  static RTC_NOINIT_ATTR WdtSpur s;
  return s;
}

inline void kopiere(char *ziel, size_t n, const char *q) {
  size_t i = 0;
  if (q) for (; q[i] && i < n - 1; i++) ziel[i] = q[i];
  ziel[i] = 0;
}

// Für das Ereignisprotokoll nach dem Start; danach ist die Spur verbraucht
inline bool wdt_spur_lesen(char *a, size_t na, char *b, size_t nb) {
  WdtSpur &s = wdt_spur();
  const bool gueltig = s.magic == WDT_MAGIC;
  s.magic = 0;
  if (!gueltig) return false;
  s.kern[0][15] = s.kern[1][15] = s.teil[23] = 0;
#if CONFIG_FREERTOS_NUMBER_OF_CORES > 1
  snprintf(a, na, "Watchdog K0 %.12s · K1 %.12s", s.kern[0], s.kern[1]);
#else
  snprintf(a, na, "Watchdog: lief gerade %.15s", s.kern[0]);
#endif
  if (s.teil[0]) snprintf(b, nb, "Watchdog: zuletzt %.23s", s.teil);
  else b[0] = 0;
  return true;
}

// Speicher-Spur: Der Speicherstand (frei, größter Block, Minimum seit dem Start) wird alle 5 s in den RTC-Speicher
// (ohne Initialisierung) geschrieben. Nach einem Absturz oder Watchdog-Neustart steht er im Ereignisprotokoll –
// so sieht man, ob kurz davor der Speicher knapp war. Nach dem Einschalten ist der Bereich ungültig (Magic).
struct HeapSpur {
  uint32_t magic;
  uint32_t frei, block, min;
  uint32_t link_n;        // Ethernet-Link-Aussetzer seit dem Start, 0xFFFFFFFF = kein Ethernet
  uint32_t link_alter_s;  // letzter Aussetzer vor so vielen Sekunden (beim Merken)
  uint32_t lauf_s;        // Laufzeit seit dem Start
};
static const uint32_t HEAP_MAGIC = 0x48454150;   // "HEAP"

#ifdef USE_ETHERNET
// Ethernet-Link-Aussetzer: zählt jedes "Link weg" des Ethernet-Treibers. Kurze Wackler (unter 5 s) sieht die
// Netzwerk-Überwachung in diagnose.yaml sonst nicht; diagnose-esp32.yaml trägt sie ins Ereignisprotokoll ein.
inline std::atomic<uint32_t> &link_weg() {
  static std::atomic<uint32_t> n{0};
  return n;
}
inline std::atomic<uint32_t> &link_letzte_ms() {
  static std::atomic<uint32_t> t{0};
  return t;
}
inline void link_ereignis(void *, esp_event_base_t, int32_t id, void *) {
  if (id == ETHERNET_EVENT_DISCONNECTED) {
    link_letzte_ms().store((uint32_t) (esp_timer_get_time() / 1000));
    link_weg().fetch_add(1);
  }
}
inline void link_start() {
  static bool ok = false;
  if (!ok) ok = esp_event_handler_register(ETH_EVENT, ESP_EVENT_ANY_ID, &link_ereignis, nullptr) == ESP_OK;
}
#endif

inline HeapSpur &heap_spur() {
  static RTC_NOINIT_ATTR HeapSpur s;
  return s;
}

inline void heap_merken() {
  HeapSpur &s = heap_spur();
  s.frei = (uint32_t) heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
  s.block = (uint32_t) heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL);
  s.min = (uint32_t) heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL);
  const uint32_t jetzt_ms = (uint32_t) (esp_timer_get_time() / 1000);
  s.lauf_s = jetzt_ms / 1000;
#ifdef USE_ETHERNET
  s.link_n = link_weg().load();
  s.link_alter_s = s.link_n ? (jetzt_ms - link_letzte_ms().load()) / 1000 : 0;
#else
  s.link_n = 0xFFFFFFFF;
  s.link_alter_s = 0;
#endif
  s.magic = HEAP_MAGIC;
}

// Für das Ereignisprotokoll nach einem Absturz; danach ist die Spur verbraucht
inline bool heap_spur_lesen(char *a, size_t na, char *b, size_t nb) {
  HeapSpur &s = heap_spur();
  const bool gueltig = s.magic == HEAP_MAGIC;
  s.magic = 0;
  if (!gueltig) return false;
  // Werte begrenzen, damit die Texte sicher in 46 Zeichen passen
  auto kl = [](uint32_t v, uint32_t m) { return (unsigned) (v < m ? v : m); };
  snprintf(a, na, "Heap zuletzt: frei %u, Block %u, min %u kB", kl(s.frei / 1024, 999), kl(s.block / 1024, 999), kl(s.min / 1024, 999));
  if (s.link_n == 0xFFFFFFFF) b[0] = 0;
  else if (s.link_n == 0) snprintf(b, nb, "Link: kein Aussetzer, lief %u h", kl(s.lauf_s / 3600, 99999));
  else snprintf(b, nb, "Link: %ux weg, zuletzt vor %u s, lief %u h", kl(s.link_n, 99), kl(s.link_alter_s, 9999), kl(s.lauf_s / 3600, 999));
  return true;
}

#endif

}  // namespace diag

#ifdef USE_ESP32
// Wird vom ESP-IDF im Watchdog-Interrupt aufgerufen, kurz bevor er neu startet (schwaches Symbol im IDF).
// Nur Speicher lesen und kopieren – keine Ausgaben, keine Speicheranforderung.
extern "C" void esp_task_wdt_isr_user_handler(void) {
  diag::WdtSpur &s = diag::wdt_spur();
  for (int k = 0; k < 2; k++) {
    s.kern[k][0] = '-'; s.kern[k][1] = 0;
#if CONFIG_FREERTOS_NUMBER_OF_CORES > 1
    if (k >= CONFIG_FREERTOS_NUMBER_OF_CORES) continue;
#else
    if (k > 0) continue;
#endif
    TaskHandle_t t = xTaskGetCurrentTaskHandleForCore(k);
    if (t) diag::kopiere(s.kern[k], sizeof(s.kern[k]), pcTaskGetName(t));
  }
  s.teil[0] = 0;
  esphome::Component *c = esphome::App.get_current_component();
  if (c) diag::kopiere(s.teil, sizeof(s.teil), reinterpret_cast<const char *>(c->get_component_log_str()));
  s.magic = diag::WDT_MAGIC;
}
#endif
