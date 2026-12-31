// Marker: Zählerstand mit Zeitpunkt und Namen festhalten (z. B. „Anreise Müller“ / „Abreise Müller“).
// Bis zu 20 Marker im Flash; geschrieben wird nur beim Setzen, Umbenennen oder Löschen.
// Das Dashboard schickt Befehle über den internen Text „Marker Befehl“ und liest die Liste aus „Marker“ (JSON).
#pragma once
#include <cstdint>
#include <cstring>
#include <cmath>
#include <string>

namespace marker {

static constexpr int N = 20;

struct Eintrag {
  uint32_t t;        // Unixzeit (UTC), 0 = leer
  uint32_t b_wh;     // Bezug in Wh
  uint32_t e_wh;     // Einspeisung in Wh, 0xFFFFFFFF = unbekannt
  char n[20];        // Name (UTF-8, mit Nullbyte)
};

struct Liste {
  uint32_t anzahl;
  Eintrag m[N];
};

// Das Global (marker.yaml) ist ein schlichtes uint32_t[], weil ESPHome die Globals vor den includes anlegt.
template<size_t W> inline Liste &L(uint32_t (&roh)[W]) {
  static_assert(sizeof(Liste) <= W * sizeof(uint32_t), "Markerliste passt nicht in das Global");
  return *reinterpret_cast<Liste *>(roh);
}

// Name säubern: keine Steuerzeichen, Anführungszeichen oder Backslashes; höchstens 19 Bytes, ohne UTF-8 zu zerschneiden
inline void name_setzen(char (&ziel)[20], const std::string &roh) {
  std::string s;
  for (unsigned char c : roh) {
    if (c < 0x20 || c == '"' || c == '\\') continue;
    s += (char) c;
  }
  while (!s.empty() && s.front() == ' ') s.erase(0, 1);
  while (!s.empty() && s.back() == ' ') s.pop_back();
  size_t n = s.size() > 19 ? 19 : s.size();
  while (n > 0 && n < s.size() && (((unsigned char) s[n]) & 0xC0) == 0x80) n--;   // nicht mitten im Zeichen abschneiden
  memset(ziel, 0, sizeof(ziel));
  memcpy(ziel, s.data(), n);
  if (n == 0) strcpy(ziel, "Marker");
}

// Neuer Marker; ist die Liste voll, fällt der älteste weg. false, wenn Zeit oder Zählerstand fehlen.
inline bool neu(Liste &l, uint32_t t, float bezug_kwh, float einsp_kwh, const std::string &name) {
  if (t < 1700000000u || std::isnan(bezug_kwh) || bezug_kwh < 0) return false;
  if (l.anzahl > (uint32_t) N) l.anzahl = 0;   // ungültiger Inhalt (erster Start)
  if (l.anzahl == (uint32_t) N) {
    memmove(&l.m[0], &l.m[1], sizeof(Eintrag) * (N - 1));
    l.anzahl--;
  }
  Eintrag &e = l.m[l.anzahl++];
  e.t = t;
  e.b_wh = (uint32_t) llround((double) bezug_kwh * 1000.0);
  e.e_wh = std::isnan(einsp_kwh) || einsp_kwh < 0 ? 0xFFFFFFFFu : (uint32_t) llround((double) einsp_kwh * 1000.0);
  name_setzen(e.n, name);
  return true;
}

inline int finden(const Liste &l, uint32_t t) {
  if (l.anzahl > (uint32_t) N) return -1;
  for (uint32_t i = 0; i < l.anzahl; i++) if (l.m[i].t == t) return (int) i;
  return -1;
}

inline bool loeschen(Liste &l, uint32_t t) {
  int i = finden(l, t);
  if (i < 0) return false;
  memmove(&l.m[i], &l.m[i + 1], sizeof(Eintrag) * (l.anzahl - i - 1));
  l.anzahl--;
  memset(&l.m[l.anzahl], 0, sizeof(Eintrag));
  return true;
}

inline bool umbenennen(Liste &l, uint32_t t, const std::string &name) {
  int i = finden(l, t);
  if (i < 0) return false;
  name_setzen(l.m[i].n, name);
  return true;
}

// Befehl aus dem Dashboard: "n:<Name>" neu, "d:<Zeit>" löschen, "r:<Zeit>:<Name>" umbenennen
inline bool befehl(Liste &l, const std::string &x, uint32_t jetzt, float bezug_kwh, float einsp_kwh) {
  if (x.size() < 2 || x[1] != ':') return false;
  const std::string rest = x.substr(2);
  if (x[0] == 'n') return neu(l, jetzt, bezug_kwh, einsp_kwh, rest);
  if (x[0] == 'd') return loeschen(l, (uint32_t) strtoul(rest.c_str(), nullptr, 10));
  if (x[0] == 'r') {
    size_t p = rest.find(':');
    if (p == std::string::npos) return false;
    return umbenennen(l, (uint32_t) strtoul(rest.substr(0, p).c_str(), nullptr, 10), rest.substr(p + 1));
  }
  return false;
}

// {"m":[[Zeit,Bezug Wh,Einspeisung Wh oder null,"Name"],…]}, älteste zuerst
inline std::string json(const Liste &l) {
  std::string s = "{\"m\":[";
  const uint32_t n = l.anzahl > (uint32_t) N ? 0 : l.anzahl;
  char b[64];
  for (uint32_t i = 0; i < n; i++) {
    const Eintrag &e = l.m[i];
    if (i) s += ',';
    snprintf(b, sizeof(b), "[%u,%u,", (unsigned) e.t, (unsigned) e.b_wh);
    s += b;
    if (e.e_wh == 0xFFFFFFFFu) s += "null";
    else { snprintf(b, sizeof(b), "%u", (unsigned) e.e_wh); s += b; }
    s += ",\"";
    s += std::string(e.n, strnlen(e.n, sizeof(e.n)));
    s += "\"]";
  }
  return s + "]}";
}

}  // namespace marker
