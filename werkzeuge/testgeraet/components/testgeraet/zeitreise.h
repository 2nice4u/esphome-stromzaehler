// Testgerät – Zeitreise: Soll-Werte aus dem eigenen Zähler-/OpenDTU-Simulator mit dem vergleichen, was der Prüfling
// als Tages- und Monatswerte gespeichert hat (/tage.csv und Eintrag "Monate"). Reine Logik ohne ESPHome –
// am PC testbar (tests/test_zeitreise.cpp). Den Ablauf (Sprünge, Strom, Abruf) steuert testgeraet.cpp.
#pragma once
#include "psram.h"
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <vector>
#include "zeit.h"

namespace tsim {

// Schnappschuss der Simulator-Zählerstände (kWh): art 0 = Mitternacht (tag = Datum, das um 0:00 beginnt),
// art 1 = Wiederkehr nach Stromausfall (tag = Datum, an dem der Prüfling wieder lief)
struct ZrSchnapp { int64_t tag; double bez, ein, pv; bool an; uint8_t art; };   // art: 0 Mitternacht, 1 Wiederkehr/Sprung, 2 Wiederkehr nach Stromausfall
struct ZrTagIst { int64_t tag; float b, e, p; bool hb, he, hp, merk; };   // float: 1827 Tage passen so in ca. 44 kB
using ZrTagVec = std::vector<ZrTagIst, PsramAlloc<ZrTagIst>>;   // Tageswerte des Prüflings: im PSRAM
struct ZrMonat { int64_t ym; int tag; double i, e, p; bool hi, he, hp; };   // ym = Jahr*12 + Monat-1, tag 0 = genau 0:00 am 1.

inline std::string datum_text(int64_t tag) {
  int64_t z = tag + 719468;
  const int64_t era = (z >= 0 ? z : z - 146096) / 146097;
  const unsigned doe = (unsigned) (z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153, d = doy - (153 * mp + 2) / 5 + 1, m = mp < 10 ? mp + 3 : mp - 9;
  const int y = (int) yoe + (int) era * 400 + (m <= 2);
  char b[32];
  snprintf(b, sizeof(b), "%02u.%02u.%04d", d, m, y);
  return b;
}
inline void datum_teile(int64_t tag, int &y, unsigned &m, unsigned &d) {
  const std::string s = datum_text(tag);
  d = (unsigned) atoi(s.c_str()); m = (unsigned) atoi(s.c_str() + 3); y = atoi(s.c_str() + 6);
}
inline int64_t tag_ym(int64_t tag) { int y; unsigned m, d; datum_teile(tag, y, m, d); return (int64_t) y * 12 + m - 1; }
inline std::string ym_text(int64_t ym) { char b[12]; snprintf(b, sizeof(b), "%02d.%04d", (int) (ym % 12) + 1, (int) (ym / 12)); return b; }

// Antwort mit "Transfer-Encoding: chunked" zusammensetzen (Größenzeilen entfernen)
// Chunked-Antwort in derselben Zeichenkette zusammenschieben (ohne zweite Kopie – spart beim ESP Speicher)
template<class S> inline void entchunken_inplace(S &s) {
  size_t i = 0, o = 0;
  while (i < s.size()) {
    const size_t e = s.find("\r\n", i);
    if (e == std::string::npos) break;
    const long n = strtol(s.c_str() + i, nullptr, 16);
    if (n <= 0 || e + 2 + (size_t) n > s.size()) break;
    if (o != e + 2) memmove(&s[o], &s[e + 2], (size_t) n);   // o liegt immer vor dem Lesestand
    o += (size_t) n;
    i = e + 2 + (size_t) n + 2;
  }
  s.resize(o);
}
inline std::string entchunken(const std::string &s) {
  std::string o = s;
  entchunken_inplace(o);
  return o;
}
// deutsche Zahl ("8,20") oder leer
inline bool zahl_de(const std::string &t, double &v) {
  if (t.empty()) return false;
  std::string x = t;
  for (auto &c : x) if (c == ',') c = '.';
  char *e = nullptr;
  v = strtod(x.c_str(), &e);
  return e != x.c_str();
}
// /tage.csv des Prüflings: "Datum;Bezug (kWh);Einspeisung (kWh);PV (kWh);Hinweis", Datum JJJJ-MM-TT
inline bool zahl_de_z(const char *a, const char *b, double &v) {
  if (a >= b || b - a > 31) return false;
  char x[32];
  size_t n = 0;
  for (const char *p = a; p < b; p++) x[n++] = *p == ',' ? '.' : *p;
  x[n] = 0;
  char *e = nullptr;
  v = strtod(x, &e);
  return e != x;
}
// Liest direkt im Text, ohne Zwischenkopien je Zeile; der Vektor wird einmal in der nötigen Größe angelegt
template<class S> inline ZrTagVec tage_csv_lesen(const S &csv) {
  ZrTagVec r;
  size_t zeilen = 0;
  for (char c : csv) if (c == '\n') zeilen++;
  r.reserve(zeilen + 1);
  const char *p = csv.data(), *ende = p + csv.size();
  while (p < ende) {
    const char *e = static_cast<const char *>(memchr(p, '\n', (size_t) (ende - p)));
    if (e == nullptr) e = ende;
    const char *z = p, *ze = e;
    p = e + 1;
    if (ze > z && ze[-1] == '\r') ze--;
    if (ze - z < 11 || z[4] != '-' || z[7] != '-') continue;
    const char *fa[5], *fe[5];
    int nf = 0;
    const char *a = z;
    for (;;) {
      const char *s = static_cast<const char *>(memchr(a, ';', (size_t) (ze - a)));
      fa[nf] = a; fe[nf] = s ? s : ze; nf++;
      if (s == nullptr || nf == 5) break;
      a = s + 1;
    }
    for (int k = nf; k < 5; k++) fa[k] = fe[k] = ze;
    ZrTagIst t{};
    t.tag = tage_aus_datum(atoi(z), (unsigned) atoi(z + 5), (unsigned) atoi(z + 8));
    double v = 0;
    t.hb = zahl_de_z(fa[1], fe[1], v); t.b = (float) v;
    t.he = zahl_de_z(fa[2], fe[2], v); t.e = (float) v;
    t.hp = zahl_de_z(fa[3], fe[3], v); t.p = (float) v;
    t.merk = fe[4] > fa[4];
    r.push_back(t);
  }
  return r;
}
// "value":"…" aus einer ESPHome-REST-Antwort (Text mit \" und \\ zurückwandeln)
inline bool json_text_wert(const std::string &b, std::string &o) {
  size_t i = b.find("\"value\":\"");
  if (i == std::string::npos) i = b.find("\"state\":\"");
  if (i == std::string::npos) return false;
  i = b.find(":\"", i) + 2;
  o.clear();
  for (; i < b.size(); i++) {
    char c = b[i];
    if (c == '\\' && i + 1 < b.size()) { o += b[++i]; continue; }
    if (c == '"') return true;
    o += c;
  }
  return false;
}
// Liste "[1,2,null,…]" hinter "key":
inline std::vector<std::pair<bool, double>> json_liste(const std::string &j, const char *key) {
  std::vector<std::pair<bool, double>> r;
  const std::string k = std::string("\"") + key + "\":[";
  size_t i = j.find(k);
  if (i == std::string::npos) return r;
  i += k.size();
  while (i < j.size() && j[i] != ']') {
    if (j.compare(i, 4, "null") == 0) { r.push_back({false, 0}); i += 4; }
    else { char *e; double v = strtod(j.c_str() + i, &e); r.push_back({true, v}); i = (size_t) (e - j.c_str()); }
    if (i < j.size() && j[i] == ',') i++;
    else if (i < j.size() && j[i] != ']') i++;
  }
  return r;
}
// Eintrag "Monate" des Prüflings: {"k":[Kennung…],"i":[…],"e":[…],"p":[…],"pa":[…]} – [0] = laufender Monat
inline std::vector<ZrMonat> monate_lesen(const std::string &j) {
  std::vector<ZrMonat> r;
  auto k = json_liste(j, "k"), i = json_liste(j, "i"), e = json_liste(j, "e"), p = json_liste(j, "p");
  for (size_t n = 0; n < k.size(); n++) {
    if (!k[n].first || k[n].second <= 0) continue;
    const uint32_t ken = (uint32_t) k[n].second;
    ZrMonat m{};
    m.ym = ken / 32; m.tag = (int) (ken % 32);
    if (n < i.size()) { m.hi = i[n].first; m.i = i[n].second; }
    if (n < e.size()) { m.he = e[n].first; m.e = e[n].second; }
    if (n < p.size()) { m.hp = p[n].first; m.p = p[n].second; }
    r.push_back(m);
  }
  return r;
}

struct ZrErwartung {
  int64_t erster_tag = 0;      // Tag der Statistik-Löschung: wird als "unvollständig" erwartet
  int monate_anzahl = -1;      // Überlauf: so viele Monatsanfänge (laufender + Vormonate), -1 = nicht prüfen
  int tage_anzahl = -1;        // Überlauf: so viele Tage in /tage.csv, -1 = nicht prüfen
  int64_t monat_aeltester = -1; // Überlauf: ältester gespeicherter Monat (ym), -1 = nicht prüfen
  int monate_max = 0;          // > 0: Ringspeicher mit so vielen Monaten (25) – Anzahl und ältester Monat ergeben
                               // sich aus den erwarteten Monatsanfängen (überschreibt die beiden Werte oben)
};
struct ZrErgebnis {
  int tage_geprueft = 0, monate_geprueft = 0, summen_geprueft = 0, fehler = 0, hinweise = 0;
  bool pv = false;
  std::string meldungen;       // erste Abweichungen, je Zeile
  std::string csv;             // Debug: Tage und Monate mit Soll/Ist
};

static const double ZR_TOL_TAG = 0.03, ZR_TOL_PV = 0.05, ZR_TOL_MONAT = 0.03, ZR_TOL_WIEDER = 0.15;

template<class V = ZrTagVec> inline ZrErgebnis zr_vergleich(const std::vector<ZrSchnapp> &soll, const V &ist,
                               const std::vector<ZrMonat> &monate, const ZrErwartung &erw) {
  ZrErgebnis r;
  char b[300];
  int gemeldet = 0;
  auto fehler = [&](const std::string &t) { r.fehler++; if (gemeldet++ < 12) r.meldungen += t + "\n"; };
  auto f2 = [](bool h, double v) -> std::string { if (!h) return ""; char x[24]; snprintf(x, sizeof(x), "%.2f", v); for (auto &c : x) if (c == '.') c = ','; return x; };
  std::map<int64_t, ZrSchnapp> mitt;   // Mitternachts-Schnappschüsse je Tag
  for (auto &s : soll) if (s.art == 0) mitt[s.tag] = s;
  bool sortiert = true;
  for (size_t n = 1; n < ist.size(); n++) {
    if (ist[n].tag == ist[n - 1].tag) { snprintf(b, sizeof(b), "Tag %s doppelt in /tage.csv", datum_text(ist[n].tag).c_str()); fehler(b); }
    if (ist[n].tag < ist[n - 1].tag) sortiert = false;
  }
  // Suche nach Datum: bei lückenloser Liste direkt über den Abstand, sonst linear (nur im Fehlerfall)
  auto finde = [&](int64_t d) -> const ZrTagIst * {
    if (ist.empty()) return nullptr;
    const int64_t k = d - ist.front().tag;
    if (sortiert && k >= 0 && k < (int64_t) ist.size() && ist[(size_t) k].tag == d) return &ist[(size_t) k];
    for (auto &t : ist) if (t.tag == d) return &t;
    return nullptr;
  };
  for (auto &t : ist) if (t.hp) r.pv = true;
  // Reihenfolge: lückenlos aufsteigend
  for (size_t n = 1; n < ist.size(); n++)
    if (ist[n].tag != ist[n - 1].tag + 1) {
      snprintf(b, sizeof(b), "Tage nicht fortlaufend: %s folgt auf %s", datum_text(ist[n].tag).c_str(), datum_text(ist[n - 1].tag).c_str());
      fehler(b);
      break;
    }
  if (erw.tage_anzahl >= 0 && (int) ist.size() != erw.tage_anzahl) {
    snprintf(b, sizeof(b), "Anzahl Tage %d, erwartet %d", (int) ist.size(), erw.tage_anzahl); fehler(b);
  }
  // Tage: Soll = Differenz zweier Mitternächte, an denen der Prüfling Strom hatte
  r.csv += "# Tage\r\nDatum;Soll Bezug;Ist Bezug;Soll Einsp.;Ist Einsp.;Soll PV;Ist PV;Hinweis Prüfling;Ergebnis\r\n";
  int64_t von = INT64_MAX, bis = INT64_MIN;
  for (auto &kv : mitt) { von = std::min(von, kv.first - 1); bis = std::max(bis, kv.first); }
  // ab dem ältesten gespeicherten Tag (ältere sind beim Überlauf aus dem Ring gefallen – die Anzahl prüft das)
  if (!ist.empty()) { von = ist.front().tag; bis = std::max(bis, ist.back().tag); }
  int pv_null = 0;   // Tage mit PV-Soll, aber 0 beim Prüfling (Hinweis am Ende)
  int leer = 0;   // Tage ohne Soll und ohne Wert (übersprungen) – in der CSV zusammengefasst
  auto leer_raus = [&]() { if (leer) { snprintf(b, sizeof(b), "…;;;;;;;;%d Tage ohne Wert (übersprungen)\r\n", leer); r.csv += b; leer = 0; } };
  // Bei langen Listen (Überlauf, bis 1827 Tage) stehen unauffällige Tage nur gezählt in der CSV (die ersten und letzten 5
  // einzeln) – die Datei bliebe sonst über 100 kB groß und wäre für den ESP zu viel Speicher
  const bool kompakt = ist.size() > 150;
  int ok_n = 0;
  auto ok_raus = [&]() { if (ok_n) { snprintf(b, sizeof(b), "…;;;;;;;;%d Tage ok (nicht einzeln aufgeführt)\r\n", ok_n); r.csv += b; ok_n = 0; } };
  for (int64_t d = von; d <= bis && d - von < 4000; d++) {
    auto a = mitt.find(d), z = mitt.find(d + 1);
    const ZrTagIst *ii = finde(d);
    const bool hat_soll = a != mitt.end() && z != mitt.end() && a->second.an && z->second.an;
    if (!hat_soll && ii == nullptr) continue;
    const ZrTagIst t = ii != nullptr ? *ii : ZrTagIst{d, 0, 0, 0, false, false, false, false};
    if (!hat_soll && !t.hb && !t.he && !t.hp && !t.merk && d != erw.erster_tag) { ok_raus(); leer++; continue; }
    leer_raus();
    std::string erg;
    double sb = 0, se = 0, sp = 0;
    if (hat_soll) {
      sb = z->second.bez - a->second.bez; se = z->second.ein - a->second.ein; sp = z->second.pv - a->second.pv;
      std::string ab;
      if (!t.hb || std::fabs(t.b - sb) > ZR_TOL_TAG) ab += " Bezug";
      if (!t.he || std::fabs(t.e - se) > ZR_TOL_TAG) ab += " Einsp.";
      if (r.pv && (!t.hp || std::fabs(t.p - sp) > ZR_TOL_PV)) ab += " PV";
      if (r.pv && sp > 0.5 && (!t.hp || t.p < 0.005)) pv_null++;
      if (t.merk && d != erw.erster_tag) ab += " (als unvollständig markiert)";
      r.tage_geprueft++;
      if (ab.empty()) erg = "ok";
      else {
        erg = "ABWEICHUNG:" + ab;
        snprintf(b, sizeof(b), "Tag %s:%s – Soll %.2f/%.2f/%.2f, Ist %s/%s/%s kWh (Bezug/Einsp./PV)", datum_text(d).c_str(), ab.c_str(),
                 sb, se, sp, t.hb ? f2(true, t.b).c_str() : "–", t.he ? f2(true, t.e).c_str() : "–", t.hp ? f2(true, t.p).c_str() : "–");
        fehler(b);
      }
    } else erg = d == erw.erster_tag ? "nicht geprüft (Start)" : "nicht geprüft (Sprung/Strom aus)";
    if (d == erw.erster_tag && ii != nullptr && !t.merk) { erg += "; Starttag nicht als unvollständig markiert"; fehler("Starttag " + datum_text(d) + " nicht als unvollständig markiert"); }
    if (kompakt && erg == "ok" && !t.merk && d - von >= 5 && bis - d >= 5) { ok_n++; continue; }
    ok_raus();
    snprintf(b, sizeof(b), "%s;%s;%s;%s;%s;%s;%s;%s;%s\r\n", datum_text(d).c_str(), f2(hat_soll, sb).c_str(), f2(t.hb, t.b).c_str(),
             f2(hat_soll, se).c_str(), f2(t.he, t.e).c_str(), f2(hat_soll, sp).c_str(), f2(t.hp, t.p).c_str(), t.merk ? "unvollständig" : "", erg.c_str());
    r.csv += b;
  }
  leer_raus();
  ok_raus();
  // Monatsanfänge: Mitternacht am 1. mit Strom → genau (Kennung Tag 0); 1. verpasst und danach Wiederkehr im selben
  // Monat → nachträglich (Kennung = Tag der Wiederkehr)
  std::map<int64_t, ZrMonat> mi;
  for (auto &m : monate) mi[m.ym] = m;
  r.csv += "# Monatsanfänge\r\nMonat;erwartet;Kennung Tag;Soll Bezug;Ist Bezug;Soll Einsp.;Ist Einsp.;Soll PV;Ist PV;Ergebnis\r\n";
  std::map<int64_t, ZrSchnapp> monat_soll;   // ym -> Schnappschuss, art zeigt genau/nachträglich
  for (auto &s : soll) {
    int y; unsigned m, d;
    datum_teile(s.tag, y, m, d);
    const int64_t ym = (int64_t) y * 12 + m - 1;
    if (s.art == 0 && d == 1 && s.an) monat_soll[ym] = s;
    if (s.art >= 1 && s.an && !monat_soll.count(ym)) monat_soll[ym] = s;
  }
  int monate_anzahl = erw.monate_anzahl;
  int64_t monat_aeltester = erw.monat_aeltester;
  if (erw.monate_max > 0 && !monat_soll.empty()) {
    monate_anzahl = std::min<int>((int) monat_soll.size(), erw.monate_max);
    auto it2 = monat_soll.begin();
    std::advance(it2, (long) monat_soll.size() - monate_anzahl);
    monat_aeltester = it2->first;
  }
  for (auto &kv : monat_soll) {
    const ZrSchnapp &s = kv.second;
    const bool genau = s.art == 0;
    auto f = mi.find(kv.first);
    std::string erg;
    int dd = 0;
    if (s.art >= 1) { int y; unsigned m, d; datum_teile(s.tag, y, m, d); dd = (int) d; }
    if (f == mi.end()) {
      // beim Überlauf darf er fehlen, wenn er älter ist als der älteste gespeicherte Monat
      if (monat_aeltester >= 0 && kv.first < monat_aeltester) erg = "nicht mehr gespeichert (Überlauf, ok)";
      else { erg = "FEHLT"; fehler("Monatsanfang " + ym_text(kv.first) + " fehlt"); }
    } else {
      const double tol = genau ? ZR_TOL_MONAT : ZR_TOL_WIEDER;
      std::string ab;
      if (genau && f->second.tag != 0) ab += " nicht genau (Kennung Tag " + std::to_string(f->second.tag) + ")";
      if (!genau && f->second.tag != dd) ab += " Kennung Tag " + std::to_string(f->second.tag) + " statt " + std::to_string(dd);
      if (!f->second.hi || std::fabs(f->second.i - s.bez) > tol) ab += " Bezug";
      if (!f->second.he || std::fabs(f->second.e - s.ein) > tol) ab += " Einsp.";
      bool pv_hinweis = false;
      if (r.pv && f->second.hp && std::fabs(f->second.p - s.pv) > tol + 0.02) {
        // Nachträglicher Anfang direkt nach einem Zeitsprung: der Prüfling nimmt den PV-Stand von vor dem Sprung (bis zu
        // einigen Sekunden alt). In der Simulation wächst PV beim Sprung auf einmal stark – im echten Betrieb nicht.
        // Liegt der Wert nur darunter, ist es ein Hinweis; darüber oder fehlend bleibt es ein Fehler. Nach einem Stromausfall
        // (art 2) gilt das nicht: dort muss der PV-Stand nach dem Hochfahren frisch von der Quelle kommen.
        if (s.art == 1 && f->second.p < s.pv) pv_hinweis = true;
        else ab += " PV";
      }
      r.monate_geprueft++;
      if (ab.empty()) {
        erg = pv_hinweis ? "ok (Hinweis: PV-Stand vom Sprung, Soll " + f2(true, s.pv) + ")" : "ok";
        if (pv_hinweis) r.hinweise++;
      } else {
        erg = "ABWEICHUNG:" + ab;
        snprintf(b, sizeof(b), "Monatsanfang %s:%s – Soll %.2f/%.2f, Ist %.2f/%.2f kWh", ym_text(kv.first).c_str(), ab.c_str(), s.bez, s.ein, f->second.i, f->second.e);
        fehler(b);
      }
    }
    snprintf(b, sizeof(b), "%s;%s;%s;%.2f;%s;%.2f;%s;%.2f;%s;%s\r\n", ym_text(kv.first).c_str(), genau ? "genau 0:00" : ("nachträglich " + std::to_string(dd) + ".").c_str(),
             f != mi.end() ? std::to_string(f->second.tag).c_str() : "", s.bez, f != mi.end() ? f2(f->second.hi, f->second.i).c_str() : "", s.ein,
             f != mi.end() ? f2(f->second.he, f->second.e).c_str() : "", s.pv, f != mi.end() ? f2(f->second.hp, f->second.p).c_str() : "", erg.c_str());
    r.csv += b;
  }
  // Summe der Tage = Monatswert (beide Anfänge genau, jeder Tag in /tage.csv vorhanden). Tage ohne Wert zählen als 0:
  // nach einem Sprung trägt der Prüfling alles seit dem letzten Abschluss am Tag davor nach, die Summe bleibt gleich
  for (auto &kv : mi) {
    auto nx = mi.find(kv.first + 1);
    if (nx == mi.end() || kv.second.tag != 0 || nx->second.tag != 0 || !kv.second.hi || !nx->second.hi) continue;
    int y = (int) (kv.first / 12); unsigned m = (unsigned) (kv.first % 12) + 1;
    const int64_t d0 = tage_aus_datum(y, m, 1), d1 = tage_aus_datum(m == 12 ? y + 1 : y, m == 12 ? 1 : m + 1, 1);
    double sum = 0; bool alle = true;
    for (int64_t d = d0; d < d1; d++) { const ZrTagIst *t = finde(d); if (t == nullptr) { alle = false; break; } if (t->hb) sum += t->b; }
    if (!alle) continue;
    r.summen_geprueft++;
    const double mon = nx->second.i - kv.second.i;
    if (std::fabs(sum - mon) > 0.01 * (double) (d1 - d0) + 0.02) {
      snprintf(b, sizeof(b), "Monat %s: Summe der Tage %.2f kWh ≠ Monatswert %.2f kWh", ym_text(kv.first).c_str(), sum, mon); fehler(b);
    }
  }
  // Überlauf: Anzahl und ältester Monat
  if (monate_anzahl >= 0 && (int) monate.size() != monate_anzahl) {
    snprintf(b, sizeof(b), "Anzahl Monatsanfänge %d, erwartet %d", (int) monate.size(), monate_anzahl); fehler(b);
  }
  if (monat_aeltester >= 0 && !monate.empty()) {
    int64_t alt = INT64_MAX; for (auto &m : monate) alt = std::min(alt, m.ym);
    if (alt != monat_aeltester) { fehler("ältester Monatsanfang " + ym_text(alt) + ", erwartet " + ym_text(monat_aeltester)); }
  }
  if (pv_null > 0) {   // Hinweis, keine eigene Abweichung
    char h[260];
    snprintf(h, sizeof(h), "Hinweis: PV beim Prüfling an %d Tag(en) 0, obwohl das Testgerät PV liefert – hat der Prüfling einen höheren alten "
                           "PV-Gesamtertrag gespeichert (Schutz „nie rückwärts“)? „Statistik löschen & Zähler neu“ am Prüfling setzt ihn zurück.", pv_null);
    r.meldungen += std::string(h) + "\n";
  }
  return r;
}

}  // namespace tsim
