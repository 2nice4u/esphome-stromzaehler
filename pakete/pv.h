// esphome-stromzaehler – PV-Erzeugung: Antworten der PV-Quellen lesen (pakete/pv.yaml)
#pragma once
#include <cmath>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <string>
#include "esphome/components/json/json_util.h"
#include <esp_log.h>        // esp_log_level_set (Fehlerzeilen der IDF-Netzwerkbibliotheken abschalten)
#include <atomic>
#include <esp_http_client.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#if CONFIG_MBEDTLS_CERTIFICATE_BUNDLE
#include <esp_crt_bundle.h>
#endif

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

// Abfrage in einem eigenen Hintergrundprozess (wie das Ortsnetz-Senden): Die Hauptschleife wartet nie auf die
// PV-Quelle. Sie startet eine Abfrage und holt das Ergebnis in einem späteren Durchlauf ab.
// Übergabe über "zustand": 0 frei, 1 läuft (nur der Hintergrundprozess fasst die Daten an), 2 fertig.
class Hintergrund {
 public:
  bool laeuft() const { return zustand_.load() == 1; }

  // aus der Hauptschleife
  bool starten(const std::string &url, uint32_t timeout_ms) {
    if (zustand_.load() != 0) return false;
    if (task_ == nullptr &&
        xTaskCreate(&Hintergrund::lauf_, "pv", 8192, this, 1, &task_) != pdPASS) {   // TLS (https) braucht Stack
      task_ = nullptr;
      return false;
    }
    url_ = url;
    timeout_ = timeout_ms;
    status_ = 0;
    body_.clear();
    fehler_.clear();
    zustand_.store(1);
    xTaskNotifyGive(task_);
    return true;
  }

  // aus der Hauptschleife: true, wenn ein Ergebnis da war (status 0 = keine Antwort, Grund in fehler)
  bool abholen(int &status, std::string &body, std::string &fehler) {
    if (zustand_.load() != 2) return false;
    status = status_;
    body.swap(body_);
    fehler.swap(fehler_);
    std::string().swap(body_);
    url_.clear();
    zustand_.store(0);
    return true;
  }

 private:
  static void lauf_(void *arg) {
    auto *self = static_cast<Hintergrund *>(arg);
    for (;;) {
      ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
      if (self->zustand_.load() != 1) continue;
      self->abfrage_();
      self->zustand_.store(2);
    }
  }

  void abfrage_() {
    esp_http_client_config_t c = {};
    c.url = url_.c_str();
    c.method = HTTP_METHOD_GET;
    c.timeout_ms = (int) timeout_;
    c.auth_type = HTTP_AUTH_TYPE_BASIC;    // Benutzer/Passwort stehen in der URL
    c.buffer_size = 2048;
    c.buffer_size_tx = 1024;
#if CONFIG_MBEDTLS_CERTIFICATE_BUNDLE
    if (url_.rfind("https://", 0) == 0) c.crt_bundle_attach = esp_crt_bundle_attach;
#endif
    esp_http_client_handle_t h = esp_http_client_init(&c);
    if (h == nullptr) { fehler_ = "zu wenig Speicher"; return; }
    if (esp_http_client_open(h, 0) != ESP_OK) {
      fehler_ = "keine Verbindung";
      esp_http_client_cleanup(h);
      return;
    }
    if (esp_http_client_fetch_headers(h) < 0) {
      fehler_ = "keine Antwort";
    } else {
      status_ = esp_http_client_get_status_code(h);
      body_.reserve(2048);
      char b[512];
      for (;;) {
        int n = esp_http_client_read(h, b, sizeof(b));
        if (n < 0) { fehler_ = "Antwort abgebrochen"; status_ = 0; break; }
        if (n == 0) break;
        if (body_.size() + n > 8192) { fehler_ = "Antwort zu groß"; status_ = 0; break; }
        body_.append(b, n);
      }
    }
    esp_http_client_close(h);
    esp_http_client_cleanup(h);
  }

  std::atomic<uint8_t> zustand_{0};
  TaskHandle_t task_{nullptr};
  std::string url_;
  uint32_t timeout_{3000};
  int status_{0};
  std::string body_;
  std::string fehler_;
};

inline Hintergrund &abfrage() {
  static Hintergrund h;
  return h;
}

}  // namespace pv
