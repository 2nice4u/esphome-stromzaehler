#!/usr/bin/env python3
"""OpenDTU-Simulator: antwortet wie OpenDTU auf /api/livedata/status – auf Wunsch absichtlich fehlerhaft.

Damit lässt sich prüfen, ob die PV-Abfrage des ESP (pakete/pv.yaml) mit kaputten, langsamen oder fehlenden
Antworten klarkommt, ohne die Zählerauslesung zu stören. Nur Python 3, keine Zusatzpakete.

  python3 opendtu-sim.py                    # Port 8080, Fehlerarten im Wechsel (jede Anfrage eine andere)
  python3 opendtu-sim.py --modus ok         # immer gültige Antwort
  python3 opendtu-sim.py --modus langsam --verzoegerung 3
  python3 opendtu-sim.py --modus zufall --seed 7

Im Dashboard unter Einstellungen → PV-Erzeugung als Adresse  <IP dieses PCs>:8080  eintragen, Übernehmen.
Den ESP dabei beobachten: „Loop Zeit max“ (höchstens ~1000 ms bei Zeitüberschreitung), Zähler-Fehlerquote
(sollte 0 bleiben), Ereignisprotokoll, keine Neustarts.

Modi:
  ok           gültige Antwort, Leistung schwankt um 600 W
  schlaeft     gültig, aber kein Wechselrichter erreichbar (nachts)
  500 / 503    HTTP-Fehler
  401          Anmeldung verlangt
  kaputt       ungültiges JSON
  leer         leere Antwort (200, 0 Bytes)
  ohne_total   gültiges JSON ohne "total"
  ohne_power   "total" ohne Leistungswert (muss "unbekannt" ergeben, nicht 0 W)
  riesig       sehr große Antwort (~40 kB, größer als der Empfangspuffer)
  langsam      Antwort erst nach --verzoegerung Sekunden (Standard 3, ESP bricht nach 1 s ab)
  tropfen      Antwort byteweise über mehrere Sekunden
  abbruch      halbe Antwort, dann Verbindung schließen
  unplausibel  Leistung -5000 W bzw. 10 MW, Gesamtertrag springt rückwärts
  stumm        Verbindung annehmen, nie antworten
  wechsel      jede Anfrage der nächste Modus (Standard)
  zufall       zufälliger Modus je Anfrage (mit --seed reproduzierbar)
"""
import argparse, json, random, socket, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

MODI = ["ok", "schlaeft", "500", "503", "401", "kaputt", "leer", "ohne_total", "ohne_power", "riesig",
        "langsam", "tropfen", "abbruch", "unplausibel", "stumm"]
STAND = {"n": 0, "gesamt": 2766.48}
LOCK = threading.Lock()


def antwort(leistung, erreichbar=True, gesamt=None):
    g = STAND["gesamt"] if gesamt is None else gesamt
    return {
        "inverters": [{"serial": "116491234567", "name": "HMS-1600-4T", "reachable": erreichbar, "producing": erreichbar,
                       "AC": {"0": {"Power": {"v": leistung, "u": "W", "d": 1}}}}],
        "total": {"Power": {"v": leistung, "u": "W", "d": 1}, "YieldDay": {"v": 812, "u": "Wh", "d": 0},
                  "YieldTotal": {"v": g, "u": "kWh", "d": 3}},
        "hints": {"time_sync": False, "radio_problem": False, "default_password": False},
    }


class H(BaseHTTPRequestHandler):
    def log_message(self, fmt, *a):
        pass

    def senden(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if not self.path.startswith("/api/livedata/status"):
            return self.senden(404, '{"error":"not found"}')
        with LOCK:
            STAND["n"] += 1
            n = STAND["n"]
            if ARGS.modus == "wechsel":
                m = MODI[(n - 1) % len(MODI)]
            elif ARGS.modus == "zufall":
                m = RND.choice(MODI)
            else:
                m = ARGS.modus
            STAND["gesamt"] += 0.001
        print(f"{time.strftime('%H:%M:%S')}  #{n:<5} {self.client_address[0]:<15} {m}", flush=True)
        w = round(600 + 150 * RND.random(), 1)
        try:
            if m == "ok":
                self.senden(200, json.dumps(antwort(w)))
            elif m == "schlaeft":
                self.senden(200, json.dumps(antwort(0, erreichbar=False)))
            elif m in ("500", "503"):
                self.senden(int(m), '{"error":"internal"}')
            elif m == "401":
                self.send_response(401)
                self.send_header("WWW-Authenticate", 'Basic realm="OpenDTU"')
                self.send_header("Content-Length", "0")
                self.end_headers()
            elif m == "kaputt":
                self.senden(200, '{"inverters":[{"name":"HMS","reachable":tr')
            elif m == "leer":
                self.senden(200, b"")
            elif m == "ohne_total":
                self.senden(200, json.dumps({"inverters": [], "hints": {}}))
            elif m == "ohne_power":
                a = antwort(w)
                del a["total"]["Power"]
                self.senden(200, json.dumps(a))
            elif m == "riesig":
                a = antwort(w)
                a["inverters"] = a["inverters"] * 120
                self.senden(200, json.dumps(a))
            elif m == "langsam":
                time.sleep(ARGS.verzoegerung)
                self.senden(200, json.dumps(antwort(w)))
            elif m == "tropfen":
                b = json.dumps(antwort(w)).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                for i in range(0, len(b), 20):
                    self.wfile.write(b[i:i + 20])
                    self.wfile.flush()
                    time.sleep(0.15)
            elif m == "abbruch":
                b = json.dumps(antwort(w)).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b[: len(b) // 2])
                self.wfile.flush()
                self.connection.shutdown(socket.SHUT_RDWR)
            elif m == "unplausibel":
                self.senden(200, json.dumps(antwort(RND.choice([-5000, 1e7]), gesamt=12.3)))
            elif m == "stumm":
                time.sleep(ARGS.verzoegerung * 10)
        except (BrokenPipeError, ConnectionResetError):
            print("           ESP hat die Verbindung vorher geschlossen (Zeitüberschreitung – erwartet)", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--modus", default="wechsel", choices=MODI + ["wechsel", "zufall"])
    ap.add_argument("--verzoegerung", type=float, default=3.0, help="Sekunden für langsam/stumm")
    ap.add_argument("--seed", type=int, default=None)
    ARGS = ap.parse_args()
    RND = random.Random(ARGS.seed)
    ip = "?"
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("192.0.2.1", 9)); ip = s.getsockname()[0]; s.close()
    except OSError:
        pass
    print(f"OpenDTU-Simulator auf Port {ARGS.port}, Modus {ARGS.modus}. Im Dashboard als PV-Adresse eintragen: {ip}:{ARGS.port}")
    ThreadingHTTPServer(("0.0.0.0", ARGS.port), H).serve_forever()
