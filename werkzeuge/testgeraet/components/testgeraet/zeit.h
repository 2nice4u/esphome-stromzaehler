// Testgerät – Zeitserver (NTP, UDP-Port 123) mit Testzeit: liefert dem Prüfling eine verschobene Uhrzeit, um
// Mitternacht, Monats- und Jahreswechsel sowie die Zeitumstellung in wenigen Minuten durchzuspielen.
// Läuft auf dem ESP32 (lwIP) und am PC (Test, Port frei wählbar). Die Kalender-Rechnungen sind ohne Zeitzone
// testbar; die lokale Zeit (Europe/Berlin) rechnet zeit.h selbst, unabhängig von der Zeitzone des Geräts.
#pragma once
#include <atomic>
#include <cstdint>
#include <cstring>
#include <ctime>
#include <cmath>
#include <pthread.h>
#include <sys/time.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <unistd.h>

namespace tsim {

// ---------------------------------------------------------------- Kalender (H. Hinnant), UTC
inline int64_t tage_aus_datum(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned) (y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int64_t) doe - 719468;
}
inline int wochentag(int64_t tage) { return (int) ((tage % 7 + 11) % 7); }   // 0 = Sonntag (1970-01-01 war Donnerstag)
// Zeitumstellung in der EU: letzter Sonntag im März bzw. Oktober um 01:00 UTC
inline int64_t eu_umstellung_utc(int jahr, bool sommer) {
  const unsigned monat = sommer ? 3 : 10;
  int64_t t = tage_aus_datum(jahr, monat, 31);
  t -= wochentag(t);
  return t * 86400 + 3600;
}

// ---------------------------------------------------------------- Lokale Zeit (Europe/Berlin, eigene Rechnung)
// Bewusst ohne localtime_r/mktime: auf dem ESP32 liefert mktime die Zeitzone nicht zuverlässig (Sprungziele lagen
// eine Stunde daneben). Hier: MEZ (UTC+1) bzw. MESZ (UTC+2) nach der EU-Regel, unabhängig von TZ.
inline bool sommerzeit_utc(int64_t t) {
  time_t x = (time_t) t;
  struct tm g;
  gmtime_r(&x, &g);
  const int y = g.tm_year + 1900;
  return t >= eu_umstellung_utc(y, true) && t < eu_umstellung_utc(y, false);
}
inline struct tm lokal(int64_t t) {
  const int64_t off = sommerzeit_utc(t) ? 7200 : 3600;
  time_t x = (time_t) (t + off);
  struct tm r;
  gmtime_r(&x, &r);
  r.tm_isdst = off == 7200;
  return r;
}
// Felder dürfen überlaufen (mday + 1, mon + 1 …), wie bei mktime
inline int64_t aus_lokal(struct tm tm) {
  int y = tm.tm_year + 1900, mon = tm.tm_mon;
  y += (mon >= 0 ? mon / 12 : -((11 - mon) / 12));
  mon = ((mon % 12) + 12) % 12;
  const int64_t naiv = (tage_aus_datum(y, (unsigned) mon + 1, 1) + (tm.tm_mday - 1)) * 86400 + (int64_t) tm.tm_hour * 3600 +
                       tm.tm_min * 60 + tm.tm_sec;
  return sommerzeit_utc(naiv - 7200) ? naiv - 7200 : naiv - 3600;
}

enum Sprung : int { S_MITTERNACHT = 0, S_MONAT, S_JAHR, S_SOMMER, S_WINTER };
static const int VOR_S = 60;   // Sprung landet 1 Minute vor dem Ereignis (Prüfling holt die Zeit nach 1,5 s neu)

// Ziel eines Sprungs ab der (Test-)Zeit t: 1 Minute vor dem nächsten Ereignis
inline int64_t sprung_ziel(int64_t t, int art) {
  struct tm tm = lokal(t);
  tm.tm_hour = tm.tm_min = tm.tm_sec = 0;
  switch (art) {
    case S_MONAT: tm.tm_mday = 1; tm.tm_mon += 1; break;
    case S_JAHR: tm.tm_mday = 1; tm.tm_mon = 0; tm.tm_year += 1; break;
    case S_SOMMER: case S_WINTER: {
      const int j = lokal(t).tm_year + 1900;
      for (int y = j; y <= j + 1; y++) {
        const int64_t u = eu_umstellung_utc(y, art == S_SOMMER);
        if (u - VOR_S > t) return u - VOR_S;
      }
      return t;
    }
    default: tm.tm_mday += 1; break;   // nächste Mitternacht
  }
  const int64_t z = aus_lokal(tm) - VOR_S;
  return z > t ? z : sprung_ziel(z + VOR_S + 60, art);   // schon in der letzten Minute: das übernächste Ereignis
}

// Tagesprofil für übersprungene Zeit (kWh je Tag, nach Jahreszeit): Verbrauch höher im Winter, PV höher im Sommer;
// gut die Hälfte der PV selbst genutzt (höchstens 80 % des Verbrauchs), der Rest eingespeist
struct Tagesenergie { double bezug, einsp, pv; };
inline Tagesenergie tagesenergie(int tag_im_jahr) {
  const double s = std::cos((tag_im_jahr - 172) / 365.0 * 2 * M_PI);   // +1 Sommeranfang, −1 Winteranfang
  const double verbrauch = 9.0 - 2.0 * s, pv = 7.0 + 6.0 * s;
  const double eigen = std::fmin(0.55 * pv, 0.8 * verbrauch);
  return {verbrauch - eigen, pv - eigen, pv};
}
// Energie zwischen t0 und t1 aufsummieren (tageweise anteilig)
inline Tagesenergie energie_zwischen(int64_t t0, int64_t t1) {
  Tagesenergie e{0, 0, 0};
  int n = 0;
  while (t0 < t1 && n++ < 2000) {
    struct tm tm = lokal(t0);
    struct tm m = tm; m.tm_hour = m.tm_min = m.tm_sec = 0; m.tm_mday += 1;
    const int64_t ende = std::min<int64_t>(aus_lokal(m), t1);
    const double f = (double) (ende - t0) / 86400.0;
    const Tagesenergie d = tagesenergie(tm.tm_yday + 1);
    e.bezug += d.bezug * f; e.einsp += d.einsp * f; e.pv += d.pv * f;
    t0 = ende;
  }
  return e;
}

// ---------------------------------------------------------------- NTP-Server
class ZeitServer {
 public:
  std::atomic<int> modus{0};            // 0 aus (antwortet nicht), 1 echte Zeit, 2 Testzeit
  std::atomic<int64_t> versatz_s{0};    // Testzeit = echte Zeit + versatz
  std::atomic<uint32_t> anfragen{0};

  static int64_t echt() { struct timeval tv; gettimeofday(&tv, nullptr); return tv.tv_sec; }
  static bool echt_gueltig() { return echt() > 1700000000; }   // eigene Uhr gestellt (nach 2023)
  int64_t jetzt() const { return echt() + (modus.load() == 2 ? versatz_s.load() : 0); }

  bool starten(uint16_t port = 123) {
    if (laeuft_) return true;
    port_ = port;
    pthread_attr_t a;
    pthread_attr_init(&a);
    pthread_attr_setstacksize(&a, 4096);
    laeuft_ = pthread_create(&th_, &a, &ZeitServer::thread_, this) == 0;
    pthread_attr_destroy(&a);
    return laeuft_;
  }
  bool laeuft() const { return laeuft_; }

  // Antwort auf eine NTP-Anfrage (48 Byte) bauen – getrennt, damit am PC testbar
  static void antwort(const uint8_t *anf, uint8_t *b, int64_t sek, uint32_t usek) {
    memset(b, 0, 48);
    const uint8_t vn = (anf[0] >> 3) & 7;
    b[0] = (uint8_t) ((0 << 6) | ((vn ? vn : 4) << 3) | 4);   // kein Schaltsekunden-Hinweis, Version wie Anfrage, Server
    b[1] = 1;                                                   // Stratum 1 (eigene Uhr)
    b[2] = anf[2] ? anf[2] : 6;                                 // Abfrageintervall wie angefragt
    b[3] = (uint8_t) -20;                                       // Genauigkeit ~1 µs
    b[11] = 0x10;                                               // Root Dispersion ~0,25 ms
    memcpy(b + 12, "TEST", 4);                                  // Referenz-Kennung
    const uint32_t s = (uint32_t) (sek + 2208988800LL);         // NTP zählt ab 1900
    const uint32_t f = (uint32_t) ((uint64_t) usek * 4294967296ULL / 1000000ULL);
    auto ts = [&](int o) { b[o] = s >> 24; b[o + 1] = s >> 16; b[o + 2] = s >> 8; b[o + 3] = s;
                           b[o + 4] = f >> 24; b[o + 5] = f >> 16; b[o + 6] = f >> 8; b[o + 7] = f; };
    ts(16);                                                     // Referenzzeit
    memcpy(b + 24, anf + 40, 8);                                // Originate = Sendezeit der Anfrage
    ts(32);                                                     // Empfangszeit
    ts(40);                                                     // Sendezeit
  }

 private:
  static void *thread_(void *p) { static_cast<ZeitServer *>(p)->schleife_(); return nullptr; }
  void schleife_() {
    int s = socket(AF_INET, SOCK_DGRAM, 0);
    if (s < 0) { laeuft_ = false; return; }
    struct sockaddr_in a{};
    a.sin_family = AF_INET;
    a.sin_port = htons(port_);
    a.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s, (struct sockaddr *) &a, sizeof(a)) != 0) { close(s); laeuft_ = false; return; }
    uint8_t anf[64], b[48];
    for (;;) {
      struct sockaddr_in von{};
      socklen_t vl = sizeof(von);
      const int n = recvfrom(s, anf, sizeof(anf), 0, (struct sockaddr *) &von, &vl);
      if (n < 48 || modus.load() == 0 || !echt_gueltig()) continue;
      if ((anf[0] & 7) != 3) continue;                          // nur Client-Anfragen
      struct timeval tv;
      gettimeofday(&tv, nullptr);
      const int64_t sek = tv.tv_sec + (modus.load() == 2 ? versatz_s.load() : 0);
      antwort(anf, b, sek, (uint32_t) tv.tv_usec);
      sendto(s, b, 48, 0, (struct sockaddr *) &von, vl);
      anfragen++;
    }
  }
  pthread_t th_{};
  bool laeuft_{false};
  uint16_t port_{123};
};

}  // namespace tsim
