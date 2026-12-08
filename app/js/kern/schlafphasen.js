// Schlafphasen, geschätzt aus den Schlagabständen – mit einem kleinen eigenen Rechenmodell (Faltungsnetz), trainiert und geprüft an
// freien Schlaflabor-Nächten (Haaglanden Medisch Centrum, PhysioNet, CC BY 4.0). Training und Prüfung: tools/schlafmodell/,
// Verfahren und Genauigkeit: tools/notes/wissenschaft.md. Diese Datei rechnet nur nach, was das Modell gelernt hat – genau wie
// tools/schlafmodell/reihe.py und trainiere.py (Test: tests/schlafphasen.test.mjs vergleicht mit der Python-Fassung).
// Eine Schätzung, keine Messung: Ergebnis je 30 Sekunden mit der Wahrscheinlichkeit der Stufen.

export const RATE = 2, EPOCHE_S = 30, JE_EPOCHE = RATE * EPOCHE_S;
const MIN_RR = 0.3, MAX_RR = 2.0, ABWEICHUNG = 0.3, NACHBARN = 9, LUECKE_S = 3.0;

function median(werte) {
    const s = Float64Array.from(werte).sort(), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
// wie numpy.percentile (linear)
function perzentil(sortiert, p) {
    const i = (sortiert.length - 1) * p / 100, u = Math.floor(i), o = Math.ceil(i);
    return sortiert[u] + (sortiert[o] - sortiert[u]) * (i - u);
}

/**
 * Herzfrequenz-Reihe auf 2 Hz, je Nacht robust genormt (siehe reihe.py).
 * @param {ArrayLike<number>} schlaege  Zeitpunkte der Schläge in Sekunden ab Beginn, aufsteigend
 * @param {number} dauerS
 * @param {boolean} mitSchwankung  Fassung 2: dazu die Schwankung von Schlag zu Schlag (siehe reihe.py)
 * @returns {{hf: Float32Array, schwankung: Float32Array|null, gueltig: Float32Array}}
 */
export function hfReihe(schlaege, dauerS, mitSchwankung = false) {
    const n = Math.round(dauerS * RATE), hf = new Float32Array(n), gueltig = new Float32Array(n), schwankung = mitSchwankung ? new Float32Array(n) : null;
    if (schlaege.length < 3) return { hf, schwankung, gueltig };
    const rr = [], tEnde = [];
    for (let i = 1; i < schlaege.length; i++) { rr.push(schlaege[i] - schlaege[i - 1]); tEnde.push(schlaege[i]); }
    const h = (NACHBARN - 1) / 2, t = [], f = [], tD = [], d = [];
    let vorigOk = false;
    for (let i = 0; i < rr.length; i++) {
        let ok = rr[i] >= MIN_RR && rr[i] <= MAX_RR;
        if (ok) {
            const fenster = [];
            for (let k = i - h; k <= i + h; k++) fenster.push(rr[Math.min(rr.length - 1, Math.max(0, k))]);
            const med = median(fenster);
            ok = Math.abs(rr[i] - med) <= ABWEICHUNG * med;
        }
        if (ok && vorigOk) { tD.push(tEnde[i]); d.push(Math.abs(rr[i] - rr[i - 1]) * 1000); }
        vorigOk = ok;
        if (ok) { t.push(tEnde[i]); f.push(60 / rr[i]); }
    }
    if (t.length < 10) return { hf, schwankung, gueltig };
    const werte = new Float64Array(n), ok = new Uint8Array(n);
    let j = 0;
    for (let k = 0; k < n; k++) {
        const z = k / RATE;
        while (j < t.length && t[j] < z) j++;
        // numpy.interp: außerhalb der Randwert
        werte[k] = j === 0 ? f[0] : j === t.length ? f[t.length - 1] : f[j - 1] + (f[j] - f[j - 1]) * (z - t[j - 1]) / (t[j] - t[j - 1]);
        const jj = Math.min(Math.max(j, 1), t.length - 1);
        ok[k] = Math.min(Math.abs(z - t[jj - 1]), Math.abs(t[jj] - z)) <= LUECKE_S ? 1 : 0;
    }
    const g = [];
    for (let k = 0; k < n; k++) if (ok[k]) g.push(werte[k]);
    if (g.length < 10) return { hf, schwankung, gueltig };
    const s = Float64Array.from(g).sort(), med = perzentil(s, 50), spanne = Math.max(perzentil(s, 75) - perzentil(s, 25), 1);
    for (let k = 0; k < n; k++) { hf[k] = ok[k] ? (werte[k] - med) / spanne : 0; gueltig[k] = ok[k]; }
    if (schwankung && d.length >= 10) {
        const dm = Math.max(median(d), 1);
        let q = 0;
        for (let k = 0; k < n; k++) {
            if (!ok[k]) continue;
            const z = k / RATE;
            while (q < tD.length && tD[q] < z) q++;
            const w = q === 0 ? d[0] : q === tD.length ? d[tD.length - 1] : d[q - 1] + (d[q] - d[q - 1]) * (z - tD[q - 1]) / (tD[q] - tD[q - 1]);
            schwankung[k] = Math.min(5, Math.max(0, w / dm));
        }
    }
    return { hf, schwankung, gueltig };
}

// Faltung über die Zeit wie torch.nn.Conv1d (Gewicht [aus, ein, k], „gleiche“ Länge mit padding = dehnung·(k−1)/2)
function falte(x, laenge, w, b, dehnung = 1) {
    const [aus, ein, k] = w.form, mitte = (dehnung * (k - 1)) / 2, y = new Float32Array(aus * laenge), W = w.werte;
    for (let o = 0; o < aus; o++) {
        const yo = o * laenge;
        y.fill(b.werte[o], yo, yo + laenge);
        for (let i = 0; i < ein; i++) {
            const xi = i * laenge;
            for (let q = 0; q < k; q++) {
                const g = W[(o * ein + i) * k + q], v = q * dehnung - mitte;
                if (g === 0) continue;
                const von = Math.max(0, -v), bis = Math.min(laenge, laenge - v);
                for (let s = von; s < bis; s++) y[yo + s] += g * x[xi + s + v];
            }
        }
    }
    return y;
}
const relu = (x) => { for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0; return x; };
function maxPool(x, kanaele, laenge, p) {
    const neu = Math.floor(laenge / p), y = new Float32Array(kanaele * neu);
    for (let c = 0; c < kanaele; c++) for (let s = 0; s < neu; s++) {
        let m = -Infinity;
        for (let q = 0; q < p; q++) m = Math.max(m, x[c * laenge + s * p + q]);
        y[c * neu + s] = m;
    }
    return { y, laenge: neu };
}

/** Gewichte aus modell.json in Float32Arrays. */
export function ladeModell(json) {
    const g = {};
    for (const [name, { form, werte }] of Object.entries(json.gewichte)) g[name] = { form, werte: Float32Array.from(werte) };
    return { ...json, gewichte: g };
}

/**
 * Wahrscheinlichkeiten der Stufen je 30 Sekunden.
 * @returns {Array<Float32Array>}  je Epoche [wach, leicht, tief, rem] (Summe 1)
 */
export function stufen(modell, { hf, schwankung, gueltig }) {
    const g = modell.gewichte, epochen = Math.floor(hf.length / JE_EPOCHE);
    if (!epochen) return [];
    const ein = (modell.kanaele ?? 2) === 3 ? [hf, schwankung ?? new Float32Array(hf.length), gueltig] : [hf, gueltig];
    let laenge = epochen * JE_EPOCHE, x = new Float32Array(ein.length * laenge), kanaele = ein.length;
    ein.forEach((k, i) => x.set(k.subarray(0, laenge), i * laenge));
    modell.pools.forEach((p, i) => {
        const w = g[`kod.${i}.weight`];
        x = relu(falte(x, laenge, w, g[`kod.${i}.bias`])); kanaele = w.form[0];
        ({ y: x, laenge } = maxPool(x, kanaele, laenge, p));
    });
    modell.dehnungen.forEach((d, i) => {
        const y = relu(falte(x, laenge, g[`dehn.${i}.weight`], g[`dehn.${i}.bias`], d));
        for (let k = 0; k < x.length; k++) x[k] += y[k];
    });
    const z = falte(x, laenge, g['aus.weight'], g['aus.bias']), K = g['aus.weight'].form[0], aus = [];
    for (let e = 0; e < laenge; e++) {
        const p = new Float32Array(K); let max = -Infinity, summe = 0;
        for (let c = 0; c < K; c++) max = Math.max(max, z[c * laenge + e]);
        for (let c = 0; c < K; c++) { p[c] = Math.exp(z[c * laenge + e] - max); summe += p[c]; }
        for (let c = 0; c < K; c++) p[c] /= summe;
        aus.push(p);
    }
    return aus;
}

export const STUFEN = ['wach', 'leicht', 'tief', 'rem'];
export const MINDEST_GUELTIG = 0.8;            // so viel der Zeit braucht gültige Schlagabstände, sonst „nicht auswertbar“

/**
 * Schlafphasen in einem Zeitraum (z. B. einer Liegezeit) aus der Schlagreihe der App.
 * @param {object} modell  aus ladeModell()
 * @param {{t:ArrayLike<number>}} reihe  bildeSchlaege(): t in ms seit 1970
 * @returns {{von:number, epochen:Uint8Array, anteilGueltig:number, minuten:Record<string,number>, auswertbar:boolean}}
 *   epochen[i] = Index in STUFEN für die 30 s ab von + i·30 s; 255 = ohne gültige Werte
 */
export function phasenImZeitraum(modell, reihe, von, bis) {
    const schlaege = [];
    for (let i = 0; i < reihe.t.length; i++) if (reihe.t[i] >= von && reihe.t[i] < bis) schlaege.push((reihe.t[i] - von) / 1000);
    const dauerS = Math.floor((bis - von) / 1000 / EPOCHE_S) * EPOCHE_S;
    const x = hfReihe(schlaege, dauerS, (modell.kanaele ?? 2) === 3);
    let summe = 0;
    for (let k = 0; k < x.gueltig.length; k++) summe += x.gueltig[k];
    const anteilGueltig = x.gueltig.length ? summe / x.gueltig.length : 0;
    const p = anteilGueltig > 0 ? stufen(modell, x) : [];
    const epochen = new Uint8Array(p.length), minuten = { wach: 0, leicht: 0, tief: 0, rem: 0 };
    p.forEach((w, e) => {
        let g = 0;
        for (let k = e * JE_EPOCHE; k < (e + 1) * JE_EPOCHE; k++) g += x.gueltig[k];
        if (g < JE_EPOCHE / 2) { epochen[e] = 255; return; }
        let best = 0;
        for (let c = 1; c < w.length; c++) if (w[c] > w[best]) best = c;
        epochen[e] = best; minuten[STUFEN[best]] += EPOCHE_S / 60;
    });
    return { von, epochen, anteilGueltig, minuten, auswertbar: anteilGueltig >= MINDEST_GUELTIG };
}

// Kurzform zum Speichern mit der Aufzeichnung (kopf.schlafphasen, ui/schlafmodell.js) und zum Lesen im Bericht über einen Zeitraum:
// je Liegezeit [von, bis, Anteil gültig, Stufen je 30 s als Base64]. Gilt nur für dasselbe Modell (modellKennung).
export const modellKennung = (m) => `${m.fassung ?? 0}|${m.pruefung?.kappa3 ?? ''}|${m.pruefung?.luecken ?? ''}|${m.pruefung?.seed ?? ''}|${m.gewichte?.['aus.bias']?.werte?.[0] ?? ''}`;
const zuText = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
const ausText = (b64) => { const s = atob(b64), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; };
export const packePhasen = (von, bis, ph) => [von, bis, ph.anteilGueltig, zuText(ph.epochen)];

/** Aus der Kurzform wieder dieselbe Gestalt wie phasenImZeitraum(). */
export function phasenAusAblage([von, , anteilGueltig, text]) {
    const epochen = ausText(text), minuten = { wach: 0, leicht: 0, tief: 0, rem: 0 };
    for (const e of epochen) if (e !== 255 && STUFEN[e]) minuten[STUFEN[e]] += EPOCHE_S / 60;
    return { von, epochen, anteilGueltig, minuten, auswertbar: anteilGueltig >= MINDEST_GUELTIG };
}

/** Gespeicherte Phasen einer Liegezeit aus dem Kopf (null, wenn nicht da, anderes Modell oder unlesbar). */
export function gespeichertePhasen(kopf, kennung, von, bis) {
    const a = kopf?.schlafphasen;
    if (a?.v !== kennung || !Array.isArray(a.liste)) return null;
    const z = a.liste.find((x) => Array.isArray(x) && x[0] === von && x[1] === bis && typeof x[3] === 'string');
    try { return z ? phasenAusAblage(z) : null; } catch { return null; }
}

/** Prüft kopf.schlafphasen aus einer Sicherung (speicher/sicherung.js); Unbrauchbares ergibt null – dann wird beim Öffnen neu gerechnet. */
export function saeubereSchlafphasen(roh) {
    if (!roh || typeof roh !== 'object' || typeof roh.v !== 'string' || roh.v.length > 300 || !Number.isInteger(roh.n) || roh.n < 0 || !Array.isArray(roh.liste) || roh.liste.length > 500) return null;
    const gut = (z) => Array.isArray(z) && z.length === 4 && Number.isFinite(z[0]) && Number.isFinite(z[1]) && z[1] > z[0] && Number.isFinite(z[2]) && z[2] >= 0 && z[2] <= 1
        && typeof z[3] === 'string' && z[3].length <= 20_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(z[3]);
    return roh.liste.every(gut) ? { v: roh.v, n: roh.n, liste: roh.liste.map((z) => [z[0], z[1], z[2], z[3]]) } : null;
}
