// Prüft den Zeitserver des Testgeräts (Kalender, Sprungziele, Energieprofil, NTP-Antwort über UDP):
//   g++ -std=c++17 -Wall -I../components/testgeraet test_zeit.cpp -o /tmp/tz -lpthread && /tmp/tz
#include "zeit.h"
#include <arpa/inet.h>
#include <cstdio>
#include <cstdlib>
#include <string>

using namespace tsim;
static int fails = 0;
#define CHECK(x) do { if (!(x)) { printf("FEHLER Zeile %d: %s\n", __LINE__, #x); fails++; } } while (0)

static std::string txt(int64_t t) {
  struct tm m = lokal(t); char b[40];
  strftime(b, sizeof(b), "%d.%m.%Y %H:%M:%S %Z", &m); return b;
}
static int64_t at(int y, int mo, int d, int h, int mi) { struct tm m{}; m.tm_year = y - 1900; m.tm_mon = mo - 1; m.tm_mday = d; m.tm_hour = h; m.tm_min = mi; return aus_lokal(m); }

int main() {
  setenv("TZ", "CET-1CEST,M3.5.0,M10.5.0/3", 1); tzset();
  CHECK(wochentag(0) == 4);
  CHECK(eu_umstellung_utc(2027, true) == tage_aus_datum(2027, 3, 28) * 86400 + 3600);
  CHECK(eu_umstellung_utc(2027, false) == tage_aus_datum(2027, 10, 31) * 86400 + 3600);
  CHECK(eu_umstellung_utc(2026, false) == tage_aus_datum(2026, 10, 25) * 86400 + 3600);
  int64_t t = at(2026, 12, 9, 13, 5);
  struct { int art; const char *soll; } F[] = {
    {S_MITTERNACHT, "09.12.2026 23:58:00 CET"}, {S_MONAT, "31.12.2026 23:58:00 CET"}, {S_JAHR, "31.12.2026 23:58:00 CET"},
    {S_SOMMER, "28.03.2027 01:58:00 CET"}, {S_WINTER, "31.10.2027 02:58:00 CEST"}};
  for (auto &f : F) { std::string s = txt(sprung_ziel(t, f.art)); printf("Sprung %d: %s\n", f.art, s.c_str()); CHECK(s == f.soll); }
  // Kurz vor dem Ziel: nächstes Ereignis, nicht dasselbe nochmal
  int64_t z = sprung_ziel(t, S_MITTERNACHT);
  CHECK(txt(sprung_ziel(z, S_MITTERNACHT)) == "10.12.2026 23:58:00 CET");
  CHECK(txt(sprung_ziel(z + 200, S_MITTERNACHT)) == "10.12.2026 23:58:00 CET");    // nach Mitternacht (00:01)
  CHECK(txt(sprung_ziel(at(2026, 12, 31, 23, 59), S_JAHR)) == "31.12.2027 23:58:00 CET");
  CHECK(txt(sprung_ziel(at(2027, 2, 27, 12, 0), S_MONAT)) == "28.02.2027 23:58:00 CET");
  // Energie: ein Wintertag und ein Sommertag
  Tagesenergie w = energie_zwischen(at(2027, 1, 10, 0, 0), at(2027, 1, 11, 0, 0));
  Tagesenergie s = energie_zwischen(at(2027, 6, 20, 0, 0), at(2027, 6, 21, 0, 0));
  printf("Winter: Bezug %.2f Einsp %.2f PV %.2f · Sommer: Bezug %.2f Einsp %.2f PV %.2f\n", w.bezug, w.einsp, w.pv, s.bezug, s.einsp, s.pv);
  CHECK(w.bezug > s.bezug && s.pv > w.pv && w.bezug > 8 && s.pv > 12);
  Tagesenergie h = energie_zwischen(at(2027, 1, 10, 12, 0), at(2027, 1, 11, 12, 0));   // über Mitternacht
  CHECK(std::fabs(h.bezug - w.bezug) < 0.05);
  // NTP über UDP
  ZeitServer zs; zs.modus = 2; zs.versatz_s = 86400 * 100;
  CHECK(zs.starten(12123)); usleep(100000);
  int so = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in a{}; a.sin_family = AF_INET; a.sin_port = htons(12123); a.sin_addr.s_addr = htonl(0x7f000001);
  uint8_t q[48] = {0}; q[0] = (4 << 3) | 3; q[40] = 0xAB; q[47] = 0xCD;
  struct timeval tv{2, 0}; setsockopt(so, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  sendto(so, q, 48, 0, (struct sockaddr *) &a, sizeof(a));
  uint8_t r[48]; int n = recv(so, r, 48, 0);
  CHECK(n == 48);
  if (n == 48) {
    uint32_t sec = ((uint32_t) r[40] << 24) | (r[41] << 16) | (r[42] << 8) | r[43];
    int64_t unix_t = (int64_t) sec - 2208988800LL;
    printf("NTP: Modus %d, Stratum %d, Zeit %s (echt + %lld s)\n", r[0] & 7, r[1], txt(unix_t).c_str(), (long long) (unix_t - ZeitServer::echt()));
    CHECK((r[0] & 7) == 4 && r[1] == 1 && r[24] == 0xAB && r[31] == 0xCD);
    CHECK(std::llabs(unix_t - ZeitServer::echt() - 86400 * 100) <= 1);
  }
  zs.modus = 0; sendto(so, q, 48, 0, (struct sockaddr *) &a, sizeof(a));
  CHECK(recv(so, r, 48, 0) < 0);   // aus: keine Antwort
  printf(fails ? "%d FEHLER\n" : "alles ok\n", fails);
  return fails != 0;
}
