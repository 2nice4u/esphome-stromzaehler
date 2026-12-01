// esphome-stromzaehler – Web-Dashboard für den ESPHome web_server (js_include)
// https://github.com/2nice4u/esphome-stromzaehler
// Läuft komplett offline vom ESP. Live-Daten per Server-Sent Events (/events),
// Einstellungen per REST (POST /<domain>/<name>/<aktion>).
(function () {
  'use strict';
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main); else main();

  // ---------- ESPHome-Standardansicht (/?esphome) ----------
  // Lädt die offizielle ESPHome-Oberfläche (Steuerung, Logs, OTA-Upload). Braucht Internet im Browser.
  function esphomeView() {
    document.title = 'Stromzähler – ESPHome';
    document.body.innerHTML =
      '<div style="font:14px system-ui,sans-serif;padding:8px 12px;background:#E6F1FB;color:#0C447C">' +
      '<a href="/" style="color:inherit;font-weight:600">← Zurück zum Dashboard</a></div><esp-app></esp-app>';
    const sc = document.createElement('script');
    sc.src = 'https://oi.esphome.io/v3/www.js';
    sc.onerror = () => document.body.insertAdjacentHTML('beforeend',
      '<p style="font:14px system-ui,sans-serif;padding:12px">ESPHome-Oberfläche konnte nicht geladen werden. ' +
      'Der Browser muss oi.esphome.io erreichen können (Internet, kein Werbeblocker/DNS-Filter).</p>');
    document.head.appendChild(sc);
  }

  function main() {
    if (/[?&]esphome\b/.test(location.search)) { esphomeView(); return; }

    // ---------- Einstellungen ----------
    const MAX_PHASE_W = 1500;      // Vollausschlag Phasen-Tacho
    const THR = [500, 2000];       // Farbstufen: blau < 500 W < orange < 2000 W < rot
    const FRESH_MS = 90000;        // Werte älter als 90 s gelten als veraltet (Karte blendet aus)

    // ---------- Symbole (inline, offline) ----------
    const ic = (p, s) => `<svg class="ic" width="${s || 18}" height="${s || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
    const P = {
      bolt: '<path d="M13 3L4 14h7l-1 7 9-11h-7z"/>',
      tower: '<path d="M8 21L11 3h2l3 18"/><path d="M5 7h14M6.5 11h11"/><path d="M9.3 14h5.4M8.7 17.5l5.5-3.5M15.3 17.5L9.8 14"/>',
      home: '<path d="M3 11l9-8 9 8"/><path d="M5 9.5V20h14V9.5"/><path d="M13 11l-2 3h2l-2 3"/>',
      solar: '<rect x="3" y="4" width="18" height="11" rx="1"/><path d="M3 9.5h18M9 4v11M15 4v11M12 15v4M8 20h8"/>',
      down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
      up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
      right: '<path d="M4 12h16M14 6l6 6-6 6"/>',
      left: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
      sine: '<path d="M2 12c1.5-5 3.5-5 5 0s3.5 5 5 0 3.5-5 5 0 3.5 5 5 0"/>',
      activity: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
      gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 14l4-4"/>',
      cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
      sum: '<path d="M18 16v2a1 1 0 0 1-1 1H6l6-7-6-7h11a1 1 0 0 1 1 1v2"/>',
      pin: '<path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
      batt: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2"/>',
      battc: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2M12 9l-2 3h3l-2 3"/>',
      cloud: '<path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8a4 4 0 0 1-.5 10H7"/><path d="M12 16v-5M9.5 13.5L12 11l2.5 2.5"/>',
      stat: '<path d="M4 19h16"/><path d="M7 15V9M12 16V5M17 14V8"/>',
      sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
      send: '<path d="M10 14L21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1L21 3"/>',
      flask: '<path d="M9 3h6M10 3v6L5 18a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
      meter: '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="8" y="6" width="8" height="4" rx="1"/><path d="M9 15h.01M12 15h.01M15 15h.01"/>',
      play: '<path d="M7 4v16l13-8z"/>',
      zin: '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6-6M7 10h6M10 7v6"/>',
      zout: '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6-6M7 10h6"/>',
      gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'
    };

    // ---------- Styles ----------
    const css = `
:root{--bg:#f6f6f4;--card:#fff;--bd:#e6e6e2;--ring:#e4e4df;--tile:#fafaf8;--inp:#fff;--t1:#1d1d1b;--t2:#6b6b66;--ne:rgba(0,0,0,.05);
--fl:#0ea5e9;--ph:#6366f1;--zs:#14b8a6;--hi:#0ea5e9;--on:#22c55e;--st:#f97316;--me:#64748b;
--bl:#378ADD;--gr:#1D9E75;--or:#BA7517;--rd:#E24B4A;--gy:#888780;--blt:#185FA5;--grt:#0F6E56;--ort:#854F0B;--rdt:#A32D2D}
@media(prefers-color-scheme:dark){:root{--bg:#121212;--card:#1c1c1c;--bd:#2a2a2a;--ring:#333;--tile:#222;--inp:#262626;--t1:#ededed;--t2:#9a9a9a;--ne:rgba(255,255,255,.07);
--fl:#38bdf8;--ph:#818cf8;--zs:#2dd4bf;--hi:#38bdf8;--on:#4ade80;--st:#fb923c;--me:#94a3b8;--blt:#85B7EB;--grt:#5DCAA5;--ort:#FAC775;--rdt:#F09595}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--t1);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1200px;margin:0 auto;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;align-items:start}
.top{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:2px 2px 0}
.top h1{font-size:19px;font-weight:600;margin:0;display:flex;align-items:center;gap:6px}
.top h1 .ic{color:var(--fl)}
.ver{font-size:11px;font-weight:500;color:var(--t2);border:1px solid var(--bd);border-radius:6px;padding:0 6px}
.st{font-size:13px;color:var(--t2);display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--gy);margin-right:5px}
.zm{display:inline-flex;align-items:center;gap:6px}
.zm button{width:30px;height:30px;border-radius:50%;border:1px solid var(--bd);background:var(--card);color:var(--t1);display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer}
.zm .zv{min-width:50px;text-align:center;font-size:12px;font-weight:600;padding:4px 8px;border-radius:999px;background:var(--ne);color:var(--t1);cursor:pointer;user-select:none}
.lnk{font-size:13px;color:var(--fl);text-decoration:none;border:1px solid var(--bd);border-radius:8px;padding:3px 10px;background:var(--card);display:inline-flex;align-items:center;gap:5px}
.c{background:var(--card);border:1px solid var(--bd);border-top:3px solid var(--acc);border-radius:12px;overflow:hidden}
.c[hidden]{display:none}
.h{display:flex;align-items:center;gap:8px;padding:10px 14px 2px;font-size:15px;font-weight:600}
.h .ic{color:var(--acc)}
.b{padding:8px 14px 14px}
.ic{display:inline-block;vertical-align:-3px;flex:none}
.mut{color:var(--t2)}
.sm{font-size:12px}
.g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.t{background:var(--tile);border:1px solid var(--bd);border-radius:9px;padding:8px 10px}
.tl{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--t2)}
.tv{font-size:21px;font-weight:600;margin-top:2px}
.tv small{font-size:12px;font-weight:400;color:var(--t2)}
.flow{display:flex;align-items:center;gap:6px;color:var(--t2)}
.flow .end{width:54px;text-align:center;font-size:12px}
.pw{font-size:34px;font-weight:600;text-align:center;margin:4px 0 0;transition:color .4s}
.fst{text-align:center;font-size:14px;display:flex;justify-content:center;align-items:center;gap:6px}
.phb{text-align:center;padding:6px 3px}
.phh{display:flex;justify-content:center;align-items:center;gap:5px;font-weight:600;font-size:15px}
.phv{font-size:13px;font-weight:600;white-space:nowrap}
.leg{display:flex;justify-content:center;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--t2);margin-top:8px}
.row{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--bd)}
.row:first-child{border-top:none}
.row .lb{flex:1 0 auto;display:flex;align-items:center;gap:7px;white-space:nowrap}
.row .lb .ic{color:var(--acc)}
.num{width:52px;text-align:right;font-variant-numeric:tabular-nums}
.bars{display:flex;gap:6px;height:124px;align-items:flex-end;margin-top:6px}
.bars>div{flex:1;display:flex;gap:2px;height:100%;min-width:0}
.bars .col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-width:0}
.bars .col span{font-size:10px;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums}
.bars i{display:block;width:100%;border-radius:3px 3px 0 0;min-height:1px}
.bl{display:flex;gap:6px;margin-top:3px}
.bl span{flex:1;text-align:center;font-size:11px;color:var(--t2)}
.pill{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:600}
.pill i{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
.pills{display:flex;flex-wrap:wrap;gap:6px}
.p-gr{background:rgba(29,158,117,.15);color:var(--grt)}.p-ye{background:rgba(186,117,23,.17);color:var(--ort)}
.p-rd{background:rgba(226,75,74,.15);color:var(--rdt)}.p-bl{background:rgba(55,138,221,.15);color:var(--blt)}
.p-ne{background:var(--ne);color:var(--t2)}
.sw{width:38px;height:22px;border-radius:11px;border:none;position:relative;cursor:pointer;background:var(--ring);flex:none;padding:0;transition:background .2s}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .2s}
.sw[aria-checked=true]{background:var(--on)}.sw[aria-checked=true]::after{left:19px}
.in{height:30px;border-radius:7px;border:1px solid var(--bd);background:var(--inp);color:var(--t1);padding:0 8px;font:inherit;font-size:13px;flex:0 1 190px;width:190px;min-width:110px}
select.in{padding-right:4px}
.btn{display:inline-flex;align-items:center;gap:6px;border-radius:999px;border:none;padding:6px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;background:rgba(249,115,22,.15);color:var(--st);white-space:nowrap;flex:none}
.fb{font-size:12px;color:var(--t2);min-height:18px}
.full{width:100%;flex:none;max-width:none}
details{margin-top:10px;border-top:1px solid var(--bd);padding-top:8px}
summary{cursor:pointer;font-size:13px;color:var(--t2)}
pre{font:11.5px/1.4 ui-monospace,Menlo,Consolas,monospace;background:var(--tile);border:1px solid var(--bd);border-radius:8px;padding:8px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-all;margin:8px 0}
.btn2{background:var(--ne);color:var(--t1)}
`;

    // ---------- Grundgerüst ----------
    const tile = (icon, color, label, id, unit) =>
      `<div class="t"><div class="tl"><span style="color:${color}">${ic(P[icon], 15)}</span>${label}</div><div class="tv"><span id="${id}">–</span> <small>${unit}</small></div></div>`;
    const card = (id, acc, icon, title, body) =>
      `<section class="c" id="${id}" style="--acc:var(${acc})" hidden><div class="h">${ic(P[icon], 18)}<span id="${id}_t">${title}</span></div><div class="b">${body}</div></section>`;

    const html = `
<div class="wrap">
 <div class="top">
  <h1>${ic(P.bolt, 22)} <span id="ttl">Stromzähler</span> <span class="ver" id="ver" hidden></span></h1>
  <span class="st"><span><span class="dot" id="cdot"></span><span id="ctxt">verbinde…</span></span>
   <span class="zm"><button id="zout" aria-label="Verkleinern" title="Verkleinern">${ic(P.zout, 17)}</button><span class="zv" id="zv" title="Antippen: zurück auf Automatisch">Auto</span><button id="zin" aria-label="Vergrößern" title="Vergrößern">${ic(P.zin, 17)}</button></span>
   <a class="lnk" href="/?esphome">${ic(P.gear, 15)} ESPHome</a></span>
 </div>
 ${card('c_flow', '--fl', 'bolt', 'Energiefluss', `
  <div class="flow"><div class="end">${ic(P.tower, 34)}<div>Netz</div></div>
   <svg viewBox="0 0 200 50" style="flex:1;height:50px" preserveAspectRatio="none">
    <g fill="none" stroke="var(--ring)" stroke-width="1.5"><path id="w0" d="M0 8 Q100 34 200 8"/><path id="w1" d="M0 16 Q100 42 200 16"/><path id="w2" d="M0 24 Q100 50 200 24"/></g><g id="dots"></g>
   </svg><div class="end">${ic(P.home, 34)}<div>Haus</div></div></div>
  <p class="pw" id="pw">–</p><div class="fst" id="fst"></div>`)}
 ${card('c_ph', '--ph', 'sine', 'Phasen', `
  <div class="g3" id="ph"></div>
  <div class="row" id="frow" style="justify-content:center;border-top:none;margin-top:4px"><span style="color:var(--ph)">${ic(P.activity, 16)}</span><span class="mut">Netzfrequenz</span><b id="freq">–</b></div>
  <div class="leg"><span><b style="color:var(--gr)">●</b> Einspeisung</span><span><b style="color:var(--bl)">●</b> &lt;${THR[0]} W</span><span><b style="color:var(--or)">●</b> &lt;${THR[1] / 1000} kW</span><span><b style="color:var(--rd)">●</b> &gt;${THR[1] / 1000} kW</span></div>
  <div class="leg" style="margin-top:3px">Spannung: <span><b style="color:var(--gr)">●</b> ±5 %</span><span><b style="color:var(--or)">●</b> ±10 %</span><span><b style="color:var(--rd)">●</b> darüber</span></div>`)}
 ${card('c_zs', '--zs', 'gauge', 'Zählerstände', `<div class="g2">
  ${tile('tower', 'var(--bl)', 'Bezug gesamt', 'v_bg', 'kWh')}
  ${tile('solar', 'var(--gr)', 'Einspeisung gesamt', 'v_eg', 'kWh')}
  ${tile('down', 'var(--bl)', 'Heute bezogen', 'v_bh', 'kWh')}
  ${tile('up', 'var(--gr)', 'Heute eingespeist', 'v_eh', 'kWh')}</div>`)}
 ${card('c_hist', '--hi', 'cal', 'Letzte 7 Tage', `
  <div class="sm mut" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px"><span><span style="color:var(--bl)">${ic(P.down, 14)}</span>Bezug <span style="color:var(--gr)">${ic(P.up, 14)}</span>Einspeisung</span><span>alle Angaben in kWh</span></div>
  <div class="bars" id="bars"></div><div class="bl" id="blab"></div>
  <div id="hsum"></div>`)}
 ${card('c_me', '--me', 'meter', 'Zähler', `
  <select class="in full" id="me_sel" aria-label="Zähler auswählen"></select>
  <div class="sm mut" id="me_stat" style="margin-top:8px">–</div>
  <div class="fb" id="me_fb"></div>
  <details id="me_det"><summary>Rohdaten des letzten Telegramms</summary>
   <pre id="me_raw">–</pre>
   <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
    <span class="sm mut">Für eine Rückmeldung (GitHub-Issue): kopieren und mitschicken.</span>
    <button class="btn btn2" id="me_copy">Kopieren</button></div>
  </details>`)}
 ${card('c_on', '--on', 'pin', 'Ortsnetz', `
  <div class="pills" id="on_amp"></div>
  <div style="margin-top:6px">
   <div class="row" id="on_r_empf"><span class="lb">${ic(P.battc, 16)}Speicherempfehlung</span><span id="on_empf"></span></div>
   <div class="row"><span class="lb">${ic(P.cloud, 16)}Status</span><span class="sm mut" id="on_stat" style="text-align:right">–</span></div>
  </div>
  <div id="on_stats"></div>`)}
 ${card('c_set', '--st', 'sliders', 'Ortsnetz-Einstellungen', `<div id="set"></div>
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
   <span class="fb" id="set_fb">Änderungen gelten sofort und bleiben gespeichert.</span>
   <button class="btn" id="b_now" hidden>${ic(P.play, 14)} Jetzt senden</button></div>`)}
</div>`;

    // ---------- Hilfsfunktionen ----------
    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const isNum = v => v != null && !isNaN(v);
    const num = (v, d) => !isNum(v) ? '–' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
    const watt = w => !isNum(w) ? '–' : (w < 0 ? '−' : '') + Math.abs(Math.round(w)).toLocaleString('de-DE') + ' W';
    const col = w => !isNum(w) ? 'var(--gy)' : w < 0 ? 'var(--gr)' : w < THR[0] ? 'var(--bl)' : w < THR[1] ? 'var(--or)' : 'var(--rd)';
    const ucol = u => !isNum(u) ? 'var(--gy)' : (u < 207 || u > 253) ? 'var(--rd)' : (u < 218.5 || u > 241.5) ? 'var(--or)' : 'var(--gr)';
    const snake = s => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };

    // ---------- Zustand ----------
    const S = {};        // Zahlenwerte je Schlüssel (snake_case des Namens)
    const T = {};        // Textwerte
    const E = {};        // Entitäten: {domain, url, options}
    const seen = {};     // Zeitpunkt des letzten Werts
    let hist = null;
    const fresh = k => isNum(S[k]) && Date.now() - (seen[k] || 0) < FRESH_MS;

    // Leistung: ab 1000 W in kW
    function pfmt(w) {
      if (!isNum(w)) return { v: '–', u: '' };
      const a = Math.abs(w), sg = w < 0 ? '−' : '';
      return a >= 1000 ? { v: sg + (a / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), u: 'kW' }
        : { v: sg + Math.round(a), u: 'W' };
    }
    // Tacho-Bogen (270°, unten offen)
    function tacho(w) {
      const cx = 45, cy = 45, R = 35, SW = 7, C = 2 * Math.PI * R, A = C * 0.75;
      const f = !isNum(w) ? 0 : Math.min(Math.abs(w) / MAX_PHASE_W, 1);
      const x = pfmt(w), n = x.v.length, fs = n > 5 ? 15 : n > 4 ? 17 : 19, c = col(w);
      return `<svg width="94" height="78" viewBox="0 3 90 75" style="max-width:100%;display:block;margin:0 auto">
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--ring)" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${A} ${C}" transform="rotate(135 ${cx} ${cy})"/>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c}" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${A * f} ${C}" transform="rotate(135 ${cx} ${cy})" style="transition:stroke-dasharray .6s"/>
<text x="${cx}" y="${cy + 5}" text-anchor="middle" style="font-weight:600;fill:${c};font-size:${fs}px">${x.v}</text>
<text x="${cx}" y="${cy + 20}" text-anchor="middle" style="fill:var(--t2);font-size:11px">${x.u}</text></svg>`;
    }
    const phaseW = i => fresh('leistung_l' + (i + 1)) ? S['leistung_l' + (i + 1)] : null;
    const phaseU = i => fresh('spannung_l' + (i + 1)) ? S['spannung_l' + (i + 1)] : null;
    const totalW = () => fresh('leistung_gesamt') ? S.leistung_gesamt : null;

    // ---------- Karten ----------
    function renderPower() {
      const w = totalW();
      show('c_flow', isNum(w) || [0, 1, 2].some(i => isNum(phaseW(i))));
      const pw = $('pw'), st = $('fst');
      pw.textContent = watt(w);
      pw.style.color = col(w);
      if (!isNum(w)) { st.textContent = ''; }
      else if (w < 0) { st.innerHTML = ic(P.left, 16) + ' Einspeisung · Haus → Netz'; st.style.color = 'var(--gr)'; }
      else if (w > 0) { st.innerHTML = ic(P.right, 16) + ' Bezug · Netz → Haus'; st.style.color = col(w); }
      else { st.textContent = 'Kein Fluss'; st.style.color = 'var(--t2)'; }
    }

    function renderPhases() {
      const any = [0, 1, 2].some(i => isNum(phaseW(i)) || isNum(phaseU(i)));
      show('c_ph', any);
      let h = '';
      for (let i = 0; i < 3; i++) {
        const u = phaseU(i), w = phaseW(i);
        h += `<div class="t phb"><div class="phh"><span style="color:var(--ph)">${ic(P.sine, 15)}</span>L${i + 1}${isNum(w) && w < 0 ? `<span style="color:var(--gr)" title="speist ein">${ic(P.solar, 15)}</span>` : ''}</div>
${tacho(w)}<div class="phv" style="color:${ucol(u)}">${ic(P.bolt, 13)} ${num(u, 1)} V</div></div>`;
      }
      $('ph').innerHTML = h;
      const f = fresh('netzfrequenz') ? S.netzfrequenz : null;
      $('frow').hidden = !isNum(f);
      $('freq').textContent = num(f, 2) + ' Hz';
      dots.forEach(d => d.c.setAttribute('fill', col(dotW(d.i))));
    }

    function renderTiles() {
      show('c_zs', isNum(S.bezug_gesamt) || isNum(S.einspeisung_gesamt));
      $('v_bg').textContent = num(S.bezug_gesamt, 1);
      $('v_eg').textContent = num(S.einspeisung_gesamt, 1);
      $('v_bh').textContent = num(S.bezug_heute, 2);
      $('v_eh').textContent = num(S.einspeisung_heute, 2);
    }

    function renderHistory() {
      show('c_hist', isNum(S.bezug_gesamt) || isNum(S.einspeisung_gesamt));
      const rows = [];
      if (hist && hist.t) for (let k = 0; k < 7; k++) if (hist.t[k]) rows.push({ ts: hist.t[k], i: hist.i[k], e: hist.e[k] });
      const asc = rows.slice().reverse();
      const max = Math.max(0.1, ...asc.map(r => Math.max(r.i || 0, r.e || 0)));
      const day = ts => { const d = new Date(ts * 1000); return { wd: WD[d.getDay()], s: WD[d.getDay()] + ' ' + String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' }; };
      const lab = v => !isNum(v) ? '' : num(v, v >= 10 ? 0 : 1);     // ab 10 kWh ohne Nachkommastelle (Platz)
      const bar = (v, c) => `<div class="col"><span style="color:${c}">${lab(v)}</span><i style="height:${(v || 0) / max * 80}%;background:${c}"></i></div>`;
      $('bars').innerHTML = asc.length
        ? asc.map(r => `<div title="${day(r.ts).s} · Bezug ${num(r.i, 2)} kWh · Einspeisung ${num(r.e, 2)} kWh">${bar(r.i, 'var(--bl)')}${bar(r.e, 'var(--gr)')}</div>`).join('')
        : '<p class="mut sm" style="margin:auto;text-align:center">Noch keine abgeschlossenen Tage – der erste Balken erscheint nach Mitternacht.</p>';
      $('blab').innerHTML = asc.map(r => `<span>${day(r.ts).wd}</span>`).join('');
      let si = 0, se = 0;
      rows.forEach(r => { si += r.i || 0; se += r.e || 0; });
      $('hsum').innerHTML = rows.length
        ? `<div class="row" style="font-weight:600;margin-top:6px;border-top:1px solid var(--bd)"><span class="lb"><span style="color:var(--hi)">${ic(P.sum, 16)}</span>Summe ${rows.length} ${rows.length === 1 ? 'Tag' : 'Tage'}</span><span class="num" style="color:var(--bl)">${num(si, 1)}</span><span class="num" style="color:var(--gr)">${num(se, 1)}</span></div>`
        : '';
    }


    // ---------- Zähler (nur Universal-Firmware) ----------
    let meSig = '';
    function renderMeter() {
      const has = !!(E.zaehler || E.zaehler_status);
      show('c_me', has);
      if (!has) return;
      const sel = $('me_sel');
      const opts = (E.zaehler && E.zaehler.options) || [];
      const sig = opts.join('|');
      if (sig !== meSig) {
        meSig = sig;
        // Gruppen: Automatisch / SML / D0 / andere
        const grp = { auto: [], sml: [], d0: [], andere: [] };
        opts.forEach(o => {
          if (/^Automatisch/.test(o)) grp.auto.push(o);
          else if (/^anderer/.test(o)) grp.andere.push(o);
          else if (/· SML$/.test(o)) grp.sml.push(o);
          else grp.d0.push(o);
        });
        const og = (label, list) => list.length ? `<optgroup label="${label}">${list.map(o => `<option value="${esc(o)}">${esc(o.replace(/ · SML$/, ''))}</option>`).join('')}</optgroup>` : '';
        sel.innerHTML = grp.auto.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('') +
          og('SML-Zähler', grp.sml) + og('D0-Zähler (Klartext)', grp.d0) + og('Sonstige', grp.andere);
        sel.hidden = !opts.length;
        sel.onchange = () => {
          const o = sel.value;
          act('zaehler', 'set', { option: o }, 'me_fb');
          // Modellname auch für ortsnetz-auslastung.de übernehmen
          if (E.ortsnetz_zaehlermodell && !/^(Automatisch|anderer)/.test(o))
            act('ortsnetz_zaehlermodell', 'set', { value: o.split(' · ')[0] }, 'me_fb');
        };
      }
      if (sel !== document.activeElement && T.zaehler != null && sel.value !== T.zaehler) sel.value = T.zaehler;
      $('me_stat').textContent = T.zaehler_status || '–';
      if (T.zaehler_rohdaten != null) $('me_raw').textContent = T.zaehler_rohdaten;
    }

    // ---------- Ortsnetz ----------
    const AMP = { 'grün': 'p-gr', 'gelb': 'p-ye', 'rot': 'p-rd' };
    function renderOrtsnetz() {
      const has = Object.keys(E).some(k => k.indexOf('ortsnetz_') === 0);
      show('c_on', has);
      show('c_set', has);
      if (!has) return;
      // Ampel: "gesamt grün · L1 grün · L2 gelb · L3 –"
      const amp = String(T.ortsnetz_ampel || '').split('·').map(s => s.trim()).filter(Boolean);
      let overall = '';
      $('on_amp').innerHTML = amp.length ? amp.map(p => {
        const m = p.match(/^(\S+)\s+(.*)$/); if (!m) return '';
        const name = m[1] === 'gesamt' ? 'Gesamt' : m[1], v = m[2];
        if (m[1] === 'gesamt') overall = v;
        return `<span class="pill ${AMP[v] || 'p-ne'}"><i></i>${esc(name)} ${esc(v)}</span>`;
      }).join('') : '<span class="pill p-ne"><i></i>Ampel noch ohne Rückmeldung</span>';
      $('c_on').style.setProperty('--acc', { 'grün': 'var(--on)', 'gelb': 'var(--or)', 'rot': 'var(--rd)' }[overall] || 'var(--gy)');
      $('c_on_t').textContent = overall ? 'Ortsnetz · gesamt ' + overall : 'Ortsnetz';
      const e = T.ortsnetz_speicherempfehlung;
      $('on_r_empf').hidden = !e;
      $('on_empf').innerHTML = e ? `<span class="pill ${{ laden: 'p-bl', entladen: 'p-ye' }[e] || 'p-ne'}">${esc(e)}</span>` : '';
      $('on_stat').textContent = T.ortsnetz_status || '–';
      // Statistik aus der letzten Übertragung (nur wenn "Statistik senden" an war)
      let j = null;
      try { j = JSON.parse(T.ortsnetz_letzte_uebertragung || 'null'); } catch (_) { j = null; }
      const rows = [];
      if (j) {
        ['l1', 'l2', 'l3'].forEach((p, i) => { if (isNum(j[p + '_v_min'])) rows.push(['Spannung L' + (i + 1) + ' (V)', j[p + '_v_min'], j[p + '_v_avg'], j[p + '_v_max'], 1]); });
        if (isNum(j.grid_frequency_hz_min)) rows.push(['Frequenz (Hz)', j.grid_frequency_hz_min, j.grid_frequency_hz_avg, j.grid_frequency_hz_max, 2]);
      }
      $('on_stats').innerHTML = rows.length ? `
<div style="display:flex;align-items:center;gap:7px;font-weight:600;margin:10px 0 2px"><span style="color:var(--on)">${ic(P.stat, 16)}</span>Letztes Sendeintervall</div>
<div class="row sm mut" style="border-top:none"><span class="lb"></span><span class="num">Min</span><span class="num">Mittel</span><span class="num">Max</span></div>
${rows.map(r => `<div class="row"><span class="lb">${r[0]}</span><span class="num">${num(r[1], r[4])}</span><span class="num" style="font-weight:600">${num(r[2], r[4])}</span><span class="num">${num(r[3], r[4])}</span></div>`).join('')}` : '';
      renderSettings();
    }

    // Einstellmaske: Zeilen werden einmal gebaut, danach nur Werte aktualisiert
    const SET = [
      ['ortsnetz_senden', 'switch', 'send', 'Senden'],
      ['ortsnetz_testmodus', 'switch', 'flask', 'Testmodus'],
      ['ortsnetz_statistik_senden', 'switch', 'stat', 'Statistik mitsenden'],
      ['ortsnetz_standort', 'text', 'pin', 'Standort'],
      ['ortsnetz_spannung_l1', 'select', 'sine', 'Spannung L1'],
      ['ortsnetz_spannung_l2', 'select', 'sine', 'Spannung L2'],
      ['ortsnetz_spannung_l3', 'select', 'sine', 'Spannung L3'],
      ['ortsnetz_netzfrequenz', 'select', 'activity', 'Netzfrequenz'],
      ['ortsnetz_netzleistung', 'select', 'tower', 'Netzleistung'],
      ['ortsnetz_akku_ladestand', 'select', 'batt', 'Akku-Ladestand'],
      ['ortsnetz_zaehlermodell', 'text', 'meter', 'Zählermodell']
    ];
    let setBuilt = '';
    function renderSettings() {
      const avail = SET.filter(s => E[s[0]]);
      const sig = avail.map(s => s[0] + ':' + ((E[s[0]].options || []).join('|'))).join(',');
      if (sig !== setBuilt) {               // neu bauen, wenn Einträge oder Auswahllisten sich ändern
        setBuilt = sig;
        $('set').innerHTML = avail.map(([k, typ, icon, label]) => {
          let ctl = '';
          if (typ === 'switch') ctl = `<button class="sw" role="switch" aria-checked="false" aria-label="${label}" data-k="${k}"></button>`;
          else if (typ === 'text') ctl = `<input class="in" type="text" data-k="${k}" aria-label="${label}" ${k === 'ortsnetz_standort' ? 'placeholder="52.479517, 11.201671"' : ''}>`;
          else ctl = `<select class="in" data-k="${k}" aria-label="${label}">${(E[k].options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
          return `<div class="row"><span class="lb">${ic(P[icon], 16)}${label}</span>${ctl}</div>`;
        }).join('');
        $('set').querySelectorAll('.sw').forEach(b => b.onclick = () =>
          act(b.dataset.k, b.getAttribute('aria-checked') === 'true' ? 'turn_off' : 'turn_on'));
        $('set').querySelectorAll('input').forEach(el => {
          el.onchange = () => act(el.dataset.k, 'set', { value: el.value });
          el.onkeydown = ev => { if (ev.key === 'Enter') el.blur(); };
        });
        $('set').querySelectorAll('select').forEach(el => el.onchange = () => act(el.dataset.k, 'set', { option: el.value }));
        $('b_now').hidden = !E.ortsnetz_jetzt_senden;
      }
      $('set').querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k;
        if (el === document.activeElement) return;   // nicht überschreiben, während man tippt/auswählt
        if (el.classList.contains('sw')) el.setAttribute('aria-checked', T[k] === true || T[k] === 'ON' ? 'true' : 'false');
        else if (T[k] != null && el.value !== T[k]) el.value = T[k];
      });
    }

    // Aktion an den ESP senden
    async function act(k, action, params, fbId) {
      const e = E[k]; if (!e) return;
      const fb = $(fbId || 'set_fb');
      // Leerzeichen als %20 (nicht "+"), damit Auswahl-Optionen wie "Leistung gesamt" exakt ankommen
      const q = params ? '?' + Object.keys(params).map(p => p + '=' + encodeURIComponent(params[p])).join('&') : '';
      try {
        const r = await fetch(e.url + '/' + action + q, { method: 'POST' });
        if (!r.ok) throw new Error(r.status === 401 ? 'kein Zugriff (Passwort?)' : 'HTTP ' + r.status);
        fb.textContent = '✓ gespeichert · ' + new Date().toLocaleTimeString('de-DE');
        fb.style.color = 'var(--gr)';
      } catch (err) {
        fb.textContent = 'Fehler: ' + err.message;
        fb.style.color = 'var(--rd)';
      }
    }

    // ---------- Aufbau ----------
    const stEl = document.createElement('style');
    stEl.textContent = css;
    document.head.appendChild(stEl);
    let vp = document.querySelector('meta[name=viewport]');
    if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width,initial-scale=1'; document.head.appendChild(vp); }
    document.title = 'Stromzähler';
    document.body.innerHTML = html;
    $('b_now').onclick = () => act('ortsnetz_jetzt_senden', 'press');
    $('me_copy').onclick = async () => {
      const txt = [T.zaehler, T.zaehler_status, T.zaehler_rohdaten].filter(Boolean).join('\n');
      let ok = false;
      try { await navigator.clipboard.writeText(txt); ok = true; } catch (_) {
        // ohne HTTPS gibt es keine Zwischenablage-API: Text markieren und klassisch kopieren
        const r = document.createRange(); r.selectNodeContents($('me_raw'));
        const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
        try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      }
      $('me_fb').textContent = ok ? '✓ kopiert' : 'Markiert – mit Strg+C kopieren';
      $('me_fb').style.color = ok ? 'var(--gr)' : 'var(--t2)';
    };

    // ---------- Zoom (Lupe) ----------
    // Auto = Stufe nach Bildschirmbreite; manuelle Einstellung wird pro Gerät im Browser gespeichert.
    const ZKEY = 'stromzaehlerZoom';
    let zman = 0;
    try { zman = parseFloat(localStorage.getItem(ZKEY)) || 0; } catch (_) { zman = 0; }
    const zauto = () => { const w = window.innerWidth; return w < 1000 ? 1 : w < 1500 ? 1.25 : w < 2200 ? 1.5 : 1.8; };
    function zapply() {
      const f = zman || zauto();
      document.querySelector('.wrap').style.zoom = f;
      $('zv').textContent = zman ? Math.round(zman * 100) + ' %' : 'Auto';
      $('zv').title = zman ? 'Antippen: zurück auf Automatisch' : 'Automatisch: ' + Math.round(f * 100) + ' %';
    }
    function zset(v) {
      zman = v;
      try { if (v) localStorage.setItem(ZKEY, String(v)); else localStorage.removeItem(ZKEY); } catch (_) { /* privat */ }
      zapply();
    }
    const zstep = d => zset(Math.min(2, Math.max(0.7, Math.round(((zman || zauto()) + d) * 10) / 10)));
    $('zin').onclick = () => zstep(0.1);
    $('zout').onclick = () => zstep(-0.1);
    $('zv').onclick = () => zset(0);
    window.addEventListener('resize', () => { if (!zman) zapply(); });
    zapply();

    // ---------- Animation Energiefluss (ein Draht je Phase) ----------
    const wires = [0, 1, 2].map(i => $('w' + i));
    const LEN = wires.map(p => p.getTotalLength());
    const N = 4, dots = [], off = [0, 0, 0];
    wires.forEach((p, i) => {
      for (let k = 0; k < N; k++) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('r', '3');
        c.setAttribute('opacity', '0');
        $('dots').appendChild(c);
        dots.push({ c, i, k });
      }
    });
    // Ohne Werte je Phase bekommt jeder Draht ein Drittel der Gesamtleistung
    function dotW(i) { let w = phaseW(i); if (!isNum(w) && isNum(totalW())) w = totalW() / 3; return w; }
    let last = performance.now();
    function tick(t) {
      const dt = Math.min((t - last) / 1000, 0.1);
      last = t;
      const sp = [0, 1, 2].map(i => {
        const w = dotW(i);
        if (!isNum(w) || Math.abs(w) < 1) return 0;
        return (20 + Math.min(Math.abs(w), MAX_PHASE_W) / MAX_PHASE_W * 120) * (w > 0 ? 1 : -1);
      });
      for (let i = 0; i < 3; i++) off[i] = ((off[i] + sp[i] * dt) % LEN[i] + LEN[i]) % LEN[i];
      dots.forEach(d => {
        const s = (d.k * LEN[d.i] / N + off[d.i]) % LEN[d.i];
        const p = wires[d.i].getPointAtLength(s);
        d.c.setAttribute('cx', p.x);
        d.c.setAttribute('cy', p.y);
        d.c.setAttribute('opacity', sp[d.i] === 0 ? '0' : '1');
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    // ---------- Live-Daten ----------
    let pend = false;
    function render() { renderPower(); renderPhases(); renderTiles(); renderHistory(); renderMeter(); renderOrtsnetz(); }
    function schedule() {
      if (pend) return;
      pend = true;
      requestAnimationFrame(() => { pend = false; render(); });
    }

    // id: "sensor/Bezug gesamt" (ab ESPHome 2025) oder "sensor-bezug_gesamt" (älter)
    function entityOf(d) {
      const id = String(d.id || '');
      let domain, rest, url;
      if (id.indexOf('/') > 0) {
        const parts = id.split('/');
        domain = parts[0]; rest = parts[parts.length - 1];
        url = '/' + parts.map(encodeURIComponent).join('/');
      } else {
        const m = id.match(/^([a-z_]+)-(.*)$/);
        domain = m ? m[1] : ''; rest = m ? m[2] : id;
        url = m ? '/' + m[1] + '/' + m[2] : null;
      }
      return { key: snake(d.name || rest), domain, url };
    }

    function onState(e) {
      let d;
      try { d = JSON.parse(e.data); } catch (_) { return; }
      const en = entityOf(d), k = en.key;
      if (!k) return;
      const ent = E[k] || (E[k] = { domain: en.domain, url: en.url, options: null });
      if (Array.isArray(d.option)) ent.options = d.option;
      seen[k] = Date.now();
      if (k === 'projektversion') { const v = d.value != null ? d.value : d.state; $('ver').textContent = v ? 'v' + v : ''; $('ver').hidden = !v; return; }
      if (k === 'verlauf_7_tage') { try { hist = JSON.parse(d.value != null ? d.value : d.state); } catch (_) { hist = null; } schedule(); return; }
      if (en.domain === 'sensor') { const v = typeof d.value === 'number' ? d.value : parseFloat(d.value); S[k] = isNaN(v) ? null : v; }
      else if (en.domain === 'switch') T[k] = d.value === true || d.state === 'ON';
      else T[k] = d.value != null ? d.value : d.state;
      schedule();
    }

    let lastMsg = 0;
    function connect() {
      const es = new EventSource('/events');
      es.addEventListener('state', e => { lastMsg = Date.now(); onState(e); });
      es.addEventListener('ping', () => { lastMsg = Date.now(); });
      es.onopen = () => { lastMsg = Date.now(); };
      es.onerror = () => { $('cdot').style.background = 'var(--rd)'; $('ctxt').textContent = 'getrennt – verbinde neu…'; };
    }
    setInterval(() => {
      const ok = Date.now() - lastMsg < 30000;
      $('cdot').style.background = ok ? 'var(--gr)' : 'var(--rd)';
      if (ok) $('ctxt').textContent = 'live · ' + new Date(lastMsg).toLocaleTimeString('de-DE');
      schedule();                     // veraltete Werte ausblenden, auch wenn nichts mehr kommt
    }, 1000);

    render();
    connect();
  }
})();
