// Lädt das Schlafphasen-Modell (app/daten/schlafmodell.json, kern/schlafphasen.js) einmal je Sitzung – fehlt es, gibt es keine
// Schlafphasen (null). Über den Offline-Helfer liegt es nach dem ersten Laden auch ohne Netz vor.
import { ladeModell, phasenImZeitraum, modellKennung, phasenAusAblage, packePhasen } from '../kern/schlafphasen.js';

let versprechen = null;
export function holeSchlafmodell() {
    if (!versprechen) versprechen = fetch('daten/schlafmodell.json').then((r) => (r.ok ? r.json() : null)).then((j) => (j ? ladeModell(j) : null)).catch(() => null);
    return versprechen;
}

// Schlafphasen je Liegezeit: im Hintergrund-Faden (schlafphasen-arbeiter.js) und je Sitzung nur einmal je Nacht. Geht der Faden nicht
// (älterer Browser ohne Module im Worker, Datei offline nicht da), wird wie bisher hier gerechnet – das Ergebnis ist dasselbe.
const fertig = new Map();
let arbeiter = null, arbeiterGeht = true, modellGeschickt = false, nr = 0;
const offen = new Map();

function imArbeiter(modell, t, von, bis) {
    if (!arbeiterGeht || typeof Worker !== 'function') return Promise.reject(new Error('ohne Worker'));
    if (!arbeiter) {
        try { arbeiter = new Worker(new URL('./schlafphasen-arbeiter.js', import.meta.url), { type: 'module' }); }
        catch (f) { arbeiterGeht = false; return Promise.reject(f); }
        arbeiter.onmessage = (e) => { const o = offen.get(e.data.nr); if (!o) return; offen.delete(e.data.nr); if (e.data.fehler) o.nein(new Error(e.data.fehler)); else o.ja(e.data.ph); };
        arbeiter.onerror = () => { arbeiterGeht = false; for (const o of offen.values()) o.nein(new Error('Worker')); offen.clear(); try { arbeiter.terminate(); } catch {} arbeiter = null; };
    }
    return new Promise((ja, nein) => {
        const n = ++nr;
        const uhr = setTimeout(() => { if (offen.delete(n)) nein(new Error('Zeit')); }, 120_000);
        offen.set(n, { ja: (x) => { clearTimeout(uhr); ja(x); }, nein: (f) => { clearTimeout(uhr); nein(f); } });
        arbeiter.postMessage({ nr: n, t, von, bis, ...(modellGeschickt ? {} : { modell }) });
        modellGeschickt = true;
    });
}

// Mit der Aufzeichnung gespeichert (kopf.schlafphasen, Kurzform in kern/schlafphasen.js), damit das nächste Öffnen nicht neu rechnet.
// Gilt nur für dasselbe Modell und dieselbe Schlagfolge (Anzahl der Schläge) – sonst wird neu gerechnet. In der Sicherung steht es
// nicht; nach dem Einlesen wird beim ersten Öffnen neu gerechnet.
export { modellKennung, phasenAusAblage };

/**
 * @param {object} modell  aus holeSchlafmodell()
 * @param {string} schluessel  z. B. die Kennung der Aufzeichnung (zusammen mit von/bis der Schlüssel für das Gemerkte)
 * @param {{t:ArrayLike<number>}} reihe  bildeSchlaege()
 * @param {Array<{von:number,bis:number}>} zeiten  bericht.js schlafZeiten()
 * @param {{kopf:object, speichere:function(object):Promise}|null} [ablage]  gespeicherte Phasen lesen und neue speichern
 * @returns {Promise<Map<string, object>>}  `${von}|${bis}` → phasenImZeitraum()
 */
export async function schlafPhasen(modell, schluessel, reihe, zeiten, ablage = null) {
    const aus = new Map(), kennung = modellKennung(modell);
    const alt = ablage?.kopf?.schlafphasen?.v === kennung && ablage.kopf.schlafphasen.n === reihe.t.length ? ablage.kopf.schlafphasen.liste : [];
    let neu = false;
    for (const z of zeiten) {
        const k = `${schluessel}|${z.von}|${z.bis}|${reihe.t.length}`;
        const gespeichert = alt.find((x) => x[0] === z.von && x[1] === z.bis);
        if (!fertig.has(k) && gespeichert) { try { fertig.set(k, phasenAusAblage(gespeichert)); } catch { /* unlesbar: neu rechnen */ } }
        if (!fertig.has(k)) {
            neu = true;
            const t = Float64Array.from(Array.prototype.filter.call(reihe.t, (x) => x >= z.von && x < z.bis));
            let ph;
            try { ph = await imArbeiter(modell, t, z.von, z.bis); }
            catch { ph = phasenImZeitraum(modell, { t }, z.von, z.bis); }
            fertig.set(k, ph);
        }
        aus.set(`${z.von}|${z.bis}`, fertig.get(k));
    }
    // Nur bei abgeschlossenen Aufzeichnungen speichern – in eine laufende schreibt der Rekorder.
    if (neu && ablage?.speichere && ablage.kopf?.status === 'fertig') {
        const liste = zeiten.map((z) => packePhasen(z.von, z.bis, aus.get(`${z.von}|${z.bis}`)));
        ablage.speichere({ schlafphasen: { v: kennung, n: reihe.t.length, liste } }).catch(() => {});
    }
    return aus;
}
