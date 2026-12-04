// Beobachter/Belastung am PC gegen einen Prüfling (oder den Mock) laufen lassen:
//   g++ -std=c++17 -I../components/testgeraet test_pruefling.cpp -o /tmp/tp -lpthread && /tmp/tp 192.168.1.50 [user] [pw]
#include "pruefling.h"
#include <cstdio>
int main(int argc, char **argv) {
  if (tsim::Md5::hex("abc") != "900150983cd24fb0d6963f7d28e17f72") { printf("MD5 FEHLER\n"); return 1; }
  tsim::Pruefling p;
  p.ziel(argc > 1 ? argv[1] : "127.0.0.1:8814", argc > 2 ? argv[2] : "", argc > 3 ? argv[3] : "");
  p.beob_takt_s = 2; p.starten();
  p.parallel = 4; p.art = argc > 4 ? atoi(argv[4]) : 1; p.profil = 0; p.last_dauer_s = 8; p.last_start_ms = tsim::jetzt_ms(); p.last_an = true;
  for (int i = 0; i < 12; i++) {
    sleep(1);
    printf("t=%2d erreichbar=%d lz=%u frei=%u loop=%u | normal %u ok %u weg %u 5xx %u fies %u\n", i, (int) p.erreichbar, (unsigned) p.laufzeit,
           (unsigned) p.frei_kb, (unsigned) p.loop_ms, (unsigned) p.n_norm, (unsigned) p.n_ok, (unsigned) p.n_weg, (unsigned) p.n_5xx, (unsigned) p.n_fies);
  }
  std::string c; p.csv([&](const char *t) { c += t; }); printf("CSV (%zu Zeilen):\n%s", p.log_anzahl(), c.substr(0, 400).c_str());
  auto b = p.bilanz(0, 100); printf("Bilanz: n=%u frei_mittel=%.0f loop_max=%u neustarts=%u weg=%u\n", b.n, b.frei_mittel, b.loop_max, b.neustarts, b.weg);
}
