// Ergänzungen für ältere Browser: Was die App an neueren eingebauten Funktionen nutzt, wird hier nachgereicht, wenn es fehlt.
// Anlass: Android 8 mit nicht aktualisierbarer WebView 83 (Chrome-Stand 2020) – dort lief die App gar nicht an.
// Nur ergänzen, nie ersetzen: In aktuellen Browsern tut diese Datei nichts. Muss vor den anderen Dateien geladen werden (main.js).

const ergaenze = (ziel, name, wert) => {
    if (ziel && !(name in ziel)) Object.defineProperty(ziel, name, { value: wert, writable: true, configurable: true });
};

// .at(i): Element ab vorn, mit negativem i ab hinten (Chrome 92)
function at(i) {
    const n = this.length;
    let k = Math.trunc(i) || 0;
    if (k < 0) k += n;
    return k < 0 || k >= n ? undefined : this[k];
}
ergaenze(Array.prototype, 'at', at);
ergaenze(String.prototype, 'at', function (i) { const z = at.call(this, i); return z === undefined ? undefined : String(z); });
ergaenze(Object.getPrototypeOf(Int8Array.prototype), 'at', at);

// .findLast(f): letztes Element, für das f wahr ist (Chrome 97)
function findLast(f, dies) {
    for (let i = this.length - 1; i >= 0; i--) if (f.call(dies, this[i], i, this)) return this[i];
    return undefined;
}
ergaenze(Array.prototype, 'findLast', findLast);
ergaenze(Object.getPrototypeOf(Int8Array.prototype), 'findLast', findLast);      // auch für Zahlenreihen (Float64Array …)

// structuredClone: tiefe Kopie (Chrome 98). Reicht für die Daten der App: Objekte, Listen, Zahlen-Listen, Datum, Map, Set.
ergaenze(globalThis, 'structuredClone', function kopie(w, gesehen = new Map()) {
    if (w === null || typeof w !== 'object') return w;
    if (gesehen.has(w)) return gesehen.get(w);
    let k;
    if (w instanceof Date) return new Date(w.getTime());
    if (ArrayBuffer.isView(w)) return w instanceof DataView ? new DataView(w.buffer.slice(0)) : w.slice();
    if (w instanceof ArrayBuffer) return w.slice(0);
    if (w instanceof Map) { k = new Map(); gesehen.set(w, k); w.forEach((v, s) => k.set(kopie(s, gesehen), kopie(v, gesehen))); return k; }
    if (w instanceof Set) { k = new Set(); gesehen.set(w, k); w.forEach((v) => k.add(kopie(v, gesehen))); return k; }
    k = Array.isArray(w) ? [] : {};
    gesehen.set(w, k);
    for (const s of Object.keys(w)) k[s] = kopie(w[s], gesehen);
    return k;
});

// .replaceChildren(...): Inhalt eines Elements ersetzen (Chrome 86)
if (typeof Element !== 'undefined') {
    const ersetze = function (...neu) { while (this.firstChild) this.removeChild(this.firstChild); this.append(...neu); };
    ergaenze(Element.prototype, 'replaceChildren', ersetze);
    ergaenze(DocumentFragment.prototype, 'replaceChildren', ersetze);
    ergaenze(Document.prototype, 'replaceChildren', ersetze);
}
