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
#include <esp_system.h>
#endif
#include "esphome/core/hal.h"

namespace diag {

static const int N = 20;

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
static_assert(sizeof(Log) <= 290 * sizeof(uint32_t), "Log passt nicht in das Global");
inline Log &L(uint32_t (&roh)[290]) { return *reinterpret_cast<Log *>(roh); }

// Läuft nur im RAM: hat sich das Protokoll geändert? (für die Anzeige bzw. zum sofortigen Speichern im Flash)
inline bool &geaendert() { static bool g = true; return g; }
inline bool &sichern() { static bool g = false; return g; }

inline uint32_t jetzt() {
  time_t t = ::time(nullptr);
  return t > 1600000000 ? (uint32_t) t : 0;   // vor dem ersten Zeitabgleich steht die Uhr auf 1970
}

inline void neu(Log &l, uint8_t typ, const char *txt) {
  if (l.kopf >= N) l.kopf = 0;
  Ereignis &e = l.e[l.kopf];
  e.t = jetzt();
  e.ms = esphome::millis();
  e.typ = typ;
  e.boot = l.boot;
  strncpy(e.txt, txt, sizeof(e.txt) - 1);
  e.txt[sizeof(e.txt) - 1] = 0;
  l.kopf = (l.kopf + 1) % N;
  if (l.anzahl < N) l.anzahl++;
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
      e.t = t - (esphome::millis() - e.ms) / 1000;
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

}  // namespace diag
