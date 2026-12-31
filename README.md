# ESPHome: Stromzähler

**Universal-Firmware für Stromzähler mit IR-Lesekopf: SML und D0 (OBIS), Web-Dashboard, Ortsnetz-Auslastung.**

Stromzähler mit optischer Schnittstelle (SML oder D0) mit einem ESP32 und ESPHome auslesen – mit eigenem
Web-Dashboard direkt auf dem ESP und optionaler Teilnahme an
[ortsnetz-auslastung.de](https://www.ortsnetz-auslastung.de/).

**[▶ Demo ansehen](https://2nice4u.github.io/esphome-stromzaehler/)** – das Dashboard im Browser, mit erfundenen
Werten, ohne Gerät.

[![Dashboard dunkel](docs/dashboard-dunkel.png)](https://2nice4u.github.io/esphome-stromzaehler/)

- **Universal-Firmware:** einmal flashen, den Zähler danach im Dashboard aus einer Liste mit 63 Modellen wählen –
  oder automatisch erkennen lassen. SML und D0 (auch Zähler, die angefragt werden müssen).
- **Oder fest einstellen:** In `stromzaehler.yaml` je eine Zeile für Board und Zähler aktivieren.
- **SML ohne Umrechnungsfaktoren:** Skalierfaktor und Einheit werden aus dem Telegramm gelesen und eingerechnet.
  Kein `multiply: 0.0001` & Co. nötig; Werte mit unpassender Einheit werden verworfen statt falsch angezeigt.
- **Web-Dashboard auf dem ESP:** läuft offline, hell/dunkel automatisch oder per Knopf, für Handy und PC. Kennzahlen und
  Zählerstände auf einen Blick, Leistungsfluss Sonne → Haus ↔ Netz, Phasen mit Leistung und Spannung und die letzten
  7 Tage. Einstellungen direkt im Dashboard, fast alle ohne Neustart. Karten ohne Daten blenden sich aus.
- **Home Assistant:** alle Werte per API, Zählerstände direkt fürs Energie-Dashboard. Optional zusätzlich MQTT.
- **PV-Erzeugung (optional):** Leistung und Ertrag von einer OpenDTU, daraus Hausverbrauch und Eigenverbrauch.
- **Ortsnetz-Auslastung (optional):** Netzspannung an ortsnetz-auslastung.de senden. Ampel, Speicherempfehlung,
  Spannungsstatistik und alle Einstellungen direkt im Dashboard.
- **Klima-Sensor (optional):** Temperatur, Luftfeuchte, Luftdruck und Taupunkt am Zählerschrank.
- **Fertige Firmware mit Updates von GitHub,** Diagnose mit Ereignisliste und Absturzbericht, Lesekopf-Test,
  WLAN-Wechsel und Zugangsschutz im Dashboard.

## Was du brauchst

- einen ESP32 (siehe Boards) – oder für die [Light-Firmware](#light-firmware-für-esp8266) einen
  ESP8266 (Wemos D1 mini mit ESP8266, NodeMCU, Lesekopf mit ESP-01S) – und einen IR-Lesekopf mit TTL-Ausgang für 3,3 V (z. B. „Hichi“ oder ähnliche)
- [ESPHome](https://esphome.io/) 2026.11 oder neuer (ESPHome-Dashboard in Home Assistant oder `pip install esphome`)
- **Zeitzone:** Die Firmware rechnet fest in **Berlin-Zeit (MEZ/MESZ)** und stellt die Uhr per NTP. Mitternacht
  (Tagesabschluss), Monatswechsel und Sommer-/Winterzeit richten sich danach – die Zeitzone ist keine Einstellung.
  Für Deutschland, Österreich, die Schweiz und die Nachbarländer in MEZ passt das; wer in einer anderen Zeitzone
  wohnt, bekommt Tages- und Monatswechsel zur Berliner Mitternacht.

### Boards

| Board | Datei | Netzwerk | Lesekopf TX → | Lesekopf RX → |
|---|---|---|---|---|
| ESP32-DevKit | `boards/esp32dev.yaml` | WLAN | GPIO16 | GPIO17 |
| Wemos D1 mini ESP32 | `boards/d1-mini-esp32.yaml` | WLAN | IO16 | IO17 |
| ESP32-C3 (z. B. Super Mini) | `boards/esp32-c3.yaml` | WLAN | GPIO20 | GPIO21 |
| WT32-ETH01 | `boards/wt32-eth01.yaml` | Kabel | GPIO3 (RX0) | GPIO1 (TX0) |

Dazu VCC an 3V3 und GND an GND. Die RX-Leitung des Lesekopfs braucht man nur bei Zählern, die angefragt werden
müssen (Iskra MT174, Itron ACE3000) und für die Init-Sequenz beim LK13BE.

WT32-ETH01: GPIO3/GPIO1 sind auch die Flash-Pins. Zum Flashen per USB-Seriell-Adapter den Lesekopf abziehen,
danach gehen Updates übers Netz.

## Zähler

Hersteller und Typ stehen vorne auf dem Zähler. Viele Modelle senden ab Werk nur Zählerstände und Gesamtleistung.
Für Spannung, Frequenz und Werte je Phase braucht man die **PIN vom Messstellenbetreiber**: damit am Zähler
„InF“ auf „On“ stellen (und „PIN“ auf „OFF“, dann bleibt es so).

### Universal (Standard)

`zaehler: !include zaehler/universal.yaml` – der Zähler wird nach dem Flashen im Dashboard (**Einstellungen → Zähler**)
oder in Home Assistant (Eintrag **Zähler**) ausgewählt. Gilt sofort, ohne neues Flashen.

- **Automatisch erkennen** (Voreinstellung): probiert nacheinander SML, D0 (sendet selbst), D0 auf Anfrage mit
  Baudwechsel und D0 auf Anfrage mit 300 Baud, bis gültige Daten kommen (eine Runde gut 2 Minuten, danach von
  vorn). Ist etwas gefunden, stellt sich die Auswahl „Zähler“ auf den passenden allgemeinen Eintrag (z. B. „anderer
  SML-Zähler · SML“) – so ist er nach einem Neustart sofort aktiv. Wechselt später der Zähler, wieder „Automatisch
  erkennen“ wählen. Was die Suche gerade probiert, zeigt „Zähler-Status“.
- **Modell wählen:** stellt die Schnittstelle direkt passend ein und übernimmt den Modellnamen für
  ortsnetz-auslastung.de.
- **SML:** CRC-geprüft, Skalierfaktor und Einheit aus dem Telegramm. Ein Wert wird nur übernommen, wenn die
  Einheit zum OBIS-Code passt (Leistung W, Zählerstand Wh, Spannung V, Frequenz Hz) und er im plausiblen Bereich
  liegt. Escape-Folgen und lange Längenfelder nach SML-Spezifikation werden verarbeitet.
- **D0:** Anfrage nach IEC 62056-21 (`/?!`, Quittung, Wechsel auf die vom Zähler angebotene Baudrate).
  Statt fester Prüfmuster gilt: Jeder Wert muss eine gültige Zahl mit passender Einheit sein und dasselbe
  Zahlenformat wie zuvor haben (fehlen durch einen Übertragungsfehler Zeichen, wird er verworfen);
  Zählerstände dürfen nicht rückwärts laufen. Vortageswerte (`*96` …) werden ignoriert. Im Abfragebetrieb
  (Telegramm mit STX/ETX) wird zusätzlich die Prüfsumme (BCC) geprüft.
- **Veraltete Werte:** Leistung, Phasenleistung, Spannung und Frequenz werden ungültig, wenn sie 10 s lang in
  keinem Telegramm mehr vorkamen – wichtig, wenn eine Regelung (z. B. Nulleinspeisung) die Werte nutzt.
  Zählerstände bleiben stehen.

Der Leser steckt in `zaehler/universal.h` (reines C++, mit `tests/` auch ohne ESP prüfbar).

### Unterstützte Zähler

Alle Einträge stehen in der Auswahlliste der Universal-Firmware. Die Liste stammt aus der
[Smart-Meter-Doku von Tasmota](https://tasmota.github.io/docs/Smart-Meter-Interface/) und
[esphome_obis_d0](https://github.com/mampfes/esphome_obis_d0). **Getestet** ist bisher nur das Referenzgerät
Logarex LK13BE; die übrigen sprechen dieselben Protokolle mit den üblichen OBIS-Codes, wurden mit diesem
Projekt aber noch nicht am echten Zähler geprüft. Rückmeldungen gern als Issue (siehe „Neuen Zähler melden“).

| Zähler | Protokoll | festes Profil |
|---|---|---|
| Apator 12EC3 / 12EC3G | D0 auf Anfrage (300 Baud) | – |
| Apator APOX+ | SML (9600 8N1) | – |
| Apator Lepus 3.060 | SML (9600 8N1) | – |
| Apator Norax 1D+ | SML (9600 8N1) | – |
| Apator Norax 3D | SML (9600 8N1) | `sml/apator-norax-lepus.yaml` |
| Apator Norax 3D+ | SML (9600 8N1) | – |
| Apator Picus eHZ.060 | SML (9600 8N1) | – |
| Digimeto GS303 | SML (9600 8N1) | – |
| DZG DWS7410 / DVS7420 | SML (9600 8N1) | `sml/dzg-dws74.yaml` |
| DZG DWS7412 | SML (9600 8N1) | – |
| DZG DWS76 | SML (9600 8N1) | `sml/dzg-dws76.yaml` |
| DZG DWSB12.2 | SML (9600 8N1) | – |
| DZG DWZE12.2 (DVZE) | SML (9600 8N1) | – |
| EasyMeter M60 | SML (9600 8N1) | – |
| EasyMeter Q1A | SML (9600 8N1) | – |
| EasyMeter Q1D | D0, sendet selbst (9600 7E1) | – |
| EasyMeter Q3A | SML (9600 8N1) | `sml/easymeter-q3a-q3b.yaml` |
| EasyMeter Q3B | SML (9600 8N1) | – |
| EasyMeter Q3D | D0, sendet selbst (9600 7E1) | `d0/easymeter-q3d.yaml` |
| eBZ DD3 OD/ODZ1 | D0, sendet selbst (9600 7E1) | `d0/ebz-dd3-d0.yaml` |
| eBZ DD3 SMZ1 | SML (9600 8N1) | `sml/ebz-dd3-sml.yaml` |
| eBZ MD3 | SML (9600 8N1) | – |
| EFR SGM-C2/C4/C8/D4 | SML (9600 8N1) | `sml/efr-sgm.yaml` |
| EFR SGM-D4A920N | SML (9600 8N1) | – |
| EFR SGM-DD-4A92T | SML (9600 8N1) | – |
| eHZB | SML (9600 8N1) | – |
| Elster AS1440 | D0 auf Anfrage (300 Baud → schneller) | – |
| Elster AS2020 | SML (9600 8N1) | – |
| Elster T510 | D0 auf Anfrage (300 Baud → schneller) | – |
| EMH eBZD | SML (9600 8N1) | – |
| EMH ED300L | SML (9600 8N1) | – |
| EMH ED300S | SML (9600 8N1) | – |
| EMH eHZ Generation K | SML (9600 8N1) | `sml/emh-ehz.yaml` |
| EMH eHZM | SML (9600 8N1) | – |
| EMH LZQJ-XC | D0 auf Anfrage (300 Baud) | – |
| EMH mMe4.0 | SML (9600 8N1) | `sml/emh-mme40.yaml` |
| Hager EHZ161 / EHZ361 | D0, sendet selbst (9600 7E1) | – |
| Hager EHZ363 | SML (9600 8N1) | – |
| Holley DTZ541 | SML (9600 8N1) | `sml/holley-dtz541.yaml` |
| Holley DTZ541-ZDBA | SML (9600 8N1) | – |
| Holley EHZ541-BE | SML (9600 8N1) | – |
| Iskra MT174 | D0 auf Anfrage (300 Baud) | `d0/iskra-mt174.yaml` |
| Iskra MT175 | SML (9600 8N1) | `sml/iskra-mt175.yaml` |
| Iskra MT631 | SML (9600 8N1) | – |
| Iskra MT681 | SML (9600 8N1) | `sml/iskra-mt631-681-691.yaml` |
| Iskra MT691 | SML (9600 8N1) | – |
| Itron (SML) | SML (9600 8N1) | – |
| Itron ACE3000 Typ 260 | D0 auf Anfrage (300 Baud) | `d0/itron-ace3000.yaml` |
| KAIFA MB310H4BDE | SML (9600 8N1) | – |
| Landis+Gyr E220 | SML (9600 8N1) | – |
| Landis+Gyr E320 | SML (9600 8N1) | `sml/landis-gyr-e220-e320.yaml` |
| Landis+Gyr E350 | D0 auf Anfrage (300 Baud → schneller) | – |
| Landis+Gyr E650 | D0 auf Anfrage (300 Baud → schneller) | – |
| Landis+Gyr ZMB120 | D0 auf Anfrage (300 Baud) | – |
| Landis+Gyr ZMR120 | D0 auf Anfrage (300 Baud → schneller) | – |
| Logarex LK11 / LK13BE (D0) | D0, sendet selbst (9600 7E1) | `d0/logarex-lk11-lk13-d0.yaml` |
| Logarex LK11BL | D0 auf Anfrage (300 Baud) | – |
| Logarex LK13BE | SML (9600 8N1) | `sml/logarex-lk13be.yaml` |
| MetCom MCS301 | D0 auf Anfrage (300 Baud) | – |
| PAFAL 20EC3gr | D0 auf Anfrage (300 Baud) | – |
| Siemens TD-3511 | D0 auf Anfrage (300 Baud) | – |
| ZPA GH302 | SML (9600 8N1) | – |
| ZPA GH305 | SML (9600 8N1) | – |

Dazu „anderer SML-Zähler“ und „anderer D0-Zähler“ (sendet selbst / Anfrage 300 Baud / Anfrage schnell).

**SML oder D0?** Steht auf dem Typenschild „SML“ oder beim eBZ „SM“, ist es SML; „OD“ oder „IEC 62056-21“
bedeutet D0. Im Zweifel: „Automatisch erkennen“.

**Nicht enthalten** (andere Schnittstelle als der IR-Lesekopf): Modbus-Zähler (SDM630, DDS238 …), M-Bus,
Wärmemengenzähler, verschlüsselte Zähler (Siemens IM-350, Landis+Gyr E450 – dafür gibt es in ESPHome
`dlms_meter`) und P1-Zähler (ESPHome `dsmr`).

### Feste Profile

Wer den Zähler fest einstellen will, aktiviert in `stromzaehler.yaml` statt `universal.yaml` eine Datei aus
`zaehler/sml/` oder `zaehler/d0/` (Spalte „festes Profil“; `zaehler/sml/allgemein.yaml` passt für jeden
SML-Zähler). Die festen D0-Profile nutzen die externe Komponente
[mampfes/esphome_obis_d0](https://github.com/mampfes/esphome_obis_d0) mit Prüfmustern je Modell.

## Fertige Firmware (ohne ESPHome)

Zu jedem [Release](https://github.com/2nice4u/esphome-stromzaehler/releases) baut GitHub fertige Firmware-Dateien
– Universal-Firmware mit Dashboard, Ortsnetz-Auslastung und MQTT (eingebaut, aber aus, bis du sie einschaltest).
Eine `secrets.yaml` braucht es dafür nicht.

| Board | Erstes Flashen (USB) | Update (übers Netz) |
|---|---|---|
| ESP32-DevKit | `stromzaehler-esp32dev.factory.bin` | `stromzaehler-esp32dev.ota.bin` |
| Wemos D1 mini ESP32 | `stromzaehler-d1-mini-esp32.factory.bin` | `stromzaehler-d1-mini-esp32.ota.bin` |
| ESP32-C3 | `stromzaehler-esp32-c3.factory.bin` | `stromzaehler-esp32-c3.ota.bin` |
| WT32-ETH01 | `stromzaehler-wt32-eth01.factory.bin` | `stromzaehler-wt32-eth01.ota.bin` |
| ESP8266 (D1 mini mit ESP8266, NodeMCU, ESP-01S), [Light](#light-firmware-für-esp8266) | `stromzaehler-esp8266.factory.bin` | `stromzaehler-esp8266.ota.bin.gz` |

**Erstes Flashen:** ESP per USB anschließen, in Chrome/Chromium/Edge [web.esphome.io](https://web.esphome.io) öffnen →
„Connect“ → „Install“ → die passende `.factory.bin` wählen. Oder mit esptool:
`esptool.py write_flash 0x0 stromzaehler-esp32dev.factory.bin`. Beim WT32-ETH01 einen USB-Seriell-Adapter an
RX0/TX0 verwenden, IO0 beim Einschalten auf GND (Lesekopf vorher abziehen).

**Netzwerk einrichten:**
- **WLAN-Boards:** Nach dem Start öffnet der ESP den Hotspot **stromzaehler-xxxxxx** (die sechs Zeichen sind das
  Ende der MAC-Adresse, siehe unten), **Passwort `stromzaehler`**. Mit dem Handy verbinden, die
  Einrichtungsseite erscheint (sonst `http://192.168.4.1/`), eigenes WLAN wählen, Passwort eingeben. Alternativ
  direkt nach dem Flashen auf web.esphome.io über „Connect“ → WLAN einrichten (Improv). Ist das WLAN später nicht
  erreichbar, erscheint der Hotspot wieder.
- **WT32-ETH01:** Netzwerkkabel einstecken, fertig (DHCP).

Danach `http://stromzaehler-xxxxxx.local/` (oder die IP aus dem Router) öffnen und unter **Einstellungen** Zähler und
bei Bedarf Ortsnetz einstellen.

> **Wo ist das Gerät nach der Einrichtung?** Anders als bei Tasmota zeigt die Einrichtungsseite keine neue IP und
> leitet nicht weiter: ESPHome schaltet den Hotspot ab, sobald das Heim-WLAN verbunden ist, und das Handy verliert die
> Seite. Das Gerät heißt aber genau wie der Hotspot – aus dem Hotspot `stromzaehler-a1b2c3` wird
> **`http://stromzaehler-a1b2c3.local/`** (Handy wieder ins Heim-WLAN; am PC klappt `.local` fast immer, am Handy
> je nach Browser). Sonst die IP in der Geräteliste des Routers suchen; Home Assistant meldet das Gerät von selbst.
> **Mit IP-Anzeige:** über [web.esphome.io](https://web.esphome.io) per USB einrichten („Connect“ → WLAN einrichten) –
> danach zeigt die Seite „Gerät besuchen“ mit der Adresse (nicht bei der Light-Firmware, deren USB-Anschluss gehört
> dem Lesekopf).

**Gerätename:** Die fertige Firmware hängt das Ende der MAC-Adresse an, z. B. **`stromzaehler-a1b2c3`** – für den
Hotspot, die Adresse `…local`, Home Assistant und das MQTT-Topic (wenn das Feld leer bleibt). So kommen sich mehrere
Geräte im selben Netz nicht in die Quere. Die Endung steht auch auf der Einrichtungsseite und in der Router-Liste.
In Home Assistant lässt sich das Gerät beliebig umbenennen; wer selbst baut, bestimmt den Namen in der eigenen YAML
(`name:`), dort ohne Endung. Geräte, die vor 1.6 mit der fertigen Firmware eingerichtet wurden, heißen nach dem
Update ebenfalls `stromzaehler-xxxxxx`: Home Assistant findet sie in der Regel von selbst wieder, Lesezeichen auf
`http://stromzaehler.local/` müssen angepasst werden. Ein schon gespeichertes MQTT-Topic bleibt unverändert.

**Home Assistant:** Das Gerät wird automatisch gefunden – einfach hinzufügen. Dabei erzeugt Home Assistant selbst
einen Schlüssel und setzt ihn im Gerät; ab dann ist die Verbindung verschlüsselt und andere Programme im Netz
können sich nicht mehr verbinden. Abtippen muss man nichts. Bis zum ersten Hinzufügen könnte theoretisch auch ein
anderes Programm im Netz den Schlüssel setzen – im Heimnetz unkritisch. Geht der Schlüssel in Home Assistant
verloren (z. B. Neuinstallation ohne Backup), hilft nur **Werkseinstellungen** (Dashboard → Einstellungen →
Firmware): das löscht alles (WLAN, Schlüssel, Zähler, Ortsnetz, MQTT, Verlauf), danach den ESP neu einrichten.

Nach **Werkseinstellungen** zeigt Home Assistant beim Gerät „Aufmerksamkeit erforderlich“ bzw. „Neu einrichten“
mit dem Hinweis, das Gerät habe die Transportverschlüsselung deaktiviert. Bestätigen – Home Assistant setzt danach
sofort einen neuen Schlüssel, die Verbindung ist wieder verschlüsselt. Löschen und neu hinzufügen ist nicht nötig.

Im Log des ESP tauchen ggf. regelmäßig Meldungen wie `Socket operation failed BAD_INDICATOR` von der Adresse des
Home-Assistant-Rechners auf. Das ist meist das ESPHome-Add-on, das den Status unverschlüsselt abfragt und vom ESP
abgewiesen wird – harmlos.

**Update aus dem Dashboard:** Unter **Einstellungen → Firmware** steht die installierte Version mit dem Board, für das
sie gebaut ist (z. B. „v1.3.1 · ESP32-C3“), und die neueste Version
auf GitHub (geprüft alle 6 h oder mit „Jetzt prüfen“). „Jetzt aktualisieren“ lädt die passende `.ota.bin` direkt
von GitHub, prüft die Prüfsumme und startet neu; Einstellungen und Verlauf bleiben. Das Update erscheint auch in
Home Assistant unter *Einstellungen → Updates*. Installiert wird nie automatisch, nur auf Knopfdruck. Der ESP
vertraut dabei den Dateien im Release dieses Repos (die Build-Bescheinigung kann er selbst nicht prüfen).

**Update von Hand:** `http://stromzaehler-xxxxxx.local/` → **ESPHome ↗** → Abschnitt „OTA Update“ → passende `.ota.bin`
wählen → hochladen. Die Einstellungen bleiben erhalten. Mit ESPHome geht auch
`esphome upload <yaml> --device stromzaehler-xxxxxx.local --file stromzaehler-esp32dev.ota.bin`.

**Firmware prüfen:** Jede `.bin` wird auf GitHub von der Action in diesem Repo gebaut. Dazu gibt es
- `SHA256SUMS.txt` am Release: im Download-Ordner `sha256sum -c --ignore-missing SHA256SUMS.txt` – „OK“ heißt,
  die Datei ist unverändert angekommen.
- eine **Build-Bescheinigung** von GitHub (Attestation): `gh attestation verify stromzaehler-esp32dev.factory.bin
  --repo 2nice4u/esphome-stromzaehler` bestätigt, dass die Datei genau aus diesem Repo und Commit gebaut wurde.
  Die Bescheinigungen stehen auch unter „Actions → Attestations“.

Die Action bindet fremde Actions nur mit festem Commit-Hash ein, hat beim Bauen nur Leserechte und läuft nie bei
Pull Requests. Dependabot schlägt Updates der Actions monatlich als Pull Request vor.

**Sicherheit:** Die Verbindung zu Home Assistant ist verschlüsselt (siehe oben). Das Dashboard und der
Datei-Upload in der Weboberfläche haben aber kein Passwort – sonst hätten alle dasselbe: Jeder im eigenen Netz kann
Einstellungen ändern und Firmware hochladen. Wer das nicht will, baut selbst mit `stromzaehler.yaml` und eigener
`secrets.yaml` (siehe unten, dort auch `web_server: auth`) und spielt das Ergebnis per „OTA Update“ über die
fertige Firmware. Die Einstellungen bleiben dabei erhalten; in Home Assistant dann einmal den Schlüssel aus der
eigenen `secrets.yaml` eintragen. Update aus dem Dashboard und Werkseinstellungen gibt es nur in der fertigen
Firmware.

## Light-Firmware für ESP8266

Für **Wemos D1 mini mit ESP8266**, NodeMCU, Leseköpfe mit ESP-01S und andere ESP8266/ESP8285 mit mindestens 1 MB
Flash. Nicht zu verwechseln mit dem **Wemos D1 mini ESP32** (gleiche Form, aber ESP32): der bekommt die große
Firmware `stromzaehler-d1-mini-esp32`. Erkennbar am Chip-Aufdruck – „ESP8266EX“ bzw. „ESP-12F“ oder „ESP32-WROOM“.

Für die vielen D1 minis, die in Bastelkisten liegen, und für Leseköpfe mit aufgestecktem ESP-01S: dieselbe
Zählerauswertung wie die große Firmware, aber ohne eigenes Dashboard. Bedient wird über die ESPHome-Weboberfläche
(`http://stromzaehler-xxxxxx.local/`) und Home Assistant – einmal eingerichtet, schaut ohnehin kaum jemand mehr aufs
Dashboard. Eine Firmware für alle ESP8266 (gebaut für 1 MB Flash). **Ohne MQTT:** ESPHome legt für jeden Eintrag ein
MQTT-Gegenstück fest im Speicher an (rund 4 kB, auch wenn MQTT aus ist) – zu viel für den ESP8266. Home Assistant
läuft über die API; wer MQTT braucht, nimmt eine ESP32-Firmware. Getestet: Mit MQTT neben HA fiel der größte freie
Speicherblock immer wieder auf 2–3 kB und der ESP8266 stürzte ab – ohne MQTT bleibt er auch mit offener Weboberfläche
und 1 s Sendeintervall bei 12–16 kB.

> **Gedacht als einfacher Zahlengeber.** Die Light-Firmware liest den Zähler über die optische Schnittstelle aus und
> gibt die Werte weiter – Zählerstände, Leistung, Phasen, „heute“, Spitzenleistung, Regelabweichung und den
> Zählerstand am Monatsanfang. Mehr nicht: keine Kosten, keine Monatsübersicht, keine Tageswerte, kein
> 7-Tage-Verlauf, keine PV-Auswertung, kein Ortsnetz, kein MQTT. Auswertungen, Diagramme und Logiken gehören in
> Home Assistant (Energie-Dashboard, Statistiken) oder in andere Systeme mit ESPHome-Anbindung wie ioBroker oder
> Node-RED; FHEM und Co. können die Werte über die REST-Schnittstelle der Weboberfläche abfragen
> (`http://<gerät>/sensor/Leistung gesamt`). Wer das alles auf dem Gerät selbst haben will, nimmt einen ESP32.

**Anschluss** (Auswahl „Lesekopf-Anschluss“, ab Werk **Automatisch erkennen**):

| Auswahl | Lesekopf TX → | Lesekopf RX → | für |
|---|---|---|---|
| **D7/D8 · GPIO13/GPIO15** | D7 (GPIO13) | D8 (GPIO15) | Wemos D1 mini (ESP8266), NodeMCU – empfohlen |
| **RX/TX · GPIO3/GPIO1** | RX (GPIO3) | TX (GPIO1) | Lesekopf mit ESP-01S, ESP8285, oder D1 mini/NodeMCU an RX/TX (z. B. von Tasmota) |

Auf dem D1 mini und dem NodeMCU stehen nur die Bezeichnungen **D7/D8** (bzw. **RX/TX**) aufgedruckt, keine
GPIO-Nummern. VCC → 3V3, GND → G. **Automatisch** lauscht erst an RX/TX, dann an D7/D8 und übernimmt das Paar, an dem
Zählerdaten kommen, fest in die Auswahl – nach einem Neustart ist es gleich richtig. Kommen an einem Paar kaum Bytes,
wechselt es nach rund einer Minute (sobald auch eine D0-Anfrage ohne Antwort blieb) und beginnt die Protokollsuche
neu mit SML; kommen Bytes, aber kein gültiges Telegramm, nach einer vollen Runde (gut 2 Minuten). Geräte mit 1 MB Flash (ESP-01S, die
meisten ESP8285) nehmen immer RX/TX. Beim D1 mini ist D7/D8 zuverlässiger: RX/TX hängen dort auch am
USB-Chip, gegen den nicht jeder Lesekopf ankommt. Welches Paar gerade gilt, zeigt „Lesekopf Pins“ – mit der Beschriftung auf dem Board, z. B.
„Lesekopf TX → D7 (GPIO13) · RX → D8 (GPIO15)“.

Der ESP8266 hat nur einen vollwertigen seriellen Anschluss, und der gehört dem Lesekopf. Das Log gibt es deshalb nur
übers WLAN (ESPHome-Logs bzw. Weboberfläche, nur Warnungen), nicht über USB.

**Einrichten:** `stromzaehler-esp8266.factory.bin` per [web.esphome.io](https://web.esphome.io) flashen (beim
ESP-01S mit einem USB-Adapter für ESP-01; Improv per USB gibt es hier nicht), Hotspot **stromzaehler-xxxxxx** öffnen (Passwort `stromzaehler`) und das
eigene WLAN wählen. Die Weboberfläche ist danach unter `http://stromzaehler-xxxxxx.local/` erreichbar (gleicher
Name wie der Hotspot, sonst IP aus dem Router). Dort oder in Home Assistant den Zähler wählen (oder „Automatisch
erkennen“ lassen). Was die Suche gerade probiert, zeigt „Zähler-Status“, z. B. „Suche: D0 Anfrage 300 · noch 52 s ·
Runde 2 · 0 Bytes empfangen“ – kommen gar keine Bytes an, sitzt der Lesekopf nicht richtig oder an den falschen Pins.
Eine Runde durch alle Protokolle dauert gut 2 Minuten, die Suche läuft so lange weiter, bis etwas gefunden ist. Die Zählerauswahl ist bei der Light-Firmware nach
Protokoll statt nach Modell (SML, D0 sendet selbst, D0 mit Anfrage, D0 mit 300 Baud, Logarex LK13BE) – für die
Auswertung zählt nur das, und die lange Modellliste ist dem ESP8266 zu groß.

**Updates übers Netz** kommen komprimiert, damit sie auch in 1 MB passen: Der ESPHome Builder bzw. `esphome upload`
komprimiert selbst; auf der Weboberfläche die Datei **`stromzaehler-esp8266.ota.bin.gz`** hochladen. Die CI prüft
bei jedem Build, dass das Update noch hineinpasst. Die normale `.ota.bin` geht im Moment auch (alte und neue Firmware
passen gerade so nebeneinander), sicherer ist die `.bin.gz` – sie hat viel mehr Reserve. Oben auf der Weboberfläche steht ein Hinweiskasten mit einem Link
direkt zur neuesten Datei, zu allen Versionen und zu dieser Anleitung – praktisch, wenn man ein fertig geflashtes
Gerät bekommen hat.

**Umstieg von Tasmota ohne USB:** Ein ESP8266 mit Tasmota (z. B. ein Tasmota-Lesekopf am Zähler) lässt sich direkt
übers Netz umflashen – ohne Ausbauen:

1. In Tasmota *Firmware-Upgrade* → *Upgrade durch Datei-Upload* → **`stromzaehler-esp8266.ota.bin.gz`** wählen und
   starten. Tasmota entpackt die Datei beim Flashen.
2. Beim ersten Start räumt die Light-Firmware Reste der alten Firmware am Ende des Flash auf (Funk- und WLAN-Bereich
   des Chips) und startet dafür einmal von selbst neu. Danach öffnet sie den Hotspot **stromzaehler-xxxxxx**
   (Passwort `stromzaehler`) – die
   WLAN-Daten von Tasmota werden nicht übernommen (anderes Speicherformat). Eigenes WLAN eintragen, danach ist das
   Gerät unter `http://stromzaehler-xxxxxx.local/` erreichbar.
3. Lesekopf-Anschluss und Zähler stehen ab Werk auf „Automatisch erkennen“ – ein Tasmota-Lesekopf an RX/GPIO3 wird
   so gefunden.

Bei **1 MB Flash** (ESP-01S, viele fertige Leseköpfe) braucht Tasmota freien Platz in der Größe der neuen Datei – mit
vollem Tasmota reicht das nicht. Dann wie bei Tasmota-Updates üblich in zwei Schritten: erst
[`tasmota-minimal.bin.gz`](https://ota.tasmota.com/tasmota/release/) flashen, dann die `.ota.bin.gz`. Mit 4 MB
(D1 mini, NodeMCU) geht es direkt.

**Zurück zu Tasmota:** auf der ESPHome-Weboberfläche unter *OTA Update* eine Tasmota-Datei hochladen (ESPHome nimmt beim
ESP8266 ebenfalls `.bin.gz` an). Mit 4 MB direkt die gewünschte Tasmota-Datei als `.bin.gz` (getestet mit D1 mini;
für einen Lesekopf eine Version mit Scripting und SML, die nicht zu den Standard-Dateien gehört). Mit 1 MB erst
`tasmota-minimal.bin.gz` und danach aus Tasmota heraus die volle Version. Je nachdem, was noch im Flash
steht, startet Tasmota mit den alten Einstellungen oder mit seinem eigenen Hotspot `tasmota-…` (Adresse
`192.168.4.1`).

| | Light (ESP8266) | Große Firmware (ESP32) |
|---|---|---|
| Zähler wählen / automatisch erkennen, SML und D0 (auch mit Anfrage) | ✓ | ✓ |
| Ungültige Werte leer statt 0, Plausibilitätsprüfung, Tageswerte | ✓ | ✓ |
| Home Assistant (API) | ✓ (unverschlüsselt, siehe unten) | ✓ (verschlüsselt) |
| MQTT | – | ✓ |
| Lesekopf-Test | ✓ (Knopf + Ergebnistext) | ✓ |
| Geglättete Leistung | ✓ | ✓ |
| Diagnose | Neustart-Grund, Speicher, Loop-Zeit, Telegramme/Fehler, letzter Absturz (bis zum nächsten Neustart) | zusätzlich Ereignisliste über Neustarts, gespeicherter Absturzbericht, Chip-Temperatur |
| Eigenes Dashboard, 7-Tage-Verlauf | – | ✓ |
| Ortsnetz-Auslastung, PV-Erzeugung, Klima-Sensor | – | ✓ |
| WLAN wechseln, Zugangsschutz | – (WLAN: Hotspot erscheint, wenn das alte nicht erreichbar ist) | ✓ |
| Update | komprimiert per Datei-Upload (`.ota.bin.gz`) oder ESPHome-OTA | zusätzlich auf Knopfdruck von GitHub |

Einträge, die die große Firmware nur im Dashboard zeigt, sind hier auch in Home Assistant zu sehen:
„Lesekopf testen“, „Lesekopf-Anschluss“ und „Sendeintervall Live-Werte“ unter *Konfiguration*, „Lesekopf-Test
Ergebnis“ und „Letzter Absturz“ unter *Diagnose*. Weitere Diagnose-Werte (Rohdaten, Zähler-Status, Fehlerquote,
Netz-Abbrüche, Ereignisliste u. a.) gibt es bei der Light-Firmware nicht nach außen – jeder Eintrag kostet den
ESP8266 beim Verbinden von HA und Webseite Speicher. Das Sendeintervall (ab Werk 5 s, 1–60 s) legt fest, wie oft
die Zählerwerte an Weboberfläche und Home Assistant gehen („Leistung gesamt“ geht immer sofort raus) – ausgewertet wird trotzdem jedes Telegramm. Kürzer heißt mehr Last für den kleinen
ESP8266. Bei 1 s kann die ESPHome-Weboberfläche im Browser einzelne Werte auslassen (die Warteschlange zum Browser
ist beim ESP8266 bewusst klein). Home Assistant bekommt trotzdem jeden Wert; „Leistung gesamt“ geht ohnehin mit
jedem Telegramm raus, auch bei 5 s.
„Letzter Absturz“ zeigt den Absturz, der den aktuellen Start ausgelöst hat (Exception oder Watchdog: Grund,
Programmadresse PC und Rückverfolgung BT) – bitte bei Fehlermeldungen mitschicken. Er steht nur im RAM und
verschwindet beim nächsten Neustart; danach heißt es „keiner seit dem letzten Neustart“. „Werkseinstellungen“ ist in
Home Assistant ausgeblendet (dort bei Bedarf aktivieren), auf der Weboberfläche aber da.

Home Assistant verbindet sich bei der Light-Firmware bewusst **unverschlüsselt**: Mit Verschlüsselung setzt Home
Assistant beim ersten Koppeln einen Schlüssel, und ohne ihn (neue HA-Installation ohne Backup, Gerät weitergegeben)
kommt man nur über die Werkseinstellungen wieder dran. Unverschlüsselt lässt sich jederzeit neu koppeln – im
Heimnetz so üblich wie bei Tasmota. Viel Schutz geht dabei nicht verloren: Die Weboberfläche ist ohne Passwort
ohnehin für jeden im Heimnetz bedienbar. Wer Verschlüsselung möchte, nimmt einen ESP32.

Speicher: Der ESP8266 hat für gespeicherte Einstellungen nur 512 Byte. Die Ereignisliste beginnt deshalb nach einem
Neustart neu (der Neustart-Grund bleibt).

## Selbst bauen mit dem ESPHome Builder (Home Assistant) – empfohlen

Alles kommt direkt von GitHub, nur eine kurze Datei im Builder ist nötig. **Aktualisieren = „Install“ drücken.**
Die Vorlage [`beispiele/home-assistant.yaml`](beispiele/home-assistant.yaml) enthält alle Boards und Zählerprofile
zum Ein- und Auskommentieren – kopieren, Board und Zähler wählen, flashen.

1. Im ESPHome Builder ein Gerät anlegen (oder ein bestehendes öffnen) → **Edit** → den Inhalt durch
   [`beispiele/home-assistant.yaml`](beispiele/home-assistant.yaml) ersetzen:
   ```yaml
   substitutions:
     name: stromzaehler
     friendly_name: Stromzähler

   packages:
     stromzaehler:
       url: https://github.com/2nice4u/esphome-stromzaehler
       ref: main
       refresh: 1d
       files:
         - boards/wt32-eth01.yaml      # dein Board
         - zaehler/universal.yaml
         - pakete/basis.yaml
         - pakete/dashboard.yaml
         - pakete/ortsnetz.yaml        # optional
         - pakete/mqtt.yaml            # optional
   ```
2. In der vorhandenen `secrets.yaml` des Builders die fehlenden Einträge aus
   [`secrets.yaml.example`](secrets.yaml.example) ergänzen: `api_key`, `ota_password` und bei WLAN-Boards
   `ap_password`. Vorhandene Einträge wie `wifi_ssid` und `wifi_password` werden einfach mitbenutzt. Bei einem
   schon eingebundenen Gerät den bisherigen `api_key` nehmen, dann bleibt Home Assistant verbunden.
3. **Install.** Beim ersten Mal per USB, danach übers Netz.

Ob es eine neue Version gibt, zeigt das Dashboard unter **Einstellungen → Firmware** („vX verfügbar“). Dafür
fragt der Browser beim Öffnen GitHub (höchstens alle 6 Stunden); der ESP selbst geht dafür nicht ins Internet.

**Aktualisieren:** einfach wieder **Install**. ESPHome holt vorher den neuesten Stand von GitHub (mit
`refresh: 1d` höchstens einmal am Tag; für sofort `refresh: 0s` setzen). Die Ortsnetz-Komponente kommt ebenfalls
automatisch mit.

> **Neue Version sofort holen:** ESPHome merkt sich den geladenen Stand bis zu einem Tag. Meldet es nach einem
> Release z. B. `pakete/… does not exist in repository` oder fehlt eine Neuerung, einmal `refresh: 0s` eintragen,
> **Install**, danach wieder `refresh: 1d`.

**Auf eine bestimmte Version wechseln:** statt `ref: main` den Tag eintragen, z. B. `ref: v1.3.2`, und **Install**.
Zurück zum aktuellen Stand mit `ref: main`. Möglich ist das ab Version 1.3.2 (ältere Versionen lassen sich nicht
direkt von GitHub laden). Einstellungen und Verlauf bleiben beim Wechsel erhalten.

**Testversionen:** Neue Funktionen entstehen auf dem Branch `dev`. Jeder Push dorthin baut automatisch die
Firmware und ersetzt das Pre-Release **`dev-latest`** – feste Adresse
[…/releases/tag/dev-latest](https://github.com/2nice4u/esphome-stromzaehler/releases/tag/dev-latest), mit
Beschreibung „Bitte testen“ und allen Änderungen seit dem letzten Release. Die Testversion wird **nie von selbst**
angeboten: Erst wer im Dashboard unter Einstellungen → Firmware den Schalter **„Testversionen anbieten“** einschaltet
(ab Werk aus, nicht in Home Assistant sichtbar), sieht dort die Zeile „Testversion“ mit Datum, den Knopf
„Testversion installieren“, den Link zu den Änderungen und aufklappbar „Bitte testen“. Installiert wird nur auf
Knopfdruck; mit „Zurück zu v…“ geht es jederzeit auf die fertige Version. Hinweis: Home Assistant zeigt bei
installierter Testversion unter Updates die (ältere) fertige Version als Update an – das ist der Weg zurück, kein
Fehler. Ohne fertige Firmware: Einspielen wie unter „Firmware holen“ (Factory-Datei) bzw. per OTA mit der
`…ota.bin`. Selbst gebaut:
`ref: dev` mit `refresh: 0s` (immer der neueste Entwicklungsstand, kann auch mal unfertig sein). Ist das nächste
reguläre Release da, zeigt das Dashboard es auch bei installierter Testversion als neuer an; danach zurück auf
`ref: main`.

**Andere Pins:** Unter `substitutions:` lassen sich `rx_pin` und `tx_pin` überschreiben, z. B. `rx_pin: GPIO5`
(Empfang am ESP = TX-Ausgang des Lesekopfs). Welche Pins die laufende Firmware nutzt, steht im Dashboard unter
**Einstellungen → Zähler** („Lesekopf: RX … · TX …“).

**Neue Pakete:** Kommt in einer neuen Version ein Paket dazu (z. B. früher `pakete/mqtt.yaml`), steht das im
CHANGELOG – dann die Zeile unter `files:` ergänzen.

## Selbst bauen am PC (ESPHome-Kommandozeile)

1. `git clone https://github.com/2nice4u/esphome-stromzaehler.git` und in den Ordner wechseln.
2. `secrets.yaml.example` nach `secrets.yaml` kopieren und ausfüllen.
3. `stromzaehler.yaml` in eine eigene Datei kopieren, z. B. `cp stromzaehler.yaml mein-zaehler.yaml`, und darin
   Gerätenamen, Board und Extras wählen. Die eigene Datei überschreibt `git pull` nie.
4. Flashen: beim ersten Mal per USB `esphome run mein-zaehler.yaml`, danach übers Netz.
5. Im Browser `http://stromzaehler.local/` öffnen (bzw. die IP-Adresse). Unter **Einstellungen → Zähler** den eigenen
   Zähler wählen oder bei „Automatisch erkennen“ lassen.

**Aktualisieren:** `git pull`, dann wieder `esphome run mein-zaehler.yaml`. `secrets.yaml` und die eigene Datei
bleiben unangetastet. Die kurze GitHub-Variante von oben geht am PC genauso.

## Dashboard

<img src="docs/dashboard-hell.png" width="68%"> <img src="docs/dashboard-handy.png" width="28%">

Ausprobieren ohne Gerät: **[Demo](https://2nice4u.github.io/esphome-stromzaehler/)** (erfundene Werte, Einstellungen wirken nur dort).

- **Kopfzeile:** Name, Version und – bei fertigen WLAN-Leseköpfen – der eingestellte Lesekopf (z. B. „Hichi WiFi v2“).
  Daneben die **Statusgruppe** ● live (Daten vom ESP) · ● MQTT · ● Ortsnetz · ● PV: grün = in Ordnung, orange =
  verbindet bzw. wartet, rot = Fehler, grau = aus. MQTT, Ortsnetz und PV erscheinen nur, wenn eingebaut bzw.
  eingerichtet; beim Drüberfahren steht der genaue Status da. Rechts Lupe, Hell/Dunkel und **ESPHome ↗**.
- **Kennzahlen:** Am PC drei Kacheln je Reihe:
  - Leistung jetzt · PV jetzt · Hausverbrauch
  - heute bezogen · heute eingespeist · Netzfrequenz
  - Bezug gesamt · Einspeisung gesamt

  Ohne PV fallen die PV-Kacheln weg (dann Leistung · heute bezogen · heute eingespeist und Netzfrequenz ·
  Bezug gesamt · Einspeisung gesamt). Am Handy zwei je Reihe, paarweise sortiert: Leistung | PV jetzt,
  Hausverbrauch | Netzfrequenz, heute bezogen | Bezug gesamt, heute eingespeist | Einspeisung gesamt.
- **Leistung jetzt:** in W, farbig nach Stufe (blau unter 500 W, orange unter 2 kW, rot darüber, grün bei
  Einspeisung mit Minus, z. B. −350 W). Daneben der **Leistungsfluss**: Punkte laufen Haus ← Netz beim Bezug bzw.
  Haus → Netz bei Einspeisung, mit PV zusätzlich Sonne → Haus; je mehr Leistung, desto schneller. Wer im System
  „Bewegung reduzieren“ eingestellt hat, sieht ein ruhendes Bild.
- **PV jetzt:** PV-Leistung mit Ertrag heute, oben rechts als Pille der Gesamtertrag (Σ). Darunter **Spitze heute**
  und **gestern** mit Uhrzeit, jeweils mit einem Balken im Sonnenverlauf – der größere Wert füllt seinen Balken
  ganz, so sieht man, ob heute der Vortag schon erreicht ist. Um Mitternacht wird die Spitze von heute zu „gestern“.
- **Hausverbrauch** (= Zählerleistung + PV) mit Eigenverbrauch heute in %. Siehe
  [PV-Erzeugung](#pv-erzeugung-optional).
- **Heute bezogen / eingespeist** mit dem Wert von gestern, **Netzfrequenz** mit dem Zustand des Ortsnetzes.
- **Darunter zwei Spalten:** links Phasen und die letzten 7 Tage, rechts Ortsnetz und Klima. Ohne Ortsnetz und Klima
  wandert der Verlauf nach rechts, damit keine Lücke bleibt.
- **Phasen:** je eine Kachel mit Tacho (Leistung, Vollausschlag 1,5 kW) und der Spannung als farbige Pille
  (grün ±5 %, orange ±10 %, rot darüber). Ein Solar-Symbol zeigt Phasen, die gerade einspeisen.
- **Letzte 7 Tage:** Balken für Bezug und Einspeisung je Tag mit der Summe der Woche.
- **Statistik** (zugeklappt unter „Letzte 7 Tage“, lädt die Tageswerte erst beim Aufklappen): Zeitraum frei wählbar
  (Von/Bis oder 12 Monate, Dieses Jahr, Letztes Jahr, Alles). Kacheln für Bezug, Einspeisung, PV-Erzeugung, selbst
  genutzt, Eigenverbrauchsquote und Autarkiegrad, mit Tarif auch Kosten, Vergütung und „Gespart durch PV“ (taggenau
  mit dem jeweils gültigen Tarif). Diagramm nach Tagen, Wochen oder Monaten, in kWh oder €; Balken antippen zeigt alle
  Werte. **Drucken / PDF** gibt ein Blatt mit Zeitraum, Zählernummer und Anschrift (nur im Browser gespeichert),
  Tarifdaten, Kennzahlen, Diagramm, Tabelle mit Summe und Rechenwegen aus. **CSV Tage** lädt den Verbrauch je Tag für
  den gewählten Zeitraum herunter (Spalten siehe unten).
- **Kosten:** heute, gestern, letzte 7 Tage, dieser Monat, Vormonat und die Einspeisevergütung des Monats, dazu
  der Zählerstand am Monatsanfang und jetzt. Kosten mit Grundpreis-Anteil. Erscheint, sobald unter Einstellungen
  ein Tarif eingetragen ist. Darunter die **Tarife** mit „gültig ab“ und dem Knopf zum Bearbeiten.
- **Zählerstände** (Stand am Monatsersten, wie auf der Rechnung): je Monat Zählerstand am 1., Bezug, Einspeisung, mit PV-Quelle die PV-Erzeugung samt Eigenverbrauch
  und Ersparnis, und Kosten mit dem Tarif, der galt. Der ESP merkt sich die Zählerstände am Monatsanfang der letzten
  24 Monate (rollierend), beginnend mit dem Monat, in dem diese Version zum ersten Mal läuft. War der ESP am 1. um
  Mitternacht aus, merkt er den Stand, sobald er wieder läuft – Tabelle und CSV weisen darauf hin.
- **Tageswerte:** Zusätzlich speichert der ESP um Mitternacht Bezug, Einspeisung und PV-Erzeugung des Tages, für die
  letzten **5 Jahre** (rollierend, rund 11 kB). Abrufbar unter `http://<gerät>/tage.csv` (mit Web-Passwort, falls
  gesetzt). War der ESP über Mitternacht aus, bleibt der Tag leer und der nächste Wert ist als „unvollständig“
  markiert.
- **Für die Abrechnung** (Karte Zählerstände): **Stand an einem Stichtag** – Zählerstand Bezug und Einspeisung um 0:00
  Uhr an einem beliebigen Tag, z. B. für Umzug, Mieter- oder Tarifwechsel. **Monatsübersicht** als CSV – die Zählerstände
  zum 1. jedes Monats mit Verbrauch und Kosten, bis zu 24 Monate. **Zählerstände täglich** als CSV – Stand um 0:00 für
  jeden Tag im gewählten Zeitraum. Die Tagesstände werden aus dem Stand am Monatsersten und den Tageswerten berechnet;
  fehlt dazwischen ein Tag (ESP über Mitternacht aus), ist der Stand als „ungenau“ markiert.
  Alles wahlweise als **CSV oder PDF** (Druckansicht; im Druckdialog „Als PDF speichern“), der Stichtag auch
  **„Jetzt“** mit Uhrzeit als Ablesebeleg mit Unterschriftsfeldern.
- **Marker** (Karte Zählerstände): Zählerstand mit Uhrzeit und Namen festhalten, z. B. Anreise und Abreise in einer
  Ferienwohnung. Bis zu 20, gespeichert auf dem ESP. Zwischen zwei Markern zeigt das Dashboard Verbrauch, Dauer und
  Kosten (Arbeitspreis vom Tarif am Beginn, wahlweise mit anteiligem Grundpreis) und druckt einen Nachweis.
- **CSV Tage** (Karte Statistik): eine Zeile pro Tag für den in der Statistik gewählten Zeitraum. Spalten: Bezug, Einspeisung, mit PV zusätzlich PV-Erzeugung, Eigenverbrauch
  (= PV − Einspeisung) und Verbrauch ohne PV (= Bezug + Eigenverbrauch), dazu die Tarifangaben der Zeile (Tarif gültig ab,
  Arbeitspreis, Grundpreis, Vergütung), Kosten, Vergütung und „gespart durch PV“ (Eigenverbrauch × Arbeitspreis). In der
  letzten Zeile steht der Rechenweg. Die Datei öffnet sich direkt in Excel, LibreOffice oder Google Tabellen
  (Semikolon, Dezimalkomma); dort lassen sich mit „Einfügen → Diagramm“ eigene Auswertungen bauen.
- **Ortsnetz:** Ampeln für Gesamt und L1–L3 (normal / erhöht / hoch), Speicherempfehlung, Status, Statistik des
  letzten Sendeintervalls und ein Link zur Karte auf ortsnetz-auslastung.de.
- **Klima:** Temperatur, Luftfeuchte und Luftdruck mit Tiefst- und Höchstwert samt Uhrzeit, Taupunkt mit Abstand.
  Siehe [Klima-Sensor](#klima-sensor-optional).
- **Einstellungen:** eine einklappbare Karte am Ende (beim Laden zu). Bereiche, soweit eingebaut:
  - **Zähler:** Auswahl des Zählers (nur Universal), Lesekopf-Typ (nur ESP32-C3, mit Neustart), Glättung, Lesekopf-Test, Status (Protokoll,
    Telegramme, Fehler, verworfene Werte) und die Rohdaten des letzten Telegramms mit „Kopieren“ – für Rückmeldungen.
  - **Tarife:** bis zu 8 Tarife mit „gültig ab“, Arbeitspreis, Grundpreis und Einspeisevergütung. Ein Tarif gilt
    bis zum nächsten, auch rückwirkend für schon aufgezeichnete Monate; ein Wechsel mitten im Monat wird anteilig
    nach Tagen gerechnet.
  - **Ortsnetz**, **MQTT**, **PV-Erzeugung**, **WLAN** und **Zugang** – jeweils mit allen Einstellungen, gespeichert
    ohne Neustart.
  - **Diagnose:** Laufzeit, Speicher, Neustarts, Ereignisliste, letzter Absturzbericht, „Zurücksetzen“ und
    „Diagnosebericht ↓“. Siehe [Diagnose](#diagnose).
  - **Firmware:** installierte Version, Update von GitHub (fertige Firmware) bzw. Hinweis auf eine neue Version
    (eigener Build), „Änderungen ↗“, Testversionen und Werkseinstellungen.
- **Tab im Browser:** eigenes Symbol (Tacho mit Blitz) und die aktuelle Leistung im Titel, z. B. „489 W ·
  Stromzähler“ – man sieht sie, ohne den Tab zu öffnen.
- **Verlauf und Tageswerte** bleiben im Flash gespeichert und überstehen Neustarts und Firmware-Updates. War das
  Gerät über Mitternacht aus, steht für den verpassten Tag kein Wert im Verlauf.
- **Lupe:** oben rechts vergrößern/verkleinern, „Auto“ passt sich der Bildschirmbreite an.
- **Hell/Dunkel:** der Knopf neben der Lupe schaltet Auto (wie das System) → Hell → Dunkel. Die Wahl merkt sich der
  Browser.
- **ESPHome ↗:** Link zur Standardansicht (`/?esphome`) mit allen Einträgen, Logs und Firmware-Upload.
  Die lädt ihre Oberfläche aus dem Internet; das eigene Dashboard läuft komplett offline.

Wer das Dashboard nicht will: in `stromzaehler.yaml` die Zeile `dashboard:` auskommentieren.

## Ortsnetz-Auslastung

In der fertigen Firmware ist die Ortsnetz-Auslastung schon eingebaut (aber aus). Wer selbst baut, aktiviert in
`stromzaehler.yaml` die Zeile `ortsnetz:` und flasht neu. Komponente und Details:
[esphome-ortsnetz-auslastung](https://github.com/2nice4u/esphome-ortsnetz-auslastung).

Danach im Dashboard unter **Einstellungen → Ortsnetz** Standort eintragen, die **Genauigkeit** wählen,
Sensoren prüfen und „Senden“ einschalten. Die Genauigkeit legt fest, wie genau der Standort auf der öffentlichen
Karte erscheint: 3 Nachkommastellen (ca. 100 m, Standard) reichen für die Auswertung im Ortsnetz, 6 zeigen das
Haus. Das Dashboard zeigt darunter, welcher Standort gesendet wird.

**Standort und Datenschutz:** Gesendet wird nur so genau, wie unter „Genauigkeit“ eingestellt (ab Werk 3 Stellen ≈
100 m). Zusätzlich zeigt die Karte von ortsnetz-auslastung.de die Punkte nach unserer Beobachtung nicht exakt an –
in unserem Test lag der Punkt auch mit 6 Stellen etwa 100 m neben dem Haus. Verlassen sollte man sich darauf nicht.

**Standort auf der Karte wählen:** Der Knopf mit dem Kartensymbol neben dem Standortfeld öffnet eine Karte
(OpenStreetMap) mit Adresssuche. Auf das eigene Haus klicken, „Übernehmen“ – fertig. Ein gestricheltes Feld zeigt,
wie genau der Standort mit der eingestellten Genauigkeit gesendet wird. Die Karte braucht Internet im Browser
(Kartenbilder und Suche von openstreetmap.org, Kartenbibliothek Leaflet von unpkg.com); das restliche Dashboard
läuft weiter offline. Die Koordinaten gehen nur an den eigenen ESP. Alles gilt sofort und bleibt gespeichert, ein Neustart ist nicht nötig. Senden ist ab Werk aus.

Die Karte **Ortsnetz** zeigt die Ampel je Phase, die Speicherempfehlung, den Sendestatus und – wenn „Statistik
mitsenden“ an ist – Min, Mittel und Max der Spannung im letzten Sendeintervall.

Das Gerät braucht dafür Zugang zu `www.ortsnetz-auslastung.de` per HTTPS (Port 443).

**Passwort:** Die Einstellungen kann jeder im Netz ändern, der das Dashboard öffnen kann. Wer das nicht will,
aktiviert in `pakete/basis.yaml` bei `web_server` den Block `auth:` und trägt `web_user`/`web_password` in
die `secrets.yaml` ein.

**Version der Ortsnetz-Komponente:** `pakete/ortsnetz.yaml` bindet sie mit festem Tag ein (z. B. `@v1.0.2`), damit
Dashboard und Komponente zusammenpassen. Wer immer den neuesten Entwicklungsstand will, kann `@main` eintragen
(mit `refresh: 1d`) – dann landen aber auch ungetestete Änderungen in der Firmware.

## MQTT (optional)

Für ioBroker, Node-RED, openHAB, FHEM oder andere Systeme ohne Home Assistant. In der fertigen Firmware eingebaut
(ab Werk aus); wer selbst baut, aktiviert in `stromzaehler.yaml` die Zeile `mqtt:`.

Im Dashboard unter **Einstellungen → MQTT**: Broker, Port, Benutzer, Passwort und Topic (optional Client-ID)
eintragen, **Übernehmen**, „MQTT aktiv“ einschalten. Oben im Statusfeld steht, ob die Verbindung steht – oder warum
nicht. Alles bleibt über Neustarts gespeichert, neu flashen ist nicht nötig.

- **Geänderte Verbindungsdaten** (Broker, Port, Benutzer, Passwort, Topic, Client-ID) übernimmt der ESP mit einem
  kurzen Neustart – ESPHome richtet den MQTT-Client nur einmal nach dem Start ein. Verlauf, Tageswerte und
  Einstellungen bleiben dabei erhalten. Ein-/Ausschalten und Discovery gehen ohne Neustart.
- Beim Übernehmen steht im Log `MQTT an: <broker>, Benutzer '…', Passwort N Zeichen, …` (das Passwort selbst
  nie) – praktisch, wenn der Broker die Anmeldung ablehnt.

- Werte unter `<Topic>/sensor/<name>/state`, z. B. `stromzaehler/sensor/leistung_gesamt/state`, dazu
  `<Topic>/status` (online/offline).
- Läuft parallel zur ESPHome-API. **Home-Assistant-Discovery** nur einschalten, wenn Home Assistant das Gerät nicht
  schon über ESPHome hat – sonst erscheint jeder Sensor doppelt. Nach dem Ausschalten bleiben bereits angelegte
  MQTT-Einträge in Home Assistant stehen, bis man sie dort löscht.
- Im Mosquitto-Log von Home Assistant tauchen evtl. alle paar Sekunden Zeilen wie `Client esphome-dashboard-…
  disconnected: not authorised` auf. Die kommen vom ESPHome-Add-on in Home Assistant, nicht vom Stromzähler.
- Zum Ausprobieren neben Home Assistant: eigenes Topic (z. B. `stromzaehler-test`), Discovery aus, und die Werte
  z. B. im MQTT Explorer ansehen.
- Das Passwort zeigt die Weboberfläche nie an (nur `********`). Einstellungen (auch Zählerauswahl und Ortsnetz)
  lassen sich wie bei ESPHome üblich auch per MQTT-Befehl ändern – den Broker also nicht offen ins Internet stellen.
- Nur unverschlüsseltes MQTT (Port 1883). TLS braucht zusammen mit dem HTTPS-Senden an ortsnetz-auslastung.de zu
  viel Speicher.

## Klima-Sensor (optional)

Ein I²C-Sensor im Zählerschrank liefert Temperatur, Luftfeuchte, Luftdruck und Taupunkt – mit eigener Kachel
im Dashboard und als normale Einträge in Home Assistant (bei aktivem MQTT auch dort). Nur für eigene Builds,
in der fertigen Firmware nicht enthalten.

In der Vorlage (bzw. `stromzaehler.yaml`) **eine** der beiden Zeilen aktivieren:

| Paket | Sensoren (alle gleichzeitig eingetragen, erkannt wird beim Start) |
|---|---|
| `pakete/klima.yaml` | SHT4x (0x44), AHT20 (0x38), HTU21D/SHT21/Si7021 (0x40), BMP280 (0x76/0x77) |
| `pakete/klima-sht3x-bme280.yaml` | SHT3x (0x44), AHT20, HTU21D/SHT21/Si7021, BME280 (0x76/0x77) |

SHT3x und SHT4x bzw. BME280 und BMP280 haben dieselben Adressen, deshalb zwei Pakete. Die beliebte Platine
„AHT20 + BMP280“ geht mit `klima.yaml`. Sind mehrere Sensoren dran, gilt für Temperatur und Feuchte:
SHT vor AHT20 vor HTU21D vor BMP/BME280 (deren Temperatur ist durch Eigenerwärmung meist etwas zu hoch).

| Board | SDA | SCL |
|---|---|---|
| wt32-eth01 | GPIO33 | GPIO32 |
| esp32dev, d1-mini-esp32 | GPIO21 | GPIO22 |
| esp32-c3 | GPIO6 | GPIO7 |

Andere Pins: `sda_pin: GPIO…` / `scl_pin: GPIO…` unter `substitutions:`. Versorgung 3V3 und GND.

- Die Kachel zeigt Temperatur, Feuchte und Luftdruck mit Tiefst-/Höchstwert seit Mitternacht samt Uhrzeit (bleibt über Neustarts
  erhalten), Luftdruck mit Tendenz der letzten 3 Stunden (steigend/fallend ab 1 hPa), den Taupunkt und den Abstand
  dazu: grün ab 5 K, orange 2–5 K, rot unter 2 K – dann kann sich im Schrank Kondenswasser bilden.
- Darunter steht, welcher Sensor gefunden wurde und an welchen Pins. „kein Sensor gefunden“: Verkabelung und Pins
  prüfen, im Log steht beim Start, welche I²C-Adressen der Bus gefunden hat.
- Nicht angeschlossene Sensoren meldet ESPHome beim Start einmal als Fehler (`FAILED`) – das ist normal. Nach dem
  Umstecken einmal neu starten. Fällt ein Sensor im Betrieb aus, verschwinden seine Werte nach 5 Minuten.
- Das Schild oben rechts in der Kachel („Zählerschrank“) lässt sich mit `klima_ort:` ändern, `""` blendet es aus.

## PV-Erzeugung (optional)

Holt Leistung und Ertrag eines Balkonkraftwerks bzw. einer PV-Anlage von einer lokalen Quelle. Daraus zeigt das
Dashboard **PV jetzt** (mit Gesamtertrag und Tagesspitze) und **Hausverbrauch** (= Zählerleistung + PV), in der Leistungskachel
fließen die Punkte dann Sonne → Haus und Haus ↔ Netz.

- Enthalten in der fertigen Firmware und in der Vorlage (`pakete/pv.yaml`); ohne Einrichtung inaktiv.
- Einrichten im Dashboard unter **Einstellungen → PV-Erzeugung**: Quelle, Adresse, bei Bedarf Benutzer/Passwort,
  Abfrage alle … Sekunden. Gespeichert wird ohne Neustart, der ESP fragt sofort ab.
- **Quellen:** OpenDTU (Hoymiles/TSUN, `/api/livedata/status`, Summe aller Wechselrichter). Weitere folgen.
  Benutzer/Passwort nur nötig, wenn in OpenDTU der Lesezugriff geschützt ist.
- Nachts schlafen die Wechselrichter: Status „verbunden · schläft“, PV = 0 W.
- Ein Gesamtertrag von 0 oder kleiner als zuvor (z. B. direkt nach einem Neustart der DTU) wird ignoriert, damit
  Home Assistant keinen Zählersprung sieht. „PV heute“ rechnet der ESP selbst ab Mitternacht.
- Ist die Quelle nicht erreichbar, zeigt das Dashboard „–“ und den Grund; nach 3 Fehlern fragt der ESP nur noch
  jede Minute, ab 5 alle 2 und ab 7 alle 5 Minuten.
- Die Abfrage läuft im Hintergrund – eine langsame oder ausgefallene Quelle bremst die Zählerauslesung nicht.
- „Hausverbrauch“ wird bei jedem neuen Zählerwert neu berechnet (mit dem letzten PV-Wert).

## WLAN wechseln

Bei den WLAN-Boards (nicht WT32-ETH01) lässt sich das Netz im Dashboard wechseln: **Einstellungen → WLAN**,
Netz aus der Liste wählen (oder „Anderes Netz“ für versteckte), Passwort, **Verbinden**.

- Der ESP versucht das neue Netz 30 s lang. Klappt es, bleibt es gespeichert – auch über Neustarts und Updates.
- Klappt es nicht (falsches Passwort, zu schwach), verbindet er sich **automatisch wieder mit dem bisherigen Netz**.
- Im neuen Netz bekommt er meist eine andere IP – dann das Dashboard über `<Gerätename>.local` öffnen.
- Die Netzliste stammt von der Suche beim letzten Start.
- Findet der ESP gar kein bekanntes Netz, öffnet er wie bisher den Hotspot zum Einrichten (Passwort `stromzaehler`).

## Zugangsschutz

Dashboard und Web-Server lassen sich mit Benutzer und Passwort schützen: **Einstellungen → Zugang**. Ab Werk aus.
Enthalten in der fertigen Firmware; für eigene Builds `pakete/zugang.yaml` in die Vorlage aufnehmen. Bei der
**Light-Firmware (ESP8266)** stellt man es auf der ESPHome-Weboberfläche oder in Home Assistant ein: **„Web Benutzer“**
(leer = kein Schutz) und **„Web Passwort ändern“** – das Feld zeigt danach nur „gesetzt“, das Passwort taucht nicht
im Klartext im HA-Verlauf auf. Am ESP8266 höchstens 16 Zeichen Benutzer und 24 Zeichen Passwort.

So geht es bei der Light-Firmware auf der ESPHome-Weboberfläche (`http://stromzaehler-xxxxxx.local/`):

1. **„Web Benutzer“**: Namen eintippen und mit **Enter** übernehmen (erst Enter schickt den Wert an den ESP).
2. **„Web Passwort ändern“**: Passwort eintippen, **Enter** – das Feld zeigt danach „gesetzt“.
3. Der Schutz gilt, sobald **beide** gesetzt sind (Reihenfolge egal). Seite neu laden (Strg+Umschalt+R) – jetzt fragt
   der Browser nach Benutzer und Passwort. Bis zum Neuladen läuft die offene Seite noch ohne Anmeldung weiter.
4. **Ausschalten:** „Web Benutzer“ leeren und Enter.

In Home Assistant stehen dieselben Felder beim Gerät unter „Konfiguration“. Wer das
[Testgerät](werkzeuge/testgeraet/) benutzt, trägt dort Benutzer und Passwort unter „Prüfling“ ein – sonst meldet es
„keine Antwort“.

- Anmeldung per Digest – das Passwort geht nicht im Klartext übers Netz. Der ESP kann kein HTTPS: im eigenen Netz
  in Ordnung, ins Internet freigeben sollte man ihn nicht.
- Geschützt sind Dashboard, ESPHome-Ansicht, REST-Aufrufe und Firmware-Upload im Browser. **Home Assistant und MQTT
  sind nicht betroffen.**
- **Hotspot:** Die fertigen Firmwares öffnen ihn mit dem festen Passwort `stromzaehler`. Das hält Handys und
  Vorbeigehende fern, ist aber kein echter Schutz – es steht ja hier. Eigene Builds nehmen `ap_password` aus den
  secrets.
- **Passwort vergessen?** In Home Assistant beim Gerät den Knopf **„Web-Zugang zurücksetzen“** drücken – danach ist
  der Schutz aus. Ohne Home Assistant: **5× Strom aus und wieder an**, jeweils innerhalb von 10 s nach dem vorigen
  Einschalten (z. B. Stecker ziehen, stecken, 2–3 s warten, wieder ziehen …). Dann setzt sich die
  fertige Firmware auf Werkseinstellungen zurück – WLAN, Einstellungen und Web-Passwort sind weg – und öffnet den
  Hotspot `stromzaehler-xxxxxx` (Passwort `stromzaehler`). Ein Neustart über die Weboberfläche oder ein Update zählt
  dabei nicht mit, nur echtes Aus- und Einschalten. Als letzter Ausweg bleibt USB.

## Fertige WLAN-Leseköpfe mit ESP32-C3

Einige fertige Leseköpfe haben einen ESP32-C3 eingebaut. Sie laufen mit der **esp32-c3-Firmware**; den Lesekopf
stellt man danach im Dashboard ein: **Einstellungen → Zähler → Lesekopf-Typ**. Die Auswahl ist gruppiert in
**Eigener Lesekopf** (selbst an einen C3 angeschlossen: VCC → 3V3, GND → GND, TX des Kopfs → GPIO20, RX → GPIO21)
und **Komplettlösung** (Lesekopf mit eingebautem ESP32-C3); aufgeklappt stehen die Pins dabei. Der ESP startet neu
und nutzt die passenden Pins, anschließend mit dem Lesekopf-Test prüfen.

| Lesekopf-Typ | RX / TX | Woher die Pins stammen | Auf Hardware getestet |
|---|---|---|---|
| Eigener Lesekopf (GPIO20/21) | GPIO20 / GPIO21 (bzw. `rx_pin`/`tx_pin`) | Projekt | ja |
| Komplett: Hichi WiFi v2 | GPIO3 / GPIO1 | Nutzerberichte: GPIO1/3 fest am eingebauten Kopf, 4/5 und 20/21 frei | nein |
| Komplett: bitShake Air (ESP32-C3-MINI-1) | GPIO5 / GPIO4 | RX GPIO5 aus ESPHome-Anleitungen der Community; TX GPIO4 nicht belegt | nein |
| Komplett: stromleser.tasmota 2 („stromleser WiFi“) | GPIO3 / GPIO1 | Hersteller-Doku (TTL-Übersicht: eingebauter Kopf IO3/IO1, TTL1 IO5/IO4, TTL2 IO7/IO6) | nein |
| Komplett: Christians Technikshop SMI 32 („SMI SMA V32“) | GPIO3 / GPIO1 | Hersteller-Firmware (vorkonfiguriertes SML-Skript `+1,3,s,0,9600,SMI,1`) | nein |

Beim bitShake Air ist nur der Empfang (GPIO5) belegt – für SML-Zähler reicht das. Ob GPIO4 wirklich die Sende-LED ist,
zeigt der Lesekopf-Test (Echo am Spiegel).

Nur feste Belegungen, keine freie Pin-Eingabe – ein falscher Pin (Flash, USB) könnte den ESP sonst lahmlegen.
Die Auswahl gibt es nur in der C3-Firmware; bei WT32-ETH01, ESP32-DevKit und D1 mini ESP32 erscheint sie nicht.
Rückmeldungen zu den ungetesteten Köpfen gern als Issue.

### Fertigen Lesekopf per USB flashen

Die Köpfe kommen meist mit Tasmota. So kommt die Stromzähler-Firmware drauf:

1. **Firmware holen:** beim [neuesten Release](https://github.com/2nice4u/esphome-stromzaehler/releases/latest)
   `stromzaehler-esp32-c3.factory.bin` herunterladen. Die `.ota.bin` ist nur für spätere Updates.
2. **Anschließen:** Lesekopf per USB-Kabel (mit Datenleitungen, kein reines Ladekabel) an den Rechner.
3. **Flashen:** in Chrome oder Edge [web.esphome.io](https://web.esphome.io) öffnen → *Connect* → Gerät wählen →
   *Install* → die `factory.bin` auswählen. Der C3 hat USB direkt im Chip und wird meist ohne Knopfdruck in den
   Flashmodus geschaltet.
4. **Einrichten:** nach dem Neustart öffnet der ESP den Hotspot zum WLAN einrichten (Passwort `stromzaehler`), danach das Dashboard aufrufen,
   unter **Einstellungen → Zähler** Zähler und **Lesekopf-Typ** wählen (Neustart) und mit dem **Lesekopf-Test**
   prüfen.

**Wird kein Gerät gefunden?** Bei manchen Köpfen dient die USB-Buchse nur der Stromversorgung. Dann geht es nur mit
einem USB-Seriell-Adapter (3,3 V) an den Lötpunkten RX/TX/GND/3V3; zum Flashen GPIO9 (BOOT) beim Einschalten auf
GND halten. Genaueres steht meist in der Anleitung des Herstellers.

> **Nicht über die Tasmota-Updateseite flashen.** Tasmota teilt den Speicher anders auf; die Firmware darüber
> einzuspielen klappt in der Regel nicht und kann den Kopf lahmlegen, bis man per USB neu flasht.
> **Zurück zu Tasmota** geht genauso per USB mit dem Image des Herstellers – vorher besorgen, manche Hersteller
> nutzen eigene Tasmota-Builds.

## Lesekopf-Test

Prüft den Lesekopf ohne Zähler (nur Universal-Firmware): **Einstellungen → Zähler → Lesekopf-Test**.

1. Lesekopf vom Zähler abnehmen.
2. Mit der Linse 1–2 cm vor einen Spiegel, Alufolie, weißes Papier oder die glatte Rückseite eines Handys halten.
   Kein direktes Sonnen- oder Lampenlicht.
3. **Test starten**: Der ESP sendet 32 Bytes über die Sende-LED und zählt, wie viele in der richtigen Reihenfolge
   zurückkommen. Die Zählerauslesung ruht dabei etwa eine Sekunde.
4. Gegenprobe: Lesekopf frei in die Luft halten – dann sollte kein Echo kommen.

| Ergebnis | Bedeutung |
|---|---|
| **In Ordnung** (32/32) | Senden und Empfangen funktionieren, Pins passen. Kommen am Zähler trotzdem keine Daten: Lesekopf richtig herum und mittig aufsetzen, ggf. PIN bzw. erweiterte Datenausgabe am Zähler einschalten. |
| **Kein Echo** | Leuchtet die Sende-LED beim Test (mit der Handykamera sichtbar)? Nein → TX-Leitung/-Pin prüfen. Ja → RX-Leitung/-Pin prüfen, RX/TX vertauscht? Abstand ändern. |
| **Echo gestört** | Abstand ändern (meist näher), Fremdlicht abschirmen. Viele Fehler können auch auf schwache Versorgung oder lange Leitungen hindeuten. |

## Geglättete Leistung

**Leistung geglättet** ist der gleitende Mittelwert von „Leistung gesamt“ über die letzten *n* Sekunden
(**Glättung**, Standard 10 s, 0 = aus; einstellbar im Dashboard unter Einstellungen → Zähler oder in Home Assistant).
Gut für Anzeige, Automationen („ab 500 W Überschuss …“) und Diagramme. Für schnelle Regelungen
(Nulleinspeisung) besser „Leistung gesamt“ nehmen – der Mittelwert reagiert verzögert.

Abrufbar wie jeder andere Wert: Home Assistant, MQTT (unter `<topic>/sensor/…/state`),
REST (`GET http://<esp>/sensor/Leistung geglättet`) und der Event-Stream `/events`.

## Diagnose

Im Dashboard unter **Einstellungen → Diagnose** – hilft, wenn der ESP zickt, neu startet oder Werte fehlen:

- **Kennzahlen:** Laufzeit, Neustarts insgesamt, Netz-Abbrüche (länger als 5 s weg), längste Lücke ohne Zählerdaten.
- **Letzter Neustart** mit Grund: Strom eingeschaltet, Software (Update, Neustart-Knopf), *Absturz*, *Watchdog*
  (hing fest) oder *Spannungseinbruch* – die drei letzten sind orange und deuten auf ein Problem.
- **Speicher frei** (jetzt · Minimum seit dem Start · größter zusammenhängender Block) und **Loop-Zeit max**
  (längster Durchlauf der Hauptschleife je Minute; ab 500 ms orange), beide mit kleinem Verlauf seit dem Öffnen
  der Seite. Sinkt „Speicher frei“ über Stunden stetig, ist es ein Speicherleck; Loop-Spitzen zeigen Hänger.
- **Ereignisse:** die letzten 20 mit Uhrzeit, bleiben über Neustarts erhalten – Neustart mit Grund, Netzwerk und
  Home Assistant/MQTT getrennt/verbunden, Zähler ohne Daten, PV-Quelle nicht erreichbar, Hänger ab 1,5 s,
  Speicher knapp, Firmware-Update, geänderter Lesekopf-Typ, WLAN-Wechsel, Web-Zugang, gesunkener Zählerstand.
  Wiederholte Ausfälle derselben Sache innerhalb von 10 min werden zu einem Sammeleintrag zusammengefasst
  (z. B. „Zähler: 14× weg, max 95 s“), damit sie Neustarts nicht aus der Liste drängen. Nach einem Watchdog-Neustart
  zusätzlich die **Watchdog-Spur**: welcher Prozess auf den Kernen lief (`loopTask` = Hauptschleife hing,
  `IDLE0`/`IDLE1` = ein Kern war dauerhaft belegt, z. B. vom Netzwerk) und welcher Programmteil zuletzt dran war.
- **Letzter Absturzbericht** (nur nach einem Absturz): Grund, Kern, PC und Backtrace-Adressen, im Flash gespeichert
  bis zum nächsten Absturz. Mit „kopieren“ an eine Meldung hängen – zusammen mit der passenden `firmware.elf`
  lässt sich daraus die Stelle im Programm bestimmen.
- **Zurücksetzen** setzt Neustarts, Netz-Abbrüche, Zähler-Lücke, Ereignisse und den Absturzbericht auf null
  (z. B. vor einem Testlauf; vorher am besten den Diagnosebericht speichern).
- **Uhrzeit des Geräts** und **Zeitserver**: leer = `pool.ntp.org` aus dem Internet. Hängt das Gerät in einem Netz
  ohne Internet (z. B. ein Smart-Home-VLAN), hier den Router eintragen – ohne Uhrzeit gibt es weder „heute“ noch
  Tages- und Monatswerte. Bei der Light-Firmware steht „Zeitserver“ auf der ESPHome-Weboberfläche bzw. in Home
  Assistant. Das [Testgerät](werkzeuge/testgeraet/) trägt sich hier für Tests mit einer Testzeit ein.
- **Statistik löschen & Zähler neu** löscht Monats- und Tageswerte, Spitzen und den 7-Tage-Verlauf (Tarife und
  Zählerstände bleiben) und liest den PV-Gesamtertrag neu ein – auch wenn die PV-Quelle einen niedrigeren Stand
  liefert als zuvor (neuer Wechselrichter, neue OpenDTU; sonst gilt der Schutz „Gesamtertrag nie rückwärts“). Nötig
  nach einem Test mit Testzeit, beim Anschließen eines neuen Zählers oder einer neuen PV-Quelle. Vorher fragt ein
  Dialog nach: er zeigt, wie viele Tage und Monate verloren gehen, bietet **alle Tage und alle Monate als CSV** zum
  Sichern an und verlangt zum Bestätigen das Eintippen von „löschen“.
- **Diagnosebericht ↓** speichert alle Werte und Ereignisse als Datei – ohne Passwörter, WLAN-Namen, IP-Adressen,
  Standort und Zählernummer. Bei einem Problem einfach an die Meldung auf GitHub hängen.

## Testen

Werkzeuge im Ordner `werkzeuge/` (Linux, Python 3 bzw. bash + curl, keine Zusatzpakete):

| Werkzeug | Wozu |
|---|---|
| `esp-stresstest.sh` | Belastet das Webinterface (normale und absichtlich unfreundliche Anfragen) und beobachtet Laufzeit, Speicher, Loop-Zeit und Chip-Temperatur – mit Referenzmessung vorher und Erholungsphase danach. Profile `konstant`, `ramp`, `burst`, `soak`; `--csv` für die Messwerte, `--seed` zum Wiederholen. Rückgabewert ≠ 0 bei Neustart, Ausfall oder Speicherverlust. |
| `opendtu-sim.py` | Spielt OpenDTU – auf Wunsch kaputt: HTTP 500/503, ungültiges JSON, leere oder riesige Antworten, zu langsam, Abbruch mitten in der Antwort, unplausible Werte. Als PV-Adresse `<PC-IP>:8080` eintragen. |
| `zaehler-sim.py` | Sendet über einen USB-TTL-Adapter (3,3 V, TX an den RX-Pin des Lesekopfs) SML- oder D0-Telegramme an den ESP – gültige und kaputte gemischt – und sagt am Ende, wie viele Telegramme und Fehler das Dashboard zeigen muss. |
| `testgeraet/` | **Testgerät auf einem ESP32-S3:** Zähler- und OpenDTU-Simulator, Beobachter, Belastung, Stromzyklen über ein MOSFET-Modul und Testpläne mit Bewertung – mit eigenem Webinterface. Siehe [werkzeuge/testgeraet/README.md](werkzeuge/testgeraet/README.md). |

Die Auslesung selbst ist zusätzlich ohne ESP getestet: `cd tests && python3 sml_testtelegramm.py && g++ -std=c++17 test_universal.cpp -o /tmp/t && /tmp/t`
(SML/D0-Telegramme, Fehlerfälle, Prüfsummen, Escape-Folgen, Überlauf von millis() nach 49,7 Tagen).

**Von Hand prüfen** – die Zählerauslesung muss dabei immer weiterlaufen, alles kommt ohne Neustart von selbst zurück:

- [ ] LAN-Kabel bzw. WLAN 10 s und 5 min trennen (Ereignisprotokoll: „Netzwerk getrennt/verbunden“, Netz-Abbrüche +1)
- [ ] Router/DHCP neu starten, Home Assistant neu starten, MQTT-Broker neu starten
- [ ] OpenDTU ausschalten bzw. `opendtu-sim.py` laufen lassen (PV-Kachel „nicht erreichbar“, Loop-Zeit bleibt normal)
- [ ] Lesekopf abziehen und wieder aufsetzen (Leistung „–“ nach 10 s, Protokoll „seit 30 s keine Daten“ / „wieder da“)
- [ ] Strom aus und wieder an (Einstellungen, Zählerstände, Tageswerte, PV-Gesamtertrag bleiben; „Neustart: Strom eingeschaltet“)
- [ ] Mitternacht abwarten (Tageswerte springen auf 0, „gestern“ stimmt), bei Gelegenheit Zeitumstellung
- [ ] Mehrere Browser/Handys gleichzeitig mit offenem Dashboard

**Release-Kriterien:** im Dauertest (mindestens 48 h, gern `esp-stresstest.sh --profil soak -t 172800`)
keine ungeplanten Neustarts und kein Watchdog, „Speicher frei“ sinkt nicht dauerhaft, Zähler-Fehlerquote bei
normaler Lage 0 %, nach Netzwerkausfällen alles ohne Neustart wieder da, Einstellungen überleben Stromausfälle.

## Einträge in Home Assistant

| Eintrag | Bedeutung |
|---|---|
| Bezug gesamt / Einspeisung gesamt | Zählerstände in kWh (fürs Energie-Dashboard); gesendet bei Änderung, spätestens alle 60 s |
| Leistung gesamt | W, positiv = Bezug, negativ = Einspeisung |
| Leistung geglättet, Glättung | gleitender Mittelwert und dessen Fenster in s |
| Leistung L1–L3, Spannung L1–L3, Netzfrequenz | soweit der Zähler sie liefert; Spannung und Frequenz nur bei Änderung ab „Filter Spannung“ (ab Werk 0,5 V) bzw. „Filter Frequenz“ (0,02 Hz), spätestens alle 30 s |
| Filter Spannung, Filter Frequenz | Einstellung (auch im Dashboard unter Zähler): ab welcher Änderung gesendet wird, 0 = jede Änderung |
| Bezug heute / Einspeisung heute | seit 0:00 (bleibt über Neustarts erhalten; erst nach dem Zeitabgleich) |
| Spitzenleistung Bezug heute / Einspeisung heute | höchster Wert seit 0:00 in W (ESP32: bleibt über Neustarts erhalten, ESP8266: beginnt nach einem Neustart neu); im Dashboard mit Uhrzeit und dem Vortag |
| Regelabweichung | mittlere Abweichung von 0 W in den letzten 30 s, nur wenn die Leistung um 0 pendelt (Nulleinspeisung) – zum Beurteilen der Regelung, nicht zum Regeln; im Dashboard „Ausgeglichen · Regelabweichung ±… W“ |
| Zählerstand Monatsanfang Bezug / Einspeisung | Zählerstände am 1. um 0:00 Uhr in kWh (im ersten Monat bzw. nach einem Ausfall am 1. der Stand, sobald der ESP lief) – z. B. für den Monatsverbrauch in HA; auch Light-Firmware |
| Zählerdaten Alter | Sekunden seit den letzten Zählerdaten (Diagnose); unter 5 s steht 0, er ändert sich also nur bei Aussetzern |
| Zähler | Auswahl des Zählers (nur Universal) |
| Zähler-Status | Zustand: „in Ordnung“, „Fehler häufen sich (x % der letzten 1000)“ ab 1 %, „keine Telegramme mehr“; ändert sich nur bei einem Wechsel. Während „Automatisch erkennen“, was gerade probiert wird. Die ausführliche Fassung mit Zählern zeigt das Dashboard (nur Universal) |
| Zähler erkannt | aus dem Telegramm: Hersteller und Zählernummer (SML, z. B. „Logarex (LOG) · 1 LOG 00 6517 1486“) bzw. Typ (D0) (nur Universal) |
| Zähler Fehlerquote | % verworfener Telegramme der letzten 1000 – z. B. für eine Warnung, wenn der Lesekopf abfällt |
| Zählermodell, Projektversion, Firmware gebaut, Laufzeit, WLAN-Signal | Diagnose (Firmware gebaut = Zeitpunkt des Baus, unterscheidet auch selbst gebaute Stände) |
| Temperatur, Luftfeuchte, Luftdruck, Taupunkt, Klimasensor | nur mit Klima-Paket |
| PV Leistung, PV heute, PV gesamt, PV Spitze heute/gestern, Hausverbrauch, Eigenverbrauch heute | nur mit eingerichteter PV-Quelle (Spitze: höchste PV-Leistung des Tages, Reset um Mitternacht) |
| Web-Zugang zurücksetzen | Knopf: Zugangsschutz aufheben (falls das Passwort vergessen ist) |
| Neustart Grund, Neustarts, Netz-Abbrüche, Zähler Lücke max | Diagnose (siehe [Diagnose](#diagnose)) |
| Speicher frei, Speicher Minimum, Speicher größter Block, Loop Zeit max | Diagnose: Arbeitsspeicher in Byte, Hauptschleife in ms |
| Chip-Temperatur | Diagnose: Temperatur im ESP (absolut ungenau, für Verläufe) |
| Zähler Telegramme, Zähler Fehler, Zähler Werte verworfen | Diagnose (standardmäßig deaktiviert): Zähler seit dem Start, für Langzeittests |
| Neustart, Neustart (Safe Mode) | Knöpfe |

## Fehlersuche

- **Gar keine Werte:** Lesekopf richtig herum aufgesetzt (Kabel meist nach unten)? TX/RX vertauscht? Richtiges
  Zählerprofil (SML/D0)? Im Log mit `level: DEBUG` (in der Board-Datei) sieht man jedes empfangene Telegramm.
- **Nur Zählerstände und Gesamtleistung:** Zähler noch nicht mit PIN freigeschaltet (InF).
- **„Checksum error in received SML data“:** Lesekopf sitzt schief oder Fremdlicht – Lesekopf neu ausrichten.
- **Universal: „noch kein gültiges Telegramm (0 Bytes empfangen)“:** Es kommt gar nichts an – Lesekopf,
  Verdrahtung, Stromversorgung prüfen. Bytes, aber kein Telegramm: anderes Protokoll wählen bzw.
  „Automatisch erkennen“ laufen lassen.
- **Universal: Fehlerquote:** zeigt, wie viele der letzten 1000 Telegramme kaputt ankamen. Unter 1 % (grün) ist
  normal. Gründe stehen im Status, z. B. „8× Prüfsumme, 1× ohne Ende“, und jeder einzelne Fehler im Log
  (`Telegramm verworfen: …`). Prüfsummenfehler: Lesekopf sitzt schief, Fremdlicht oder Bytes gingen verloren.
  Steigt die Quote über 5 % (rot), Lesekopf neu ausrichten und abdecken.
- **Universal: „Werte verworfen“ steigt ständig:** Rohdaten ansehen – meist sitzt der Lesekopf schief
  (Übertragungsfehler) oder der Zähler hat ein ungewöhnliches Format. Bitte melden (siehe unten).
- **Feste D0-Profile: Werte fehlen trotz Telegramm im Log:** Das Prüfmuster passt nicht zur Auflösung des
  Zählers (Warnung `value regex doesn't match`). In der Zählerdatei `re_energie` usw. anpassen oder die Zeile
  löschen (dann gilt das allgemeine Muster).
- **Dashboard leer:** Seite neu laden. Unter `/?esphome` prüfen, ob die Werte am ESP ankommen.

## Neuen Zähler melden

Funktioniert ein Zähler (oder nicht)? Bitte ein [Issue](https://github.com/2nice4u/esphome-stromzaehler/issues)
mit diesen Angaben:

1. Hersteller und genaue Typbezeichnung vom Typenschild (z. B. „eBZ DD3 2R06 ODZ1“), ob mit PIN freigeschaltet
2. Board und welche Zähler-Auswahl bzw. welches Profil
3. **Universal:** im Dashboard unter **Einstellungen → Zähler** „Rohdaten“ aufklappen → **Kopieren** und einfügen
   (enthält Auswahl, Status und das letzte Telegramm)
4. **Feste Profile:** in der Board-Datei `logger: level: DEBUG` setzen und 20–30 Zeilen Log einfügen
   (`esphome logs stromzaehler.yaml`); bei D0 die Zeilen `OBIS info: …`, bei SML `OBIS info:` mit den Hex-Werten
5. Was angezeigt wird und was der Zähler im Display zeigt (Zählerstand, Leistung)

Zählernummern oder Seriennummern im Telegramm (`0.0.0`, `96.1.0`) vor dem Einfügen gern unkenntlich machen.

## Aufbau

```
stromzaehler.yaml        ← nur diese Datei anpassen
secrets.yaml.example    ← Vorlage für secrets.yaml
boards/                 ← Netzwerk (WLAN mit secrets) je Board
boards/hw/              ← nur Hardware: UART-Pins, Chip, Logger
firmware/               ← fertige Firmwares ohne secrets (baut GitHub bei jedem Release)
.github/workflows/      ← GitHub Action, die die Firmwares baut und ans Release hängt
.github/dependabot.yml  ← monatliche Update-Vorschläge für die Actions
zaehler/universal.yaml  ← Universal-Firmware (Zählerauswahl zur Laufzeit)
zaehler/universal.h     ← Leser für SML und D0 (reines C++)
zaehler/_sensoren.yaml  ← gemeinsame Sensoren
zaehler/sml/            ← feste SML-Profile (+ _basis.yaml mit der Auswertung)
zaehler/d0/             ← feste D0-Profile (+ _basis.yaml)
tests/                  ← Test des Lesers ohne ESP
pakete/basis.yaml       ← kern.yaml + API-Schlüssel und OTA-Passwort aus secrets.yaml
pakete/kern.yaml        ← Web-Server, Zeit, Tageswerte, 7-Tage-Verlauf (im Flash), Diagnose
pakete/kern.h           ← Hilfsfunktion für den Tageswechsel
pakete/firmware-zugang.yaml  ← API (Schlüssel setzt Home Assistant), OTA, Werkseinstellungen der fertigen Firmware
pakete/wlan-einrichtung.yaml ← WLAN der fertigen Firmware (Hotspot, Improv)
pakete/github-update.yaml    ← Update der fertigen Firmware direkt von GitHub
pakete/dashboard.yaml   ← bindet dashboard/stromzaehler-dashboard.js ein
pakete/ortsnetz.yaml    ← Ortsnetz-Auslastung
pakete/mqtt.yaml        ← MQTT mit Einstellung im Dashboard
pakete/pv.yaml          ← PV-Erzeugung (OpenDTU …) mit Einstellung im Dashboard
pakete/pv.h             ← Leser für die Antworten der PV-Quellen
pakete/wlan-laufzeit.yaml ← WLAN im Dashboard wechseln (von den WLAN-Boards eingebunden)
pakete/zugang.yaml      ← Zugangsschutz mit Einstellung im Dashboard (+ zugang.h)
pakete/lesekopf-typ.yaml ← Lesekopf-Typ für fertige C3-Leseköpfe (von boards/hw/esp32-c3.yaml eingebunden)
pakete/klima.yaml       ← Klima-Sensor (SHT4x, AHT20, HTU21D, BMP280), optional
pakete/klima-sht3x-bme280.yaml ← Klima-Sensor, Variante mit SHT3x/BME280
pakete/klima-basis.yaml ← gemeinsamer Teil der Klima-Pakete (I²C, feste Sensoren, Tageswerte)
pakete/klima.h          ← Auswahl des besten Sensors, Taupunkt, Drucktendenz
```

Alle Zählerprofile liefern dieselben Sensor-IDs (`bezug_gesamt`, `einsp_gesamt`, `leistung_gesamt`,
`p_l1`–`p_l3`, `u_l1`–`u_l3`, `netz_f`). Eigene Erweiterungen können sich darauf verlassen.

## Entwicklung

```bash
cd tests && python3 sml_testtelegramm.py && g++ -std=c++17 -Wall test_universal.cpp -o /tmp/t && /tmp/t
```

Prüft den Universal-Leser mit SML-, eBZ-, EasyMeter-Q3D-, Logarex- und Anfrage-Telegrammen (inkl.
Baudwechsel, verstümmelten Werten und automatischer Erkennung).

## Lizenz

Eigener Code dieses Projekts (YAML-Pakete, Dashboard, C++-Dateien, Werkzeuge): **MIT**, siehe [LICENSE](LICENSE).

Die fertigen Firmware-Dateien (`*.bin`) enthalten zusätzlich ESPHome. Dessen Laufzeitcode (C/C++) steht unter der
**GPLv3**, das übrige ESPHome unter MIT – die Firmware als Ganzes fällt damit unter die GPLv3. Der vollständige
Quellcode ist öffentlich: dieses Repository und [ESPHome](https://github.com/esphome/esphome) in der Version, mit der
gebaut wurde (steht in der Firmware-Info und im Workflow).
