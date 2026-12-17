// Testgerät – kleiner HTTP/1.1-Client mit Digest-Anmeldung (BSD-Sockets, läuft auf dem ESP32 und am PC).
// Absichtlich selbst gebaut: für die Belastung braucht es Dinge, die ein normaler Client nicht kann
// (mitten im Download abbrechen, im Schneckentempo lesen, Kopfzeilen tröpfeln, Unsinn senden).
#pragma once
#include "psram.h"
#include <arpa/inet.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>
#include <cstdint>
#include <cstdio>
#include <cctype>
#include <cstring>
#include <string>

namespace tsim {

// ---------------------------------------------------------------- MD5 (für Digest)
struct Md5 {
  uint32_t a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  static uint32_t rol(uint32_t x, int s) { return (x << s) | (x >> (32 - s)); }
  void block(const uint8_t *p) {
    static const uint32_t K[64] = {
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501, 0x698098d8, 0x8b44f7af,
        0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
        0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8,
        0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
        0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244, 0x432aff97,
        0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1, 0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
        0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391};
    static const int R[64] = {7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
                              5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10,
                              15, 21, 6, 10, 15, 21, 6, 10, 15, 21};
    uint32_t m[16];
    for (int i = 0; i < 16; i++) m[i] = p[i * 4] | (p[i * 4 + 1] << 8) | (p[i * 4 + 2] << 16) | ((uint32_t) p[i * 4 + 3] << 24);
    uint32_t A = a, B = b, C = c, D = d;
    for (int i = 0; i < 64; i++) {
      uint32_t F; int g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F += A + K[i] + m[g];
      A = D; D = C; C = B; B += rol(F, R[i]);
    }
    a += A; b += B; c += C; d += D;
  }
  static std::string hex(const std::string &s) {
    Md5 h;
    std::string p = s;
    uint64_t bits = (uint64_t) s.size() * 8;
    p += (char) 0x80;
    while (p.size() % 64 != 56) p += (char) 0;
    for (int i = 0; i < 8; i++) p += (char) (bits >> (8 * i));
    for (size_t i = 0; i < p.size(); i += 64) h.block((const uint8_t *) p.data() + i);
    char o[33];
    uint32_t v[4] = {h.a, h.b, h.c, h.d};
    for (int i = 0; i < 16; i++) snprintf(o + i * 2, 3, "%02x", (unsigned) ((v[i / 4] >> (8 * (i % 4))) & 0xff));
    return o;
  }
};

inline uint32_t jetzt_ms() { timeval t; gettimeofday(&t, nullptr); return (uint32_t) (t.tv_sec * 1000ULL + t.tv_usec / 1000); }

struct Ziel {
  std::string host;
  uint16_t port = 80;
  std::string user, pw;
};

struct Antwort {
  int code = 0;          // 0 = keine Verbindung/keine Antwort
  size_t bytes = 0;      // empfangene Bytes (Kopf + Inhalt)
  uint32_t ms = 0;       // Dauer
  std::string body;      // höchstens max_body Bytes
  std::string auth;      // WWW-Authenticate (für Digest)
};

struct Optionen {
  uint32_t timeout_ms = 8000;
  size_t max_body = 2048;
  PsramString *ziel = nullptr;   // gesetzt: die Antwort kommt hierher (PSRAM) statt in Antwort::body
  size_t reserve = 0;            // erwartete Größe: Platz einmal anlegen statt beim Wachsen zu verdoppeln (spart Speicher)
  uint32_t abbruch_ms = 0;       // > 0: nach so vielen ms aufhören zu lesen (absichtlicher Abbruch)
  uint32_t bytes_pro_s = 0;      // > 0: so langsam lesen
  bool nur_verbinden = false;    // Verbindung öffnen und halten (abbruch_ms lang), nichts senden
  uint32_t tropfen_ms = 0;       // > 0: Kopfzeilen einzeln mit Pausen senden
};

inline int verbinden_(const Ziel &z, uint32_t timeout_ms) {
  addrinfo hints{}, *res = nullptr;
  hints.ai_family = AF_INET;
  hints.ai_socktype = SOCK_STREAM;
  char port[8];
  snprintf(port, sizeof(port), "%u", z.port);
  if (getaddrinfo(z.host.c_str(), port, &hints, &res) != 0 || !res) return -1;
  int s = socket(AF_INET, SOCK_STREAM, 0);
  if (s < 0) { freeaddrinfo(res); return -1; }
  timeval to{(time_t) (timeout_ms / 1000), (suseconds_t) ((timeout_ms % 1000) * 1000)};
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &to, sizeof(to));
  setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &to, sizeof(to));
  int ja = 1;
  setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &ja, sizeof(ja));
  if (connect(s, res->ai_addr, res->ai_addrlen) != 0) { close(s); freeaddrinfo(res); return -1; }
  freeaddrinfo(res);
  return s;
}

inline bool senden_alles_(int s, const std::string &d) {
  size_t o = 0;
  while (o < d.size()) { ssize_t n = send(s, d.data() + o, d.size() - o, 0); if (n <= 0) return false; o += n; }
  return true;
}

// Digest-Antwort nach RFC 2617 (qop=auth), wie sie ESPHome erwartet
inline std::string digest_(const Ziel &z, const std::string &methode, const std::string &pfad, const std::string &hdr, uint32_t nc) {
  auto feld = [&](const char *n) -> std::string {
    std::string k = std::string(n) + "=";
    size_t i = hdr.find(k);
    if (i == std::string::npos) return "";
    i += k.size();
    if (hdr[i] == '"') { size_t e = hdr.find('"', i + 1); return hdr.substr(i + 1, e - i - 1); }
    size_t e = hdr.find_first_of(", \r\n", i);
    return hdr.substr(i, e - i);
  };
  const std::string realm = feld("realm"), nonce = feld("nonce"), opaque = feld("opaque");
  const bool qop = hdr.find("qop") != std::string::npos;
  char ncs[9], cn[17];
  snprintf(ncs, sizeof(ncs), "%08x", (unsigned) nc);
  snprintf(cn, sizeof(cn), "%08x%08x", (unsigned) jetzt_ms(), (unsigned) (nc * 2654435761u));
  const std::string ha1 = Md5::hex(z.user + ":" + realm + ":" + z.pw), ha2 = Md5::hex(methode + ":" + pfad);
  const std::string resp = qop ? Md5::hex(ha1 + ":" + nonce + ":" + ncs + ":" + cn + ":auth:" + ha2) : Md5::hex(ha1 + ":" + nonce + ":" + ha2);
  std::string h = "Authorization: Digest username=\"" + z.user + "\", realm=\"" + realm + "\", nonce=\"" + nonce + "\", uri=\"" + pfad +
                  "\", response=\"" + resp + "\"";
  if (qop) h += std::string(", qop=auth, nc=") + ncs + ", cnonce=\"" + cn + "\"";
  if (!opaque.empty()) h += ", opaque=\"" + opaque + "\"";
  return h + "\r\n";
}

// Eine Anfrage. extra = zusätzliche Kopfzeilen (mit \r\n), inhalt = Body (POST)
inline Antwort anfrage1_(const Ziel &z, const std::string &methode, const std::string &pfad, const std::string &extra,
                         const std::string &inhalt, const Optionen &o) {
  Antwort a;
  const uint32_t t0 = jetzt_ms();
  int s = verbinden_(z, o.timeout_ms);
  if (s < 0) { a.ms = jetzt_ms() - t0; return a; }
  if (o.nur_verbinden) { usleep(o.abbruch_ms * 1000); close(s); a.code = -1; a.ms = jetzt_ms() - t0; return a; }
  std::string req = methode + " " + pfad + " HTTP/1.1\r\nHost: " + z.host + "\r\nConnection: close\r\n" + extra;
  if (!inhalt.empty() || methode == "POST") req += "Content-Length: " + std::to_string(inhalt.size()) + "\r\n";
  if (o.tropfen_ms) {
    // Kopf zeilenweise mit Pausen – der Server muss die Verbindung so lange offen halten
    size_t i = 0;
    while (i < req.size()) {
      size_t e = req.find("\r\n", i);
      if (e == std::string::npos) e = req.size(); else e += 2;
      if (!senden_alles_(s, req.substr(i, e - i))) { close(s); a.ms = jetzt_ms() - t0; return a; }
      usleep(o.tropfen_ms * 1000);
      i = e;
    }
    senden_alles_(s, "\r\n");
  } else if (!senden_alles_(s, req + "\r\n" + inhalt)) { close(s); a.ms = jetzt_ms() - t0; return a; }
  char buf[512];
  std::string kopf;
  bool kopf_fertig = false;
  // Ende der Antwort erkennen, statt zu warten, bis der Server die Verbindung schließt (der ESPHome-Webserver
  // hält sie trotz "Connection: close" noch ~5 s offen): Content-Length oder Endstück bei chunked
  long laenge = -1;              // -1 = unbekannt (bis zum Schließen lesen)
  bool chunked = false;
  size_t inhalt_n = 0;           // empfangene Bytes nach dem Kopf (auch über max_body hinaus gezählt)
  std::string ende5;             // letzte 5 Bytes (für "0\r\n\r\n")
  auto kopfwert = [&](const char *name) -> std::string {
    std::string k = kopf.substr(0, kopf.find("\r\n\r\n") + 2), n = std::string("\r\n") + name + ":";
    for (auto &c : k) c = (char) tolower((unsigned char) c);
    size_t i = k.find(n);
    if (i == std::string::npos) return "";
    i += n.size();
    size_t e = k.find("\r\n", i);
    std::string v = k.substr(i, e - i);
    while (!v.empty() && v[0] == ' ') v.erase(0, 1);
    return v;
  };
  auto merk_ende = [&](const char *d, size_t n) {
    ende5.append(d, n);
    if (ende5.size() > 5) ende5.erase(0, ende5.size() - 5);
  };
  for (;;) {
    if (o.abbruch_ms && jetzt_ms() - t0 > o.abbruch_ms) break;
    if (jetzt_ms() - t0 > o.timeout_ms + 2000) break;
    size_t lesen = sizeof(buf);
    if (o.bytes_pro_s) lesen = o.bytes_pro_s / 10 > 0 ? (o.bytes_pro_s / 10 < sizeof(buf) ? o.bytes_pro_s / 10 : sizeof(buf)) : 1;
    ssize_t n = recv(s, buf, lesen, 0);
    if (n <= 0) break;
    a.bytes += n;
    if (!kopf_fertig) {
      kopf.append(buf, n);
      size_t e = kopf.find("\r\n\r\n");
      if (e != std::string::npos) {
        kopf_fertig = true;
        if (kopf.compare(0, 5, "HTTP/") == 0) a.code = atoi(kopf.c_str() + 9);
        size_t w = kopf.find("WWW-Authenticate:");
        if (w == std::string::npos) w = kopf.find("www-authenticate:");
        if (w != std::string::npos) a.auth = kopf.substr(w, kopf.find("\r\n", w) - w);
        if (o.ziel != nullptr) {
          o.ziel->clear();
          if (o.reserve) o.ziel->reserve(std::min(o.reserve, o.max_body));
          o.ziel->append(kopf.data() + e + 4, std::min(kopf.size() - (e + 4), o.max_body));
        } else {
          a.body = kopf.substr(e + 4, o.max_body);
          if (o.reserve > a.body.capacity()) a.body.reserve(std::min(o.reserve, o.max_body));
        }
        inhalt_n = kopf.size() - (e + 4);
        merk_ende(kopf.data() + e + 4, inhalt_n);
        const std::string cl = kopfwert("content-length");
        if (!cl.empty()) laenge = atol(cl.c_str());
        chunked = kopfwert("transfer-encoding").find("chunked") != std::string::npos;
        if (methode == "HEAD" || a.code == 204 || a.code == 304) laenge = 0;
      }
    } else {
      if (o.ziel != nullptr) {
        if (o.ziel->size() < o.max_body) o.ziel->append(buf, std::min((size_t) n, o.max_body - o.ziel->size()));
      } else if (a.body.size() < o.max_body) a.body.append(buf, std::min((size_t) n, o.max_body - a.body.size()));
      inhalt_n += n;
      merk_ende(buf, n);
    }
    if (kopf_fertig) {
      if (laenge >= 0 && (long) inhalt_n >= laenge) break;              // vollständig
      if (chunked && ende5 == "0\r\n\r\n") break;                      // letztes Stück angekommen
    }
    if (o.bytes_pro_s) usleep(100000);
  }
  close(s);
  a.ms = jetzt_ms() - t0;
  return a;
}

// Mit Anmeldung: erst ohne, bei 401 + Digest-Aufforderung noch einmal mit
inline Antwort anfrage(const Ziel &z, const std::string &methode, const std::string &pfad, const Optionen &o = Optionen(),
                       const std::string &extra = "", const std::string &inhalt = "") {
  Antwort a = anfrage1_(z, methode, pfad, extra, inhalt, o);
  if (a.code == 401 && !z.user.empty() && a.auth.find("Digest") != std::string::npos) {
    static uint32_t nc = 0;
    a = anfrage1_(z, methode, pfad, extra + digest_(z, methode, pfad, a.auth, ++nc), inhalt, o);
  }
  return a;
}

// "value": 123 bzw. "state": "…" aus einer ESPHome-REST-Antwort
inline bool json_zahl(const std::string &b, double &v) {
  size_t i = b.find("\"value\":");
  if (i == std::string::npos) return false;
  i += 8;
  while (i < b.size() && b[i] == ' ') i++;
  if (i < b.size() && b[i] == '"') i++;   // Zahl-Einstellungen (number) liefert die Weboberfläche in Anführungszeichen
  char *e = nullptr;
  v = strtod(b.c_str() + i, &e);
  return e != b.c_str() + i;
}
inline std::string json_text(const std::string &b) {
  size_t i = b.find("\"state\":");
  if (i == std::string::npos) return "";
  i = b.find('"', i + 8);
  if (i == std::string::npos) return "";
  size_t e = b.find('"', i + 1);
  return b.substr(i + 1, e - i - 1);
}

// Wie json_text, aber mit Escapes (\n, \", \\, \uXXXX → '?') – für längere Texte wie Absturzberichte
inline std::string json_text_voll(const std::string &b) {
  size_t i = b.find("\"state\":");
  if (i == std::string::npos) return "";
  i = b.find('"', i + 8);
  if (i == std::string::npos) return "";
  std::string o;
  for (size_t k = i + 1; k < b.size(); k++) {
    char c = b[k];
    if (c == '"') break;
    if (c == '\\' && k + 1 < b.size()) {
      char n = b[++k];
      if (n == 'n') o += '\n';
      else if (n == 'r' || n == 't') o += ' ';
      else if (n == 'u') { o += '?'; k += 4; }
      else o += n;
    } else o += c;
  }
  return o;
}

// URL-Kodierung für Entitätsnamen ("Speicher frei" → "Speicher%20frei")
inline std::string url(const std::string &s) {
  std::string o;
  char b[4];
  for (unsigned char c : s) {
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '/' || c == '~') o += (char) c;
    else { snprintf(b, sizeof(b), "%%%02X", c); o += b; }
  }
  return o;
}

}  // namespace tsim
