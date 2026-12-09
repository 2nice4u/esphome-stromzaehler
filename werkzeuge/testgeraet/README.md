# Testgerät

Testgerät für esphome-stromzaehler auf einem ESP32-S3 (N16R8): es spielt Stromzähler und OpenDTU, auf Wunsch
absichtlich fehlerhaft, beobachtet und belastet den Prüfling über sein Webinterface, schaltet ihn aus und ein und
führt ganze Testpläne mit Bewertung selbst durch.
Bedienung über ein eigenes Webinterface (offline vom ESP) oder Home Assistant.

## Was es kann

| Teil | Funktion |
|---|---|
| **Zähler-Simulator** | sendet über UART an den Lesekopf-Eingang des Prüflings: **SML** (9600 8N1, wie Logarex LK13BE), **D0 sendet selbst** (9600 7E1, wie eBZ DD3) oder **D0 Abfrage** (Modus C: beantwortet `/?!`, wechselt nach der Quittung auf 9600 Baud, Datenblock mit Prüfsumme). Fehlerarten: gut, crc, abgeschnitten, zufall, ohne_ende, escape, einheit, unbekannt, gross, **mix** und **pause** (= Lesekopf ab). Leistungsverlauf konstant, zufall, sinus oder sprünge – die Zählerstände laufen passend mit. |
| **OpenDTU-Simulator** | eigener HTTP-Server auf Port 8080 (`/api/livedata/status`): ok, schlaeft, 500, 503, 401, kaputtes JSON, leer, fehlende Felder, riesig, langsam, tröpfeln, Abbruch, unplausibel, stumm – oder im Wechsel/zufällig. Läuft in einem eigenen Thread, langsame Antworten halten nichts auf. |
| **Beobachter** | fragt den Prüfling über sein Webinterface ab (mit Web-Passwort, Digest): Laufzeit, Speicher frei/Minimum/größter Block, Loop-Zeit, Chip-Temperatur, Telegramme/Fehler, Zählerstand. Erkennt Neustarts samt Grund und Absturzbericht, merkt sich Einstellungen (Glättung, Live-Intervall, Zähler, Lesekopf-Anschluss). Bis zu 20.000 Messungen im PSRAM, als CSV unter `http://<testgerät>:8080/protokoll.csv`. |
| **Belastung** | wie `esp-stresstest.sh`, nur vom Testgerät aus: bis 8 parallel, Art sanft/mix/fies, Profil konstant/steigend/Lastspitzen, Dauer. Zählt normale Anfragen, beantwortete, unbeantwortete, Serverfehler. Ändert nie eine Einstellung am Prüfling. |
| **Testpläne** | Schnelltest (15 min), Zähler-Fehler, OpenDTU-Fehler, Belastung (20 min), Stromausfall (Zyklen), Dauertest (3 h, 6 h, 12 h). Ein Plan stellt alles selbst ein und bewertet am Ende: keine Neustarts, Speicher nach der Erholung wie in der Referenz, Hauptschleife nie über 3 s, Telegramme am Prüfling passend zu den gesendeten, bei Stromzyklen jedes Mal hochgekommen und Zählerstand nicht rückwärts. |
| **Zeitserver (Testzeit)** | NTP-Server auf UDP-Port 123: liefert dem Prüfling eine verschobene Uhrzeit. Sprünge auf **1 min vor Mitternacht, Monatsende, Jahresende, Sommer- oder Winterzeit** – der Prüfling erlebt den Übergang dann echt mit. **Automatik:** alle N Minuten (Standard 3) einen Tag weiter, füllt Tages- und Monatswerte in einer Stunde um rund 20 Tage. Die übersprungene Zeit zählen Zähler- und OpenDTU-Simulator wie ein Haushalt nach (Winter ~10 kWh Bezug, Sommer ~13 kWh PV). Nach jedem Sprung lässt das Testgerät den Prüfling die Zeit sofort neu holen. |
| **Prüfling Strom** | MOSFET-/Optokoppler-Modul in der Versorgung des Prüflings: von Hand schalten oder automatisch N Zyklen „x s aus, y s an“. Nach einem Neustart des Testgeräts bekommt der Prüfling immer Strom. |

## Anschluss (Prüfling WT32-ETH01)

| Testgerät (S3) | Prüfling |
|---|---|
| GPIO5 (TX) | GPIO3 / RX0 – Lesekopf-Eingang (Lesekopf vorher abziehen) |
| GPIO6 (RX) | GPIO1 / TX0 – nur für D0-Abfrage |
| GPIO7 | Eingang MOSFET-/Optokoppler-Modul, das die 5 V des Prüflings schaltet |
| GND | GND |

**Prüfling ESP8266 (Light-Firmware, D1 mini):** GPIO5 (TX) an **D7**, GPIO6 (RX) an **D8** (oder an RX/TX, um den
ESP-01S nachzustellen – dann den D1 mini über den 5V-Pin versorgen, nicht über USB). Das Testgerät erkennt einen
kleinen Prüfling selbst (kein „Speicher Minimum“, unter 60 kB frei) und passt sich an: Belastung mit höchstens
3 parallelen Verbindungen und kleineren unfreundlichen Anfragen (1,5 kB Kopf statt 6 kB, 2 kB Daten statt 20 kB),
Speicher-Kriterium relativ (höchstens 25 % bzw. 4 kB unter der Referenz statt 10 % bzw. 15 kB). Unter „Prüfling“
steht dann „ESP8266 (Light)“. Die CSV-Spalten „minimum_kB“ und „chip_C“ bleiben beim ESP8266 leer.

Beide arbeiten mit 3,3 V – kein Pegelwandler. Pins in `testgeraet.yaml` unter `substitutions` anpassbar;
Module, die mit Low einschalten: beim `strom_pin` `inverted: true`.

## Einrichten

1. Im ESPHome Builder neues Gerät anlegen, Inhalt durch `testgeraet.yaml` ersetzen (holt Komponente und
   Bedienelemente direkt von GitHub).
2. `secrets.yaml` ergänzen (siehe `secrets.yaml.example`).
3. Install. Danach `http://<testgerät>/` öffnen.
4. Im Webinterface unter „Prüfling“ Adresse (und Web-Benutzer/-Passwort, falls gesetzt) eintragen. Hat der
   Prüfling einen Web-Zugangsschutz, müssen „Prüfling Benutzer“ und „Prüfling Passwort“ genau dazu passen – sonst
   bekommt das Testgerät keine Antwort (im Protokoll `keine_antwort` = 1). Wird der Schutz am Prüfling geändert,
   hier nachziehen.
   Am Prüfling den Diagnose-Sensor „Zähler Telegramme“ in HA aktivieren ist nicht nötig – das Testgerät fragt
   ihn direkt ab.
5. Am Prüfling: Zähler wählen (SML: z. B. „Logarex LK13BE · SML“, D0: „eBZ DD3 OD · D0“ bzw. „Iskra MT174 · D0 Anfrage 300“),
   als PV-Adresse `<IP des Testgeräts>:8080`.

## Auswerten

Das Webinterface zählt, wie viele gültige und kaputte Telegramme gesendet wurden. Am Prüfling muss
„Seit Start: … Telegramme“ um *gültig* und „… Fehler“ um *kaputt* steigen (±1–2), „Werte verworfen“ um die
Anzahl „einheit“. Abgeschnittene Telegramme und Zufallsbytes verwirft der Prüfling still.

Die CSV hat am Ende die Spalten **`grund`** und **`absturz`**: In der Zeile, in der ein Neustart erkannt wurde,
stehen dort der „Neustart Grund“ des Prüflings und sein Absturzbericht (ESP8266-Light: „Letzter Absturz“, ESP32:
„Diagnose Absturz“, volle Fassung). Zeilenumbrüche sind durch „ | “, Semikolons durch Kommas ersetzt.

Der Schalter **„Prüfling Strom“** schaltet den Strom des Prüflings über das MOSFET-Modul (an = versorgt), nicht die
Funktion. Steht er auf aus und der Prüfling antwortet trotzdem länger als 15 s, zeigt das Webinterface einen Hinweis;
Aussetzer zählen dann wieder als „keine Antwort“ und die Spalte `strom_aus` bleibt 0.

Davor stehen die Einstellungen des Prüflings: **`glaettung_s`** und **`live_s`** („Glättung“ und „Sendeintervall
Live-Werte“) in jeder Zeile mit dem zuletzt bekannten Wert, **`einstellung`** nur dort, wo sich etwas geändert hat –
z. B. `Live 5→1 s` oder `Zähler: Automatisch erkennen → Logarex LK13BE · SML`; die erste Zeile beginnt mit
`Start: …`. Gelesen werden die Einstellungen einmal pro Minute und direkt nach jedem Neustart, eine Änderung taucht
also spätestens nach einer Minute auf. Was der Prüfling nicht im Webinterface zeigt (beim ESP32 z. B. das
Live-Intervall, „Lesekopf-Anschluss“ gibt es nur beim ESP8266), bleibt leer bzw. steht als „?“.

## Statistik und CSV testen (Zeitserver)

Nur mit einem **Test-ESP32** als Prüfling (die Light-Firmware hat keine Monats-/Tageswerte), nicht am Gerät am echten
Zähler:

1. Zähler-Sim an, für PV auch OpenDTU-Sim an (am Prüfling als PV-Adresse `<testgerät>:8080`).
2. Karte **Zeitserver**: Modus **Testzeit**, dann **Zeitserver = Testgerät** – das trägt die IP des Testgeräts am
   Prüfling unter Einstellungen → Diagnose → Zeitserver ein.
3. Springen (z. B. „Monatsende“, „Jahresende“) oder die **Automatik** einschalten. Im Dashboard des Prüflings füllen
   sich Kosten, Monate, Tageswerte, Spitzen; CSV-Export pro Monat und pro Tag ausprobieren.
4. Zum Schluss **Zeitserver = Standard** und am Prüfling unter Diagnose **Statistik löschen & Zähler neu** – sonst bleiben
   Einträge mit Datum in der Zukunft stehen und der Prüfling trägt erst wieder neue Tage ein, wenn die echte Zeit
   dieses Datum erreicht.

### Automatisch: Testpläne „Zeitreise“

Statt selbst zu springen und nachzurechnen: Testplan wählen, **Start**. Das Testgerät stellt den Prüfling auf seinen
Zeitserver, springt in ein Schaltjahr in der Zukunft, löscht dort die Statistik des Prüflings und merkt sich zu jeder
Mitternacht die eigenen Zählerstände (Bezug, Einspeisung, PV-Gesamtertrag). 45 s nach jeder Mitternacht holt es
`/tage.csv` und die Monatswerte vom Prüfling und vergleicht:

- **Tage:** jeder Tag zwischen zwei Mitternächten mit Strom = Differenz der eigenen Stände (±0,03 kWh, PV ±0,05),
  keine Lücken, keine doppelten Tage, nur der Starttag als „unvollständig“ markiert, Anzahl der Tage stimmt
- **Monatsanfänge:** Mitternacht am 1. erlebt → genau (Kennung Tag 0); in einen Monat gesprungen oder nach einem
  Stromausfall wiedergekommen → nachträglich mit dem richtigen Tag und Stand; Anzahl und ältester Monat im
  Ringspeicher (25)
- **Monatssummen:** Summe der Tage = Differenz zweier genauer Monatsanfänge (auch über Sprünge: der Tag danach trägt
  alles nach)
- **Uhr:** nach jedem Sprung zeigt der Prüfling die Testzeit (sonst Abbruch)

| Plan | Dauer | Ablauf |
|---|---|---|
| **Zeitreise kurz** | ~25 min | Start 26.1., 3 Tage, Sprung zum Monatsende, 2 Tage, Stromausfall 23:59–0:03, 2 Tage |
| **Zeitreise Kalender** | ~50 min | Schalttag 29.2., Tag mit 23 h (Sommerzeit), Stromausfall über Nacht, Stromausfall über den Monatswechsel (3 Tage, Monatsanfang nachträglich), Tag mit 25 h (Winterzeit), Jahreswechsel |
| **Zeitreise Überlauf** | ~40 min | 15 Monatswechsel, dann 5 Jahreswechsel: Monatsspeicher (25) und Tagesspeicher (1827 Tage) laufen über |

Voraussetzungen: ESP32-Prüfling ab 1.6 mit Dashboard, Zähler-Sim angeschlossen, für PV der OpenDTU-Sim als
PV-Adresse am Prüfling. Ohne `strom_pin` werden die Stromausfälle übersprungen (steht im Ergebnis).

**Wenn etwas schiefgeht:** Unter Zeitserver → **Ablauf als CSV** (`http://<testgerät>:8080/zeitreise.csv`) steht
alles, was wir zum Suchen brauchen – bitte an eine Meldung anhängen:

- Stand und Ergebnis, die Abweichungen der letzten Prüfung
- `# Ablauf`: jede Aktion mit echter Zeit und Testzeit (Sprünge mit nachgezählter Energie, Uhr-Prüfungen, Strom,
  Ergebnis jeder Prüfung mit den ersten Abweichungen)
- `# Letzte Prüfung`: jeder Tag und jeder Monatsanfang mit Soll (Testgerät) und Ist (Prüfling); übersprungene Tage
  ohne Wert sind zu einer Zeile zusammengefasst
- `# Soll-Schnappschüsse`: die eigenen Zählerstände zu jeder Mitternacht und Wiederkehr
- bei der ersten Prüfung mit Abweichung zusätzlich die **Rohdaten**: `/tage.csv` und „Monate“ des Prüflings, wie
  sie ankamen

Nach dem Plan bleiben Testzeit und Prüfling so, wie sie sind – im Dashboard des Prüflings kann man nachsehen. Danach
**aufräumen** (Zeitserver-Karte): Prüfling zurück auf den Standard-Zeitserver, Testzeit = echt, 20 s später wird
seine Statistik gelöscht.

**Zeitzone:** Prüfling und Testgerät rechnen fest in Berlin-Zeit (MEZ/MESZ). Das Testgerät nutzt dafür eine eigene
Rechnung (`zeit.h`) und nicht die Zeitzone des Geräts – `mktime` lieferte auf dem ESP32 Sprungziele eine Stunde
daneben. Der PC-Test läuft deshalb absichtlich mit `TZ=UTC`.

Hinweis: Ein echter Zeitraffer (Uhr läuft 60× schneller) geht nicht – ESPHome erkennt große Zeitsprünge und lässt
dann die Mitternacht aus. Deshalb springt das Testgerät kurz vor das Ereignis und die letzte Minute läuft echt.

## Tests am PC

```bash
cd tests
g++ -std=c++17 -Wall -I../components/testgeraet -I../../.. test_sim.cpp -o /tmp/ts && /tmp/ts
g++ -std=c++17 -I../components/testgeraet test_dtu.cpp -o /tmp/td -lpthread && /tmp/td 8080   # OpenDTU-Sim am PC
g++ -std=c++17 -I../components/testgeraet test_pruefling.cpp -o /tmp/tp -lpthread && /tmp/tp 192.168.1.50 admin geheim
g++ -std=c++17 -Wall -I../components/testgeraet test_zeit.cpp -o /tmp/tz -lpthread && /tmp/tz   # Zeitserver, Sprungziele
g++ -std=c++17 -Wall -I../components/testgeraet test_zeitreise.cpp -o /tmp/tzr && /tmp/tzr   # Vergleich Soll/Ist (Zeitreise)
```
`test_sim.cpp` schickt jedes erzeugte Telegramm durch den echten Leser von esphome-stromzaehler.

## Neustarts des Testgeräts

Im Webinterface steht unter „Testgerät“, wie lange der S3 läuft und warum er zuletzt gestartet ist (z. B. Absturz,
Watchdog mit den Prozessen auf beiden Kernen, Unterspannung). Bricht ein Testplan durch einen Neustart des S3 ab,
steht danach „NICHT BESTANDEN: Testplan … abgebrochen – Testgerät neu gestartet (Grund: …)“. Bei „Unterspannung“
die Stromversorgung prüfen (kräftigeres Netzteil, Prüfling nicht über den 5V-Pin des S3 versorgen).
