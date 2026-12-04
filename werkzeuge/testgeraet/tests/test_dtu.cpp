// OpenDTU-Simulator am PC starten: g++ -std=c++17 -I../components/testgeraet test_dtu.cpp -o /tmp/td -lpthread && /tmp/td
#include "opendtu.h"
#include <cstdlib>
int main(int argc, char **argv) { tsim::OpenDtuSim s; s.an = true; s.modus = tsim::D_WECHSEL; s.verzoegerung_ms = 1500;
  s.starten(argc > 1 ? atoi(argv[1]) : 8092); for (;;) sleep(1); }
