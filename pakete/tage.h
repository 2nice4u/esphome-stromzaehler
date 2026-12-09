// esphome-stromzaehler – Tageswerte der letzten 5 Jahre (nur ESP32, kommt mit dem Dashboard, siehe tage.yaml)
//
// Je Tag Bezug, Einspeisung und PV-Erzeugung in 10-Wh-Schritten (0–655,34 kWh, 0xFFFF = kein Wert) in einem
// Ringspeicher. Geschrieben wird einmal am Tag um Mitternacht (bzw. beim Nachholen nach einem Ausfall).
// Abrufen: http://<gerät>/tage.csv – je Zeile "Datum;Bezug;Einspeisung;PV;Hinweis", älteste zuerst.
#pragma once
#include <cmath>
#include <cstring>
#include "esphome/core/log.h"
#include "esphome/core/preferences.h"
#include "esphome/components/web_server_base/web_server_base.h"

namespace tage {

static constexpr const char *TAG = "tage";
static constexpr uint16_t N = 1827;               // 5 Jahre (inkl. eines Schalttags)
static constexpr uint16_t LEER = 0xFFFF;
static constexpr uint32_t VERSION = 1;

struct Daten {
  uint32_t version;
  uint32_t letzter_tag;   // Tagesnummer (zs_tag) des neuesten Eintrags, 0 = noch keiner
  uint16_t kopf;          // Index des neuesten Eintrags
  uint16_t anzahl;        // belegte Einträge
  uint8_t ungenau;        // Anfangsstand t0 stammt nicht von Mitternacht (Start, Ausfall)
  uint8_t frei[3];
  float t0[3];            // Zählerstände am Beginn des laufenden Tages: Bezug, Einspeisung, PV (kWh)
  uint16_t w[3][N];       // Tageswerte in 10 Wh
  uint8_t merk[(N + 7) / 8];   // 1 = Wert unvollständig oder nachgetragen
};

inline Daten D;           // ~11 kB, liegt fest im RAM
inline esphome::ESPPreferenceObject pref;
inline bool geladen = false;

inline void leeren_() {
  memset(&D, 0, sizeof(D));
  D.version = VERSION;
  for (int k = 0; k < 3; k++) {
    D.t0[k] = NAN;
    for (int i = 0; i < N; i++) D.w[k][i] = LEER;
  }
}

inline void speichern_() { pref.save(&D); }

// alles löschen (Statistik löschen, z. B. nach einem Test mit Testzeit)
inline void laden();
inline void loeschen() {
  laden();
  leeren_();
  speichern_();
  ESP_LOGW(TAG, "Tageswerte gelöscht");
}

inline void laden() {
  if (geladen) return;
  geladen = true;
  pref = esphome::global_preferences->make_preference<Daten>(0x7A54616Bu /* "zTak" */, true);
  if (!pref.load(&D) || D.version != VERSION || D.kopf >= N || D.anzahl > N) {
    leeren_();
    ESP_LOGI(TAG, "Tageswerte: neu angelegt (%u Tage, %u Byte)", (unsigned) N, (unsigned) sizeof(Daten));
  } else {
    ESP_LOGI(TAG, "Tageswerte: %u Tage gespeichert, neuester Tag %u", (unsigned) D.anzahl, (unsigned) D.letzter_tag);
  }
}


inline uint16_t wert_(float jetzt, float t0) {
  if (std::isnan(jetzt) || std::isnan(t0)) return LEER;
  float v = jetzt - t0;
  if (v < -0.001f) return LEER;                    // Zählerstand gesunken (Zählertausch)
  long n = lroundf((v < 0 ? 0 : v) * 100.0f);
  return (uint16_t) (n > 65534 ? 65534 : n);
}

inline void eintragen_(uint32_t tag, const uint16_t w[3], bool merk) {
  D.kopf = D.anzahl == 0 ? 0 : (uint16_t) ((D.kopf + 1) % N);
  if (D.anzahl < N) D.anzahl++;
  for (int k = 0; k < 3; k++) D.w[k][D.kopf] = w[k];
  if (merk) D.merk[D.kopf / 8] |= (uint8_t) (1u << (D.kopf % 8));
  else D.merk[D.kopf / 8] &= (uint8_t) ~(1u << (D.kopf % 8));
  D.letzter_tag = tag;
}

// Laufend aufrufen (z. B. alle 20 s): Anfangsstände setzen, sobald Uhrzeit und Werte da sind
inline void pruefen(uint32_t heute, const float v[3]) {
  laden();
  bool neu = false;
  if (D.letzter_tag == 0 && heute > 1) { D.letzter_tag = heute - 1; neu = true; }
  for (int k = 0; k < 3; k++)
    if (std::isnan(D.t0[k]) && !std::isnan(v[k])) { D.t0[k] = v[k]; D.ungenau = 1; neu = true; }
  if (neu) speichern_();
}

// Tagesabschluss: heute = neue Tagesnummer, v = Zählerstände jetzt. Um Mitternacht bekommt gestern seinen Wert.
// Nach einem Ausfall über Mitternacht: verpasste Tage ohne Wert, der zuletzt verpasste Tag bekommt alles seit dem
// letzten Abschluss (markiert); ab jetzt zählt der laufende Tag neu (ebenfalls markiert).
inline void abschluss(uint32_t heute, const float v[3]) {
  laden();
  if (heute <= 1) return;
  const uint32_t gestern = heute - 1;
  if (D.letzter_tag == 0) {                         // noch nie gestartet: nur Anfangsstände merken
    D.letzter_tag = gestern;
    for (int k = 0; k < 3; k++) D.t0[k] = v[k];
    D.ungenau = 1;
    speichern_();
    return;
  }
  if (gestern <= D.letzter_tag) return;            // schon erledigt
  const uint32_t luecke = gestern - D.letzter_tag;
  const uint16_t leer[3] = {LEER, LEER, LEER};
  const uint32_t ohne = luecke - 1 > N ? N : luecke - 1;
  for (uint32_t i = 0; i < ohne; i++) eintragen_(gestern - (ohne - i), leer, false);
  uint16_t w[3];
  for (int k = 0; k < 3; k++) w[k] = wert_(v[k], D.t0[k]);
  eintragen_(gestern, w, luecke > 1 || D.ungenau);
  for (int k = 0; k < 3; k++) D.t0[k] = v[k];
  D.ungenau = luecke > 1 ? 1 : 0;
  speichern_();
  ESP_LOGI(TAG, "Tag %u abgeschlossen: Bezug %u, Einspeisung %u, PV %u (10 Wh)%s", (unsigned) gestern, w[0], w[1], w[2],
           luecke > 1 ? " – nach Ausfall nachgetragen" : "");
}

// Tagesnummer -> Datum (Algorithmus von H. Hinnant)
inline void datum_(uint32_t tag, int &y, unsigned &m, unsigned &d) {
  int32_t z = (int32_t) tag + 719468;
  const int32_t era = (z >= 0 ? z : z - 146096) / 146097;
  const uint32_t doe = (uint32_t) (z - era * 146097);
  const uint32_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const uint32_t doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const uint32_t mp = (5 * doy + 2) / 153;
  d = doy - (153 * mp + 2) / 5 + 1;
  m = mp < 10 ? mp + 3 : mp - 9;
  y = (int) yoe + era * 400 + (m <= 2);
}

inline int zahl_(char *o, uint16_t w) {
  if (w == LEER) return 0;
  return sprintf(o, "%u,%02u", (unsigned) (w / 100), (unsigned) (w % 100));
}

// /tage.csv – stückweise gesendet (kein großer Puffer)
class Abruf : public AsyncWebHandler {
 public:
  bool canHandle(AsyncWebServerRequest *r) const override {
    char buf[AsyncWebServerRequest::URL_BUF_SIZE];
    return r->method() == HTTP_GET && r->url_to(buf) == "/tage.csv";
  }
  void handleRequest(AsyncWebServerRequest *r) override {
    httpd_req_t *req = *r;
    httpd_resp_set_type(req, "text/csv; charset=utf-8");
    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    char b[1100];
    int n = sprintf(b, "Datum;Bezug (kWh);Einspeisung (kWh);PV (kWh);Hinweis\r\n");
    const uint16_t anz = D.anzahl;
    const uint32_t letzter = D.letzter_tag;
    const uint16_t kopf = D.kopf;
    for (uint16_t i = 0; i < anz; i++) {
      const uint16_t idx = (uint16_t) ((kopf + N - (anz - 1 - i)) % N);
      int y; unsigned m, d;
      datum_(letzter - (anz - 1 - i), y, m, d);
      n += sprintf(b + n, "%04d-%02u-%02u;", y, m, d);
      n += zahl_(b + n, D.w[0][idx]); b[n++] = ';';
      n += zahl_(b + n, D.w[1][idx]); b[n++] = ';';
      n += zahl_(b + n, D.w[2][idx]); b[n++] = ';';
      if (D.merk[idx / 8] & (1u << (idx % 8))) n += sprintf(b + n, "unvollständig");
      b[n++] = '\r'; b[n++] = '\n';
      if (n > 1000) {
        if (httpd_resp_send_chunk(req, b, n) != ESP_OK) return;
        n = 0;
      }
    }
    if (n) httpd_resp_send_chunk(req, b, n);
    httpd_resp_send_chunk(req, nullptr, 0);
  }
};

inline void abruf_anmelden() {
  laden();
  esphome::web_server_base::global_web_server_base->add_handler(new Abruf());  // NOLINT
}

}  // namespace tage
