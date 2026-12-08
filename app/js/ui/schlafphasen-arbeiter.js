// Rechnet die Schlafphasen (kern/schlafphasen.js) in einem eigenen Faden (Web Worker), damit die Anzeige bedienbar bleibt –
// am Zweithandy (WebView 83) dauerte eine 8-Stunden-Nacht 6,7 s. Gestartet von ui/schlafmodell.js; das Modell kommt mit der ersten Nachricht.
import { phasenImZeitraum } from '../kern/schlafphasen.js';

let modell = null;
self.onmessage = (e) => {
    const d = e.data;
    if (d.modell) modell = d.modell;
    try { self.postMessage({ nr: d.nr, ph: phasenImZeitraum(modell, { t: d.t }, d.von, d.bis) }); }
    catch (f) { self.postMessage({ nr: d.nr, fehler: String(f) }); }
};
