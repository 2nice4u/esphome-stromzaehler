// esphome-zaehler-testgeraet – Telegramm-Erzeugung für den Zähler-Simulator (ohne ESPHome, am PC testbar)
//
// SML (wie Logarex LK13BE), D0 „sendet selbst“ (wie eBZ DD3) und D0 „Abfrage“ (Modus C wie Iskra MT174),
// jeweils gültig oder absichtlich kaputt.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <string>
#include <vector>

namespace tsim {

// ---------------------------------------------------------------- Fehlerarten
enum Modus : uint8_t {
  M_GUT = 0, M_CRC, M_ABGESCHNITTEN, M_ZUFALL, M_OHNE_ENDE, M_ESCAPE, M_EINHEIT, M_UNBEKANNT, M_GROSS, M_ANZAHL
};
inline const char *modus_name(int m) {
  static const char *n[] = {"gut", "crc", "abgeschnitten", "zufall", "ohne_ende", "escape", "einheit", "unbekannt", "gross"};
  return m >= 0 && m < M_ANZAHL ? n[m] : "?";
}
// Was der Prüfling daraus machen sollte: 0 = gültiges Telegramm, 1 = Fehler, 2 = still verworfen/kein Telegramm
inline int erwartung(int m) {
  switch (m) {
    case M_GUT: case M_ESCAPE: case M_EINHEIT: case M_GROSS: return 0;
    case M_CRC: case M_OHNE_ENDE: case M_UNBEKANNT: return 1;
    default: return 2;
  }
}
// Gewichte für „Mix“: gültig überwiegt
static const int MIX_GEWICHT[M_ANZAHL] = {60, 6, 6, 4, 2, 6, 5, 5, 6};

// ---------------------------------------------------------------- Messwerte
struct Werte {
  double p = 0, p1 = 0, p2 = 0, p3 = 0;   // W (positiv = Bezug)
  double u1 = 231.2, u2 = 229.4, u3 = 236.8, f = 50.0;
  double bezug_wh = 23026000, einsp_wh = 403279;   // Zählerstände in Wh
};

// Leistungsverlauf: 0 konstant, 1 zufall, 2 sinus (Minuten-Periode), 3 sprünge (alle 20 s)
inline double leistung(int profil, double basis, uint32_t ms, std::mt19937 &rng) {
  switch (profil) {
    case 1: return basis + std::uniform_real_distribution<double>(-0.3, 0.3)(rng) * (std::fabs(basis) + 300);
    case 2: return basis + (std::fabs(basis) + 500) * std::sin(ms / 60000.0 * 2 * M_PI);
    case 3: { static const double s[] = {0.2, 1.0, 2.5, -0.6, 0.0, 1.8}; return basis * s[(ms / 20000) % 6] + (basis == 0 ? (int) ((ms / 20000) % 6) * 400 - 800 : 0); }
    default: return basis;
  }
}
// Werte um dt Millisekunden fortschreiben (Zählerstände laufen passend zur Leistung)
inline void fortschreiben(Werte &w, double p, uint32_t dt_ms, std::mt19937 &rng) {
  w.p = std::round(p);
  w.p1 = std::round(p * 0.42); w.p2 = std::round(p * 0.33); w.p3 = w.p - w.p1 - w.p2;
  std::uniform_real_distribution<double> j(-0.4, 0.4);
  w.u1 = std::round((231.0 + j(rng)) * 10) / 10; w.u2 = std::round((229.5 + j(rng)) * 10) / 10;
  w.u3 = std::round((236.5 + j(rng)) * 10) / 10; w.f = std::round((50.0 + j(rng) / 10) * 100) / 100;
  const double wh = p * dt_ms / 3600000.0;
  if (wh > 0) w.bezug_wh += wh; else w.einsp_wh -= wh;
}

// ---------------------------------------------------------------- SML
inline uint16_t crc_x25(const uint8_t *d, size_t n) {
  uint16_t c = 0xffff;
  for (size_t i = 0; i < n; i++) { c ^= d[i]; for (int k = 0; k < 8; k++) c = (c & 1) ? (c >> 1) ^ 0x8408 : c >> 1; }
  return c ^ 0xffff;
}

using Bytes = std::vector<uint8_t>;
inline void add(Bytes &o, const Bytes &x) { o.insert(o.end(), x.begin(), x.end()); }
// TL-Feld: Länge inklusive TL-Bytes, so viele TL-Bytes wie nötig (je 4 Bit)
inline Bytes tl(uint8_t typ, const Bytes &p) {
  size_t k = 1;
  while (p.size() + k >= (size_t) 1 << (4 * k)) k++;
  size_t n = p.size() + k;
  Bytes o;
  for (size_t i = 0; i < k; i++) {
    uint8_t nib = (n >> (4 * (k - 1 - i))) & 0x0f;
    uint8_t b = (i < k - 1 ? 0x80 : 0) | nib;
    if (i == 0) b |= typ << 4;
    o.push_back(b);
  }
  add(o, p);
  return o;
}
inline Bytes octet(const Bytes &b) { return tl(0, b); }
inline Bytes be(uint64_t v, int n) { Bytes o(n); for (int i = n - 1; i >= 0; i--) { o[i] = v & 0xff; v >>= 8; } return o; }
inline Bytes u8(uint8_t v) { return tl(6, be(v, 1)); }
inline Bytes u16(uint16_t v) { return tl(6, be(v, 2)); }
inline Bytes u64(uint64_t v) { return tl(6, be(v, 8)); }
inline Bytes i8(int8_t v) { return tl(5, be((uint8_t) v, 1)); }
inline Bytes i32(int32_t v) { return tl(5, be((uint32_t) v, 4)); }
inline Bytes lst(std::initializer_list<Bytes> items) {
  Bytes o{(uint8_t) (0x70 | items.size())};
  for (auto &i : items) add(o, i);
  return o;
}
static const Bytes LEER{0x01};
inline Bytes eintrag(std::initializer_list<uint8_t> obis, uint8_t einheit, int8_t skal, const Bytes &wert) {
  return lst({octet(Bytes(obis)), LEER, LEER, u8(einheit), i8(skal), wert, LEER});
}

inline Bytes sml_rahmen(Bytes msg) {
  // Escape: 1b1b1b1b in den Nutzdaten doppelt senden
  Bytes e;
  for (size_t i = 0; i < msg.size();) {
    if (i + 4 <= msg.size() && msg[i] == 0x1b && msg[i + 1] == 0x1b && msg[i + 2] == 0x1b && msg[i + 3] == 0x1b) {
      e.insert(e.end(), 8, 0x1b); i += 4;
    } else e.push_back(msg[i++]);
  }
  Bytes f{0x1b, 0x1b, 0x1b, 0x1b, 0x01, 0x01, 0x01, 0x01};
  add(f, e);
  size_t pad = (4 - (f.size() + 8) % 4) % 4;
  f.insert(f.end(), pad, 0x00);
  add(f, Bytes{0x1b, 0x1b, 0x1b, 0x1b, 0x1a, (uint8_t) pad});
  uint16_t c = crc_x25(f.data(), f.size());
  f.push_back(c & 0xff);
  f.push_back(c >> 8);
  return f;
}

inline Bytes sml_telegramm(int modus, const Werte &w, std::mt19937 &rng) {
  Bytes sid{0x0a, 0x01, 0x4c, 0x47, 0x5a, 0x00, 0x03, 0x12, 0x34, 0x56};
  if (modus == M_ESCAPE) sid = {0x0a, 0x01, 0x1b, 0x1b, 0x1b, 0x1b, 0x5a, 0x00, 0x03, 0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0, 0x11, 0x22, 0x33};
  if (modus == M_GROSS) { sid.resize(1000); for (auto &b : sid) { b = rng() & 0xff; if (b == 0x1b) b = 0x1c; } }
  Bytes werte;
  if (modus == M_UNBEKANNT) {
    werte = lst({eintrag({1, 0, 96, 50, 1, 1}, 0, 0, u16(7)), eintrag({1, 0, 0, 2, 0, 0}, 0, 0, u16(3))});
  } else {
    const uint8_t p_einheit = modus == M_EINHEIT ? 30 : 27;
    werte = lst({
        eintrag({1, 0, 1, 8, 0, 255}, 30, -1, u64((uint64_t) std::llround(w.bezug_wh * 10))),
        eintrag({1, 0, 2, 8, 0, 255}, 30, -1, u64((uint64_t) std::llround(w.einsp_wh * 10))),
        eintrag({1, 0, 16, 7, 0, 255}, p_einheit, 0, i32((int32_t) w.p)),
        eintrag({1, 0, 36, 7, 0, 255}, 27, 0, i32((int32_t) w.p1)),
        eintrag({1, 0, 56, 7, 0, 255}, 27, 0, i32((int32_t) w.p2)),
        eintrag({1, 0, 76, 7, 0, 255}, 27, 0, i32((int32_t) w.p3)),
        eintrag({1, 0, 32, 7, 0, 255}, 35, -1, u16((uint16_t) std::lround(w.u1 * 10))),
        eintrag({1, 0, 52, 7, 0, 255}, 35, -1, u16((uint16_t) std::lround(w.u2 * 10))),
        eintrag({1, 0, 72, 7, 0, 255}, 35, -1, u16((uint16_t) std::lround(w.u3 * 10))),
        eintrag({1, 0, 14, 7, 0, 255}, 44, -1, u16((uint16_t) std::lround(w.f * 10))),
    });
  }
  Bytes body = lst({LEER, octet(sid), LEER, LEER, werte, LEER, LEER});
  Bytes msg = lst({octet({0x00, 0x01}), u8(0), u8(0), lst({u16(0x0701), body}), u16(0), Bytes{0x00}});
  Bytes t = sml_rahmen(msg);
  std::uniform_int_distribution<int> byte(0, 255);
  switch (modus) {
    case M_CRC: t.back() ^= 0x5a; break;
    case M_ABGESCHNITTEN: t.resize(std::uniform_int_distribution<size_t>(12, t.size() - 6)(rng)); break;
    case M_ZUFALL: { size_t n = std::uniform_int_distribution<size_t>(20, 300)(rng); t.resize(n); for (auto &b : t) b = byte(rng); break; }
    case M_OHNE_ENDE: t.resize(t.size() - 8); for (int i = 0; i < 4100; i++) t.push_back(1 + byte(rng) % 254); break;
    default: break;
  }
  return t;
}

// ---------------------------------------------------------------- D0
inline std::string fmt(const char *f, double v) { char b[40]; snprintf(b, sizeof(b), f, v); return b; }

// Datenzeilen (ohne Kennung), Werte im eBZ- bzw. Iskra-Format
inline std::string d0_zeilen(const Werte &w, bool ebz) {
  std::string s;
  if (ebz) {
    s += "1-0:0.0.0*255(1EBZ0100000000)\r\n1-0:96.1.0*255(1EBZ0100000000)\r\n";
    s += "1-0:1.8.0*255(" + fmt("%015.8f", w.bezug_wh / 1000) + "*kWh)\r\n";
    s += "1-0:2.8.0*255(" + fmt("%015.8f", w.einsp_wh / 1000) + "*kWh)\r\n";
    s += "1-0:16.7.0*255(" + fmt("%010.2f", w.p) + "*W)\r\n";
    s += "1-0:36.7.0*255(" + fmt("%010.2f", w.p1) + "*W)\r\n1-0:56.7.0*255(" + fmt("%010.2f", w.p2) + "*W)\r\n";
    s += "1-0:76.7.0*255(" + fmt("%010.2f", w.p3) + "*W)\r\n";
    s += "1-0:32.7.0*255(" + fmt("%05.1f", w.u1) + "*V)\r\n1-0:52.7.0*255(" + fmt("%05.1f", w.u2) + "*V)\r\n";
    s += "1-0:72.7.0*255(" + fmt("%05.1f", w.u3) + "*V)\r\n1-0:96.5.0*255(001C0104)\r\n0-0:96.8.0*255(00A6E7C2)\r\n";
  } else {
    s += "0.0.0(12345678)\r\n1.8.0(" + fmt("%011.3f", w.bezug_wh / 1000) + "*kWh)\r\n";
    s += "2.8.0(" + fmt("%011.3f", w.einsp_wh / 1000) + "*kWh)\r\n";
  }
  return s;
}

// D0 „sendet selbst“ (eBZ DD3, 9600 7E1). Fehlerarten: crc → Zahl verstümmelt, abgeschnitten, zufall,
// ohne_ende → kein "!", einheit → falsche Einheit, sonst gültig
inline std::string d0_push(int modus, const Werte &w, std::mt19937 &rng) {
  std::string s = "/EBZ5DD3BZ06ETA_107\r\n\r\n" + d0_zeilen(w, true);
  if (modus == M_EINHEIT) { size_t i = s.find("*W)"); if (i != std::string::npos) s.replace(i, 3, "*V)"); }
  if (modus == M_CRC) { size_t i = s.find("1-0:1.8.0*255("); if (i != std::string::npos) s.erase(i + 16, 3); }   // Ziffern fehlen
  if (modus != M_OHNE_ENDE) s += "!\r\n";
  if (modus == M_ABGESCHNITTEN) s.resize(std::uniform_int_distribution<size_t>(10, s.size() - 10)(rng));
  if (modus == M_ZUFALL) { size_t n = std::uniform_int_distribution<size_t>(20, 200)(rng); s.assign(n, ' '); for (auto &c : s) c = (char) (32 + rng() % 90); }
  return s;
}

// D0 „Abfrage“ (Modus C): Datenblock STX … ! CR LF ETX BCC. Fehlerarten: crc → falsches BCC,
// ohne_ende → ETX/BCC fehlen, abgeschnitten → bricht ab, sonst gültig
inline std::string d0_datenblock(int modus, const Werte &w, std::mt19937 &rng) {
  std::string d = d0_zeilen(w, false) + "!\r\n";
  uint8_t x = 0;
  for (unsigned char c : d) x ^= c;
  x ^= 0x03;
  if (modus == M_CRC) x ^= 0x11;
  std::string s = "\x02" + d;
  if (modus != M_OHNE_ENDE) { s += '\x03'; s += (char) (x & 0x7f); }
  if (modus == M_ABGESCHNITTEN) s.resize(std::uniform_int_distribution<size_t>(5, s.size() - 4)(rng));
  return s;
}
static const char *D0_KENNUNG = "/ISk5MT174-0001\r\n";   // '5' = bietet 9600 Baud an

}  // namespace tsim
