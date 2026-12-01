# Änderungen

## 1.1.0

- Neuer Name: **esphome-stromzaehler** (vorher esphome-sml-zaehler), Hauptdatei `stromzaehler.yaml`,
  Gerätename `stromzaehler` (http://stromzaehler.local/).
- **Universal-Firmware** (`zaehler/universal.yaml`, jetzt Standard): Zähler im Dashboard oder in Home Assistant
  aus 63 Modellen wählen oder automatisch erkennen lassen – ohne neues Flashen. Eigener Leser für SML und
  D0 (`zaehler/universal.h`): Anfrage nach IEC 62056-21 mit Baudwechsel, allgemeine Plausibilitätsprüfung
  statt Prüfmustern je Modell.
- Dashboard: Karte **Zähler** mit Auswahl, Status und Rohdaten des letzten Telegramms (Kopieren für Rückmeldungen).
  Der gewählte Modellname wird für ortsnetz-auslastung.de übernommen.
- Neues festes Profil: EMH mMe4.0.
- Feste D0-Profile: Werte von Zählern, die nur alle 60 s angefragt werden (Iskra MT174, Itron ACE3000), wurden
  nach 5 s ungültig – Zeitlimit jetzt 150 s (sonst 10 s).
- README: vollständige Zählerliste, Abschnitt „Neuen Zähler melden“, Tests in `tests/`.

## 1.0.0

- Erste Version: Board und Zähler per Paket wählbar (4 Boards, 13 SML- und 5 D0-Profile).
- SML-Werte werden automatisch mit dem Skalierfaktor und der Einheit aus dem Telegramm umgerechnet –
  keine Umrechnungsfaktoren mehr in der YAML.
- Web-Dashboard direkt auf dem ESP (offline, hell/dunkel automatisch): Energiefluss je Phase,
  Phasen-Tachos, Zählerstände, 7-Tage-Verlauf mit Werten an den Balken, Karten ohne Daten blenden sich aus.
- Optional: Ortsnetz-Auslastung (ortsnetz-auslastung.de) mit Statuskarte, Spannungsstatistik und
  Einstellmaske im Dashboard.
