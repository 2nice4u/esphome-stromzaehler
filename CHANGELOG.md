# Änderungen

## Unveröffentlicht (1.5.0)

- **PV-Erzeugung (optional):** Leistung und Ertrag von einer OpenDTU holen, einstellbar im Dashboard
  (Einstellungen → PV-Erzeugung). Neue Kennzahlen PV jetzt, Hausverbrauch und PV gesamt, Leistungsfluss
  Sonne → Haus ↔ Netz, Punkt „PV“ in der Statusgruppe. Einträge PV Leistung, PV heute, PV gesamt, Hausverbrauch
  und Eigenverbrauch heute in Home Assistant. Nachtzustand und Gesamtertrag 0 nach DTU-Neustart werden abgefangen.
- **Geglättete Leistung:** neuer Eintrag „Leistung geglättet“ (gleitender Mittelwert), Fenster „Glättung“ im
  Dashboard und in Home Assistant einstellbar.
- **WLAN wechseln** im Dashboard (Einstellungen → WLAN, nur WLAN-Boards): Netzliste, Passwort, Verbinden – bei
  Fehlschlag automatisch zurück ins bisherige Netz.
- **Zugangsschutz** (Einstellungen → Zugang): Benutzer und Passwort fürs Dashboard, Digest-Anmeldung, ab Werk aus.
  In der fertigen Firmware enthalten, für eigene Builds `pakete/zugang.yaml`. Rettung über den Knopf
  „Web-Zugang zurücksetzen“ in Home Assistant.
- **Lesekopf-Test** (Einstellungen → Zähler, Universal): Testmuster über Spiegel/Papier, Ergebnis mit Anleitung.
- **Lesekopf-Typ** (ESP32-C3, Einstellungen → Zähler): Hichi WiFi v2, bitShake Air, stromleser WiFi und SMI SMA V32
  mit festen Pin-Belegungen wählbar, eine C3-Firmware für alle (ungetestet).
  Der gewählte Lesekopf steht als blaues Schildchen in der Kopfzeile neben der Version (bei „Standard“ ausgeblendet).
- **Hausverbrauch** wird bei jedem neuen Zählerwert neu berechnet (so oft wie „Leistung jetzt“), nicht mehr nur alle 5–10 s.
- **WLAN-Boards ohne Stromsparmodus** (`power_save_mode: none`): Dashboard und Home Assistant bekommen ihre Antworten
  sofort statt erst beim nächsten Aufwachen des Funkmoduls (bis zu ~1 s pro Anfrage). Kostet ~20–30 mA mehr.
- Kachel „Leistung jetzt“: Die Symbole springen nicht mehr hin und her, wenn die Leistung zwischen drei- und vierstellig wechselt.
- **Dashboard sparsamer:** Die laufenden Punkte im Leistungsfluss bewegen sich nur noch 5× pro Sekunde statt als
  Animation mit 60 Bildern pro Sekunde, und die Geschwindigkeit wechselt in 5 festen Stufen. Das spart auf schwachen Rechnern
  deutlich Rechenzeit. Bei „Bewegung reduzieren“ im System und im Hintergrund-Tab stehen die Punkte still.
- **Eingabe- und Auswahlfelder** unter Einstellungen deutlich besser erkennbar: hell mit kräftigem grauem Rahmen,
  dunkel mit Rahmen in der Farbe des jeweiligen Bereichs; Hervorhebung beim Überfahren und ein Ring beim Bearbeiten.
- **PV-Abfrage im Hintergrund:** Die Abfrage der OpenDTU läuft in einem eigenen Prozess, die Hauptschleife wartet
  nie mehr darauf (vorher hielt jede langsame oder ausbleibende Antwort sie bis zu 1 s an). Zeit für die Antwort jetzt 3 s.
- **Watchdog-Spur:** Startet der Watchdog den ESP neu, steht danach im Ereignisprotokoll, welcher Prozess auf den
  Kernen lief (z. B. Hauptschleife oder Netzwerk) und welcher Programmteil zuletzt dran war.
- **Diagnose zurücksetzen** (Einstellungen → Diagnose): setzt Neustarts, Netz-Abbrüche, Zähler-Lücke und das
  Ereignisprotokoll auf null, z. B. vor einem neuen Testlauf.
- PV-Abfrage bei nicht erreichbarer Quelle entschärft: danach seltener
  (ab 3 Fehlern jede Minute, ab 5 alle 2 min, ab 7 alle 5 min); im Log nur noch eine Meldung beim Ausfall und eine bei
  der Rückkehr; Kachel zeigt „nicht erreichbar · Adresse prüfen“, Einstellungen die Adresse und den nächsten Versuch.
- **Testwerkzeuge** in `werkzeuge/`: Belastungstest mit Referenz-, Last- und Erholungsphase, Profilen, CSV und
  Rückgabewert; OpenDTU-Simulator mit Fehlerarten; Zähler-Simulator über USB-TTL. Abschnitt „Testen“ mit
  Checkliste und Release-Kriterien in der README. Neuer Test: Überlauf von millis() nach 49,7 Tagen.
- **Testgerät** (`werkzeuge/testgeraet/`, ESP32-S3): Zähler-Simulator (SML, D0, D0-Abfrage) über UART, OpenDTU-Simulator,
  Beobachter und Belastung des Prüflings über sein Webinterface, Stromzyklen über MOSFET-Modul, Testpläne mit Bewertung,
  eigenes Webinterface, Protokoll als CSV.
- Neue Diagnose-Sensoren: Chip-Temperatur; Zähler Telegramme / Fehler / Werte verworfen (standardmäßig aus).
- PV: unplausible Leistung (unter −100 W oder über 100 kW) wird verworfen.
- Dashboard: Kacheln für Leistung, Netzfrequenz und Phasen bleiben bei Datenausfall (z. B. Lesekopf ab) stehen und
  zeigen „–“ statt zu verschwinden; Kachel „Hausverbrauch“ wird ausgeblendet, solange der Wechselrichter schläft.
- **Startreihenfolge korrigiert:** Die Startaktionen der Pakete (Zugangsschutz, Lesekopf-Typ, PV, Diagnose) wurden
  von ESPHome zu einer zusammengelegt und liefen zu früh – vor dem Laden der gespeicherten Einstellungen. Folgen:
  Zugangsschutz nach einem Neustart nicht aktiv, Lesekopf-Typ nach Neustart wirkungslos, Neustart-Eintrag und
  -Zähler der Diagnose gingen verloren. Jetzt hat jede Startaktion wieder ihre eigene Reihenfolge.
- PV im Ereignisprotokoll erst ab 3 Fehlschlägen in Folge („nicht erreichbar“), „wieder erreichbar“ nur danach;
  Hänger werden ab 1,5 s eingetragen.
- **Auslesung abgesichert** (nach einer Durchsicht von außen):
  - D0-Zähler, die ihr Telegramm ohne abschließendes „!“ senden, liefern jetzt Werte (wurden bisher erkannt,
    aber nie an die Sensoren gegeben).
  - D0-Abfragebetrieb: Prüfsumme (BCC) wird geprüft; falsch oder fehlend = Telegramm verworfen.
  - SML: Wert nur mit passender Einheit und im plausiblen Bereich; Telegramme nur mit unbekannten Codes
    zählen nicht mehr als Erfolg; Escape-Folgen und mehrbytige Längenfelder; Verschachtelungstiefe begrenzt.
  - Leistung, Phasenleistung, Spannung und Frequenz werden nach 10 s ohne neuen Wert ungültig.
  - PV: fehlt der Leistungswert in der Antwort, ist er „unbekannt“ statt 0 W; Fehlerzähler läuft nicht mehr über.
- **Diagnose** (Einstellungen → Diagnose): Kennzahlen (Laufzeit, Neustarts, Netz-Abbrüche, längste Zählerlücke),
  letzter Neustart mit Grund, Speicher und Loop-Zeit mit Verlauf, **Ereignisprotokoll** der letzten 20 Ereignisse
  (bleibt über Neustarts erhalten) und **Diagnosebericht** zum Herunterladen (ohne Passwörter, WLAN-Namen, Adressen).
  Neu in Home Assistant: „Neustart Grund“, „Neustarts“, „Netz-Abbrüche“, „Zähler Lücke max“, „Speicher frei“,
  „Speicher Minimum“, „Speicher größter Block“, „Loop Zeit max“.
- Testversionen kommen künftig als Pre-Release vom Branch `dev` (Tags wie `v1.5.0-test1`); das Dashboard zeigt das
  reguläre Release auch bei installierter Testversion als neuer an.
- Statusboxen am Handy untereinander statt nebeneinander; Lesekopf-Pins zweizeilig (RX blau „empfängt vom Zähler“, TX orange „sendet zum Zähler“).
- UART-Empfangspuffer auf 2 KB vergrößert, damit kurze Wartezeiten der Hauptschleife keine Telegramme kosten.
- README: Hinweis „neue Version sofort holen“ (`refresh: 0s`).

## 1.4.0

- **Klima-Sensor (optional, eigene Builds):** `pakete/klima.yaml` erkennt beim Start SHT4x, AHT20,
  HTU21D/SHT21/Si7021 und BMP280, `pakete/klima-sht3x-bme280.yaml` dasselbe mit SHT3x und BME280. Feste Einträge
  Temperatur, Luftfeuchte, Luftdruck, Taupunkt und Klimasensor in Home Assistant.
- **Klima-Kachel im Dashboard:** Werte mit Tiefst-/Höchstwert seit Mitternacht samt Uhrzeit (auch Luftdruck),
  Drucktendenz (3 h), Taupunkt mit farbigem Abstand (Kondenswasser-Warnung), gefundener Sensor und I²C-Pins. Steht rechts unter Ortsnetz.
- **Neuer Look im Dashboard:** Kennzahlen, Karten, Phasen und Klima mit farbigem Randbalken links und sanftem
  Farbverlauf nach rechts. Die Leistungskachel und die Phasen färben sich nach der Leistung (grün Einspeisung,
  blau < 500 W, orange < 2 kW, rot darüber).
- **Leistungsfluss in der Kachel „Leistung jetzt“:** Strommast und Haus in Kreisen, dazwischen laufende Punkte –
  Richtung nach Bezug/Einspeisung, Tempo nach Leistung, Farbe nach Leistungsstufe; bei Einspeisung eine Sonne am Haus.
- Größere Zahlen in den Kennzahlen, „Zählerstand“ als Unterzeile entfällt.
- I²C-Pins je Board als Substitution `sda_pin`/`scl_pin` (wt32-eth01 33/32, esp32dev und d1-mini-esp32 21/22,
  esp32-c3 6/7), Schild der Kachel über `klima_ort`.

## 1.3.2

- **Selbst bauen direkt von GitHub:** Im ESPHome Builder reicht eine kurze Datei mit `packages: … url: …`
  (siehe `beispiele/home-assistant.yaml`). Aktualisieren = „Install“ drücken. Feste Versionen per `ref: v1.3.2`.
- Dafür werden `universal.h`, `kern.h` und das Dashboard jetzt relativ zur jeweiligen Paketdatei eingebunden
  (die Substitution `repo_pfad` entfällt). Für bestehende Builds ändert sich nichts.
- **Eigene Builds: Hinweis auf neue Versionen.** Das Dashboard schaut im Browser auf GitHub nach dem neuesten
  Release (höchstens alle 6 h) und zeigt unter Einstellungen → Firmware „vX verfügbar – im ESPHome Builder auf
  Install drücken“. Der ESP wird dafür nicht gebraucht; ohne Internet im Browser bleibt der Hinweis weg.
- Lesekopf-Pins im Dashboard (Einstellungen → Zähler: „Lesekopf: RX … · TX …“); in der Vorlage lassen sich
  `rx_pin`/`tx_pin` per Substitution ändern.
- README: Abschnitte „Selbst bauen mit dem ESPHome Builder“ und „Selbst bauen am PC“ mit Aktualisieren.

## 1.3.1

- **Fertige Firmware: verschlüsselte Verbindung zu Home Assistant ohne Abtippen.** Home Assistant erzeugt beim
  Hinzufügen selbst einen Schlüssel und setzt ihn im Gerät (ESPHome `encryption:` ohne festen Schlüssel).
- **Update aus dem Dashboard und aus Home Assistant direkt von GitHub** (fertige Firmware): Einstellungen →
  Firmware zeigt die installierte Version mit Board (z. B. „v1.3.1 · ESP32-C3“) und die neueste Version auf
  GitHub, „Jetzt prüfen“ und „Jetzt aktualisieren“ mit laufendem Balken, Zeitanzeige und der Meldung
  „✓ aktualisiert auf vX“ nach dem Neustart. Die GitHub Action legt dafür je Board eine `manifest-<board>.json`
  ans Release; die Firmware-Version kommt bei Releases aus dem Tag.
- **Werkseinstellungen** im Dashboard (fertige Firmware), mit Sicherheitsabfrage.
- **Tab-Symbol** (Tacho mit Blitz) und aktuelle Leistung im Tab-Titel.
- README: Hinweis zur Standort-Darstellung auf ortsnetz-auslastung.de.

## 1.3.0

- **MQTT (optional):** Broker, Port, Benutzer, Passwort und Topic im Dashboard einstellen (Einstellungen → MQTT),
  ohne neu zu flashen. Status mit Grund bei Fehlern, Home-Assistant-Discovery schaltbar (ab Werk aus). In der
  fertigen Firmware eingebaut, ab Werk aus; eigene Builds: Zeile `mqtt:` in `stromzaehler.yaml`.
- **Statusgruppe in der Kopfzeile:** ● live · ● MQTT · ● Ortsnetz mit Farbe je Zustand, am Handy in eigener Zeile.
- **Fehlerquote:** Anteil verworfener Telegramme der letzten 1000, farbig im Dashboard und als Sensor
  „Zähler Fehlerquote“. Fehler mit Grund (Prüfsumme, ohne Ende, ohne Werte, abgebrochen) im Status und im Log.
- MQTT: Geänderte Verbindungsdaten werden mit einem automatischen Neustart übernommen (ESPHome richtet den
  MQTT-Client nur einmal ein – vorher wurden Änderungen erst nach einem Neustart wirksam). Optionales Feld
  Client-ID, Diagnose im Log (Benutzer, Passwortlänge), Leerzeichen im Passwort bleiben erhalten.
- **Verlauf und Tageswerte bleiben erhalten** (Flash) – auch nach Neustart und Firmware-Update. Verpasste
  Tageswechsel (Gerät über Mitternacht aus) werden erkannt und ohne Wert in den Verlauf geschoben.
- Eigene Builds starten nicht mehr alle 15 min neu, wenn kein Home Assistant verbunden ist.
- Einstellungen: zwei Spalten (links Zähler und MQTT, rechts Ortsnetz).
- „Ortsnetz letzte Übertragung“ nur noch im Dashboard (für Home Assistant zu lang, dort „Unbekannt“).

## 1.2.0

- **Fertige Firmware zum Herunterladen:** GitHub baut zu jedem Release für alle vier Boards eine `.factory.bin`
  (erstes Flashen per USB, z. B. über web.esphome.io) und eine `.ota.bin` (Update von Hand über die
  Weboberfläche). Ohne secrets: WLAN über Hotspot „stromzaehler“ oder Improv, beim WT32-ETH01 per Kabel.
  Universal-Firmware mit Dashboard und Ortsnetz-Auslastung (eingebaut, ab Werk aus).
- Firmware-Build abgesichert: fremde Actions mit festem Commit-Hash, getrennte Rechte (Bauen nur lesen, nur
  das Anhängen ans Release darf schreiben), `SHA256SUMS.txt` und GitHub-Build-Bescheinigung (Attestation) für jede
  `.bin`. Dependabot schlägt Updates der Actions vor.
- Boards aufgeteilt in Hardware (`boards/hw/`) und Netzwerk, `pakete/basis.yaml` in `kern.yaml` und die
  Zugangsdaten. Für eigene Builds mit `stromzaehler.yaml` ändert sich nichts.

## 1.1.1

- **Neues Dashboard-Layout:** sechs Kennzahlen oben (Leistung jetzt in W, bei Einspeisung mit Minus; heute
  bezogen/eingespeist mit Vortag; Netzfrequenz mit Ortsnetz-Zustand; Zählerstände Bezug und Einspeisung gesamt),
  darunter zwei Spalten: links Phasen und die letzten 7 Tage, rechts Ortsnetz. Phasen als eigene Kacheln
  (Leistung im Bogen, Spannung als farbige Pille), Ortsnetz mit Ampeln je Phase und Link zu
  ortsnetz-auslastung.de, Einstellungen (Zähler, Ortsnetz) in einer einklappbaren Karte. Kopfzeile bleibt beim
  Scrollen stehen. Die Energiefluss-Animation entfällt.
- Dashboard: **Knopf Hell/Dunkel/Auto** in der Kopfzeile (wird im Browser gemerkt). Der ESPHome-Link ist jetzt
  als „ESPHome ↗“ beschriftet, damit er nicht mit einem Theme-Knopf verwechselt wird.
- Dashboard: Auswahllisten (Zähler, Ortsnetz-Sensoren) klappten in Chromium am PC sofort wieder zu, weil die
  Seite mit jedem Messwert neu gezeichnet wurde. Jetzt wird bei offener Auswahl nichts neu gezeichnet, und Karten
  werden nur noch ersetzt, wenn sich ihr Inhalt geändert hat.
- Dashboard: Schalter (Senden, Testmodus, Statistik) sprangen erst nach Neuladen um – jetzt sofort.
- Dashboard: Auswahl der Standort-Genauigkeit (3–6 Nachkommastellen) mit Erklärung und Anzeige des gesendeten
  Standorts (benötigt Ortsnetz-Komponente v1.0.1).
- Dashboard: **Standort auf der Karte wählen** (OpenStreetMap, Adresssuche, gestricheltes Feld für die
  eingestellte Genauigkeit). Braucht Internet im Browser, nur beim Öffnen der Karte.
- Neuer Vorschlag im Standortfeld: 52.425219, 11.203260.
- Ortsnetz-Komponente auf v1.0.1.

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
