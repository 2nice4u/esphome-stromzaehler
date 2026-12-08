// Light-Firmware (ESP8266): Hinweiskasten oben auf der ESPHome-Weboberfläche – woher Updates kommen.
// Liegt im Flash (web_server: js_include in pakete/light.yaml), braucht keinen RAM und keine eigene Verbindung zum ESP.
// Fragt im Browser einmal die GitHub-Schnittstelle nach dem neuesten Release: Hat es eine ESP8266-Datei, steht die
// Version mit Direktlink da, sonst ein Hinweis auf die Testversion. Ohne Antwort bleiben die festen Links.
(function () {
  const REPO = 'https://github.com/2nice4u/esphome-stromzaehler';
  const API = 'https://api.github.com/repos/2nice4u/esphome-stromzaehler/releases/latest';
  const DATEI = 'stromzaehler-esp8266.ota.bin.gz';
  const OTA = ', dann unten bei „OTA Update“ hochladen.';
  const a = (href, text, neu) => '<a href="' + href + '"' + (neu ? ' target="_blank" rel="noopener"' : '') + '>' + text + '</a>';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const zeigen = () => {
    if (document.getElementById('sz-hinweis')) return;
    const d = document.createElement('div');
    d.id = 'sz-hinweis';
    d.innerHTML =
      '<b>Stromzähler Light (ESP8266)</b> · Projekt ' + a(REPO, 'esphome-stromzaehler', true) + '<br>' +
      '<span id="sz-upd">Update: ' + a(REPO + '/releases/latest/download/' + DATEI, 'neueste Firmware herunterladen') +
      ' (<code>' + DATEI + '</code>)' + OTA + '</span><br>' +
      a(REPO + '/releases', 'Alle Versionen und Änderungen', true) + ' · ' +
      a(REPO + '#light-firmware-für-esp8266', 'Anleitung', true);
    const s = document.createElement('style');
    s.textContent =
      '#sz-hinweis{margin:12px auto;max-width:1200px;padding:10px 14px;border-radius:8px;font:14px/1.5 system-ui,sans-serif;' +
      'background:#eef4ff;color:#1b2a41;border:1px solid #c8d8f5;box-sizing:border-box}' +
      '#sz-hinweis a{color:#0b57d0}#sz-hinweis code{font-size:12px}' +
      '@media (prefers-color-scheme: dark){#sz-hinweis{background:#1c2533;color:#dde6f3;border-color:#33425a}#sz-hinweis a{color:#8ab4f8}}';
    document.head.appendChild(s);
    document.body.insertBefore(d, document.body.firstChild);
    fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
      .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(rel => {
        const z = document.getElementById('sz-upd');
        if (!z) return;
        const da = (rel.assets || []).find(x => x.name === DATEI);
        if (da) {
          z.innerHTML = 'Neueste Version: <b>' + esc(rel.tag_name) + '</b> · ' + a(da.browser_download_url, 'herunterladen') +
            ' (<code>' + DATEI + '</code>)' + OTA;
        } else {
          z.innerHTML = 'Noch keine fertige ESP8266-Firmware veröffentlicht (neueste Version ' + esc(rel.tag_name) + ') · ' +
            a(REPO + '/releases/tag/dev-latest', 'Testversion (dev-latest)', true) + OTA;
        }
      })
      .catch(() => {});   // kein Internet oder GitHub-Limit: feste Links bleiben stehen
  };
  if (document.body) zeigen(); else document.addEventListener('DOMContentLoaded', zeigen);
})();
