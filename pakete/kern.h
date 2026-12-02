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
