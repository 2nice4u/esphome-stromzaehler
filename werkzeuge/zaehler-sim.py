#!/usr/bin/env python3
"""Zähler-Simulator: sendet SML- (oder D0-) Telegramme über einen USB-TTL-Adapter an den ESP – gültige
und absichtlich kaputte. So lässt sich am echten Gerät prüfen, ob die Auslesung nach Fehlern sofort wieder
einrastet. Nur Python 3 (termios), keine Zusatzpakete.

Anschluss (Lesekopf vorher abziehen):
  Adapter TX  → ESP-Pin RX des Lesekopfs (WT32: GPIO3/RX0 · ESP32 DevKit: GPIO16 · C3: GPIO20)
  Adapter GND → ESP GND          Adapter auf 3,3 V stellen! (Adapter RX bleibt frei)

  python3 zaehler-sim.py /dev/ttyUSB0                     # Mischung gut/kaputt, 1 Telegramm pro Sekunde
  python3 zaehler-sim.py /dev/ttyUSB0 --modus gut --takt 0.2
  python3 zaehler-sim.py /dev/ttyUSB0 --modus mix --anzahl 500 --seed 3
  python3 zaehler-sim.py /dev/ttyUSB0 --protokoll d0      # D0 (eBZ DD3, 9600 7E1, sendet selbst)

Im Dashboard den passenden Zähler wählen (SML: z. B. „Logarex LK13BE · SML“ oder Automatisch; D0: „eBZ DD3 OD · D0“).
Am Ende zeigt der Simulator, wie viele gültige und kaputte Telegramme er geschickt hat – das muss zum
Zähler-Status im Dashboard passen („Seit Start: … Telegramme · … Fehler“, Zuwachs während des Laufs).

Modi (SML):
  gut          nur gültige Telegramme (Werte ändern sich)
  crc          Prüfsumme falsch                         → Fehler „Prüfsumme“
  abgeschnitten  Telegramm bricht mitten ab              → still verworfen, das nächste muss klappen
  zufall       nur Zufallsbytes zwischen den Telegrammen
  ohne_ende    Startsequenz, aber nie ein Ende          → Fehler „kein Ende“ (Puffer läuft voll)
  escape       gültig, mit Escape-Folge 1b1b1b1b in den Daten
  einheit      Leistung mit falscher Einheit            → „Werte verworfen“ steigt, Rest kommt an
  unbekannt    nur unbekannte OBIS-Codes                → Fehler „ohne Werte“
  gross        gültig, aber mit 1 kB Zusatzdaten
  mix          alles durcheinander, gut überwiegt (Standard)
"""
import argparse, os, random, sys, termios, time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests"))
import sml_testtelegramm as G   # noqa: E402

MODI = ["gut", "crc", "abgeschnitten", "zufall", "ohne_ende", "escape", "einheit", "unbekannt", "gross"]
GUELTIG = {"gut", "escape", "einheit", "gross"}   # zählen beim ESP als gültiges Telegramm
FEHLER = {"crc", "ohne_ende", "unbekannt"}        # zählen als Fehler; "abgeschnitten" verwirft der ESP still,
                                                  # sobald die nächste Startsequenz kommt


def oeffne(port, baud, d0):
    fd = os.open(port, os.O_RDWR | os.O_NOCTTY)
    a = termios.tcgetattr(fd)
    speed = {9600: termios.B9600, 300: termios.B300, 19200: termios.B19200}[baud]
    a[0] = 0                                           # iflag
    a[1] = 0                                           # oflag: roh
    a[2] = termios.CLOCAL | termios.CREAD | (termios.CS7 | termios.PARENB if d0 else termios.CS8)
    a[3] = 0                                           # lflag
    a[4] = a[5] = speed
    termios.tcsetattr(fd, termios.TCSANOW, a)
    return fd


def sml(modus, k, rnd):
    e = 84126789 + k * 13
    p = rnd.randint(-800, 3500)
    if modus == "escape":
        return G.telegram(p, p // 3, p // 3, p - 2 * (p // 3), e,
                          server_id=b"\x0a\x01\x1b\x1b\x1b\x1b\x5a\x00\x03\x12\x34\x56\x78\x9a\xbc\xde\xf0\x11\x22\x33")
    if modus == "einheit":
        return G.telegram(p, 1, 2, 3, e, p_unit=30)
    if modus == "unbekannt":
        return G.telegram(0, 0, 0, 0, 0, nur_unbekannt=True)
    if modus == "gross":
        return G.telegram(p, 1, 2, 3, e, server_id=bytes(rnd.randrange(256) for _ in range(1000)).replace(b"\x1b", b"\x1c"))
    t = G.telegram(p, p // 3, p // 3, p - 2 * (p // 3), e)
    if modus == "crc":
        return t[:-1] + bytes([t[-1] ^ 0x5a])
    if modus == "abgeschnitten":
        return t[: rnd.randint(12, len(t) - 6)]
    if modus == "zufall":
        return bytes(rnd.randrange(256) for _ in range(rnd.randint(20, 300)))
    if modus == "ohne_ende":
        return t[:-8] + bytes(rnd.randrange(1, 255) for _ in range(4100))   # länger als der Puffer (4000)
    return t


def d0(k, rnd):
    p = rnd.randint(-800, 3500) + rnd.random()
    s = ("/EBZ5DD3BZ06ETA_107\r\n\r\n1-0:0.0.0*255(1EBZ0100000000)\r\n1-0:96.1.0*255(1EBZ0100000000)\r\n"
         f"1-0:1.8.0*255({8412.678 + k * 0.001:015.8f}*kWh)\r\n1-0:2.8.0*255(001903.15832157*kWh)\r\n"
         f"1-0:16.7.0*255({p:011.2f}*W)\r\n1-0:36.7.0*255(000412.10*W)\r\n1-0:56.7.0*255(-00180.00*W)\r\n"
         "1-0:76.7.0*255(001240.30*W)\r\n1-0:32.7.0*255(232.1*V)\r\n1-0:52.7.0*255(229.4*V)\r\n"
         "1-0:72.7.0*255(236.8*V)\r\n1-0:96.5.0*255(001C0104)\r\n0-0:96.8.0*255(00A6E7C2)\r\n!\r\n")
    return s.encode("ascii")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("port", help="z. B. /dev/ttyUSB0")
    ap.add_argument("--protokoll", choices=["sml", "d0"], default="sml")
    ap.add_argument("--modus", choices=MODI + ["mix"], default="mix")
    ap.add_argument("--takt", type=float, default=1.0, help="Sekunden zwischen Telegrammen (0 = ohne Pause)")
    ap.add_argument("--anzahl", type=int, default=0, help="0 = bis Strg+C")
    ap.add_argument("--seed", type=int, default=None)
    a = ap.parse_args()
    rnd = random.Random(a.seed)
    fd = oeffne(a.port, 9600, a.protokoll == "d0")
    stat = {}
    gut = kaputt = 0
    print(f"Sende {a.protokoll.upper()} an {a.port}, Modus {a.modus}, Takt {a.takt} s – Strg+C beendet")
    k = 0
    try:
        while a.anzahl == 0 or k < a.anzahl:
            if a.protokoll == "d0":
                m, b = "gut", d0(k, rnd)
            else:
                m = a.modus if a.modus != "mix" else rnd.choices(MODI, weights=[60, 6, 6, 4, 2, 6, 5, 5, 6])[0]
                b = sml(m, k, rnd)
            os.write(fd, b)
            termios.tcdrain(fd)
            stat[m] = stat.get(m, 0) + 1
            if m in GUELTIG:
                gut += 1
            elif m in FEHLER:
                kaputt += 1
            k += 1
            if k % 50 == 0:
                print(f"  {k} gesendet ({gut} gültig, {kaputt} kaputt)", flush=True)
            time.sleep(max(a.takt, 0.05))   # kurze Pause, damit der ESP Telegrammgrenzen erkennt
    except KeyboardInterrupt:
        pass
    finally:
        os.close(fd)
    print(f"\n{k} gesendet: {gut} gültig, {kaputt} als Fehler erwartet, {stat.get('abgeschnitten', 0)} abgeschnitten,"
          f" {stat.get('zufall', 0)}× Zufallsbytes")
    for m in sorted(stat):
        print(f"  {m:<14} {stat[m]}")
    print("Erwartung im Dashboard (Zuwachs während des Laufs): Telegramme = gültig; Fehler ≈ erwartete Fehler"
          " (±1–2, Zufallsbytes können eine Prüfsumme treffen); „Werte verworfen“ = Anzahl „einheit“."
          " Danach müssen alle Werte wieder stimmen.")


if __name__ == "__main__":
    main()
