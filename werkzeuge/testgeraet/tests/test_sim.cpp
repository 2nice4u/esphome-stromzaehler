// Prüft die Telegramme des Simulators gegen den echten Leser aus esphome-stromzaehler:
//   g++ -std=c++17 -Wall -I../components/testgeraet -I../../.. test_sim.cpp -o /tmp/ts && /tmp/ts
#include "sim.h"
#include "zaehler/universal.h"
#include <iostream>

using namespace tsim;
static int fails = 0;
#define CHECK(x) do { if (!(x)) { std::cout << "FEHLER Zeile " << __LINE__ << ": " #x "\n"; fails++; } } while (0)

int main() {
  std::mt19937 rng(1);
  Werte w;
  uint32_t t = 1000;
  // 1) SML: jede Fehlerart einzeln, danach muss ein gültiges Telegramm wieder klappen
  for (int m = 0; m < M_ANZAHL; m++) {
    zu::Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    fortschreiben(w, 1234, 1000, rng);
    Bytes b = sml_telegramm(m, w, rng);
    int ok = 0; for (uint8_t c : b) ok += L.byte(c, t);
    Bytes g = sml_telegramm(M_GUT, w, rng);
    int ok2 = 0; for (uint8_t c : g) ok2 += L.byte(c, t);
    const int e = erwartung(m);
    if (e == 0) CHECK(ok == 1); else CHECK(ok == 0);
    if (e == 1) CHECK(L.fehler >= 1);
    CHECK(ok2 == 1);
    if (m == M_GUT) { CHECK(std::fabs(L.werte().v[zu::LEISTUNG] - 1234) < 0.5); CHECK(std::fabs(L.werte().v[zu::BEZUG] - w.bezug_wh / 1000) < 0.001); }
    if (m == M_EINHEIT) CHECK(L.verworfen == 1);
    std::cout << "SML " << modus_name(m) << ": ok=" << ok << " fehler=" << L.fehler << "\n";
  }
  // 2) SML Mix über 500 Telegramme: Zählung stimmt mit der Erwartung überein
  { zu::Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    std::discrete_distribution<int> mix(std::begin(MIX_GEWICHT), std::end(MIX_GEWICHT));
    int soll_ok = 0, soll_fehler = 0, ist = 0;
    for (int i = 0; i < 500; i++) {
      int m = mix(rng); fortschreiben(w, leistung(1, 800, t, rng), 1000, rng);
      if (erwartung(m) == 0) soll_ok++; else if (erwartung(m) == 1) soll_fehler++;
      for (uint8_t c : sml_telegramm(m, w, rng)) ist += L.byte(c, t);
      t += 1000; L.tick(t);
    }
    std::cout << "SML Mix: gültig " << ist << "/" << soll_ok << ", Fehler " << L.fehler << "/" << soll_fehler << "\n";
    CHECK(ist == soll_ok); CHECK((int) L.fehler >= soll_fehler && (int) L.fehler <= soll_fehler + 3); }
  // 3) D0 sendet selbst
  { zu::Leser L; L.waehlen("eBZ DD3 OD · D0"); L.tick(t);
    int ok = 0;
    for (int m : {M_GUT, M_CRC, M_GUT, M_ABGESCHNITTEN, M_GUT, M_EINHEIT, M_GUT}) {
      fortschreiben(w, -350, 1000, rng);
      for (char c : d0_push(m, w, rng)) ok += L.byte((uint8_t) c, t);
      t += 2000; if (L.tick(t)) ok++;
    }
    std::cout << "D0 Push: ok=" << ok << " fehler=" << L.fehler << " verworfen=" << L.verworfen << "\n";
    CHECK(ok >= 4 && std::fabs(L.werte().v[zu::LEISTUNG] + 350) < 0.5); }
  // 4) D0 Abfrage: Leser fragt, Simulator antwortet (Kennung, nach Quittung Datenblock)
  { zu::Leser L; L.waehlen("Iskra MT174 · D0 Anfrage 300"); L.tick(t);
    int ok = 0, gesendet = 0;
    for (int runde = 0; runde < 4; runde++) {
      for (int i = 0; i < 400 && L.ausgabe.find("/?!") == std::string::npos; i++) { t += 200; L.tick(t); }
      CHECK(L.ausgabe.find("/?!") != std::string::npos); L.ausgabe.clear();
      for (char c : std::string(D0_KENNUNG)) L.byte((uint8_t) c, t);
      for (int i = 0; i < 10; i++) { t += 100; L.tick(t); }
      CHECK(L.ausgabe.size() >= 6 && L.ausgabe[0] == 0x06);   // Quittung ACK 0 5 0 CR LF
      L.ausgabe.clear();
      int m = runde == 2 ? M_CRC : M_GUT;
      fortschreiben(w, 900, 60000, rng);
      for (char c : d0_datenblock(m, w, rng)) ok += L.byte((uint8_t) c, t);
      gesendet++;
    }
    std::cout << "D0 Abfrage: ok=" << ok << "/" << gesendet << " BCC-Fehler=" << L.fehler_je[zu::F_BCC] << "\n";
    CHECK(ok == 3 && L.fehler_je[zu::F_BCC] == 1); }
  std::cout << (fails ? "TESTS FEHLGESCHLAGEN: " : "alle Tests ok ") << fails << "\n";
  return fails != 0;
}
