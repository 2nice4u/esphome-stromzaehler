// esphome-stromzaehler – Web-Dashboard für den ESPHome web_server (js_include)
// https://github.com/2nice4u/esphome-stromzaehler
// Läuft komplett offline vom ESP. Live-Daten per Server-Sent Events (/events),
// Einstellungen per REST (POST /<domain>/<name>/<aktion>).
(function () {
  'use strict';

  // ---------- Tab-Icon: Tacho mit Blitz (wie die Phasen-Kacheln) ----------
  const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0f172a"/>' +
    '<path d="M17 47A20 20 0 1 1 47 47" fill="none" stroke="#334155" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M17 47A20 20 0 0 1 40 13.5" fill="none" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M34 19L24 35h8l-2 11 11-17h-8z" fill="#fbbf24"/></svg>';
  function favicon() {
    document.querySelectorAll('link[rel~=icon]').forEach(l => l.remove());
    const l = document.createElement('link');
    l.rel = 'icon'; l.type = 'image/svg+xml';
    l.href = 'data:image/svg+xml,' + encodeURIComponent(FAVICON);
    document.head.appendChild(l);
  }

  // ---------- ESPHome-Standardansicht (/?esphome) ----------
  // Lädt die offizielle ESPHome-Oberfläche (Steuerung, Logs, OTA-Upload). Braucht Internet im Browser.
  function esphomeView() {
    document.title = 'Stromzähler – ESPHome';
    favicon();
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
      map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
      target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
      batt: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2"/>',
      battc: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2M12 9l-2 3h3l-2 3"/>',
      radio: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/>',
      cloud: '<path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8a4 4 0 0 1-.5 10H7"/><path d="M12 16v-5M9.5 13.5L12 11l2.5 2.5"/>',
      stat: '<path d="M4 19h16"/><path d="M7 15V9M12 16V5M17 14V8"/>',
      sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
      send: '<path d="M10 14L21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1L21 3"/>',
      flask: '<path d="M9 3h6M10 3v6L5 18a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
      meter: '<rect x="5" y="3" width="14" height="18" rx="2"/><rect x="8" y="6" width="8" height="4" rx="1"/><path d="M9 15h.01M12 15h.01M15 15h.01"/>',
      play: '<path d="M7 4v16l13-8z"/>',
      zin: '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6-6M7 10h6M10 7v6"/>',
      zout: '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6-6M7 10h6"/>',
      ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
      wifi: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.3a5 5 0 0 1 7 0"/><circle cx="12" cy="20" r="1"/>',
      lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
      eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
      moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
      auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
      thermo: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 10v6"/>',
      drop: '<path d="M12 3s-6 6.5-6 11a6 6 0 0 0 12 0c0-4.5-6-11-6-11z"/>',
      dew: '<path d="M12 3s-5 5.5-5 9.5a5 5 0 0 0 10 0C17 8.5 12 3 12 3z"/><path d="M9.5 13a2.5 2.5 0 0 0 2.5 2.5"/>',
      chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      euro: '<path d="M17.5 7A6.5 6.5 0 1 0 17.5 17"/><path d="M4 10.5h9M4 13.5h9"/>',
      dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
      trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'
    };

    // ---------- Styles ----------
    // Dunkle Farben: bei Systemeinstellung "dunkel" (außer Knopf steht auf Hell) oder per Knopf "Dunkel"
    const DUNKEL_VARS = `--bg:#0f1115;--card:#181b21;--bd:#262a33;--ring:#2b303a;--tile:#1f232b;--inp:#181b21;--inbd:initial;--inbdh:initial;--infc:initial;--insh:initial;--inapp:initial;--inchev:initial;--inpr:initial;--t1:#eceef2;--t2:#9aa1af;--ne:rgba(255,255,255,.07);
--ampbg:linear-gradient(180deg,#2a2f38,#20242c);--ampsh:0 1px 2px rgba(0,0,0,.4);
--pv:#facc15;--pvp-bg:rgba(250,204,21,.16);--pvp-t:#FAC775;--pvp-bd:rgba(250,204,21,.35);--pvb-g:linear-gradient(90deg,#854F0B,#993C1D);--hs:#94a3b8;--fl:#38bdf8;--ph:#818cf8;--zs:#2dd4bf;--hi:#38bdf8;--on:#4ade80;--st:#fb923c;--me:#94a3b8;--blt:#85B7EB;--grt:#5DCAA5;--ort:#FAC775;--rdt:#F09595`;
    const DUNKEL = `:root{color-scheme:light dark}:root[data-theme=hell]{color-scheme:light}:root[data-theme=dunkel]{color-scheme:dark}
@media(prefers-color-scheme:dark){:root:not([data-theme=hell]){${DUNKEL_VARS}}}
:root[data-theme=dunkel]{${DUNKEL_VARS}}`;
    const css = `
:root{--bg:#f4f5f7;--card:#fff;--bd:#e7e8ec;--ring:#e3e5ea;--tile:#f7f8fa;--inp:#fff;--inbd:#b4b9c4;--inbdh:#9aa1af;--infc:var(--bl);--insh:inset 0 1px 2px rgba(0,0,0,.06);--inapp:auto;--inchev:none;--inpr:4px;--t1:#16181d;--t2:#6b7080;--ne:rgba(0,0,0,.05);
--ampbg:linear-gradient(180deg,#fff,#eef0f4);--ampsh:0 1px 3px rgba(16,24,40,.12);
--pv:#d49b00;--pvp-bg:#FAEEDA;--pvp-t:#633806;--pvp-bd:transparent;--pvb-g:linear-gradient(90deg,#FAEEDA,#F5C4B3);--hs:#64748b;--fl:#0ea5e9;--ph:#6366f1;--zs:#14b8a6;--hi:#0ea5e9;--on:#22c55e;--st:#f97316;--me:#64748b;
--bl:#3b82f6;--gr:#10b981;--or:#f59e0b;--rd:#ef4444;--gy:#9aa1af;--blt:#185FA5;--grt:#0F6E56;--ort:#854F0B;--rdt:#A32D2D}
${DUNKEL}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--t1);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1200px;margin:0 auto;padding:12px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
.spalte{display:flex;flex-direction:column;gap:12px;min-width:0}.spalte[hidden]{display:none}
.wrap.eins .spalte{grid-column:1/-1}
.top{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:8px 12px;
background:var(--card);border:1px solid var(--bd);border-radius:12px;position:sticky;top:6px;z-index:5}
.top h1{font-size:19px;font-weight:600;margin:0;display:flex;align-items:center;gap:6px}
.top h1 .ic{color:var(--fl)}
.ver{font-size:11px;font-weight:500;color:var(--t2);border:1px solid var(--bd);border-radius:6px;padding:0 6px}
.lkchip{display:inline-flex;align-items:center;gap:5px;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px;color:var(--bl);background:color-mix(in srgb,var(--bl) 14%,transparent);vertical-align:middle;white-space:nowrap}.lkchip[hidden]{display:none}
.st{font-size:13px;color:var(--t2);display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--gy);margin-right:5px}
.zm{display:inline-flex;align-items:center;gap:6px}
.grp{display:inline-flex;align-items:center;gap:12px;height:30px;padding:0 12px;border-radius:999px;background:var(--ne);font-size:12px;color:var(--t1);white-space:nowrap}
.grp>span{display:inline-flex;align-items:center}.grp>span[hidden]{display:none}.grp .dot{width:8px;height:8px}
.grpw{display:inline-flex}@media(max-width:700px){.grpw{flex-basis:100%}}
.mqst{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;font-size:13px;margin-bottom:6px;color:var(--t1);background:color-mix(in srgb,var(--mqc,var(--gy)) 13%,transparent)}
@media(max-width:700px){.mqst{flex-direction:column;align-items:flex-start;gap:2px}}
.mqst b{color:var(--mqc,var(--t2));white-space:nowrap}
.zm button{width:30px;height:30px;border-radius:50%;border:1px solid var(--bd);background:var(--card);color:var(--t1);display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer}
.zm .zv{min-width:50px;text-align:center;font-size:12px;font-weight:600;padding:4px 8px;border-radius:999px;background:var(--ne);color:var(--t1);cursor:pointer;user-select:none}
.thm{height:30px;border-radius:999px;border:1px solid var(--bd);background:var(--card);color:var(--t1);display:inline-flex;align-items:center;gap:5px;padding:0 10px;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.lnk{font-size:13px;color:var(--fl);text-decoration:none;border:1px solid var(--bd);border-radius:8px;padding:3px 10px;background:var(--card);display:inline-flex;align-items:center;gap:5px}
.c{background:var(--card);border:1px solid var(--bd);border-left:4px solid var(--acc);border-radius:12px;overflow:hidden}
.c[hidden]{display:none}
.h{display:flex;align-items:center;gap:8px;padding:10px 14px 9px;font-size:15px;font-weight:600;background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 14%,var(--card)),var(--card) 70%);border-bottom:1px solid color-mix(in srgb,var(--acc) 18%,var(--bd))}
.h .ic{color:var(--acc)}
.b{padding:12px 14px 14px}
.ic{display:inline-block;vertical-align:-3px;flex:none}
.mut{color:var(--t2)}
.sm{font-size:12px}
.g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.t.kl_t{padding:0;overflow:hidden}.t.kl_t{border-left:4px solid var(--c)}.kl_t .kh{padding:8px 10px 6px;text-align:center;background:linear-gradient(90deg,color-mix(in srgb,var(--c) 16%,var(--tile)),var(--tile) 85%)}.kl_t .tl{justify-content:center}.kl_t .tv{white-space:nowrap;font-size:clamp(17px,4.4vw,21px)}
.kl_mm{display:grid;grid-template-columns:auto auto auto;justify-content:center;gap:2px 8px;padding:6px 10px 8px;font-size:12px;min-height:34px}.kl_mm b{font-weight:600;white-space:nowrap}
.t{background:var(--tile);border:1px solid var(--bd);border-radius:9px;padding:8px 10px}
.tl{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--t2)}
.tv{font-size:21px;font-weight:600;margin-top:2px}
.tv small{font-size:12px;font-weight:400;color:var(--t2)}
.flow{display:flex;align-items:center;gap:6px;color:var(--t2)}
.flow .end{width:54px;text-align:center;font-size:12px}
.pw{font-size:34px;font-weight:600;text-align:center;margin:4px 0 0}
.fst{text-align:center;font-size:14px;display:flex;justify-content:center;align-items:center;gap:6px}
.phb{background:linear-gradient(90deg,color-mix(in srgb,var(--c,var(--ph)) 14%,var(--tile)),var(--tile) 80%);border:1px solid var(--bd);border-left:4px solid var(--c,var(--ph));border-radius:12px;padding:8px 4px 10px;text-align:center}
.phh{display:flex;justify-content:center;align-items:center;gap:5px;font-weight:650;font-size:15px;letter-spacing:.3px}
.upill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(var(--kc,3),minmax(0,1fr));gap:12px}
@media(max-width:700px){.wrap{grid-template-columns:minmax(0,1fr)}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important}#k_p{order:1}#k_sol{order:2}#k_hv{order:3}#k_f{order:4}#k_i{order:5}#k_bg{order:6}#k_e{order:7}#k_eg{order:8}}
.kpi{background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 14%,var(--card)),var(--card) 70%);border:1px solid var(--bd);border-left:4px solid var(--acc);border-radius:12px;padding:10px 14px}
.kpi[hidden],.kpis[hidden]{display:none}
.kl{font-size:12px;color:var(--t2)}
.kv{font-size:32px;white-space:nowrap;font-weight:650;line-height:1.25;font-variant-numeric:tabular-nums}
.kv small{font-size:14px;font-weight:400;color:var(--t2)}
.ks:empty{display:none}

.kpi.pk{display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:center;column-gap:8px}.kpi.pk .kv{min-width:6.3ch}.kpi.pk .pkt{min-width:0;justify-self:end;max-width:100%}.kpi.pk .pkt svg{max-width:100%;height:auto}.kpi.pk .pkt{grid-column:2;grid-row:1/3;color:var(--acc);transition:color .4s}.pins{display:inline-grid;grid-template-columns:auto auto;gap:2px 8px;text-align:left;font-size:13px}.pins b{white-space:nowrap}
.pkt svg,.pkt span{display:block}#k_ps3 svg{max-width:236px;width:100%;height:auto}
@media(max-width:700px){.kv{font-size:clamp(19px,6vw,25px)}.kv small{font-size:12px}.kpi.pk{grid-template-columns:1fr}.kpi.pk .pkt{grid-column:1;grid-row:auto;margin-top:4px;justify-self:start}.kpi.pk .pkt svg{width:100%;height:auto;max-width:150px}.kpi.pk #k_ps3 svg{max-width:none}}
.ks{font-size:12px;color:var(--t2);min-height:17px}
.kpi .klr{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 6px}.kpi .klr .kl{white-space:nowrap}
.pvp{background:var(--pvp-bg);color:var(--pvp-t);border:1px solid var(--pvp-bd);border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.pvsp{border-top:1px solid var(--bd);margin-top:6px;padding-top:6px}
.pvsp .ln{display:flex;justify-content:space-between;align-items:baseline;gap:6px;font-size:12px;font-variant-numeric:tabular-nums}
.pvsp .ln .g{color:var(--t2)}.pvsp .ln>span:first-child{white-space:nowrap}
@media(max-width:700px){.pvsp .ln{flex-wrap:wrap;gap:0 6px}.pvp{font-size:11px;padding:1px 7px}}
.pvsp .trk{height:5px;border-radius:3px;background:var(--ne);margin:3px 0 7px;overflow:hidden}
.pvsp .trk:last-child{margin-bottom:1px}
.pvsp .trk>div{height:100%;border-radius:3px}
.zr{display:flex;justify-content:space-between;align-items:center;padding:5px 0}
.zr+.zr{border-top:1px solid var(--bd)}
.zr b{font-weight:600;font-variant-numeric:tabular-nums}
.amps{display:grid;grid-template-columns:repeat(4,1fr);text-align:center;align-items:end;margin:2px 0 4px}
.amp{display:inline-block;border:1px solid var(--bd);border-radius:14px;padding:4px 6px;background:var(--ampbg);box-shadow:var(--ampsh)}
.amp i{display:block;width:12px;height:12px;margin:3px auto;border-radius:50%;border:2px solid;box-sizing:border-box}
.amp.big{padding:5px 7px}.amp.big i{width:15px;height:15px;margin:4px auto}
.al{margin-top:4px;font-size:13px}
.olink{margin-left:auto;font-size:12px;font-weight:500;color:var(--fl);text-decoration:none;border:1px solid var(--bd);border-radius:999px;padding:2px 9px;white-space:nowrap}
.c.full{grid-column:1/-1}
.tog{white-space:nowrap}@media(max-width:520px){#set_teile{display:none}}
#c_st.zu>.b{display:none}#c_set>.b{padding:0}#c_set>.h{padding-bottom:10px}#set_body{padding:0 14px 14px}
.ksub{margin-left:auto;font-size:12px;font-weight:400;color:var(--t2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.ksub+.tog{margin-left:10px}@media(max-width:560px){.ksub{display:none}.ksub+.tog{margin-left:auto}}
.tog{margin-left:auto;font:inherit;font-size:13px;font-weight:400;border:1px solid var(--bd);border-radius:8px;padding:3px 12px;background:var(--card);color:var(--t1);cursor:pointer}
.sgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:start}.sgrid.eins{grid-template-columns:minmax(0,1fr)}
.scol{display:flex;flex-direction:column;gap:10px;min-width:0}.scol[hidden]{display:none}
@media(max-width:760px){.sgrid{grid-template-columns:minmax(0,1fr)}.scol{display:contents}#sub_me{order:1}#sub_ta{order:2}#sub_on{order:2}#sub_mq{order:3}#sub_pv{order:3}#sub_wl{order:3}#sub_zg{order:3}#sub_dg{order:5}}
.sub{background:var(--tile);border:1px solid var(--bd);border-radius:12px;padding:10px 12px}
.sub[hidden]{display:none}
.subh{display:flex;align-items:center;gap:7px;font-weight:650;margin-bottom:6px}
.leg{display:flex;justify-content:center;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--t2);margin-top:8px}
.row{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--bd)}
.row:first-child{border-top:none}
.row .lb{flex:1 0 auto;display:flex;align-items:center;gap:7px;white-space:nowrap}
.row .lb .ic{color:var(--acc)}
.sub .row .lb .ic{color:var(--sacc)}
.num{width:52px;text-align:right;font-variant-numeric:tabular-nums}
.bars{display:flex;gap:6px;height:124px;align-items:flex-end;margin-top:6px}
.spg{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.spk{position:relative;overflow:hidden;border-radius:10px;padding:8px 11px;background:var(--tile);border:1px solid transparent}
.spk>i{position:absolute;left:0;top:0;bottom:0;background:color-mix(in srgb,var(--c) 30%,var(--tile))}
.spk.g{border-color:color-mix(in srgb,var(--c) 55%,transparent)}.spk.g>i{background:color-mix(in srgb,var(--c) 14%,var(--tile))}
.spk>div{position:relative}.spk .sv{font-size:21px;font-weight:600;font-variant-numeric:tabular-nums}.spk.g .sv{font-size:15px}
.spk .sl{font-size:12px;color:var(--c)}.spk .sz{font-size:11px;color:var(--t2)}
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
.in{height:30px;border-radius:7px;border:1.5px solid var(--inbd,color-mix(in srgb,var(--sacc,var(--bl)) 45%,var(--bd)));background-color:var(--inp);color:var(--t1);padding:0 8px;font:inherit;font-size:13px;flex:0 1 190px;width:190px;min-width:110px;box-shadow:var(--insh,0 1px 2px rgba(0,0,0,.05));transition:border-color .12s,box-shadow .12s}
.in:hover{border-color:var(--inbdh,var(--sacc,var(--bl)))}
.in:focus{outline:none;border-color:var(--infc,var(--sacc,var(--bl)));box-shadow:0 0 0 3px color-mix(in srgb,var(--infc,var(--sacc,var(--bl))) 25%,transparent)}
#me_typ optgroup{color:var(--bl);font-weight:700}#me_typ option{color:var(--t1);font-weight:400}select.in{padding-right:var(--inpr,26px);appearance:var(--inapp,none);-webkit-appearance:var(--inapp,none);background-image:var(--inchev,url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239aa1af' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"));background-repeat:no-repeat;background-position:right 8px center}
.btn{display:inline-flex;align-items:center;gap:6px;border-radius:999px;border:none;padding:6px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;background:rgba(249,115,22,.15);color:var(--st);white-space:nowrap;flex:none}
.fb{font-size:12px;color:var(--t2);min-height:18px}
.full{width:100%;flex:none;max-width:none}
.fq{display:inline-block;padding:0 7px;border-radius:999px;font-weight:600;color:var(--fq);background:color-mix(in srgb,var(--fq) 14%,transparent)}
.hint{font-size:12px;color:var(--t2);padding:0 0 8px 23px;margin-top:-2px}
.dgk{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:2px 0 8px}
.dgk>div{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:6px 8px;min-width:0}
.dgk b{display:block;font-size:17px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dgk span{font-size:11px;color:var(--t2);white-space:nowrap}
@media(max-width:700px){.dgk{grid-template-columns:repeat(2,minmax(0,1fr))}}
.spark{display:inline-block;vertical-align:middle;margin-right:6px}
.spark polyline{fill:none;stroke:var(--sacc);stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.dgev{max-height:260px;overflow:auto;margin-top:4px;border-top:1px solid var(--bd)}
.dgev>div{display:grid;grid-template-columns:auto 1fr;gap:2px 8px;align-items:baseline;padding:5px 0;border-bottom:1px solid var(--bd);font-size:13px}
.dgev i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.dgev .zt{font-variant-numeric:tabular-nums;color:var(--t2);font-size:12px;white-space:nowrap}
.dgev .alt{opacity:.6}
.inw{display:flex;gap:6px;flex:0 1 230px;min-width:150px}.inw .in{flex:1;width:auto;min-width:0}
.mapbtn{width:32px;height:30px;flex:none;border-radius:7px;border:1px solid var(--bd);background:var(--inp);color:var(--st);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.ov{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:1000;display:flex;align-items:center;justify-content:center;padding:12px}
.ovc{background:var(--card);color:var(--t1);border-radius:12px;width:min(780px,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden;border-top:3px solid var(--st)}
.ovh{display:flex;align-items:center;gap:8px;padding:10px 14px;font-weight:600;font-size:15px}
.ovs{display:flex;gap:6px;padding:0 14px 8px}.ovs .in{flex:1;width:auto;max-width:none}
#ov_map{height:min(58vh,520px);background:var(--tile)}
.ovres{padding:0 14px;max-height:130px;overflow:auto;font-size:13px}
.ovres button{display:block;width:100%;text-align:left;border:none;border-top:1px solid var(--bd);background:none;color:var(--t1);padding:6px 2px;cursor:pointer;font:inherit}
.ovf{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;border-top:1px solid var(--bd)}
.btn:disabled{opacity:.45;cursor:default}
details{margin-top:10px;border-top:1px solid var(--bd);padding-top:8px}
summary{cursor:pointer;font-size:13px;color:var(--t2)}
pre{font:11.5px/1.4 ui-monospace,Menlo,Consolas,monospace;background:var(--tile);border:1px solid var(--bd);border-radius:8px;padding:8px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-all;margin:8px 0}
[hidden]{display:none!important}
.btnrot{background:var(--rd);color:#fff}
.fwbar{height:8px;border-radius:4px;background:var(--ne);overflow:hidden;margin:8px 0 2px}.fwbar i{display:block;height:100%;width:30%;background:var(--zs);border-radius:4px;animation:fwlauf 1.3s ease-in-out infinite}
/* Leitungspunkte: Streifen mit Punktmuster, nur per transform verschoben -> läuft im Compositor, kein Neuzeichnen */
.zst{font-size:11px;color:var(--t2)}.fd{overflow:hidden}.fd i{display:block;height:5px;width:calc(100% + 11px);will-change:transform;background:radial-gradient(circle at 2.5px 2.5px,currentColor 2.2px,transparent 2.7px) 0 0/11px 5px repeat-x;animation:fdl var(--d,1s) linear infinite var(--r,normal)}
.fd.st i{animation:none}@keyframes fdl{from{transform:translateX(-11px)}to{transform:translateX(0)}}@media(prefers-reduced-motion:reduce){.fd i{animation:none}}
@keyframes fwlauf{0%{margin-left:-30%}100%{margin-left:100%}}@media(prefers-reduced-motion:reduce){.fwbar i{animation:none;width:100%;opacity:.5}}
.btn2{background:var(--ne);color:var(--t1)}
.mtw{max-height:330px;overflow:auto;margin:0 -2px}
table.mt{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.mt th{font-weight:500;font-size:12px;color:var(--t2);text-align:right;padding:7px 6px;border-bottom:1px solid var(--inbd,var(--ring));position:sticky;top:0;background:var(--ring)}
.mt td{text-align:right;padding:7px 6px;white-space:nowrap}
.mt th:first-child,.mt td:first-child{text-align:left}
.mt .u{display:block;font-size:11px;color:var(--t2);margin-top:1px;white-space:normal}
.mt tr:nth-child(even) td{background:var(--tile)}
@media(hover:hover){.mt tr:not(:first-child):hover td{background:var(--ring)}}
.mt tr.cur td{background:color-mix(in srgb,var(--bl) 12%,var(--card))}
.mt tr.cur td:first-child{box-shadow:inset 3px 0 0 var(--bl)}
.mt tr.sum td{font-weight:600}
@media(min-width:701px) and (max-width:820px){.mt th,.mt td{padding:7px 4px}}
@media(max-width:520px){.mt.pv .stc{display:none}}
@media(max-width:520px){.mt{font-size:12px}.mt th,.mt td{padding:4px 2px}.mt .eh{display:none}.mt .u{font-size:10px;white-space:normal}}
.chip{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--ne);color:var(--t2);font-weight:600;margin-left:4px}
.kog{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
@media(max-width:520px){.kog{grid-template-columns:repeat(2,minmax(0,1fr))}}
.kog .t .tv{font-size:19px;white-space:nowrap}.kog .t .ku{font-size:11px;color:var(--t2);min-height:15px}
.exr{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}
.stw{position:relative;margin-top:6px;padding-left:34px}
.stl{position:absolute;left:0;top:-6px;width:30px;height:130px;display:flex;flex-direction:column;justify-content:space-between;text-align:right;font-size:10px;color:var(--t2);font-variant-numeric:tabular-nums}
.stgr{position:absolute;left:34px;right:0;top:0;height:124px;display:flex;flex-direction:column;justify-content:space-between;pointer-events:none}.stgr i{display:block;height:1px;background:var(--bd)}
.sts{position:relative;overflow-x:auto}.stb{display:flex;height:124px;align-items:flex-end}
.stg{flex:1;min-width:30px;height:100%;display:flex;gap:2px;align-items:flex-end;padding:0 3px;cursor:pointer;border-radius:4px}
.stg.sel{background:color-mix(in srgb,var(--hi) 14%,transparent)}.stg i{flex:1;display:block;border-radius:3px 3px 0 0;min-height:1px}
.stm{display:flex}.stm span{flex:1;min-width:30px;text-align:center;font-size:10px;line-height:1.2;color:var(--t2);padding-top:3px}
.stk{display:inline-flex;border-radius:999px;background:var(--ne);padding:2px}.stk button{border:none;background:none;font:inherit;font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;color:var(--t2);cursor:pointer}.stk button.on{background:var(--card);color:var(--t1);box-shadow:0 0 0 1px var(--bd)}
#druck{display:none}
@media print{@page{margin:12mm}body.drk>*:not(#druck){display:none!important}body.drk{background:#fff!important;color:#111!important}body.drk #druck{display:block;font:11px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
#druck h1{font-size:19px;margin:0 0 2px}#druck h2{font-size:12px;margin:10px 0 3px;padding-bottom:2px;border-bottom:1px solid #999}#druck .dm{color:#444;margin:0 0 8px}
#druck table{border-collapse:collapse;width:100%}#druck th,#druck td{padding:1px 6px;text-align:right;border-bottom:1px solid #ddd}#druck th:first-child,#druck td:first-child{text-align:left}#druck th{font-weight:600;border-bottom:1.5px solid #666}#druck thead{display:table-header-group}#druck tr{page-break-inside:avoid}#druck tr.sm td{font-weight:700;border-top:1.5px solid #666;border-bottom:none}
#druck .dk{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:4px 0}#druck .dk div{border:1px solid #bbb;border-radius:5px;padding:2px 8px}#druck .dk small{display:block;color:#555;font-size:10px}#druck .dk b{font-size:14px}
#druck .dl{display:flex;gap:14px;margin:4px 0;font-size:10px}#druck .dl i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px}#druck .stand{font-size:24px;font-weight:700;margin:2px 0 8px}#druck .stand small{font-size:13px;font-weight:400}#druck .us{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:48px}#druck .us div{border-top:1px solid #333;padding-top:3px;font-size:10px;color:#444}
#druck .fn{color:#444;font-size:9.5px;margin-top:8px}}
.stlg{display:flex;flex-wrap:wrap;gap:14px;margin-top:10px;font-size:12px;color:var(--t2)}.stlg span{display:flex;align-items:center;gap:5px}.stlg b{width:10px;height:10px;border-radius:2px;display:inline-block}
.exr .in{flex:0 1 150px;width:150px}
.tar{display:grid;grid-template-columns:minmax(118px,1.3fr) repeat(3,minmax(58px,1fr)) 32px;gap:6px;align-items:center;margin-bottom:6px}
.tar .in{width:100%;min-width:0;flex:none}.tar.k{font-size:11px;color:var(--t2);margin-bottom:2px}
.tar button{width:32px;height:30px;border-radius:7px;border:1px solid var(--bd);background:var(--inp);color:var(--rd);cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center}
`;

    // ---------- Grundgerüst ----------
    const tile = (icon, color, label, id, unit) =>
      `<div class="t"><div class="tl"><span style="color:${color}">${ic(P[icon], 15)}</span>${label}</div><div class="tv"><span id="${id}">–</span> <small>${unit}</small></div></div>`;
    const card = (id, acc, icon, title, body, kopf, cls) =>
      `<section class="c ${cls || ''}" id="${id}" style="--acc:var(${acc})" hidden><div class="h">${ic(P[icon], 18)}<span id="${id}_t">${title}</span>${kopf || ''}</div><div class="b">${body}</div></section>`;
    // Leistungsfluss: Strommast – Leitung – Haus, Punkte laufen in Richtung der Leistung
    const MAST = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M-6 13 L-1.5 -11 Q0 -13 1.5 -11 L6 13"/><path d="M-8 -5 Q0 -7 8 -5"/><path d="M-6.5 2 Q0 .5 6.5 2"/><path d="M-3.5 -2 L4.5 8 M3.5 -2 L-4.5 8"/></g>`;
    const HAUS = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M-10 0 L-1.6 -8.2 Q0 -9.6 1.6 -8.2 L10 0"/><path d="M-7.5 -2 V9 Q-7.5 12 -4.5 12 H4.5 Q7.5 12 7.5 9 V-2"/><path d="M-2.5 12 V6 Q-2.5 4 0 4 Q2.5 4 2.5 6 V12"/></g>`;
    const KREIS = x => `<circle cx="${x}" cy="24" r="19" fill="color-mix(in srgb,currentColor 10%,var(--card))" stroke="currentColor" stroke-width="2"/>`;
    const FLUSS = `<svg width="164" height="48" viewBox="0 0 164 48" aria-hidden="true">
<line x1="43" y1="24" x2="121" y2="24" stroke="var(--bd)" stroke-width="3" stroke-linecap="round"/>
<foreignObject x="40.5" y="21.5" width="83" height="5"><div class="fd st" id="k_pd" style="color:currentColor;opacity:.3"><i></i></div></foreignObject>
${KREIS(22)}${KREIS(142)}${MAST(22, 24, .85)}${HAUS(142, 23, .85)}
<g id="k_psun" transform="translate(157 8)" stroke="var(--gr)" stroke-width="1.8" stroke-linecap="round" fill="none" style="display:none"><circle r="3.2"/><path d="M0 -6.5V-5.5M0 5.5V6.5M-6.5 0H-5.5M5.5 0H6.5M-4.6 -4.6l.7 .7M3.9 3.9l.7 .7M-4.6 4.6l.7 -.7M3.9 -3.9l.7 -.7"/></g></svg>`;
    // mit PV: Sonne – Haus – Mast; Punkte von der Sonne zum Haus, zwischen Haus und Mast je nach Bezug/Einspeisung
    const SONNE = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle r="4.5"/><path d="M0 -11V-8.5M0 8.5V11M-11 0H-8.5M8.5 0H11M-7.8 -7.8l1.8 1.8M6 6l1.8 1.8M-7.8 7.8l1.8 -1.8M6 -6l1.8 -1.8"/></g>`;
    const KREISF = (x, f) => `<circle cx="${x}" cy="24" r="19" fill="color-mix(in srgb,${f} 10%,var(--card))" stroke="${f}" stroke-width="2"/>`;
    const LEITUNG = (id, x1, x2, f) => `<line x1="${x1}" y1="24" x2="${x2}" y2="24" stroke="var(--bd)" stroke-width="3" stroke-linecap="round"/><foreignObject x="${x1 - 2.5}" y="21.5" width="${x2 - x1 + 5}" height="5"><div class="fd st" id="${id}" style="color:${f};opacity:.3"><i></i></div></foreignObject>`;
    const FLUSS3 = `<svg width="236" height="48" viewBox="0 0 236 48" aria-hidden="true">
${LEITUNG('k_pd3s', 41, 97, 'var(--pv)')}${LEITUNG('k_pd3n', 139, 195, 'currentColor')}
${KREISF(22, 'var(--pv)')}${KREISF(118, 'var(--hs)')}${KREISF(214, 'currentColor')}
<g style="color:var(--pv)">${SONNE(22, 24, .85)}</g><g style="color:var(--hs)">${HAUS(118, 23, .85)}</g>${MAST(214, 24, .85)}</svg>`;
    const kpi = (id, acc, label, farbe, einheit) =>
      `<div class="kpi" id="${id}" style="--acc:var(${acc})" hidden><div class="kl">${label}</div><div class="kv"><span id="${id}v" style="color:var(${farbe})">–</span> <small id="${id}u">${einheit}</small></div><div class="ks" id="${id}s"></div></div>`;

    const html = `
<div class="wrap">
 <div class="top">
  <h1>${ic(P.bolt, 22)} <span id="ttl">Stromzähler</span> <span class="ver" id="ver" hidden></span> <span class="lkchip" id="lkchip" hidden>${ic(P.eye, 14)}<span id="lkchip_t"></span></span></h1>
  <span class="st"><span class="grpw"><span class="grp" id="grp"><span id="g_live"><i class="dot" id="cdot"></i><span id="ctxt">verbinde…</span></span><span id="g_mq" hidden><i class="dot"></i>MQTT</span><span id="g_on" hidden><i class="dot"></i>Ortsnetz</span><span id="g_pv" hidden><i class="dot"></i>PV</span></span></span>
   <span class="zm"><button id="zout" aria-label="Verkleinern" title="Verkleinern">${ic(P.zout, 17)}</button><span class="zv" id="zv" title="Antippen: zurück auf Automatisch">Auto</span><button id="zin" aria-label="Vergrößern" title="Vergrößern">${ic(P.zin, 17)}</button></span>
   <button class="thm" id="thm" type="button"></button>
   <a class="lnk" href="/?esphome" title="ESPHome-Oberfläche: alle Einträge, Logs, Firmware-Upload">ESPHome ${ic(P.ext, 14)}</a></span>
 </div>
 <div class="kpis" id="kpis" hidden>
  <div class="kpi pk" id="k_p" style="--acc:var(--gy)" hidden><div class="kl" id="k_pl">Leistung jetzt</div><div class="kv"><span id="k_pv">–</span> <small id="k_pu">W</small></div><div class="pkt" id="k_ps" role="img" aria-label="kein Fluss"><span id="k_ps2">${FLUSS}</span><span id="k_ps3" style="display:none">${FLUSS3}</span></div></div>
  <div class="kpi" id="k_sol" style="--acc:var(--pv)" hidden><div class="klr"><span class="kl">PV jetzt</span><span class="pvp" id="k_solp" hidden></span></div><div class="kv"><span id="k_solv" style="color:var(--pv)">–</span> <small id="k_solu">W</small></div><div class="ks" id="k_sols"></div>
   <div class="pvsp" id="k_solsp" hidden><div class="ln"><span>Spitze heute</span><span><b id="k_sph" style="font-weight:600">–</b> <span class="g" id="k_spht"></span></span></div><div class="trk"><div id="k_sphb" style="width:0;background:linear-gradient(90deg,#facc15,#f97316)"></div></div>
   <div class="ln"><span class="g">gestern</span><span><span id="k_spg">–</span> <span class="g" id="k_spgt"></span></span></div><div class="trk"><div id="k_spgb" style="width:0;background:var(--pvb-g)"></div></div></div></div>
  ${kpi('k_hv', '--hs', 'Hausverbrauch', '--t1', 'W')}
  ${kpi('k_i', '--bl', 'Heute bezogen', '--bl', 'kWh')}
  ${kpi('k_e', '--gr', 'Heute eingespeist', '--gr', 'kWh')}
  ${kpi('k_f', '--t2', 'Netzfrequenz', '--t1', 'Hz')}
  ${kpi('k_bg', '--bl', 'Bezug gesamt', '--t1', 'kWh')}
  ${kpi('k_eg', '--gr', 'Einspeisung gesamt', '--t1', 'kWh')}
 </div>
 <div class="spalte" id="col_l">
 ${card('c_ph', '--ph', 'sine', 'Phasen', `
  <div class="g3" id="ph"></div>
  <div class="leg"><span><b style="color:var(--gr)">●</b> Einspeisung</span><span><b style="color:var(--bl)">●</b> &lt;${THR[0]} W</span><span><b style="color:var(--or)">●</b> &lt;${THR[1] / 1000} kW</span><span><b style="color:var(--rd)">●</b> &gt;${THR[1] / 1000} kW</span></div>
  <div class="leg" style="margin-top:3px">Spannung: <span><b style="color:var(--gr)">●</b> ±5 %</span><span><b style="color:var(--or)">●</b> ±10 %</span><span><b style="color:var(--rd)">●</b> darüber</span></div>`)}
 ${card('c_hist', '--hi', 'cal', 'Letzte 7 Tage', `
  <div class="sm mut" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px"><span><span style="color:var(--bl)">${ic(P.down, 14)}</span>Bezug <span style="color:var(--gr)">${ic(P.up, 14)}</span>Einspeisung</span><span>alle Angaben in kWh</span></div>
  <div class="bars" id="bars"></div><div class="bl" id="blab"></div>
  <div id="hsum"></div>`)}
 ${card('c_sp', '--bl', 'activity', 'Spitzenleistung', `
  <div class="spg" id="sp_h"></div>
  <div class="spg" id="sp_g" style="margin-top:8px"></div>
  <div class="sm mut" style="margin-top:8px">Wird um Mitternacht zurückgesetzt</div>`)}
 ${card('c_ko', '--or', 'euro', 'Kosten', `
  <div id="ko_leer" class="sm mut" hidden>Für die Kosten fehlt noch ein Tarif. <button class="btn" id="b_ko_tarif" style="margin-left:6px">Tarif eintragen</button></div>
  <div id="ko_inh"><div class="kog" id="ko_tiles"></div>
  <div class="row" style="margin-top:8px"><span class="lb">${ic(P.meter, 16)}Zählerstand Bezug</span><span id="ko_zs" class="sm" style="text-align:right">–</span></div>
  <div class="row" id="ko_zse_r" hidden><span class="lb">${ic(P.meter, 16)}Zählerstand Einspeisung</span><span id="ko_zse" class="sm" style="text-align:right">–</span></div>
  <div class="sm mut" id="ko_hint" style="margin-top:4px"></div></div>
  <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--bd)">
   <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:13px">Tarife</b><button class="btn btn2" id="b_mo_tarif">Bearbeiten</button></div>
   <div class="mtw"><table class="mt" id="mo_tar" style="margin-top:4px"></table></div>
  </div>`)}
 ${card('c_mo', '--hs', 'meter', 'Zählerstände', `
  <div class="mtw"><table class="mt" id="mo_tab"></table></div>
  <div class="sm mut" id="mo_hint" style="margin:6px 0 0"></div>
  <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--bd)">
   <b style="font-size:13px">Für die Abrechnung</b>
   <div style="margin-top:6px"><b style="font-size:12px">Stand an einem Stichtag</b><div class="sm mut">Zählerstand um 0:00 Uhr, z. B. für Umzug, Mieter- oder Tarifwechsel</div>
    <div class="exr"><input class="in" type="date" id="zs_tag" aria-label="Stichtag" style="width:150px"><span class="sm" id="zs_aus" style="flex:1 1 200px"></span>
     <button class="btn btn2" id="b_zs_jetzt" title="Aktueller Stand mit Uhrzeit">Jetzt</button><button class="btn btn2" id="b_zs_pdf" title="Ablesebeleg drucken oder als PDF speichern">${ic(P.dl, 14)} PDF</button></div></div>
   <div style="margin-top:12px" id="mk_b" hidden><b style="font-size:12px">Marker</b><div class="sm mut">Zählerstand mit Uhrzeit festhalten, z. B. Anreise und Abreise in einer Ferienwohnung. Bis zu 20, gespeichert auf dem Gerät.</div>
    <div class="exr"><span class="sm">Zeigen:</span><label style="display:flex;align-items:center;gap:5px"><input type="checkbox" id="zg_b" checked> Bezug</label><label style="display:flex;align-items:center;gap:5px"><input type="checkbox" id="zg_e"> Einspeisung</label><span class="sm mut">gilt für Marker und Stichtag, gespeichert wird immer beides</span></div>
    <div class="exr"><input class="in" id="mk_name" placeholder="Name, z. B. Anreise Müller" aria-label="Name des Markers" maxlength="19" style="flex:1 1 180px;width:auto"><button class="btn" id="b_mk_neu">Marker setzen</button></div>
    <div class="mtw"><table class="mt" id="mk_tab" style="margin-top:6px"></table></div>
    <div id="mk_aw" hidden><div class="exr"><select class="in" id="mk_von" aria-label="von Marker" style="flex:1 1 150px;width:auto"></select> – <select class="in" id="mk_bis" aria-label="bis Marker" style="flex:1 1 150px;width:auto"></select></div>
     <div class="exr"><label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="mk_gp"> Grundpreis anteilig</label><button class="btn btn2" id="b_mk_pdf">${ic(P.dl, 14)} PDF</button><button class="btn btn2" id="b_mk_csv">${ic(P.dl, 14)} CSV (alle Marker)</button></div>
     <div class="sm" id="mk_aus" style="margin-top:4px"></div></div>
    <div class="fb" id="mk_fb"></div></div>
   <div style="margin-top:12px"><b style="font-size:12px">Monatsübersicht</b><div class="sm mut">Zählerstände zum 1. jedes Monats mit Verbrauch und Kosten, bis zu 24 Monate</div>
    <div class="exr"><select class="in" id="ex_von" aria-label="von (Monat)" style="width:120px"></select> – <select class="in" id="ex_bis" aria-label="bis (Monat)" style="width:120px"></select>
     <button class="btn" id="b_exm">${ic(P.dl, 14)} CSV</button><button class="btn" id="b_exm_pdf">${ic(P.dl, 14)} PDF</button></div></div>
   <div style="margin-top:12px"><b style="font-size:12px">Zählerstände täglich</b><div class="sm mut">Stand um 0:00 Uhr für jeden Tag, aus Monatsstand und Tageswerten berechnet</div>
    <div class="exr"><input class="in" type="date" id="zs_von" aria-label="Zählerstände von" style="width:150px"> – <input class="in" type="date" id="zs_bis" aria-label="Zählerstände bis" style="width:150px">
     <button class="btn" id="b_exz">${ic(P.dl, 14)} CSV</button><button class="btn" id="b_exz_pdf">${ic(P.dl, 14)} PDF</button></div></div>
   <div class="exr" style="margin-top:10px"><input class="in" id="zs_znr" placeholder="Zählernummer (für PDF)" aria-label="Zählernummer für PDF" maxlength="40" style="flex:1 1 170px;width:auto"><input class="in" id="zs_adr" placeholder="Name / Anschrift (optional)" aria-label="Name oder Anschrift für PDF" maxlength="80" style="flex:1 1 170px;width:auto"></div>
   <div class="sm mut">PDF: Im Druckdialog „Als PDF speichern“ wählen. Zählernummer und Anschrift bleiben nur in diesem Browser.</div>
   <div class="fb" id="ex_fb">Für Excel und LibreOffice: Semikolon als Trenner, Komma als Dezimalzeichen. Verbrauch je Tag als CSV gibt es unter „Statistik“.</div>
  </div>
  </div>`, `<span class="ksub">Stand am Monatsersten · wie auf der Rechnung</span>`)}
 ${card('c_st', '--hi', 'stat', 'Statistik', `
  <div id="st_body" hidden>
  <div class="exr" style="margin-top:0"><input class="in" type="date" id="st_von" aria-label="Statistik von"> – <input class="in" type="date" id="st_bis" aria-label="Statistik bis"></div>
  <div class="exr"><button class="btn btn2" data-st="12m">12 Monate</button><button class="btn btn2" data-st="jahr">Dieses Jahr</button><button class="btn btn2" data-st="vorjahr">Letztes Jahr</button><button class="btn btn2" data-st="alles">Alles</button></div>
  <div class="kog" id="st_tiles" style="margin-top:10px"></div>
  <div class="exr" style="margin-top:10px;justify-content:space-between"><span class="stk"><button data-sg="tag">Tage</button><button data-sg="woche">Wochen</button><button data-sg="monat">Monate</button></span><span class="stk" id="st_se"><button data-se="kwh">kWh</button><button data-se="eur">€</button></span></div>
  <div class="stlg" id="st_leg"></div>
  <div id="st_ch"></div>
  <div class="sm" id="st_det" style="margin-top:6px;min-height:34px"></div>
  <div class="sm mut" id="st_hint" style="margin-top:2px"></div>
  <div class="exr" style="margin-top:10px;padding-top:8px;border-top:1px solid var(--bd)"><input class="in" id="st_znr" placeholder="Zählernummer (für den Ausdruck)" aria-label="Zählernummer für den Ausdruck" maxlength="40" style="flex:1 1 170px;width:auto"><input class="in" id="st_adr" placeholder="Name / Anschrift (optional)" aria-label="Name oder Anschrift für den Ausdruck" maxlength="80" style="flex:1 1 170px;width:auto"><button class="btn btn2" id="b_stdr" title="Druckansicht öffnen – im Druckdialog auch „Als PDF speichern“ möglich">Drucken / PDF</button><button class="btn btn2" id="b_ext" title="Verbrauch, PV und Kosten je Tag für den gewählten Zeitraum">CSV Tage ↓</button></div>
  <div class="sm mut" style="margin-top:2px">Zählernummer und Anschrift bleiben nur in diesem Browser. Die CSV enthält Verbrauch, PV und Kosten je Tag.</div>
  <div class="fb" id="st_fb"></div>
  </div>`, `<span class="ksub">Auswerten · Drucken · Exportieren</span><button class="tog" id="st_tog" aria-expanded="false" aria-controls="st_body">aufklappen ▾</button>`)}
 </div>
 <div class="spalte" id="col_r">
 ${card('c_on', '--on', 'pin', 'Ortsnetz', `
  <div class="amps" id="on_amp"></div>
  <div class="sm mut" id="on_noamp" style="text-align:center" hidden>noch keine Rückmeldung vom Server</div>
  <div style="margin-top:8px">
   <div class="row" id="on_r_empf"><span class="lb">${ic(P.battc, 16)}Speicherempfehlung</span><span id="on_empf"></span></div>
   <div class="row"><span class="lb">${ic(P.cloud, 16)}Status</span><span class="sm mut" id="on_stat" style="text-align:right">–</span></div>
  </div>
  <div id="on_stats"></div>`, `<a class="olink" href="https://www.ortsnetz-auslastung.de/" target="_blank" rel="noopener">ortsnetz-auslastung.de ↗</a>`)}
 ${card('c_kl', '--or', 'thermo', 'Klima', `
  <div class="g2" id="kl_tiles"></div>
  <div style="margin-top:8px">
   <div class="row" id="kl_r_tp"><span class="lb">${ic(P.dew, 16)}Taupunkt</span><span id="kl_tp"></span></div>
   <div class="row"><span class="lb">${ic(P.chip, 16)}Sensor</span><span class="sm mut" id="kl_sens" style="text-align:right">–</span></div>
  </div>
  <div class="sm mut" id="kl_hint" style="margin-top:4px">Tiefst- und Höchstwert seit Mitternacht mit Uhrzeit</div>`, `<span class="olink" id="kl_ort" style="color:var(--t2)" hidden></span>`)}
 </div>
 ${card('c_set', '--st', 'sliders', 'Einstellungen', `
  <div id="set_body" hidden><div class="sgrid" id="sgrid"><div class="scol" id="scol_l">
   <div class="sub" id="sub_me" style="--sacc:var(--me)" hidden>
    <div class="subh"><span style="color:var(--me)">${ic(P.meter, 16)}</span>Zähler</div>
    <select class="in full" id="me_sel" aria-label="Zähler auswählen"></select>
    <div class="row" id="me_erk_r" hidden style="margin-top:6px"><span class="lb">Erkannt</span><span id="me_erk" title="Aus dem Telegramm: Hersteller und Zählernummer (SML) bzw. Typ (D0)">–</span></div>
    <div class="sm mut" id="me_stat" style="margin-top:8px">–</div>
    <div class="row" id="me_typ_r" hidden><span class="lb">Lesekopf-Typ</span><select class="in" id="me_typ" aria-label="Lesekopf-Typ" title="Selbst verkabelter Lesekopf oder fertiger WLAN-Lesekopf mit eingebautem ESP32-C3 – nach der Auswahl startet der ESP neu"></select></div>
    <div class="hint" id="me_typ_h" hidden style="margin:-2px 0 6px"></div>
    <div class="row" id="me_pins_r" hidden><span class="lb">Lesekopf</span><span id="me_pins" title="RX des ESP gehört an den TX-Ausgang des Lesekopfs, TX des ESP an dessen RX-Eingang">–</span></div>
    <div class="row" id="me_gl_r" hidden><span class="lb">Glättung</span><span><input class="in" type="number" min="0" max="300" id="me_gl" style="max-width:80px" aria-label="Glättung in Sekunden" title="Fenster für „Leistung geglättet“ (0 = aus)"> <span class="mut">s</span> <span class="mut" id="me_glv"></span></span></div>
    <div class="row" id="me_fs_r" hidden><span class="lb">Filter Spannung</span><span><input class="in" type="number" min="0" max="5" step="0.1" id="me_fs" style="max-width:80px" aria-label="Filter Spannung in Volt" title="Spannung nur bei Änderung ab diesem Wert an Home Assistant senden, spätestens alle 30 s (0 = jede Änderung)"> <span class="mut">V</span></span></div>
    <div class="row" id="me_ff_r" hidden><span class="lb">Filter Frequenz</span><span><input class="in" type="number" min="0" max="0.2" step="0.01" id="me_ff" style="max-width:80px" aria-label="Filter Frequenz in Hertz" title="Netzfrequenz nur bei Änderung ab diesem Wert senden, spätestens alle 30 s (0 = jede Änderung)"> <span class="mut">Hz</span></span></div>
    <div class="hint" id="me_fi_h" hidden style="margin:-2px 0 6px">Spannung und Frequenz gehen nur bei Änderung ab diesem Wert raus, spätestens alle 30 s. Das spart Einträge in der Home-Assistant-Datenbank. 0 = jede Änderung.</div>
    <div class="fb" id="me_fb"></div>
    <div id="lt" hidden style="margin-top:10px;padding-top:10px;border-top:1px solid var(--bd)">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:14px">Lesekopf-Test</b><button class="btn btn2" id="b_lt">Test starten</button></div>
     <details id="lt_det" style="margin-top:4px"><summary class="sm mut" style="cursor:pointer">So geht’s – und was das Ergebnis bedeutet</summary>
      <div class="sm mut" style="line-height:1.55;margin:6px 0 4px">
       <p style="margin:0 0 6px">Der Test prüft den Lesekopf ohne Zähler: Der ESP schickt über die Sende-LED ein Testmuster (32 Bytes) und schaut, ob es über den Empfänger zurückkommt. Dafür braucht es eine Fläche, die das Infrarotlicht zurückwirft.</p>
       <ol style="margin:0 0 6px;padding-left:18px">
        <li>Lesekopf vom Zähler abnehmen (Magnet einfach abziehen).</li>
        <li>Mit der Linse <b>1–2 cm</b> vor einen Spiegel, ein Stück Alufolie, weißes Papier oder die glatte Rückseite eines Handys halten – ruhig halten, nicht direkt aufdrücken.</li>
        <li>Möglichst kein direktes Sonnenlicht und keine Lampe auf den Lesekopf.</li>
        <li>„Test starten“. Nach etwa einer Sekunde steht das Ergebnis da (bei 300 Baud etwas länger).</li>
        <li>Gegenprobe: Lesekopf frei in die Luft halten und noch einmal testen – jetzt sollte <b>kein</b> Echo kommen. Kommt trotzdem eins, „sieht“ der Empfänger die Sende-LED direkt; das stört am Zähler meist nicht.</li>
       </ol>
       <p style="margin:0 0 4px"><b style="color:var(--gr)">In Ordnung</b>: Senden und Empfangen funktionieren, Pins und Lesekopf passen. Kommen am Zähler trotzdem keine Daten: Lesekopf richtig herum und mittig auf die optische Schnittstelle setzen, beim Zähler ggf. die PIN eingeben bzw. die erweiterte Datenausgabe einschalten.</p>
       <p style="margin:0 0 4px"><b style="color:var(--rd)">Kein Echo</b>: Leuchtet die Sende-LED beim Test (mit der Handykamera sichtbar)? Wenn nicht: TX-Leitung bzw. Pin prüfen. Wenn ja: RX-Leitung bzw. Pin prüfen, RX und TX vertauscht? Abstand zum Spiegel ändern.</p>
       <p style="margin:0"><b style="color:var(--or)">Echo gestört</b>: Ein Teil kommt an – Abstand ändern (meist näher), Fremdlicht abschirmen, Spiegel gerade halten. Viele gestörte Bytes können auch auf eine schwache Versorgung oder lange Leitungen hindeuten.</p>
      </div></details>
     <div class="mqst" id="lt_st" hidden style="margin-top:6px"></div>
     <div class="sm mut" style="margin-top:4px">Während des Tests ruht die Zählerauslesung für etwa eine Sekunde.</div>
    </div>
    <details id="me_det"><summary>Rohdaten des letzten Telegramms</summary>
     <pre id="me_raw">–</pre>
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span class="sm mut">Für eine Rückmeldung (GitHub-Issue): kopieren und mitschicken.</span>
      <button class="btn btn2" id="me_copy">Kopieren</button></div>
    </details>
   </div>
   <div class="sub" id="sub_ta" style="--sacc:var(--or)" hidden>
    <div class="subh"><span style="color:var(--or)">${ic(P.euro, 16)}</span>Tarife</div>
    <div class="tar k"><span>Gültig ab</span><span>Arbeitspreis ct/kWh</span><span>Grundpreis €/Monat</span><span>Vergütung ct/kWh</span><span></span></div>
    <div id="ta_list"></div>
    <button class="btn btn2" id="b_ta_neu">${ic(P.plus, 14)} Tarif hinzufügen</button>
    <div class="hint" style="padding:8px 0 0">Ein Tarif gilt ab dem eingetragenen Tag, bis ein neuerer beginnt – auch rückwirkend für schon aufgezeichnete Monate. Wechselt der Tarif mitten im Monat, rechnet das Dashboard den Monat anteilig nach Tagen. Bis zu 8 Tarife.</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="ta_fb"></span><button class="btn" id="b_ta">Speichern</button></div>
   </div>
   </div><div class="scol" id="scol_r">
   <div class="sub" id="sub_on" style="--sacc:var(--st)" hidden>
    <div class="subh"><span style="color:var(--st)">${ic(P.sliders, 16)}</span>Ortsnetz</div>
    <div id="set"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="set_fb">Änderungen gelten sofort und bleiben gespeichert.</span>
     <button class="btn" id="b_now" hidden>${ic(P.play, 14)} Jetzt senden</button></div>
   </div>
   <div class="sub" id="sub_mq" style="--sacc:var(--fl)" hidden>
    <div class="subh"><span style="color:var(--fl)">${ic(P.radio, 16)}</span>MQTT</div>
    <div class="mqst" id="mq_st">–</div>
    <div class="row"><span class="lb">MQTT aktiv</span><button class="sw" role="switch" aria-checked="false" aria-label="MQTT aktiv" data-mq="mqtt_aktiv"></button></div>
    <div class="row"><span class="lb">Broker</span><input class="in" type="text" data-mq="mqtt_broker" placeholder="192.168.1.10" aria-label="Broker" autocomplete="off"></div>
    <div class="row"><span class="lb">Port</span><input class="in" type="number" min="1" max="65535" data-mq="mqtt_port" style="max-width:110px" aria-label="Port"></div>
    <div class="row"><span class="lb">Benutzer</span><input class="in" type="text" data-mq="mqtt_benutzer" placeholder="optional" aria-label="Benutzer" autocomplete="off"></div>
    <div class="row"><span class="lb">Passwort</span><input class="in" type="password" data-mq="mqtt_passwort" placeholder="unverändert" aria-label="Passwort" autocomplete="new-password"></div>
    <div class="row"><span class="lb">Topic</span><input class="in" type="text" data-mq="mqtt_topic" aria-label="Topic" autocomplete="off" placeholder="leer = Gerätename"></div>
    <div class="row"><span class="lb">Client-ID</span><input class="in" type="text" data-mq="mqtt_client_id" placeholder="Standard" aria-label="Client-ID" autocomplete="off"></div>
    <div class="row"><span class="lb">Home-Assistant-Discovery</span><button class="sw" role="switch" aria-checked="false" aria-label="Home-Assistant-Discovery" data-mq="mqtt_home_assistant_discovery"></button></div>
    <div class="hint" style="padding-left:0">Discovery nur einschalten, wenn Home Assistant das Gerät <b>nicht</b> schon über ESPHome hat – sonst erscheint jeder Sensor doppelt.</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="mq_fb">Mit „Übernehmen“ speichern. Geänderte Verbindungsdaten übernimmt der ESP mit einem kurzen Neustart (Verlauf und Einstellungen bleiben erhalten).</span>
     <button class="btn" id="b_mq">Übernehmen</button></div>
   </div>
   <div class="sub" id="sub_pv" style="--sacc:var(--pv)" hidden>
    <div class="subh"><span style="color:var(--pv)">${ic(P.sun, 16)}</span>PV-Erzeugung</div>
    <div class="mqst" id="pv_st">–</div>
    <div class="row"><span class="lb">Quelle</span><select class="in" data-pv="pv_quelle" aria-label="Quelle"></select></div>
    <div id="pv_felder">
     <div class="row"><span class="lb">Adresse</span><input class="in" type="text" data-pv="pv_adresse" placeholder="192.168.1.60" aria-label="Adresse" autocomplete="off"></div>
     <div class="row"><span class="lb">Benutzer</span><input class="in" type="text" data-pv="pv_benutzer" placeholder="optional" aria-label="Benutzer" autocomplete="off"></div>
     <div class="row"><span class="lb">Passwort</span><input class="in" type="password" data-pv="pv_passwort" placeholder="unverändert" aria-label="Passwort" autocomplete="new-password"></div>
     <div class="row"><span class="lb">Abfrage alle</span><span><input class="in" type="number" min="2" max="60" data-pv="pv_abfrage" style="max-width:80px" aria-label="Abfrage alle … Sekunden"> <span class="mut">s</span></span></div>
     <div class="row" id="pv_r_wert" hidden><span class="lb">Gerade</span><span id="pv_wert">–</span></div>
    </div>
    <div class="hint" style="padding-left:0" id="pv_hint">OpenDTU: Adresse der DTU eintragen. Benutzer/Passwort nur, wenn in OpenDTU der Lesezugriff geschützt ist (Benutzer „admin“).</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="pv_fb">Mit „Übernehmen“ speichern – ohne Neustart, der ESP fragt sofort ab.</span>
     <button class="btn" id="b_pv">Übernehmen</button></div>
   </div>
   <div class="sub" id="sub_wl" style="--sacc:var(--bl)" hidden>
    <div class="subh"><span style="color:var(--bl)">${ic(P.wifi, 16)}</span>WLAN</div>
    <div class="mqst" id="wl_st">–</div>
    <div class="row"><span class="lb">Netz</span><select class="in" id="wl_sel" aria-label="Netz"></select></div>
    <div class="row" id="wl_r_ssid" hidden><span class="lb">Name (SSID)</span><input class="in" type="text" id="wl_ssid" maxlength="32" autocomplete="off" aria-label="Name des Netzes"></div>
    <div class="row"><span class="lb">Passwort</span><span style="display:flex;gap:6px;align-items:center"><input class="in" type="password" id="wl_pw" maxlength="64" placeholder="WLAN-Passwort" autocomplete="new-password" aria-label="WLAN-Passwort"><button class="btn btn2" id="wl_eye" title="anzeigen" aria-label="Passwort anzeigen">${ic(P.eye, 14)}</button></span></div>
    <div class="hint" style="padding-left:0">Klappt die Verbindung nicht innerhalb von 30 s, verbindet sich der ESP automatisch wieder mit dem bisherigen Netz. Im neuen Netz bekommt er meist eine andere IP – das Dashboard dann unter <b id="wl_host"></b> öffnen. Die Netzliste stammt von der Suche beim letzten Start.</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="wl_fb"></span><button class="btn" id="b_wl">Verbinden</button></div>
   </div>
   <div class="sub" id="sub_zg" style="--sacc:var(--rd)" hidden>
    <div class="subh"><span style="color:var(--rd)">${ic(P.lock, 16)}</span>Zugang</div>
    <div class="mqst" id="zg_st">–</div>
    <div class="row"><span class="lb">Benutzer</span><input class="in" type="text" id="zg_user" maxlength="32" placeholder="z. B. admin" autocomplete="off" aria-label="Benutzer"></div>
    <div class="row"><span class="lb" id="zg_pw_lb">Passwort</span><span style="display:flex;gap:6px;align-items:center"><input class="in" type="password" id="zg_pw" maxlength="64" placeholder="mind. 8 Zeichen" autocomplete="new-password" aria-label="Passwort"><button class="btn btn2" id="zg_eye" title="anzeigen" aria-label="Passwort anzeigen">${ic(P.eye, 14)}</button></span></div>
    <div class="row"><span class="lb">Wiederholen</span><input class="in" type="password" id="zg_pw2" maxlength="64" placeholder="Passwort wiederholen" autocomplete="new-password" aria-label="Passwort wiederholen"></div>
    <div class="hint" style="padding-left:0;color:var(--t1)"><b style="color:var(--or)">Passwort gut aufheben.</b> Wer es vergisst, kommt nicht mehr ins Dashboard. Retten lässt es sich über Home Assistant (Knopf „Web-Zugang zurücksetzen“) oder per USB neu flashen. Home Assistant und MQTT sind vom Web-Passwort nicht betroffen. Der ESP kann kein HTTPS – im eigenen Netz ist das in Ordnung, ins Internet freigeben sollte man ihn nicht.</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="zg_fb"></span><span style="display:flex;gap:8px"><button class="btn btn2" id="b_zg_aus" hidden>Schutz aufheben</button><button class="btn" id="b_zg">Schutz einschalten</button></span></div>
   </div>
   <div class="sub" id="sub_dg" style="--sacc:var(--bl)" hidden>
    <div class="subh"><span style="color:var(--bl)">${ic(P.activity, 16)}</span>Diagnose</div>
    <div class="dgk">
     <div title="seit dem letzten Neustart"><b id="dg_lz">–</b><span>Laufzeit</span></div>
     <div title="Starts insgesamt (Strom aus/an, Updates, Abstürze)"><b id="dg_ns">–</b><span>Neustarts</span></div>
     <div title="Netzwerk länger als 5 s weg (insgesamt)"><b id="dg_ab">–</b><span>Netz-Abbrüche</span></div>
     <div title="längste Zeit ohne gültige Zählerdaten seit dem Start"><b id="dg_zl">–</b><span>Zähler-Lücke max</span></div>
    </div>
    <div class="row" id="dg_ng_r" hidden><span class="lb">Letzter Neustart</span><span id="dg_ng">–</span></div>
    <div class="row" id="dg_sp_r" hidden><span class="lb">Speicher frei</span><span id="dg_sp" title="jetzt · kleinster Wert seit dem Start · größter zusammenhängender Block; Linie: Verlauf seit dem Öffnen dieser Seite">–</span></div>
    <div class="row" id="dg_ct_r" hidden><span class="lb">Chip-Temperatur</span><span id="dg_ct" title="Temperatur im Chip – absolut ungenau, Verlauf zeigt Wärmestau">–</span></div>
    <div class="row" id="dg_lp_r" hidden><span class="lb">Loop-Zeit max</span><span id="dg_lp" title="längster Durchlauf der Hauptschleife je Minute; Linie: Verlauf seit dem Öffnen dieser Seite">–</span></div>
    <div id="dg_ev_r" hidden style="margin-top:6px">
     <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:13px">Ereignisse</b><span class="sm mut" title="Die letzten 20 Ereignisse bleiben über Neustarts erhalten; blasse Einträge stammen aus der Zeit vor dem letzten Neustart.">neueste oben</span></div>
     <div class="dgev" id="dg_ev"></div>
    </div>
    <div id="dg_ab_r" hidden style="margin-top:8px">
     <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:13px;color:var(--rd)">Letzter Absturzbericht</b><button class="btn btn2" id="b_dgab" title="Absturzbericht kopieren – zusammen mit der passenden firmware.elf lässt sich die Stelle im Programm finden">kopieren</button></div>
     <pre id="dg_ab" style="white-space:pre-wrap;font-size:11px;margin:4px 0 0;padding:8px;border-radius:8px;background:var(--tile);overflow:auto;max-height:200px"></pre>
    </div>
    <div id="dg_zt_r" hidden style="margin-top:8px;padding-top:6px;border-top:1px solid var(--bd)">
     <div class="row"><span class="lb">${ic(P.clock, 16)}Uhrzeit des Geräts</span><span id="dg_uhr">–</span></div>
     <div class="row"><span class="lb">Zeitserver</span><span style="display:flex;gap:6px;align-items:center"><input class="in" id="dg_zs" placeholder="pool.ntp.org" style="width:150px" maxlength="32" aria-label="Zeitserver"><button class="btn btn2" id="b_dgzs">Übernehmen</button></span></div>
     <div class="hint" style="padding:4px 0 0">Leer = pool.ntp.org aus dem Internet. In einem Netz ohne Internet den Router eintragen (z. B. 192.168.1.1). Das Testgerät trägt sich hier für Tests mit einer Testzeit selbst ein.</div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
     <span class="fb" id="dg_fb"></span><span style="display:flex;gap:6px"><button class="btn btn2" id="b_dgst" hidden title="Monats- und Tageswerte, Spitzen und 7-Tage-Verlauf löschen und den PV-Stand neu einlesen – z. B. für einen neuen Zähler oder eine neue PV-Quelle oder nach einem Test. Tarife bleiben. Vorher kann alles als CSV gesichert werden.">Statistik löschen &amp; Zähler neu</button><button class="btn btn2" id="b_dgr" hidden title="Neustarts, Netz-Abbrüche, Zähler-Lücke und Ereignisse auf null setzen – z. B. vor einem neuen Testlauf">Zurücksetzen</button><button class="btn btn2" id="b_dg" title="Alle Werte und Ereignisse als Datei – ohne Passwörter, WLAN-Namen und Adressen. Zum Anhängen an eine Meldung auf GitHub.">Diagnosebericht ↓</button></span></div>
   </div>
   <div class="sub" id="sub_fw" style="--sacc:var(--zs)" hidden>
    <div class="subh"><span style="color:var(--zs)">${ic(P.cloud, 16)}</span>Firmware</div>
    <div class="row"><span class="lb">Installiert</span><span id="fw_ist">–</span></div>
    <div class="row" id="fw_r_upd" hidden><span class="lb">Auf GitHub</span><span id="fw_neu">–</span></div>
    <div class="row" id="fw_r_tsw" hidden><span class="lb" title="Prüft zusätzlich die automatisch gebaute Testversion (dev-latest). Nur für Tester – kann Fehler enthalten.">Testversionen anbieten</span><button class="sw" role="switch" aria-checked="false" aria-label="Testversionen anbieten" id="fw_tsw"></button></div>
    <div class="row" id="fw_r_test" hidden><span class="lb">Testversion</span><span id="fw_test">–</span></div>
    <div class="row" id="fw_pins_r" hidden><span class="lb">Lesekopf</span><span id="fw_pins">–</span></div>
    <div class="fwbar" id="fw_bar" hidden><i id="fw_bar_i"></i></div>
    <div class="fb" id="fw_fb"></div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">
     <button class="btn" id="b_fw_inst" hidden>Jetzt aktualisieren</button>
     <button class="btn btn2" id="b_fw_check" hidden>Jetzt prüfen</button>
     <a class="btn btn2" id="fw_notes" href="https://github.com/2nice4u/esphome-stromzaehler/releases" target="_blank" rel="noopener" style="text-decoration:none">Änderungen ↗</a>
     <button class="btn btn2" id="b_fw_tinst" hidden>Testversion installieren</button>
     <a class="btn btn2" id="fw_tnotes" hidden href="https://github.com/2nice4u/esphome-stromzaehler/releases/tag/dev-latest" target="_blank" rel="noopener" style="text-decoration:none">Änderungen (Test) ↗</a>
    </div>
    <details id="fw_bt" hidden><summary>Bitte testen</summary><div class="sm" id="fw_bt_t" style="margin-top:6px"></div></details>
    <div id="fw_reset" hidden style="margin-top:14px;padding-top:10px;border-top:1px solid var(--bd)">
     <div class="sm mut" style="margin-bottom:6px">Werkseinstellungen löschen <b>alles</b>: WLAN, API-Schlüssel von Home Assistant, Zähler, Ortsnetz, MQTT und Verlauf. Danach startet der ESP mit dem Hotspot „stromzaehler-…“ neu (Ende wie im Gerätenamen).</div>
     <button class="btn btn2" id="b_reset">Werkseinstellungen …</button>
     <span id="reset_frage" hidden><button class="btn btnrot" id="b_reset_ja">Ja, alles löschen</button> <button class="btn btn2" id="b_reset_nein">Abbrechen</button></span>
    </div>
   </div>
   </div>
  </div></div>`, `<span class="mut" id="set_teile" style="font-weight:400;font-size:13px"></span><button class="tog" id="set_tog" aria-expanded="false">aufklappen ▾</button>`, 'full')}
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
    const show = (id, on) => { const el = $(id); if (el && el.hidden !== !on) el.hidden = !on; };
    const setAria = (el, v) => { if (el.getAttribute('aria-checked') !== v) el.setAttribute('aria-checked', v); };
    // Inhalt nur ersetzen, wenn er sich geändert hat (sonst schließt z. B. Chromium offene Auswahllisten)
    const setHTML = (el, h) => { if (typeof el === 'string') el = $(el); if (el && el._h !== h) { el.innerHTML = h; el._h = h; } };
    // Text/Sichtbarkeit nur setzen, wenn sich etwas ändert (jede DOM-Änderung kann offene Auswahllisten schließen)
    const setText = (id, t) => { const el = $(id); if (el && el.textContent !== t) el.textContent = t; };
    const setHidden = (id, h) => { const el = $(id); if (el && el.hidden !== h) el.hidden = h; };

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
      const cx = 45, cy = 44, R = 33, SW = 7, C = 2 * Math.PI * R, A = C * 0.75;
      const f = !isNum(w) ? 0 : Math.min(Math.abs(w) / MAX_PHASE_W, 1);
      const x = pfmt(w), n = x.v.length, fs = n > 5 ? 15 : n > 4 ? 17 : 19, c = col(w);
      return `<svg width="100" height="84" viewBox="0 4 90 76" style="max-width:100%;display:block;margin:2px auto 0">
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--ring)" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${A} ${C}" transform="rotate(135 ${cx} ${cy})"/>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c}" stroke-width="${SW}" stroke-linecap="round" stroke-dasharray="${A * f} ${C}" transform="rotate(135 ${cx} ${cy})"/>
<text x="${cx}" y="${cy + 5}" text-anchor="middle" style="font-weight:600;fill:${c};font-size:${fs}px">${x.v}</text>
<text x="${cx}" y="${cy + 31}" text-anchor="middle" style="fill:var(--t2);font-size:11px">${x.u}</text></svg>`;
    }
    const phaseW = i => fresh('leistung_l' + (i + 1)) ? S['leistung_l' + (i + 1)] : null;
    const phaseU = i => fresh('spannung_l' + (i + 1)) ? S['spannung_l' + (i + 1)] : null;
    const totalW = () => fresh('leistung_gesamt') ? S.leistung_gesamt : null;
    // PV-Erzeugung: Zustand vom ESP {"st":"aus|warte|ok|schlaeft|fehler","q":…,"msg":…,"alter":…}
    let pvCache = { roh: null, j: {} };
    const pvInfo = () => {
      if (pvCache.roh !== T.pv_status) {
        let j = {};
        try { j = JSON.parse(T.pv_status || '{}') || {}; } catch (_) { j = {}; }
        pvCache = { roh: T.pv_status, j };
      }
      return pvCache.j;
    };
    const pvAn = () => !!E.pv_status && !!pvInfo().st && pvInfo().st !== 'aus';

    // ---------- Karten ----------
    // Ortsnetz-Ampel: "gesamt grün · L1 grün · L2 gelb · L3 –" -> {gesamt: 'g', L1: 'g', ...}
    const AMPEL_WORT = { g: 'normal', y: 'erhöht', r: 'hoch' };
    function ampel() {
      const o = {};
      String(T.ortsnetz_ampel || '').split('·').map(x => x.trim()).forEach(x => {
        const m = x.match(/^(\S+)\s+(.*)$/);
        if (m) o[m[1]] = { 'grün': 'g', 'gelb': 'y', 'rot': 'r' }[m[2]] || '';
      });
      return o;
    }
    const AMPEL_FARBE = { g: 'var(--gr)', y: 'var(--or)', r: 'var(--rd)' };

    // ---------- Kennzahlen ----------
    const setDisplay = (id, v) => { const el = $(id); if (el && el.style.display !== v) el.style.display = v; };
    // Punkte auf einer Leitung: je mehr Leistung, desto schneller (5 feste Stufen). Bewegt
    // als verschobener Streifen (nur transform): läuft im Compositor des Browsers, ohne JavaScript und ohne Neuzeichnen.
    // Bei "Bewegung reduzieren" im System und im Hintergrund-Tab stehen die Punkte still.
    // Lesekopf-Auswahl: Anzeigename und Pins (siehe pakete/lesekopf-typ.yaml)
    const lkKurz = x => String(x).replace(/^Komplett:\s*/, '').replace(/\s*\(GPIO20\/21\)$/, '');
    const lkPins = x => /bitShake/.test(x) ? 'RX 5 / TX 4' : /^Komplett:/.test(x) ? 'RX 3 / TX 1' : 'RX 20 / TX 21';
    const lkLang = x => '\u00a0\u00a0\u00a0\u00a0' + lkKurz(x) + ' · ' + lkPins(x);
    const FLUSS_STUFEN = [[100, 3], [400, 1.8], [1000, 1.1], [2500, 0.75], [Infinity, 0.5]];
    const animiere = (id, w, rueck) => {
      const dauer = !w ? 0 : FLUSS_STUFEN.find(x => Math.abs(w) < x[0])[1];
      const sig = dauer ? dauer + (rueck ? 'r' : 'v') : '0';
      const d = $(id);
      if (d.dataset.a === sig) return;                  // nur bei Änderung
      d.dataset.a = sig;
      d.style.opacity = dauer ? '' : '.3';              // ohne Fluss: Punkte blass und still
      d.classList.toggle('st', !dauer);
      if (dauer) { d.style.setProperty('--d', dauer + 's'); d.style.setProperty('--r', rueck ? 'reverse' : 'normal'); }
    };
    // Kacheln, die schon einmal einen Wert hatten, bleiben bei Datenausfall stehen ("–" statt verschwinden);
    // Werte, die der Zähler nie liefert, bleiben ausgeblendet
    const jeDa = {};
    const merk = (k, da) => { if (da) jeDa[k] = true; return !!jeDa[k]; };
    function renderKpi() {
      const w = totalW();
      // Tab-Titel: aktuelle Leistung, z. B. "1.472 W · Stromzähler"
      const titel = isNum(w) ? (w < 0 ? '−' : '') + Math.abs(Math.round(w)).toLocaleString('de-DE') + ' W · Stromzähler' : 'Stromzähler';
      if (document.title !== titel) document.title = titel;
      show('k_p', merk('p', isNum(w)));
      if (!isNum(w) && jeDa.p) {                       // Zähler liefert gerade nichts (z. B. Lesekopf ab)
        setText('k_pv', '–');
        if ($('k_pv').style.color !== 'var(--t2)') $('k_pv').style.color = 'var(--t2)';
        if ($('k_p').style.getPropertyValue('--acc') !== 'var(--t2)') $('k_p').style.setProperty('--acc', 'var(--t2)');
        const ps = $('k_ps'), txt = 'keine Daten vom Zähler';
        if (ps.getAttribute('aria-label') !== txt) { ps.setAttribute('aria-label', txt); ps.title = txt; }
        animiere('k_pd3n', 0, false); animiere('k_pd3s', 0, false); animiere('k_pd', 0, false);
      }
      if (isNum(w)) {
        $('k_pv').textContent = (w < 0 ? '−' : '') + Math.abs(Math.round(w)).toLocaleString('de-DE');   // immer in W
        $('k_pv').style.color = col(w);
        $('k_p').style.setProperty('--acc', col(w));
        // Nulleinspeisung regelt um 0 W: "Ausgeglichen" mit Regelabweichung statt nur der springenden Zahl
        const ra = fresh('regelabweichung') ? S.regelabweichung : null;
        setText('k_pl', isNum(ra) ? 'Ausgeglichen · Regelabweichung ±' + Math.round(ra) + ' W' : 'Leistung jetzt');
        $('k_pl').title = isNum(ra) ? 'Die Leistung pendelt um 0 W (Nulleinspeisung). Regelabweichung: mittlere Abweichung von 0 W in den letzten 30 s.' : '';
        // Fluss: Richtung nach Vorzeichen, je mehr Leistung, desto schneller (0,35 s … 3 s pro Schritt)
        const txt = (pvAn() ? 'PV → Haus · ' : '') + (w < 0 ? 'Einspeisung · Haus → Netz' : w > 0 ? 'Bezug · Netz → Haus' : 'kein Fluss mit dem Netz');
        const ps = $('k_ps');
        if (ps.getAttribute('aria-label') !== txt) { ps.setAttribute('aria-label', txt); ps.title = txt; }
        const r = Math.round(w);
        const pvW = pvAn() ? (fresh('pv_leistung') ? S.pv_leistung : null) : null;
        const mitPv = pvAn();
        setDisplay('k_ps2', mitPv ? 'none' : '');
        setDisplay('k_ps3', mitPv ? '' : 'none');
        if (mitPv) {
          // Haus → Mast ist die Leitungsrichtung: Einspeisung vorwärts, Bezug rückwärts
          animiere('k_pd3n', r, r > 0);
          animiere('k_pd3s', isNum(pvW) ? Math.round(pvW) : 0, false);
        } else {
          animiere('k_pd', r, r < 0);
          setDisplay('k_psun', r < 0 ? '' : 'none');
        }
      }
      // PV-Erzeugung (pakete/pv.yaml)
      const pa = pvAn();
      const pvW = pa && fresh('pv_leistung') ? S.pv_leistung : null;
      show('k_sol', pa);
      if (pa) {
        setText('k_solv', isNum(pvW) ? Math.round(pvW).toLocaleString('de-DE') : '–');
        { const t = pvInfo().st === 'fehler' ? 'nicht erreichbar · Adresse prüfen' : isNum(S.pv_heute) ? 'heute ' + num(S.pv_heute, 2) + ' kWh' : '';
          if ($('k_sols').textContent !== t) $('k_sols').textContent = t;
          const rot = pvInfo().st === 'fehler' ? 'var(--rd)' : '';
          if ($('k_sols').style.color !== rot) $('k_sols').style.color = rot; }
        // Gesamterzeugung als Pille oben rechts
        show('k_solp', isNum(S.pv_gesamt));
        if (isNum(S.pv_gesamt)) { setText('k_solp', 'Σ ' + num(S.pv_gesamt, 0) + ' kWh'); $('k_solp').title = 'PV gesamt ' + num(S.pv_gesamt, 1) + ' kWh'; }
        // Spitze heute / gestern (pakete/pv.yaml), Balken relativ zum größeren der beiden Werte
        let sp = null;
        try { sp = T.pv_spitzen ? JSON.parse(T.pv_spitzen) : null; } catch (_) { sp = null; }
        const swh = sp && isNum(sp.w[0]) ? sp.w[0] : null, swg = sp && isNum(sp.w[1]) ? sp.w[1] : null;
        show('k_solsp', isNum(swh) || isNum(swg));
        if (isNum(swh) || isNum(swg)) {
          const mx = Math.max(swh || 0, swg || 0) || 1;
          const uhr = ts => ts ? new Date(ts * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
          const wt = v => isNum(v) ? Math.round(v).toLocaleString('de-DE') + ' W' : '–';
          setText('k_sph', wt(swh)); setText('k_spht', isNum(swh) ? uhr(sp.t[0]) : '');
          setText('k_spg', wt(swg)); setText('k_spgt', isNum(swg) ? uhr(sp.t[1]) : '');
          $('k_sphb').style.width = (isNum(swh) ? Math.round(swh / mx * 100) : 0) + '%';
          $('k_spgb').style.width = (isNum(swg) ? Math.round(swg / mx * 100) : 0) + '%';
        }
      }
      // Hausverbrauch: schläft der Wechselrichter, ist er gleich dem Netzbezug – Kachel dann ausblenden
      const hv = pa && fresh('hausverbrauch') ? S.hausverbrauch : null;
      const hvAn = pa && pvInfo().st !== 'schlaeft';
      show('k_hv', hvAn);
      if (hvAn) {
        $('k_hvv').textContent = isNum(hv) ? Math.round(hv).toLocaleString('de-DE') : '–';
        $('k_hvs').textContent = isNum(S.eigenverbrauch_heute) ? 'Eigenverbrauch ' + num(S.eigenverbrauch_heute, 0) + ' %' : '';
      }
      const gestern = k => hist && hist.t && hist.t[0] && isNum(hist[k][0]) ? 'gestern ' + num(hist[k][0], 1) + ' kWh' : '';
      show('k_i', isNum(S.bezug_heute));
      $('k_iv').textContent = num(S.bezug_heute, 2);
      $('k_is').textContent = gestern('i');
      show('k_e', isNum(S.einspeisung_heute));
      $('k_ev').textContent = num(S.einspeisung_heute, 2);
      $('k_es').textContent = gestern('e');
      const f = fresh('netzfrequenz') ? S.netzfrequenz : null;
      const a = ampel().gesamt;
      show('k_f', merk('f', isNum(f)) || !!a);
      $('k_fv').textContent = num(f, 2);
      setHTML('k_fs', a ? `<span style="color:${AMPEL_FARBE[a]}">●</span> Ortsnetz ${AMPEL_WORT[a]}` : '');
      show('k_bg', isNum(S.bezug_gesamt));
      $('k_bgv').textContent = num(S.bezug_gesamt, 1);
      show('k_eg', isNum(S.einspeisung_gesamt));
      $('k_egv').textContent = num(S.einspeisung_gesamt, 1);
      const sichtbar = ['k_p', 'k_sol', 'k_hv', 'k_i', 'k_e', 'k_f', 'k_bg', 'k_eg'].filter(id => !$(id).hidden).length;
      $('kpis').hidden = sichtbar === 0;
      $('kpis').style.setProperty('--kc', sichtbar <= 4 ? Math.max(sichtbar, 1) : 3);   // 4 nebeneinander, 5–6 zu je 3
    }

    function renderPhases() {
      const any = merk('ph', [0, 1, 2].some(i => isNum(phaseW(i)) || isNum(phaseU(i))));
      show('c_ph', any);
      let h = '';
      for (let i = 0; i < 3; i++) {
        const u = phaseU(i), w = phaseW(i);
        const pc = !isNum(u) ? 'p-ne' : (u < 207 || u > 253) ? 'p-rd' : (u < 218.5 || u > 241.5) ? 'p-ye' : 'p-gr';
        h += `<div class="phb" style="--c:${col(w)}"><div class="phh">L${i + 1}${isNum(w) && w < 0 ? `<span style="color:var(--gr)" title="speist ein">${ic(P.solar, 14)}</span>` : ''}</div>
${tacho(w)}<span class="upill ${pc}">${num(u, 1)} V</span></div>`;
      }
      setHTML('ph', h);
    }

    // Spalten: ohne Ortsnetz wandert der Verlauf nach rechts, damit keine Lücke bleibt
    function renderSpalten() {
      const on = !$('c_on').hidden || !$('c_kl').hidden, hist = $('c_hist');
      const ziel = on ? $('col_l') : $('col_r');
      if (hist.parentNode !== ziel) ziel.appendChild(hist);
      if (hist.nextElementSibling !== $('c_st')) hist.after($('c_st'));      // Statistik (zugeklappt) direkt unter dem 7-Tage-Verlauf
      if ($('c_st').nextElementSibling !== $('c_ko')) $('c_st').after($('c_ko'));  // danach Kosten und Monate
      // PC (zwei Spalten): die Monate in die rechte Spalte unter Klima, dort ist neben Kosten und Spitzenleistung Platz.
      // Handy (eine Spalte) und ohne Ortsnetz/Klima: wie bisher unter den Kosten.
      const rechts = on && !matchMedia('(max-width:700px)').matches;
      if (rechts) { if ($('c_kl').nextElementSibling !== $('c_mo')) $('c_kl').after($('c_mo')); }
      else if ($('c_ko').nextElementSibling !== $('c_mo')) $('c_ko').after($('c_mo'));
      const l = [...$('col_l').children].some(c => !c.hidden), r = [...$('col_r').children].some(c => !c.hidden);
      $('col_l').hidden = !l; $('col_r').hidden = !r;
      document.querySelector('.wrap').classList.toggle('eins', !(l && r));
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
      setHTML('bars', asc.length
        ? asc.map(r => `<div title="${day(r.ts).s} · Bezug ${num(r.i, 2)} kWh · Einspeisung ${num(r.e, 2)} kWh">${bar(r.i, 'var(--bl)')}${bar(r.e, 'var(--gr)')}</div>`).join('')
        : '<p class="mut sm" style="margin:auto;text-align:center">Noch keine abgeschlossenen Tage – der erste Balken erscheint nach Mitternacht.</p>');
      setHTML('blab', asc.map(r => `<span>${day(r.ts).wd}</span>`).join(''));
      let si = 0, se = 0;
      rows.forEach(r => { si += r.i || 0; se += r.e || 0; });
      setHTML('hsum', rows.length
        ? `<div class="row" style="font-weight:600;margin-top:6px;border-top:1px solid var(--bd)"><span class="lb"><span style="color:var(--hi)">${ic(P.sum, 16)}</span>Summe ${rows.length} ${rows.length === 1 ? 'Tag' : 'Tage'}</span><span class="num" style="color:var(--bl)">${num(si, 1)}</span><span class="num" style="color:var(--gr)">${num(se, 1)}</span></div>`
        : '');
    }


    // Spitzenleistung heute/gestern (pakete/verlauf.yaml, Text "Spitzen"); Kacheln füllen sich wie Balken:
    // je Richtung bekommt der höhere Wert von heute und gestern die volle Breite
    function renderSpitzen() {
      let sp = null;
      try { sp = T.spitzen ? JSON.parse(T.spitzen) : null; } catch (_) { sp = null; }
      const w = sp && sp.w || [], t = sp && sp.t || [];
      show('c_sp', merk('sp', w.some(isNum)));
      if ($('c_sp').hidden) return;
      const uhr = ts => ts ? new Date(ts * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : '';
      const kw = v => isNum(v) ? (v >= 1000 ? num(v / 1000, 2) + ' kW' : Math.round(v) + ' W') : '–';
      const breite = (v, a, b) => isNum(v) ? Math.round(v / Math.max(a || 0, b || 0, 1) * 100) : 0;
      const kachel = (i, j, c, pfeil, text, gestern) => {
        const v = w[i], an = w[j];
        if (!gestern) return `<div class="spk" style="--c:var(${c})"><i style="width:${breite(v, v, an)}%"></i><div><div class="sl">${ic(P[pfeil], 13)} ${text}</div><div class="sv">${kw(v)}</div><div class="sz">${uhr(t[i]) || '&nbsp;'}</div></div></div>`;
        const d = isNum(v) && isNum(an) ? an - v : null;
        const dt = isNum(d) ? 'heute ' + (d >= 0 ? '+' : '−') + kw(Math.abs(d)) : '&nbsp;';
        return `<div class="spk g" style="--c:var(${c})"><i style="width:${breite(v, v, an)}%"></i><div><div class="sz">Gestern</div><div class="sv">${kw(v)} <span class="sz">${uhr(t[i]).replace(' Uhr', '')}</span></div><div class="sz">${dt}</div></div></div>`;
      };
      setHTML('sp_h', kachel(0, 2, '--bl', 'down', 'Bezug heute') + kachel(1, 3, '--gr', 'up', 'Einspeisung heute'));
      setHTML('sp_g', kachel(2, 0, '--bl', 'down', '', true) + kachel(3, 1, '--gr', 'up', '', true));
    }

    // ---------- Kosten, Monate, Tarife (pakete/monate.yaml) ----------
    const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    const MONK = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
    const ymJahr = ym => Math.floor(ym / 12), ymMon = ym => ym % 12;               // Monat 0–11
    const ymKurz = ym => MONK[ymMon(ym)] + ' ' + ymJahr(ym);
    const ymLang = ym => MON[ymMon(ym)] + ' ' + ymJahr(ym);
    const ymTage = ym => new Date(ymJahr(ym), ymMon(ym) + 1, 0).getDate();
    const tagNr = (y, m, d) => Math.round(Date.UTC(y, m, d) / 864e5);              // m: 0–11
    const browserYm = () => { const d = new Date(); return d.getFullYear() * 12 + d.getMonth(); };
    // „Jetzt“ ist der laufende Monat des Geräts (erster Eintrag der Monatstabelle), nicht die Uhr des Browsers: im Testbetrieb
    // (Zeitreise) liegt das Gerät in einer anderen Zeit
    const jetztYm = () => { const l = monateLesen(); return l.length ? l[0].ym : browserYm(); };
    // letzter gezählter Tag des laufenden Monats: heute, sonst (Gerät in anderer Zeit) der ganze Monat
    const laufTag = m => m.ym === browserYm() ? new Date().getDate() : ymTage(m.ym);
    const euro = v => isNum(v) ? num(v, 2) + ' €' : '–';
    const ct = v => isNum(v) ? num(v, Math.round(v * 100) % 10 ? 2 : 1) + ' ct' : '–';
    // "20261201,29.9,13.5,8.1;…" -> [{ab:'20261201', t:Tagnummer, ap, gp, ev}] aufsteigend
    function tarifeLesen(s) {
      return String(s || '').split(';').map(x => x.split(',')).filter(x => /^\d{8}$/.test(x[0])).map(x => ({
        ab: x[0], t: tagNr(+x[0].slice(0, 4), +x[0].slice(4, 6) - 1, +x[0].slice(6, 8)),
        ap: parseFloat(x[1]), gp: parseFloat(x[2]) || 0, ev: parseFloat(x[3]) || 0
      })).filter(x => isNum(x.ap)).sort((a, b) => a.t - b.t);
    }
    const tarifAm = (tl, t) => { let r = null; for (const x of tl) if (x.t <= t) r = x; return r; };
    const abText = ab => ab.slice(6, 8) + '.' + ab.slice(4, 6) + '.' + ab.slice(0, 4);
    // Monatsliste aus den gespeicherten Monatsanfängen; [0] = laufender Monat
    function monateLesen() {
      let j = null;
      try { j = T.monate ? JSON.parse(T.monate) : null; } catch (_) { j = null; }
      if (!j || !j.k || !j.k[0]) return [];
      const st = j.k.map((k, n) => ({ ym: Math.floor(k / 32), tag: k % 32, i: j.i[n], e: j.e[n], p: j.p ? j.p[n] : null, pa: j.pa ? j.pa[n] : 0 }));
      return st.map((s, n) => {
        const lauf = n === 0, nx = lauf ? null : st[n - 1];
        const pvJetzt = pvAn() && isNum(S.pv_gesamt) ? S.pv_gesamt : null;
        const ende = lauf ? { i: S.bezug_gesamt, e: S.einspeisung_gesamt, p: pvJetzt, tag: 0 } : (nx.ym === s.ym + 1 ? nx : null);
        const diff = (a, b) => isNum(a) && isNum(b) && a >= b - 0.001 ? a - b : null;
        const m = { ym: s.ym, zi: s.i, ze: s.e, zp: s.p, ab: s.tag > 1 ? s.tag : 0, lauf, bisNach: ende && !lauf && ende.tag > 1 ? ende.tag : 0,
          b: ende ? diff(ende.i, s.i) : null, e: ende ? diff(ende.e, s.e) : null, pv: ende ? diff(ende.p, s.p) : null,
          pvAb: s.pa > 1 && s.pa > (s.tag > 1 ? s.tag : 0) ? s.pa : 0 };
        // Eigenverbrauch und Verbrauch ohne PV nur, wenn PV denselben Zeitraum abdeckt wie der Zähler
        m.eigen = isNum(m.pv) && isNum(m.e) && !m.pvAb ? Math.max(0, m.pv - m.e) : null;
        m.haus = isNum(m.eigen) && isNum(m.b) ? m.b + m.eigen : null;
        return m;
      });
    }
    // Kosten eines Monats: je Tag der gültige Tarif (anteilig bei Wechsel), Grundpreis je Tag = Monatspreis / Tage
    function monatKosten(m, tl) {
      if (!tl.length || !isNum(m.b)) return null;
      const y = ymJahr(m.ym), mo = ymMon(m.ym), D = ymTage(m.ym);
      const von = m.ab || 1, bis = m.lauf ? laufTag(m) : D;
      let n = 0, ap = 0, ev = 0, gp = 0; const benutzt = new Set();
      for (let d = von; d <= bis; d++) {
        const t = tarifAm(tl, tagNr(y, mo, d));
        if (!t) return null;
        n++; ap += t.ap; ev += t.ev; gp += t.gp / D; benutzt.add(t.ab);
      }
      if (!n) return null;
      ap /= n; ev /= n;
      return { k: m.b * ap / 100 + gp, v: isNum(m.e) ? m.e * ev / 100 : null, ap, ev, gp, wechsel: benutzt.size > 1,
        g: isNum(m.eigen) ? m.eigen * ap / 100 : null };      // gespart durch PV-Eigenverbrauch
    }
    // Kosten eines einzelnen Tages (Bezug kWh, Datum als Unix-Zeit) inkl. Grundpreis-Anteil
    function tagKosten(kwh, ts, tl) {
      if (!isNum(kwh)) return null;
      const d = new Date(ts * 1000), t = tarifAm(tl, tagNr(d.getFullYear(), d.getMonth(), d.getDate()));
      if (!t) return null;
      return { k: kwh * t.ap / 100 + t.gp / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), t };
    }

    function renderKosten() {
      const tl = tarifeLesen(T.tarife), ms = monateLesen();
      const da = !!E.tarife && (isNum(S.bezug_gesamt) || ms.length > 0);
      show('c_ko', da);
      if (!da) return;
      show('ko_leer', !tl.length); show('ko_inh', tl.length > 0);
      if (!tl.length) return;
      const jetzt = Date.now() / 1000;
      const heute = tagKosten(S.bezug_heute, jetzt, tl);
      let gestern = null, sieben = 0, n7 = 0;
      if (hist && hist.t) for (let k = 0; k < 7; k++) {
        if (!hist.t[k]) continue;
        const x = tagKosten(hist.i[k], hist.t[k], tl);
        if (k === 0) gestern = x;
        if (x) { sieben += x.k; n7++; }
      }
      const m0 = ms[0] && ms[0].ym === jetztYm() ? ms[0] : null;
      const km = m0 ? monatKosten(m0, tl) : null;
      const vm = ms[1] && ms[1].ym === jetztYm() - 1 ? ms[1] : null, kv = vm ? monatKosten(vm, tl) : null;
      const kach = (titel, v, unter) => `<div class="t"><div class="tl">${titel}</div><div class="tv">${euro(v)}</div><div class="ku">${unter || '&nbsp;'}</div></div>`;
      const tHeute = tarifAm(tl, tagNr(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
      setHTML('ko_tiles',
        kach('Heute', heute && heute.k, isNum(S.bezug_heute) ? num(S.bezug_heute, 2) + ' kWh' : '') +
        kach('Gestern', gestern && gestern.k, gestern ? num(hist.i[0], 2) + ' kWh' : '') +
        kach(n7 ? 'Letzte ' + n7 + ' Tage' : '7 Tage', n7 ? sieben : null, n7 ? 'ohne heute' : '') +
        kach('Dieser Monat', km && km.k, m0 && isNum(m0.b) ? num(m0.b, 1) + ' kWh' + (m0.ab ? ' · ab ' + m0.ab + '.' : ' · bis jetzt') : '') +
        kach('Vormonat', kv && kv.k, vm && isNum(vm.b) ? num(vm.b, 1) + ' kWh' + (vm.ab ? ' · ab ' + vm.ab + '.' : '') : 'noch keine Daten') +
        (km && isNum(km.g)
          ? kach('Gespart durch PV', km.g + (km.v || 0), ymKurz(m0.ym) + ' · ' + num(m0.eigen, 1) + ' kWh selbst genutzt' + (km.v ? ' · Vergütung ' + euro(km.v) : ''))
          : kach('Vergütung Monat', km && km.v, m0 && isNum(m0.e) ? num(m0.e, 1) + ' kWh eingespeist' : '')));
      const zs = (a, b) => isNum(a) ? num(a, 2) + (isNum(b) ? ' → ' + num(b, 2) : '') + ' kWh' : '–';
      const stand = '<small class="zst">' + (m0 && m0.ab ? 'Stand ab ' + m0.ab + '. → jetzt' : 'Stand am 1. → jetzt') + '</small>';
      setHTML('ko_zs', m0 ? zs(m0.zi, S.bezug_gesamt) + '<br>' + stand : zs(S.bezug_gesamt));
      show('ko_zse_r', m0 && isNum(m0.ze));
      if (m0) setHTML('ko_zse', zs(m0.ze, S.einspeisung_gesamt) + '<br>' + stand);
      setText('ko_hint', tHeute ? 'Tarif seit ' + abText(tHeute.ab) + ': ' + ct(tHeute.ap).replace(' ct', ' ct/kWh') + ' · Grundpreis ' + euro(tHeute.gp) + '/Monat' +
        (tHeute.ev ? ' · Vergütung ' + ct(tHeute.ev).replace(' ct', ' ct/kWh') : '') + '. Kosten mit Grundpreis-Anteil.' : '');
    }

    // Statistik: Summen aus den Tageswerten (/tage.csv) für einen frei wählbaren Zeitraum, als Tage, Wochen oder Monate
    let stModell = null, stTage = null, stZeit = 0, stLaedt = false, stFehler = '', stSel = '', stEnde = true, stAuf = '', stEin = 'kwh';
    const stP = n => String(n).padStart(2, '0');
    function stPreset(p) {
      if (!stTage || !stTage.length) return;
      const a = stTage[0].d, z = stTage[stTage.length - 1].d, y = +z.slice(0, 4), m = +z.slice(5, 7);
      let v = a, b = z;
      if (p === '12m') { const t = y * 12 + (m - 1) - 11; v = Math.floor(t / 12) + '-' + stP(t % 12 + 1) + '-01'; }
      else if (p === 'jahr') v = y + '-01-01';
      else if (p === 'vorjahr') { v = (y - 1) + '-01-01'; b = (y - 1) + '-12-31'; }
      $('st_von').value = v; $('st_bis').value = b; stNeu();
    }
    function stNeu() { stSel = ''; stEnde = true; stAuf = ''; renderStatistik(); }
    async function stLaden() {
      if (stLaedt) return;
      stLaedt = true;
      try { stTage = await tageHolen(); stFehler = ''; }
      catch (err) { stFehler = err.message; if (!stTage) stTage = []; }
      stZeit = Date.now(); stLaedt = false;
      if (stTage.length) {
        const a = stTage[0].d, z = stTage[stTage.length - 1].d;
        for (const id of ['st_von', 'st_bis']) { $(id).min = a; $(id).max = z; }
        if (!$('st_von').value || !$('st_bis').value) { stPreset('12m'); return; }
      }
      renderStatistik();
    }
    // Schlüssel, Name und Achsenbeschriftung eines Tages für die gewählte Auflösung
    function stSchl(d, g) {
      const y = +d.slice(0, 4), mo = +d.slice(5, 7) - 1, dd = +d.slice(8, 10);
      if (g === 'tag') {
        const w = WD[new Date(y, mo, dd).getDay()];
        return { key: d, name: w + ' ' + stP(dd) + '.' + stP(mo + 1) + '.' + y, lab: dd + '.<br>' + w + (dd === 1 ? '<br>' + MONK[mo] : '') };
      }
      if (g === 'woche') {
        const t = Date.UTC(y, mo, dd), mo0 = t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5, so = new Date(mo0 + 6 * 864e5), m0 = new Date(mo0);
        const th = new Date(mo0 + 3 * 864e5), kw = Math.floor((th - Date.UTC(th.getUTCFullYear(), 0, 1)) / 864e5 / 7) + 1;
        const tx = x => stP(x.getUTCDate()) + '.' + stP(x.getUTCMonth() + 1) + '.';
        return { key: m0.toISOString().slice(0, 10), name: 'KW ' + kw + ' · ' + tx(m0) + ' – ' + tx(so) + so.getUTCFullYear(), lab: 'KW' + kw + '<br>' + tx(m0) };
      }
      return { key: d.slice(0, 7), name: MONK[mo] + ' ' + y, lab: MONK[mo] + (mo === 0 ? '<br>' + y : '') };
    }
    function stRechne(g, tl) {
      let v = $('st_von').value || '0000-00-00', b = $('st_bis').value || '9999-99-99';
      if (v > b) [v, b] = [b, v];
      const M = new Map(); let ohne = 0, d0 = '', d1 = '';
      const ad = (o, k, x) => { if (isNum(x)) o[k] = (o[k] || 0) + x; };
      for (const t of stTage) {
        if (t.d < v || t.d > b) continue;
        if (!d0) d0 = t.d;
        d1 = t.d;
        const sc = stSchl(t.d, g);
        let m = M.get(sc.key);
        if (!m) M.set(sc.key, m = { key: sc.key, name: sc.name, lab: sc.lab, b: null, e: null, p: null, ei: 0, pq: 0, bq: 0, k: null, v: null, g: null });
        ad(m, 'b', t.b); ad(m, 'e', t.e); ad(m, 'p', t.p);
        const eigen = isNum(t.p) && isNum(t.e) ? Math.max(0, t.p - t.e) : null;
        if (eigen !== null && isNum(t.b)) { m.ei += eigen; m.pq += t.p; m.bq += t.b; }
        const y = +t.d.slice(0, 4), mo = +t.d.slice(5, 7) - 1, tar = tl.length ? tarifAm(tl, tagNr(y, mo, +t.d.slice(8, 10))) : null;
        if (!tar) { if (tl.length && isNum(t.b)) ohne++; continue; }
        const D = new Date(y, mo + 1, 0).getDate();
        if (isNum(t.b)) ad(m, 'k', t.b * tar.ap / 100 + tar.gp / D);
        if (isNum(t.e)) ad(m, 'v', t.e * tar.ev / 100);
        if (eigen !== null) ad(m, 'g', eigen * tar.ap / 100);
      }
      return { ms: [...M.values()], ohne, d0, d1 };
    }
    // Druckansicht: eigener Block #druck, im Druck sieht man nur ihn (CSS @media print)
    const stEsc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function stSvg(M) {
      const n = M.ms.length, W = 700, H = 200, L = 40, R = 6, T = 8, B = 34, pw = W - L - R, ph = H - T - B, gw = pw / n, nb = M.pv ? 3 : 2;
      const bw = Math.max(1.5, Math.min(14, (gw - 3) / nb)), farbe = ['#2563eb', '#16a34a', '#ca8a04'], ks = [M.w1, M.w2, M.w3];
      const ax = x => num(x, x < 100 && x % 1 ? 1 : 0), step = Math.ceil(n / 20);
      let o = `<svg viewBox="0 0 ${W} ${H}" width="100%" font-size="9" font-family="system-ui,sans-serif">`;
      for (let i = 0; i <= 2; i++) { const y = T + ph - ph * i / 2; o += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#ccc"/><text x="${L - 4}" y="${y + 3}" text-anchor="end" fill="#444">${ax(M.hoch * i / 2)}</text>`; }
      M.ms.forEach((m, i) => {
        const x0 = L + i * gw + (gw - bw * nb) / 2;
        for (let j = 0; j < nb; j++) { const v = m[ks[j]], h = isNum(v) ? Math.min(ph, v / M.hoch * ph) : 0; o += `<rect x="${(x0 + j * bw).toFixed(1)}" y="${(T + ph - h).toFixed(1)}" width="${(bw - .6).toFixed(1)}" height="${h.toFixed(1)}" fill="${farbe[j]}"/>`; }
        if (i % step === 0) m.lab.split('<br>').slice(0, 2).forEach((t, k) => { o += `<text x="${(L + i * gw + gw / 2).toFixed(1)}" y="${T + ph + 11 + k * 10}" text-anchor="middle" fill="#444">${t}</text>`; });
      });
      return o + '</svg>';
    }
    function stDruckBauen() {
      const M = stModell;
      const { znr, adr } = druckKopfDaten();
      const kw = x => !isNum(x) ? '–' : num(x, 1), eu = x => isNum(x) ? num(x, 2) : '–';
      const sNr = tagNr(+M.d0.slice(0, 4), +M.d0.slice(5, 7) - 1, +M.d0.slice(8, 10)), eNr = tagNr(+M.d1.slice(0, 4), +M.d1.slice(5, 7) - 1, +M.d1.slice(8, 10));
      const tar = M.tl.filter((t, i) => t.t <= eNr && (i === M.tl.length - 1 || M.tl[i + 1].t > sNr));
      const kach = (t, w, u) => `<div><small>${t}</small><b>${w}</b> ${u}</div>`, S = M.sum;
      const kp = [kach('Bezug', kw(S.b), 'kWh'), kach('Einspeisung', kw(S.e), 'kWh')];
      if (M.pv) kp.push(kach('PV-Erzeugung', kw(S.p), 'kWh'), kach('Selbst genutzt', kw(S.ei), 'kWh'), kach('Eigenverbrauchsquote', isNum(M.quote) ? num(M.quote, 0) : '–', '%'), kach('Autarkiegrad', isNum(M.autark) ? num(M.autark, 0) : '–', '%'));
      if (M.mitEuro) kp.push(kach('Kosten inkl. Grundpreis', eu(S.k), '€'), kach('Vergütung', eu(S.v), '€'), ...(M.pv ? [kach('Gespart durch PV', eu(S.g), '€')] : []));
      const kopf = ['Zeitraum', 'Bezug kWh', 'Einsp. kWh'].concat(M.pv ? ['PV kWh', 'selbst genutzt kWh'] : []).concat(M.mitEuro ? ['Kosten €', 'Vergütung €'].concat(M.pv ? ['gespart €'] : []) : []);
      const zeile = (m, cls) => `<tr${cls ? ' class="' + cls + '"' : ''}><td>${stEsc(m.name)}</td><td>${kw(m.b)}</td><td>${kw(m.e)}</td>` + (M.pv ? `<td>${kw(m.p)}</td><td>${kw(m.ei)}</td>` : '') +
        (M.mitEuro ? `<td>${eu(m.k)}</td><td>${eu(m.v)}</td>` + (M.pv ? `<td>${eu(m.g)}</td>` : '') : '') + '</tr>';
      const lg = M.eur ? ['Kosten', 'Vergütung', 'Gespart durch PV'] : ['Bezug', 'Einspeisung', 'PV-Erzeugung'], fb = ['#2563eb', '#16a34a', '#ca8a04'];
      const gname = { tag: 'Tage', woche: 'Wochen', monat: 'Monate' }[M.g];
      return `<h1>Stromzähler – Statistik</h1><p class="dm">${ymdText(M.d0)} – ${ymdText(M.d1)} · ${M.nTage} Tage · Auswertung nach ${gname}<br>` +
        (znr ? 'Zählernummer: <b>' + stEsc(znr) + '</b><br>' : '') + (adr ? stEsc(adr) + '<br>' : '') + 'Erstellt am ' + new Date().toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + '</p>' +
        (tar.length ? '<h2>Tarif</h2><table><thead><tr><th>Gültig ab</th><th>Arbeitspreis</th><th>Grundpreis</th><th>Vergütung</th></tr></thead>' +
          tar.map(t => `<tr><td>${abText(t.ab)}</td><td>${ct(t.ap).replace(' ct', ' ct/kWh')}</td><td>${euro(t.gp)}/Monat</td><td>${ct(t.ev).replace(' ct', ' ct/kWh')}</td></tr>`).join('') + '</table>' : '') +
        '<h2>Kennzahlen</h2><div class="dk">' + kp.join('') + '</div>' +
        '<h2>Verlauf</h2><div class="dl">' + lg.slice(0, M.pv ? 3 : 2).map((t, i) => `<span><i style="background:${fb[i]}"></i>${t}</span>`).join('') + `<span>in ${M.eur ? '€' : 'kWh'}</span></div>` + stSvg(M) +
        '<h2>Werte</h2><table><thead><tr>' + kopf.map(k => `<th>${k}</th>`).join('') + '</tr></thead>' + M.ms.map(m => zeile(m)).join('') +
        zeile({ name: 'Summe', b: S.b, e: S.e, p: S.p, ei: S.ei, k: S.k, v: S.v, g: S.g }, 'sm') + '</table>' +
        '<p class="fn">Werte aus den Tagesständen des Stromzählers (Lesekopf am ESP), Tage ohne Messwert zählen nicht. ' + (M.g === 'tag' ? '' : 'Erste und letzte ' + (M.g === 'woche' ? 'Woche' : 'Monat') + ' nur für die gewählten Tage. ') +
        (M.pv ? 'Selbst genutzt = PV-Erzeugung − Einspeisung; Eigenverbrauchsquote = selbst genutzt ÷ PV-Erzeugung; Autarkiegrad = selbst genutzt ÷ (selbst genutzt + Bezug). ' : '') +
        (M.mitEuro ? 'Kosten = Bezug × Arbeitspreis + Grundpreis ÷ Tage des Monats; Vergütung = Einspeisung × Vergütungssatz' + (M.pv ? '; gespart = selbst genutzt × Arbeitspreis' : '') + '.' + (M.ohne ? ' Für ' + M.ohne + ' Tage ohne gültigen Tarif fehlen die €-Werte.' : '') : '') +
        ' Eigene Auswertung, keine Abrechnung des Netzbetreibers oder Versorgers.</p>';
    }
    function stDruck() {
      if (!stModell) return;
      druckAus(stDruckBauen());
    }
    // Druckansicht ausgeben: eigener Block #druck, im Druck sieht man nur ihn (CSS @media print)
    function druckAus(html) {
      let el = $('druck');
      if (!el) { el = document.createElement('div'); el.id = 'druck'; document.body.appendChild(el); }
      el.innerHTML = html;
      document.body.classList.add('drk');
      const ende = () => { document.body.classList.remove('drk'); window.removeEventListener('afterprint', ende); };
      window.addEventListener('afterprint', ende);
      window.print();
    }
    function renderStatistik() {
      show('c_st', !!E.monate);
      if ($('c_st').hidden || $('st_body').hidden) return;      // zugeklappt: nichts laden, nichts rechnen
      if (!stLaedt && !document.hidden && Date.now() - stZeit > 300000) stLaden();
      const leer = t => { setHTML('st_tiles', ''); setHTML('st_leg', ''); setHTML('st_ch', ''); setText('st_det', ''); setText('st_hint', t); };
      if (!stTage) { leer('Tageswerte werden geladen …'); return; }
      if (stFehler && !stTage.length) { leer('Keine Tageswerte: ' + stFehler); return; }
      if (!stTage.length) { leer('Es gibt noch keine Tageswerte (sie beginnen mit dem ersten Tag dieser Version).'); return; }
      const v0 = $('st_von').value, b0 = $('st_bis').value;
      const nT = v0 && b0 ? Math.abs(Date.parse(b0) - Date.parse(v0)) / 864e5 + 1 : 365;
      const g = stAuf || (nT <= 31 ? 'tag' : nT <= 190 ? 'woche' : 'monat');
      const tl = tarifeLesen(T.tarife);
      const { ms, ohne, d0, d1 } = stRechne(g, tl);
      if (!ms.length) { leer('Für diesen Zeitraum gibt es keine Tageswerte.'); return; }
      const pv = ms.some(m => m.p !== null && m.p > 0);
      const mitEuro = tl.length > 0 && ms.some(m => m.k !== null);
      const eur = mitEuro && stEin === 'eur';
      show('st_se', mitEuro);
      document.querySelectorAll('[data-sg]').forEach(x => x.classList.toggle('on', x.dataset.sg === g));
      document.querySelectorAll('[data-se]').forEach(x => x.classList.toggle('on', x.dataset.se === (eur ? 'eur' : 'kwh')));
      const sum = { b: 0, e: 0, p: 0, ei: 0, pq: 0, bq: 0, k: 0, v: 0, g: 0 };
      for (const m of ms) for (const k of Object.keys(sum)) sum[k] += m[k] || 0;
      const nTage = (() => { let n = 0; const v = $('st_von').value || '0000', b = $('st_bis').value || '9999'; for (const t of stTage) if (t.d >= (v < b ? v : b) && t.d <= (v < b ? b : v)) n++; return n; })();
      const quote = pv && sum.pq > 0 ? sum.ei / sum.pq * 100 : null, autark = pv && sum.ei + sum.bq > 0 ? sum.ei / (sum.ei + sum.bq) * 100 : null;
      const kw = x => !isNum(x) ? '–' : num(x, x >= 100 ? 0 : 1);
      const kach = (t, w, u, unter) => `<div class="t"><div class="tl">${t}</div><div class="tv">${w}${u ? '<small> ' + u + '</small>' : ''}</div><div class="ku">${unter || '&nbsp;'}</div></div>`;
      const eu = x => euro(x).replace(' €', '');
      setHTML('st_tiles', kach('Bezug', kw(sum.b), 'kWh', nTage + (nTage === 1 ? ' Tag' : ' Tage')) + kach('Einspeisung', kw(sum.e), 'kWh') +
        (pv ? kach('PV-Erzeugung', kw(sum.p), 'kWh') + kach('Selbst genutzt', kw(sum.ei), 'kWh', 'Eigenverbrauch') +
          kach('Eigenverbrauchsquote', isNum(quote) ? num(quote, 0) : '–', '%', 'der PV-Erzeugung') + kach('Autarkiegrad', isNum(autark) ? num(autark, 0) : '–', '%', 'des Verbrauchs von PV') : '') +
        (mitEuro ? kach('Kosten', eu(sum.k), '€', ohne ? ohne + ' Tage ohne Tarif' : 'inkl. Grundpreis') + (sum.v > 0 || !pv ? kach('Vergütung', eu(sum.v), '€', 'für Einspeisung') : '') +
          (pv ? kach('Gespart durch PV', eu(sum.g), '€', 'selbst genutzt × Arbeitspreis') : '') : ''));
      const cb = 'var(--bl)', ce = 'var(--gr)', cp = 'var(--pv)';
      setHTML('st_leg', eur
        ? `<span><b style="background:${cb}"></b>Kosten</span><span><b style="background:${ce}"></b>Vergütung</span>` + (pv ? `<span><b style="background:${cp}"></b>Gespart durch PV</span>` : '') + '<span style="margin-left:auto">in €</span>'
        : `<span><b style="background:${cb}"></b>Bezug</span><span><b style="background:${ce}"></b>Einspeisung</span>` + (pv ? `<span><b style="background:${cp}"></b>PV-Erzeugung</span>` : '') + '<span style="margin-left:auto">in kWh</span>');
      const w1 = eur ? 'k' : 'b', w2 = eur ? 'v' : 'e', w3 = eur ? 'g' : 'p';
      const nice = x => { if (x <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
      const hoch = nice(Math.max(0, ...ms.map(m => Math.max(m[w1] || 0, m[w2] || 0, pv ? m[w3] || 0 : 0))));
      const ax = x => num(x, x < 100 && x % 1 ? 1 : 0);
      stModell = { ms, g, pv, mitEuro, eur, sum, quote, autark, nTage, ohne, tl, d0, d1, hoch, w1, w2, w3 };
      if (!ms.some(m => m.key === stSel)) stSel = ms[ms.length - 1].key;
      const bal = (x, c) => `<i style="height:${isNum(x) ? Math.min(100, x / hoch * 100) : 0}%;background:${c};${isNum(x) && x > 0 ? '' : 'min-height:0'}"></i>`;
      const f = x => eur ? euro(x) : kw(x) + ' kWh';
      const tip = m => m.name + ' · ' + (eur ? 'Kosten ' + f(m.k) + ' · Vergütung ' + f(m.v) + (pv ? ' · gespart ' + f(m.g) : '') : 'Bezug ' + f(m.b) + ' · Einspeisung ' + f(m.e) + (pv ? ' · PV ' + f(m.p) : ''));
      const mw = g === 'tag' ? 26 : 30, w = ms.length * mw;
      const grp = ms.map(m => `<div class="stg${m.key === stSel ? ' sel' : ''}" data-k="${m.key}" style="min-width:${mw}px" title="${tip(m)}">${bal(m[w1], cb)}${bal(m[w2], ce)}${pv ? bal(m[w3], cp) : ''}</div>`).join('');
      const lab = ms.map(m => `<span style="min-width:${mw}px">${m.lab}</span>`).join('');
      const sc0 = $('st_ch').querySelector('.sts'), x0 = sc0 ? sc0.scrollLeft : null;
      setHTML('st_ch', `<div class="stw"><div class="stl"><span>${ax(hoch)}</span><span>${ax(hoch / 2)}</span><span>0</span></div><div class="stgr"><i></i><i></i><i></i></div>` +
        `<div class="sts"><div class="stb" style="min-width:${w}px">${grp}</div><div class="stm" style="min-width:${w}px">${lab}</div></div></div>`);
      const sc = $('st_ch').querySelector('.sts');
      if (sc) { if (stEnde || x0 === null) { sc.scrollLeft = sc.scrollWidth; stEnde = false; } else sc.scrollLeft = x0; }
      const m = ms.find(x => x.key === stSel);
      const qm = pv && m.pq > 0 ? m.ei / m.pq * 100 : null, am = pv && m.ei + m.bq > 0 ? m.ei / (m.ei + m.bq) * 100 : null;
      setHTML('st_det', `<b>${m.name}</b> · Bezug ${kw(m.b)} kWh · Einspeisung ${kw(m.e)} kWh` +
        (pv ? ` · PV ${kw(m.p)} kWh<br>Selbst genutzt ${kw(m.ei)} kWh · Eigenverbrauchsquote ${isNum(qm) ? num(qm, 0) + ' %' : '–'} · Autarkiegrad ${isNum(am) ? num(am, 0) + ' %' : '–'}` : '') +
        (mitEuro ? `<br>Kosten ${euro(m.k)} · Vergütung ${euro(m.v)}` + (pv ? ` · gespart ${euro(m.g)}` : '') : ''));
      setText('st_hint', 'Summen aus den Tageswerten' + (g === 'tag' ? '' : g === 'woche' ? ' · erste und letzte Woche nur anteilig' : ' · erster und letzter Monat nur anteilig') + ' · Balken antippen für Einzelwerte' +
        (ohne ? ' · für ' + ohne + ' Tage ohne gültigen Tarif fehlen die €-Werte' : '') + '');
    }

    function renderMonate() {
      const ms = monateLesen(), tl = tarifeLesen(T.tarife);
      show('c_mo', !!E.monate && ms.length > 0);
      if ($('c_mo').hidden) return;
      const mitPv = ms.some(m => isNum(m.pv));
      const zeilen = ms.map(m => {
        const k = monatKosten(m, tl);
        const pvz = !mitPv ? '' : `<td>${isNum(m.pv) ? num(m.pv, 1) + '' : '–'}${isNum(m.eigen) ? `<span class="u">eigen ${num(m.eigen, 1)}${k && isNum(k.g) ? ' · ' + euro(k.g) : ''}</span>` : m.pvAb ? `<span class="u">ab ${m.pvAb}.</span>` : ''}</td>`;
        const notiz = [m.lauf ? 'bis jetzt' : '', m.ab ? 'ab ' + m.ab + '.' : '', m.bisNach ? 'bis ' + m.bisNach + '. ' + MONK[(ymMon(m.ym) + 1) % 12] : ''].filter(Boolean).join(' · ');
        const ksub = k ? ct(k.ap) + (k.wechsel ? ' · anteilig' : '') + (isNum(k.v) && k.v > 0 ? ' · −' + euro(k.v) : '') : (tl.length ? '' : 'kein Tarif');
        return `<tr${m.lauf ? ' class="cur"' : ''}><td>${ymKurz(m.ym)}${notiz ? `<span class="u">${notiz}</span>` : ''}</td><td class="stc">${num(m.zi, 2)}${isNum(m.ze) ? `<span class="u">Einsp. ${num(m.ze, 2)}</span>` : ''}</td>` +
          `<td>${isNum(m.b) ? num(m.b, 1) + '' : '–'}</td><td>${isNum(m.e) ? num(m.e, 1) + '' : '–'}</td>${pvz}<td>${k ? euro(k.k) : '–'}${ksub ? `<span class="u">${ksub}</span>` : ''}</td></tr>`;
      }).join('');
      $('mo_tab').classList.toggle('pv', mitPv);
      setHTML('mo_tab', `<tr><th>Monat</th><th class="stc">Stand am 1.</th><th>Bezug kWh</th><th>Einsp. kWh</th>${mitPv ? '<th title="PV-Erzeugung; darunter selbst genutzt und was das gespart hat">PV kWh</th>' : ''}<th>Kosten</th></tr>${zeilen}`);
      const erst = ms[ms.length - 1];
      setText('mo_hint', 'Zählerstände in kWh · Kosten inkl. Grundpreis, Einspeisevergütung darunter · aufgezeichnet seit ' + ymKurz(erst.ym) +
        (erst.ab ? ' (' + erst.ab + '.)' : '') + ', bis zu 24 Monate');
      // Tariftabelle (nur lesen; bearbeiten unter Einstellungen · Tarife)
      const akt = tarifAm(tl, tagNr(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
      setHTML('mo_tar', tl.length
        ? `<tr><th>Gültig ab</th><th>Arbeitspr.</th><th>Grundpr.</th><th>Vergütung</th></tr>` + tl.slice().reverse().map(t =>
          `<tr><td>${abText(t.ab)}${t === akt ? '<span class="chip">aktuell</span>' : ''}</td><td>${ct(t.ap)}</td><td>${euro(t.gp)}</td><td>${ct(t.ev)}</td></tr>`).join('')
        : '<tr><td class="mut sm" style="text-align:left;white-space:normal">Noch kein Tarif eingetragen.</td></tr>');
      // Auswahl für den Export: nur neu bauen, wenn sich die Monate ändern
      const yms = ms.map(m => m.ym).sort((a, b) => a - b);
      const sig = yms.join(',');
      if ($('ex_von')._sig !== sig) {
        $('ex_von')._sig = sig;
        const alt = { v: $('ex_von').value, b: $('ex_bis').value };
        exYms = yms;
        const opt = yms.map(ym => `<option value="${ym}">${ymKurz(ym)}</option>`).join('');
        $('ex_von').innerHTML = opt; $('ex_bis').innerHTML = opt;
        $('ex_von').value = yms.includes(+alt.v) ? alt.v : String(yms[0]);
        $('ex_bis').value = yms.includes(+alt.b) ? alt.b : String(yms[yms.length - 1]);
      }
    }

    let exYms = [];      // Monate der Monatstabelle (für die Monatsübersicht)
    const ymdText = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
    // Tageswerte vom ESP: Zeilen { d, b, e, p, h }, älteste zuerst
    async function tageHolen() {
      const r = await fetch('/tage.csv', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 401 ? 'kein Zugriff (Passwort?)' : r.status === 404 ? 'diese Firmware speichert noch keine Tageswerte' : 'HTTP ' + r.status);
      const zahl = x => x === '' || x == null ? null : parseFloat(x.replace(',', '.'));
      return (await r.text()).replace(/^\uFEFF/, '').split(/\r?\n/).slice(1).filter(Boolean).map(l => {
        const f = l.split(';');
        return { d: f[0], b: zahl(f[1]), e: zahl(f[2]), p: zahl(f[3]), h: f[4] || '' };
      });
    }
    // ---- Zählerstände an beliebigen Tagen (0:00 Uhr) aus den Monatsständen und den Tageswerten ----
    // Anker: Stand am Monatsersten (bzw. am Starttag der Aufzeichnung) und heute 0:00 (jetzt minus „heute“).
    // Vorwärts vom letzten Anker davor oder rückwärts vom nächsten danach; fehlt dazwischen ein Tag, gilt der Stand als ungenau.
    const isoTag = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    function zsAnker() {
      const a = [];
      for (const m of monateLesen()) if (isNum(m.zi)) a.push({ d: isoTag(ymJahr(m.ym), ymMon(m.ym), m.ab || 1), b: m.zi, e: isNum(m.ze) ? m.ze : null });
      const h = new Date();
      if (isNum(S.bezug_gesamt) && isNum(S.bezug_heute))
        a.push({ d: isoTag(h.getFullYear(), h.getMonth(), h.getDate()), b: S.bezug_gesamt - S.bezug_heute,
          e: isNum(S.einspeisung_gesamt) && isNum(S.einspeisung_heute) ? S.einspeisung_gesamt - S.einspeisung_heute : null });
      return a.sort((x, y) => x.d < y.d ? -1 : x.d > y.d ? 1 : 0);
    }
    const tagPlus = (d, n) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 864e5); return t.toISOString().slice(0, 10); };
    function zsAm(d, anker, tage) {
      const vor = anker.filter(a => a.d <= d).pop(), nach = anker.find(a => a.d >= d);
      const summe = (von, bis) => {   // Tage von (einschl.) bis bis (ausschl.)
        let b = 0, e = 0, ok = true;
        for (let x = von; x < bis; x = tagPlus(x, 1)) {
          const t = tage.get(x);
          if (!t || !isNum(t.b) || t.h) ok = false;
          if (t && isNum(t.b)) b += t.b;
          if (t && isNum(t.e)) e += t.e;
        }
        return { b, e, ok };
      };
      const mit = (a, s, vz) => ({ b: a.b + vz * s.b, e: isNum(a.e) ? a.e + vz * s.e : null });
      if (vor) { const s = summe(vor.d, d); if (s.ok) return Object.assign(mit(vor, s, 1), { ok: true }); }
      if (nach) { const s = summe(d, nach.d); if (s.ok) return Object.assign(mit(nach, s, -1), { ok: true }); }
      if (vor) return Object.assign(mit(vor, summe(vor.d, d), 1), { ok: false });
      if (nach) return Object.assign(mit(nach, summe(d, nach.d), -1), { ok: false });
      return null;
    }
    let zsTage = null, zsZeit = 0;
    async function zsDaten() {
      if (!zsTage || Date.now() - zsZeit > 30000) {
        const z = await tageHolen();
        zsTage = new Map(z.map(t => [t.d, t])); zsTage.erster = z.length ? z[0].d : null; zsZeit = Date.now();
      }
      return { tage: zsTage, anker: zsAnker() };
    }
    // Datumsgrenzen der Eingabefelder: vom ersten Anker bzw. ersten Tageswert bis heute
    async function zsGrenzen() {
      try {
        const { tage, anker } = await zsDaten();
        const h = new Date(), heute = isoTag(h.getFullYear(), h.getMonth(), h.getDate());
        const erst = [anker.length ? anker[0].d : null, tage.erster].filter(Boolean).sort()[0] || heute;
        for (const id of ['zs_tag', 'zs_von', 'zs_bis']) { $(id).min = erst; $(id).max = heute; }
        if (!$('zs_von').value) $('zs_von').value = erst;
        if (!$('zs_bis').value) $('zs_bis').value = heute;
        if (!$('zs_tag').value) $('zs_tag').value = heute;
      } catch (err) { exZiel = 'ex'; exMeldung('Fehler: ' + err.message, 'var(--rd)'); }
    }
    async function stichtag() {
      const d = $('zs_tag').value;
      if (!d) { setText('zs_aus', ''); return; }
      let r;
      try { const { tage, anker } = await zsDaten(); r = zsAm(d, anker, tage); }
      catch (err) { setText('zs_aus', 'Fehler: ' + err.message); return; }
      if (!r) { setText('zs_aus', 'Für diesen Tag gibt es keinen Zählerstand.'); return; }
      const w = zg();
      setHTML('zs_aus', [w.b ? `<b>${num(r.b, 2)} kWh</b> Bezug` : '', w.e && isNum(r.e) ? `<b>${num(r.e, 2)} kWh</b> Einspeisung` : ''].filter(Boolean).join(' · ') +
        (r.ok ? '' : ' <span style="color:var(--or)">· ungenau, an Tagen dazwischen fehlen Werte</span>'));
    }
    async function csvZaehlerstaende() {
      let v = $('zs_von').value, b = $('zs_bis').value;
      if (!v || !b) { await zsGrenzen(); v = $('zs_von').value; b = $('zs_bis').value; }
      if (v > b) [v, b] = [b, v];
      exMeldung('Zählerstände werden berechnet …', 'var(--t2)');
      let daten;
      try { daten = await zsDaten(); } catch (err) { exMeldung('Fehler: ' + err.message, 'var(--rd)'); return; }
      const z = csvZahl, zeilen = [['Datum', 'Wochentag', 'Zählerstand Bezug 0:00 (kWh)', 'Zählerstand Einspeisung 0:00 (kWh)', 'Hinweis']];
      let n = 0, ungenau = 0;
      for (let d = v; d <= b && n < 2000; d = tagPlus(d, 1)) {
        const r = zsAm(d, daten.anker, daten.tage);
        const y = +d.slice(0, 4), mo = +d.slice(5, 7) - 1, t = +d.slice(8, 10);
        if (r && !r.ok) ungenau++;
        zeilen.push([ymdText(d), WD[new Date(y, mo, t).getDay()], r ? z(r.b, 2) : '', r ? z(r.e, 2) : '',
          !r ? 'kein Zählerstand' : r.ok ? '' : 'ungenau: an Tagen dazwischen fehlen Werte']);
        n++;
      }
      zeilen.push(['', '', '', '', 'Berechnet aus dem Stand am Monatsersten und den Tageswerten; Stand jeweils um 0:00 Uhr']);
      csvSpeichern(zeilen, 'stromzaehler-zaehlerstaende-' + v + '_bis_' + b + '.csv');
      exMeldung('✓ ' + n + ' Tage exportiert' + (ungenau ? ', davon ' + ungenau + ' ungenau' : ''), ungenau ? 'var(--or)' : 'var(--gr)');
    }
    // ---- PDF (Druckansicht) für die Abrechnung ----
    const druckKopfDaten = () => ({ znr: ($('st_znr').value || '').trim() || znrErkannt(), adr: ($('st_adr').value || '').trim() });
    function druckKopf(titel, unter) {
      const { znr, adr } = druckKopfDaten();
      return `<h1>${titel}</h1><p class="dm">${unter ? unter + '<br>' : ''}` + (znr ? 'Zählernummer: <b>' + stEsc(znr) + '</b><br>' : '') +
        (adr ? stEsc(adr) + '<br>' : '') + 'Erstellt am ' + new Date().toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + '</p>';
    }
    const druckFuss = t => `<p class="fn">${t} Eigene Auswertung aus den Werten des Lesekopfs, keine Abrechnung des Netzbetreibers oder Versorgers.</p>`;
    async function pdfStichtag() {
      if (zsJetzt && isNum(S.bezug_gesamt)) {
        const n = new Date();
        druckAus(druckKopf('Zählerstand – Ablesebeleg', 'Abgelesen: <b>' + WD[n.getDay()] + ', ' + n.toLocaleDateString('de-DE') + ', ' + n.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr</b>') +
          (zg().b ? '<h2>Bezug (OBIS 1.8.0)</h2><div class="stand">' + num(S.bezug_gesamt, 3) + ' <small>kWh</small></div>' : '') +
          (zg().e && isNum(S.einspeisung_gesamt) ? '<h2>Einspeisung (OBIS 2.8.0)</h2><div class="stand">' + num(S.einspeisung_gesamt, 3) + ' <small>kWh</small></div>' : '') +
          '<div class="us"><div>Ort, Datum, Unterschrift</div><div>Ort, Datum, Unterschrift</div></div>' +
          druckFuss('Stand direkt vom Zähler über den Lesekopf zum angegebenen Zeitpunkt. Zum Abgleich bitte zusätzlich die Anzeige am Zähler ablesen.'));
        return;
      }
      let d = $('zs_tag').value;
      if (!d) { await zsGrenzen(); d = $('zs_tag').value; }
      let r;
      try { const { tage, anker } = await zsDaten(); r = zsAm(d, anker, tage); } catch (err) { exMeldung('Fehler: ' + err.message, 'var(--rd)'); return; }
      if (!r) { exMeldung('Für diesen Tag gibt es keinen Zählerstand.', 'var(--or)'); return; }
      const y = +d.slice(0, 4), mo = +d.slice(5, 7) - 1, t = +d.slice(8, 10);
      druckAus(druckKopf('Zählerstand – Ablesebeleg', 'Stichtag: <b>' + WD[new Date(y, mo, t).getDay()] + ', ' + ymdText(d) + ', 0:00 Uhr</b>') +
        (zg().b ? '<h2>Bezug (OBIS 1.8.0)</h2><div class="stand">' + num(r.b, 2) + ' <small>kWh</small></div>' : '') +
        (zg().e && isNum(r.e) ? '<h2>Einspeisung (OBIS 2.8.0)</h2><div class="stand">' + num(r.e, 2) + ' <small>kWh</small></div>' : '') +
        (r.ok ? '' : '<p><b>Hinweis:</b> An Tagen zwischen dem nächsten bekannten Stand und dem Stichtag fehlen Werte; der Stand ist daher ungenau.</p>') +
        '<div class="us"><div>Ort, Datum, Unterschrift</div><div>Ort, Datum, Unterschrift</div></div>' +
        druckFuss('Ermittelt aus dem gespeicherten Zählerstand am Monatsersten und den Tageswerten. Zum Abgleich bitte zusätzlich die Anzeige am Zähler ablesen.'));
    }
    function pdfMonate() {
      const ms = monateLesen(), tl = tarifeLesen(T.tarife);
      if (!ms.length) return;
      const { von, bis } = exportZeitraum(), nach = {};
      ms.forEach(m => { nach[m.ym] = m; });
      const pv = ms.some(m => isNum(m.pv)), kw = x => isNum(x) ? num(x, 1) : '–', eu = x => isNum(x) ? num(x, 2) : '–';
      const sum = { b: 0, e: 0, p: 0, k: 0, v: 0 }; let zeilen = '';
      for (let ym = Math.max(von, Math.min(...ms.map(m => m.ym))); ym <= bis; ym++) {
        const m = nach[ym]; if (!m) continue;
        const k = monatKosten(m, tl);
        zeilen += `<tr><td>${ymLang(ym)}${m.lauf ? ' (bis jetzt)' : ''}</td><td>${num(m.zi, 2)}</td><td>${isNum(m.ze) ? num(m.ze, 2) : '–'}</td><td>${kw(m.b)}</td><td>${kw(m.e)}</td>` +
          (pv ? `<td>${kw(m.pv)}</td>` : '') + `<td>${k ? eu(k.k) : '–'}</td><td>${k && isNum(k.v) ? eu(k.v) : '–'}</td></tr>`;
        if (isNum(m.b)) sum.b += m.b; if (isNum(m.e)) sum.e += m.e; if (isNum(m.pv)) sum.p += m.pv;
        if (k) { sum.k += k.k; if (isNum(k.v)) sum.v += k.v; }
      }
      const tar = tl.length ? '<h2>Tarife</h2><table><thead><tr><th>Gültig ab</th><th>Arbeitspreis</th><th>Grundpreis</th><th>Vergütung</th></tr></thead>' +
        tl.slice().reverse().map(t => `<tr><td>${abText(t.ab)}</td><td>${ct(t.ap).replace(' ct', ' ct/kWh')}</td><td>${euro(t.gp)}/Monat</td><td>${ct(t.ev).replace(' ct', ' ct/kWh')}</td></tr>`).join('') + '</table>' : '';
      druckAus(druckKopf('Zählerstände – Monatsübersicht', ymLang(Math.max(von, Math.min(...ms.map(m => m.ym)))) + ' – ' + ymLang(bis)) +
        '<h2>Je Monat</h2><table><thead><tr><th>Monat</th><th>Stand Bezug am 1.</th><th>Stand Einsp. am 1.</th><th>Bezug kWh</th><th>Einsp. kWh</th>' + (pv ? '<th>PV kWh</th>' : '') +
        '<th>Kosten €</th><th>Vergütung €</th></tr></thead>' + zeilen +
        `<tr class="sm"><td>Summe</td><td></td><td></td><td>${kw(sum.b)}</td><td>${kw(sum.e)}</td>${pv ? `<td>${kw(sum.p)}</td>` : ''}<td>${tl.length ? eu(sum.k) : '–'}</td><td>${tl.length ? eu(sum.v) : '–'}</td></tr></table>` +
        tar + druckFuss('Stand am 1. jeweils um 0:00 Uhr. Kosten = Bezug × Arbeitspreis + Grundpreis (bei Tarifwechsel anteilig nach Tagen).'));
    }
    async function pdfZaehlerstaende() {
      let v = $('zs_von').value, b = $('zs_bis').value;
      if (!v || !b) { await zsGrenzen(); v = $('zs_von').value; b = $('zs_bis').value; }
      if (v > b) [v, b] = [b, v];
      let daten;
      try { daten = await zsDaten(); } catch (err) { exMeldung('Fehler: ' + err.message, 'var(--rd)'); return; }
      let zeilen = '', n = 0, ungenau = 0;
      for (let d = v; d <= b && n < 2000; d = tagPlus(d, 1), n++) {
        const r = zsAm(d, daten.anker, daten.tage), y = +d.slice(0, 4), mo = +d.slice(5, 7) - 1, t = +d.slice(8, 10);
        if (r && !r.ok) ungenau++;
        zeilen += `<tr><td>${WD[new Date(y, mo, t).getDay()]} ${ymdText(d)}</td><td>${r ? num(r.b, 2) : '–'}</td><td>${r && isNum(r.e) ? num(r.e, 2) : '–'}</td><td>${!r ? 'kein Stand' : r.ok ? '' : 'ungenau'}</td></tr>`;
      }
      druckAus(druckKopf('Zählerstände täglich', ymdText(v) + ' – ' + ymdText(b) + ' · ' + n + ' Tage, Stand jeweils um 0:00 Uhr') +
        '<table><thead><tr><th>Datum</th><th>Bezug kWh</th><th>Einspeisung kWh</th><th>Hinweis</th></tr></thead>' + zeilen + '</table>' +
        druckFuss('Berechnet aus dem Stand am Monatsersten und den Tageswerten.' + (ungenau ? ' ' + ungenau + ' Tage ungenau (an Tagen dazwischen fehlen Werte).' : '')));
    }

    // Was bei Markern und Stichtag gezeigt wird (gespeichert wird immer beides)
    const zg = () => ({ b: $('zg_b').checked || !$('zg_e').checked, e: $('zg_e').checked });
    // Zählernummer: eigene Eingabe, sonst die aus dem Telegramm („Zähler erkannt“: „Logarex (LOG) · 1 LOG 00 …“)
    const znrErkannt = () => { const t = String(T.zaehler_erkannt || ''), i = t.indexOf('·'); return i >= 0 ? t.slice(i + 1).trim() : ''; };
    // ---- Marker (pakete/marker.yaml): Zählerstand mit Zeitpunkt und Namen ----
    const zeitText = t => new Date(t * 1000).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' Uhr';
    function markerLesen() {
      try { const j = JSON.parse(T.marker || '{}'); return (j.m || []).map(x => ({ t: x[0], b: x[1] / 1000, e: x[2] == null ? null : x[2] / 1000, n: x[3] })); }
      catch (_) { return []; }
    }
    // Zeitraum zwischen zwei Markern: Verbrauch, Dauer, Kosten (Arbeitspreis vom Tarif am Beginn; Grundpreis anteilig nach Zeit)
    function markerAuswerten(a, z, mitGp) {
      if (a.t > z.t) [a, z] = [z, a];
      const tl = tarifeLesen(T.tarife), d0 = new Date(a.t * 1000);
      const tar = tarifAm(tl, tagNr(d0.getFullYear(), d0.getMonth(), d0.getDate()));
      const d1 = new Date(z.t * 1000), tar1 = tarifAm(tl, tagNr(d1.getFullYear(), d1.getMonth(), d1.getDate()));
      const r = { a, z, kwh: z.b - a.b, ein: isNum(a.e) && isNum(z.e) ? z.e - a.e : null, h: (z.t - a.t) / 3600, tar, wechsel: !!(tar && tar1 && tar1 !== tar) };
      r.arbeit = tar ? r.kwh * tar.ap / 100 : null;
      if (mitGp && tl.length) {   // je Kalendertag der Anteil der Stunden × Grundpreis des Tages / Tage des Monats
        let gp = 0;
        for (let t = a.t; t < z.t;) {
          const d = new Date(t * 1000), ende = Math.min(z.t, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() / 1000);
          const x = tarifAm(tl, tagNr(d.getFullYear(), d.getMonth(), d.getDate()));
          if (x) gp += x.gp / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() * (ende - t) / 86400;
          t = ende;
        }
        r.gp = gp;
      }
      r.summe = isNum(r.arbeit) ? r.arbeit + (mitGp && isNum(r.gp) ? r.gp : 0) : null;
      return r;
    }
    const dauerText = h => h >= 48 ? num(h / 24, 1) + ' Tage' : num(h, 1) + ' Stunden';
    let mkSig = '';
    function renderMarker() {
      const zn = znrErkannt();
      for (const id of ['zs_znr', 'st_znr']) { const ph = zn ? 'Zählernummer: ' + zn + ' (aus dem Zähler)' : 'Zählernummer (für den Ausdruck)'; if ($(id).placeholder !== ph) $(id).placeholder = ph; }
      show('mk_b', !!E.marker_befehl);
      if (!E.marker_befehl) return;
      const ms = markerLesen(), sig = (T.marker || '') + JSON.stringify(zg());
      if (sig !== mkSig) {
        mkSig = sig;
        const w = zg();
        setHTML('mk_tab', ms.length ? '<tr><th>Marker</th><th>Zeitpunkt</th>' + (w.b ? '<th>Bezug kWh</th>' : '') + (w.e ? '<th>Einsp. kWh</th>' : '') + '<th></th></tr>' + ms.slice().reverse().map(m =>
          `<tr><td>${stEsc(m.n)}</td><td>${zeitText(m.t)}</td>` + (w.b ? `<td>${num(m.b, 3)}</td>` : '') + (w.e ? `<td>${isNum(m.e) ? num(m.e, 3) : '–'}</td>` : '') +
          `<td style="white-space:nowrap"><button class="btn btn2" data-mkr="${m.t}" title="Umbenennen" aria-label="Umbenennen">✎</button> <button class="btn btn2" data-mkd="${m.t}" title="Löschen" aria-label="Löschen">✕</button></td></tr>`).join('')
          : '<tr><td class="mut sm" style="text-align:left">Noch keine Marker.</td></tr>');
        const opt = ms.map(m => `<option value="${m.t}">${stEsc(m.n)} · ${zeitText(m.t)}</option>`).join('');
        const v = $('mk_von').value, b = $('mk_bis').value;
        $('mk_von').innerHTML = opt; $('mk_bis').innerHTML = opt;
        if (ms.length) {
          $('mk_von').value = ms.some(m => String(m.t) === v) ? v : String(ms[Math.max(0, ms.length - 2)].t);
          $('mk_bis').value = ms.some(m => String(m.t) === b) ? b : String(ms[ms.length - 1].t);
        }
        setHidden('mk_aw', ms.length < 2);
      }
      markerErgebnis();
    }
    function markerWahl() {
      const ms = markerLesen(), a = ms.find(m => String(m.t) === $('mk_von').value), z = ms.find(m => String(m.t) === $('mk_bis').value);
      return a && z && a !== z ? markerAuswerten(a, z, $('mk_gp').checked) : null;
    }
    function markerErgebnis() {
      const r = markerWahl();
      if (!r) { setText('mk_aus', markerLesen().length >= 2 ? 'Zwei verschiedene Marker wählen.' : ''); return; }
      const w = zg();
      if (!w.b) { setHTML('mk_aus', `Einspeisung <b>${isNum(r.ein) ? num(r.ein, 2) + ' kWh' : '–'}</b> in ${dauerText(r.h)}`); return; }
      setHTML('mk_aus', `<b>${num(r.kwh, 2)} kWh</b> in ${dauerText(r.h)}` + (w.e && isNum(r.ein) ? ` · Einspeisung ${num(r.ein, 2)} kWh` : '') +
        (isNum(r.summe) ? ` · <b>${euro(r.summe)}</b>` + (isNum(r.gp) ? ` (Arbeitspreis ${euro(r.arbeit)} + Grundpreis ${euro(r.gp)})` : ` (Arbeitspreis ${ct(r.tar.ap)})`) : ' · ohne Tarif keine Kosten') +
        (r.wechsel ? ' · <span style="color:var(--or)">Tarifwechsel im Zeitraum, gerechnet mit dem Tarif am Beginn</span>' : ''));
    }
    function pdfMarker() {
      const r = markerWahl();
      if (!r) return;
      const w = zg();
      const zl = (t, m) => `<tr><td>${t}</td><td>${stEsc(m.n)}</td><td>${zeitText(m.t)}</td>` + (w.b ? `<td>${num(m.b, 3)}</td>` : '') + (w.e ? `<td>${isNum(m.e) ? num(m.e, 3) : '–'}</td>` : '') + '</tr>';
      druckAus(druckKopf('Stromverbrauch – Nachweis', stEsc(r.a.n) + ' bis ' + stEsc(r.z.n)) +
        '<h2>Zählerstände</h2><table><thead><tr><th></th><th>Marker</th><th>Zeitpunkt</th>' + (w.b ? '<th>Bezug kWh</th>' : '') + (w.e ? '<th>Einspeisung kWh</th>' : '') + '</tr></thead>' + zl('Beginn', r.a) + zl('Ende', r.z) + '</table>' +
        (w.b ? '<h2>Verbrauch</h2><div class="stand">' + num(r.kwh, 2) + ' <small>kWh in ' + dauerText(r.h) + '</small></div>' : '') +
        (w.e ? '<h2>Einspeisung</h2><div class="stand">' + (isNum(r.ein) ? num(r.ein, 2) : '–') + ' <small>kWh in ' + dauerText(r.h) + '</small></div>' : '') +
        (!w.b ? '' : r.tar ? '<h2>Kosten</h2><table><tbody>' +
          `<tr><td>Arbeitspreis: ${num(r.kwh, 2)} kWh × ${ct(r.tar.ap).replace(' ct', ' ct/kWh')}</td><td>${euro(r.arbeit)}</td></tr>` +
          (isNum(r.gp) ? `<tr><td>Grundpreis anteilig (${euro(r.tar.gp)}/Monat, ${dauerText(r.h)})</td><td>${euro(r.gp)}</td></tr>` : '') +
          `<tr class="sm"><td>Summe</td><td>${euro(r.summe)}</td></tr></tbody></table>` : '<p>Kein Tarif eingetragen, daher keine Kosten.</p>') +
        '<div class="us"><div>Ort, Datum, Unterschrift</div><div>Ort, Datum, Unterschrift</div></div>' +
        druckFuss('Zählerstände aus dem Zähler zum Zeitpunkt des Markers (auf 1 Wh). Arbeitspreis aus dem Tarif am Beginn' + (r.wechsel ? ' (im Zeitraum gab es einen Tarifwechsel)' : '') + '.'));
    }
    function csvMarker() {
      const ms = markerLesen();
      if (!ms.length) return;
      const z = csvZahl, w = zg();
      const zeilen = [['Name', 'Datum', 'Uhrzeit'].concat(w.b ? ['Zählerstand Bezug (kWh)', 'Bezug seit vorigem Marker (kWh)'] : []).concat(w.e ? ['Zählerstand Einspeisung (kWh)', 'Einspeisung seit vorigem Marker (kWh)'] : [])];
      ms.forEach((m, i) => {
        const d = new Date(m.t * 1000), v = ms[i - 1];
        zeilen.push([m.n, d.toLocaleDateString('de-DE'), d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })]
          .concat(w.b ? [z(m.b, 3), v ? z(m.b - v.b, 3) : ''] : []).concat(w.e ? [z(m.e, 3), v && isNum(m.e) && isNum(v.e) ? z(m.e - v.e, 3) : ''] : []));
      });
      csvSpeichern(zeilen, 'stromzaehler-marker.csv');
    }
    // Stichtag „jetzt“: echter Zählerstand mit Uhrzeit
    let zsJetzt = false;
    function stichtagJetzt() {
      if (!isNum(S.bezug_gesamt)) { setText('zs_aus', 'Noch kein Zählerstand.'); return; }
      zsJetzt = true;
      const w = zg();
      setHTML('zs_aus', [w.b ? `<b>${num(S.bezug_gesamt, 3)} kWh</b> Bezug` : '', w.e && isNum(S.einspeisung_gesamt) ? `<b>${num(S.einspeisung_gesamt, 3)} kWh</b> Einspeisung` : ''].filter(Boolean).join(' · ') +
        ' · ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr');
    }

    // Zeitraum der Monatsübersicht: [von, bis] als Monatszahlen, dazu ein Teil für den Dateinamen
    let exAlle = false;   // Lösch-Dialog: alles exportieren, unabhängig von der Auswahl
    function exportZeitraum() {
      const jetzt = jetztYm();
      if (exAlle) return { von: 0, bis: jetzt, name: 'alles' };
      const mm = ym => ymJahr(ym) + '-' + String(ymMon(ym) + 1).padStart(2, '0');
      let von = +$('ex_von').value, bis = +$('ex_bis').value;
      if (von > bis) [von, bis] = [bis, von];
      return { von, bis: Math.min(bis, jetzt), name: mm(von) + '_bis_' + mm(bis) };
    }
    const csvZahl = (v, d) => isNum(v) ? Number(v).toFixed(d).replace('.', ',') : '';
    function csvSpeichern(zeilen, datei) {
      const feld = v => /[;"\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v;
      const csv = '﻿' + zeilen.map(r => r.map(feld).join(';')).join('\r\n') + '\r\n';
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const l = document.createElement('a');
      l.href = url; l.download = datei;
      document.body.appendChild(l); l.click(); l.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    let exZiel = 'ex';   // wohin Meldungen des Exports gehen: Zählerstände ('ex') oder Statistik ('st')
    const exMeldung = (t, farbe) => {
      for (const id of exZiel === 'st' ? ['st_fb'] : ['ex_fb']) { $(id).textContent = t; $(id).style.color = farbe; }
      const d = $('lz_fb'); if (d) { d.textContent = t; d.style.color = farbe; }
    };
    // aus dem Lösch-Dialog: 'tage' bzw. 'monate'
    const csvExport = res => res === 'tage' ? csvTage() : csvMonate();
    function csvMonate() {
      const ms = monateLesen(), tl = tarifeLesen(T.tarife);
      if (!ms.length) return;
      const nach = {}; ms.forEach(m => { nach[m.ym] = m; });
      const zr = exportZeitraum(), z = csvZahl, { bis, name } = zr;
      const von = Math.max(zr.von, Math.min(...ms.map(m => m.ym)));        // keine leeren Monate vor Aufzeichnungsbeginn
      if (von > bis) { exMeldung('Für diesen Zeitraum gibt es keine Monatswerte.', 'var(--or)'); return; }
      const pv = ms.some(m => isNum(m.pv));
      const kopf = ['Monat', 'Zählerstand Bezug am 1. (kWh)', 'Zählerstand Einspeisung am 1. (kWh)', 'Bezug (kWh)', 'Einspeisung (kWh)']
        .concat(pv ? ['PV-Erzeugung (kWh)', 'Eigenverbrauch PV (kWh)', 'Verbrauch ohne PV (kWh)'] : [])
        .concat(['Tarif gültig ab', 'Arbeitspreis (ct/kWh)', 'Grundpreis (€)', 'Vergütung (ct/kWh)', 'Kosten (€)', 'Vergütung (€)'])
        .concat(pv ? ['Gespart durch PV (€)'] : []).concat(['Hinweis']);
      const zeilen = [kopf];
      const leer = n => Array(n).fill('');
      const sum = { b: 0, e: 0, p: 0, ei: 0, h: 0, k: 0, v: 0, g: 0 }; let n = 0;
      for (let ym = von; ym <= bis; ym++) {
        const m = nach[ym];
        if (!m) { zeilen.push([ymLang(ym)].concat(leer(kopf.length - 2), ['keine Daten'])); continue; }
        const k = monatKosten(m, tl);
        const hin = [m.lauf ? 'bis jetzt' : '', m.ab ? 'ab ' + m.ab + '. (Aufzeichnung begonnen)' : '', m.bisNach ? 'Folgemonat erst am ' + m.bisNach + '. gemerkt' : '',
          m.pvAb ? 'PV erst ab ' + m.pvAb + '.' : '', k && k.wechsel ? 'Tarifwechsel, anteilig nach Tagen' : '', !isNum(m.b) ? 'Folgemonat fehlt' : ''].filter(Boolean).join(', ');
        // Tarif am ersten und am letzten gezählten Tag des Monats (bei einem Wechsel stehen beide da)
        const ta = t => { const x = tarifAm(tl, tagNr(ymJahr(ym), ymMon(ym), t)); return x ? abText(x.ab) : ''; };
        const tab = k ? [...new Set([ta(m.ab || 1), ta(m.lauf ? laufTag(m) : ymTage(ym))])].join(' / ') : '';
        zeilen.push([ymLang(ym), z(m.zi, 2), z(m.ze, 2), z(m.b, 2), z(m.e, 2)]
          .concat(pv ? [z(m.pv, 2), z(m.eigen, 2), z(m.haus, 2)] : [])
          .concat([tab, k ? z(k.ap, 2) : '', k ? z(k.gp, 2) : '', k ? z(k.ev, 2) : '', k ? z(k.k, 2) : '', k && isNum(k.v) ? z(k.v, 2) : ''])
          .concat(pv ? [k && isNum(k.g) ? z(k.g, 2) : ''] : []).concat([hin]));
        if (isNum(m.b)) { sum.b += m.b; n++; } if (isNum(m.e)) sum.e += m.e;
        if (isNum(m.pv)) sum.p += m.pv; if (isNum(m.eigen)) sum.ei += m.eigen; if (isNum(m.haus)) sum.h += m.haus;
        if (k) { sum.k += k.k; if (isNum(k.v)) sum.v += k.v; if (isNum(k.g)) sum.g += k.g; }
      }
      zeilen.push(['Summe', '', '', z(sum.b, 2), z(sum.e, 2)].concat(pv ? [z(sum.p, 2), z(sum.ei, 2), z(sum.h, 2)] : [])
        .concat(['', '', '', '', z(sum.k, 2), z(sum.v, 2)]).concat(pv ? [z(sum.g, 2)] : [])
        .concat([n + (n === 1 ? ' Monat' : ' Monate') + ' mit Daten · Kosten = Bezug × Arbeitspreis + Grundpreis (bei Tarifwechsel anteilig nach Tagen)']));
      csvSpeichern(zeilen, 'stromzaehler-monate-' + name + '.csv');
      exMeldung('✓ ' + (bis - von + 1) + ' Monate exportiert', 'var(--gr)');
    }
    // Tageswerte vom ESP (/tage.csv, pakete/tage.h) holen und mit Kosten und PV-Auswertung ergänzen
    async function csvTage() {
      exMeldung('Tageswerte werden geladen …', 'var(--t2)');
      let alle;
      try { alle = await tageHolen(); } catch (err) { exMeldung('Fehler: ' + err.message, 'var(--rd)'); return; }
      const tl = tarifeLesen(T.tarife), z = csvZahl;
      // Zeitraum: ganzes Jahr oder Von – bis (Datum); aus dem Lösch-Dialog alles
      let tage, name;
      if (exAlle) { tage = alle; name = 'alles'; }
      else {
        let v = $('st_von').value || '0000-00-00', b = $('st_bis').value || '9999-99-99';
        if (v > b) [v, b] = [b, v];
        tage = alle.filter(t => t.d >= v && t.d <= b);
        name = (v === '0000-00-00' ? 'anfang' : v) + '_bis_' + (b === '9999-99-99' ? 'ende' : b);
      }
      if (!tage.length) { exMeldung('Für diesen Zeitraum gibt es keine Tageswerte (gespeichert: ' + (alle.length ? ymdText(alle[0].d) + ' – ' + ymdText(alle[alle.length - 1].d) : 'keine') + ').', 'var(--or)'); return; }
      const pv = tage.some(t => isNum(t.p));
      const kopf = ['Datum', 'Wochentag', 'Bezug (kWh)', 'Einspeisung (kWh)'].concat(pv ? ['PV-Erzeugung (kWh)', 'Eigenverbrauch PV (kWh)', 'Verbrauch ohne PV (kWh)'] : [])
        .concat(['Tarif gültig ab', 'Arbeitspreis (ct/kWh)', 'Grundpreis (€/Monat)', 'Vergütung (ct/kWh)', 'Kosten inkl. Grundpreis-Anteil (€)', 'Vergütung (€)']).concat(pv ? ['Gespart durch PV (€)'] : []).concat(['Hinweis']);
      const zeilen = [kopf];
      const sum = { b: 0, e: 0, p: 0, ei: 0, h: 0, k: 0, v: 0, g: 0 };
      for (const t of tage) {
        const y = +t.d.slice(0, 4), mo = +t.d.slice(5, 7) - 1, d = +t.d.slice(8, 10);
        const tar = tarifAm(tl, tagNr(y, mo, d)), D = new Date(y, mo + 1, 0).getDate();
        const eigen = isNum(t.p) && isNum(t.e) ? Math.max(0, t.p - t.e) : null, haus = isNum(eigen) && isNum(t.b) ? t.b + eigen : null;
        const k = tar && isNum(t.b) ? t.b * tar.ap / 100 + tar.gp / D : null, v = tar && isNum(t.e) ? t.e * tar.ev / 100 : null;
        const g = tar && isNum(eigen) ? eigen * tar.ap / 100 : null;
        const hin = !isNum(t.b) ? 'kein Wert (Gerät war über Mitternacht aus)' : t.h ? 'unvollständig oder nachgetragen (Start, Ausfall)' : '';
        zeilen.push([`${String(d).padStart(2, '0')}.${String(mo + 1).padStart(2, '0')}.${y}`, WD[new Date(y, mo, d).getDay()], z(t.b, 2), z(t.e, 2)]
          .concat(pv ? [z(t.p, 2), z(eigen, 2), z(haus, 2)] : []).concat([tar ? abText(tar.ab) : '', tar ? z(tar.ap, 2) : '', tar ? z(tar.gp, 2) : '', tar ? z(tar.ev, 2) : '', z(k, 2), z(v, 2)]).concat(pv ? [z(g, 2)] : []).concat([hin]));
        [['b', t.b], ['e', t.e], ['p', t.p], ['ei', eigen], ['h', haus], ['k', k], ['v', v], ['g', g]].forEach(([n, x]) => { if (isNum(x)) sum[n] += x; });
      }
      zeilen.push(['Summe', ''].concat([z(sum.b, 2), z(sum.e, 2)]).concat(pv ? [z(sum.p, 2), z(sum.ei, 2), z(sum.h, 2)] : [])
        .concat(['', '', '', '', z(sum.k, 2), z(sum.v, 2)]).concat(pv ? [z(sum.g, 2)] : [])
        .concat([tage.length + ' Tage · Kosten = Bezug × Arbeitspreis + Grundpreis ÷ Tage des Monats']));
      csvSpeichern(zeilen, 'stromzaehler-tage-' + name + '.csv');
      exMeldung('✓ ' + tage.length + ' Tage exportiert (' + ymdText(tage[0].d) + ' – ' + ymdText(tage[tage.length - 1].d) + ')', 'var(--gr)');
    }

    // Statistik löschen: Dialog mit dem, was verloren geht, Export aller Daten und Bestätigung per Eintippen
    async function loeschDialog() {
      let dlg = $('lz_dlg');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'lz_dlg';
        dlg.style.cssText = 'max-width:460px;width:calc(100% - 32px);border:1px solid var(--bd);border-radius:16px;padding:18px;background:var(--card);color:var(--t1);font:inherit;font-size:14px';
        document.body.appendChild(dlg);
      }
      const ms = monateLesen();
      const monate = ms.length ? ms.length + ' Monatsanfänge (ab ' + ymLang(Math.min(...ms.map(m => m.ym))) + ')' : 'keine Monatswerte';
      dlg.innerHTML = '<div style="font-weight:700;font-size:16px;margin-bottom:8px">Statistik und PV-Stand löschen?</div>' +
        '<div style="color:var(--t2);margin-bottom:10px">Gelöscht wird <b style="color:var(--t1)">unwiderruflich</b>:</div>' +
        '<ul style="margin:0 0 10px 18px;padding:0;line-height:1.5"><li id="lz_tage">Tageswerte: werden gezählt …</li><li>' + monate + '</li>' +
        '<li>Spitzenleistungen und 7-Tage-Verlauf</li><li>PV-Gesamtertrag: wird von der PV-Quelle neu übernommen, auch wenn er niedriger ist (neuer Wechselrichter)</li></ul>' +
        '<div style="color:var(--t2);margin-bottom:10px">Bleibt: Tarife, Zählerstände, alle Einstellungen. Zum Anschließen eines neuen Zählers oder einer neuen PV-Quelle, oder nach einem Test.</div>' +
        '<div class="sub" style="margin-bottom:10px"><div class="subh">Vorher sichern</div><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn2" id="lz_et">Alle Tage als CSV ↓</button><button class="btn btn2" id="lz_em">Alle Monate als CSV ↓</button></div>' +
        '<div id="lz_fb" style="font-size:12px;margin-top:6px;min-height:16px"></div></div>' +
        '<label style="display:block;margin-bottom:12px">Zum Bestätigen <b>löschen</b> eintippen:<input class="in" id="lz_in" autocomplete="off" style="width:100%;margin-top:4px"></label>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn btn2" id="lz_ab">Abbrechen</button><button class="btn" id="lz_ok" disabled style="opacity:.5">Löschen</button></div>';
      const alle = async res => { exAlle = true; try { await csvExport(res); } finally { exAlle = false; } };
      $('lz_et').onclick = () => alle('tage');
      $('lz_em').onclick = () => alle('monate');
      $('lz_ab').onclick = () => dlg.close();
      $('lz_in').oninput = () => { const ok = $('lz_in').value.trim().toLowerCase() === 'löschen'; $('lz_ok').disabled = !ok; $('lz_ok').style.opacity = ok ? '' : '.5'; };
      $('lz_ok').onclick = async () => {
        dlg.close();
        if (await act('statistik_loeschen', 'press', null, 'dg_fb')) $('dg_fb').textContent = '✓ Statistik gelöscht';
      };
      dlg.showModal();
      // Tage zählen (/tage.csv): Anzahl und ältester Tag
      try {
        const r = await fetch('/tage.csv', { cache: 'no-store' });
        const z = r.ok ? (await r.text()).split(/\r?\n/).slice(1).filter(Boolean) : [];
        const li = $('lz_tage');
        if (li) li.textContent = z.length ? 'Tageswerte: ' + z.length + ' Tage (ab ' + z[0].split(';')[0].split('-').reverse().join('.') + ')' : 'Tageswerte: keine';
      } catch (_) { const li = $('lz_tage'); if (li) li.textContent = 'Tageswerte (Anzahl nicht lesbar)'; }
    }

    // Tarife bearbeiten (Einstellungen): lokale Liste, gespeichert wird mit "Speichern"
    let taListe = null, taStand = null;
    function taZeilen() {
      setHTML('ta_list', taListe.map((t, i) => `<div class="tar" data-i="${i}">` +
        `<input class="in" type="date" data-f="ab" value="${t.ab ? t.ab.slice(0, 4) + '-' + t.ab.slice(4, 6) + '-' + t.ab.slice(6, 8) : ''}" aria-label="Gültig ab">` +
        `<input class="in" type="number" step="0.01" min="0" data-f="ap" value="${isNum(t.ap) ? t.ap : ''}" aria-label="Arbeitspreis ct/kWh">` +
        `<input class="in" type="number" step="0.01" min="0" data-f="gp" value="${isNum(t.gp) ? t.gp : ''}" aria-label="Grundpreis € pro Monat">` +
        `<input class="in" type="number" step="0.01" min="0" data-f="ev" value="${isNum(t.ev) ? t.ev : ''}" aria-label="Vergütung ct/kWh">` +
        `<button type="button" data-del="${i}" title="Tarif löschen" aria-label="Tarif löschen">${ic(P.trash, 15)}</button></div>`).join('') ||
        '<div class="sm mut" style="margin-bottom:6px">Noch kein Tarif – „Tarif hinzufügen“.</div>');
      $('b_ta_neu').disabled = taListe.length >= 8;
    }
    function renderTarife() {
      show('sub_ta', !!E.tarife);
      if (!E.tarife) return;
      const roh = String(T.tarife || '');
      if (taListe === null || (taStand !== roh && !$('sub_ta').contains(document.activeElement) && !taListe._geaendert)) {
        taStand = roh;
        taListe = tarifeLesen(roh).reverse().map(t => ({ ab: t.ab, ap: t.ap, gp: t.gp, ev: t.ev }));
        taZeilen();
      }
    }
    function taSpeichern() {
      const zahl = v => { const x = parseFloat(String(v).replace(',', '.')); return isNaN(x) ? null : Math.round(x * 100) / 100; };
      const fb = $('ta_fb');
      const liste = [];
      for (const t of taListe) {
        if (!t.ab && !isNum(zahl(t.ap))) continue;                   // leere Zeile
        if (!/^\d{8}$/.test(t.ab || '') || !isNum(zahl(t.ap))) { fb.textContent = 'Bitte bei jedem Tarif Datum und Arbeitspreis eintragen.'; fb.style.color = 'var(--rd)'; return; }
        liste.push(t.ab + ',' + zahl(t.ap) + ',' + (zahl(t.gp) || 0) + ',' + (zahl(t.ev) || 0));
      }
      const ab = liste.map(x => x.slice(0, 8));
      if (new Set(ab).size !== ab.length) { fb.textContent = 'Zwei Tarife mit demselben Datum.'; fb.style.color = 'var(--rd)'; return; }
      liste.sort();
      const wert = liste.join(';');
      if (wert.length > 255) { fb.textContent = 'Zu lang – bitte weniger Tarife.'; fb.style.color = 'var(--rd)'; return; }
      act('tarife', 'set', { value: wert }, 'ta_fb').then(ok => {
        if (!ok) return;
        T.tarife = wert; taListe = null; renderTarife(); schedule();
      });
    }

    // ---------- Zähler (nur Universal-Firmware) ----------
    let meSig = '';
    function renderMeter() {
      const has = !!(E.zaehler || E.zaehler_status);
      // Lesekopf-Pins: im Bereich Zähler, sonst (feste Profile) im Bereich Firmware
      const pins = T.lesekopf_pins ? String(T.lesekopf_pins) : '';
      // "RX GPIO3 · TX GPIO1" zweizeilig: RX blau (empfängt), TX orange (sendet)
      const m = pins.match(/RX\s*(\S+)\s*·\s*TX\s*(\S+)/);
      const pinsHtml = m ? `<span class="pins"><b style="color:var(--bl)">RX ${esc(m[1])}</b><span class="mut">empfängt vom Zähler</span><b style="color:var(--or)">TX ${esc(m[2])}</b><span class="mut">sendet zum Zähler</span></span>` : esc(pins);
      setHidden('me_pins_r', !(has && pins)); setHTML('me_pins', pinsHtml);
      setHidden('fw_pins_r', !(!has && pins)); setHTML('fw_pins', pinsHtml);
      // Lesekopf-Chip in der Kopfzeile: nur bei gewähltem fertigem Lesekopf (nicht "Standard")
      const lkt = E.lesekopf_typ && T.lesekopf_typ ? String(T.lesekopf_typ) : '';
      const lkAn = !!lkt && !/^(Standard|Eigener)/.test(lkt);
      setHidden('lkchip', !lkAn);
      if (lkAn) {
        const lkn = lkt.replace(/^Komplett:\s*/, '');
        if ($('lkchip_t').textContent !== lkn) $('lkchip_t').textContent = lkn;
        const tt = 'Lesekopf: ' + lkn + (m ? ' · RX ' + m[1] + ' · TX ' + m[2] : '');
        if ($('lkchip').title !== tt) $('lkchip').title = tt;
      }
      show('sub_me', has);
      if (!has) return;
      renderLesetest();
      // Lesekopf-Typ (nur ESP32-C3): Auswahl mit festen Pin-Belegungen, danach Neustart
      setHidden('me_typ_r', !E.lesekopf_typ);
      if (E.lesekopf_typ) {
        const ts = $('me_typ'), o = (E.lesekopf_typ.options || []).join('|');
        if (ts.dataset.o !== o) {
          ts.dataset.o = o;
          // gruppiert: eigener Lesekopf / Komplettlösung (Lesekopf mit eingebautem ESP32-C3), ohne Vorsatz „Komplett:“
          const opts = E.lesekopf_typ.options || [];
          const opt = x => `<option value="${esc(x)}">${esc(lkKurz(x))}</option>`;
          const eig = opts.filter(x => !/^Komplett:/.test(x)), kom = opts.filter(x => /^Komplett:/.test(x));
          setHTML(ts, (eig.length ? `<optgroup label="Eigener Lesekopf">${eig.map(opt).join('')}</optgroup>` : '') +
                      (kom.length ? `<optgroup label="Komplettlösung (Lesekopf mit ESP32-C3)">${kom.map(opt).join('')}</optgroup>` : ''));
          // aufgeklappt: eingerückt und mit Pins, zugeklappt nur der Name (sonst wird das Feld zu breit)
          const lang = an => { for (const o of ts.options) { const t = an ? lkLang(o.value) : lkKurz(o.value); if (o.textContent !== t) o.textContent = t; } };
          ts.onfocus = ts.onmousedown = ts.ontouchstart = () => lang(true);
          ts.onblur = () => lang(false);
          ts.onchange = async () => {
            const neu = ts.value;
            ts.blur();
            if (!confirm('Lesekopf „' + neu.replace(/^Komplett:\s*/, '') + '“ einstellen?\n\nDer ESP startet dafür neu. Danach mit dem Lesekopf-Test prüfen, ob es passt.')) { ts.value = T.lesekopf_typ || ''; return; }
            if (await act('lesekopf_typ', 'set', { option: neu }, 'me_fb')) { T.lesekopf_typ = neu; $('me_fb').textContent = '✓ gespeichert – ESP startet neu …'; }
          };
        }
        if (ts !== document.activeElement && T.lesekopf_typ && ts.value !== T.lesekopf_typ) ts.value = T.lesekopf_typ;
        // Erklärung passend zur Auswahl
        const lt = String(T.lesekopf_typ || '');
        const hTxt = !lt ? '' : /^Komplett:/.test(lt)
          ? 'Lesekopf und ESP32-C3 in einem Gehäuse – nichts zu verkabeln. Diese Firmware einmal per USB auf den Lesekopf flashen (siehe README), dann hier das Modell wählen; der ESP startet neu und nutzt die Pins des Lesekopfs.'
          : 'IR-Lesekopf mit TTL-Ausgang anschließen: VCC → 3V3, GND → GND, TX des Lesekopfs → GPIO20, RX des Lesekopfs → GPIO21 (RX nur für Zähler mit Anfrage und den LK13BE nötig).';
        setHidden('me_typ_h', !hTxt);
        if ($('me_typ_h').textContent !== hTxt) $('me_typ_h').textContent = hTxt;
      }
      // Glättung für "Leistung geglättet"
      setHidden('me_gl_r', !E.glaettung);
      if (E.glaettung) {
        const gl = $('me_gl');
        if (!gl.onchange) {
          gl.onchange = () => { const v = Math.max(0, Math.min(300, Math.round(parseFloat(gl.value) || 0))); act('glaettung', 'set', { value: v }, 'me_fb'); T.glaettung = v; };
          gl.onkeydown = ev => { if (ev.key === 'Enter') gl.blur(); };
        }
        const gv = parseFloat(T.glaettung);
        if (gl !== document.activeElement && isNum(gv) && gl.value !== String(Math.round(gv))) gl.value = String(Math.round(gv));
        const g = fresh('leistung_geglaettet') ? S.leistung_geglaettet : null;
        setText('me_glv', isNum(g) ? '· geglättet ' + watt(g) : '');
      }
      // Filter für Spannung und Frequenz
      for (const [k, id, mx, nk] of [['filter_spannung', 'me_fs', 5, 1], ['filter_frequenz', 'me_ff', 0.2, 2]]) {
        setHidden(id + '_r', !E[k]);
        if (!E[k]) continue;
        const el = $(id);
        if (!el.onchange) {
          el.onchange = () => { const v = Math.max(0, Math.min(mx, +(parseFloat(String(el.value).replace(',', '.')) || 0).toFixed(nk))); act(k, 'set', { value: v }, 'me_fb'); T[k] = v; };
          el.onkeydown = ev => { if (ev.key === 'Enter') el.blur(); };
        }
        const v = parseFloat(T[k]);
        if (el !== document.activeElement && isNum(v) && el.value !== v.toFixed(nk)) el.value = v.toFixed(nk);
      }
      setHidden('me_fi_h', !E.filter_spannung && !E.filter_frequenz);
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
      // Status: Zeile 1 mit farbiger Fehlerquote, Zeile 2 Summen seit Start
      const st = esc(T.zaehler_status_details || T.zaehler_status || '–').split('\n');
      st[0] = st[0].replace(/Fehlerquote ([\d,]+) % \(letzte (\d+)\)/, (m, q, n) => {
        const v = parseFloat(q.replace(',', '.'));
        const f = v < 1 ? 'var(--gr)' : v < 5 ? 'var(--or)' : 'var(--rd)';
        return `<span class="fq" style="--fq:${f}" title="Anteil verworfener Telegramme der letzten ${n}">Fehlerquote ${q} %</span>`;
      });
      setHTML('me_stat', st.join('<br>'));
      setHidden('me_erk_r', !T.zaehler_erkannt);
      setText('me_erk', T.zaehler_erkannt || '–');
      if (T.zaehler_rohdaten != null) setText('me_raw', String(T.zaehler_rohdaten));
    }

    // ---------- Ortsnetz ----------
    function renderOrtsnetz() {
      const has = Object.keys(E).some(k => k.indexOf('ortsnetz_') === 0);
      show('c_on', has);
      show('sub_on', has);
      renderEinstellungen();
      if (!has) return;
      // Ampeln: Gesamt (groß) + L1..L3; aus = farbiger Ring, an = gefüllt mit Schein
      const a = ampel(), RGB = { r: '239,68,68', y: '245,158,11', g: '16,185,129' };
      const lampe = (x, an) => `<i style="border-color:rgba(${RGB[x]},${an ? 1 : 0.45});background:${an ? `rgb(${RGB[x]})` : 'transparent'};${an ? `box-shadow:0 0 8px rgba(${RGB[x]},.55)` : ''}"></i>`;
      const NAMEN = [['gesamt', 'Gesamt'], ['L1', 'L1'], ['L2', 'L2'], ['L3', 'L3']];
      setHTML('on_amp', NAMEN.map(([k, n], i) => {
        const z = a[k] || '';
        return `<div role="img" aria-label="${n}: ${z ? AMPEL_WORT[z] : 'keine Angabe'}"><span class="amp${i ? '' : ' big'}">${['r', 'y', 'g'].map(x => lampe(x, x === z)).join('')}</span>` +
          `<div class="al" style="font-weight:${i ? 500 : 650}">${n}</div></div>`;
      }).join(''));
      $('on_noamp').hidden = Object.keys(a).length > 0;
      $('c_on').style.setProperty('--acc', AMPEL_FARBE[a.gesamt] || 'var(--gy)');
      const e = T.ortsnetz_speicherempfehlung;
      $('on_r_empf').hidden = !e;
      setHTML('on_empf', e ? `<span class="pill ${{ laden: 'p-bl', entladen: 'p-ye' }[e] || 'p-ne'}">${esc(e)}</span>` : '');
      $('on_stat').textContent = T.ortsnetz_status || '–';
      // Statistik aus der letzten Übertragung (nur wenn "Statistik senden" an war)
      let j = null;
      try { j = JSON.parse(T.ortsnetz_letzte_uebertragung || 'null'); } catch (_) { j = null; }
      const rows = [];
      if (j) {
        ['l1', 'l2', 'l3'].forEach((p, i) => { if (isNum(j[p + '_v_min'])) rows.push(['Spannung L' + (i + 1) + ' (V)', j[p + '_v_min'], j[p + '_v_avg'], j[p + '_v_max'], 1]); });
        if (isNum(j.grid_frequency_hz_min)) rows.push(['Frequenz (Hz)', j.grid_frequency_hz_min, j.grid_frequency_hz_avg, j.grid_frequency_hz_max, 2]);
      }
      setHTML('on_stats', rows.length ? `
<div style="display:flex;align-items:center;gap:7px;font-weight:600;margin:10px 0 2px"><span style="color:var(--on)">${ic(P.stat, 16)}</span>Letztes Sendeintervall</div>
<div class="row sm mut" style="border-top:none"><span class="lb"></span><span class="num">Min</span><span class="num">Mittel</span><span class="num">Max</span></div>
${rows.map(r => `<div class="row"><span class="lb">${r[0]}</span><span class="num">${num(r[1], r[4])}</span><span class="num" style="font-weight:600">${num(r[2], r[4])}</span><span class="num">${num(r[3], r[4])}</span></div>`).join('')}` : '');
      renderSettings();
    }

    // ---------- Klima (pakete/klima.yaml) ----------
    // Taupunktabstand: unter 2 K droht Kondenswasser
    const tpFarbe = k => k >= 5 ? 'p-gr' : k >= 2 ? 'p-ye' : 'p-rd';
    function renderKlima() {
      const has = 'klima_info' in E;
      show('c_kl', has);
      if (!has) return;
      let j = null;
      try { j = JSON.parse(T.klima_info || 'null'); } catch (_) { j = null; }
      j = j || {};
      const v = k => fresh(k) ? S[k] : null;
      const t = v('temperatur'), h = v('luftfeuchte'), p = v('luftdruck'), tp = v('taupunkt');
      const z = Array.isArray(j.zeit) ? j.zeit : [];
      // Tiefst-/Höchstwert seit Mitternacht mit Uhrzeit
      const zahl = (v, d) => d < 0 ? String(Math.round(v)) : num(v, d);   // d < 0: ganze Zahl ohne Tausenderpunkt (hPa)
      const mm = (lo, hi, d, u, i) => {
        if (!isNum(lo) && !isNum(hi)) return '<div class="kl_mm"></div>';
        const zeile = (pf, farbe, v, zt) => `<span style="color:${farbe}">${pf}</span><b>${isNum(v) ? zahl(v, d) + (u ? ' ' + u : '') : '–'}</b><span class="mut">${esc(zt || '')}</span>`;
        return `<div class="kl_mm" title="seit Mitternacht">${zeile('↓', 'var(--fl)', lo, z[i])}${zeile('↑', 'var(--rd)', hi, z[i + 1])}</div>`;
      };
      const kachel = (icon, farbe, label, wert, einheit, zusatz, unten) =>
        `<div class="t kl_t" style="--c:${farbe}"><div class="kh"><div class="tl"><span style="color:${farbe}">${ic(P[icon], 15)}</span>${label}</div><div class="tv">${wert} <small>${einheit}</small>${zusatz}</div></div>${unten}</div>`;
      let tend = '';
      if (isNum(j.dp3h)) {
        const pf = j.dp3h > 1 ? '↗' : j.dp3h < -1 ? '↘' : '→', wort = j.dp3h > 1 ? 'steigend' : j.dp3h < -1 ? 'fallend' : 'stabil';
        tend = ` <small class="mut" title="${wort}: ${num(j.dp3h, 1)} hPa in 3 Stunden">${pf}</small>`;
      }
      const druck = isNum(p) || (j.s || '').indexOf('BM') >= 0;
      const k = [kachel('thermo', 'var(--or)', 'Temperatur', num(t, 1), '°C', '', mm(j.tmin, j.tmax, 1, '', 0)),
        kachel('drop', 'var(--fl)', 'Luftfeuchte', num(h, 0), '%', '', mm(j.hmin, j.hmax, 0, '', 2))];
      if (druck) k.push(kachel('gauge', 'var(--ph)', 'Luftdruck', isNum(p) ? zahl(p, -1) : '–', 'hPa', tend, mm(j.pmin, j.pmax, -1, '', 4)));
      const tiles = $('kl_tiles'), cls = druck ? 'g3' : 'g2';
      if (tiles.className !== cls) tiles.className = cls;
      setHTML(tiles, k.join(''));
      setHidden('kl_r_tp', !isNum(tp));
      setHTML('kl_tp', isNum(tp) ? `<b>${num(tp, 1)} °C</b>` + (isNum(t) ? ` <span class="pill ${tpFarbe(t - tp)}" style="margin-left:6px" title="So weit liegt die Temperatur über dem Taupunkt – unter 2 K kann sich Kondenswasser bilden"><i></i>${num(t - tp, 1)} K Abstand</span>` : '') : '');
      const pins = j.sda ? ' · I²C SDA ' + String(j.sda).replace('GPIO', '') + ' · SCL ' + String(j.scl).replace('GPIO', '') : '';
      const sucht = isNum(S.laufzeit) && S.laufzeit < 120;   // nach dem Start kommen die ersten Werte erst nach bis zu 30 s
      setHTML('kl_sens', j.s ? esc(j.s + pins) : sucht ? 'wird gesucht …' + esc(pins)
        : `<span style="color:var(--or)">kein Sensor gefunden</span>${esc(pins)}<br>Verkabelung und Pins prüfen, dann neu starten`);
      setText('kl_ort', j.ort || '');
      setHidden('kl_ort', !j.ort);
      setHidden('kl_hint', !(isNum(j.tmin) || isNum(j.hmin)));
    }

    // ---------- MQTT ----------
    // Farbe aus dem Status-Text des ESP: verbunden / verbinde / keine Verbindung / aus
    const mqFarbe = t => !t || t === 'aus' ? null : /^verbunden/.test(t) ? 'var(--gr)' : /^(verbinde|Neustart)/.test(t) ? 'var(--or)' : 'var(--rd)';
    let mqBuilt = false;
    function renderMqtt() {
      const has = !!E.mqtt_aktiv;
      show('sub_mq', has);
      if (!has) return;
      if (!mqBuilt) {
        mqBuilt = true;
        $('sub_mq').querySelectorAll('.sw').forEach(b => b.onclick = async () => {
          const an = b.getAttribute('aria-checked') !== 'true';
          if (await act(b.dataset.mq, an ? 'turn_on' : 'turn_off', null, 'mq_fb')) {
            T[b.dataset.mq] = an;
            b.setAttribute('aria-checked', an ? 'true' : 'false');
          }
        });
        $('sub_mq').querySelectorAll('input').forEach(el => {
          el.oninput = () => { el.dataset.geaendert = '1'; };
          el.onkeydown = ev => { if (ev.key === 'Enter') $('b_mq').click(); };
        });
        $('b_mq').onclick = async () => {
          let ok = true;
          for (const el of $('sub_mq').querySelectorAll('input')) {
            const k = el.dataset.mq;
            if (!E[k] || !el.dataset.geaendert) continue;
            if (k === 'mqtt_passwort' && el.value === '' ) continue;   // leer = Passwort unverändert lassen
            const wert = k === 'mqtt_passwort' ? el.value : el.value.trim();   // Passwort unverändert (auch Leerzeichen)
            ok = ok && await act(k, 'set', { value: wert }, 'mq_fb');
            if (ok) { delete el.dataset.geaendert; if (k === 'mqtt_passwort') el.value = ''; else T[k] = wert; }
          }
          if (ok && E.mqtt_uebernehmen) ok = await act('mqtt_uebernehmen', 'press', null, 'mq_fb');
          if (ok) $('mq_fb').textContent = '✓ übernommen – bei neuen Verbindungsdaten startet der ESP kurz neu';
        };
      }
      $('sub_mq').querySelectorAll('[data-mq]').forEach(el => {
        const k = el.dataset.mq;
        if (el.classList.contains('sw')) { setAria(el, T[k] === true ? 'true' : 'false'); return; }
        if (el === document.activeElement || el.dataset.geaendert || k === 'mqtt_passwort') return;
        const v = T[k] != null ? String(T[k]) : '';
        if (el.value !== v) el.value = k === 'mqtt_port' && v !== '' ? String(Math.round(parseFloat(v))) : v;
      });
      const st = T.mqtt_status || '–', f = mqFarbe(st);
      const teile = st.split(' · ');
      $('mq_st').style.setProperty('--mqc', f || 'var(--gy)');
      setHTML('mq_st', `<b>● ${esc(teile[0])}</b><span class="mut">${esc(teile.slice(1).join(' · '))}</span>`);
    }

    // ---------- PV-Erzeugung (pakete/pv.yaml) ----------
    const PV_FARBE = { ok: 'var(--gr)', schlaeft: 'var(--gr)', warte: 'var(--or)', fehler: 'var(--rd)' };
    const PV_WORT = { aus: 'aus', warte: 'verbinde', ok: 'verbunden', schlaeft: 'verbunden', fehler: 'nicht erreichbar' };
    let pvBuilt = '';
    function renderPv() {
      const has = !!E.pv_status && !!E.pv_quelle;
      show('sub_pv', has);
      if (!has) return;
      const sel = $('sub_pv').querySelector('select'), opts = (E.pv_quelle.options || []).join('|');
      if (pvBuilt !== opts) {
        const erst = !pvBuilt;
        pvBuilt = opts;
        setHTML(sel, (E.pv_quelle.options || []).map(o => `<option>${esc(o)}</option>`).join(''));
        if (erst) {
          sel.onchange = () => { sel.dataset.geaendert = '1'; renderPv(); };
          $('sub_pv').querySelectorAll('input').forEach(el => {
            el.oninput = () => { el.dataset.geaendert = '1'; };
            el.onkeydown = ev => { if (ev.key === 'Enter') $('b_pv').click(); };
          });
          $('b_pv').onclick = async () => {
            let ok = true;
            for (const el of $('sub_pv').querySelectorAll('[data-pv]')) {
              const k = el.dataset.pv;
              if (!E[k] || !el.dataset.geaendert) continue;
              if (k === 'pv_passwort' && el.value === '') continue;    // leer = Passwort unverändert lassen
              const wert = k === 'pv_passwort' ? el.value : el.value.trim();
              ok = ok && await act(k, 'set', k === 'pv_quelle' ? { option: wert } : { value: wert }, 'pv_fb');
              if (ok) { delete el.dataset.geaendert; if (k === 'pv_passwort') el.value = ''; else T[k] = wert; }
            }
            if (ok && E.pv_uebernehmen) ok = await act('pv_uebernehmen', 'press', null, 'pv_fb');
            if (ok) $('pv_fb').textContent = '✓ übernommen – erste Abfrage läuft';
          };
        }
      }
      $('sub_pv').querySelectorAll('[data-pv]').forEach(el => {
        const k = el.dataset.pv;
        if (el === document.activeElement || el.dataset.geaendert || k === 'pv_passwort') return;
        const v = T[k] != null ? String(T[k]) : '';
        const soll = k === 'pv_abfrage' && v !== '' ? String(Math.round(parseFloat(v))) : v;
        if (el.value !== soll) el.value = soll;
      });
      const quelle = sel.value || 'Aus', j = pvInfo(), st = j.st || 'aus';
      setHidden('pv_felder', quelle === 'Aus');
      setHidden('pv_hint', quelle !== 'OpenDTU');
      const f = PV_FARBE[st] || 'var(--gy)';
      let zusatz = j.msg || (st === 'aus' ? 'keine PV-Quelle eingerichtet' : '');
      if (st === 'ok' || st === 'schlaeft') zusatz += isNum(j.alter) ? ' · vor ' + j.alter + ' s' : '';
      if (st === 'fehler' && isNum(j.alter)) zusatz += ' · letzte Antwort vor ' + (j.alter < 120 ? j.alter + ' s' : Math.round(j.alter / 60) + ' min');
      $('pv_st').style.setProperty('--mqc', f);
      setHTML('pv_st', `<b>● ${esc(PV_WORT[st] || st)}</b><span class="mut">${esc(zusatz)}</span>`);
      const w = fresh('pv_leistung') ? S.pv_leistung : null;
      setHidden('pv_r_wert', !(st === 'ok' || st === 'schlaeft'));
      setHTML('pv_wert', `<b>${watt(w)}</b> <span class="mut">· heute ${num(S.pv_heute, 2)} kWh · gesamt ${num(S.pv_gesamt, 1)} kWh</span>`);
    }

    // ---------- WLAN wechseln (pakete/wlan-laufzeit.yaml) ----------
    const augeKnopf = (knopf, ...felder) => {
      knopf.onclick = () => { const t = felder[0].type === 'password' ? 'text' : 'password'; felder.forEach(f => { f.type = t; }); };
    };
    let wlBuilt = null;
    function renderWlan() {
      const has = !!E.wlan_status && !!E.wlan_verbinden;
      show('sub_wl', has);
      if (!has) return;
      if (!wlBuilt) {
        wlBuilt = '-';
        augeKnopf($('wl_eye'), $('wl_pw'));
        $('wl_sel').onchange = () => setHidden('wl_r_ssid', $('wl_sel').value !== '__anders');
        $('wl_pw').onkeydown = ev => { if (ev.key === 'Enter') $('b_wl').click(); };
        $('b_wl').onclick = async () => {
          const ssid = $('wl_sel').value === '__anders' ? $('wl_ssid').value.trim() : $('wl_sel').value;
          const pw = $('wl_pw').value;
          const fb = $('wl_fb');
          if (!ssid) { fb.textContent = 'Bitte ein Netz wählen'; fb.style.color = 'var(--rd)'; return; }
          if (pw && pw.length < 8) { fb.textContent = 'WLAN-Passwörter haben mindestens 8 Zeichen'; fb.style.color = 'var(--rd)'; return; }
          if (ssid === T.wlan_ssid && !confirm('Mit „' + ssid + '“ ist der ESP schon verbunden. Trotzdem neu verbinden?')) return;
          let ok = await act('wlan_neu_ssid', 'set', { value: ssid }, 'wl_fb');
          ok = ok && await act('wlan_neu_passwort', 'set', { value: pw }, 'wl_fb');
          ok = ok && await act('wlan_verbinden', 'press', null, 'wl_fb');
          if (ok) { $('wl_pw').value = ''; fb.textContent = 'Verbinde mit „' + ssid + '“ … die Seite kann kurz nicht erreichbar sein'; fb.style.color = 'var(--t2)'; }
        };
      }
      // Netzliste aus der letzten Suche ("SSID: -54dB" je Zeile), doppelte Namen nur einmal (stärkstes Signal)
      const roh = T.wlan_netze || '';
      if (wlBuilt !== roh) {
        wlBuilt = roh;
        const netze = new Map();
        roh.split('\n').forEach(z => {
          const m = z.match(/^(.*): (-?\d+)dB$/);
          if (m && m[1] && (!netze.has(m[1]) || netze.get(m[1]) < +m[2])) netze.set(m[1], +m[2]);
        });
        if (T.wlan_ssid && !netze.has(T.wlan_ssid)) netze.set(T.wlan_ssid, null);
        const sel = $('wl_sel'), alt = sel.value || T.wlan_ssid;
        setHTML(sel, [...netze.entries()].sort((a, b) => (b[1] ?? -200) - (a[1] ?? -200))
          .map(([n, r]) => `<option value="${esc(n)}">${esc(n)}${r != null ? ' (' + r + ' dBm)' : ''}${n === T.wlan_ssid ? ' · verbunden' : ''}</option>`).join('')
          + '<option value="__anders">Anderes Netz (versteckt) …</option>');
        if ([...sel.options].some(o => o.value === alt)) sel.value = alt;
        setHidden('wl_r_ssid', sel.value !== '__anders');
      }
      let j = {};
      try { j = JSON.parse(T.wlan_status || '{}') || {}; } catch (_) { j = {}; }
      const rssi = fresh('wlan_signal') ? S.wlan_signal : null;
      let farbe = 'var(--gr)', wort = 'verbunden', zusatz = [T.wlan_ssid, isNum(rssi) ? Math.round(rssi) + ' dBm' : '', T.wlan_ip].filter(Boolean).join(' · ');
      if (j.st === 'verbinde') { farbe = 'var(--or)'; wort = 'verbinde'; zusatz = 'mit „' + (j.msg || '') + '“ … noch ' + (j.rest || 0) + ' s, sonst zurück zum bisherigen Netz'; }
      else if (j.st === 'fehler') { farbe = 'var(--rd)'; wort = 'nicht geklappt'; zusatz = '„' + (j.msg || '') + '“: Passwort falsch oder Netz zu schwach · zurück mit ' + (T.wlan_ssid || 'dem bisherigen Netz') + ' verbunden'; }
      $('wl_st').style.setProperty('--mqc', farbe);
      setHTML('wl_st', `<b>● ${wort}</b><span class="mut">${esc(zusatz)}</span>`);
      setText('wl_host', location.hostname.endsWith('.local') ? location.hostname : '<Gerätename>.local');
    }

    // ---------- Zugangsschutz (pakete/zugang.yaml) ----------
    let zgBuilt = false;
    function renderZugang() {
      const has = !!E.zugang_status && !!E.web_zugang_anwenden;
      show('sub_zg', has);
      if (!has) return;
      let j = {};
      try { j = JSON.parse(T.zugang_status || '{}') || {}; } catch (_) { j = {}; }
      const an = !!j.an;
      if (!zgBuilt) {
        zgBuilt = true;
        augeKnopf($('zg_eye'), $('zg_pw'), $('zg_pw2'));
        const fehler = t => { $('zg_fb').textContent = t; $('zg_fb').style.color = 'var(--rd)'; };
        $('b_zg').onclick = async () => {
          const u = $('zg_user').value.trim(), p = $('zg_pw').value, p2 = $('zg_pw2').value;
          const schonAn = !!(JSON.parse(T.zugang_status || '{}') || {}).an;
          if (!u) return fehler('Bitte einen Benutzer eintragen');
          if (/["\\:]/.test(u)) return fehler('Benutzer ohne " \\ und :');
          if (!(schonAn && p === '')) {
            if (p.length < 8) return fehler('Passwort mit mindestens 8 Zeichen');
            if (p !== p2) return fehler('Die beiden Passwörter sind nicht gleich');
          }
          if (!confirm('Zugangsschutz ' + (schonAn ? 'ändern' : 'einschalten') + '?\n\nBenutzer: ' + u + '\nDanach fragt der Browser nach Benutzer und Passwort. Passwort gut aufheben!')) return;
          let ok = await act('web_benutzer', 'set', { value: u }, 'zg_fb');
          if (ok && p) ok = await act('web_passwort', 'set', { value: p }, 'zg_fb');
          ok = ok && await act('web_zugang_anwenden', 'press', null, 'zg_fb');
          if (ok) { $('zg_pw').value = $('zg_pw2').value = ''; $('zg_fb').textContent = '✓ geschützt – Seite lädt neu, bitte anmelden'; setTimeout(() => location.reload(), 1500); }
        };
        $('b_zg_aus').onclick = async () => {
          if (!confirm('Zugangsschutz aufheben? Danach kann jeder im Netz das Dashboard öffnen.')) return;
          const ok = await act('web_zugang_zuruecksetzen', 'press', null, 'zg_fb');
          if (ok) $('zg_fb').textContent = '✓ Schutz aufgehoben';
        };
      }
      $('zg_st').style.setProperty('--mqc', an ? 'var(--gr)' : 'var(--gy)');
      setHTML('zg_st', an ? `<b>● geschützt</b><span class="mut">Benutzer „${esc(j.user || '')}“ · Anmeldung per Digest</span>`
        : '<b>● kein Schutz</b><span class="mut">jeder im Netz kann das Dashboard öffnen und Einstellungen ändern</span>');
      const u = $('zg_user');
      if (u !== document.activeElement && !u.dataset.geaendert && an && u.value !== (j.user || '')) u.value = j.user || '';
      u.oninput = u.oninput || (() => { u.dataset.geaendert = '1'; });
      setText('zg_pw_lb', an ? 'Neues Passwort' : 'Passwort');
      const ph = an ? 'leer = unverändert' : 'mind. 8 Zeichen';
      if ($('zg_pw').placeholder !== ph) $('zg_pw').placeholder = ph;
      setHidden('b_zg_aus', !an);
      setText('b_zg', an ? 'Speichern' : 'Schutz einschalten');
    }

    // ---------- Lesekopf-Test (Universal-Firmware) ----------
    let ltBuilt = false;
    function renderLesetest() {
      const has = !!E.lesekopf_testen && !!E.lesekopf_test;
      setHidden('lt', !has);
      if (!has) return;
      if (!ltBuilt) {
        ltBuilt = true;
        $('b_lt').onclick = () => act('lesekopf_testen', 'press', null, 'me_fb');
      }
      let j = {};
      try { j = JSON.parse(T.lesekopf_test || '{}') || {}; } catch (_) { j = {}; }
      const st = j.st || 'bereit';
      setHidden('lt_st', st === 'bereit');
      setText('b_lt', st === 'bereit' || st === 'laeuft' ? 'Test starten' : 'Nochmal');
      if ($('b_lt').disabled !== (st === 'laeuft')) $('b_lt').disabled = st === 'laeuft';
      const z = { laeuft: ['var(--or)', 'Test läuft', 'Testmuster gesendet, warte auf das Echo …'],
        ok: ['var(--gr)', 'Lesekopf in Ordnung', `Echo ${j.ok} von ${j.von} Bytes · Senden und Empfangen funktionieren`],
        kein: ['var(--rd)', 'kein Echo', `0 von ${j.von} Bytes${j.rx ? ' (' + j.rx + ' fremde Bytes)' : ''} – Sende-LED leuchtet nicht? RX/TX vertauscht? Spiegel zu weit weg?`],
        teil: ['var(--or)', 'Echo gestört', `${j.ok} von ${j.von} Bytes – Abstand ändern, Fremdlicht abschirmen`] }[st];
      if (z) {
        $('lt_st').style.setProperty('--mqc', z[0]);
        setHTML('lt_st', `<b>● ${z[1]}</b><span class="mut">${esc(z[2])}${j.baud ? ' · ' + j.baud + ' Baud' : ''}</span>`);
      }
    }

    // ---------- Firmware: Update von GitHub, Werkseinstellungen (nur fertige Firmware) ----------
    let fwBuilt = false, fwVersion = '', resetTimer = 0, pruefeSeit = 0, pruefeStand = '', instSeit = 0, instAlt = '', instTimer = 0;
    const UPD = { state: null, latest: '', current: '' };
    const UPT = { state: null, latest: '' };          // Testversion (dev-latest)
    // Eigener Build: neueste Version auf GitHub im Browser nachsehen (der ESP wird dafür nicht gebraucht).
    // Ergebnis 6 h im Browser merken, damit GitHub nicht bei jedem Öffnen gefragt wird.
    // Eine Abfrage der Release-Liste liefert beides: neuestes reguläres Release und den Text von dev-latest ("Bitte testen").
    const GH = { stand: 'offen', tag: '', url: 'https://github.com/2nice4u/esphome-stromzaehler/releases', test: '' };
    const verTeile = v => String(v || '').replace(/^v/, '').split(/[.-]/).slice(0, 3).map(x => parseInt(x, 10) || 0);
    // Gleiche Zahlen: fertige Version (1.5.0) ist neuer als Test-/dev-Stand (1.5.0-test1, 1.5.0-dev)
    const zusatz = v => /^\d+\.\d+\.\d+-/.test(String(v || '').replace(/^v/, ''));
    // Teststände (dev-latest): neu „<letztes Release>.dev.<Datum>.<Commit>“ = Stand NACH diesem Release
    // (1.6.0-beta1.dev.20261208.3577cf5); bis Dez. 2026 „1.6.0-dev.<Datum>.<Commit>“ = Stand VOR 1.6.0.
    const devDatum = v => { const m = String(v || '').match(/[.-]dev\.(\d{8})/); return m ? m[1] : ''; };
    const verLesen = v => {
      v = String(v || '').replace(/^v/, '');
      let m = v.match(/^(\d+\.\d+\.\d+)-dev\.(\d{8})\./);                 // altes Format: Vorabstand „dev“
      if (m) return { basis: m[1] + '-dev', datum: m[2], nach: false };
      m = v.match(/^(.*?)\.dev\.(\d{8})\./);                                  // neues Format: nach dem Release
      if (m) return { basis: m[1], datum: m[2], nach: true };
      return { basis: v, datum: '', nach: false };
    };
    // Release-Teil vergleichen: Zahlen, dann ohne Zusatz > rc > beta > alpha > test > dev, dann Nummer im Zusatz
    const basisVergleich = (a, b) => {
      const x = verTeile(a), y = verTeile(b);
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
      const z = v => { const m = String(v).match(/^\d+\.\d+\.\d+-([a-z]+)(\d*)/i); if (!m) return [9, 0];
        return [{ dev: 0, test: 1, alpha: 2, beta: 3, rc: 4 }[m[1].toLowerCase()] ?? 1, parseInt(m[2], 10) || 0]; };
      const p = z(a), q = z(b);
      return p[0] !== q[0] ? p[0] - q[0] : p[1] - q[1];
    };
    const neuer = (a, b) => {
      const x = verLesen(a), y = verLesen(b), c = basisVergleich(x.basis, y.basis);
      if (c !== 0) return c > 0;
      if (x.datum && y.datum) return x.datum !== y.datum ? x.datum > y.datum : String(a) !== String(b);
      return !!x.datum && x.nach;                                  // Teststand nach dem Release ist neuer als das Release
    };
    // Zeitpunkt des Baus (Eintrag „Firmware gebaut“, ISO-Zeit) als „ · gebaut 08.12.2026 20:15“
    const gebaut = () => { const d = T.firmware_gebaut ? new Date(T.firmware_gebaut) : null;
      return d && !isNaN(d) ? ' · gebaut ' + d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' +
        d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''; };
    // Teststand kurz: 1.6.0-beta1.dev.20261208.3577cf5 → 1.6.0-beta1 · Test vom 08.12.2026 (voller Stand im Tooltip)
    const kurzVer = v => { const l = verLesen(v); if (!l.datum) return String(v || '');
      return l.basis + ' · Test vom ' + l.datum.slice(6, 8) + '.' + l.datum.slice(4, 6) + '.' + l.datum.slice(0, 4); };
    function ghPruefen() {
      if (GH.stand !== 'offen') return;
      GH.stand = 'laeuft';
      try {
        const c = JSON.parse(localStorage.getItem('stromzaehlerGitHub') || 'null');
        // Gemerkten Stand verwerfen, wenn er veraltet ist: Test-Tag, oder die installierte Firmware ist schon neuer
        const brauchbar = c && c.v === 2 && c.tag && !zusatz(c.tag) && !(fwVersion && neuer(fwVersion, c.tag));
        if (brauchbar && Date.now() - c.zeit < 6 * 3600e3) { GH.tag = c.tag; GH.url = c.url || GH.url; GH.test = c.test || ''; GH.stand = 'ok'; schedule(); return; }
      } catch (_) {}
      fetch('https://api.github.com/repos/2nice4u/esphome-stromzaehler/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' } })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(liste => {
          // Neuestes reguläres Release: keine Entwürfe, keine Pre-Releases, keine Tags mit Zusatz (-test, -dev) – auch wenn der Haken fehlt
          let best = null, dev = null;
          for (const r of Array.isArray(liste) ? liste : []) {
            if (r.tag_name === 'dev-latest') { dev = r; continue; }
            if (r.draft || r.prerelease || !/^v?\d+\.\d+\.\d+$/.test(r.tag_name || '')) continue;
            if (!best || neuer(r.tag_name, best.tag_name)) best = r;
          }
          GH.tag = best ? best.tag_name : ''; GH.url = best ? best.html_url : GH.url; GH.stand = GH.tag ? 'ok' : 'fehler';
          GH.test = dev ? bitteTesten(dev.body) : '';
          try { localStorage.setItem('stromzaehlerGitHub', JSON.stringify({ v: 2, zeit: Date.now(), tag: GH.tag, url: GH.url, test: GH.test })); } catch (_) {}
        })
        .catch(() => { GH.stand = 'fehler'; })
        .finally(schedule);
    }
    // Abschnitt "## Bitte testen" aus dem Text von dev-latest als einfaches HTML (Liste, fett, Code, Links als Text)
    function bitteTesten(md) {
      const zeilen = String(md || '').replace(/\r/g, '').split('\n');
      let an = false; const aus = [];
      for (const z of zeilen) {
        if (/^##\s+Bitte testen/i.test(z)) { an = true; continue; }
        if (an && /^##\s/.test(z)) break;
        if (an && z.trim()) aus.push(z.trim());
      }
      const inl = t => esc(t).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
      const li = aus.filter(z => /^[-*]\s/.test(z));
      if (!aus.length) return '';
      return li.length === aus.length ? '<ul style="margin:0;padding-left:18px">' + li.map(z => '<li>' + inl(z.slice(2)) + '</li>').join('') + '</ul>'
        : aus.map(z => '<div>' + inl(z.replace(/^[-*]\s/, '• ')) + '</div>').join('');
    }

    // ---------- Diagnose (pakete/diagnose.yaml) ----------
    const DG = { sp: [], lp: [], spT: 0, lpT: 0, evRoh: null, gebaut: false };
    const dauerTxt = l => l < 3600 ? Math.floor(l / 60) + ' min' : l < 172800 ? Math.floor(l / 3600) + ' h ' + Math.floor(l % 3600 / 60) + ' min' : Math.floor(l / 86400) + ' Tage';
    const spark = (a, max) => {
      if (a.length < 2) return '';
      const m = max || Math.max(...a) || 1, w = 90, h = 20;
      const pts = a.map((v, i) => (i * w / (a.length - 1)).toFixed(1) + ',' + (h - 1 - (v / m) * (h - 2)).toFixed(1)).join(' ');
      return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
    };
    // neuer Messwert (kommt jede Minute): an den Verlauf seit dem Öffnen anhängen, höchstens 3 h
    const dgMerk = (a, k, tk) => { if (isNum(S[k]) && seen[k] && seen[k] !== DG[tk]) { DG[tk] = seen[k]; a.push(S[k]); if (a.length > 180) a.shift(); } };
    function dgBericht() {
      // nie in den Bericht: Zugangsdaten, WLAN-Namen, Adressen, Standort, Zählernummer (steckt in den Rohdaten)
      const geheim = /pass|benutzer|user|ssid|adresse|token|key|secret|wlan|zugang|standort|rohdaten|mqtt_status|diagnose_ereignisse/i;
      const werte = {}, texte = {};
      Object.keys(E).forEach(k => {
        const d = E[k].domain;
        if (d === 'text' || geheim.test(k)) return;                  // Eingabefelder (Passwörter, Adressen) nie
        if (d === 'sensor') werte[k] = S[k];
        else if (k in T && k !== 'verlauf_7_tage') texte[k] = T[k];
      });
      let ev = null; try { ev = JSON.parse(T.diagnose_ereignisse || 'null'); } catch (_) {}
      if (ev && Array.isArray(ev.e)) ev.e.forEach(e => { e[2] = String(e[2]).replace(/^(WLAN gewechselt:).*/, '$1 ***'); });
      const r = { erstellt: new Date().toISOString(), firmware: fwVersion, browser: navigator.userAgent, sensoren: werte, zustand: texte, ereignisse: ev };
      let txt = JSON.stringify(r, null, 1);
      txt = txt.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, 'x.x.x.x');   // IP-Adressen unkenntlich
      const a = document.createElement('a'), d = new Date(), z = n => String(n).padStart(2, '0');
      a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      a.download = `stromzaehler-diagnose-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      $('dg_fb').textContent = '✓ gespeichert – ohne Passwörter, WLAN-Namen und Adressen';
    }
    function renderDiagnose() {
      const has = !!E.speicher_frei || !!E.diagnose_ereignisse;
      show('sub_dg', has);
      if (!has) return;
      if (!DG.gebaut) {
        DG.gebaut = true;
        $('b_dg').onclick = dgBericht;
        $('b_dgzs').onclick = async () => {
          const v = $('dg_zs').value.trim();
          if (await act('zeitserver', 'set', { value: v }, 'dg_fb')) { T.zeitserver = v; $('dg_fb').textContent = '✓ Zeitserver: ' + (v || 'Standard (pool.ntp.org)'); }
        };
        $('dg_zs').addEventListener('keydown', e => { if (e.key === 'Enter') $('b_dgzs').click(); });
        $('b_dgst').onclick = loeschDialog;
        $('b_dgr').onclick = async () => {
          if (!confirm('Diagnose zurücksetzen?\n\nNeustarts, Netz-Abbrüche, Zähler-Lücke, alle Ereignisse und der Absturzbericht werden gelöscht. Tipp: vorher den Diagnosebericht speichern.')) return;
          if (await act('diagnose_zuruecksetzen', 'press', null, 'dg_fb')) $('dg_fb').textContent = '✓ zurückgesetzt';
        };
      }
      setHidden('b_dgr', !E.diagnose_zuruecksetzen);
      setHidden('b_dgst', !E.statistik_loeschen);
      // Uhrzeit und Zeitserver
      setHidden('dg_zt_r', !E.zeitserver);
      if (E.zeitserver) {
        setText('dg_uhr', T.uhrzeit || '–');
        if (document.activeElement !== $('dg_zs') && $('dg_zs').value !== String(T.zeitserver || '')) $('dg_zs').value = T.zeitserver || '';
      }
      const l = isNum(S.laufzeit) ? S.laufzeit : null;
      setText('dg_lz', l == null ? '–' : dauerTxt(l));
      setText('dg_ns', isNum(S.neustarts) ? String(Math.round(S.neustarts)) : '–');
      setText('dg_ab', isNum(S.netz_abbrueche) ? String(Math.round(S.netz_abbrueche)) : '–');
      setText('dg_zl', isNum(S.zaehler_luecke_max) ? Math.round(S.zaehler_luecke_max) + ' s' : '–');
      // letzter Neustart
      setHidden('dg_ng_r', !E.neustart_grund);
      if (E.neustart_grund) {
        const g = T.neustart_grund ? String(T.neustart_grund) : '–';
        const schlecht = /panic|exception|watchdog|wdt|brownout/i.test(g);
        setHTML('dg_ng', `<span${schlecht ? ' style="color:var(--or);font-weight:600"' : ''}>${esc(g)}</span>${l != null ? ` <span class="mut">· vor ${dauerTxt(l)}</span>` : ''}`);
      }
      // Speicher und Loop-Zeit mit Verlauf seit dem Öffnen
      dgMerk(DG.sp, 'speicher_frei', 'spT'); dgMerk(DG.lp, 'loop_zeit_max', 'lpT');
      setHidden('dg_sp_r', !E.speicher_frei);
      if (E.speicher_frei) {
        const kb = k => isNum(S[k]) ? Math.round(S[k] / 1024) + ' kB' : '–';
        const knapp = isNum(S.speicher_groesster_block) && S.speicher_groesster_block < 16384;
        setHTML('dg_sp', `${spark(DG.sp)}${kb('speicher_frei')} <span class="mut">· min ${kb('speicher_minimum')} ·</span> <span${knapp ? ' style="color:var(--or);font-weight:600"' : ' class="mut"'}>Block ${kb('speicher_groesster_block')}</span>`);
      }
      setHidden('dg_ct_r', !E.chip_temperatur);
      if (E.chip_temperatur) setText('dg_ct', isNum(S.chip_temperatur) ? num(S.chip_temperatur, 0) + ' °C' : '–');
      setHidden('dg_lp_r', !E.loop_zeit_max);
      if (E.loop_zeit_max) {
        const lz = S.loop_zeit_max;
        setHTML('dg_lp', !isNum(lz) ? '–' : `${spark(DG.lp, Math.max(1000, ...DG.lp))}<span${lz >= 500 ? ' style="color:var(--or);font-weight:600"' : ''}>${Math.round(lz)} ms</span>${lz >= 500 ? ' <span class="mut">· hängt kurz</span>' : ''}`);
      }
      // Ereignisse
      const ab = T.diagnose_absturz || '';
      setHidden('dg_ab_r', !ab);
      if ($('dg_ab').textContent !== ab) $('dg_ab').textContent = ab;
      if (!$('b_dgab').onclick) $('b_dgab').onclick = () => {
        const fertig = () => { $('b_dgab').textContent = '✓ kopiert'; };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ab).then(fertig, () => {});
        else { const r = document.createRange(); r.selectNodeContents($('dg_ab')); getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand('copy'); fertig(); }
      };
      setHidden('dg_ev_r', !E.diagnose_ereignisse);
      if (E.diagnose_ereignisse && T.diagnose_ereignisse !== DG.evRoh) {
        DG.evRoh = T.diagnose_ereignisse;
        let j = null; try { j = JSON.parse(DG.evRoh || 'null'); } catch (_) {}
        const FARBE = ['var(--gy)', 'var(--gr)', 'var(--or)', 'var(--rd)'];
        const heute = new Date().toDateString(), z = n => String(n).padStart(2, '0');
        const zeit = t => { if (!t) return 'Zeit unbekannt'; const d = new Date(t * 1000);
          return (d.toDateString() === heute ? '' : z(d.getDate()) + '.' + z(d.getMonth() + 1) + '. ') + z(d.getHours()) + ':' + z(d.getMinutes()); };
        const ev = j && Array.isArray(j.e) ? j.e : [];
        setHTML('dg_ev', ev.length ? ev.map(e => `<div class="${e[3] !== j.b ? 'alt' : ''}"><span class="zt">${zeit(e[0])}</span><span><i style="background:${FARBE[e[1]] || FARBE[0]}"></i>${esc(e[2])}</span></div>`).join('')
          : '<div><span class="mut">noch keine Ereignisse</span></div>');
      }
    }

    function renderFirmware() {
      const hasUpd = !!E.firmware, hasReset = !!E.werkseinstellungen;
      const eigen = !hasUpd && !!fwVersion;          // eigener Build: kein Update von GitHub im ESP
      show('sub_fw', hasUpd || hasReset || eigen);
      if (eigen) {
        ghPruefen();
        setText('fw_ist', 'v' + kurzVer(fwVersion) + gebaut());
        setHidden('fw_r_upd', false);
        let txt = '<span class="mut">prüfe …</span>';
        if (GH.stand === 'ok') txt = neuer(GH.tag, fwVersion)
          ? `<b style="color:var(--zs)">${esc(GH.tag)} verfügbar</b>`
          : '<span style="color:var(--gr)">✓ aktuell</span>';
        else if (GH.stand === 'fehler') txt = '<span class="mut">nicht geprüft (GitHub im Browser nicht erreichbar)</span>';
        setHTML('fw_neu', txt);
        setText('fw_fb', GH.stand === 'ok' && neuer(GH.tag, fwVersion)
          ? 'Eigener Build: im ESPHome Builder auf „Install“ drücken (am PC: git pull und neu bauen).' : '');
        if ($('fw_notes').href !== GH.url) $('fw_notes').href = GH.url;
        ['b_fw_inst', 'b_fw_check', 'fw_bar', 'fw_reset'].forEach(id => setHidden(id, true));
        return;
      }
      if (!hasUpd && !hasReset) return;
      if (!fwBuilt) {
        fwBuilt = true;
        $('b_fw_check').onclick = async () => {
          if (await act('firmware_pruefen', 'press', null, 'fw_fb')) {
            $('fw_fb').textContent = 'prüfe auf GitHub …';
            pruefeSeit = Date.now(); pruefeStand = UPD.state + '|' + UPD.latest;
            setTimeout(schedule, 31000);
          }
        };
        $('b_fw_inst').onclick = async () => {
          if (await act('firmware', 'install', null, 'fw_fb')) {
            // Der ESP meldet beim Laden keinen Fortschritt (Download läuft im Hauptprogramm) – Zeit im Browser zählen
            instSeit = Date.now(); instAlt = fwVersion;
            clearInterval(instTimer); instTimer = setInterval(schedule, 1000);
          }
        };
        $('fw_tsw').onclick = async () => {
          const an = $('fw_tsw').getAttribute('aria-checked') !== 'true';
          if (await act('testversionen_anbieten', an ? 'turn_on' : 'turn_off', null, 'fw_fb')) {
            T.testversionen_anbieten = an; $('fw_tsw').setAttribute('aria-checked', an ? 'true' : 'false');
            if (an) $('fw_fb').textContent = 'prüfe Testversion auf GitHub …';
            schedule();
          }
        };
        $('b_fw_tinst').onclick = async () => {
          if (!confirm('Testversion ' + UPT.latest + ' installieren?\n\nTestversionen sind neu und können Fehler enthalten. Zurück zur fertigen Version geht jederzeit hier unter Firmware.')) return;
          if (await act('firmware_testversion', 'install', null, 'fw_fb')) {
            instSeit = Date.now(); instAlt = fwVersion;
            clearInterval(instTimer); instTimer = setInterval(schedule, 1000);
          }
        };
        const frage = an => { $('b_reset').hidden = an; $('reset_frage').hidden = !an; clearTimeout(resetTimer); if (an) resetTimer = setTimeout(() => frage(false), 10000); };
        $('b_reset').onclick = () => frage(true);
        $('b_reset_nein').onclick = () => frage(false);
        $('b_reset_ja').onclick = async () => {
          frage(false);
          if (await act('werkseinstellungen', 'press', null, 'fw_fb')) $('fw_fb').textContent = 'Einstellungen werden gelöscht, der ESP startet neu …';
        };
      }
      const BOARDS = { 'esp32dev': 'ESP32-DevKit', 'd1-mini-esp32': 'Wemos D1 mini ESP32', 'esp32-c3': 'ESP32-C3', 'wt32-eth01': 'WT32-ETH01' };
      const ver = fwVersion ? 'v' + kurzVer(fwVersion) : (UPD.current ? 'v' + kurzVer(UPD.current) : '–');
      const brd = T.firmware_board ? ' · ' + (BOARDS[T.firmware_board] || T.firmware_board) : '';
      setText('fw_ist', ver + brd + gebaut());
      const fwTitel = (devDatum(fwVersion) ? 'Stand ' + fwVersion + '\n' : '') + (T.firmware_board ? 'Firmware für ' + (BOARDS[T.firmware_board] || T.firmware_board) + ' – Updates kommen aus manifest-' + T.firmware_board + '.json' : '');
      if ($('fw_ist').title !== fwTitel) $('fw_ist').title = fwTitel;
      setHidden('fw_reset', !hasReset);
      setHidden('b_fw_check', !E.firmware_pruefen);
      setHidden('fw_r_upd', !hasUpd);
      const st = UPD.state, cur = fwVersion || UPD.current;
      // ESPHome meldet "Update verfügbar", sobald sich die Versionen unterscheiden – auch wenn die installierte
      // Testversion neuer ist. Dann ist die fertige Version der Weg zurück, kein Update.
      const zurueck = st === 'UPDATE AVAILABLE' && !!cur && !neuer(UPD.latest, cur);
      let inst = st === 'INSTALLING';
      let txt = '–';
      if (st === 'NO UPDATE') txt = '<span style="color:var(--gr)">✓ aktuell</span>';
      else if (zurueck) txt = `<span style="color:var(--gr)">✓ Testversion installiert</span> <span class="mut">· fertige Version v${esc(UPD.latest)}</span>`;
      else if (st === 'UPDATE AVAILABLE') txt = `<b style="color:var(--zs)">v${esc(UPD.latest)} verfügbar</b>`;
      else if (inst) txt = '<span style="color:var(--or)">wird installiert …</span>';
      else if (hasUpd) txt = '<span class="mut">kein Update gefunden – noch nicht geprüft, GitHub nicht erreichbar oder neuestes Release ohne Update-Datei</span>';
      setHTML('fw_neu', txt);
      // Rückmeldung zu "Jetzt prüfen": Ergebnis da → Text weg; nach 30 s ohne Ergebnis → Hinweis aufs Log
      if (pruefeSeit) {
        if (UPD.state + '|' + UPD.latest !== pruefeStand || UPD.state === 'NO UPDATE' || UPD.state === 'UPDATE AVAILABLE') { $('fw_fb').textContent = ''; pruefeSeit = 0; }
        else if (Date.now() - pruefeSeit > 30000) { $('fw_fb').textContent = 'kein Ergebnis von GitHub – Details im Log (ESPHome ↗)'; pruefeSeit = 0; }
      }
      // Update läuft: Zeit zählen, Neustart erkennen, danach neue Version melden
      if (instSeit) {
        const sek = Math.round((Date.now() - instSeit) / 1000), weg = Date.now() - lastMsg > 4000;
        if (fwVersion && fwVersion !== instAlt) {
          $('fw_fb').innerHTML = `<span style="color:var(--gr)">✓ aktualisiert auf v${esc(fwVersion)}</span>`;
          instSeit = 0; clearInterval(instTimer);
        } else if (sek > 180) {
          $('fw_fb').textContent = 'Kein Neustart mit neuer Version erkannt – Details im Log (ESPHome ↗)';
          instSeit = 0; clearInterval(instTimer);
        } else {
          inst = true;
          $('fw_fb').textContent = weg ? `ESP startet neu … (${sek} s)` : `lade von GitHub … ${sek} s (dauert meist 20–40 s), danach Neustart`;
        }
      }
      if (instSeit) setHTML('fw_neu', '<span style="color:var(--or)">wird installiert …</span>');
      setHidden('b_fw_inst', st !== 'UPDATE AVAILABLE' || !!instSeit);
      const instTxt = zurueck ? 'Zurück zu v' + UPD.latest : 'Jetzt aktualisieren';
      if ($('b_fw_inst').textContent !== instTxt) $('b_fw_inst').textContent = instTxt;
      $('b_fw_inst').classList.toggle('btn2', zurueck);
      // Testversion (dev-latest): Schalter, Stand mit Datum, Installieren, "Bitte testen"
      const hasT = !!E.testversionen_anbieten && !!E.firmware_testversion;
      const tAn = hasT && T.testversionen_anbieten === true;
      setHidden('fw_r_tsw', !hasT);
      if (hasT) { const a = tAn ? 'true' : 'false'; if ($('fw_tsw').getAttribute('aria-checked') !== a) $('fw_tsw').setAttribute('aria-checked', a); }
      setHidden('fw_r_test', !tAn);
      const tNeu = tAn && UPT.state === 'UPDATE AVAILABLE' && !!UPT.latest && (!cur || neuer(UPT.latest, cur));
      if (tAn) {
        ghPruefen();
        const kurz = esc(kurzVer(UPT.latest));
        let tt = '<span class="mut">prüfe …</span>';
        if (tNeu) tt = `<b style="color:var(--zs)">v${kurz} verfügbar</b>`;
        else if (UPT.state === 'NO UPDATE') tt = `<span style="color:var(--gr)">✓ installiert</span> <span class="mut">· v${kurz}</span>`;
        else if (UPT.state === 'UPDATE AVAILABLE') tt = `<span class="mut">keine neuere Testversion (v${kurz})</span>`;
        else if (UPT.state) tt = '<span class="mut">nicht gefunden – GitHub nicht erreichbar?</span>';
        if (instSeit) tt = '<span style="color:var(--or)">wird installiert …</span>';
        setHTML('fw_test', tt);
        if ((UPT.state === 'NO UPDATE' || UPT.state === 'UPDATE AVAILABLE') && /prüfe Testversion/.test($('fw_fb').textContent)) $('fw_fb').textContent = '';
      }
      setHidden('b_fw_tinst', !tNeu || !!instSeit);
      setHidden('fw_tnotes', !tAn);
      if (tAn && GH.test) setHTML('fw_bt_t', GH.test);
      setHidden('fw_bt', !(tAn && GH.test));
      if (instSeit) setHidden('b_fw_check', true);
      setHidden('fw_bar', !inst);
    }

    // Statusgruppe in der Kopfzeile: live · MQTT · Ortsnetz
    function renderStatus(live) {
      const mq = $('g_mq'), on = $('g_on');
      // MQTT: nur sichtbar, wenn eingebaut und eingeschaltet
      const mqAn = !!E.mqtt_aktiv && T.mqtt_aktiv === true;
      mq.hidden = !mqAn;
      if (mqAn) {
        mq.firstChild.style.background = live ? (mqFarbe(T.mqtt_status) || 'var(--gy)') : 'var(--gy)';
        mq.title = 'MQTT: ' + (T.mqtt_status || '–');
      }
      // PV: sichtbar, wenn eine Quelle eingerichtet ist
      const pv = $('g_pv'), pa = pvAn();
      pv.hidden = !pa;
      if (pa) {
        pv.firstChild.style.background = live ? PV_FARBE[pvInfo().st] || 'var(--gy)' : 'var(--gy)';
        pv.title = 'PV: ' + (PV_WORT[pvInfo().st] || '–') + (pvInfo().msg ? ' · ' + pvInfo().msg : '');
      }
      // Ortsnetz: sichtbar, wenn die Komponente eingebaut ist
      const onDa = !!E.ortsnetz_senden;
      on.hidden = !onDa;
      if (onDa) {
        const st = String(T.ortsnetz_status || '');
        let f = 'var(--gy)';
        if (live && T.ortsnetz_senden === true) f = /^2\d\d/.test(st) ? 'var(--gr)' : /^(sammelt|wartet)/.test(st) ? 'var(--or)' : st ? 'var(--rd)' : 'var(--gy)';
        on.firstChild.style.background = f;
        on.title = 'Ortsnetz: ' + (T.ortsnetz_senden === true ? (st || '–') : 'Senden aus');
      }
    }

    // Einstellungen: Karte nur, wenn es etwas einzustellen gibt; beim Laden immer zugeklappt
    function renderEinstellungen() {
      const me = !$('sub_me').hidden, on = !$('sub_on').hidden, mq = !$('sub_mq').hidden, fw = !$('sub_fw').hidden, pv = !$('sub_pv').hidden,
        wl = !$('sub_wl').hidden, zg = !$('sub_zg').hidden, dg = !$('sub_dg').hidden, ta = !$('sub_ta').hidden;
      show('c_set', me || on || mq || fw || pv || wl || zg || dg || ta);
      // zwei Spalten: links Zähler (+ MQTT), rechts Ortsnetz; ohne Ortsnetz kommt MQTT nach rechts
      const ziel = on ? $('scol_l') : $('scol_r');
      if ($('sub_mq').parentNode !== ziel) ziel.appendChild($('sub_mq'));
      if ($('sub_mq').nextElementSibling !== $('sub_pv')) $('sub_mq').after($('sub_pv'));   // PV direkt unter MQTT
      if ($('sub_pv').nextElementSibling !== $('sub_wl')) $('sub_pv').after($('sub_wl'));
      if ($('sub_wl').nextElementSibling !== $('sub_zg')) $('sub_wl').after($('sub_zg'));
      if ($('sub_me').nextElementSibling !== $('sub_ta')) $('sub_me').after($('sub_ta'));   // Tarife unter dem Zähler
      if ($('scol_l').lastElementChild !== $('sub_fw')) $('scol_l').appendChild($('sub_fw'));   // Firmware immer links unten
      if ($('scol_r').lastElementChild !== $('sub_dg')) $('scol_r').appendChild($('sub_dg'));   // Diagnose immer rechts unten
      const rechtsLeer = ![...$('scol_r').children].some(c => !c.hidden), linksLeer = ![...$('scol_l').children].some(c => !c.hidden);
      $('scol_r').hidden = rechtsLeer; $('scol_l').hidden = linksLeer;
      $('sgrid').classList.toggle('eins', rechtsLeer || linksLeer);
      setText('set_teile', '· ' + [me ? 'Zähler' : '', ta ? 'Tarife' : '', on ? 'Ortsnetz · Standort' : '', mq ? 'MQTT' : '', pv ? 'PV' : '', wl ? 'WLAN' : '', zg ? 'Zugang' : '', fw ? 'Firmware' : '', dg ? 'Diagnose' : ''].filter(Boolean).join(' · '));
    }

    // Einstellmaske: Zeilen werden einmal gebaut, danach nur Werte aktualisiert
    const SET = [
      ['ortsnetz_senden', 'switch', 'send', 'Senden'],
      ['ortsnetz_testmodus', 'switch', 'flask', 'Testmodus'],
      ['ortsnetz_statistik_senden', 'switch', 'stat', 'Statistik mitsenden'],
      ['ortsnetz_standort', 'text', 'pin', 'Standort'],
      ['ortsnetz_standort_genauigkeit', 'select', 'target', 'Genauigkeit'],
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
          else if (typ === 'text' && k === 'ortsnetz_standort')
            ctl = `<span class="inw"><input class="in" type="text" data-k="${k}" aria-label="${label}" placeholder="52.425219, 11.203260"><button class="mapbtn" type="button" id="b_map" title="Auf Karte wählen" aria-label="Standort auf Karte wählen">${ic(P.map, 17)}</button></span>`;
          else if (typ === 'text') ctl = `<input class="in" type="text" data-k="${k}" aria-label="${label}">`;
          else ctl = `<select class="in" data-k="${k}" aria-label="${label}">${(E[k].options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
          const hint = k === 'ortsnetz_standort_genauigkeit'
            ? `<div class="hint" id="gen_hint"></div>` : '';
          return `<div class="row"><span class="lb">${ic(P[icon], 16)}${label}</span>${ctl}</div>${hint}`;
        }).join('');
        $('set').querySelectorAll('.sw').forEach(b => b.onclick = async () => {
          const an = b.getAttribute('aria-checked') !== 'true';
          if (await act(b.dataset.k, an ? 'turn_on' : 'turn_off')) {   // sofort umspringen; die Meldung des ESP folgt
            T[b.dataset.k] = an;
            b.setAttribute('aria-checked', an ? 'true' : 'false');
          }
        });
        $('set').querySelectorAll('input').forEach(el => {
          el.onchange = () => act(el.dataset.k, 'set', { value: el.value });
          el.onkeydown = ev => { if (ev.key === 'Enter') el.blur(); };
        });
        $('set').querySelectorAll('select').forEach(el => el.onchange = () => act(el.dataset.k, 'set', { option: el.value }));
        $('b_now').hidden = !E.ortsnetz_jetzt_senden;
        if ($('b_map')) $('b_map').onclick = kartenDialog;
      }
      $('set').querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k;
        if (el.classList.contains('sw')) {          // Schalter immer aktualisieren (auch mit Fokus nach dem Klick)
          setAria(el, T[k] === true || T[k] === 'ON' ? 'true' : 'false');
          return;
        }
        if (el === document.activeElement) return;   // Eingabefeld/Auswahl nicht überschreiben, während man tippt/auswählt
        if (T[k] != null && el.value !== T[k]) el.value = T[k];
      });
      // Erklärung zur Genauigkeit mit dem Standort, wie er gesendet wird
      const gh = $('gen_hint');
      if (gh) {
        const n = stellen();
        const ll = llParse(T.ortsnetz_standort) || [];
        const zeigt = { 3: 'den Straßenzug', 4: 'das Grundstück', 5: 'die Hauswand', 6: 'die genaue Stelle im Haus' }[n] || '';
        setHTML(gh, 'Die Karte auf ortsnetz-auslastung.de ist öffentlich. Mit ' + n + ' Stellen zeigt sie ' + zeigt + '. ' +
          (n === 3 ? 'Das reicht für die Auswertung im Ortsnetz.' : 'Für die Auswertung im Ortsnetz reichen 3 Stellen (ca. 100 m).') +
          (ll.length === 2 ? '<br>Gesendet wird: <b>' + ll[0].toFixed(n) + ', ' + ll[1].toFixed(n) + '</b>' : ''));
      }
    }


    // ---------- Standort auf der Karte wählen (Leaflet + OpenStreetMap, braucht Internet im Browser) ----------
    const LF = { js: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='],
                 css: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='] };
    let lfLaden = null;
    function leaflet() {
      if (window.L && window.L.map) return Promise.resolve(window.L);
      if (!lfLaden) lfLaden = new Promise((ok, fehler) => {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = LF.css[0]; l.integrity = LF.css[1]; l.crossOrigin = '';
        document.head.appendChild(l);
        const s = document.createElement('script');
        s.src = LF.js[0]; s.integrity = LF.js[1]; s.crossOrigin = '';
        s.onload = () => ok(window.L);
        s.onerror = () => { lfLaden = null; fehler(new Error('Karte nicht ladbar')); };
        document.head.appendChild(s);
      });
      return lfLaden;
    }
    // Nachkommastellen der Standort-Genauigkeit (aus "3 Stellen (ca. 100 m)")
    function stellen() { const m = String(T.ortsnetz_standort_genauigkeit || '').match(/^(\d)/); return m ? +m[1] : 3; }
    // "52.425219, 11.203260", "52.425219,11.203260", "52,4252 11,2033" -> [lat, lon] oder null
    function llParse(s) {
      s = String(s || '').trim();
      const t = s.indexOf('.') >= 0 ? s.split(/[\s,;]+/) : s.split(/[\s;]+/).map(x => x.replace(',', '.'));
      const ll = t.filter(Boolean).map(Number);
      if (ll.length !== 2 || !ll.every(isFinite) || Math.abs(ll[0]) > 90 || Math.abs(ll[1]) > 180 || (ll[0] === 0 && ll[1] === 0)) return null;
      return ll;
    }
    async function kartenDialog() {
      const feld = $('set').querySelector('[data-k=ortsnetz_standort]');
      const bekannt = llParse(feld && feld.value) || llParse(T.ortsnetz_standort);
      const ov = document.createElement('div');
      ov.className = 'ov';
      ov.innerHTML = `<div class="ovc" role="dialog" aria-label="Standort auf Karte wählen">
  <div class="ovh"><span style="color:var(--st)">${ic(P.map, 18)}</span>Standort auf Karte wählen</div>
  <div class="ovs"><input class="in" id="ov_q" type="search" placeholder="Adresse suchen, z. B. Hauptstraße 1, Musterstadt" aria-label="Adresse suchen">
   <button class="btn btn2" id="ov_go">${ic(P.search, 14)} Suchen</button></div>
  <div class="ovres" id="ov_res"></div>
  <div id="ov_map"></div>
  <div class="ovf"><span class="sm mut" id="ov_info">Auf die Karte klicken, um den Standort zu setzen.</span>
   <span style="display:flex;gap:8px"><button class="btn btn2" id="ov_ab">Abbrechen</button><button class="btn" id="ov_ok" disabled>Übernehmen</button></span></div></div>`;
      document.body.appendChild(ov);
      const tasten = e => { if (e.key === 'Escape') zu(); };
      const zu = () => { document.removeEventListener('keydown', tasten); ov.remove(); };
      document.addEventListener('keydown', tasten);
      ov.addEventListener('click', e => { if (e.target === ov) zu(); });
      $('ov_ab').onclick = zu;
      let L;
      try { L = await leaflet(); } catch (_) {
        $('ov_map').innerHTML = '<p class="mut" style="padding:20px;text-align:center">Die Karte braucht Internet im Browser ' +
          '(unpkg.com und openstreetmap.org). Ohne Internet die Koordinaten bitte von Hand eintragen.</p>';
        return;
      }
      const map = L.map('ov_map', { zoomControl: true }).setView(bekannt || [52.425219, 11.203260], bekannt ? 17 : 13);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende' }).addTo(map);
      const mk = L.circleMarker([0, 0], { radius: 7, color: '#f97316', weight: 3, fillColor: '#f97316', fillOpacity: 0.9 });
      const box = L.rectangle([[0, 0], [0, 0]], { color: '#f97316', weight: 1.5, dashArray: '4 4', fillOpacity: 0.12 });
      let pos = null;
      function setzen(ll) {
        pos = ll;
        const n = stellen(), h = 0.5 * Math.pow(10, -n), r = [+ll[0].toFixed(n), +ll[1].toFixed(n)];
        mk.setLatLng(ll).addTo(map);
        box.setBounds([[r[0] - h, r[1] - h], [r[0] + h, r[1] + h]]).addTo(map);   // Feld, das mit n Stellen gesendet wird
        $('ov_info').innerHTML = `Gewählt: <b>${ll[0].toFixed(6)}, ${ll[1].toFixed(6)}</b><br>Gesendet wird mit ${n} Stellen: ` +
          `${r[0].toFixed(n)}, ${r[1].toFixed(n)} – das gestrichelte Feld zeigt diese Genauigkeit.`;
        $('ov_ok').disabled = false;
      }
      if (bekannt) setzen(bekannt);
      map.on('click', e => setzen([e.latlng.lat, e.latlng.lng]));
      setTimeout(() => map.invalidateSize(), 60);
      // Adresssuche (Nominatim/OpenStreetMap; nur auf Knopfdruck, keine Suche beim Tippen)
      async function suchen() {
        const q = $('ov_q').value.trim();
        if (!q) return;
        const res = $('ov_res');
        res.textContent = 'Suche …';
        try {
          const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=de&q=' + encodeURIComponent(q));
          const j = await r.json();
          if (!Array.isArray(j) || !j.length) { res.textContent = 'Nichts gefunden – anders schreiben oder auf der Karte suchen.'; return; }
          res.innerHTML = j.map((x, i) => `<button data-i="${i}">${esc(x.display_name)}</button>`).join('');
          res.querySelectorAll('button').forEach(b => b.onclick = () => {
            const x = j[+b.dataset.i], ll = [+x.lat, +x.lon];
            map.setView(ll, 18);
            setzen(ll);
            res.textContent = 'Markierung bei Bedarf durch Klick auf das eigene Haus korrigieren.';
          });
        } catch (_) { res.textContent = 'Adresssuche nicht erreichbar (Internet?).'; }
      }
      $('ov_go').onclick = suchen;
      $('ov_q').onkeydown = e => { if (e.key === 'Enter') suchen(); };
      $('ov_ok').onclick = async () => {
        if (!pos) return;
        const v = pos[0].toFixed(6) + ', ' + pos[1].toFixed(6);
        if (feld) feld.value = v;
        if (await act('ortsnetz_standort', 'set', { value: v })) { T.ortsnetz_standort = v; zu(); schedule(); }
        else $('ov_info').textContent = 'Speichern hat nicht geklappt – siehe Meldung in der Karte.';
      };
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
        return true;
      } catch (err) {
        fb.textContent = 'Fehler: ' + err.message;
        fb.style.color = 'var(--rd)';
        return false;
      }
    }

    // ---------- Aufbau ----------
    const stEl = document.createElement('style');
    stEl.textContent = css;
    document.head.appendChild(stEl);
    let vp = document.querySelector('meta[name=viewport]');
    if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width,initial-scale=1'; document.head.appendChild(vp); }
    document.title = 'Stromzähler';
    favicon();
    document.body.innerHTML = html;
    $('b_now').onclick = () => act('ortsnetz_jetzt_senden', 'press');
    $('set_tog').onclick = () => {
      const auf = $('set_body').hidden;
      $('set_body').hidden = !auf;
      $('set_tog').textContent = auf ? 'zuklappen ▴' : 'aufklappen ▾';
      $('set_tog').setAttribute('aria-expanded', auf ? 'true' : 'false');
    };
    // Kosten / Monate / Tarife
    const tarifOeffnen = () => {
      if ($('set_body').hidden) $('set_tog').click();
      $('sub_ta').scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (taListe && !taListe.length) $('b_ta_neu').click();
    };
    $('b_ko_tarif').onclick = tarifOeffnen;
    $('b_mo_tarif').onclick = tarifOeffnen;
    matchMedia('(max-width:700px)').addEventListener('change', () => schedule());   // Karte Monate je nach Breite umsetzen
    $('b_exm').onclick = () => { exZiel = 'ex'; csvMonate(); };
    $('b_ext').onclick = () => { exZiel = 'st'; csvTage(); };
    $('b_exz').onclick = () => { exZiel = 'ex'; csvZaehlerstaende(); };
    $('zs_tag').onchange = () => { zsJetzt = false; stichtag(); };
    $('b_zs_jetzt').onclick = stichtagJetzt;
    $('b_mk_neu').onclick = () => {
      const n = ($('mk_name').value || '').trim() || 'Marker';
      if (!isNum(S.bezug_gesamt)) { $('mk_fb').textContent = 'Noch kein Zählerstand – Marker nicht gesetzt.'; return; }
      act('marker_befehl', 'set', { value: 'n:' + n }, 'mk_fb'); $('mk_name').value = '';
    };
    $('mk_name').onkeydown = ev => { if (ev.key === 'Enter') $('b_mk_neu').click(); };
    $('mk_tab').addEventListener('click', ev => {
      const r = ev.target.closest('[data-mkr]'), d = ev.target.closest('[data-mkd]');
      const ms = markerLesen();
      if (r) { const m = ms.find(x => String(x.t) === r.dataset.mkr); const n = m && prompt('Neuer Name für den Marker:', m.n); if (n && n.trim()) act('marker_befehl', 'set', { value: 'r:' + r.dataset.mkr + ':' + n.trim() }, 'mk_fb'); }
      if (d) { const m = ms.find(x => String(x.t) === d.dataset.mkd); if (m && confirm('Marker „' + m.n + '“ vom ' + zeitText(m.t) + ' löschen?')) act('marker_befehl', 'set', { value: 'd:' + d.dataset.mkd }, 'mk_fb'); }
    });
    $('mk_von').onchange = $('mk_bis').onchange = $('mk_gp').onchange = markerErgebnis;
    try { const w = JSON.parse(localStorage.getItem('stromzaehlerZeigen') || '{}'); if ('b' in w) { $('zg_b').checked = !!w.b; $('zg_e').checked = !!w.e; } } catch (_) { /* privat */ }
    $('zg_b').onchange = $('zg_e').onchange = () => {
      if (!$('zg_b').checked && !$('zg_e').checked) $('zg_b').checked = true;
      try { localStorage.setItem('stromzaehlerZeigen', JSON.stringify({ b: $('zg_b').checked, e: $('zg_e').checked })); } catch (_) { /* privat */ }
      renderMarker(); if (zsJetzt) stichtagJetzt(); else if ($('zs_tag').value) stichtag();
    };
    $('b_mk_pdf').onclick = pdfMarker;
    $('b_mk_csv').onclick = csvMarker;
    $('st_von').onchange = $('st_bis').onchange = stNeu;
    try { const dz = JSON.parse(localStorage.getItem('stromzaehlerDruck') || '{}'); $('st_znr').value = $('zs_znr').value = dz.z || ''; $('st_adr').value = $('zs_adr').value = dz.a || ''; } catch (_) { /* privat */ }
    for (const [a, b] of [['st_znr', 'zs_znr'], ['st_adr', 'zs_adr'], ['zs_znr', 'st_znr'], ['zs_adr', 'st_adr']])
      $(a).addEventListener('input', () => { $(b).value = $(a).value; try { localStorage.setItem('stromzaehlerDruck', JSON.stringify({ z: $('st_znr').value, a: $('st_adr').value })); } catch (_) { /* privat */ } });
    $('b_zs_pdf').onclick = () => { exZiel = 'ex'; pdfStichtag(); };
    $('b_exm_pdf').onclick = () => { exZiel = 'ex'; pdfMonate(); };
    $('b_exz_pdf').onclick = () => { exZiel = 'ex'; pdfZaehlerstaende(); };
    $('b_stdr').onclick = stDruck;
    $('c_st').classList.add('zu');
    $('st_tog').onclick = () => {
      const auf = $('st_body').hidden;
      $('st_body').hidden = !auf;
      $('c_st').classList.toggle('zu', !auf);
      $('st_tog').textContent = auf ? 'zuklappen ▴' : 'aufklappen ▾';
      $('st_tog').setAttribute('aria-expanded', auf ? 'true' : 'false');
      if (auf) { stEnde = true; renderStatistik(); }
    };
    document.querySelectorAll('[data-st]').forEach(b => { b.onclick = () => stPreset(b.dataset.st); });
    document.querySelectorAll('[data-sg]').forEach(b => { b.onclick = () => { stAuf = b.dataset.sg; stSel = ''; stEnde = true; renderStatistik(); }; });
    document.querySelectorAll('[data-se]').forEach(b => { b.onclick = () => { stEin = b.dataset.se; renderStatistik(); }; });
    const stWahl = e => { const g = e.target.closest && e.target.closest('.stg'); if (g && g.dataset.k !== stSel) { stSel = g.dataset.k; renderStatistik(); } };
    $('st_ch').addEventListener('mouseover', stWahl); $('st_ch').addEventListener('click', stWahl);
    // Tageswerte erst lesen, wenn jemand den Abrechnungsteil benutzt (die Datei hat bis zu ~90 kB)
    for (const id of ['zs_tag', 'zs_von', 'zs_bis']) $(id).addEventListener('focusin', () => zsGrenzen());
    $('b_ta_neu').onclick = () => {
      if (!taListe || taListe.length >= 8) return;
      const d = new Date();
      taListe.unshift({ ab: '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + '01', ap: null, gp: null, ev: null });
      taListe._geaendert = true; taZeilen();
      const f = $('ta_list').querySelector('[data-f=ap]'); if (f) f.focus();
    };
    $('ta_list').addEventListener('input', e => {
      const r = e.target.closest('.tar'); if (!r || !e.target.dataset.f) return;
      const t = taListe[+r.dataset.i], f = e.target.dataset.f;
      t[f] = f === 'ab' ? e.target.value.replace(/-/g, '') : e.target.value;
      taListe._geaendert = true;
    });
    $('ta_list').addEventListener('click', e => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      taListe.splice(+b.dataset.del, 1); taListe._geaendert = true; taZeilen();
      $('ta_fb').textContent = 'Gelöscht – mit „Speichern“ übernehmen.'; $('ta_fb').style.color = 'var(--t2)';
    });
    $('b_ta').onclick = taSpeichern;
    $('me_copy').onclick = async () => {
      const txt = [T.zaehler, T.zaehler_status_details || T.zaehler_status, T.zaehler_rohdaten].filter(Boolean).join('\n');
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

    // ---------- Darstellung Auto / Hell / Dunkel (pro Browser gespeichert) ----------
    const TKEY = 'stromzaehlerTheme', THEMEN = ['auto', 'hell', 'dunkel'];
    const TNAME = { auto: 'Auto', hell: 'Hell', dunkel: 'Dunkel' }, TICON = { auto: 'auto', hell: 'sun', dunkel: 'moon' };
    let thema = 'auto';
    try { thema = THEMEN.indexOf(localStorage.getItem(TKEY)) >= 0 ? localStorage.getItem(TKEY) : 'auto'; } catch (_) { thema = 'auto'; }
    function themaSetzen(t) {
      thema = t;
      if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
      $('thm').innerHTML = ic(P[TICON[t]], 15) + TNAME[t];
      $('thm').title = 'Darstellung: ' + TNAME[t] + (t === 'auto' ? ' (wie das Gerät)' : '') + ' – antippen zum Wechseln';
      try { if (t === 'auto') localStorage.removeItem(TKEY); else localStorage.setItem(TKEY, t); } catch (_) { /* privat */ }
    }
    $('thm').onclick = () => themaSetzen(THEMEN[(THEMEN.indexOf(thema) + 1) % 3]);
    themaSetzen(thema);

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

    // ---------- Live-Daten ----------
    let pend = false;
    // Solange eine Auswahlliste offen ist, nichts neu zeichnen: Chromium am PC schließt die Liste sonst sofort.
    // Geöffnet per Klick/Tippen oder Tastatur, beendet durch Auswahl, Verlassen oder nach spätestens 20 s.
    let pauseBis = 0;
    const istSel = e => e.target && e.target.tagName === 'SELECT';
    document.addEventListener('pointerdown', e => { if (istSel(e)) pauseBis = Date.now() + 20000; }, true);
    document.addEventListener('mousedown', e => { if (istSel(e)) pauseBis = Date.now() + 20000; }, true);
    document.addEventListener('touchstart', e => { if (istSel(e)) pauseBis = Date.now() + 20000; }, { capture: true, passive: true });
    // auch bei Fokus (Tab-Taste, Browser ohne pointerdown auf der Liste); nach 20 s geht es trotzdem weiter
    document.addEventListener('focusin', e => { if (istSel(e)) pauseBis = Date.now() + 20000; }, true);
    document.addEventListener('keydown', e => {
      if (istSel(e) && (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) pauseBis = Date.now() + 20000;
    }, true);
    document.addEventListener('change', e => { if (istSel(e)) { pauseBis = 0; e.target.blur(); schedule(); } }, true);
    document.addEventListener('focusout', e => { if (istSel(e)) { pauseBis = 0; schedule(); } }, true);
    function render() { renderKpi(); renderPhases(); renderHistory(); renderKosten(); renderMonate(); renderMarker(); renderStatistik(); renderTarife(); renderSpitzen(); renderMeter(); renderMqtt(); renderPv(); renderWlan(); renderZugang(); renderFirmware(); renderDiagnose(); renderOrtsnetz(); renderKlima(); renderSpalten(); renderStatus(Date.now() - lastMsg < 30000); }
    function schedule() {
      if (pend) return;
      pend = true;
      requestAnimationFrame(() => { pend = false; if (Date.now() >= pauseBis) render(); });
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
      if (k === 'projektversion') { const v = d.value != null ? d.value : d.state; fwVersion = v || ''; setText('ver', v ? 'v' + kurzVer(v) : ''); if ($('ver')) $('ver').title = v ? 'Firmware ' + v : ''; setHidden('ver', !v); schedule(); return; }
      if (en.domain === 'update' && k === 'firmware_testversion') {
        UPT.state = d.state; UPT.latest = d.value || UPT.latest;
        schedule(); return;
      }
      if (en.domain === 'update') {
        UPD.state = d.state; UPD.latest = d.value || UPD.latest;
        if (d.current_version) UPD.current = d.current_version;
        schedule(); return;
      }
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
      es.onerror = () => { if (Date.now() < pauseBis) return; $('cdot').style.background = 'var(--rd)'; $('ctxt').textContent = 'getrennt'; renderStatus(false); };
    }
    let takt = 0;
    setInterval(() => {
      const ok = Date.now() - lastMsg < 30000;
      if (Date.now() < pauseBis) return;   // Auswahlliste offen: auch Uhrzeit und Punkt nicht ändern
      $('cdot').style.background = ok ? 'var(--gr)' : 'var(--rd)';
      if (ok) $('ctxt').textContent = 'live ' + new Date(lastMsg).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      $('g_live').title = ok ? 'Daten vom ESP, zuletzt ' + new Date(lastMsg).toLocaleTimeString('de-DE') : 'keine Verbindung zum ESP';
      if (++takt % 5 === 0) schedule();   // veraltete Werte ausblenden, auch wenn nichts mehr kommt (neue Daten lösen selbst aus)
    }, 1000);

    render();
    connect();
  }
  // Start erst hier, nachdem alle Konstanten oben definiert sind (sonst ReferenceError, wenn das DOM schon fertig ist)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main); else main();
})();
