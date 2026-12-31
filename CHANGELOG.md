# Änderungen

## Unveröffentlicht

### Neu

- **Demo-Vorschau der Testversion** unter https://2nice4u.github.io/esphome-stromzaehler/dev/ (Stand von `dev`);
  die normale Demo zeigt weiter den Stand von `main`.
- **Marker** (Karte Zählerstände): Zählerstand mit Uhrzeit und Namen festhalten, z. B. „Anreise“ und „Abreise“ in einer
  Ferienwohnung. Bis zu 20 Marker, gespeichert auf dem Gerät (geschrieben nur beim Setzen, Umbenennen, Löschen).
  Zwischen zwei Markern: Verbrauch, Dauer und Kosten (Arbeitspreis, wahlweise mit anteiligem Grundpreis), als
  **PDF-Nachweis** mit Unterschriftsfeldern; alle Marker als CSV.
- **PDF für die Abrechnung:** Ablesebeleg zum Stichtag (auch **„Jetzt“** mit aktueller Uhrzeit, direkt vom Zähler),
  Monatsübersicht und Zählerstände täglich wahlweise als CSV oder PDF (über die Druckansicht, „Als PDF speichern“).
  Zählernummer und Anschrift gelten für alle Ausdrucke und bleiben nur im Browser. Ohne eigene Eingabe steht die
  Zählernummer aus dem Telegramm („Zähler erkannt“) auf dem Ausdruck.
- **Zeigen: Bezug / Einspeisung** für Marker und Stichtag (Tabelle, Auswertung, PDF, CSV); ab Werk nur Bezug.
  Gespeichert wird immer beides, die Einspeisung lässt sich also jederzeit wieder einblenden.

### Geändert

- **Dashboard: Monate, Statistik und Kosten klarer getrennt.** Die Karte „Monate“ heißt jetzt **„Zählerstände“** (Stand
  am Monatsersten, wie auf der Rechnung) und hat eine eigene Farbe und ein Zählersymbol. Darunter neu „Für die
  Abrechnung“: **Stand an einem Stichtag** (Bezug und Einspeisung um 0:00, z. B. für Umzug oder Tarifwechsel), die
  Monatsübersicht als CSV und **Zählerstände täglich** als CSV (aus Monatsstand und Tageswerten berechnet, Tage mit
  Lücke dazwischen als „ungenau“ markiert). Die **Tarife** stehen jetzt in der Karte „Kosten“. Der Verbrauch je Tag als
  CSV (bisher „Tagesgenaue Statistik“ bei Monate) liegt jetzt als **„CSV Tage“** in der Statistik und gilt für deren
  Zeitraum. Statistik und Zählerstände zeigen im Kopf in einer Zeile, wofür sie da sind.

## 1.6.0 – 27. Dezember 2026

### Neu

- **Statistik-Karte im Dashboard (zugeklappt unter „Letzte 7 Tage“, lädt die Tageswerte erst beim Aufklappen):** Zeitraum frei wählbar (Von/Bis oder 12 Monate, Dieses Jahr, Letztes
  Jahr, Alles). Kacheln für Bezug, Einspeisung, PV-Erzeugung, selbst genutzt, Eigenverbrauchsquote und Autarkiegrad; mit
  eingetragenem Tarif auch Kosten, Vergütung und „Gespart durch PV“ (taggenau mit dem jeweils gültigen Tarif, wie im
  CSV-Export). Das Diagramm zeigt Tage, Wochen oder Monate (vorgewählt nach Länge des Zeitraums) in kWh oder €; Balken
  antippen zeigt alle Werte. Die Werte kommen aus den Tageswerten (`/tage.csv`), auf dem ESP ändert sich nichts.
- **Druckansicht der Statistik:** Knopf „Drucken / PDF“ mit Zählernummer und Name/Anschrift (nur im Browser gespeichert),
  Tarifdaten, Kennzahlen, Diagramm, Tabelle mit Summe und Rechenwegen als Fußnote.

- **CSV-Export in zwei Bereichen:** „Monatsübersicht“ (Zählerstände zum 1. jedes Monats, eine Zeile pro Monat, bis zu 24
  Monate, Von/Bis-Monat) und „Tagesgenaue Statistik“ (eine Zeile pro Tag: ganzes Jahr oder Von – bis mit Datum, frei im
  ganzen Bestand bis 1827 Tage). Beide Dateien enthalten jetzt die Tarifangaben der Zeile (Tarif gültig ab, Arbeitspreis,
  Grundpreis, Vergütung) und in der letzten Zeile den Rechenweg der Kosten. Statt der gemeinsamen Auswahl „pro Monat/pro Tag“
  mit mehreren Zeitraumarten gibt es zwei Knöpfe. Behoben: Der alte Knopf exportierte bei „pro Tag“ trotzdem Monate.

- **Behoben: Monatsexport im Testbetrieb:** Der Export begrenzte die Monate nach der Uhr des Browsers und meldete „keine
  Monatswerte“, wenn das Gerät in einer anderen Zeit lief (Zeitreise-Test). „Jetzt“ ist jetzt der laufende Monat des Geräts.

- **Diagnose: Hänger der Hauptschleife mit Namen.** Meldet ESPHome, dass eine Komponente die Schleife aufgehalten hat
  ("… took a long time"), steht im Ereignisprotokoll jetzt zusätzlich z. B. „Langsam: web_server 2310 ms“ (ab 0,5 s, höchstens
  eine Meldung pro Minute). Vorher stand das nur im Live-Log.
- **Dashboard braucht weniger Rechenzeit:** Die Punkte auf den Leitungen laufen jetzt als verschobener Streifen im Compositor
  des Browsers (nur `transform`, kein JavaScript-Zeitgeber, kein Neuzeichnen). Farbübergänge auf den großen Zahlen und die
  Balkenanimation der PV-Anzeige entfallen, der Sekundentakt baut die Seite nur noch alle 5 s neu auf (neue Daten lösen
  selbst aus). Bitte in Chromium (Shift+Esc) vergleichen: vorher 14–22 % auf der Startseite.
- **Kostenkachel eindeutiger:** „Gespart durch PV“ nennt den Monat in der grauen Zeile (gilt nur für den laufenden Monat); bei den
  Zählerständen steht der Wert allein, darunter klein „Stand am 1. → jetzt“ (bzw. „ab 15.“).
- **Monatstabelle lesbarer:** abgesetzter Tabellenkopf, jede zweite Zeile mit anderem Hintergrund, der laufende Monat mit
  Streifen links, mehr Zeilenabstand und die Einheit „kWh“ in der Überschrift statt in jeder Zelle. Gilt auch für die
  Tariftabelle darunter. Auf dem PC steht die Karte „Monate“ jetzt in der rechten Spalte unter „Klima“ (neben Kosten und
  Spitzenleistung, wo vorher Platz frei war); am Handy bleibt sie unter den Kosten. Nur die Anzeige im Dashboard, die
  Firmware bleibt unverändert.

- **Kosten und Monate (ESP32-Dashboard):** Tarifliste mit „gültig ab“ (bis 8, rückwirkend, Wechsel im Monat
  anteilig), Kostenkarte (heute, gestern, 7 Tage, Monat, Vormonat, Vergütung) und Monatsübersicht mit Zählerstand
  am 1. für die letzten 24 Monate (rollierend). CSV-Export nach Kalenderjahr, von–bis oder letzten 1–24 Monaten.
  Neue Einträge „Zählerstand Monatsanfang Bezug/Einspeisung“ für Home Assistant, auch in der Light-Firmware (beim
  ESP8266 hinter den WLAN-Daten gespeichert, nichts verrutscht).
- **Diagnose (ESP32): Speicherstand vor dem Absturz und Ethernet-Link-Wackler.** Nach einem Absturz, Watchdog- oder
  Brownout-Neustart steht im Ereignisprotokoll „Heap zuletzt: frei …, Block …, min … kB“ (Stand höchstens 5 s vor
  dem Absturz), dazu bei Ethernet „Link: n× weg, zuletzt vor … s, lief … h“. Kurze Ethernet-Link-Aussetzer unter 5 s, die die Netzwerk-Überwachung nicht als Ausfall zeigt,
  erscheinen als „Ethernet-Link: n× kurz weg“ (höchstens einmal pro Minute).
- **PV-Monatsanfang nach Stromausfall:** Fällt der Strom über den Monatswechsel aus, übernimmt der nachträgliche
  Monatsanfang den PV-Stand erst, wenn er frisch von der Quelle kam (vorher: der gespeicherte Stand von vor dem
  Ausfall, die PV in der Zwischenzeit fehlte). Bis dahin bleibt der PV-Wert leer und wird mit „ab Tag x“ nachgetragen.
  Verschärft: Der Stand muss aus einer Abfrage stammen, die nach dem Setzen des Monatsanfangs kam, und gilt nur als frisch,
  wenn der Wert wirklich übernommen wurde. Neue Logzeilen (`pv`, `monat`) zeigen, welchen PV-Stand das Gerät nimmt.
- **Zeitserver einstellbar:** „Zeitserver“ (leer = pool.ntp.org) unter Diagnose bzw. in HA, z. B. der Router in
  einem Netz ohne Internet. ESP32-Dashboard zusätzlich „Uhrzeit des Geräts“ und **Statistik löschen** (Monate, Tage,
  Spitzen, Verlauf).
- **Testgerät: Zeitserver mit Testzeit** – Sprünge vor Mitternacht, Monats-/Jahresende und Zeitumstellung, Automatik
  (alle N Minuten ein Tag), übersprungene Zeit wird in Zähler- und OpenDTU-Sim nachgezählt; zum Testen von Kosten,
  Monats-/Tageswerten und CSV-Export in Minuten statt Monaten.
- **Testgerät: Testpläne „Zeitreise“** (kurz ~25 min, Kalender ~50 min, Überlauf ~40 min) – springen selbst durch
  Tage, Monate und Jahre (Schalttag, Sommer-/Winterzeit, Stromausfälle über Nacht und über den Monatswechsel,
  Überlauf von Monats- und Tagesspeicher) und vergleichen nach jeder Mitternacht `/tage.csv` und die Monatswerte des
  Prüflings mit den eigenen Zählerständen. Debug-Ausgabe mit Ablauf, Soll/Ist je Tag und Monat und Rohdaten unter
  `:8080/zeitreise.csv`; „Zeitreise aufräumen“ stellt den Prüfling danach zurück.
  Für den Überlauf-Plan speicherschonender (kein Absturz mehr beim Einlesen von 1827 Tagen, Debug-CSV kompakt, Heap im
  Ablauf-Log); ein nachträglicher Monatsanfang direkt nach einem Zeitsprung mit etwas zu niedrigem PV-Stand zählt nur
  als Hinweis (Simulationseffekt), nicht als Fehler – nach einem Stromausfall nicht: dort ist ein zu niedriger PV-Stand ein Fehler. Die große `/tage.csv`-Antwort und die Tageswerte liegen im PSRAM
  (bei ESPHome nutzt `new`/`malloc` nur den internen RAM); der Ablauf-Log zeigt internen RAM und PSRAM getrennt.
  Das Webinterface zeigt die Bauzeit der Firmware und einen Link „ESPHome“; `/zeitreise.csv` nennt die Firmware von
  Testgerät und Prüfling. Die Oberfläche heißt jetzt `testgeraet-oberflaeche.js`, damit eine alte Kopie im Builder-Ordner
  sie nicht mehr verdeckt (ESPHome sucht `js_include` zuerst im eigenen Config-Ordner).
- **Zeitzone ausdrücklich dokumentiert:** Die Firmware rechnet fest in Berlin-Zeit (README, „Was du brauchst“).
  Testgerät: Sprungziele rechnen mit eigener Ortszeit-Rechnung statt `mktime` (lag auf dem ESP32 eine Stunde daneben).
- **Statistik löschen & Zähler neu:** setzt auch den PV-Gesamtertrag zurück (nimmt beim nächsten Abruf den Stand der
  PV-Quelle, auch wenn er kleiner ist). Dashboard: statt der einfachen Rückfrage ein Dialog mit Anzahl der Tage und
  Monate, Export aller Tage/Monate als CSV und Bestätigung durch Eintippen.
- **Testgerät:** Sprünge landen 1 Minute vor dem Ereignis (vorher 2), die Zeitreise-Pläne laufen damit etwa ein Drittel
  kürzer; Hinweis in der Debug-Ausgabe, wenn der Prüfling PV mit 0 zählt, obwohl das Testgerät PV liefert.
- **PV-Kachel mit Tagesspitze (ESP32):** „PV jetzt“ zeigt Spitze heute und gestern mit Uhrzeit und Balken im
  Sonnenverlauf (Reset um Mitternacht) und den Gesamtertrag als Pille oben rechts; die eigene Kachel „PV gesamt“
  entfällt. Neue Einträge „PV Spitze heute“ und „PV Spitze gestern“ für Home Assistant.
- **Versionsnummer der Testversion:** dev-latest heißt jetzt nach dem neuesten Release, z. B.
  `1.6.0-beta1.dev.20261208.3577cf5` („Stand nach beta1“, statt `1.6.0-dev.…`). Kopfzeile und Firmware-Bereich zeigen
  kurz „v1.6.0-beta1 · Test vom 08.12.2026“, die volle Nummer im Tooltip. Der Update-Vergleich kennt beide Schreibweisen.
- **Version beim Eigenbau automatisch:** `pakete/version.yaml` wird nach jedem Release von einer Action auf
  „<neuestes Release>.dev“ gesetzt. Neuer Eintrag **„Firmware gebaut“** (Zeitpunkt des Baus, auch in HA) – im
  Dashboard unter Firmware als „· gebaut 08.12.2026 20:15“; unterscheidet auch selbst gebaute Stände.
- **ESP8266, erster Start:** löscht einmal den Funk-/WLAN-Bereich des SDK am Ende des Flash und startet neu – nach
  einem Umstieg von Tasmota übers Netz stürzte die Firmware sonst beim ersten Start im WLAN-Treiber ab. Eigene
  Einstellungen bleiben erhalten; nach dem Update eines laufenden Geräts und nach Werkseinstellungen (auch 5× Strom
  aus/an) gibt es diesen einen zusätzlichen Neustart ebenfalls.
- **PV-Auswertung und Tageswerte (ESP32):** PV-Erzeugung am Monatsanfang mitgespeichert; Monatsübersicht und CSV mit
  Eigenverbrauch, Verbrauch ohne PV und „gespart durch PV“. Tageswerte (Bezug, Einspeisung, PV) der letzten 5 Jahre,
  abrufbar unter `/tage.csv`; CSV-Export im Dashboard wahlweise pro Tag.
- **Light-Firmware für ESP8266 (D1 mini, NodeMCU, Leseköpfe mit ESP-01S):** Zählerauswahl mit Automatik, SML und
  D0, Home Assistant, Lesekopf-Test und Diagnose – ohne eigenes Dashboard, Bedienung über die
  ESPHome-Weboberfläche und Home Assistant. Gebaut für 1 MB Flash, Updates komprimiert (`.ota.bin.gz`).
  Auswahl „Lesekopf-Anschluss“: automatisch, D7/D8 (D1 mini) oder RX/TX (ESP-01S). Home Assistant verbindet sich
  unverschlüsselt (sonst passt das Update nicht in 1 MB). „Letzter Absturz“ zeigt nach einer Exception oder einem
  Watchdog-Neustart Grund, Programmadresse und Rückverfolgung; die passende `firmware.elf` liegt im Actions-Lauf.
  Speicher beim ESP8266 entlastet (rund 5 kB mehr frei): SML mit nur einem fest reservierten Puffer (Prüfsumme läuft
  beim Empfang mit), UART-Empfangspuffer 768 statt 2048 Byte, „Zähler-Rohdaten“ höchstens 500 Zeichen. Die
  Absturz-Ausgabe des Frameworks geht nicht mehr auf den Lesekopf-UART (bei 9600 Baud dauerte sie Sekunden und ein
  Watchdog überdeckte den eigentlichen Grund); „Letzter Absturz“ erkennt jetzt auch Abort/Panic, z. B. wenn kein
  Speicher mehr frei ist. Neuer Sensor „Speicher Fragmentierung“. Regler „Sendeintervall Live-Werte“ (ab Werk 5 s):
  Zählerwerte gehen seltener an Weboberfläche, HA und MQTT, ausgewertet wird weiter jedes Telegramm.
- ESP8266: weniger Live-Nachrichten und weniger RAM – „Leistung geglättet“ im Sendeintervall, „MQTT Status“ nur bei
  Änderung, „Zähler-Status“ alle 30 s, „Zähler-Rohdaten“ alle 60 s, „Zählerdaten Alter“ alle 30 s; Ereignisliste
  8 Einträge, Glättung höchstens 60 s, Knotenvorrat 192 (zusammen rund 2 kB). „Leistung gesamt“ geht bei allen
  Firmwares mit jedem Telegramm raus, auch wenn das Sendeintervall länger ist (z. B. für eine Nulleinspeisung).
  Hinweis: Das Update auf 2253216 (neuer Regler) hat beim ESP8266 einmalig die WLAN-Daten verschoben.
- ESP8266: Zählerauswahl nach Protokoll (7 Einträge) statt 68 Modellen – das JSON der langen Liste brachte den
  ESP8266 beim Verbinden der Webseite zum Absturz. Gespeicherte Auswahl einmal neu wählen.
- ESP8266: 42 statt ~57 Einträge nach außen (Rohdaten, Zähler-Status, Zählermodell, Fehlerquote, Werte verworfen,
  Netz-Abbrüche, Zähler-Lücke, Neustarts, Fragmentierung, Letzte Ereignisse, Lesekopf Pins, Safe-Mode- und
  Zurücksetzen-Knopf intern) – der Zustandsabgleich mit HA brachte den ESP8266 sonst kurz nach dem Start zum Absturz.
- ESP8266: **ohne MQTT** – ESPHome legt für jeden Eintrag ein MQTT-Gegenstück fest im RAM an (rund 4 kB, auch bei
  ausgeschaltetem MQTT). Fest belegter Speicher 42,5 statt 48 kB, Firmware 50 kB kleiner. **Nach diesem Update das
  WLAN einmal neu einrichten** (die gespeicherten MQTT-Einstellungen fallen weg, die Reihenfolge verschiebt sich).
- ESP8266: Netzwerk mit kleinen Paketen (536 statt 1460 Byte) und höchstens 4 wartende Live-Meldungen je offener
  Webseite – eine offene Weboberfläche kostete 8–10 kB und brachte den ESP8266 zum Absturz.
- ESP8266: Rohdaten-Text nur noch nach einer Abfrage statt bei jedem Telegramm (weniger Speicherspitzen),
  SML-Knoten kompakter, „Letzte Ereignisse“ und 7-Tage-Verlauf entfallen in der Light-Firmware (gab es dort nur
  intern). Fest belegter Speicher 40,9 statt 42,5 kB. Der 7-Tage-Verlauf steckt jetzt in `pakete/verlauf.yaml` und
  kommt mit dem Dashboard.
- ESP8266: Hinweiskasten oben auf der Weboberfläche mit Link zur neuesten Firmware-Datei, zu allen Versionen und
  zur Anleitung – auch ein fertig geflashtes Gerät findet so sein Update. Die Weboberfläche kommt dafür wieder aus dem Internet
  (`local: false`, wie bei den meisten ESPHome-Geräten) statt eingebaut – Firmware rund 26 KB kleiner. Der Kasten fragt
  GitHub nach dem neuesten Release und zeigt dessen Version mit Direktlink – oder, solange es keine ESP8266-Datei
  gibt, einen Hinweis auf die Testversion.
- **Reset ohne USB:** Fertige Firmwares (ESP32 und ESP8266) setzen sich nach **5× Strom aus/an** (jeweils innerhalb
  von 10 s) auf Werkseinstellungen zurück und öffnen den Hotspot – Notausgang, wenn das Web-Passwort vergessen ist
  oder man an einen ESP-01S-Lesekopf nicht mit USB herankommt.
- **Light-Firmware mit Web-Passwort:** „Web Benutzer“ und „Web Passwort ändern“ auf der ESPHome-Weboberfläche bzw. in
  HA, Knopf „Web-Zugang zurücksetzen“ in HA. Gespeicherte WLAN-Daten bleiben beim Update erhalten.
- **Zählererkennung:** „Zähler erkannt“ zeigt Hersteller und Zählernummer aus dem Telegramm – bei SML aus der
  Server-ID (z. B. „Logarex (LOG) · 1 LOG 00 6517 1486“, wie auf dem Typenschild), bei D0 aus der Kennungszeile
  (z. B. „Iskraemeco (ISK) · MT174-0001“). Im Dashboard unter Einstellungen → Zähler, in HA als Diagnose-Eintrag.
- **Spitzenleistung:** „Spitzenleistung Bezug heute“ und „… Einspeisung heute“ (W), um Mitternacht zurückgesetzt.
  Im Dashboard eine Karte mit Uhrzeit und dem Vortag; die Kacheln füllen sich wie Balken zum direkten Vergleich.
- **Regelabweichung:** zeigt, wie gut eine Nulleinspeisung um 0 W regelt (mittlere Abweichung der letzten 30 s,
  nur solange die Leistung um 0 pendelt). Im Dashboard steht dann „Ausgeglichen · Regelabweichung ±… W“.
- **„Automatisch erkennen“ übernimmt den Fund:** Ist das Protokoll gefunden, stellt sich die Auswahl „Zähler“ auf
  den passenden allgemeinen Eintrag – nach einem Neustart ist er sofort aktiv statt neu zu suchen. „Zähler-Status“
  zeigt während der Suche, was gerade probiert wird, wie lange noch, welche Runde und wie viele Bytes ankommen
  (0 Bytes = Lesekopf/Pins prüfen). In der Light-Firmware ist „Zähler-Status“ dafür wieder sichtbar.
- ESP8266: „Lesekopf-Anschluss“: **Automatisch erkennen** (ab Werk, erst RX/TX, dann D7/D8; das gefundene Paar wird
  fest übernommen), **D7/D8** oder **RX/TX** – je ein Eintrag statt getrennter Einträge pro Board. Geräte mit 1 MB
  Flash nehmen immer RX/TX. Wer bisher RX/TX gewählt hatte, stellt es einmal neu ein.
- Klarere Namen: „Wemos D1 mini (ESP8266)“ für die Light-Firmware, „Wemos D1 mini ESP32“ für die große Firmware
  (README, Auswahl „Lesekopf-Anschluss“; die gespeicherte Auswahl bleibt).
- Fertige Firmwares (ESP32 und ESP8266): Hotspot mit festem Passwort **`stromzaehler`** statt offen (steht in der
  README). Hält Handys und Vorbeigehende fern; kein echter Schutz.
- SML-Auswertung ohne Speicheranforderungen pro Telegramm (fester Knoten-Vorrat statt Baum aus Einzelblöcken) –
  für alle Firmwares, Ergebnis unverändert. Neue Dateien
  `stromzaehler-esp8266.factory.bin` / `.ota.bin` / `.ota.bin.gz` in jedem Release.
- **Eindeutiger Gerätename bei der fertigen Firmware:** Das Ende der MAC-Adresse wird angehängt, z. B.
  `stromzaehler-a1b2c3` (Hotspot, `…local`, Home Assistant). **Achtung beim Update:** Geräte heißen danach nicht mehr
  `stromzaehler` – Lesezeichen auf `http://stromzaehler.local/` anpassen; Home Assistant findet das Gerät in der Regel
  von selbst wieder. Ein leeres MQTT-Topic nimmt jetzt den Gerätenamen (ein gespeichertes Topic bleibt).
- Intern: ESP32-Teile der Diagnose (Absturzbericht, Speicher-Minimum, Chip-Temperatur) in `pakete/diagnose-esp32.yaml`,
  eingebunden über die Board-Dateien. Für die ESP32-Firmwares ändert sich nichts.


### Geändert

- **„Zähler-Status“ in Home Assistant ist ruhiger:** Der Sensor zeigt nur noch den Zustand („SML 9600 8N1 · in
  Ordnung“, „… · Fehler häufen sich (3 % der letzten 1000)“ ab 1 % und mindestens 100 Telegrammen, „… · keine
  Telegramme mehr“) und ändert sich nur bei echten Wechseln. Bisher kam alle 5 s ein neuer Text (Telegrammzähler,
  „vor x s“), also rund 17.000 Logbuch-Einträge am Tag. Der ausführliche Text steht weiter im Dashboard (neuer
  interner Sensor „Zähler-Status Details“). Wer eine Automation auf den alten Text gebaut hat, muss sie anpassen.
- **Weniger Einträge in der Home-Assistant-Datenbank:** Spannung L1–L3 und Netzfrequenz gehen nur noch bei einer
  Änderung ab „Filter Spannung“ (ab Werk 0,5 V) bzw. „Filter Frequenz“ (ab Werk 0,02 Hz) raus, spätestens alle 30 s.
  Beide sind im Dashboard unter Einstellungen → Zähler und in HA einstellbar; 0 = jede Änderung wie bisher.
  „Leistung gesamt“ und die Phasenleistungen bleiben unverändert. „Zählerdaten Alter“ meldet unter 5 s eine 0 und
  ändert sich damit nur noch bei einem Aussetzer (bisher alle 10 s ein Wert).
  „Bezug gesamt“ und „Einspeisung gesamt“ gehen nur bei Änderung raus, spätestens alle 60 s (bisher mit jedem
  Telegramm derselbe Wert). „Hausverbrauch“ wird nicht mehr doppelt gemeldet, wenn Zählertelegramm und PV-Abfrage
  in dieselbe Sekunde fallen.

### Testen und Ablauf

- **Automatische Testversion „dev-latest“:** Jeder Push auf `dev` baut die Firmware und aktualisiert ein einziges
  Pre-Release `dev-latest` (feste Adresse …/releases/tag/dev-latest) mit Beschreibung aus diesem CHANGELOG.
  Keine einzelnen Test-Tags mehr nötig.
- **Testversionen anbieten** (fertige Firmware, ab Werk aus): zweiter Update-Eintrag für dev-latest, nur im Dashboard.
  Dort Testversion mit Datum, Installieren, „Änderungen (Test)“ und aufklappbar „Bitte testen“ (Text aus dem
  Pre-Release). Bei installierter Testversion heißt der Knopf für die fertige Version „Zurück zu v…“.
- **Dashboard, Link „Änderungen“:** zeigte nach einem versehentlich nicht als Pre-Release markierten Test-Tag weiter
  auf diesen. Tags mit Zusatz (-test, -dev) zählen nicht mehr als neuestes Release, ein veralteter gemerkter Stand
  wird verworfen.

## 1.5.0 – 7. Dezember 2026

### Neu

- **PV-Erzeugung (optional):** Leistung und Ertrag von einer OpenDTU, einstellbar unter Einstellungen → PV-Erzeugung.
  Kacheln PV jetzt, Hausverbrauch und PV gesamt, Leistungsfluss Sonne → Haus ↔ Netz, Punkt „PV“ in der Statusgruppe.
  In Home Assistant: PV Leistung, PV heute, PV gesamt, Hausverbrauch, Eigenverbrauch heute. Nachtzustand und
  Gesamtertrag 0 nach einem DTU-Neustart werden abgefangen; fehlt der Leistungswert, gilt er als unbekannt statt 0 W.
- **Geglättete Leistung:** gleitender Mittelwert als eigener Eintrag, Fenster im Dashboard und in Home Assistant einstellbar.
- **WLAN wechseln** im Dashboard (nur WLAN-Boards): Netzliste, Passwort, Verbinden; bei Fehlschlag zurück ins alte Netz.
- **Zugangsschutz** fürs Dashboard (Einstellungen → Zugang): Benutzer und Passwort, Digest-Anmeldung, ab Werk aus.
  Rettung über den Knopf „Web-Zugang zurücksetzen“ in Home Assistant. Für eigene Builds `pakete/zugang.yaml`.
- **Lesekopf-Test** (Universal): Testmuster über Spiegel oder Papier, Ergebnis mit Anleitung.
- **Lesekopf-Typ** (ESP32-C3): Hichi WiFi v2, bitShake Air, stromleser WiFi und SMI SMA V32 mit festen Pins wählbar,
  eine C3-Firmware für alle (noch ungetestet). Auswahl gruppiert in „Eigener Lesekopf“ und „Komplettlösung“
  (Lesekopf mit eingebautem ESP32-C3), mit Anschluss-Hinweis. Der gewählte Typ steht als Schildchen in der Kopfzeile.
- **Diagnose** (Einstellungen → Diagnose):
  - Kennzahlen (Laufzeit, Neustarts, Netz-Abbrüche, längste Zählerlücke), letzter Neustart mit Grund,
    Speicher und Loop-Zeit mit Verlauf, Chip-Temperatur.
  - **Ereignisprotokoll** der letzten 20 Ereignisse, bleibt über Neustarts erhalten. Nach einem Watchdog-Neustart
    zusätzlich die **Watchdog-Spur**: welcher Prozess festhing und welcher Programmteil zuletzt lief.
  - Wiederholte Ausfälle (Zähler, PV-Quelle, Netzwerk, Home Assistant, MQTT) innerhalb von 10 min werden zu einem
    Sammeleintrag wie „Zähler: 14× weg, max 95 s“, damit sie Neustarts und Watchdog-Einträge nicht verdrängen.
  - **Diagnosebericht** zum Herunterladen (ohne Passwörter, WLAN-Namen und Adressen) und Knopf **Zurücksetzen**.
  - **Absturzbericht:** Nach einem Absturz bleiben Grund, PC und Backtrace im Flash gespeichert, stehen unter
    Diagnose (mit Kopieren-Knopf) und im Diagnosebericht – bis zum nächsten Absturz oder „Zurücksetzen“.
  - In Home Assistant: Neustart Grund, Neustarts, Netz-Abbrüche, Zähler Lücke max, Speicher frei / Minimum /
    größter Block, Loop Zeit max, Chip-Temperatur; Zähler Telegramme / Fehler / Werte verworfen (standardmäßig aus).

### Stabilität

- **PV-Abfrage im Hintergrund:** läuft in einem eigenen Prozess, die Hauptschleife wartet nie mehr auf die OpenDTU.
  Vorher hielt jede langsame oder ausbleibende Antwort sie bis zu 1 s an – die Ursache für Hänger und einen
  Watchdog-Neustart unter Last. Bei Ausfall wird seltener gefragt (ab 3 Fehlern jede Minute, ab 5 alle 2 min,
  ab 7 alle 5 min), Meldung nur beim Ausfall und bei der Rückkehr, unplausible Werte werden verworfen.
- **Startreihenfolge korrigiert:** ESPHome hatte die Startaktionen der Pakete zusammengelegt und zu früh ausgeführt.
  Dadurch waren nach einem Neustart Zugangsschutz und Lesekopf-Typ wirkungslos, und der Neustart fehlte in der Diagnose.
- **Auslesung abgesichert** (nach einer Durchsicht von außen):
  - D0-Zähler ohne abschließendes „!“ liefern jetzt Werte.
  - D0-Abfragebetrieb: Prüfsumme (BCC) wird geprüft.
  - SML: Werte nur mit passender Einheit und im plausiblen Bereich, Escape-Folgen und mehrbytige Längenfelder,
    begrenzte Verschachtelungstiefe; Telegramme nur mit unbekannten Codes zählen nicht als Erfolg.
  - Leistung, Phasenleistung, Spannung und Frequenz werden nach 10 s ohne neuen Wert ungültig.
  - „Bezug heute“ und „Einspeisung heute“ werden nie negativ: Sinkt der Zählerstand unter den Stand von 0:00 Uhr
    (Zählertausch, Simulator), beginnt der Tageswert neu, mit Eintrag im Ereignisprotokoll.
  - UART-Empfangspuffer auf 2 KB vergrößert; Überlauf von millis() nach 49,7 Tagen getestet.
- **WLAN-Boards ohne Stromsparmodus:** Dashboard und Home Assistant bekommen ihre Antworten sofort statt erst beim
  nächsten Aufwachen des Funkmoduls (bis zu ~1 s pro Anfrage). Kostet ~20–30 mA mehr.

### Dashboard

- **Eingabe- und Auswahlfelder** unter Einstellungen deutlich besser erkennbar: hell mit kräftigem Rahmen, dunkel mit
  Rahmen in der Farbe des Bereichs.
- **Hausverbrauch** wird bei jedem neuen Zählerwert neu berechnet, so oft wie „Leistung jetzt“.
- **Sparsamer:** Die Punkte im Leistungsfluss bewegen sich 5× pro Sekunde statt als Animation mit 60 Bildern pro
  Sekunde. Bei „Bewegung reduzieren“ und im Hintergrund-Tab stehen sie still.
- Kachel „Leistung jetzt“: Symbole springen nicht mehr, wenn die Leistung zwischen drei- und vierstellig wechselt.
- Kacheln für Leistung, Netzfrequenz und Phasen bleiben bei Datenausfall mit „–“ stehen; „Hausverbrauch“ wird
  ausgeblendet, solange der Wechselrichter schläft.
- Am Handy: Statusboxen untereinander, Lesekopf-Pins zweizeilig (RX blau, TX orange).

### Testen und Ablauf

- **Testwerkzeuge** in `werkzeuge/`: Belastungstest mit Referenz-, Last- und Erholungsphase, Profilen, CSV und
  Rückgabewert; OpenDTU-Simulator; Zähler-Simulator über USB-TTL. Abschnitt „Testen“ mit Checkliste und
  Release-Kriterien in der README.
- **Testgerät** (`werkzeuge/testgeraet/`, ESP32-S3): simuliert Zähler (SML, D0, D0-Abfrage) und OpenDTU, beobachtet
  und belastet den Prüfling, schaltet ihn über ein MOSFET-Modul aus und ein, Testpläne mit Bewertung, eigenes
  Webinterface mit Protokoll als CSV und Absturzbericht.
- Testversionen kommen als Pre-Release vom Branch `dev` (Tags wie `v1.5.0-test1`); das Dashboard zeigt das reguläre
  Release auch bei installierter Testversion als neuer an.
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
