// esphome-stromzaehler – PV-Erzeugung: Antworten der PV-Quellen lesen (pakete/pv.yaml)
#pragma once
#include <cmath>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <string>
#include "esphome/components/json/json_util.h"
#include <esp_log.h>        // esp_log_level_set (Fehlerzeilen der IDF-Netzwerkbibliotheken abschalten)

namespace pv {

// Abstand bis zur nächsten Abfrage nach n Fehlern in Folge (takt = eingestellter Takt in ms).
// Gibt bei weniger als 3 Fehlern den normalen Takt zurück.
inline uint32_t pause_ms(uint8_t n, uint32_t takt) {
  if (n >= 7) return 300000;
  if (n >= 5) return 120000;
  if (n >= 3) return 60000;
  return takt;
}


struct Ergebnis {
  bool ok = false;
  float leistung = NAN;    // W
  float gesamt = NAN;      // kWh
  int wr = 0;              // Wechselrichter
  int erreichbar = 0;      // davon gerade erreichbar
  std::string namen;
  std::string fehler;
};

// Energie mit Einheit ("Wh"/"kWh"/"MWh") in kWh
inline float in_kwh(float v, const char *u) {
  if (std::isnan(v) || u == nullptr) return v;
  if (strcmp(u, "Wh") == 0) return v / 1000.0f;
  if (strcmp(u, "MWh") == 0) return v * 1000.0f;
  return v;
}

// OpenDTU: GET /api/livedata/status
// {"inverters":[{"name":…,"reachable":…},…],"total":{"Power":{"v":…,"u":"W"},"YieldDay":{…},"YieldTotal":{"v":…,"u":"kWh"}}}
inline Ergebnis opendtu(const std::string &body) {
  Ergebnis e;
  bool gelesen = esphome::json::parse_json(body, [&e](JsonObject root) -> bool {
    JsonObject total = root["total"];
    if (total.isNull()) {
      e.fehler = "keine OpenDTU-Antwort";
      return false;
    }
    e.leistung = total["Power"]["v"] | NAN;
    e.gesamt = in_kwh(total["YieldTotal"]["v"] | NAN, total["YieldTotal"]["u"] | "kWh");
    JsonArray liste = root["inverters"];   // erst in eine Variable, sonst warnt GCC 14 (dangling reference)
    for (JsonObject i : liste) {
      e.wr++;
      if (i["reachable"] | false) e.erreichbar++;
      if (!e.namen.empty()) e.namen += ", ";
      e.namen += (const char *) (i["name"] | "?");
    }
    e.ok = true;
    return true;
  });
  if (!gelesen && e.fehler.empty()) e.fehler = "Antwort nicht lesbar";
  return e;
}

// Adresse aus dem Dashboard in eine URL: "192.168.1.5" -> "http://192.168.1.5"; Benutzer/Passwort als
// http://benutzer:passwort@host (esp_http_client macht daraus die Anmeldung)
inline std::string url_teil(const std::string &s) {
  std::string o;
  char b[4];
  for (unsigned char c : s) {
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') o += (char) c;
    else { snprintf(b, sizeof(b), "%%%02X", c); o += b; }
  }
  return o;
}
inline std::string basis_url(std::string adr, const std::string &user, const std::string &pw) {
  while (!adr.empty() && (adr.back() == '/' || adr.back() == ' ')) adr.pop_back();
  while (!adr.empty() && adr.front() == ' ') adr.erase(0, 1);
  std::string schema = "http://";
  if (adr.rfind("http://", 0) == 0) adr.erase(0, 7);
  else if (adr.rfind("https://", 0) == 0) { adr.erase(0, 8); schema = "https://"; }
  if (!user.empty()) adr = url_teil(user) + ":" + url_teil(pw) + "@" + adr;
  return schema + adr;
}

// JSON-Text sicher einbetten
inline std::string js(const std::string &s) {
  std::string o;
  for (char c : s) {
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if ((unsigned char) c >= 0x20) o += c;
  }
  return o;
}

}  // namespace pv
