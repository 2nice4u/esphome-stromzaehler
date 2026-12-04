// esphome-zaehler-testgeraet – OpenDTU-Simulator: eigener kleiner HTTP-Server in einem eigenen Thread
// (BSD-Sockets + pthread – läuft auf dem ESP32 unter ESP-IDF und zum Testen am PC).
//
// Antwortet auf GET /api/livedata/status wie OpenDTU, auf Wunsch absichtlich fehlerhaft. Ein eigener Thread,
// damit „langsam“, „tröpfeln“ und „stumm“ den Rest des Testgeräts nicht aufhalten.
#pragma once
#include <arpa/inet.h>
#include <netinet/in.h>
#include <pthread.h>
#include <sys/socket.h>
#include <unistd.h>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <random>
#include <functional>
#include <string>

namespace tsim {

enum DtuModus : uint8_t {
  D_OK = 0, D_SCHLAEFT, D_500, D_503, D_401, D_KAPUTT, D_LEER, D_OHNE_TOTAL, D_OHNE_POWER, D_RIESIG,
  D_LANGSAM, D_TROPFEN, D_ABBRUCH, D_UNPLAUSIBEL, D_STUMM, D_ANZAHL, D_WECHSEL = 100, D_ZUFALL = 101
};
inline const char *dtu_name(int m) {
  static const char *n[] = {"ok", "schlaeft", "500", "503", "401", "kaputt", "leer", "ohne_total", "ohne_power",
                            "riesig", "langsam", "tropfen", "abbruch", "unplausibel", "stumm"};
  if (m == D_WECHSEL) return "wechsel";
  if (m == D_ZUFALL) return "zufall";
  return m >= 0 && m < D_ANZAHL ? n[m] : "?";
}

class OpenDtuSim {
 public:
  std::atomic<bool> an{false};
  std::atomic<int> modus{D_OK};
  std::atomic<int> leistung_w{650};
  std::atomic<int> verzoegerung_ms{3000};
  std::atomic<uint32_t> anfragen{0};
  std::atomic<int> letzter{-1};          // zuletzt beantworteter Modus
  double gesamt_kwh = 2766.481;
  // weitere Pfade (z. B. /protokoll.csv); true = beantwortet
  std::function<bool(int, const char *)> extra;
  void senden(int c, const std::string &s) { senden_(c, s); }

  bool starten(uint16_t port) {
    if (laeuft_) return true;
    port_ = port;
    pthread_attr_t a;
    pthread_attr_init(&a);
    pthread_attr_setstacksize(&a, 6144);
    laeuft_ = pthread_create(&th_, &a, &OpenDtuSim::thread_, this) == 0;
    pthread_attr_destroy(&a);
    return laeuft_;
  }

 private:
  static void *thread_(void *p) { static_cast<OpenDtuSim *>(p)->schleife_(); return nullptr; }

  void schleife_() {
    int s = socket(AF_INET, SOCK_STREAM, 0);
    int ja = 1;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &ja, sizeof(ja));
    sockaddr_in a{};
    a.sin_family = AF_INET;
    a.sin_port = htons(port_);
    a.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s, (sockaddr *) &a, sizeof(a)) != 0 || listen(s, 2) != 0) { close(s); laeuft_ = false; return; }
    for (;;) {
      int c = accept(s, nullptr, nullptr);
      if (c < 0) { usleep(100000); continue; }
      timeval to{2, 0};
      setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &to, sizeof(to));
      setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, &to, sizeof(to));
      bearbeiten_(c);
      close(c);
    }
  }

  void senden_(int c, const std::string &s) { size_t o = 0; while (o < s.size()) { ssize_t n = send(c, s.data() + o, s.size() - o, 0); if (n <= 0) return; o += n; } }
  void antwort_(int c, int code, const std::string &body, const char *extra = "") {
    const char *txt = code == 200 ? "OK" : code == 401 ? "Unauthorized" : code == 404 ? "Not Found" : code == 500 ? "Internal Server Error" : "Service Unavailable";
    char h[200];
    snprintf(h, sizeof(h), "HTTP/1.1 %d %s\r\nContent-Type: application/json\r\nContent-Length: %u\r\n%sConnection: close\r\n\r\n",
             code, txt, (unsigned) body.size(), extra);
    senden_(c, h);
    senden_(c, body);
  }
  std::string json_(double p, bool erreichbar, double gesamt, bool mit_power = true, int wr = 1) {
    char b[600];
    std::string inv;
    for (int i = 0; i < wr; i++) {
      snprintf(b, sizeof(b), "%s{\"serial\":\"11649123%04d\",\"name\":\"HMS-1600-4T\",\"reachable\":%s,\"producing\":%s,"
               "\"AC\":{\"0\":{\"Power\":{\"v\":%.1f,\"u\":\"W\",\"d\":1}}}}", i ? "," : "", i, erreichbar ? "true" : "false",
               erreichbar ? "true" : "false", p);
      inv += b;
    }
    snprintf(b, sizeof(b), "],\"total\":{%s\"YieldDay\":{\"v\":812,\"u\":\"Wh\",\"d\":0},\"YieldTotal\":{\"v\":%.3f,\"u\":\"kWh\",\"d\":3}},"
             "\"hints\":{\"time_sync\":false,\"radio_problem\":false,\"default_password\":false}}",
             mit_power ? ("\"Power\":{\"v\":" + std::to_string(p) + ",\"u\":\"W\",\"d\":1},").c_str() : "", gesamt);
    return "{\"inverters\":[" + inv + b;
  }

  void bearbeiten_(int c) {
    char buf[512];
    ssize_t n = recv(c, buf, sizeof(buf) - 1, 0);
    if (n <= 0) return;
    buf[n] = 0;
    if (strncmp(buf, "GET /api/livedata/status", 24) != 0) {
      if (!(extra && extra(c, buf))) antwort_(c, 404, "{\"error\":\"not found\"}");
      return;
    }
    if (!an) { antwort_(c, 503, "{\"error\":\"Simulator aus\"}"); return; }
    uint32_t nr = ++anfragen;
    int m = modus;
    if (m == D_WECHSEL) m = (nr - 1) % D_ANZAHL;
    else if (m == D_ZUFALL) m = rng_() % D_ANZAHL;
    letzter = m;
    gesamt_kwh += 0.001;
    const double p = leistung_w + (double) (rng_() % 300) / 10.0;
    switch (m) {
      case D_OK: antwort_(c, 200, json_(p, true, gesamt_kwh)); break;
      case D_SCHLAEFT: antwort_(c, 200, json_(0, false, gesamt_kwh)); break;
      case D_500: antwort_(c, 500, "{\"error\":\"internal\"}"); break;
      case D_503: antwort_(c, 503, "{\"error\":\"busy\"}"); break;
      case D_401: antwort_(c, 401, "", "WWW-Authenticate: Basic realm=\"OpenDTU\"\r\n"); break;
      case D_KAPUTT: antwort_(c, 200, "{\"inverters\":[{\"name\":\"HMS\",\"reachable\":tr"); break;
      case D_LEER: antwort_(c, 200, ""); break;
      case D_OHNE_TOTAL: antwort_(c, 200, "{\"inverters\":[],\"hints\":{}}"); break;
      case D_OHNE_POWER: antwort_(c, 200, json_(p, true, gesamt_kwh, false)); break;
      case D_RIESIG: antwort_(c, 200, json_(p, true, gesamt_kwh, true, 80)); break;
      case D_LANGSAM: usleep(verzoegerung_ms * 1000); antwort_(c, 200, json_(p, true, gesamt_kwh)); break;
      case D_TROPFEN: {
        std::string b = json_(p, true, gesamt_kwh);
        char h[160];
        snprintf(h, sizeof(h), "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %u\r\nConnection: close\r\n\r\n", (unsigned) b.size());
        senden_(c, h);
        for (size_t i = 0; i < b.size(); i += 20) { senden_(c, b.substr(i, 20)); usleep(150000); }
        break;
      }
      case D_ABBRUCH: {
        std::string b = json_(p, true, gesamt_kwh);
        char h[160];
        snprintf(h, sizeof(h), "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %u\r\nConnection: close\r\n\r\n", (unsigned) b.size());
        senden_(c, h);
        senden_(c, b.substr(0, b.size() / 2));
        shutdown(c, SHUT_RDWR);
        break;
      }
      case D_UNPLAUSIBEL: antwort_(c, 200, json_(rng_() % 2 ? -5000 : 1e7, true, 12.3)); break;
      case D_STUMM: usleep(verzoegerung_ms * 3000); break;
      default: antwort_(c, 200, json_(p, true, gesamt_kwh)); break;
    }
  }

  pthread_t th_{};
  bool laeuft_ = false;
  uint16_t port_ = 8080;
  std::minstd_rand rng_{12345};
};

}  // namespace tsim
