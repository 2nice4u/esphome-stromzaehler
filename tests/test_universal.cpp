// Test des Universal-Lesers (ohne ESPHome):
//   cd tests && python3 sml_testtelegramm.py && g++ -std=c++17 -Wall test_universal.cpp -o /tmp/t && /tmp/t
#include "../zaehler/universal.h"
#include <cassert>
#include <fstream>
#include <iostream>
#include <iterator>
using namespace zu;
static int fails = 0;
#define CHECK(c) do { if (!(c)) { std::cout << "FEHLER Zeile " << __LINE__ << ": " #c "\n"; fails++; } } while (0)
static bool near(double a, double b, double e = 0.01) { return std::fabs(a - b) < e; }
static int feed(Leser &L, const std::string &s, uint32_t &t) { int n = 0; for (unsigned char c : s) { if (L.byte(c, t)) n++; } return n; }
static std::string datei(const char *n) { std::ifstream f(n, std::ios::binary); return std::string((std::istreambuf_iterator<char>(f)), {}); }
// Abfragebetrieb: STX <daten> ETX BCC (BCC = XOR nach STX bis einschließlich ETX)
static std::string modus_c(const std::string &d, int bcc_falsch = 0) {
  uint8_t x = 0; for (unsigned char c : d) x ^= c; x ^= 0x03;
  return std::string("\x02") + d + "\x03" + std::string(1, (char) ((x ^ bcc_falsch) & 0x7f));
}

int main() {
  std::ifstream f("sml.bin", std::ios::binary);
  std::string sml((std::istreambuf_iterator<char>(f)), {});
  uint32_t t = 1000;
  // 1) SML
  { Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    CHECK(L.aktiv() == SML && L.uart.baud == 9600 && L.uart.bits == 8 && L.lk13_init && L.modell == "Logarex LK13BE");
    CHECK(feed(L, sml, t) == 1);
    auto &w = L.werte();
    CHECK(near(w.v[BEZUG], 8412.6789, 1e-4)); CHECK(near(w.v[EINSP], 1903.2345, 1e-4));
    CHECK(near(w.v[LEISTUNG], 1472)); CHECK(near(w.v[P2], -180)); CHECK(near(w.v[U1], 232.1)); CHECK(near(w.v[FREQ], 50.0));
    std::string bad = sml; bad[40] ^= 0x55;
    CHECK(feed(L, bad, t) == 0 && L.fehler == 1);
    std::cout << L.roh.substr(0, 120) << "...\n" << L.status(t) << "\n"; }
  // 2) D0 sendet selbst (eBZ DD3 OD)
  std::string ebz = "/EBZ5DD32R06ETA_107\r\n\r\n1-0:0.0.0*255(1EBZ0100123456)\r\n1-0:1.8.0*255(008412.67890123*kWh)\r\n"
    "1-0:2.8.0*255(001903.23450000*kWh)\r\n1-0:16.7.0*255(-000350.25*W)\r\n1-0:36.7.0*255(000412.10*W)\r\n"
    "1-0:32.7.0*255(232.1*V)\r\n1-0:52.7.0*255(229.4*V)\r\n1-0:72.7.0*255(236.8*V)\r\n1-0:96.5.0*255(001C0104)\r\n!\r\n";
  { Leser L; L.waehlen("eBZ DD3 OD · D0"); L.tick(t);
    CHECK(L.aktiv() == D0_PUSH && L.uart.bits == 7 && L.uart.parity_even);
    CHECK(feed(L, ebz, t) == 1);
    auto w = L.werte();
    CHECK(near(w.v[BEZUG], 8412.6789, 1e-4)); CHECK(near(w.v[LEISTUNG], -350.25)); CHECK(near(w.v[U3], 236.8)); CHECK(!w.da[FREQ]);
    // verstümmelt: eine Ziffer fehlt im Zählerstand -> verworfen, Rest gültig
    std::string b = ebz; size_t p = b.find("008412.67890123"); b.erase(p + 3, 1);
    CHECK(feed(L, b, t) == 1);
    w = L.werte(); CHECK(!w.da[BEZUG] && w.da[EINSP] && L.verworfen == 1);
    // Einheit verstümmelt
    b = ebz; p = b.find("*kWh"); b.replace(p, 4, "*kXh");
    feed(L, b, t); CHECK(!L.werte().da[BEZUG] && L.verworfen == 2);
    // Zählerstand rückwärts -> verworfen
    b = ebz; p = b.find("008412.67890123"); b.replace(p, 15, "008411.67890123");
    feed(L, b, t); CHECK(!L.werte().da[BEZUG] && L.verworfen == 3);
    // ETX + BCC nach "!" darf das nächste Telegramm nicht stören
    std::string e2 = ebz; e2.pop_back(); e2.pop_back(); e2 += "\x03" "Q";
    CHECK(feed(L, e2 + ebz, t) == 2); }
  // 3) EasyMeter Q3D: 1.7.255 saldiert, Phasen 21/41/61
  { Leser L; L.waehlen("EasyMeter Q3D · D0"); L.tick(t);
    std::string q = "/ESY5Q3DA1024 V3.03\r\n\r\n1-0:0.0.0*255(1ESY1160123456)\r\n1-0:1.8.0*255(00008412.6789103*kWh)\r\n"
      "1-0:2.8.0*255(00001903.2345678*kWh)\r\n1-0:21.7.255*255(-000120.23*W)\r\n1-0:41.7.255*255(000050.10*W)\r\n"
      "1-0:61.7.255*255(000020.00*W)\r\n1-0:1.7.255*255(-000050.13*W)\r\n!\r\n";
    CHECK(feed(L, q, t) == 1);
    auto w = L.werte(); CHECK(near(w.v[LEISTUNG], -50.13)); CHECK(near(w.v[P1], -120.23)); CHECK(near(w.v[BEZUG], 8412.6789, 1e-3)); }
  // 4) Logarex mit Vortageswerten (*96..*99) und kurzer Schreibweise
  { Leser L; L.waehlen("Logarex LK13BE (D0) · D0"); L.tick(t);
    std::string lg = "/LOG5LK13BE803039\r\n1-0:1.8.0*255(001234.5678*kWh)\r\n1-0:1.8.0*96(00012.3*kWh)\r\n1-0:1.8.0*97(00099.9*kWh)\r\n"
      "1-0:16.7.0*255(000412*W)\r\n!\r\n";
    CHECK(feed(L, lg, t) == 1); CHECK(near(L.werte().v[BEZUG], 1234.5678, 1e-4)); CHECK(near(L.werte().v[LEISTUNG], 412)); }
  // 5) D0 Anfrage mit Baudwechsel (Mode C), Tarife statt 1.8.0
  { Leser L; L.waehlen("Elster AS1440 · D0 Anfrage"); L.tick(t);
    CHECK(L.aktiv() == D0_SCHNELL && L.uart.baud == 300);
    L.uart_neu = false; t += 2000; L.tick(t);
    CHECK(L.ausgabe == "/?!\r\n"); L.ausgabe.clear();
    t += 300; feed(L, "/ELS5AS1440-0001\r\n", t);
    CHECK(L.ausgabe == std::string("\x06" "050\r\n")); L.ausgabe.clear();
    t += 100; L.tick(t); CHECK(L.uart.baud == 300);
    t += 400; L.tick(t); CHECK(L.uart.baud == 9600 && L.uart_neu); L.uart_neu = false;
    std::string d = modus_c("1.8.1(012345.678*kWh)\r\n1.8.2(000100.000*kWh)\r\n2.8.0(000555.500*kWh)\r\n1.7.0(01.234*kW)\r\n2.7.0(00.000*kW)\r\n32.7.0(231.0*V)\r\n!\r\n");
    CHECK(feed(L, d, t) == 1);
    auto w = L.werte(); CHECK(near(w.v[BEZUG], 12445.678, 1e-3)); CHECK(near(w.v[EINSP], 555.5)); CHECK(near(w.v[LEISTUNG], 1234)); CHECK(near(w.v[U1], 231.0));
    t += 300; L.tick(t); CHECK(L.uart.baud == 300);
    t += 1000; L.tick(t); CHECK(L.ausgabe.empty());               // nächste Abfrage erst nach abfrage_ms
    t += 60000; L.tick(t); CHECK(L.ausgabe == "/?!\r\n"); }
  // 6) D0 Anfrage 300 (Iskra MT174): ACK ohne Baudwechsel
  { Leser L; L.waehlen("Iskra MT174 · D0 Anfrage 300"); L.tick(t);
    t += 2000; L.tick(t); L.ausgabe.clear();
    feed(L, "/ISk5MT174-0001\r\n", t); CHECK(L.ausgabe == std::string("\x06" "000\r\n"));
    t += 1000; L.tick(t); CHECK(L.uart.baud == 300);
    CHECK(feed(L, modus_c("1.8.0(0011404.409*kWh)\r\n2.8.0(0015608.962*kWh)\r\n!\r\n"), t) == 1);
    CHECK(near(L.werte().v[BEZUG], 11404.409)); }
  // 7) Automatische Erkennung: SML-Zähler wird im ersten Schritt erkannt
  { Leser L; L.waehlen("Automatisch erkennen"); L.tick(t); CHECK(L.aktiv() == SML && L.modell.empty());
    CHECK(feed(L, sml, t) == 1); t += 60000; L.tick(t); CHECK(L.aktiv() == SML);
    std::cout << L.status(t) << "\n"; }
  // 8) Automatische Erkennung: D0-Zähler (sendet selbst) -> nach 15 s ohne SML auf D0 umschalten
  { Leser L; L.waehlen("Automatisch erkennen"); L.tick(t);
    t += 16000; L.tick(t); CHECK(L.aktiv() == D0_PUSH && L.uart_neu);
    CHECK(feed(L, ebz, t) == 1); t += 30000; L.tick(t); CHECK(L.aktiv() == D0_PUSH);
    std::cout << L.status(t) << "\n";
    // kommt 2 min nichts mehr, beginnt die Suche erneut
    t += 125000; L.tick(t); CHECK(L.aktiv() != D0_PUSH); }
  // 9) Automatisch: Anfrage-Zähler wird gefunden
  { Leser L; L.waehlen("Automatisch erkennen"); L.tick(t);
    t += 16000; L.tick(t); t += 16000; L.tick(t); CHECK(L.aktiv() == D0_SCHNELL);
    t += 2000; L.ausgabe.clear(); L.tick(t); CHECK(L.ausgabe == "/?!\r\n"); L.ausgabe.clear();
    feed(L, "/ISk5MT174-0001\r\n", t); t += 500; L.tick(t); CHECK(L.uart.baud == 9600);
    CHECK(feed(L, modus_c("1.8.0(0011404.409*kWh)\r\n!\r\n"), t) == 1);
    t += 40000; L.tick(t); CHECK(L.aktiv() == D0_SCHNELL); }
  // 10) Start mit großer Uhrzeit (Host/ESP nach langer Laufzeit): erste Phase muss volle 15 s dauern
  { Leser L; L.waehlen("Automatisch erkennen"); uint32_t big = 4000000000u;
    L.tick(big); CHECK(L.aktiv() == SML); L.tick(big + 10000); CHECK(L.aktiv() == SML);
    L.tick(big + 16000); CHECK(L.aktiv() == D0_PUSH); }
  // 11) Fehlerquote über die letzten 1000 Telegramme und Fehlergründe
  { Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    CHECK(std::isnan(L.fehlerquote()));
    for (int i = 0; i < 9; i++) feed(L, sml, t);
    std::string bad = sml; bad[40] ^= 0x55; feed(L, bad, t);
    CHECK(L.fehler == 1 && L.fehler_je[F_PRUEFSUMME] == 1 && L.letzter_fehler == F_PRUEFSUMME);
    CHECK(near(L.fehlerquote(), 10.0) && L.fenster_anzahl() == 10);
    std::string st = L.status(t);
    CHECK(st.find("Fehlerquote 10,0 %") != std::string::npos && st.find("1× Prüfsumme") != std::string::npos);
    std::cout << st << "\n";
    // kurzer Status für Home Assistant: ohne Zähler, nur Zustand
    CHECK(L.status_kurz(t) == "SML 9600 8N1 · in Ordnung");          // unter 100 Telegrammen noch keine Warnung
    for (int i = 0; i < 89; i++) feed(L, sml, t);
    std::string k = L.status_kurz(t);
    CHECK(k == "SML 9600 8N1 · in Ordnung");                           // 99 Telegramme: noch nicht
    feed(L, sml, t);
    k = L.status_kurz(t);
    CHECK(k == "SML 9600 8N1 · Fehler häufen sich (1 % der letzten 100)" && k.find("vor ") == std::string::npos);
    std::cout << k << "\n";
    for (int i = 0; i < 1000; i++) feed(L, sml, t);      // fehlerhaftes Telegramm fällt aus dem Fenster
    CHECK(L.fenster_anzahl() == 1000 && near(L.fehlerquote(), 0.0) && L.fehler == 1);
    CHECK(L.status_kurz(t) == "SML 9600 8N1 · in Ordnung");
    CHECK(L.status_kurz(t + 10000) == L.status_kurz(t));              // ändert sich nicht mit der Zeit
    CHECK(L.status_kurz(t + 31000).find("keine Telegramme mehr") != std::string::npos);
    L.waehlen("Automatisch erkennen"); CHECK(std::isnan(L.fehlerquote())); }
  // 12) D0: abgebrochenes Telegramm zählt als Fehler mit Grund
  { Leser L; L.waehlen("Iskra MT174 · D0 Anfrage"); L.tick(t);
    t += 2000; L.tick(t); L.ausgabe.clear();
    feed(L, "/ISk5MT174-0001\r\n", t); t += 500; L.tick(t);
    feed(L, "\x02" "1.8.0(0011404.4", t); t += 11000; L.tick(t);
    CHECK(L.fehler_je[F_ABGEBROCHEN] == 1 && near(L.fehlerquote(), 100.0)); }
  // 13) D0-Prüfsumme (BCC) im Abfragebetrieb: falsch -> verworfen, fehlt -> nach 1,5 s verworfen
  { Leser L; L.waehlen("Iskra MT174 · D0 Anfrage 300"); L.tick(t);
    t += 2000; L.tick(t); L.ausgabe.clear();
    feed(L, "/ISk5MT174-0001\r\n", t); t += 1000; L.tick(t);
    CHECK(feed(L, modus_c("1.8.0(0011404.409*kWh)\r\n!\r\n", 0x11), t) == 0);
    CHECK(L.fehler_je[F_BCC] == 1 && !L.werte().da[BEZUG]);
    t += 61000; L.tick(t); L.ausgabe.clear(); feed(L, "/ISk5MT174-0001\r\n", t); t += 1000; L.tick(t);
    CHECK(feed(L, "\x02" "1.8.0(0011404.409*kWh)\r\n!\r\n", t) == 0);   // ETX + BCC kommen nie
    t += 2000; CHECK(!L.tick(t)); CHECK(L.fehler_je[F_BCC] == 2);
    t += 61000; L.tick(t); L.ausgabe.clear(); feed(L, "/ISk5MT174-0001\r\n", t); t += 1000; L.tick(t);
    CHECK(feed(L, modus_c("1.8.0(0011405.000*kWh)\r\n!\r\n"), t) == 1 && near(L.werte().v[BEZUG], 11405.0)); }
  // 14) D0 sendet selbst ohne "!": nach 1,5 s Pause liefert tick() das Telegramm
  { Leser L; L.waehlen("eBZ DD3 OD · D0"); L.tick(t);
    std::string ohne = ebz.substr(0, ebz.find("!\r\n"));
    CHECK(feed(L, ohne, t) == 0); t += 500; CHECK(!L.tick(t));
    t += 1500; CHECK(L.tick(t)); CHECK(near(L.werte().v[LEISTUNG], -350.25) && L.telegramme == 1); }
  // 15) SML: Escape-Folge 1b1b1b1b in den Daten und zweibytiges Längenfeld
  { Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    std::string esc = datei("sml_esc.bin");
    CHECK(esc.find(std::string(8, '\x1b')) != std::string::npos);
    CHECK(feed(L, esc, t) == 1 && L.fehler == 0);
    CHECK(near(L.werte().v[BEZUG], 8412.6789, 1e-4) && near(L.werte().v[FREQ], 50.0));
    CHECK(feed(L, sml + esc + sml, t) == 3); }
  // 16) SML: falsche Einheit wird verworfen, nur unbekannte Codes sind kein Erfolg
  { Leser L; L.waehlen("Logarex LK13BE · SML"); L.tick(t);
    CHECK(feed(L, datei("sml_einheit.bin"), t) == 1);
    CHECK(!L.werte().da[LEISTUNG] && L.werte().da[BEZUG] && L.verworfen == 1);
    L.roh_abholen();   // ESP8266: Rohdaten-Text nur nach einer Abfrage
    CHECK(feed(L, datei("sml_unbekannt.bin"), t) == 0 && L.fehler_je[F_OHNE_WERTE] == 1);
    CHECK(L.roh.find("1-0:96.50.1") != std::string::npos);   // Rohdaten trotzdem sichtbar
#ifdef USE_ESP8266
    const std::string alt = L.roh;
    CHECK(feed(L, datei("sml_einheit.bin"), t) == 1 && L.roh == alt);   // ohne Abfrage kein neuer Text
#endif
  }
  // 17) millis()-Überlauf nach 49,7 Tagen: Abfragen, Baudwechsel und Zeitüberschreitungen laufen weiter
  { uint32_t tt = 0xFFFFFFFFu - 20000;           // 20 s vor dem Überlauf
    Leser L; L.waehlen("Iskra MT174 · D0 Anfrage 300"); L.tick(tt);
    int ok = 0;
    for (int runde = 0; runde < 4; runde++) {     // 4 Abfragen à ~65 s, die zweite liegt über dem Überlauf
      for (int i = 0; i < 400 && L.ausgabe.find("/?!") == std::string::npos; i++) { tt += 200; L.tick(tt); }
      CHECK(L.ausgabe.find("/?!") != std::string::npos);
      L.ausgabe.clear();
      feed(L, "/ISk5MT174-0001\r\n", tt);
      for (int i = 0; i < 10; i++) { tt += 100; L.tick(tt); }
      ok += feed(L, modus_c("1.8.0(00114" + std::to_string(10 + runde) + ".409*kWh)\r\n!\r\n"), tt);
    }
    CHECK(ok == 4 && L.fehler == 0);
    // SML: Momentanwert-Zeitstempel und Telegrammzählung über den Überlauf
    Leser S; S.waehlen("Logarex LK13BE · SML"); uint32_t ts = 0xFFFFFFFFu - 1500; S.tick(ts);
    CHECK(feed(S, sml, ts) == 1); ts += 3000; S.tick(ts); CHECK(feed(S, sml, ts) == 1 && S.fehler == 0);
    // D0-Push ohne "!": Pausenerkennung über den Überlauf
    Leser P; P.waehlen("eBZ DD3 OD · D0"); uint32_t tp = 0xFFFFFFFFu - 500; P.tick(tp);
    feed(P, ebz.substr(0, ebz.find("!\r\n")), tp); tp += 2000; CHECK(P.tick(tp)); }
  // Zählererkennung: SML-Server-ID und D0-Kennung
  { Leser L; uint32_t t = 0; L.waehlen("x · SML");
    CHECK(feed(L, datei("sml.bin"), t) >= 1 && L.erkannt_text == "Landis+Gyr (LGZ) · 1 LGZ 00 5152 4694");
    Leser D; D.waehlen("x · D0");
    feed(D, "/LOG5LK13BE803039\r\n\r\n1-0:1.8.0*255(001234.5678*kWh)\r\n!\r\n", t);
    CHECK(D.erkannt_text == "Logarex (LOG) · LK13BE803039");
    Leser E; E.waehlen("x · D0");
    feed(E, "/ISk5\\2MT174-0001\r\n\r\n1-0:1.8.0*255(001234.5678*kWh)\r\n!\r\n", t);
    CHECK(E.erkannt_text == "Iskraemeco (ISK) · MT174-0001");
    Leser X; X.waehlen("x · D0");
    feed(X, "/XYZ5ABC\r\n\r\n1-0:1.8.0*255(001234.5678*kWh)\r\n!\r\n", t);
    CHECK(X.erkannt_text == "Hersteller XYZ · ABC"); }
  // Automatisch erkennen: Suchanzeige und Fund
  { Leser L; L.waehlen("Automatisch erkennen"); uint32_t t = 1000; L.tick(t);
    std::string st = L.status(t + 3000);
    CHECK(L.sucht() && st.find("Suche: ") == 0 && st.find("noch 12 s") != std::string::npos
          && st.find("Runde 1") != std::string::npos && st.find("0 Bytes") != std::string::npos);
    Modus m = D0_300;
    CHECK(!L.fund_abholen(m));
    CHECK(feed(L, datei("sml_einheit.bin"), t) == 1 && !L.sucht());
    CHECK(L.fund_abholen(m) && m == SML && !L.fund_abholen(m));   // nur einmal
    CHECK(L.status(t).find("erkannt: ") == 0); }
  std::cout << (fails ? "TESTS FEHLGESCHLAGEN: " : "alle Tests ok ") << fails << "\n";
  return fails != 0;
}
