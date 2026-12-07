// Light-Firmware (ESP8266): Hinweiskasten oben auf der ESPHome-Weboberfläche – woher Updates kommen.
// Liegt im Flash (web_server: js_include in pakete/light.yaml), braucht keinen RAM und keine eigene Verbindung.
(function () {
  const REPO = 'https://github.com/2nice4u/esphome-stromzaehler';
  const DATEI = 'stromzaehler-esp8266.ota.bin.gz';
  const zeigen = () => {
    if (document.getElementById('sz-hinweis')) return;
    const d = document.createElement('div');
    d.id = 'sz-hinweis';
    d.innerHTML =
      '<b>Stromzähler Light (ESP8266)</b> · Projekt <a href="' + REPO + '" target="_blank" rel="noopener">esphome-stromzaehler</a><br>' +
      'Update: <a href="' + REPO + '/releases/latest/download/' + DATEI + '">neueste Firmware herunterladen</a> ' +
      '(<code>' + DATEI + '</code>), dann unten bei „OTA Update“ hochladen.<br>' +
      '<a href="' + REPO + '/releases" target="_blank" rel="noopener">Alle Versionen und Änderungen</a> · ' +
      '<a href="' + REPO + '#light-firmware-für-esp8266-d1-mini-esp-01s" target="_blank" rel="noopener">Anleitung</a>';
    const s = document.createElement('style');
    s.textContent =
      '#sz-hinweis{margin:12px auto;max-width:1200px;padding:10px 14px;border-radius:8px;font:14px/1.5 system-ui,sans-serif;' +
      'background:#eef4ff;color:#1b2a41;border:1px solid #c8d8f5;box-sizing:border-box}' +
      '#sz-hinweis a{color:#0b57d0}#sz-hinweis code{font-size:12px}' +
      '@media (prefers-color-scheme: dark){#sz-hinweis{background:#1c2533;color:#dde6f3;border-color:#33425a}#sz-hinweis a{color:#8ab4f8}}';
    document.head.appendChild(s);
    document.body.insertBefore(d, document.body.firstChild);
  };
  if (document.body) zeigen(); else document.addEventListener('DOMContentLoaded', zeigen);
})();
