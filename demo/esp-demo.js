// Demo des Stromzähler-Dashboards ohne ESP: spielt im Browser den ESP nach.
// Ersetzt /events (EventSource), /tage.csv und die Schalt-Anfragen (POST) durch erfundene Werte.
// Alle Zahlen sind ausgedacht; Einstellungen wirken nur in dieser Seite und sind nach dem Neuladen wieder weg.
(function () {
  'use strict';
  const TAG = 86400000;
  const snake = s => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const p2 = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());

  // Wiederholbarer Zufall (gleiche Tageswerte bei jedem Aufruf)
  let saat = 20261227;
  const zufall = () => { saat = (saat * 1103515245 + 12345) % 2147483648; return saat / 2147483648; };
  const zw = (a, b) => a + (b - a) * zufall();

  // ---- Tageswerte: 18 Monate bis gestern ----------------------------------------------------------------------
  const heute0 = new Date(); heute0.setHours(0, 0, 0, 0);
  const start = new Date(heute0.getFullYear(), heute0.getMonth() - 17, 1);
  const tage = [];
  for (let d = new Date(start); d < heute0; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const doy = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / TAG);
    const sommer = Math.cos((doy - 172) / 365 * 2 * Math.PI);            // 1 im Sommer, -1 im Winter
    const pv = Math.max(0, (6.5 + 5.5 * sommer) * zw(0.2, 1.15));
    const verbrauch = (9 - 1.8 * sommer + (d.getDay() % 6 === 0 ? 1.4 : 0)) * zw(0.85, 1.15);
    const eigen = Math.min(pv * zw(0.5, 0.8), verbrauch * 0.75);
    tage.push({ d: iso(d), b: verbrauch - eigen, e: pv - eigen, p: pv });
  }
  // Zählerstände rückwärts aus dem heutigen Stand
  const jetztStand = { b: 23456.78, e: 1287.4, p: 6843.2 };
  const tagHeute = { b: 0, e: 0, p: 0 };   // läuft live hoch
  const vorher = { b: jetztStand.b, e: jetztStand.e, p: jetztStand.p };
  const stand = new Map();               // Datum -> Stand um 0:00
  for (let i = tage.length - 1; i >= 0; i--) {
    vorher.b -= tage[i].b; vorher.e -= tage[i].e; vorher.p -= tage[i].p;
    stand.set(tage[i].d, { b: vorher.b, e: vorher.e, p: vorher.p });
  }

  // ---- Live-Zustand -------------------------------------------------------------------------------------------
  const L = { haus: 450, wolke: 0.8, spitzeB: 0, spitzeBt: 0, spitzeE: 0, spitzeEt: 0, pvSp: 0, pvSpt: 0, start: Date.now(),
    u: [231.2, 230.6, 232.0], f: 50.0, geglaettet: 450, letzteOn: 0 };
  function sonne(t) {
    const d = new Date(t), doy = Math.floor((d - new Date(d.getFullYear(), 0, 1)) / TAG);
    const sommer = Math.cos((doy - 172) / 365 * 2 * Math.PI);
    const auf = 6.3 - 2.1 * sommer, unter = 18.3 + 2.1 * sommer, h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    if (h <= auf || h >= unter) return 0;
    return Math.sin(Math.PI * (h - auf) / (unter - auf)) * (900 + 700 * Math.max(0, sommer + 0.3) / 1.3);
  }
  // den heutigen Tag bis jetzt in Minutenschritten nachrechnen (Tageswerte und Spitzen sind dann gleich plausibel)
  {
    const ende = Date.now();
    for (let t = heute0.getTime(); t < ende; t += 60000) {
      const pv = sonne(t) * 0.8, haus = 330 + 120 * Math.sin(t / 900000) + (((t / 1000) % 2400) < 150 ? 1900 : 0), netz = haus - pv;
      if (netz > 0) tagHeute.b += netz / 60000; else tagHeute.e += -netz / 60000;
      tagHeute.p += pv / 60000;
      if (netz > L.spitzeB) { L.spitzeB = netz; L.spitzeBt = t; }
      if (-netz > L.spitzeE) { L.spitzeE = -netz; L.spitzeEt = t; }
      if (pv > L.pvSp) { L.pvSp = pv; L.pvSpt = t; }
    }
  }
  function schritt() {
    const t = Date.now();
    L.wolke = Math.min(1, Math.max(0.25, L.wolke + zw(-0.04, 0.04)));
    const pv = Math.round(sonne(t) * L.wolke);
    let haus = 330 + 120 * Math.sin(t / 900000) + zw(-25, 25);
    const zyklus = (t / 1000) % 2400;                                      // alle 40 min der Wasserkocher
    if (zyklus < 150) haus += 1900;
    if ((t / 1000) % 600 < 240) haus += 110;                               // Kühlschrank
    L.haus = Math.round(haus);
    const netz = L.haus - pv;
    const aufteilung = [0.34, 0.41, 0.25];
    const ph = aufteilung.map((a, i) => Math.round(L.haus * a - (i === 1 ? pv : 0)));
    L.u = L.u.map((u, i) => Math.round(Math.min(236, Math.max(226, u + zw(-0.35, 0.35) - (ph[i] > 1500 ? 0.4 : 0))) * 10) / 10);
    L.f = Math.round(Math.min(50.08, Math.max(49.92, L.f + zw(-0.02, 0.02))) * 100) / 100;
    if (netz > 0) { tagHeute.b += netz / 3.6e6; jetztStand.b += netz / 3.6e6; }
    else { tagHeute.e += -netz / 3.6e6; jetztStand.e += -netz / 3.6e6; }
    tagHeute.p += pv / 3.6e6; jetztStand.p += pv / 3.6e6;
    if (netz > L.spitzeB) { L.spitzeB = netz; L.spitzeBt = t; }
    if (-netz > L.spitzeE) { L.spitzeE = -netz; L.spitzeEt = t; }
    if (pv > L.pvSp) { L.pvSp = pv; L.pvSpt = t; }
    L.geglaettet = Math.round(L.geglaettet * 0.9 + netz * 0.1);
    return { netz, pv, ph };
  }

  // ---- Einträge -----------------------------------------------------------------------------------------------
  const W = {};   // Schlüssel -> {d, n, v, o}
  const uhr = d => p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  const sek = t => Math.floor(t / 1000);
  const tarife = '20250101,31.9,12.5,8.1;20260101,29.4,13.9,7.94';
  const vorgaben = {
    zaehler: 'Logarex LK13BE · SML', zaehler_erkannt: 'Logarex (LOG) · 1 LOG 00 1234 5678', zaehlermodell: '',
    lesekopf_pins: 'RX GPIO3 · TX GPIO1', lesekopf_test: '{"st":"bereit"}', glaettung: 10, sendeintervall_live_werte: 1,
    filter_spannung: 0.5, filter_frequenz: 0.02, tarife, zeitserver: '', pv_quelle: 'OpenDTU', pv_adresse: '192.168.1.50',
    pv_abfrage: 5, pv_benutzer: 'admin', pv_passwort: '', mqtt_aktiv: false, mqtt_home_assistant_discovery: false, mqtt_port: 1883,
    mqtt_broker: '', mqtt_topic: 'stromzaehler', ortsnetz_senden: true, ortsnetz_testmodus: false, ortsnetz_statistik_senden: true,
    ortsnetz_standort: '51.16, 10.45', ortsnetz_standort_genauigkeit: '2 Stellen', ortsnetz_zaehlermodell: 'Logarex LK13BE',
    ortsnetz_spannung_l1: 'Spannung L1', ortsnetz_spannung_l2: 'Spannung L2', ortsnetz_spannung_l3: 'Spannung L3',
    ortsnetz_netzfrequenz: 'Netzfrequenz', ortsnetz_netzleistung: '– keiner –', ortsnetz_akku_ladestand: '– keiner –',
    ortsnetz_ampel: 'gesamt grün · L1 grün · L2 grün · L3 grün', ortsnetz_speicherempfehlung: 'keine',
    ortsnetz_konfiguration: '51.16, 10.45 (2 Stellen) · L1: Spannung L1 · L2: Spannung L2 · L3: Spannung L3 · f: Netzfrequenz · P: – · SoC: – · Statistik an',
    klimasensor: 'SHT4x', neustart_grund: 'Reboot request from esphome.ota', diagnose_absturz: '', firmware_gebaut: '2026-12-27T19:00:00+00:00',
    testversionen_anbieten: false, zugang_status: '{"an":false}', web_benutzer: '', web_passwort: '',
    neustarts: 1, netz_abbrueche: 0, zaehler_luecke_max: 2.0, zaehler_fehlerquote: 0, zaehler_fehler: 0, zaehler_werte_verworfen: 0,
    speicher_frei: 224800, speicher_minimum: 170400, speicher_groesster_block: 110592, loop_zeit_max: 21, chip_temperatur: 52.8,
    temperatur: 21.4, luftfeuchte: 46, sht4x_temperatur: 21.4, sht4x_luftfeuchte: 46, taupunkt: 9.4, regelabweichung: null,
  };

  const pvGestern = () => Math.round(Math.min(1550, tage[tage.length - 1].p * 260));
  function json() {
    // 7-Tage-Verlauf (neuester Tag zuerst)
    const n = tage.length, h = { t: [], i: [], e: [] };
    for (let k = 1; k <= 7 && n - k >= 0; k++) {
      const x = tage[n - k];
      h.t.push(sek(new Date(x.d + 'T12:00:00').getTime())); h.i.push(+x.b.toFixed(2)); h.e.push(+x.e.toFixed(2));
    }
    // Monate: [0] = laufender Monat, dann die Vormonate
    const m = { k: [], i: [], e: [], p: [], pa: [] };
    for (let a = 0; a < 18; a++) {
      const d = new Date(heute0.getFullYear(), heute0.getMonth() - a, 1), s = stand.get(iso(d));
      if (!s) break;
      m.k.push((d.getFullYear() * 12 + d.getMonth()) * 32 + 1);
      m.i.push(+s.b.toFixed(2)); m.e.push(+s.e.toFixed(2)); m.p.push(+s.p.toFixed(2)); m.pa.push(0);
    }
    const gestern = tage[n - 1], t = Date.now(), g0 = heute0.getTime() - TAG;
    return {
      verlauf_7_tage: JSON.stringify(h), monate: JSON.stringify(m),
      spitzen: JSON.stringify({ w: [Math.round(L.spitzeB) || null, Math.round(L.spitzeE) || null, 3870, 410], t: [sek(L.spitzeBt), sek(L.spitzeEt), sek(g0 + 18.2 * 3600e3), sek(g0 + 12.6 * 3600e3)] }),
      pv_spitzen: JSON.stringify({ w: [Math.round(L.pvSp), pvGestern()], t: [sek(L.pvSpt), sek(g0 + 12.6 * 3600e3)] }),
      pv_status: JSON.stringify(sonne(t) > 0 ? { st: 'ok', q: 'OpenDTU', msg: 'HMS-1600-4T · 1 Wechselrichter', alter: 2 } : { st: 'schlaeft', q: 'OpenDTU', msg: 'HMS-1600-4T · 1 Wechselrichter · schläft', alter: 3 }),
      klima_info: JSON.stringify({ s: 'SHT4x', ort: 'Keller', sda: 'GPIO33', scl: 'GPIO32', tmin: 20.6, tmax: 21.9, hmin: 44, hmax: 49, pmin: null, pmax: null, zeit: ['04:12', '15:30', '17:05', '06:40', null, null], dp3h: null }),
      diagnose_ereignisse: JSON.stringify({ b: 1, e: [
        [sek(L.start) + 4, 1, 'Home Assistant verbunden', 1], [sek(L.start) + 2, 1, 'Netzwerk verbunden', 1],
        [sek(L.start), 0, 'Neustart: Software (Update, Neustart-Knopf)', 1], [sek(t - 3 * TAG), 2, 'Langsam: web_server 853 ms', 0],
        [sek(t - 9 * TAG), 0, 'Diagnose zurückgesetzt', 0]] }),
    };
  }

  function ortsnetzUebertragung(t) {
    const z = new Date(Math.floor(t / 300000) * 300000 + 36000);
    return JSON.stringify({ observed_at: z.toISOString().slice(0, 19) + 'Z', latitude: 51.16, longitude: 10.45, l1_v: L.u[0], l2_v: L.u[1], l3_v: L.u[2],
      grid_frequency_hz: L.f, smartmeter_model: 'Logarex LK13BE', integration_version: 'esphome-1.0.2' });
  }

  function werte() {
    const { netz, pv, ph } = schritt(), t = Date.now(), j = json();
    const v = Object.assign({}, vorgaben, j, {
      leistung_gesamt: netz, leistung_l1: ph[0], leistung_l2: ph[1], leistung_l3: ph[2],
      spannung_l1: L.u[0], spannung_l2: L.u[1], spannung_l3: L.u[2], netzfrequenz: L.f,
      bezug_gesamt: +jetztStand.b.toFixed(3), einspeisung_gesamt: +jetztStand.e.toFixed(3),
      bezug_heute: +tagHeute.b.toFixed(2), einspeisung_heute: +tagHeute.e.toFixed(2),
      leistung_geglaettet: L.geglaettet, zaehlerdaten_alter: 0,
      pv_leistung: pv, pv_heute: +tagHeute.p.toFixed(2), pv_gesamt: +jetztStand.p.toFixed(1), hausverbrauch: L.haus,
      eigenverbrauch_heute: tagHeute.p > 0.01 ? Math.round(Math.max(0, tagHeute.p - tagHeute.e) / tagHeute.p * 100) : null,
      pv_spitze_heute: Math.round(L.pvSp), pv_spitze_gestern: pvGestern(),
      spitzenleistung_bezug_heute: Math.round(L.spitzeB), spitzenleistung_einspeisung_heute: L.spitzeE > 0 ? Math.round(L.spitzeE) : null,
      zaehlerstand_monatsanfang_bezug: +(stand.get(iso(new Date(heute0.getFullYear(), heute0.getMonth(), 1))) || jetztStand).b.toFixed(2),
      zaehlerstand_monatsanfang_einspeisung: +(stand.get(iso(new Date(heute0.getFullYear(), heute0.getMonth(), 1))) || jetztStand).e.toFixed(2),
      laufzeit: Math.round((t - L.start) / 1000) + 86400 * 2, uhrzeit: uhr(new Date(t)), zaehler_telegramme: Math.round((t - L.start) / 1000) + 172800,
      zaehler_status: 'SML 9600 8N1 · in Ordnung',
      zaehler_status_details: 'SML 9600 8N1 · vor 0 s · Fehlerquote 0,0 % (letzte 1000)\nSeit Start: ' + (Math.round((t - L.start) / 1000) + 172800) + ' Telegramme · 0 Fehler · 0 Werte verworfen',
      ortsnetz_letzte_uebertragung: ortsnetzUebertragung(t), marker: JSON.stringify({ m: marker }), marker_befehl: '',
      ortsnetz_status: '202 angenommen · ' + new Date(Math.floor(t / 300000) * 300000 + 39000).toLocaleTimeString('de-DE'),
    });
    return v;
  }

  // ---- EventSource-Ersatz -------------------------------------------------------------------------------------
  let liste = null;
  const ladeListe = fetch('entitaeten.json').then(r => r.json()).then(l => { liste = l; });
  const eigene = {};   // in der Demo geänderte Einstellungen
  // Marker (pakete/marker.yaml): zwei Beispiele, Befehle n:/d:/r: wie auf dem ESP
  const marker = (() => {
    const t1 = Math.floor((heute0.getTime() - 9 * TAG + 15.5 * 3600e3) / 1000), t2 = Math.floor((heute0.getTime() - 2 * TAG + 10.25 * 3600e3) / 1000);
    const st = t => { const d = new Date(t * 1000); const s0 = stand.get(iso(new Date(d.getFullYear(), d.getMonth(), d.getDate()))) || jetztStand; return s0; };
    return [[t1, Math.round(st(t1).b * 1000 + 4200), Math.round(st(t1).e * 1000), 'Anreise Familie M.'], [t2, Math.round(st(t2).b * 1000 + 2900), Math.round(st(t2).e * 1000), 'Abreise Familie M.']];
  })();
  function markerBefehl(x) {
    const rest = x.slice(2);
    if (x[0] === 'n') { if (marker.length >= 20) marker.shift(); marker.push([Math.floor(Date.now() / 1000), Math.round(jetztStand.b * 1000), Math.round(jetztStand.e * 1000), rest.slice(0, 19) || 'Marker']); }
    else if (x[0] === 'd') { const i = marker.findIndex(m => String(m[0]) === rest); if (i >= 0) marker.splice(i, 1); }
    else if (x[0] === 'r') { const p = rest.indexOf(':'), m = marker.find(m => String(m[0]) === rest.slice(0, p)); if (m) m[3] = rest.slice(p + 1).slice(0, 19); }
  }

  function ereignis(x, v) {
    const k = snake(x.n), d = { id: x.d + '/' + x.n, name: x.n };
    if (k in eigene) v = eigene[k];
    if (x.d === 'switch') { const an = v === true || v === 'ON'; d.value = an; d.state = an ? 'ON' : 'OFF'; }
    else if (x.d === 'select') { d.option = x.o || []; d.value = v != null ? v : (x.o || [''])[0]; d.state = d.value; }
    else if (x.d === 'update') { d.value = '1.6.0'; d.state = 'NO UPDATE'; d.current_version = '1.6.0'; }
    else if (x.d === 'button') { d.value = ''; d.state = ''; }
    else if (x.d === 'sensor') { d.value = v == null ? null : v; d.state = v == null ? 'NA' : String(v); }
    else { d.value = v == null ? '' : v; d.state = d.value; }
    return d;
  }

  class DemoEventSource {
    constructor() {
      this.l = {}; this.readyState = 0; window.__demoES = this;
      ladeListe.then(() => {
        this.readyState = 1;
        if (this.onopen) this.onopen();
        this.senden(true);
        this.timer = setInterval(() => this.senden(false), 1000);
      });
    }
    addEventListener(t, f) { (this.l[t] = this.l[t] || []).push(f); }
    removeEventListener(t, f) { this.l[t] = (this.l[t] || []).filter(g => g !== f); }
    close() { clearInterval(this.timer); this.readyState = 2; }
    senden(alles) {
      const v = werte(), schnell = new Set(['leistung_gesamt', 'leistung_l1', 'leistung_l2', 'leistung_l3', 'spannung_l1', 'spannung_l2',
        'spannung_l3', 'netzfrequenz', 'bezug_gesamt', 'einspeisung_gesamt', 'bezug_heute', 'einspeisung_heute', 'pv_leistung', 'hausverbrauch',
        'leistung_geglaettet', 'uhrzeit', 'zaehler_status_details', 'laufzeit', 'pv_heute']);
      const zehn = Math.floor(Date.now() / 1000) % 10 === 0;
      for (const x of liste) {
        const k = snake(x.n);
        if (!alles && !schnell.has(k) && !zehn) continue;
        const d = ereignis(x, v[k]);
        (this.l.state || []).forEach(f => f({ data: JSON.stringify(d) }));
      }
      (this.l.ping || []).forEach(f => f({ data: '' }));
    }
  }
  window.EventSource = DemoEventSource;

  // ---- fetch-Ersatz: /tage.csv und Schalt-Anfragen ------------------------------------------------------------
  const echtFetch = window.fetch.bind(window);
  const zahl = x => x == null ? '' : x.toFixed(2).replace('.', ',');
  window.fetch = function (url, opt) {
    const u = String(url), meth = ((opt && opt.method) || 'GET').toUpperCase();
    if (u.startsWith('/tage.csv')) {
      const z = ['Datum;Bezug (kWh);Einspeisung (kWh);PV (kWh);Hinweis'].concat(tage.map(x => `${x.d};${zahl(x.b)};${zahl(x.e)};${zahl(x.p)};`));
      return Promise.resolve(new Response(z.join('\r\n') + '\r\n', { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } }));
    }
    if (u.startsWith('/') && meth === 'POST') {
      const [pfad, query] = u.split('?'), teile = pfad.split('/').filter(Boolean).map(decodeURIComponent);
      const name = teile[1], aktion = teile[2], q = new URLSearchParams(query || ''), k = snake(name || '');
      if (aktion === 'turn_on') eigene[k] = true;
      else if (aktion === 'turn_off') eigene[k] = false;
      else if (aktion === 'toggle') eigene[k] = !(eigene[k] != null ? eigene[k] : vorgaben[k]);
      else if (aktion === 'set' && k === 'marker_befehl') { markerBefehl(q.get('value') || ''); if (window.__demoES) window.__demoES.senden(true); }
      else if (aktion === 'set') { const w = q.get('value') != null ? q.get('value') : q.get('option'); eigene[k] = isNaN(+w) || w === '' || teile[0] !== 'number' ? w : +w; }
      else if (aktion === 'press' || aktion === 'install') hinweis('In der Demo passiert hier nichts – am echten Gerät würde „' + name + '“ jetzt ausgeführt.');
      return Promise.resolve(new Response('', { status: 200 }));
    }
    return echtFetch(url, opt);
  };

  // ---- Demo-Balken --------------------------------------------------------------------------------------------
  function hinweis(t) {
    const h = document.getElementById('demo-hinweis'); if (!h) return;
    h.textContent = t; h.hidden = false; clearTimeout(hinweis.t); hinweis.t = setTimeout(() => { h.hidden = true; }, 4000);
  }
  function balken() {
    const b = document.createElement('div');
    b.id = 'demo-balken';
    const vorschau = /\/dev\/?/.test(location.pathname);
    b.innerHTML = (vorschau ? '<b>Vorschau der Testversion</b> (Stand von dev) mit erfundenen Werten – kann Fehler enthalten. <a href="../">Zur Demo der aktuellen Version</a> · '
      : '<b>Demo</b> mit erfundenen Werten – so sieht das Dashboard auf dem ESP aus. Einstellungen wirken nur hier. ') +
      '<a href="https://github.com/2nice4u/esphome-stromzaehler">Zum Projekt auf GitHub</a><span id="demo-hinweis" hidden></span>';
    const st = document.createElement('style');
    st.textContent = '#demo-balken{position:sticky;top:0;z-index:50;background:#fef3c7;color:#713f12;font:13px/1.4 system-ui,sans-serif;padding:7px 12px;text-align:center;border-bottom:1px solid #f59e0b}' +
      '#demo-balken a{color:#92400e;font-weight:600}#demo-hinweis{display:block;margin-top:3px;font-weight:600}@media print{#demo-balken{display:none}}';
    document.head.appendChild(st);
    document.body.prepend(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(balken, 0)); else setTimeout(balken, 0);
})();
