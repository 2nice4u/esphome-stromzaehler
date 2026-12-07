// esphome-stromzaehler – Hilfsfunktionen für die Klima-Pakete (klima-basis.yaml)
#pragma once
#include <cmath>
#include <cstdio>
#include <string>
#include "esphome/core/hal.h"

namespace klima {

// millis() ohne "esphome::" davor: beim ESP8266 ist millis() ein Makro, das selbst esphome::millis() einsetzt
inline uint32_t ms_jetzt() { using namespace esphome; return millis(); }


// Mehrere Sensoren melden ihre Werte mit einer Rangfolge (0 = bevorzugt).
// Genommen wird der beste Sensor, der in den letzten 5 Minuten einen Wert geliefert hat –
// nicht angeschlossene Sensoren melden nie etwas, abgezogene fallen nach 5 Minuten heraus.
struct Quelle {
  static const int N = 6;
  float v[N];
  uint32_t ms[N];
  const char *name[N];
  void melde(int rang, float x, const char *n) {
    if (rang < 0 || rang >= N || std::isnan(x)) return;
    v[rang] = x; ms[rang] = ms_jetzt(); name[rang] = n;
  }
  const char *hole(float &x) const {
    const uint32_t jetzt = ms_jetzt();
    for (int i = 0; i < N; i++)
      if (name[i] != nullptr && jetzt - ms[i] < 300000UL) { x = v[i]; return name[i]; }
    x = NAN;
    return nullptr;
  }
};
inline Quelle &temperatur() { static Quelle q{}; return q; }
inline Quelle &feuchte() { static Quelle q{}; return q; }
inline Quelle &druck() { static Quelle q{}; return q; }

// Taupunkt nach Magnus (über Wasser)
inline float taupunkt(float t, float rh) {
  if (std::isnan(t) || std::isnan(rh) || rh <= 0) return NAN;
  const float a = 17.62f, b = 243.12f;
  const float g = logf(rh / 100.0f) + a * t / (b + t);
  return b * g / (a - g);
}

// Luftdruck alle 10 Minuten merken, 3 Stunden lang (19 Werte)
struct Verlauf {
  float v[19];
  uint8_t n = 0, pos = 0;
  void add(float p) {
    if (std::isnan(p)) return;
    v[pos] = p; pos = (pos + 1) % 19;
    if (n < 19) n++;
  }
  // Änderung auf 3 Stunden hochgerechnet; erst ab 1 Stunde Verlauf
  bool tendenz(float &d3h) const {
    if (n < 7) return false;
    const float neu = v[(pos + 18) % 19], alt = v[(pos + 19 - n) % 19];
    d3h = (neu - alt) * 18.0f / (float) (n - 1);
    return true;
  }
};
inline Verlauf &druckverlauf() { static Verlauf d{}; return d; }

// Zahl für JSON (null bei NAN)
inline std::string jz(float x, int stellen) {
  if (std::isnan(x)) return "null";
  char b[16];
  snprintf(b, sizeof(b), "%.*f", stellen, x);
  return b;
}

// Minuten seit 0:00 als "HH:MM" für JSON (null, wenn unbekannt)
inline std::string uhrzeit(uint16_t m) {
  if (m >= 24 * 60) return "null";
  char b[10];
  snprintf(b, sizeof(b), "\"%02u:%02u\"", (unsigned) (m / 60), (unsigned) (m % 60));
  return b;
}

// Name des Sensors für die Anzeige, z. B. "SHT4x + BMP280" oder "BME280"
inline std::string sensorname(const char *t, const char *h, const char *p) {
  std::string s;
  for (const char *n : {t, h, p}) {
    if (n == nullptr) continue;
    if (s == n || s.find(std::string(" + ") + n) != std::string::npos || s.rfind(std::string(n) + " + ", 0) == 0) continue;
    if (!s.empty()) s += " + ";
    s += n;
  }
  return s;
}

}  // namespace klima
