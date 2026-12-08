// esphome-stromzaehler – Hilfsfunktionen für kern.yaml
#pragma once
#include "esphome/core/time.h"

// Fortlaufende Tagesnummer aus dem lokalen Datum (Tage seit 1970-01-01), unabhängig von Sommer-/Winterzeit
inline uint32_t zs_tag(const esphome::ESPTime &t) {
  int y = t.year, m = t.month, d = t.day_of_month;
  y -= m <= 2;
  const int era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned) (y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return (uint32_t) (era * 146097 + (int) doe - 719468);
}

// Monat als fortlaufende Zahl (Jahr * 12 + Monat - 1), z. B. Dezember 2026 = 24323
inline uint32_t zs_monat(const esphome::ESPTime &t) { return (uint32_t) t.year * 12u + t.month - 1u; }

// Kennung eines gespeicherten Monatsanfangs: Monat * 32 + Tag der Aufzeichnung (0 = genau um 0:00 Uhr am 1.,
// sonst der Tag, an dem der Stand nachträglich gemerkt wurde – etwa nach der Installation oder einem Ausfall)
inline uint32_t zs_monat_kennung(const esphome::ESPTime &t, bool genau) {
  return zs_monat(t) * 32u + (genau ? 0u : (uint32_t) t.day_of_month);
}
