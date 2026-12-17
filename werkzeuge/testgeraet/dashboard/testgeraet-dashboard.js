// esphome-zaehler-testgeraet – Webinterface (ESPHome web_server js_include), läuft offline vom ESP.
// Live-Daten per Server-Sent Events (/events), Bedienung per REST (POST /<domain>/<name>/<aktion>).
(function () {
  'use strict';
  if (/[?&]esphome\b/.test(location.search)) {   // ESPHome-Standardansicht (braucht Internet)
    document.body.innerHTML = '<esp-app></esp-app>';
    const sc = document.createElement('script'); sc.src = 'https://oi.esphome.io/v3/www.js'; document.head.appendChild(sc);
    return;
  }

  const CSS = `
:root{--bg:#f3f5f8;--card:#fff;--t1:#0f172a;--t2:#64748b;--bd:#e2e8f0;--bl:#3b82f6;--gr:#10b981;--or:#f59e0b;--rd:#ef4444;--pv:#eab308;--vi:#8b5cf6}
@media(prefers-color-scheme:dark){:root{--bg:#0b1220;--card:#111a2b;--t1:#e5e7eb;--t2:#94a3b8;--bd:#1f2a3d}}
[hidden]{display:none!important}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t1);font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:16px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:12px 18px;margin-bottom:14px}
.top h1{font-size:22px;margin:0}.top .st{display:flex;gap:8px;align-items:center;color:var(--t2);font-size:14px}
.dot{width:9px;height:9px;border-radius:50%;background:var(--rd);display:inline-block}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}@media(max-width:980px){.grid{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--bd);border-left:5px solid var(--acc);border-radius:16px;padding:14px 16px;
 background-image:linear-gradient(90deg,color-mix(in srgb,var(--acc) 8%,transparent),transparent 40%)}
.card h2{font-size:17px;margin:0 0 10px;display:flex;justify-content:space-between;align-items:center}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--bd)}
.row:last-child{border-bottom:0}.lb{color:var(--t2);font-size:14px}
select,input{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:4px 8px;max-width:60%}
input{width:110px;text-align:right}
.sw{position:relative;width:46px;height:26px;border-radius:13px;background:var(--bd);border:0;cursor:pointer;transition:background .2s}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .2s}
.sw[aria-checked=true]{background:var(--gr)}.sw[aria-checked=true]::after{left:23px}
.kz{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0}
.kz div{background:var(--bg);border-radius:10px;padding:6px 8px}.kz b{display:block;font-size:19px}.kz span{font-size:12px;color:var(--t2)}
.btn{font:inherit;border:1px solid var(--bd);background:var(--bg);color:inherit;border-radius:10px;padding:6px 12px;cursor:pointer}
.btn.go{background:var(--bl);color:#fff;border-color:var(--bl)}.btn.stop{background:var(--rd);color:#fff;border-color:var(--rd)}
.mut{color:var(--t2);font-size:13px}.fb{font-size:13px;color:var(--t2);min-height:18px;margin-top:6px}
.hint{font-size:13px;color:var(--t2);margin-top:8px}
.big{font-size:30px;font-weight:700}
.wide{grid-column:1/-1}.erg{font-weight:600;margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--bg)}
.erg.ok{color:var(--gr)}.erg.nok{color:var(--rd)}.bar{height:8px;border-radius:4px;background:var(--bd);overflow:hidden;margin:8px 0}
.bar i{display:block;height:100%;background:var(--bl);transition:width .5s}
input.t{width:190px;text-align:left}a{color:var(--bl)}`;

  const $ = id => document.getElementById(id);
  const snake = s => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const S_HINT = 'Schaltet den Prüfling über das MOSFET-/Optokoppler-Modul aus und ein. „an“ lang genug wählen, dass er hochfährt und speichert (≥ 60 s).';
  const setText = (id, t) => { const el = $(id); if (el && el.textContent !== String(t)) el.textContent = t; };
  const fmt = (v, d = 0) => v == null || isNaN(v) ? '–' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

  const E = {}, S = {}, T = {};
  let st = {}, letzt = 0;

  const sel = (k, lb) => `<div class="row"><span class="lb">${lb}</span><select data-k="${k}"></select></div>`;
  const num = (k, lb, u) => `<div class="row"><span class="lb">${lb}</span><span><input type="number" data-k="${k}"> <span class="mut">${u || ''}</span></span></div>`;
  const txt = (k, lb, pw) => `<div class="row"><span class="lb">${lb}</span><input class="t" type="${pw ? 'password' : 'text'}" data-k="${k}" data-txt="1"${pw ? ' placeholder="••••"' : ''}></div>`;
  const sw = (k) => `<button class="sw" data-k="${k}" role="switch" aria-checked="false"></button>`;

  document.head.insertAdjacentHTML('beforeend', `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style>`);
  document.title = 'Testgerät';
  document.body.innerHTML = `<div class="wrap">
 <div class="top"><h1>🧪 Testgerät</h1><div class="st"><span id="fw" title="Zeitpunkt, zu dem diese Firmware gebaut wurde"></span><a href="/?esphome" style="color:var(--bl)">ESPHome</a><span class="dot" id="dot"></span><span id="con">verbinde …</span></div></div>
 <div class="grid">
  <div class="card wide" style="--acc:var(--gr)">
   <h2>Testplan <span><button class="btn go" data-press="testplan_starten">Start</button> <button class="btn stop" data-press="testplan_stoppen">Stopp</button></span></h2>
   ${sel('testplan', 'Plan')}
   <div class="row"><span class="lb">läuft</span><span id="pl_st">–</span></div>
   <div class="bar"><i id="pl_bar" style="width:0"></i></div>
   <div class="erg" id="pl_erg" hidden></div>
   <div class="row"><span class="lb">Testgerät</span><span id="tg_info">–</span></div>
   <div id="tg_absw" hidden><div class="row"><span class="lb">Absturzbericht des letzten Starts</span><button class="btn" id="tg_abk">kopieren</button></div><pre id="tg_abs" style="white-space:pre-wrap;font-size:11px;margin:4px 0 0;padding:8px;border-radius:8px;background:var(--bg);overflow:auto;max-height:220px"></pre></div>
   <div class="hint">Ein Plan stellt Zähler-Sim, OpenDTU-Sim, Belastung und Stromzyklen selbst ein und bewertet am Ende: keine Neustarts, Speicher erholt, Hauptschleife nie über 3 s, Telegramme am Prüfling passend zu den gesendeten. Die „Zeitreise“-Pläne springen mit der Testzeit durch Tage, Monate und Jahre und vergleichen danach Tages- und Monatswerte des Prüflings mit den eigenen (Ablauf unten bei „Zeitserver“). Messwerte: <a id="pl_csv" href="#">Protokoll als CSV</a> (<span id="pl_n">0</span> Messungen) · <a href="#" data-press="protokoll_leeren">leeren</a></div>
  </div>
  <div class="card" style="--acc:var(--rd)">
   <h2>Prüfling ${sw('beobachter')}</h2>
   <div class="kz"><div><b id="p_lz">–</b><span>Laufzeit</span></div><div><b id="p_frei">–</b><span>frei / Block kB</span></div><div><b id="p_loop">–</b><span>Loop max ms</span></div></div>
   ${txt('pruefling_adresse', 'Adresse')}${txt('pruefling_benutzer', 'Benutzer')}${txt('pruefling_passwort', 'Passwort', 1)}${num('beobachter_takt', 'Messtakt', 's')}
   <div class="row"><span class="lb">erreichbar · Antwort</span><span id="p_ok">–</span></div>
   <div class="row"><span class="lb">Neustarts erkannt</span><span id="p_ns">–</span></div>
   <div class="row"><span class="lb">Telegramme · Fehler (Prüfling)</span><span id="p_tele">–</span></div>
   <div class="row"><span class="lb">Chip · Zählerstand</span><span id="p_chip">–</span></div>
  </div>
  <div class="card" style="--acc:var(--or)">
   <h2>Belastung ${sw('belastung')}</h2>
   <div class="kz"><div><b id="l_norm">–</b><span id="l_normlb">normale Anfragen</span></div><div><b id="l_weg">–</b><span>ohne Antwort</span></div><div><b id="l_fies">–</b><span>unfreundliche</span></div></div>
   ${sel('belastung_art', 'Art')}${sel('belastung_profil', 'Profil')}${num('belastung_parallel', 'parallel', '(max 8)')}${num('belastung_dauer', 'Dauer', 's')}
   <div class="row"><span class="lb">läuft seit</span><span id="l_t">–</span></div>
   <div class="hint">Wie esp-stresstest.sh, nur vom Testgerät aus: Seiten, Dashboard, Live-Daten, Sensorwerte; „fies“ zusätzlich Abbrüche, Schneckentempo, leere und tröpfelnde Verbindungen, Unsinn. Ändert nie eine Einstellung am Prüfling.</div>
  </div>
  <div class="card" style="--acc:var(--bl)">
   <h2>Zähler-Simulator ${sw('zaehler_sim')}</h2>
   <div class="kz"><div><b id="z_p">–</b><span>Leistung W</span></div><div><b id="z_gut">–</b><span>gültig gesendet</span></div><div><b id="z_feh">–</b><span>kaputt gesendet</span></div></div>
   ${sel('zaehler_protokoll', 'Protokoll')}${sel('zaehler_modus', 'Fehlerart')}${num('zaehler_takt', 'Takt', 'ms')}
   ${sel('leistungsverlauf', 'Leistungsverlauf')}${num('leistung_basis', 'Leistung Basis', 'W')}
   <div class="row"><span class="lb">Zählerstand Bezug / Einsp.</span><span id="z_st">–</span></div>
   <div class="row"><span class="lb">zuletzt gesendet</span><span id="z_l">–</span></div>
   <div class="row" id="z_abfr_r"><span class="lb">D0-Abfragen vom Prüfling</span><span id="z_abfr">–</span></div>
   <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span class="mut" id="z_info"></span>
    <button class="btn" data-press="zaehler_statistik_zuruecksetzen">Statistik 0</button></div>
   <div class="hint">Erwartung am Prüfling: „Telegramme“ steigt um <b>gültig</b>, „Fehler“ um <b>kaputt</b> (±1–2). Fehlerart „pause“ = Lesekopf ab.</div>
  </div>
  <div class="card" style="--acc:var(--pv)">
   <h2>OpenDTU-Simulator ${sw('opendtu_sim')}</h2>
   <div class="kz"><div><b id="d_anfr">–</b><span>Anfragen</span></div><div><b id="d_l">–</b><span>zuletzt</span></div><div><b id="d_w">–</b><span>Leistung W</span></div></div>
   ${sel('opendtu_modus', 'Antwort')}${num('opendtu_leistung', 'Leistung', 'W')}${num('opendtu_verzoegerung', 'Verzögerung (langsam/stumm)', 'ms')}
   <div class="hint">Am Prüfling als PV-Adresse eintragen: <b id="d_adr">–</b></div>
  </div>
  <div class="card" style="--acc:var(--vi)">
   <h2>Prüfling Strom <small style="font-weight:400;opacity:.7">an = versorgt</small> ${sw('pruefling_strom')}</h2>
   <div class="kz"><div><b id="s_ist">–</b><span>Zyklen erledigt</span></div><div><b id="s_soll">–</b><span>von</span></div><div><b id="s_rest">–</b><span>nächster Wechsel s</span></div></div>
   ${num('stromzyklen_anzahl', 'Zyklen')}${num('stromzyklen_aus', 'aus', 's')}${num('stromzyklen_an', 'an', 's')}
   <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
    <button class="btn go" data-press="stromzyklen_starten">Start</button><button class="btn stop" data-press="stromzyklen_stoppen">Stopp</button></div>
   <div class="row"><span class="lb">Prüfung</span><span id="s_pr">–</span></div>
   <div class="hint" id="s_hint">${S_HINT}</div>
  </div>
  <div class="card wide" style="--acc:#14b8a6">
   <h2>Zeitserver · Testzeit <span id="zt_lauf" class="mut"></span></h2>
   <div class="kz"><div><b id="zt_jetzt">–</b><span>Zeit, die der Prüfling bekommt</span></div><div><b id="zt_vs">–</b><span>Versatz zur echten Zeit</span></div><div><b id="zt_n">–</b><span>NTP-Anfragen · Sprünge</span></div></div>
   ${sel('zeitserver', 'Modus')}
   <div class="row"><span class="lb">Springen auf 2 min vor …</span><span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
    <button class="btn" data-press="zeit_vor_mitternacht">Mitternacht</button><button class="btn" data-press="zeit_vor_monatsende">Monatsende</button><button class="btn" data-press="zeit_vor_jahresende">Jahresende</button><button class="btn" data-press="zeit_vor_sommerzeit">Sommerzeit</button><button class="btn" data-press="zeit_vor_winterzeit">Winterzeit</button><button class="btn" data-press="zeit_zurueck_auf_echt">zurück auf echt</button></span></div>
   <div class="row"><span class="lb">Automatik: jeden Durchgang einen Tag weiter</span><span style="display:flex;gap:10px;align-items:center"><input type="number" data-k="zeit_automatik_alle" style="width:70px"> <span class="mut">min</span> ${sw('zeit_automatik')}</span></div>
   <div class="row"><span class="lb">Automatik nächster Sprung</span><span id="zt_auto">–</span></div>
   <div class="row"><span class="lb">Prüfling</span><span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn go" data-press="pruefling_zeitserver_testgeraet">Zeitserver = Testgerät</button><button class="btn" data-press="pruefling_zeitserver_standard">Zeitserver = Standard</button></span></div>
   <div class="row"><span class="lb">zuletzt</span><span id="zt_msg" style="text-align:right">–</span></div>
   <div class="row"><span class="lb">Zeitreise (Testpläne)</span><span style="display:flex;gap:10px;align-items:center"><a id="zr_csv" href="#">Ablauf als CSV</a><button class="btn" data-press="zeitreise_aufraeumen" title="Prüfling auf den Standard-Zeitserver, Testzeit = echt, nach 20 s Statistik am Prüfling löschen">aufräumen</button></span></div>
   <div class="hint">So geht's: Modus „Testzeit“, Prüfling „Zeitserver = Testgerät“, dann springen – der Prüfling erlebt Mitternacht, Monats- und Jahreswechsel echt mit (das Testgerät lässt ihn nach jedem Sprung die Zeit sofort neu holen). Die übersprungene Zeit zählt der Zähler- und OpenDTU-Simulator wie ein Haushalt nach (Winter mehr Bezug, Sommer mehr PV). Mit der Automatik füllen sich Tages- und Monatswerte in einer Stunde um rund 20 Tage. <b>Nur mit einem Test-ESP32</b> – danach am Prüfling „Zeitserver = Standard“ und unter Diagnose „Statistik löschen“, sonst bleiben Einträge mit Datum in der Zukunft stehen.</div>
  </div>
 </div>
 <div class="fb" id="fb"></div>
</div>`;

  async function act(k, action, params) {
    const e = E[k]; if (!e) return;
    const q = params ? '?' + Object.keys(params).map(p => p + '=' + encodeURIComponent(params[p])).join('&') : '';
    try {
      const r = await fetch(e.url + '/' + action + q, { method: 'POST' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      setText('fb', '✓ ' + new Date().toLocaleTimeString('de-DE'));
    } catch (err) { setText('fb', 'Fehler: ' + err.message); }
  }
  document.addEventListener('click', ev => {
    const s = ev.target.closest('.sw'); if (s) { act(s.dataset.k, s.getAttribute('aria-checked') === 'true' ? 'turn_off' : 'turn_on'); return; }
    const b = ev.target.closest('[data-press]'); if (b) { ev.preventDefault(); act(b.dataset.press, 'press'); }
  });
  document.addEventListener('change', ev => {
    const el = ev.target, k = el.dataset && el.dataset.k; if (!k) return;
    if (el.tagName === 'SELECT') act(k, 'set', { option: el.value });
    else if (el.dataset.txt) { act(k, 'set', { value: el.value }); if (el.type === 'password') el.value = ''; }
    else act(k, 'set', { value: el.value });
    el.blur();
  });

  function render() {
    // Bedienelemente nur ändern, wenn sie nicht gerade bedient werden
    document.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k, e = E[k]; if (!e || (el === document.activeElement && !el.classList.contains('sw'))) return;   // Schalter immer, Eingaben nicht beim Tippen
      if (el.classList.contains('sw')) { const v = String(!!T[k]); if (el.getAttribute('aria-checked') !== v) el.setAttribute('aria-checked', v); }
      else if (el.tagName === 'SELECT') {
        const o = (e.options || []).join('|');
        if (el.dataset.o !== o) { el.dataset.o = o; el.innerHTML = (e.options || []).map(x => `<option>${x}</option>`).join(''); }
        if (T[k] != null && el.value !== T[k]) el.value = T[k];
      } else if (el.dataset.txt) { if (el.type !== 'password' && T[k] != null && el.value !== T[k]) el.value = T[k]; }
      else if (S[k] != null && el.value !== String(S[k])) el.value = S[k];
    });
    const z = st.z || {}, d = st.d || {}, s = st.s || {};
    setText('z_p', fmt(z.p)); setText('z_gut', fmt(z.gut)); setText('z_feh', fmt(z.feh));
    setText('z_st', z.bez != null ? fmt(z.bez, 3) + ' / ' + fmt(z.ein, 3) + ' kWh' : '–');
    setText('z_l', z.letzt ? z.letzt + ' · ' + fmt(z.tele) + ' Telegramme · ' + fmt((z.bytes || 0) / 1024, 1) + ' kB' + (z.ausgel ? ' · ' + fmt(z.ausgel) + ' ausgelassen (Sendepuffer voll)' : '') : '–');
    $('z_abfr_r').hidden = z.prot !== 'd0_abfrage';
    setText('z_abfr', fmt(z.abfr) + ' · ' + (z.az || ''));
    setText('z_info', z.baud ? z.baud + ' Baud' + (z.still ? ' · ' + z.still + ' ohne Wirkung (abgeschnitten/Zufall)' : '') : '');
    setText('d_anfr', fmt(d.anfr)); setText('d_l', d.letzt || '–'); setText('d_w', fmt(d.w));
    setText('d_adr', location.hostname + ':' + (d.port || 8080));
    setText('s_ist', fmt(s.ist)); setText('s_soll', s.soll ? fmt(s.soll) : '–'); setText('s_rest', s.soll ? fmt(s.rest) : '–');
    if (s.pin === 0) setText('s_hint', 'Kein Strom-Pin konfiguriert (strom_pin).');
    else if (!s.an && s.trotz) setText('s_hint', '⚠ Der Prüfling antwortet, obwohl der Strom aus ist – hängt er nicht am MOSFET? Schalter wieder auf „an“ stellen. Aussetzer zählen solange als „keine Antwort“.');
    else if (!s.an) setText('s_hint', 'Strom aus: Der Prüfling ist abgeschaltet, Aussetzer zählen nicht als „keine Antwort“.');
    else setText('s_hint', S_HINT);
    setText('s_pr', (s.ok || s.feh) ? `${s.ok} ok · ${s.feh} Fehler · Hochlauf max ${fmt((s.bootmax || 0) / 1000, 1)} s` + (s.msg ? ' · ' + s.msg : '') : '–');
    const p = st.p || {}, l = st.l || {}, pl = st.plan || {};
    const dauer = x => x == null ? '–' : x < 3600 ? Math.floor(x / 60) + ' min' : Math.floor(x / 3600) + ' h ' + Math.floor(x % 3600 / 60) + ' min';
    setText('p_lz', p.ok ? dauer(p.lz) : '–'); setText('p_frei', p.ok ? p.frei + ' / ' + p.block : '–'); setText('p_loop', p.ok ? fmt(p.loop) : '–');
    setText('p_ok', p.adr && p.adr !== ':80' ? (p.ok ? 'ja · ' + p.ms + ' ms' : 'nein') + (p.auth ? ' · mit Passwort' : '') + (p.ok && p.klein ? ' · ESP8266 (Light): Belastung höchstens 3 parallel, mildere Anfragen' : '') : 'Adresse eintragen');
    setText('p_ns', fmt(p.ns) + (p.grund ? ' · zuletzt: ' + p.grund : '') + (p.weg ? ' · ' + p.weg + '× keine Antwort' : ''));
    setText('p_tele', p.tele ? fmt(p.tele) + ' · ' + fmt(p.feh) : '– (Sensor „Zähler Telegramme“ am Prüfling einschalten)');
    setText('p_chip', (p.chip >= 0 ? fmt(p.chip, 1) + ' °C' : '–') + ' · ' + (p.bez >= 0 ? fmt(p.bez, 3) + ' kWh' : '–'));
    setText('l_norm', fmt(l.norm)); setText('l_normlb', l.norm ? 'normale, ' + fmt(100 * (l.ok || 0) / l.norm, 0) + ' % ok' : 'normale Anfragen'); setText('l_weg', fmt(l.weg)); setText('l_fies', fmt(l.fies));
    setText('l_t', l.an ? dauer(l.t) + ' von ' + dauer(l.dauer) : 'aus');
    setText('pl_st', pl.nr >= 0 ? `${pl.name} · Schritt ${pl.schritt}/${pl.von} „${pl.sname}“ · noch ${dauer(Math.max(0, pl.rest))}` : 'kein Plan aktiv');
    $('pl_bar').style.width = pl.nr >= 0 ? (100 * (pl.schritt - 1) / pl.von) + '%' : '0';
    $('pl_erg').hidden = !pl.erg; setText('pl_erg', pl.erg || '');
    $('pl_erg').className = 'erg ' + (pl.erg ? (pl.ok ? 'ok' : 'nok') : '');
    setText('pl_n', fmt(p.log));
    const tg = st.tg || {};
    setText('fw', tg.fw ? 'Firmware gebaut ' + tg.fw : '');
    setText('tg_info', tg.grund ? 'läuft seit ' + dauer(tg.lz) + ' · letzter Start: ' + tg.grund : '–');
    const tgFehler = /Absturz|Watchdog|Unterspannung|Spannungseinbruch/.test(tg.grund || '');
    $('tg_info').style.color = tgFehler ? 'var(--rd)' : '';
    $('tg_absw').hidden = !tg.abs;
    if (tg.abs && $('tg_abs').textContent !== tg.abs) $('tg_abs').textContent = tg.abs;
    if (!$('tg_abk').onclick) $('tg_abk').onclick = () => {
      const t = $('tg_abs').textContent;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(
        () => { $('tg_abk').textContent = '✓ kopiert'; },
        () => { const r = document.createRange(); r.selectNodeContents($('tg_abs')); getSelection().removeAllRanges(); getSelection().addRange(r); });
    };
    const zt = st.zt || {};
    setText('zt_jetzt', zt.ok ? (zt.m === 0 ? 'aus' : zt.jetzt || '–') : 'Uhr nicht gestellt');
    setText('zt_vs', zt.m === 2 ? (zt.vs >= 0 ? '+' : '−') + fmt(Math.abs(zt.vs) / 86400, 1) + ' Tage' : zt.m === 1 ? 'echte Zeit' : '–');
    setText('zt_n', fmt(zt.n) + ' · ' + fmt(zt.spr));
    setText('zt_lauf', zt.lauf === 0 ? '⚠ Port 123 nicht verfügbar' : '');
    setText('zt_auto', zt.auto ? 'in ' + fmt(zt.rest) + ' s (alle ' + zt.amin + ' min)' : 'aus');
    setText('zt_msg', zt.msg || '–');
    const csv = 'http://' + location.hostname + ':' + (d.port || 8080) + '/protokoll.csv';
    if ($('pl_csv').getAttribute('href') !== csv) $('pl_csv').setAttribute('href', csv);
    const zcsv = csv.replace('protokoll.csv', 'zeitreise.csv');
    if ($('zr_csv').getAttribute('href') !== zcsv) $('zr_csv').setAttribute('href', zcsv);
  }
  let geplant = false;
  const schedule = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; render(); }); } };

  function connect() {
    const es = new EventSource('/events');
    es.addEventListener('state', ev => {
      let dd; try { dd = JSON.parse(ev.data); } catch (_) { return; }
      const id = String(dd.id || ''); let dom, rest, url;
      if (id.indexOf('/') > 0) { const p = id.split('/'); dom = p[0]; rest = p[p.length - 1]; url = '/' + p.map(encodeURIComponent).join('/'); }
      else { const m = id.match(/^([a-z_]+)-(.*)$/); dom = m ? m[1] : ''; rest = m ? m[2] : id; url = m ? '/' + m[1] + '/' + m[2] : null; }
      const k = snake(dd.name || rest);
      const e = E[k] || (E[k] = { domain: dom, url, options: null });
      if (Array.isArray(dd.option)) e.options = dd.option;
      if (dom === 'sensor' || dom === 'number') { const v = typeof dd.value === 'number' ? dd.value : parseFloat(dd.value); S[k] = isNaN(v) ? null : v; }
      else if (dom === 'switch') T[k] = dd.value === true || dd.state === 'ON';
      else T[k] = dd.value != null ? dd.value : dd.state;
      if (k === 'testgeraet_status') { try { st = JSON.parse(T[k]); } catch (_) {} }
      letzt = Date.now(); schedule();
    });
    es.addEventListener('ping', () => { letzt = Date.now(); });
    es.onerror = () => { setText('con', 'getrennt'); $('dot').style.background = 'var(--rd)'; };
  }
  setInterval(() => {
    const ok = Date.now() - letzt < 5000;
    setText('con', ok ? 'live ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'getrennt');
    $('dot').style.background = ok ? 'var(--gr)' : 'var(--rd)';
  }, 1000);
  connect();
})();
