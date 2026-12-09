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

// Zeitserver (NTP) zur Laufzeit festlegen: leer = Standard (pool.ntp.org), sonst nur dieser Server (z. B. der Router
// in einem VLAN ohne Internet, oder das Testgerät mit einer Testzeit). Fragt danach sofort neu ab.
#ifdef USE_ESP32
#include "esp_sntp.h"
#elif defined(USE_ESP8266)
#include "sntp.h"
#endif
#include <string>
inline void zs_zeit_neu_holen() {   // sofort neu abfragen (sonst erst beim nächsten Abgleich)
#ifdef USE_ESP32
  esp_sntp_stop();
  esp_sntp_init();
#elif defined(USE_ESP8266)
  sntp_stop();
  sntp_init();
#endif
}
inline void zs_zeitserver(const std::string &wunsch) {
  static std::string eigen;          // muss gültig bleiben, solange SNTP läuft
  static const char *const STD[3] = {"0.pool.ntp.org", "1.pool.ntp.org", "2.pool.ntp.org"};
  std::string s = wunsch;
  while (!s.empty() && s.back() == ' ') s.pop_back();
  while (!s.empty() && s.front() == ' ') s.erase(0, 1);
#ifdef USE_ESP32
  esp_sntp_stop();
  eigen = s;
  for (int i = 0; i < 3; i++) esp_sntp_setservername(i, eigen.empty() ? STD[i] : (i == 0 ? eigen.c_str() : nullptr));
  esp_sntp_init();
#elif defined(USE_ESP8266)
  sntp_stop();
  eigen = s;
  for (int i = 0; i < 3; i++) sntp_setservername(i, (char *) (eigen.empty() ? STD[i] : (i == 0 ? eigen.c_str() : nullptr)));
  sntp_init();
#endif
}
