// Prüft die Vergleichslogik der Zeitreise (Soll aus Schnappschüssen gegen /tage.csv und "Monate" des Prüflings):
//   g++ -std=c++17 -Wall -I../components/testgeraet test_zeitreise.cpp -o /tmp/tzr && /tmp/tzr
#include "zeitreise.h"
#include <cstdio>
using namespace tsim;
static int fails = 0;
#define CHECK(x) do { if (!(x)) { printf("FEHLER Zeile %d: %s\n", __LINE__, #x); fails++; } } while (0)

static std::string csv_von(const std::vector<ZrTagIst> &t) {
  std::string s = "Datum;Bezug (kWh);Einspeisung (kWh);PV (kWh);Hinweis\r\n";
  for (auto &x : t) {
    int y; unsigned m, d; datum_teile(x.tag, y, m, d);
    char b[120]; auto f = [](bool h, double v) { std::string r; if (h) { char q[20]; snprintf(q, 20, "%.2f", v); r = q; for (auto &c : r) if (c == '.') c = ','; } return r; };
    snprintf(b, sizeof(b), "%04d-%02u-%02u;%s;%s;%s;%s\r\n", y, m, d, f(x.hb, x.b).c_str(), f(x.he, x.e).c_str(), f(x.hp, x.p).c_str(), x.merk ? "unvollständig" : "");
    s += b;
  }
  return s;
}
static std::string chunked(const std::string &s) {   // wie der ESP: Stücke zu 100 Byte
  std::string o; char h[16];
  for (size_t i = 0; i < s.size(); i += 100) { size_t n = std::min<size_t>(100, s.size() - i); snprintf(h, 16, "%zx\r\n", n); o += h; o += s.substr(i, n); o += "\r\n"; }
  return o + "0\r\n\r\n";
}

int main() {
  CHECK(datum_text(tage_aus_datum(2028, 2, 29)) == "29.02.2028");
  // Soll: Start 25.01.2028 (Löschung), Mitternächte 26.01 … 03.02, dazu der 1.2.
  const int64_t d0 = tage_aus_datum(2028, 1, 25);
  std::vector<ZrSchnapp> soll;
  double b = 23000, e = 400, p = 5000;
  for (int i = 1; i <= 9; i++) { b += 10 + i * 0.1; e += 0.5; p += 2; soll.push_back({d0 + i, b, e, p, true, 0}); }
  // Ist: Prüfling hat Starttag markiert, danach Tageswerte = Differenzen (auf 10 Wh gerundet)
  std::vector<ZrTagIst> ist;
  ist.push_back({d0, 4.21, 0.1, 1.0, true, true, true, true});
  for (size_t i = 0; i + 1 < soll.size(); i++)
    ist.push_back({soll[i].tag, (float) (std::round((soll[i + 1].bez - soll[i].bez) * 100) / 100), (float) (std::round((soll[i + 1].ein - soll[i].ein) * 100) / 100),
                   (float) (std::round((soll[i + 1].pv - soll[i].pv) * 100) / 100), true, true, true, false});
  // Monate: laufender Monat Feb genau (Stand am 1.2.), davor Jan nachträglich ab 25.
  const ZrSchnapp &feb = soll[6];   // 01.02.2028
  CHECK(datum_text(feb.tag) == "01.02.2028");
  char mj[300];
  snprintf(mj, sizeof(mj), "{\"k\":[%u,%u],\"i\":[%.2f,22990.00],\"e\":[%.2f,399.00],\"p\":[%.2f,4998.00],\"pa\":[0,25]}",
           (unsigned) ((2028 * 12 + 1) * 32), (unsigned) ((2028 * 12 + 0) * 32 + 25), feb.bez, feb.ein, feb.pv);
  std::string rest = std::string("{\"id\":\"text_sensor-monate\",\"value\":\"") + [&] { std::string s; for (char c : std::string(mj)) { if (c == '"') s += '\\'; s += c; } return s; }() + "\",\"state\":\"x\"}";
  std::string jw; CHECK(json_text_wert(rest, jw)); CHECK(jw == mj);
  auto mon = monate_lesen(jw);
  CHECK(mon.size() == 2 && mon[0].tag == 0 && mon[1].tag == 25);
  auto ist2 = tage_csv_lesen(entchunken(chunked(csv_von(ist))));
  CHECK(ist2.size() == ist.size());
  ZrErwartung erw; erw.erster_tag = d0; erw.monate_anzahl = 2;
  ZrErgebnis r = zr_vergleich(soll, ist2, mon, erw);
  printf("gut: %d Tage, %d Monate, %d Summen, %d Fehler, PV %d\n%s", r.tage_geprueft, r.monate_geprueft, r.summen_geprueft, r.fehler, r.pv, r.meldungen.c_str());
  CHECK(r.fehler == 0 && r.tage_geprueft == 8 && r.monate_geprueft == 1 && r.pv);
  // Fehler einbauen: ein Tag falsch, ein Tag fehlt (Lücke), falsch markiert, Monatsanfang falsch
  auto schlecht = ist2;
  schlecht[3].b += 0.5;
  schlecht[5].merk = true;
  schlecht.erase(schlecht.begin() + 7);
  auto mon2 = mon; mon2[0].tag = 1; mon2[0].i += 1;
  ZrErgebnis r2 = zr_vergleich(soll, schlecht, mon2, erw);
  printf("schlecht: %d Fehler\n%s", r2.fehler, r2.meldungen.c_str());
  CHECK(r2.fehler >= 4);
  CHECK(r2.meldungen.find("nicht fortlaufend") != std::string::npos);
  CHECK(r2.meldungen.find("unvollständig") != std::string::npos);
  CHECK(r2.meldungen.find("nicht genau") != std::string::npos);
  printf("--- Debug-CSV ---\n%s", r.csv.c_str());
  // Wiederkehr nach Stromausfall über den 1.: nachträglich erwartet
  std::vector<ZrSchnapp> s3 = {{tage_aus_datum(2028, 7, 3), 24000, 500, 6000, true, 1}};
  std::vector<ZrMonat> m3 = {{2028 * 12 + 6, 3, 24000.04, 500.0, 6000, true, true, true}};
  ZrErgebnis r3 = zr_vergleich(s3, {}, m3, ZrErwartung());
  CHECK(r3.fehler == 0 && r3.monate_geprueft == 1);
  m3[0].tag = 0;
  CHECK(zr_vergleich(s3, {}, m3, ZrErwartung()).fehler == 1);
  // Ringspeicher Monate: 27 erwartete Anfänge, 25 gespeichert → ältester = drittältester
  {
    std::vector<ZrSchnapp> s4; std::vector<ZrMonat> m4;
    for (int i = 0; i < 27; i++) {
      const int64_t ym = 2028 * 12 + i; const int64_t d = tage_aus_datum((int) (ym / 12), (unsigned) (ym % 12) + 1, 1);
      s4.push_back({d, 1000.0 + i, 10.0 + i, 0, true, 0});
      if (i >= 2) m4.push_back({ym, 0, 1000.0 + i, 10.0 + i, 0, true, true, false});
    }
    ZrErwartung e4; e4.monate_max = 25;
    ZrErgebnis r4 = zr_vergleich(s4, {}, m4, e4);
    printf("Ring: %d Fehler %s", r4.fehler, r4.meldungen.c_str());
    CHECK(r4.fehler == 0 && r4.monate_geprueft == 25);
    m4.erase(m4.begin());   // einer zu wenig
    CHECK(zr_vergleich(s4, {}, m4, e4).fehler >= 2);
  }
  // Monatssumme über einen Sprung: Tage ohne Wert zählen 0, der nachgetragene Tag trägt den Rest
  {
    const int64_t f1 = tage_aus_datum(2028, 2, 1), m1 = tage_aus_datum(2028, 3, 1);
    std::vector<ZrTagIst> t5;
    for (int64_t d = f1; d < m1; d++) t5.push_back({d, 0, 0, 0, false, false, false, false});
    t5[0] = {f1, 10, 1, 0, true, true, false, false};
    t5[25] = {f1 + 25, 200, 20, 0, true, true, false, true};   // nachgetragen
    t5[26] = {f1 + 26, 0.1, 0, 0, true, true, false, true};
    t5[27] = {f1 + 27, 9.9, 0.5, 0, true, true, false, false};
    t5[28] = {f1 + 28, 10, 0.5, 0, true, true, false, false};
    std::vector<ZrMonat> m5 = {{2028 * 12 + 2, 0, 1230, 122, 0, true, true, false}, {2028 * 12 + 1, 0, 1000, 100, 0, true, true, false}};
    ZrErgebnis r5 = zr_vergleich({}, t5, m5, ZrErwartung());
    printf("Summe: %d geprüft, %d Fehler %s", r5.summen_geprueft, r5.fehler, r5.meldungen.c_str());
    CHECK(r5.summen_geprueft == 1 && r5.fehler == 0);
    if (r5.csv.find("24 Tage ohne Wert") == std::string::npos) printf("%s", r5.csv.c_str());
    CHECK(r5.csv.find("24 Tage ohne Wert") != std::string::npos);
    m5[0].i = 1240;
    CHECK(zr_vergleich({}, t5, m5, ZrErwartung()).fehler == 1);
  }
  // PV-Hinweis: Prüfling zählt PV 0, obwohl das Testgerät PV liefert (alter höherer Gesamtertrag)
  {
    const int64_t d0b = tage_aus_datum(2028, 1, 25);
    std::vector<ZrSchnapp> s6; std::vector<ZrTagIst> t6;
    double b6 = 1000, p6 = 100;
    for (int i = 1; i <= 4; i++) { b6 += 9; p6 += 2.5; s6.push_back({d0b + i, b6, 1, p6, true, 0}); }
    for (int i = 1; i <= 3; i++) t6.push_back({d0b + i, 9, 0, 0, true, true, true, false});   // PV 0,00
    ZrErwartung e6; e6.erster_tag = d0b;
    ZrErgebnis r6 = zr_vergleich(s6, t6, {}, e6);
    CHECK(r6.fehler == 3);
    CHECK(r6.meldungen.find("Hinweis: PV beim Prüfling an 3 Tag") != std::string::npos);
    CHECK(zr_vergleich(soll, ist2, mon, erw).meldungen.find("Hinweis") == std::string::npos);
  }
  // PV bei nachträglichem Monatsanfang direkt nach einem Zeitsprung: niedriger = Hinweis, höher = Fehler
  {
    const int64_t d7 = tage_aus_datum(2028, 1, 25);
    std::vector<ZrSchnapp> s7 = {{d7, 23000, 400, 5000, true, 1}};
    std::vector<ZrTagIst> t7 = {{d7 + 1, 1, 0, 1, true, true, true, false}};
    const int64_t ym7 = 2028 * 12 + 0;
    ZrErwartung e7;
    std::vector<ZrMonat> m7 = {{ym7, 25, 23000, 400, 4900, true, true, true}};
    ZrErgebnis r7 = zr_vergleich(s7, t7, m7, e7);
    CHECK(r7.fehler == 0 && r7.hinweise == 1 && r7.monate_geprueft == 1);
    CHECK(r7.csv.find("ok (Hinweis: PV-Stand vom Sprung") != std::string::npos);
    m7[0].p = 5100;
    CHECK(zr_vergleich(s7, t7, m7, e7).fehler == 1);
    m7[0].p = 4900; m7[0].i = 22000;   // Bezug falsch bleibt ein Fehler
    CHECK(zr_vergleich(s7, t7, m7, e7).fehler == 1);
    // nach einem Stromausfall (art 2) ist ein zu niedriger PV-Stand ein Fehler, kein Hinweis
    std::vector<ZrSchnapp> s7b = {{d7, 23000, 400, 5000, true, 2}};
    m7[0].i = 23000; m7[0].p = 4900;
    ZrErgebnis r7b = zr_vergleich(s7b, t7, m7, e7);
    CHECK(r7b.fehler == 1 && r7b.hinweise == 0);
    m7[0].p = 5000;
    CHECK(zr_vergleich(s7b, t7, m7, e7).fehler == 0);
  }
  // Überlauf-Größe: 1827 Tage lesen (chunked, in place) und prüfen, CSV bleibt klein
  {
    const int64_t d8 = tage_aus_datum(2028, 1, 1);
    std::vector<ZrSchnapp> s8; std::vector<ZrTagIst> t8; std::vector<ZrMonat> m8;
    double b8 = 20000, e8 = 300, p8 = 1000;
    s8.push_back({d8, b8, e8, p8, true, 0});
    for (int i = 0; i < 1827; i++) {
      const double db = std::round((9 + (i % 7) * 0.37) * 100) / 100, de = std::round((0.2 + (i % 5) * 0.11) * 100) / 100, dp = std::round((1 + (i % 11) * 0.43) * 100) / 100;
      b8 += db; e8 += de; p8 += dp;
      t8.push_back({d8 + i, (float) db, (float) de, (float) dp, true, true, true, i == 0});
      s8.push_back({d8 + i + 1, b8, e8, p8, true, 0});
    }
    for (auto &x : s8) { int y; unsigned m, d; datum_teile(x.tag, y, m, d); if (d == 1) m8.push_back({(int64_t) y * 12 + m - 1, 0, x.bez, x.ein, x.pv, true, true, true}); }
    const std::string csv8 = csv_von(t8);
    std::string roh8 = chunked(csv8);
    entchunken_inplace(roh8);
    CHECK(roh8 == csv8);
    auto i8 = tage_csv_lesen(roh8);
    CHECK(i8.size() == 1827);
    ZrErwartung ew8; ew8.erster_tag = d8; ew8.tage_anzahl = 1827;
    ZrErgebnis r8 = zr_vergleich(s8, i8, m8, ew8);
    printf("Überlauf-Größe: %d Tage, %d Monate, %d Summen, %d Fehler, CSV %zu Byte %s", r8.tage_geprueft, r8.monate_geprueft, r8.summen_geprueft, r8.fehler, r8.csv.size(), r8.meldungen.c_str());
    CHECK(r8.fehler == 0 && r8.tage_geprueft >= 1820 && r8.csv.size() < 12000);
    CHECK(r8.csv.find("Tage ok (nicht einzeln aufgeführt)") != std::string::npos);
    i8[500].b += 1;   // eine Abweichung wird einzeln aufgeführt
    ZrErgebnis r9 = zr_vergleich(s8, i8, m8, ew8);
    CHECK(r9.fehler >= 1 && r9.csv.find("ABWEICHUNG: Bezug") != std::string::npos);
  }
  printf(fails ? "%d FEHLER\n" : "alles ok\n", fails);
  return fails != 0;
}
