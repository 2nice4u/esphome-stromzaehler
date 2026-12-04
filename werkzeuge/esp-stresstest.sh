#!/usr/bin/env bash
# esp-stresstest.sh – Belastungstest für das Webinterface eines ESPHome-Geräts (esphome-stromzaehler)
#
# Ablauf: Referenzmessung ohne Last → Belastung → Erholungsphase ohne Last. Währenddessen werden Laufzeit,
# Antwortzeit, Speicher, Loop-Zeit und Chip-Temperatur mitgeschrieben und Neustarts erkannt.
# Ändert NICHTS am Gerät: keine Buttons, keine Einstellungen (nur Abfragen und absichtlich ungültige Anfragen).
#
# Aufruf (Beispiele):
#   ./esp-stresstest.sh -i 192.168.1.50                         # 5 min Last, 6 parallel, dazu 30 s / 300 s
#   ./esp-stresstest.sh -i 192.168.1.50 -t 1800 -p 12 --profil ramp --csv lauf.csv
#   ./esp-stresstest.sh -i 192.168.1.50 --profil soak -t 86400  # Dauertest 24 h mit mäßiger Last
#   ./esp-stresstest.sh -i 192.168.1.50 -u admin:geheim         # mit Web-Passwort (Digest)
#
# Optionen:
#   -i IP[:Port]     Adresse des ESP (Pflicht)
#   -t Sekunden      Dauer der Belastung (Standard 300)
#   -p Anzahl        parallele Angreifer, beim Profil ramp das Maximum (Standard 6, soak 2)
#   -u user:pw       Web-Zugang, falls gesetzt
#   -m Modus         mix (Standard) · sanft (nur normale Abrufe) · fies (nur unfreundliche Anfragen)
#   --profil P       konstant (Standard) · ramp (Last steigt bis -p) · burst (30 s Last, 60 s Pause) ·
#                    soak (gleichmäßig mäßige Last, für Stunden bis Tage)
#   --baseline S     Referenzmessung vorher (Standard 30 s, 0 = aus)
#   --recovery S     Nachbeobachtung danach (Standard 300 s, 0 = aus) – zeigt, ob Speicher zurückkommt
#   --intervall S    Messabstand des Beobachters (Standard 10 s)
#   --seed N         gleiche Zufallsfolge wie ein früherer Lauf (zum Vergleichen zweier Firmware-Versionen)
#   --csv DATEI      alle Messwerte als CSV speichern (Tabellenkalkulation, Home-Assistant-Import …)
#
# Rückgabewert: 0 = bestanden · 1 = Neustart · 2 = Gerät antwortete nach der Last nicht mehr ·
#               3 = Speicher nach der Erholungsphase deutlich unter der Referenz
# Benötigt: bash, curl. Abbrechen mit Strg+C – die Auswertung kommt trotzdem.

set -u
IP=""; DAUER=300; PAR=""; AUTH=""; MODUS="mix"; PROFIL="konstant"
BASE_S=30; REC_S=300; INTV=10; SEED=""; CSV=""
hilfe() { sed -n '2,32p' "$0"; exit 0; }
while [ $# -gt 0 ]; do
  case $1 in
    -i) IP=$2; shift ;; -t) DAUER=$2; shift ;; -p) PAR=$2; shift ;; -u) AUTH=$2; shift ;; -m) MODUS=$2; shift ;;
    --profil) PROFIL=$2; shift ;; --baseline) BASE_S=$2; shift ;; --recovery) REC_S=$2; shift ;;
    --intervall) INTV=$2; shift ;; --seed) SEED=$2; shift ;; --csv) CSV=$2; shift ;;
    -h|--help) hilfe ;; *) echo "Unbekannte Option: $1 (Hilfe: -h)"; exit 9 ;;
  esac; shift
done
[ -z "$IP" ] && { echo "Bitte Adresse angeben: -i 192.168.x.y  (Hilfe: -h)"; exit 9; }
command -v curl >/dev/null || { echo "curl fehlt: sudo apt install curl"; exit 9; }
case $PROFIL in konstant|ramp|burst|soak) ;; *) echo "Profil: konstant, ramp, burst oder soak"; exit 9 ;; esac
[ -z "$PAR" ] && { [ "$PROFIL" = soak ] && PAR=2 || PAR=6; }
[ "$PROFIL" = soak ] && [ "$MODUS" = mix ] && MODUS=sanft
[ -z "$SEED" ] && SEED=$(( $(date +%s) % 100000 ))
RANDOM=$SEED

BASE="http://$IP"
HOST=${IP%%:*}; PORT=80; [[ $IP == *:* ]] && PORT=${IP##*:}
TMP=$(mktemp -d /tmp/espstress.XXXXXX)
CA=(); [ -n "$AUTH" ] && CA=(--digest -u "$AUTH")
T0=$SECONDS
LAST_AB=$((T0 + BASE_S)); LAST_BIS=$((LAST_AB + DAUER)); ENDE=$((LAST_BIS + REC_S))
phase() { local t=$SECONDS; [ $t -lt $LAST_AB ] && echo referenz || { [ $t -lt $LAST_BIS ] && echo last || echo erholung; }; }

# URL-kodieren (UTF-8, ohne gawk – Linux Mint hat mawk)
enc() { local o="" h; for h in $(printf '%s' "$1" | od -An -tx1 -v); do
  case $h in 3[0-9]|4[1-9a-f]|5[0-9a]|6[1-9a-f]|7[0-9a]|2f|2d|2e|5f) o+=$(printf "\\x$h") ;; *) o+="%${h^^}" ;; esac; done; echo "$o"; }

# Einträge, deren Wert per GET abgefragt wird (nur lesen)
SENSOREN=(
  "sensor/Leistung gesamt" "sensor/Laufzeit" "sensor/Speicher frei" "sensor/Bezug gesamt"
  "sensor/PV Leistung" "sensor/Hausverbrauch" "sensor/Leistung geglättet" "sensor/Zähler Fehlerquote"
  "text_sensor/Zähler-Rohdaten" "text_sensor/Zähler-Status" "text_sensor/PV Status" "text_sensor/Diagnose Ereignisse"
  "text_sensor/Neustart Grund" "text_sensor/Lesekopf-Test" "select/Zähler" "number/Glättung"
)
SENC=(); for s in "${SENSOREN[@]}"; do SENC+=("$(enc "$s")"); done

# Jede einzelne HTTP-Anfrage wird protokolliert: Art (normal|fies) Aktion Code [Bytes]
log1() { echo "$1 $2 $3 ${4:-0}" >> "$TMP/log.$BASHPID"; }
hole() {   # art aktion curl-argumente… → protokolliert Code und empfangene Bytes
  local art=$1 akt=$2 r; shift 2
  r=$(curl -s -o /dev/null -w '%{http_code} %{size_download}' "${CA[@]}" "$@" 2>/dev/null) || true
  log1 "$art" "$akt" ${r:-000 0}
  [ "${r%% *}" = 000 ] && sleep 0.3   # keine Verbindung: nicht im Leerlauf rasen
}

# ---------- Aktionen: normal ----------
a_seite()       { hole normal seite -m 15 "$BASE/"; }
a_dashboard()   { hole normal dashboard -m 30 "$BASE/0.js"; }
a_events()      { hole normal events -N -m $((RANDOM % 20 + 5)) "$BASE/events"; }
a_sensor()      { hole normal sensor -m 10 "$BASE/${SENC[$((RANDOM % ${#SENC[@]}))]}"; }
a_sensor_salve(){ local s; for s in "${SENC[@]}"; do hole normal sensor_salve -m 10 "$BASE/$s" & done; wait; }
a_salve()       { local i; for i in $(seq 15); do hole normal seiten_salve -m 15 "$BASE/" & done; wait; }
# ---------- Aktionen: fies (Fehler sind hier erwartet; entscheidend ist, dass der ESP weiterläuft) ----------
a_abbruch()     { hole fies abbruch_dashboard -m 0.$((RANDOM % 8 + 1)) "$BASE/0.js"; }
a_langsam()     { hole fies schneckentempo -m 25 --limit-rate $((RANDOM % 3 + 1))k "$BASE/0.js"; }
a_events_kurz() { hole fies abbruch_events -N -m 0.$((RANDOM % 9 + 1)) "$BASE/events"; }
a_404()         { local n=$((RANDOM % 400 + 5)); hole fies unsinn_pfad -m 10 "$BASE/$(head -c $((n * 2)) /dev/urandom | base64 -w0 | tr -dc 'a-z0-9' | head -c $n)"; }
a_langer_pfad() { hole fies langer_pfad -m 10 "$BASE/sensor/$(head -c 4000 /dev/zero | tr '\0' 'x')"; }
a_header()      { hole fies riesen_header -m 10 -H "Cookie: $(head -c 6000 /dev/zero | tr '\0' 'k')" -H "X-Muell: $(head -c 2000 /dev/zero | tr '\0' 'm')" "$BASE/"; }
a_methoden()    { local m=(HEAD OPTIONS PUT DELETE PATCH); hole fies andere_methode -m 10 -X "${m[$((RANDOM % 5))]}" "$BASE/"; }
a_post_muell()  { hole fies post_muell -m 10 -X POST --data-binary @<(head -c 20000 /dev/urandom) "$BASE/button/gibts_nicht/press"; }
a_select_weg()  { hole fies select_gibts_nicht -m 10 -X POST "$BASE/$(enc 'select/Gibt es nicht')/set?option=x"; }   # nie eine echte Einstellung
a_falsch_pw()   { local r; r=$(curl -s -o /dev/null -w '%{http_code}' -m 10 --digest -u "admin:falsch$RANDOM" "$BASE/" 2>/dev/null) || true; log1 fies falsches_passwort "${r:-000}"; }
a_leerlauf()    { ( exec 3<>"/dev/tcp/$HOST/$PORT" && sleep $((RANDOM % 15 + 5)) ) 2>/dev/null && log1 fies leere_verbindung offen || log1 fies leere_verbindung 000; }
a_tropfen()     { ( exec 3<>"/dev/tcp/$HOST/$PORT" || exit 1; printf 'GET / HTTP/1.1\r\n' >&3
                    for i in 1 2 3 4 5 6 7 8; do sleep 1.5; printf 'X-%d: %d\r\n' $i $RANDOM >&3 || exit 1; done ) 2>/dev/null \
                    && log1 fies tropf_anfrage offen || log1 fies tropf_anfrage 000; }

SANFT=(a_seite a_dashboard a_events a_sensor a_sensor a_sensor_salve a_salve)
FIES=(a_abbruch a_langsam a_events_kurz a_404 a_langer_pfad a_header a_methoden a_post_muell a_select_weg a_leerlauf a_tropfen)
[ -z "$AUTH" ] || FIES+=(a_falsch_pw)
case $MODUS in sanft) AKT=("${SANFT[@]}") ;; fies) AKT=("${FIES[@]}") ;; *) AKT=("${SANFT[@]}" "${FIES[@]}") ;; esac

# Wie viele Angreifer zum Zeitpunkt t (Sekunden seit Lastbeginn) arbeiten
soll() { local t=$1
  case $PROFIL in
    ramp)  local n=$(( 1 + t * PAR / (DAUER > 0 ? DAUER : 1) )); echo $(( n > PAR ? PAR : n )) ;;
    burst) [ $(( t % 90 )) -lt 30 ] && echo "$PAR" || echo 0 ;;
    *)     echo "$PAR" ;;
  esac; }
angreifer() { local nr=$1; RANDOM=$((SEED + nr * 7919))
  while [ $SECONDS -lt $LAST_AB ]; do sleep 1; done
  while [ $SECONDS -lt $LAST_BIS ]; do
    if [ "$nr" -ge "$(soll $((SECONDS - LAST_AB)))" ]; then sleep 1; continue; fi
    "${AKT[$((RANDOM % ${#AKT[@]}))]}"
    [ "$PROFIL" = soak ] && sleep 1
  done; }

# ---------- Beobachter: alle INTV s Laufzeit, Speicher, Loop-Zeit, Temperatur (Abfragen parallel) ----------
wert() { sed -n 's/.*"value": *\([-0-9.e]*\).*/\1/p' "$1" 2>/dev/null; }
beobachter() {
  local alt=-1 nr=0 hdr; hdr="zeit;phase;laufzeit_s;antwort_ms;frei_kB;minimum_kB;block_kB;loop_ms;chip_C;hinweis"
  echo "$hdr" > "$TMP/werte.csv"
  printf '%-8s %-9s %-9s %-8s %-8s %-7s %-7s %-7s %-6s %s\n' Zeit Phase Laufzeit Antwort "frei kB" "min kB" "Block" "Loop" "Chip" Hinweis
  while [ $SECONDS -lt $ENDE ]; do
    local t0=$SECONDS d="$TMP/b$nr"; mkdir -p "$d"; nr=$((nr + 1))
    local s0; s0=$(date +%s%N)
    curl -s -m 8 "${CA[@]}" -o "$d/lz" "$BASE/sensor/Laufzeit" 2>/dev/null && echo $(( ($(date +%s%N) - s0) / 1000000 )) > "$d/ms" &
    curl -s -m 8 "${CA[@]}" -o "$d/fr" "$BASE/$(enc 'sensor/Speicher frei')" 2>/dev/null &
    curl -s -m 8 "${CA[@]}" -o "$d/mi" "$BASE/$(enc 'sensor/Speicher Minimum')" 2>/dev/null &
    curl -s -m 8 "${CA[@]}" -o "$d/bl" "$BASE/$(enc 'sensor/Speicher größter Block')" 2>/dev/null &
    curl -s -m 8 "${CA[@]}" -o "$d/lp" "$BASE/$(enc 'sensor/Loop Zeit max')" 2>/dev/null &
    curl -s -m 8 "${CA[@]}" -o "$d/ct" "$BASE/$(enc 'sensor/Chip-Temperatur')" 2>/dev/null &
    wait
    local lz fr mi bl lp ct ms h="" ph; ph=$(phase)
    lz=$(wert "$d/lz"); fr=$(wert "$d/fr"); mi=$(wert "$d/mi"); bl=$(wert "$d/bl"); lp=$(wert "$d/lp"); ct=$(wert "$d/ct")
    ms=$(cat "$d/ms" 2>/dev/null); rm -rf "$d"
    if [ -z "$lz" ]; then h="KEINE ANTWORT"; echo "$ph keine_antwort" >> "$TMP/beob"
    else lz=${lz%.*}
      if [ "$alt" -ge 0 ] && [ "$lz" -lt "$alt" ]; then
        local g; g=$(curl -s -m 8 "${CA[@]}" "$BASE/$(enc 'text_sensor/Neustart Grund')" | sed -n 's/.*"state": *"\([^"]*\)".*/\1/p')
        h="NEUSTART! Grund: $g"; echo "$ph neustart $g" >> "$TMP/beob"; fi
      alt=$lz; fi
    [ -n "$lp" ] && [ "${lp%.*}" -ge 1000 ] && h="$h hängt (${lp%.*} ms)"
    kb() { [ -n "$1" ] && echo $(( ${1%.*} / 1024 )) || echo ""; }
    local frk mik blk; frk=$(kb "$fr"); mik=$(kb "$mi"); blk=$(kb "$bl")
    printf '%-8s %-9s %-9s %-8s %-8s %-7s %-7s %-7s %-6s %s\n' "$(date +%H:%M:%S)" "$ph" "${lz:-–}" "${ms:+${ms}ms}" \
      "${frk:-–}" "${mik:-–}" "${blk:-–}" "${lp%.*}" "${ct:+${ct%.*}°}" "$h"
    echo "$(date '+%F %T');$ph;${lz};${ms};${frk};${mik};${blk};${lp%.*};${ct};${h}" >> "$TMP/werte.csv"
    local rest=$(( INTV - (SECONDS - t0) )); [ $rest -gt 0 ] && sleep $rest
  done
}

auswertung() {
  trap - EXIT INT TERM
  # alle Angreifer samt ihrer laufenden curl beenden (ganzer Prozessbaum, nicht nur die direkten Kinder)
  baum() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do baum "$c"; done; kill -TERM "$1" 2>/dev/null; }
  local c; for c in $(pgrep -P $$ 2>/dev/null); do baum "$c"; done; wait 2>/dev/null
  local rc=0
  echo; echo "================ Auswertung (Seed $SEED, Profil $PROFIL, Modus $MODUS) ================"
  cat "$TMP"/log.* 2>/dev/null > "$TMP/alle"
  if [ -s "$TMP/alle" ]; then
    echo "Normale Anfragen (sollten beantwortet werden):"
    awk '$1=="normal"{n[$2]++; if($3~/^2/) ok[$2]++; else if($3=="000") weg[$2]++; else if($3~/^5/) f5[$2]++; else son[$2]++}
         END{for(k in n) printf "  %-16s %6d  ok %6d  keine Antwort %5d  5xx %4d  sonst %4d\n", k, n[k], ok[k]+0, weg[k]+0, f5[k]+0, son[k]+0}' "$TMP/alle" | sort
    awk '$1=="normal"{n++; if($3=="000") w++; if($3~/^5/) f++} END{if(n) printf "  gesamt %d, ohne Antwort %.1f %%, Serverfehler (5xx) %d\n", n, 100*w/n, f}' "$TMP/alle"
    echo "Unfreundliche Anfragen (Antwort egal, Hauptsache der ESP läuft weiter):"
    awk '$1=="fies"{n[$2]++; c[$2" "$3]++} END{for(k in n){printf "  %-20s %6d ", k, n[k]; for(x in c){split(x,a," "); if(a[1]==k) printf " %s×%d", a[2], c[x]} printf "\n"}}' "$TMP/alle" | sort
  fi
  # Beobachter je Phase
  if [ -s "$TMP/werte.csv" ]; then
    echo "Beobachter je Phase:"
    awk -F';' 'NR>1{p=$2; n[p]++; if($5!=""){s[p]+=$5; c[p]++; if(mi[p]==""||$5<mi[p]) mi[p]=$5; last[p]=$5}
                if($7!=""&&(bl[p]==""||$7<bl[p])) bl[p]=$7; if($8!=""&&$8>lp[p]) lp[p]=$8; if($4!=""&&$4>an[p]) an[p]=$4; if($10~/KEINE/) ka[p]++}
      END{split("referenz last erholung",o," "); for(i=1;i<=3;i++){p=o[i]; if(!n[p]) continue;
        printf "  %-9s Messungen %4d · frei Ø %s kB, min %s kB · Block min %s kB · Loop max %s ms · Antwort max %s ms · ohne Antwort %d\n",
          p, n[p], (c[p]?int(s[p]/c[p]):"–"), (mi[p]==""?"–":mi[p]), (bl[p]==""?"–":bl[p]), (lp[p]==""?"–":lp[p]), (an[p]==""?"–":an[p]), ka[p]+0}}' "$TMP/werte.csv"
    # Erholung: freier Speicher am Ende gegen die Referenz
    local ref end
    ref=$(awk -F';' '$2=="referenz"&&$5!=""{s+=$5;c++} END{if(c) print int(s/c)}' "$TMP/werte.csv")
    end=$(awk -F';' '$2=="erholung"&&$5!=""{v=$5} END{print v}' "$TMP/werte.csv")
    if [ -n "$ref" ] && [ -n "$end" ]; then
      local d=$((ref - end))
      if [ $d -gt $((ref / 10)) ] && [ $d -gt 15 ]; then echo "  ✗ Speicher nach der Erholung $d kB unter der Referenz ($end statt $ref kB) – Leck?"; rc=3
      else echo "  ✓ Speicher erholt: $end kB (Referenz $ref kB)"; fi
    fi
  fi
  local ns ka_e; ns=$(grep -c neustart "$TMP/beob" 2>/dev/null); ka_e=$(grep -c "erholung keine_antwort" "$TMP/beob" 2>/dev/null)
  if [ "${ns:-0}" -gt 0 ]; then echo "  ✗ Neustarts: $ns"; sed -n 's/^\([a-z]*\) neustart \(.*\)/    in Phase \1 – Grund: \2/p' "$TMP/beob"; rc=1
  else echo "  ✓ kein Neustart"; fi
  if [ "${ka_e:-0}" -gt 2 ] && [ $rc -eq 0 ]; then echo "  ✗ nach der Last $ka_e× keine Antwort"; rc=2; fi
  [ -n "$CSV" ] && cp "$TMP/werte.csv" "$CSV" && echo "  Messwerte: $CSV"
  echo "  Rohdaten: $TMP · Ergebnis: $([ $rc -eq 0 ] && echo bestanden || echo "nicht bestanden ($rc)")"
  exit $rc
}
trap auswertung EXIT
trap 'exit' INT TERM

echo "Belastungstest $BASE · Referenz ${BASE_S}s · Last ${DAUER}s ($PROFIL, bis $PAR parallel, $MODUS) · Erholung ${REC_S}s · Seed $SEED$([ -n "$AUTH" ] && echo ' · mit Passwort')"
echo "Ändert nichts am Gerät. Strg+C bricht ab."; echo
beobachter &
BEOB=$!
for i in $(seq 0 $((PAR - 1))); do angreifer "$i" & done
wait $BEOB
