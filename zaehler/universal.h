// esphome-stromzaehler – Universal-Leser für Stromzähler mit optischer Schnittstelle
// https://github.com/2nice4u/esphome-stromzaehler
//
// Liest SML (binär) und D0 (Klartext nach IEC 62056-21) über dieselbe Schnittstelle.
// Die Betriebsart kann zur Laufzeit gewechselt oder automatisch erkannt werden.
// Reines C++ ohne ESPHome-Abhängigkeit (auch mit g++ allein testbar).
//
//   SML:                9600 8N1, Zähler sendet selbst, CRC-geprüft, Skalierfaktor/Einheit aus dem Telegramm
//   D0 sendet selbst:   9600 7E1, Telegramm endet mit "!"
//   D0 Anfrage 300:     300 7E1, "/?!" senden, Antwort bleibt bei 300 Baud
//   D0 Anfrage schnell: 300 7E1, "/?!" senden, dann auf die vom Zähler angebotene Baudrate wechseln
//
// D0 hat keine Prüfsumme. Statt fester Prüfmuster je Modell gilt: Jeder Wert muss eine gültige Zahl
// mit passender Einheit sein und dasselbe Zahlenformat (Stellen vor/nach dem Komma) wie zuvor haben.
// Bei Übertragungsfehlern fehlen Zeichen – das Format ändert sich und der Wert wird verworfen.
// Zählerstände dürfen außerdem nicht rückwärts laufen.
#pragma once

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cctype>
#include <cstring>
#include <map>
#include <string>
#include <vector>

namespace zu {

enum Feld { BEZUG = 0, EINSP, LEISTUNG, P1, P2, P3, U1, U2, U3, FREQ, FELDER };

enum Modus { AUTO = 0, SML, D0_PUSH, D0_300, D0_SCHNELL };

// Gründe, aus denen ein Telegramm verworfen wird
enum Fehler { F_PRUEFSUMME = 0, F_KEIN_ENDE, F_OHNE_WERTE, F_ABGEBROCHEN, F_BCC, F_ANZAHL };
inline const char *fehler_name(int f) {
  switch (f) {
    case F_PRUEFSUMME: return "Prüfsumme";
    case F_KEIN_ENDE: return "ohne Ende";
    case F_OHNE_WERTE: return "ohne Werte";
    case F_ABGEBROCHEN: return "abgebrochen";
    case F_BCC: return "D0-Prüfsumme";
    default: return "?";
  }
}
inline const char *fehler_text(int f) {
  switch (f) {
    case F_PRUEFSUMME: return "SML-Prüfsumme falsch (Bytes verfälscht oder verloren)";
    case F_KEIN_ENDE: return "SML-Telegramm ohne Ende (über 4000 Bytes)";
    case F_OHNE_WERTE: return "Telegramm ohne bekannte Werte";
    case F_ABGEBROCHEN: return "D0-Telegramm abgebrochen (10 s keine Daten)";
    case F_BCC: return "D0-Prüfsumme (BCC) falsch oder fehlt";
    default: return "?";
  }
}

inline const char *modus_name(Modus m) {
  switch (m) {
    case SML: return "SML 9600 8N1";
    case D0_PUSH: return "D0 9600 7E1";
    case D0_300: return "D0 Anfrage 300 7E1";
    case D0_SCHNELL: return "D0 Anfrage 300→schnell 7E1";
    default: return "Automatisch";
  }
}

struct UartCfg {
  uint32_t baud = 9600;
  uint8_t bits = 8;
  bool parity_even = false;
};

struct Werte {
  double v[FELDER];
  bool da[FELDER];
  void leeren() { for (int i = 0; i < FELDER; i++) { v[i] = NAN; da[i] = false; } }
  void setzen(Feld f, double x) { v[f] = x; da[f] = true; }
};

// ---------------- CRC (SML) ----------------
inline uint16_t crc_x25(const uint8_t *d, size_t n) {
  uint16_t c = 0xffff;
  for (size_t i = 0; i < n; i++) {
    c ^= d[i];
    for (int k = 0; k < 8; k++) c = (c & 1) ? (c >> 1) ^ 0x8408 : c >> 1;
  }
  return c ^ 0xffff;
}
inline uint16_t crc_kermit(const uint8_t *d, size_t n) {
  uint16_t c = 0;
  for (size_t i = 0; i < n; i++) {
    c ^= d[i];
    for (int k = 0; k < 8; k++) c = (c & 1) ? (c >> 1) ^ 0x8408 : c >> 1;
  }
  return c;
}

// ---------------- SML-Parser (wie in ESPHome, ohne Abhängigkeit) ----------------
// Ohne Speicheranforderungen: Alle Knoten eines Telegramms kommen aus einem festen Vorrat (einmal angelegt).
// Die Kinder einer Liste liegen hintereinander im Vorrat (erst Plätze für alle Kinder belegen, dann füllen).
// Reicht der Vorrat nicht, gilt das Telegramm als kaputt (übliche Zähler: 80–200 Knoten).
#ifdef USE_ESP8266
static constexpr size_t SML_KNOTEN_MAX = 192;    // 8 Byte je Knoten = 1,5 kB
#else
static constexpr size_t SML_KNOTEN_MAX = 1024;
#endif

struct SmlKnoten {
  uint8_t typ = 0;
  uint8_t n = 0;           // Zahl der Kinder (Liste)
  uint16_t len = 0;        // Länge des Werts in Byte (Liste: 0)
  union {                  // ein Knoten ist entweder Wert oder Liste – nie beides (6 statt 8 Byte je Knoten)
    uint16_t off = 0;      // Wert: Position im Telegramm
    uint16_t erstes;       // Liste: Index des ersten Kinds im Vorrat
  };
};

class SmlDatei {
 public:
  SmlDatei(const uint8_t *d, size_t n) : d_(d), n_(n), benutzt_(0) {
    while (pos_ < n_ && anzahl < MAX_NACHRICHTEN) {
      if (d_[pos_] == 0x00) break;
      const int k = neu_(1);
      if (k < 0 || !knoten_(k)) break;
      nachrichten[anzahl++] = (uint16_t) k;
    }
  }
  static constexpr size_t MAX_NACHRICHTEN = 16;
  uint16_t nachrichten[MAX_NACHRICHTEN];
  size_t anzahl = 0;

  const SmlKnoten &nachricht(size_t i) const { return vorrat_()[nachrichten[i]]; }
  const SmlKnoten &kind(const SmlKnoten &k, size_t i) const { return vorrat_()[k.erstes + i]; }
  const uint8_t *wert(const SmlKnoten &k) const { return d_ + k.off; }

 private:
  static SmlKnoten *vorrat_() { static SmlKnoten v[SML_KNOTEN_MAX]; return v; }
  // m zusammenhängende Plätze belegen; Index des ersten oder -1, wenn der Vorrat voll ist
  int neu_(size_t m) {
    if (benutzt_ + m > SML_KNOTEN_MAX) return -1;
    const int i = (int) benutzt_;
    for (size_t j = 0; j < m; j++) vorrat_()[benutzt_ + j] = SmlKnoten();
    benutzt_ += m;
    return i;
  }
  // Ein Element lesen. Typ-Länge-Feld (TL) kann mehrere Bytes lang sein (Bit 7 = weiteres TL-Byte folgt);
  // bei Werten zählt die Länge die TL-Bytes mit, bei Listen ist sie die Zahl der Elemente.
  // Verschachtelung höchstens 12 Ebenen tief (übliche SML-Dateien: 5–6), schützt vor kaputten Daten.
  bool knoten_(int ki, int tiefe = 0) {
    if (pos_ >= n_ || tiefe > 12) return false;
    if (d_[pos_] == 0x00) { pos_++; return true; }   // Ende einer Nachricht
    uint8_t b = d_[pos_];
    uint8_t typ = (b >> 4) & 0x07;
    bool mehr = b & 0x80;
    size_t len = b & 0x0f, tl = 1;
    while (mehr) {
      if (pos_ + tl >= n_ || tl >= 4) return false;
      uint8_t b2 = d_[pos_ + tl];
      if (b2 & 0x70) return false;                    // Folge-TL-Bytes haben keinen Typ
      len = (len << 4) | (b2 & 0x0f);
      mehr = b2 & 0x80;
      tl++;
    }
    pos_ += tl;
    if (typ != 7) { if (len < tl) return false; len -= tl; }
    if (pos_ + (typ == 7 ? 0 : len) > n_) return false;
    vorrat_()[ki].typ = typ;
    if (typ == 7) {
      if (len > n_ - pos_ || len > 255) return false;   // mehr Elemente als Bytes übrig: kaputt
      const int erstes = len ? neu_(len) : (int) benutzt_;
      if (erstes < 0) return false;                     // Vorrat voll
      vorrat_()[ki].n = (uint8_t) len;
      vorrat_()[ki].erstes = (uint16_t) erstes;
      for (size_t i = 0; i < len; i++)
        if (!knoten_(erstes + (int) i, tiefe + 1)) return false;
    } else {
      if (len > 0xffff || pos_ > 0xffff) return false;
      vorrat_()[ki].off = (uint16_t) pos_;
      vorrat_()[ki].len = (uint16_t) len;
      pos_ += len;
    }
    return true;
  }
  const uint8_t *d_;
  size_t n_;
  size_t pos_ = 0;
  size_t benutzt_;
};

inline uint64_t sml_uint(const SmlDatei &f, const SmlKnoten &k) {
  uint64_t v = 0;
  const uint8_t *w = f.wert(k);
  for (size_t i = 0; i < k.len; i++) v = (v << 8) | w[i];
  return v;
}
inline int64_t sml_int(const SmlDatei &f, const SmlKnoten &k) {
  if (k.len == 0) return 0;
  uint64_t v = sml_uint(f, k);
  if (k.len < 8) {
    uint64_t m = 1ull << (k.len * 8 - 1);
    v = (v ^ m) - m;
  }
  return (int64_t) v;
}

// ---------------- Leser ----------------
// Höchstgröße eines SML-Telegramms (wie empfangen) und des lesbaren Rohdaten-Texts. Beim ESP8266 kleiner: Der
// Puffer wird einmal beim Start in dieser Größe angelegt und wächst danach nie – beim Empfang wird kein Speicher
// angefordert (~12 kB Heap; ein fehlgeschlagenes new führt dort zum Absturz).
#ifdef USE_ESP8266
static constexpr size_t SML_MAX = 1500;
static constexpr size_t ROH_MAX = 500;
#else
static constexpr size_t SML_MAX = 4000;
static constexpr size_t ROH_MAX = 1400;
#endif

// Laufende CRC-16 (Polynom 0x8408) für SML: X.25 (Start 0xffff, am Ende invertiert) und Kermit (Start 0)
inline uint16_t crc_schritt(uint16_t c, uint8_t b) {
  c ^= b;
  for (int k = 0; k < 8; k++) c = (c & 1) ? (c >> 1) ^ 0x8408 : c >> 1;
  return c;
}

// Herstellerkürzel (FLAG-ID, DIN 43863-5 bzw. Kennung "/XXX…" bei D0) → Name. Unbekannte Kürzel bleiben leer.
inline const char *hersteller_name(const char *f) {
  static const char *const T[][2] = {
    {"APA", "Apator"}, {"DZG", "DZG"}, {"EBZ", "eBZ"}, {"EFR", "EFR"}, {"ELS", "Elster"}, {"EMH", "EMH"},
    {"ESY", "EasyMeter"}, {"HAG", "Hager"}, {"HLY", "Holley"}, {"ISK", "Iskraemeco"}, {"ITF", "Itron"},
    {"KAM", "Kamstrup"}, {"KFM", "Kaifa"}, {"LGZ", "Landis+Gyr"}, {"LOG", "Logarex"}, {"SAG", "Sagemcom"},
    {"ZPA", "ZPA"},
  };
  for (auto &e : T) if (strncmp(f, e[0], 3) == 0) return e[1];
  return "";
}
// "Logarex (LOG)" bzw. "Hersteller XYZ"
inline std::string hersteller_text(const char *f) {
  const char *n = hersteller_name(f);
  return *n ? std::string(n) + " (" + std::string(f, 3) + ")" : "Hersteller " + std::string(f, 3);
}

class Leser {
 public:
  Leser() {
    daten_.reserve(SML_MAX + 8);   // ohne Escape nie größer als empfangen; +8 für eingefügte 1b-Bytes
    werte_.leeren();
    neu_wahl_(AUTO);
  }

  // Auswahl aus dem Dropdown, z. B. "Logarex LK13BE · SML", "Iskra MT174 · D0 Anfrage 300", "Automatisch erkennen"
  void waehlen(const std::string &option) {
    auswahl_ = option;
    Modus m = AUTO;
    if (option.find("· SML") != std::string::npos) m = SML;
    else if (option.find("Anfrage 300") != std::string::npos) m = D0_300;
    else if (option.find("Anfrage") != std::string::npos) m = D0_SCHNELL;
    else if (option.find("· D0") != std::string::npos) m = D0_PUSH;
    size_t p = option.find(" · ");
    modell = (m == AUTO) ? std::string() : (p == std::string::npos ? option : option.substr(0, p));
    lk13_init = option.find("LK13BE") != std::string::npos && (m == SML || m == D0_PUSH);
    neu_wahl_(m);
  }

  // Ein empfangenes Byte verarbeiten. true = vollständiges, gültiges Telegramm -> werte()
  bool byte(uint8_t c, uint32_t jetzt) {
    letztes_byte_ = jetzt;
    bytes_gesamt++;
    if (aktiv_ == SML) return sml_byte_(c, jetzt);
    return d0_byte_(c, jetzt);
  }

  // Regelmäßig aufrufen (z. B. alle 10–20 ms): Anfragen, Baudwechsel, Zeitüberschreitungen, Auto-Erkennung.
  // true = ein D0-Telegramm ohne "!" wurde nach einer Sendepause abgeschlossen -> werte() wie bei byte()
  bool tick(uint32_t jetzt);

  const Werte &werte() const { return werte_; }
  Modus aktiv() const { return aktiv_; }
  Modus gewaehlt() const { return gewaehlt_; }
  bool sucht() const { return gewaehlt_ == AUTO && !erkannt_; }
  // Suche von vorn (SML) beginnen – z. B. nach einem Wechsel des Lesekopf-Anschlusses (ESP8266)
  void suche_neu(uint32_t jetzt) {
    if (gewaehlt_ != AUTO) return;
    erkannt_ = false;
    auto_idx_ = 0;
    auto_runden++;
    setze_aktiv_(AUTO_FOLGE[0], jetzt);
  }
  // "Automatisch erkennen" hat eine Betriebsart gefunden: einmal true mit der Betriebsart (danach false), damit die
  // Auswahl "Zähler" auf den Fund gestellt werden kann – so ist er nach einem Neustart gleich aktiv
  bool fund_abholen(Modus &m) {
    if (!fund_) return false;
    fund_ = false; m = aktiv_; return true;
  }

  // Ausgaben an den Aufrufer
  std::string ausgabe;     // jetzt senden, danach leeren
  bool uart_neu = true;    // UART-Einstellungen anwenden, danach auf false setzen
  UartCfg uart;

  // Info
  std::string modell;      // Modellname aus der Auswahl (leer bei Automatisch)
  // Aus dem Telegramm erkannter Zähler, z. B. "Logarex (LOG) · 1 LOG 00 6517 1486" (SML: Server-ID) oder
  // "Logarex (LOG) · LK13BE803039" (D0: Kennungszeile). Leer, solange nichts erkannt ist.
  std::string erkannt_text;
  bool lk13_init = false;  // Logarex LK13BE: Init-Sequenz senden
  std::string roh;         // letztes Telegramm lesbar (für Dashboard/Fehlersuche) – lesen über roh_abholen()
  // Beim ESP8266 wird der Text nicht bei jedem Telegramm gebaut (bis zu ~1 kB je Sekunde, zerstückelt den Heap),
  // sondern nur für das nächste Telegramm nach einer Abfrage. Der angezeigte Text ist dort also eine Abfrage alt.
  const std::string &roh_abholen() { roh_wunsch_ = true; return roh; }
  uint32_t auto_runden = 0;  // "Automatisch erkennen": wie oft alle Betriebsarten erfolglos durchprobiert wurden
  uint32_t telegramme = 0, fehler = 0, verworfen = 0, bytes_gesamt = 0;
  uint32_t fehler_je[F_ANZAHL] = {};
  int letzter_fehler = -1;                 // Grund des letzten Fehlers (für das Log)
  static constexpr int FENSTER = 1000;     // Fehlerquote über die letzten 1000 Telegramme

  // Anteil verworfener Telegramme in Prozent über die letzten FENSTER Telegramme (NAN: noch keine)
  float fehlerquote() const { return fenster_n_ == 0 ? NAN : 100.0f * fenster_fehler_ / fenster_n_; }
  int fenster_anzahl() const { return fenster_n_; }
  uint32_t abfrage_ms = 60000;   // D0-Anfrage: Abstand zwischen zwei Abfragen

  // Kurzer Zustand für Home Assistant: ändert sich nur, wenn wirklich etwas passiert (kein Zähler, kein
  // "vor x s"), damit Logbuch und Verlauf nicht alle paar Sekunden einen Eintrag bekommen. Den ausführlichen
  // Text (status()) sieht nur das Dashboard.
  static constexpr float FEHLER_HAEUFUNG = 1.0f;   // ab dieser Fehlerquote (letzte 1000 Telegramme): "Fehler häufen sich"
  std::string status_kurz(uint32_t jetzt) const {
    if (sucht() && !start_offen_) return status(jetzt);    // während der Suche wie bisher ausführlich
    std::string m = modus_name(aktiv_);
    if (gewaehlt_ == AUTO) m = "erkannt: " + m;
    if (telegramme_ok_ms_ == 0) return m + " · noch kein gültiges Telegramm";
    const bool anfrage = aktiv_ == D0_300 || aktiv_ == D0_SCHNELL;
    const uint32_t grenze = anfrage ? 2 * abfrage_ms + 30000 : 30000;
    if (jetzt - telegramme_ok_ms_ > grenze)
      return m + (anfrage ? " · keine Antwort mehr vom Zähler" : " · keine Telegramme mehr (über 30 s)");
    const float fq = fehlerquote();
    if (!std::isnan(fq) && fenster_n_ >= 100 && fq >= FEHLER_HAEUFUNG) {   // erst ab 100 Telegrammen, sonst zählt ein Fehler zu viel
      char q[80];
      snprintf(q, sizeof(q), " · Fehler häufen sich (%.0f %% der letzten %d)", fq, fenster_n_);
      return m + q;
    }
    return m + " · in Ordnung";
  }

  std::string status(uint32_t jetzt) const {
    char b[320];
    std::string m = modus_name(aktiv_);
    if (gewaehlt_ == AUTO) m = (erkannt_ ? "erkannt: " : "suche: ") + m;
    if (sucht() && !start_offen_) {
      // Suche läuft: was gerade probiert wird, wie lange noch, und ob überhaupt etwas ankommt
      const uint32_t lauf = jetzt - phase_start_, dauer = auto_dauer_(aktiv_);
      const uint32_t rest = lauf < dauer ? (dauer - lauf + 999) / 1000 : 0;
      const uint32_t n = bytes_gesamt - phase_bytes_;
      snprintf(b, sizeof(b), "Suche: %s · noch %u s · Runde %u · %u Bytes empfangen%s", modus_name(aktiv_),
               (unsigned) rest, (unsigned) auto_runden + 1, (unsigned) n,
               n == 0 ? " (kommt nichts an: Lesekopf ausrichten, Pins prüfen)" : "");
      return b;
    }
    if (telegramme_ok_ms_ == 0)
      snprintf(b, sizeof(b), "%s · noch kein gültiges Telegramm (%u Bytes empfangen)", m.c_str(), (unsigned) bytes_gesamt);
    else
    {
      std::string gr;
      for (int i = 0; i < F_ANZAHL; i++) {
        if (!fehler_je[i]) continue;
        char t[40];
        snprintf(t, sizeof(t), "%s%u× %s", gr.empty() ? "" : ", ", (unsigned) fehler_je[i], fehler_name(i));
        gr += t;
      }
      char q[60] = "";
      float fq = fehlerquote();
      if (!std::isnan(fq)) {
        snprintf(q, sizeof(q), " · Fehlerquote %.1f %% (letzte %d)", fq, fenster_n_);
        for (char *c = q; *c; c++) if (*c == '.') *c = ',';
      }
      snprintf(b, sizeof(b), "%s · vor %u s%s\nSeit Start: %u Telegramme · %u Fehler%s%s%s · %u Werte verworfen",
               m.c_str(), (unsigned) ((jetzt - telegramme_ok_ms_) / 1000), q, (unsigned) telegramme,
               (unsigned) fehler, gr.empty() ? "" : " (", gr.c_str(), gr.empty() ? "" : ")", (unsigned) verworfen);
    }
    return b;
  }

  // ---- für Tests: D0-Zeile direkt auswerten ----
  bool d0_zeile_test(const std::string &z) { return d0_zeile_(z); }

 private:
  // ---------- Betriebsart ----------
  void neu_wahl_(Modus m) {
    gewaehlt_ = m;
    erkannt_ = false;
    auto_idx_ = 0;
    setze_aktiv_(m == AUTO ? AUTO_FOLGE[0] : m, 0);
    start_offen_ = true;   // Zeitbezug erst beim nächsten tick() (Uhrzeit hier unbekannt)
    fenster_n_ = fenster_pos_ = fenster_fehler_ = 0;   // Quote neu, wenn der Zähler gewechselt wird
  }
  // Ergebnis eines Telegramms ins Fenster der letzten FENSTER Telegramme schreiben
  void fenster_(bool fehlerhaft) {
    int byte = fenster_pos_ >> 3, bit = 1 << (fenster_pos_ & 7);
    if (fenster_n_ == FENSTER) {
      if (fenster_bits_[byte] & bit) fenster_fehler_--;
    } else {
      fenster_n_++;
    }
    if (fehlerhaft) { fenster_bits_[byte] |= bit; fenster_fehler_++; }
    else fenster_bits_[byte] &= ~bit;
    fenster_pos_ = (fenster_pos_ + 1) % FENSTER;
  }
  void fehler_(int grund) {
    fehler++;
    fehler_je[grund]++;
    letzter_fehler = grund;
    fenster_(true);
  }
  void setze_aktiv_(Modus m, uint32_t jetzt) {
    aktiv_ = m;
    UartCfg u;
    if (m == SML) { u.baud = 9600; u.bits = 8; u.parity_even = false; }
    else if (m == D0_PUSH) { u.baud = 9600; u.bits = 7; u.parity_even = true; }
    else { u.baud = 300; u.bits = 7; u.parity_even = true; }
    uart = u;
    uart_neu = true;
    roh_n_ = 0;
    daten_.clear();
    esc_ = esc_lit_ = ende_ = 0;
    zeile_.clear();
    im_telegramm_ = false;
    bcc_aktiv_ = bcc_naechstes_ = bcc_ende_ = false;
    d0_zustand_ = D0_RUHE;
    phase_start_ = jetzt;
    phase_bytes_ = bytes_gesamt;
    naechste_abfrage_ = jetzt + 1500;   // erste Anfrage kurz nach dem Umschalten
    baud_um_ = 0;
  }
  static constexpr Modus AUTO_FOLGE[4] = {SML, D0_PUSH, D0_SCHNELL, D0_300};
  static uint32_t auto_dauer_(Modus m) { return m == D0_300 ? 75000 : m == D0_SCHNELL ? 30000 : 15000; }

  void erfolg_(uint32_t jetzt) {
    telegramme++;
    telegramme_ok_ms_ = jetzt;
    fenster_(false);
    if (gewaehlt_ == AUTO && !erkannt_) { erkannt_ = true; fund_ = true; }
  }

  // ---------- SML ----------
  // SML-Transport (Version 1): Start 1b1b1b1b 01010101, Ende 1b1b1b1b 1a <Füllbytes> <CRC>.
  // Kommt 1b1b1b1b in den Nutzdaten vor, sendet der Zähler es doppelt (Escape) – für die Auswertung
  // wird es wieder einfach; die Prüfsumme läuft über die Bytes, wie sie gesendet wurden.
  bool sml_byte_(uint8_t c, uint32_t jetzt) {
    letzte8_ = (letzte8_ << 8) | c;
    if (letzte8_ == 0x1b1b1b1b01010101ULL) {          // Startsequenz
      // Prüfsumme läuft beim Empfang mit (statt das ganze Telegramm wie empfangen zu puffern); die letzten zwei
      // Bytes laufen verzögert ein, weil sie die Prüfsumme selbst sein könnten
      crc_x_ = 0xffff; crc_k_ = 0;
      for (int i = 0; i < 8; i++) { const uint8_t b = i < 4 ? 0x1b : 0x01; crc_x_ = crc_schritt(crc_x_, b); crc_k_ = crc_schritt(crc_k_, b); }
      roh_n_ = 8;
      daten_.clear();
      esc_ = esc_lit_ = ende_ = 0;
      im_telegramm_ = true;
      return false;
    }
    if (!im_telegramm_) return false;
    if (roh_n_ >= SML_MAX) { im_telegramm_ = false; fehler_(F_KEIN_ENDE); return false; }   // Puffer wächst nie
    if (roh_n_ >= 10) {                               // ältestes der zwei zurückgehaltenen Bytes in die Prüfsumme
      crc_x_ = crc_schritt(crc_x_, letzte3_[1]);
      crc_k_ = crc_schritt(crc_k_, letzte3_[1]);
    }
    letzte3_[0] = letzte3_[1]; letzte3_[1] = letzte3_[2]; letzte3_[2] = c;
    roh_n_++;
    if (ende_) {                                      // nach 1b1b1b1b 1a: Füllbyte-Zahl, CRC, CRC
      if (++ende_ < 4) return false;
      im_telegramm_ = false;
      const uint16_t x = crc_x_ ^ 0xffff, k = crc_k_;
      bool ok = ((uint16_t) (letzte3_[1] | (letzte3_[2] << 8)) == x) ||
                ((uint16_t) ((letzte3_[1] << 8) | letzte3_[2]) == k);
      if (!ok) { fehler_(F_PRUEFSUMME); return false; }
      size_t fuell = letzte3_[0] & 0x03;
      if (fuell > daten_.size()) fuell = daten_.size();
      daten_.resize(daten_.size() - fuell);
      return sml_auswerten_(daten_.data(), daten_.size(), jetzt);
    }
    if (esc_ < 4) {                                   // 1b-Bytes zurückhalten, bis klar ist, ob Escape folgt
      if (c == 0x1b) { esc_++; return false; }
      daten_.insert(daten_.end(), esc_, 0x1b);
      esc_ = 0;
      daten_.push_back(c);
      return false;
    }
    // vier 1b gesehen: Escape-Befehl
    if (c == 0x1a && esc_lit_ == 0) { ende_ = 1; esc_ = 0; return false; }
    if (c == 0x1b) {                                   // 1b1b1b1b 1b1b1b1b = vier 1b als Daten
      if (++esc_lit_ == 4) { daten_.insert(daten_.end(), 4, 0x1b); esc_ = esc_lit_ = 0; }
      return false;
    }
    if (c == 0x01 && esc_lit_ == 0) return false;     // neuer Start – erkennt letzte8_ beim vierten 01
    im_telegramm_ = false;                             // unbekannte Escape-Folge: verwerfen
    fehler_(F_PRUEFSUMME);
    return false;
  }

  bool sml_auswerten_(const uint8_t *d, size_t n, uint32_t jetzt) {
    SmlDatei f(d, n);
    Werte w;
    w.leeren();
    double p_bez = NAN, p_lief = NAN;
    std::string r;
    const bool rb = roh_bauen_();
    int anzahl = 0;
    for (size_t mi = 0; mi < f.anzahl; mi++) {
      const SmlKnoten &msg = f.nachricht(mi);
      if (msg.typ != 7 || msg.n < 4) continue;
      const SmlKnoten &body = f.kind(msg, 3);
      if (body.typ != 7 || body.n < 2) continue;
      if (sml_uint(f, f.kind(body, 0)) != 0x0701) continue;   // GetListResponse
      const SmlKnoten &glr = f.kind(body, 1);
      if (glr.typ != 7 || glr.n < 5) continue;
      sml_server_id_(f, f.kind(glr, 1));
      const SmlKnoten &liste = f.kind(glr, 4);
      for (size_t ei = 0; ei < liste.n; ei++) {
        const SmlKnoten &e = f.kind(liste, ei);
        if (e.typ != 7 || e.n < 6 || f.kind(e, 0).len < 5) continue;
        const uint8_t *o = f.wert(f.kind(e, 0));
        char code[24];
        snprintf(code, sizeof(code), "%d-%d:%d.%d.%d", o[0], o[1], o[2], o[3], o[4]);
        const SmlKnoten &val = f.kind(e, 5);
        uint8_t einheit = (uint8_t) sml_uint(f, f.kind(e, 3));
        int8_t skal = (int8_t) sml_int(f, f.kind(e, 4));
        double v;
        if (val.typ == 5) v = (double) sml_int(f, val);
        else if (val.typ == 6) v = (double) sml_uint(f, val);
        else {
          if (rb && r.size() < ROH_MAX) { r += code; r += " = (Text)\n"; }
          continue;
        }
        v *= std::pow(10.0, skal);
        if (einheit == 30) v /= 1000.0;   // Wh -> kWh
        if (rb && r.size() < ROH_MAX) {
          char z[80];
          snprintf(z, sizeof(z), "%s = %.4f %s\n", code, v, einheit_name_(einheit));
          r += z;
        }
        if (o[0] != 1) continue;
        int c = o[2], dd = o[3], ee = o[4];
        // Zuordnung nur mit passender Einheit (0 = vom Zähler nicht angegeben, wird akzeptiert)
        // und plausiblem Wert; sonst verwerfen, statt einen falschen Wert zu melden
        auto nimm = [&](uint8_t soll, double lo, double hi) -> bool {
          if (einheit != soll && einheit != 0) { verworfen++; return false; }
          if (!std::isfinite(v) || v < lo || v > hi) { verworfen++; return false; }
          return true;
        };
        if (dd == 8 && ee == 0 && (c == 1 || c == 2)) {
          if (einheit == 0) v /= 1000.0;                 // ohne Einheit: SML-Zählerstände sind Wh
          if (nimm(30, 0, 1e9)) { w.setzen(c == 1 ? BEZUG : EINSP, v); anzahl++; }
        } else if (dd == 7 && ee == 0) {
          int f = -1;
          if (c == 16) f = LEISTUNG;
          else if (c == 36) f = P1; else if (c == 56) f = P2; else if (c == 76) f = P3;
          if (f >= 0 || c == 1 || c == 2) {
            if (nimm(27, -2e6, 2e6)) {
              if (f >= 0) w.setzen((Feld) f, v); else if (c == 1) p_bez = v; else p_lief = v;
              anzahl++;
            }
          } else if (c == 32 || c == 52 || c == 72) {
            if (nimm(35, 0, 500)) { w.setzen(c == 32 ? U1 : c == 52 ? U2 : U3, v); anzahl++; }
          } else if (c == 14) {
            if (nimm(44, 40, 70)) { w.setzen(FREQ, v); anzahl++; }
          }
        }
      }
    }
    if (!w.da[LEISTUNG] && !std::isnan(p_bez)) w.setzen(LEISTUNG, p_bez - (std::isnan(p_lief) ? 0.0 : p_lief));
    if (rb) { roh = "SML-Telegramm (" + std::to_string(n + 16) + " Bytes):\n" + r; roh_wunsch_ = false; }
    if (anzahl == 0) { fehler_(F_OHNE_WERTE); return false; }   // nur unbekannte Codes: kein Erfolg
    werte_ = w;
    erfolg_(jetzt);
    return true;
  }

  // Server-ID (DIN 43863-5): [0] Kennung, [1] Sparte, [2..4] Herstellerkürzel, [5] Fabrikationsblock,
  // [6..9] Fabrikationsnummer → "Hersteller · 1 LOG 00 6517 1486"
  void sml_server_id_(const SmlDatei &f, const SmlKnoten &k) {
    if (k.len < 10) return;
    const uint8_t *b = f.wert(k);
    const uint8_t *x = b + (k.len - 10);   // manche Zähler setzen Bytes davor; die Nummer steht immer am Ende
    for (int i = 2; i < 5; i++) if (x[i] < 'A' || x[i] > 'Z') return;
    const char fl[4] = {(char) x[2], (char) x[3], (char) x[4], 0};
    const uint32_t nr = ((uint32_t) x[6] << 24) | ((uint32_t) x[7] << 16) | ((uint32_t) x[8] << 8) | x[9];
    char z[64];
    snprintf(z, sizeof(z), " · %u %s %02u %04u %04u", (unsigned) (x[1] % 10), fl, (unsigned) (x[5] % 100),
             (unsigned) (nr / 10000 % 10000), (unsigned) (nr % 10000));
    std::string t = hersteller_text(fl) + z;
    if (t != erkannt_text) erkannt_text = t;
  }

  static const char *einheit_name_(uint8_t e) {
    switch (e) {
      case 27: return "W";
      case 30: return "kWh";
      case 33: return "A";
      case 35: return "V";
      case 44: return "Hz";
      case 8: return "°";
      case 0: return "";
      default: return "?";
    }
  }

  // ---------- D0 ----------
  enum D0Zustand { D0_RUHE, D0_WARTE_KENNUNG, D0_DATEN };

  // Abfragebetrieb (Modus C): STX <Daten> ! CR LF ETX BCC. BCC = XOR aller Zeichen nach STX bis
  // einschließlich ETX. Nach STX wird das Telegramm erst mit gültigem BCC übernommen; ohne STX
  // (Zähler, die selbst senden) gibt es keine Prüfsumme – dort bleiben die Plausibilitätsprüfungen.
  bool d0_byte_(uint8_t c, uint32_t jetzt) {
    c &= 0x7f;
    if (bcc_aktiv_) {
      if (bcc_naechstes_) {                      // dieses Zeichen ist das BCC
        bcc_aktiv_ = bcc_naechstes_ = false;
        const bool ok = c == bcc_;
        const bool war_ende = bcc_ende_;
        bcc_ende_ = false;
        if (!ok) { d0_verwerfen_(jetzt, F_BCC); return false; }
        return war_ende || im_telegramm_ ? d0_ende_(jetzt) : false;
      }
      bcc_ ^= c;
      if (c == 0x03) { bcc_naechstes_ = true; zeile_.clear(); return false; }   // ETX, BCC folgt
    }
    if (c == '\r') return false;
    if (c == '\n') {
      std::string z;
      z.swap(zeile_);
      return d0_zeile_ende_(z, jetzt);
    }
    if (bcc_folgt_) { bcc_folgt_ = false; return false; }   // Prüfzeichen nach ETX ohne STX: überspringen
    if (c == 0x03) { zeile_.clear(); bcc_folgt_ = true; return false; }   // ETX ohne vorheriges STX
    if (c == 0x02) { zeile_.clear(); bcc_aktiv_ = true; bcc_naechstes_ = bcc_ende_ = false; bcc_ = 0; return false; }   // STX
    if (c < 0x20) return false;
    if (c == '/') zeile_.clear();                       // Kennung beginnt immer eine neue Zeile
    if (zeile_.size() < 300) zeile_ += (char) c;
    // "!" schließt das Telegramm ab (oft ohne Zeilenende, danach ETX + BCC)
    if (c == '!' && zeile_.size() == 1) {
      zeile_.clear();
      return d0_schluss_(jetzt);
    }
    return false;
  }

  bool d0_zeile_ende_(const std::string &z, uint32_t jetzt) {
    if (z.empty()) return false;
    if (z[0] == '/') {                     // Kennung: neues Telegramm
      kennung_ = z;
      // "/LOG5LK13BE803039": Herstellerkürzel, Baudzeichen, Typ/Kennung des Zählers
      if (z.size() >= 6 && isupper((unsigned char) z[1]) && isupper((unsigned char) z[2]) && isalpha((unsigned char) z[3])) {
        char fl[4] = {z[1], z[2], (char) toupper((unsigned char) z[3]), 0};
        std::string rest = z.substr(5);
        while (!rest.empty() && (rest[0] == '\\' || rest[0] == '@' || rest[0] == ' ')) rest.erase(0, rest[0] == '\\' ? 2 : 1);
        while (!rest.empty() && (rest.back() == ' ' || rest.back() == '\r')) rest.pop_back();
        std::string t = hersteller_text(fl) + (rest.empty() ? "" : " · " + rest.substr(0, 32));
        if (t != erkannt_text) erkannt_text = t;
      }
      neu_.leeren();
      tarif_[0] = tarif_[1] = tarif_[2] = tarif_[3] = NAN;
      p_bez_ = p_lief_ = p_saldo255_ = NAN;
      roh_d0_ = roh_bauen_();
      roh_neu_.clear();
      if (roh_d0_) roh_neu_ = z + "\n";
      im_telegramm_ = true;
      if (d0_zustand_ == D0_WARTE_KENNUNG) {
        // ACK: 0 <Baud> 0 = Datenauslesung. Baudzeichen der Kennung (5. Zeichen) nur im Schnell-Modus
        char z5 = (aktiv_ == D0_SCHNELL && z.size() > 4 && z[4] >= '1' && z[4] <= '6') ? z[4] : '0';
        ausgabe += '\x06';
        ausgabe += '0';
        ausgabe += z5;
        ausgabe += '0';
        ausgabe += "\r\n";
        if (z5 != '0') { baud_um_ = jetzt + 350; baud_ziel_ = baud_aus_zeichen_(z5); }
        d0_zustand_ = D0_DATEN;
      }
      return false;
    }
    if (z[0] == '!') return d0_schluss_(jetzt);
    if (roh_d0_ && roh_neu_.size() < ROH_MAX) roh_neu_ += z + "\n";
    if (!im_telegramm_) { im_telegramm_ = true; neu_.leeren(); p_bez_ = p_lief_ = p_saldo255_ = NAN; tarif_[0] = tarif_[1] = tarif_[2] = tarif_[3] = NAN; }
    d0_zeile_(z);
    return false;
  }

  // "!" gesehen: mit Prüfsumme erst nach ETX + BCC übernehmen, sonst gleich
  bool d0_schluss_(uint32_t jetzt) {
    if (bcc_aktiv_) { bcc_ende_ = true; return false; }
    return d0_ende_(jetzt);
  }

  // Telegramm verwerfen (BCC falsch oder fehlt) und wie nach einem Telegramm weitermachen
  void d0_verwerfen_(uint32_t jetzt, int grund) {
    bcc_aktiv_ = bcc_naechstes_ = bcc_ende_ = false;
    im_telegramm_ = false;
    if (d0_zustand_ == D0_DATEN) {
      d0_zustand_ = D0_RUHE;
      if (uart.baud != 300) { baud_um_ = jetzt + 200; baud_ziel_ = 300; }
      naechste_abfrage_ = jetzt + abfrage_ms;
    }
    if (roh_d0_) { roh = "D0-Telegramm verworfen (" + std::string(fehler_name(grund)) + "):\n" + roh_neu_; roh_wunsch_ = false; }
    fehler_(grund);
  }

  bool d0_ende_(uint32_t jetzt) {
    bcc_aktiv_ = bcc_naechstes_ = bcc_ende_ = false;
    if (!im_telegramm_) return false;
    im_telegramm_ = false;
    if (d0_zustand_ == D0_DATEN) {
      d0_zustand_ = D0_RUHE;
      if (uart.baud != 300) { baud_um_ = jetzt + 200; baud_ziel_ = 300; }   // zurück auf 300 für die nächste Anfrage
      naechste_abfrage_ = jetzt + abfrage_ms;
    }
    Werte w = neu_;
    if (!w.da[BEZUG] && !std::isnan(tarif_[1]))
      w.setzen(BEZUG, tarif_[1] + (std::isnan(tarif_[2]) ? 0 : tarif_[2]));
    if (!w.da[EINSP] && !std::isnan(tarif_[3])) w.setzen(EINSP, tarif_[3]);
    if (!w.da[LEISTUNG]) {
      if (!std::isnan(p_saldo255_)) w.setzen(LEISTUNG, p_saldo255_);
      else if (!std::isnan(p_bez_)) w.setzen(LEISTUNG, p_bez_ - (std::isnan(p_lief_) ? 0.0 : p_lief_));
    }
    bool irgendwas = false;
    for (int i = 0; i < FELDER; i++) irgendwas |= w.da[i];
    if (roh_d0_) { roh = "D0-Telegramm:\n" + roh_neu_ + "!"; roh_wunsch_ = false; }
    if (!irgendwas) { fehler_(F_OHNE_WERTE); return false; }
    werte_ = w;
    erfolg_(jetzt);
    return true;
  }

  static uint32_t baud_aus_zeichen_(char z) {
    static const uint32_t B[] = {300, 600, 1200, 2400, 4800, 9600, 19200};
    return (z >= '0' && z <= '6') ? B[z - '0'] : 300;
  }

  // Eine Datenzeile "1-0:1.8.0*255(008412.6789*kWh)" auswerten. true = Wert übernommen
  bool d0_zeile_(const std::string &z) {
    size_t a = z.find('('), e = z.find(')', a == std::string::npos ? 0 : a);
    if (a == std::string::npos || e == std::string::npos || a == 0) return false;
    std::string code = z.substr(0, a), wert = z.substr(a + 1, e - a - 1);
    // Präfix "A-B:" (nur Medium 1 = Strom)
    size_t dp = code.find(':');
    if (dp != std::string::npos) {
      std::string ab = code.substr(0, dp);
      code = code.substr(dp + 1);
      if (ab.empty() || ab[0] != '1' || (ab.size() > 1 && ab[1] != '-')) return false;
    }
    // Speicherangabe "*255"/"*00" erlaubt, andere (*96 = Vortag usw.) ignorieren
    size_t st = code.find('*');
    if (st != std::string::npos) {
      std::string s = code.substr(st + 1);
      code = code.substr(0, st);
      if (s != "255" && s != "0" && s != "00") return false;
    }
    int c, d, ee;
    char rest;
    if (sscanf(code.c_str(), "%d.%d.%d%c", &c, &d, &ee, &rest) != 3) return false;
    // Wert und Einheit
    std::string zahl = wert, einh;
    size_t s2 = wert.find('*');
    if (s2 != std::string::npos) { zahl = wert.substr(0, s2); einh = wert.substr(s2 + 1); }
    // Ziel bestimmen
    enum { NICHTS, ENERGIE, LEIST, SPANN, FREQU } art = NICHTS;
    int ziel = -1, tarif = -1, sonder = 0;
    if (d == 8 && (c == 1 || c == 2)) {
      art = ENERGIE;
      if (ee == 0) ziel = c == 1 ? BEZUG : EINSP;
      else if (c == 1 && (ee == 1 || ee == 2)) tarif = ee;
      else if (c == 2 && ee == 1) tarif = 3;
      else return false;
    } else if (d == 7 && (ee == 0 || ee == 255)) {
      if (c == 16) { art = LEIST; ziel = LEISTUNG; }
      else if (c == 1) { art = LEIST; sonder = ee == 255 ? 3 : 1; }
      else if (c == 2) { art = LEIST; sonder = 2; }
      else if (c == 36 || c == 21) { art = LEIST; ziel = P1; }
      else if (c == 56 || c == 41) { art = LEIST; ziel = P2; }
      else if (c == 76 || c == 61) { art = LEIST; ziel = P3; }
      else if (c == 32) { art = SPANN; ziel = U1; }
      else if (c == 52) { art = SPANN; ziel = U2; }
      else if (c == 72) { art = SPANN; ziel = U3; }
      else if (c == 14) { art = FREQU; ziel = FREQ; }
      else return false;
      if ((c == 21 || c == 41 || c == 61) && neu_.da[ziel]) return false;   // 36/56/76 haben Vorrang
    } else {
      return false;
    }
    // Zahl prüfen: [-]Ziffern[.Ziffern], nichts anderes
    int vor = 0, nach = 0;
    bool punkt = false, ok = !zahl.empty();
    for (size_t i = 0; i < zahl.size() && ok; i++) {
      char ch = zahl[i];
      if (ch == '-' && i == 0) continue;
      if (ch == '.' && !punkt) { punkt = true; continue; }
      if (ch >= '0' && ch <= '9') { (punkt ? nach : vor)++; continue; }
      ok = false;
    }
    if (!ok || vor == 0) { verworfen++; return false; }
    double v = atof(zahl.c_str());
    // Einheit prüfen/umrechnen (fehlende Einheit: Standard annehmen)
    if (art == ENERGIE) {
      if (einh == "Wh") v /= 1000.0;
      else if (einh == "MWh") v *= 1000.0;
      else if (!einh.empty() && einh != "kWh") { verworfen++; return false; }
    } else if (art == LEIST) {
      if (einh == "kW") v *= 1000.0;
      else if (!einh.empty() && einh != "W") { verworfen++; return false; }
    } else if (art == SPANN) {
      if (!einh.empty() && einh != "V") { verworfen++; return false; }
    } else if (art == FREQU) {
      if (!einh.empty() && einh != "Hz") { verworfen++; return false; }
    }
    // Format lernen/prüfen
    int sig = vor * 100 + nach + (zahl[0] == '-' ? 10000 : 0);
    int sig_ohne_vz = vor * 100 + nach;
    auto &f = format_[code];
    if (f.gelernt < 0) { f.gelernt = sig_ohne_vz; }
    else if (f.gelernt != sig_ohne_vz) {
      if (f.kandidat == sig_ohne_vz) f.zaehler++;
      else { f.kandidat = sig_ohne_vz; f.zaehler = 1; }
      if (f.zaehler >= 3) { f.gelernt = sig_ohne_vz; f.zaehler = 0; }   // Format hat sich wirklich geändert
      else { verworfen++; return false; }
    } else {
      f.zaehler = 0;
    }
    (void) sig;
    // Zählerstände: nicht rückwärts, keine absurden Sprünge
    if (art == ENERGIE && ziel >= 0) {
      double alt = letzte_energie_[ziel == BEZUG ? 0 : 1];
      int ix = ziel == BEZUG ? 0 : 1;
      if (!std::isnan(alt) && (v < alt - 0.001 || v > alt + 1000.0)) {
        // 5× hintereinander abgelehnt: dann war wohl der alte Wert falsch (z. B. erster Wert verstümmelt)
        if (++mono_abgelehnt_[ix] < 5) { verworfen++; return false; }
      }
      mono_abgelehnt_[ix] = 0;
      letzte_energie_[ix] = v;
    }
    if (art == SPANN && (v < 50 || v > 500)) { verworfen++; return false; }
    if (art == FREQU && (v < 40 || v > 70)) { verworfen++; return false; }
    // übernehmen
    if (tarif >= 0) tarif_[tarif] = v;
    else if (sonder == 1) p_bez_ = v;
    else if (sonder == 2) p_lief_ = v;
    else if (sonder == 3) p_saldo255_ = v;
    else if (ziel >= 0) neu_.setzen((Feld) ziel, v);
    return true;
  }

  struct Format {
    int gelernt = -1, kandidat = -1, zaehler = 0;
  };

  Modus gewaehlt_ = AUTO, aktiv_ = SML;
  bool erkannt_ = false, fund_ = false;
  uint32_t phase_bytes_ = 0;   // bytes_gesamt beim Wechsel der Betriebsart (Anzeige während der Suche)
  bool start_offen_ = true;
  int auto_idx_ = 0;
  uint32_t phase_start_ = 0, telegramme_ok_ms_ = 0, letztes_byte_ = 0;
  std::string auswahl_;
  Werte werte_, neu_;
  // SML
  uint64_t letzte8_ = 0;
  std::vector<uint8_t> daten_;            // SML ohne Escape (für die Auswertung), fest reserviert
  uint16_t crc_x_ = 0xffff, crc_k_ = 0;   // laufende Prüfsummen (X.25 / Kermit) über die Bytes wie empfangen
  uint8_t letzte3_[3] = {0, 0, 0};        // letzte drei Bytes wie empfangen (Füllbyte-Zahl, CRC, CRC)
  size_t roh_n_ = 0;                      // Bytes des laufenden Telegramms wie empfangen
  uint8_t esc_ = 0, esc_lit_ = 0, ende_ = 0;
  bool im_telegramm_ = false;
  // D0
  std::string zeile_, kennung_, roh_neu_;
#ifdef USE_ESP8266
  static constexpr bool ROH_IMMER = false;
#else
  static constexpr bool ROH_IMMER = true;
#endif
  bool roh_wunsch_ = true;                // erstes Telegramm immer, danach nur nach roh_abholen()
  bool roh_d0_ = true;                    // laufendes D0-Telegramm wird als Text mitgeschrieben
  bool roh_bauen_() const { return ROH_IMMER || roh_wunsch_; }
  D0Zustand d0_zustand_ = D0_RUHE;
  uint32_t naechste_abfrage_ = 0, warte_seit_ = 0, baud_um_ = 0, baud_ziel_ = 300;
  double tarif_[4] = {NAN, NAN, NAN, NAN};
  double p_bez_ = NAN, p_lief_ = NAN, p_saldo255_ = NAN;
  double letzte_energie_[2] = {NAN, NAN};
  int mono_abgelehnt_[2] = {0, 0};
  bool bcc_folgt_ = false;
  bool bcc_aktiv_ = false, bcc_naechstes_ = false, bcc_ende_ = false;   // Prüfsumme im Abfragebetrieb
  uint8_t bcc_ = 0;
  std::map<std::string, Format> format_;
  // Fenster für die Fehlerquote (1 Bit je Telegramm)
  uint8_t fenster_bits_[(FENSTER + 7) / 8] = {0};
  int fenster_n_ = 0, fenster_pos_ = 0, fenster_fehler_ = 0;
};

inline bool Leser::tick(uint32_t jetzt) {
  bool neu = false;
  if (start_offen_) {
    start_offen_ = false;
    phase_start_ = jetzt;
    phase_bytes_ = bytes_gesamt;
    naechste_abfrage_ = jetzt + 1500;
  }
  // verzögerter Baudwechsel (nach dem ACK bzw. nach dem Telegramm)
  if (baud_um_ != 0 && (int32_t) (jetzt - baud_um_) >= 0) {
    baud_um_ = 0;
    uart.baud = baud_ziel_;
    uart_neu = true;
  }
  // D0 sendet selbst: Telegramm ohne "!" nach Pause abschließen
  if (aktiv_ == D0_PUSH && im_telegramm_ && jetzt - letztes_byte_ > 1500) neu = d0_schluss_(jetzt);
  // Prüfsumme erwartet, aber nicht gekommen
  if (bcc_aktiv_ && bcc_ende_ && jetzt - letztes_byte_ > 1500) d0_verwerfen_(jetzt, F_BCC);
  // D0 Anfrage
  if (aktiv_ == D0_300 || aktiv_ == D0_SCHNELL) {
    if (d0_zustand_ == D0_RUHE && (int32_t) (jetzt - naechste_abfrage_) >= 0 && jetzt - letztes_byte_ > 1000) {
      if (uart.baud != 300) { uart.baud = 300; uart_neu = true; }
      ausgabe += "/?!\r\n";
      d0_zustand_ = D0_WARTE_KENNUNG;
      warte_seit_ = jetzt;
      im_telegramm_ = false;
    } else if (d0_zustand_ == D0_WARTE_KENNUNG && jetzt - warte_seit_ > 5000) {
      d0_zustand_ = D0_RUHE;                     // keine Antwort
      naechste_abfrage_ = jetzt + (gewaehlt_ == AUTO ? 5000 : 15000);
    } else if (d0_zustand_ == D0_DATEN && jetzt - letztes_byte_ > 10000) {
      d0_zustand_ = D0_RUHE;                     // Telegramm abgebrochen
      im_telegramm_ = false;
      fehler_(F_ABGEBROCHEN);
      if (uart.baud != 300) { uart.baud = 300; uart_neu = true; }
      naechste_abfrage_ = jetzt + 15000;
    }
  }
  // Automatische Erkennung: ohne Erfolg nach Ablauf der Zeit die nächste Betriebsart probieren
  if (gewaehlt_ == AUTO) {
    bool laeuft_gut = erkannt_ && jetzt - telegramme_ok_ms_ < 120000;
    bool tlg_laeuft = d0_zustand_ == D0_DATEN;
    if (!laeuft_gut && !tlg_laeuft && jetzt - phase_start_ > auto_dauer_(aktiv_)) {
      erkannt_ = false;
      auto_idx_ = (auto_idx_ + 1) % 4;
      if (auto_idx_ == 0) auto_runden++;   // alle Betriebsarten ohne Erfolg durch (ESP8266: nächster Anschluss)
      setze_aktiv_(AUTO_FOLGE[auto_idx_], jetzt);
    }
  }
  return neu;
}

// ESP8266: UART0 auf GPIO13/GPIO15 umgelegt? (setzt pakete/lesekopf-anschluss.h)
inline bool &umgelegt() { static bool u = false; return u; }

// Schnittstelle mit den aktuellen Einstellungen neu starten (Baudrate, Bits, Parität) – beim ESP8266 danach
// wieder auf das gewählte Pin-Paar legen (begin() setzt UART0 auf GPIO3/GPIO1 zurück)
template<typename U> inline void uart_nachladen(U *u) {
#ifndef USE_HOST
  u->load_settings(false);       // auf dem PC-Testbuild (host) nicht vorhanden
#endif
#if defined(USE_ESP8266) && defined(USE_ESP8266_UART_SERIAL)
  if (umgelegt()) Serial.swap();
#endif
}

// Eine gemeinsame Instanz für alle Lambdas der YAML
inline Leser &leser() {
  static Leser l;
  return l;
}

// ---------- Lesekopf-Test (Spiegel/weißes Papier vor dem Lesekopf) ----------
// Testmuster: 32 Bytes ohne Wiederholungen, damit ein verschobenes oder gestörtes Echo auffällt
inline const std::vector<uint8_t> &lt_muster() {
  static std::vector<uint8_t> m;
  if (m.empty())
    for (int i = 0; i < 32; i++) m.push_back((uint8_t) (0x5A ^ (i * 37 + 11)));
  return m;
}
inline std::vector<uint8_t> &lt_puffer() {
  static std::vector<uint8_t> p;
  return p;
}
// Wie viele Bytes des Musters kamen in der richtigen Reihenfolge zurück? Längste gemeinsame Teilfolge –
// so zählen auch einzelne verfälschte, fehlende oder zusätzliche Bytes nur einzeln.
inline std::string lt_auswerten(const std::vector<uint8_t> &rx, uint32_t baud) {
  const auto &m = lt_muster();
  std::vector<uint16_t> zeile(m.size() + 1, 0), neu(m.size() + 1, 0);
  for (uint8_t b : rx) {
    for (size_t k = 1; k <= m.size(); k++)
      neu[k] = b == m[k - 1] ? zeile[k - 1] + 1 : (neu[k - 1] > zeile[k] ? neu[k - 1] : zeile[k]);
    zeile.swap(neu);
  }
  const size_t best = zeile[m.size()];
  const char *st = best >= m.size() - 1 ? "ok" : best == 0 ? "kein" : "teil";
  char out[96];
  snprintf(out, sizeof(out), "{\"st\":\"%s\",\"ok\":%u,\"von\":%u,\"rx\":%u,\"baud\":%u}", st, (unsigned) best,
           (unsigned) m.size(), (unsigned) rx.size(), (unsigned) baud);
  return out;
}

}  // namespace zu
