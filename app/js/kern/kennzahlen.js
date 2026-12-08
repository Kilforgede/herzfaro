// Kennzahlen der Herzschlag-Variabilität aus den Schlagabständen – als Messwerte mit Verfahren, ohne jede Einordnung.
// Fundstellen: tools/notes/wissenschaft.md, Abschnitt 4 (Kennzahlen, Dauern, Artefakte) und Abschnitt 8 (offene Punkte).
//
// Kennzahlen (Festlegungen nach dem Kubios-Methodenpapier, das den Standard von 1996 ausformuliert):
//   SDNN   Streuung der verwendeten Abstände, Teiler N − 1
//   RMSSD  Wurzel aus dem Mittel der quadrierten Unterschiede aufeinanderfolgender verwendeter Abstände
//   pNN50  Anteil der Unterschiede über 50 ms, geteilt durch die Zahl der gebildeten Unterschiede (wie Kubios; der Standard teilt
//          durch die Zahl aller Abstände – ab 60 Schlägen ohne Bedeutung, steht aber im Bericht)
//
// Abstände, die stark vom Umfeld abweichen (Fehlmessung oder ein einzelner abweichender Schlag – aus Abständen allein nicht zu
// unterscheiden), gehen nicht in die Kennzahlen ein. Erkannt werden sie mit dem Rechenweg der beiden offenen Nachbauten
// (NeuroKit2, Systole) des Verfahrens von Lipponen & Tarvainen 2019. Der Aufsatz selbst wurde nicht gelesen; deshalb heißt das
// Verfahren im Bericht „nach den offenen Nachbauten“, und die strittige Stelle (Vergleich mit Th2 oder mit dem Doppelten) ist
// unten eine benannte Einstellung.
//
// Eigene Festlegungen (kein veröffentlichtes Verfahren), jeweils an der Stelle vermerkt:
//   – Ausgenommene Abstände werden weder ersetzt noch zusammengeschoben: Ein Unterschied wird nur zwischen zwei unmittelbar
//     aufeinanderfolgenden verwendeten Abständen gebildet, nie über einen ausgenommenen Abstand oder eine Lücke hinweg.
//   – Jeder Abschnitt zwischen zwei Lücken wird für sich geprüft; an seinen Rändern sind die Fenster kürzer.
//   – Die Quartilsabweichung wird nach unten auf 1 ms begrenzt (Auflösung der Abstände), damit sehr gleichmäßige Reihen nicht
//     schon bei Sprüngen von wenigen Millisekunden anschlagen.

export const VERFAHREN = Object.freeze({
    alpha: 5.2,               // Vielfaches der Quartilsabweichung
    fenster: 91,              // Schläge für die mitlaufende Schwelle
    medianFenster: 11,        // Schläge für den örtlichen Median
    c1: 0.13, c2: 0.17,       // Muster kurz–lang / lang–kurz
    schwelleVerpasst: 1,      // 1 = Vergleich mit Th2 (beide Nachbauten); 2 = „2Th“ wie im Kubios-Handbuch gedruckt
    mindestQdMs: 1,           // eigene Untergrenze der Quartilsabweichung
    mindestSchlaege: 12,      // kürzere Abschnitte werden nicht geprüft
});

// Güte eines Abschnitts nach dem Anteil ausgenommener Abstände (Vorschlag der Recherche; die 5 % sind eine Gewohnheit, kein Standard).
export const ANTEIL_EINGESCHRAENKT = 0.05, ANTEIL_NICHT_AUSWERTBAR = 0.10;
export const ABSCHNITT_MS = 5 * 60_000;         // feste Abschnitte für den Bericht (Standard 1996: Kurzmessung 5 min)
export const LIVE_FENSTER_MS = 60_000;          // gleitendes Fenster für die laufende Anzeige
const MINDEST_ABDECKUNG = 0.8;                  // ein Abschnitt zählt nur, wenn die verwendeten Abstände so viel seiner Dauer decken

export const KLASSE = Object.freeze({ gut: 0, kurzLang: 1, verpasst: 2, doppelt: 3, langKurz: 4 });

const sortiert = (werte) => Float64Array.from(werte).sort();
function quantil(sortierteWerte, p) {
    const n = sortierteWerte.length;
    if (!n) return NaN;
    const pos = (n - 1) * p, unten = Math.floor(pos), oben = Math.ceil(pos);
    return sortierteWerte[unten] + (sortierteWerte[oben] - sortierteWerte[unten]) * (pos - unten);
}
const median = (werte) => quantil(sortiert(werte), 0.5);

// Mitlaufende Kenngröße über ein mittiges Fenster; an den Rändern ist es kürzer (eigene Festlegung).
// kenngroesse bekommt die Werte des Fensters SORTIERT. Das Fenster wird mitlaufend sortiert gehalten (je Schritt ein Wert hinein,
// einer heraus) statt für jeden Schlag neu kopiert und sortiert – gleiches Ergebnis, bei 24 Stunden aber Sekunden schneller am Handy.
export function mitlaufend(werte, breite, kenngroesse) {
    const n = werte.length, halb = breite >> 1, aus = new Float64Array(n), puffer = new Float64Array(Math.min(n, 2 * halb + 1) + 1);   // +1: beim Weiterrücken kurz ein Wert mehr
    let m = 0;
    const stelle = (w) => { let a = 0, b = m; while (a < b) { const c = (a + b) >> 1; if (puffer[c] < w) a = c + 1; else b = c; } return a; };
    const hinein = (w) => { const k = stelle(w); puffer.copyWithin(k + 1, k, m); puffer[k] = w; m++; };
    const heraus = (w) => { let k = stelle(w); while (k < m - 1 && puffer[k] !== w && !(Number.isNaN(puffer[k]) && Number.isNaN(w))) k++; puffer.copyWithin(k, k + 1, m); m--; };
    for (let j = 0; j < Math.min(n, halb + 1); j++) hinein(werte[j]);
    for (let i = 0; i < n; i++) {
        aus[i] = kenngroesse(puffer.subarray(0, m));
        if (i + halb + 1 < n) hinein(werte[i + halb + 1]);
        if (i - halb >= 0) heraus(werte[i - halb]);
    }
    return aus;
}

// Ein zusammenhängender Abschnitt (keine Lücke darin): Klasse je Abstand.
function pruefeAbschnitt(rr, v) {
    const n = rr.length, klasse = new Uint8Array(n);
    if (n < v.mindestSchlaege) return klasse;
    const quartilsabweichung = (s) => Math.max(v.mindestQdMs, (quantil(s, 0.75) - quantil(s, 0.25)) / 2);      // s: sortiert (mitlaufend)

    const dRR = new Float64Array(n);
    for (let i = 1; i < n; i++) dRR[i] = rr[i] - rr[i - 1];
    dRR[0] = dRR.subarray(1).reduce((s, w) => s + w, 0) / (n - 1);
    const th1 = mitlaufend(dRR.map(Math.abs), v.fenster, quartilsabweichung);
    const dRRs = dRR.map((w, i) => w / (v.alpha * th1[i]));

    const medRR = mitlaufend(Float64Array.from(rr), v.medianFenster, (s) => quantil(s, 0.5));
    const mRR = Float64Array.from(rr, (w, i) => { const d = w - medRR[i]; return d < 0 ? 2 * d : d; });
    const th2 = mitlaufend(mRR.map(Math.abs), v.fenster, quartilsabweichung).map((w) => v.alpha * w);
    const mRRs = mRR.map((w, i) => w / th2[i]);

    const d = (i) => (i >= 0 && i < n ? dRRs[i] : 0);
    const s12 = (i) => (d(i) > 0 ? Math.max(d(i - 1), d(i + 1)) : d(i) < 0 ? Math.min(d(i - 1), d(i + 1)) : 0);
    const s22 = (i) => (d(i) >= 0 ? Math.min(d(i + 1), d(i + 2)) : Math.max(d(i + 1), d(i + 2)));
    const setze = (i, k) => { if (i >= 0 && i < n && klasse[i] === KLASSE.gut) klasse[i] = k; };

    for (let i = 0; i < n; i++) {
        if (Math.abs(dRRs[i]) <= 1) continue;
        // Muster kurz–lang oder lang–kurz: ein einzelner Schlag fiel aus dem Takt (oder wurde versetzt erkannt).
        if ((dRRs[i] > 1 && s12(i) < -v.c1 * dRRs[i] - v.c2) || (dRRs[i] < -1 && s12(i) > -v.c1 * dRRs[i] + v.c2)) {
            // Betroffen sind der kurze und der lange Abstand des Paars (eigene Zuordnung, weil hier ausgenommen statt verschoben wird).
            setze(i, KLASSE.kurzLang); setze(dRRs[i] < -1 ? i + 1 : i - 1, KLASSE.kurzLang);
            i++;
            continue;
        }
        const kandidaten = [i];
        if (i + 1 < n && Math.abs(d(i + 1)) < Math.abs(d(i + 2))) kandidaten.push(i + 1);
        for (const j of kandidaten) {
            const lang = (dRRs[j] > 1 && s22(j) < -1) || mRRs[j] > 3;
            const kurz = (dRRs[j] < -1 && s22(j) > 1) || mRRs[j] < -3;
            if (!lang && !kurz) continue;
            const grenze = v.schwelleVerpasst * th2[j];
            if (lang && Math.abs(rr[j] / 2 - medRR[j]) < grenze) setze(j, KLASSE.verpasst);              // ein Schlag wurde nicht erkannt
            else if (kurz && j + 1 < n && Math.abs(rr[j] + rr[j + 1] - medRR[j]) < grenze) { setze(j, KLASSE.doppelt); setze(j + 1, KLASSE.doppelt); }   // einer zu viel
            else setze(j, KLASSE.langKurz);
        }
    }
    return klasse;
}

/**
 * Klasse je Schlagabstand (0 = wird verwendet). Über Lücken hinweg wird nichts verglichen.
 * @param {ArrayLike<number>} rrMs
 * @param {ArrayLike<number>} [nachLuecke]  1 = vor diesem Abstand fehlt etwas (schlagreihe.js)
 * @param {object} [verfahren]
 * @returns {Uint8Array}
 */
// Gemerkt je Schlagfolge (dasselbe Feld, gleich lang, gleiche Lücken und Verfahren): Bericht, 5-Minuten-Abschnitte und Schlaf fragen
// dieselbe Folge mehrmals – am Zweithandy kostete jede Runde bei 20 Stunden rund eine Sekunde. Das Ergebnis nicht verändern.
const gemerkt = new WeakMap();
export function klassifiziere(rrMs, nachLuecke = null, verfahren = VERFAHREN) {
    const alt = rrMs && typeof rrMs === 'object' ? gemerkt.get(rrMs) : null;
    if (alt && alt.n === rrMs.length && alt.nachLuecke === nachLuecke && alt.verfahren === verfahren) return alt.klasse;
    const klasse = klassifiziereNeu(rrMs, nachLuecke, verfahren);
    if (rrMs && typeof rrMs === 'object') gemerkt.set(rrMs, { n: rrMs.length, nachLuecke, verfahren, klasse });
    return klasse;
}

function klassifiziereNeu(rrMs, nachLuecke, verfahren) {
    const n = rrMs.length, klasse = new Uint8Array(n);
    let anfang = 0;
    for (let i = 1; i <= n; i++) {
        if (i === n || nachLuecke?.[i]) {
            klasse.set(pruefeAbschnitt(Float64Array.from({ length: i - anfang }, (_, k) => rrMs[anfang + k]), verfahren), anfang);
            anfang = i;
        }
    }
    return klasse;
}

/**
 * Zeitkennzahlen über die Abstände von..bis (bis ausschließlich).
 * @returns {{anzahl:number, verwendet:number, ausgenommen:number, anteilAusgenommen:number, unterschiede:number,
 *            mittelRr:number|null, puls:number|null, sdnn:number|null, rmssd:number|null, pnn50:number|null}}
 */
export function zeitKennzahlen(rrMs, klasse, nachLuecke = null, von = 0, bis = rrMs.length) {
    let verwendet = 0, summe = 0, quadratDiff = 0, unterschiede = 0, ueber50 = 0;
    for (let i = von; i < bis; i++) {
        if (klasse[i] !== KLASSE.gut) continue;
        verwendet++; summe += rrMs[i];
        // Unterschied nur zum unmittelbar vorangehenden, ebenfalls verwendeten Abstand – nicht über Lücken oder Ausgenommenes hinweg.
        if (i > von && klasse[i - 1] === KLASSE.gut && !nachLuecke?.[i]) {
            const diff = rrMs[i] - rrMs[i - 1];
            quadratDiff += diff * diff; unterschiede++;
            if (Math.abs(diff) > 50) ueber50++;
        }
    }
    const anzahl = Math.max(0, bis - von), mittel = verwendet ? summe / verwendet : null;
    let abweichung = 0;
    if (verwendet > 1) for (let i = von; i < bis; i++) if (klasse[i] === KLASSE.gut) abweichung += (rrMs[i] - mittel) ** 2;
    return {
        anzahl, verwendet, ausgenommen: anzahl - verwendet, anteilAusgenommen: anzahl ? (anzahl - verwendet) / anzahl : 0, unterschiede,
        mittelRr: mittel, puls: mittel ? 60_000 / mittel : null,
        sdnn: verwendet > 1 ? Math.sqrt(abweichung / (verwendet - 1)) : null,
        rmssd: unterschiede ? Math.sqrt(quadratDiff / unterschiede) : null,
        pnn50: unterschiede ? (100 * ueber50) / unterschiede : null,
    };
}

/** Güte nach dem Anteil ausgenommener Abstände und der Abdeckung: 'gut' | 'eingeschraenkt' | 'nicht-auswertbar'. */
export function guete(kennzahlen, abdeckung = 1) {
    if (kennzahlen.unterschiede < 30 || abdeckung < MINDEST_ABDECKUNG || kennzahlen.anteilAusgenommen >= ANTEIL_NICHT_AUSWERTBAR) return 'nicht-auswertbar';
    return kennzahlen.anteilAusgenommen >= ANTEIL_EINGESCHRAENKT ? 'eingeschraenkt' : 'gut';
}

/**
 * Feste Abschnitte (Standard: 5 Minuten) ab dem ersten Schlag, je mit Kennzahlen, Abdeckung und Güte.
 * @param {{t:ArrayLike<number>, rrMs:ArrayLike<number>, nachLuecke:ArrayLike<number>}} schlaege  aus bildeSchlaege()
 * @returns {Array<{von:number, bis:number, abdeckung:number, guete:string} & ReturnType<typeof zeitKennzahlen>>}
 */
export function abschnitte(schlaege, klasse = klassifiziere(schlaege.rrMs, schlaege.nachLuecke), laengeMs = ABSCHNITT_MS) {
    const { t, rrMs, nachLuecke } = schlaege, aus = [];
    if (!t.length) return aus;
    const beginn = t[0] - rrMs[0];
    let i = 0;
    for (let von = beginn; von < t[t.length - 1]; von += laengeMs) {
        const start = i;
        let gedeckt = 0;
        while (i < t.length && t[i] <= von + laengeMs) { if (klasse[i] === KLASSE.gut) gedeckt += rrMs[i]; i++; }
        if (von + laengeMs > t[t.length - 1]) break;                    // der angebrochene letzte Abschnitt zählt nicht
        const k = zeitKennzahlen(rrMs, klasse, nachLuecke, start, i), abdeckung = Math.min(1, gedeckt / laengeMs);
        aus.push({ von, bis: von + laengeMs, abdeckung, ...k, guete: guete(k, abdeckung) });
    }
    return aus;
}

/** Kennzahlen über die letzten fensterMs vor „jetzt“ (für die laufende Anzeige), mit Abdeckung und Güte. */
export function letztesFenster(schlaege, jetzt, fensterMs = LIVE_FENSTER_MS, klasse = klassifiziere(schlaege.rrMs, schlaege.nachLuecke)) {
    const { t, rrMs, nachLuecke } = schlaege;
    let von = t.length;
    while (von > 0 && t[von - 1] - rrMs[von - 1] >= jetzt - fensterMs) von--;
    let gedeckt = 0;
    for (let i = von; i < t.length; i++) if (klasse[i] === KLASSE.gut) gedeckt += rrMs[i];
    const k = zeitKennzahlen(rrMs, klasse, nachLuecke, von, t.length), abdeckung = Math.min(1, gedeckt / fensterMs);
    return { ...k, abdeckung, guete: guete(k, abdeckung) };
}

/** Kennzahlen über die Schläge im Zeitraum von..bis (ms seit 1970), mit Abdeckung und Güte – für Fenster mitten in einer Aufzeichnung. */
export function zeitfenster(schlaege, klasse, von, bis) {
    const { t, rrMs, nachLuecke } = schlaege;
    let links = 0, rechts = t.length;
    while (links < rechts) { const mitte = (links + rechts) >> 1; if (t[mitte] - rrMs[mitte] < von) links = mitte + 1; else rechts = mitte; }
    let ende = links, gedeckt = 0;
    while (ende < t.length && t[ende] <= bis) { if (klasse[ende] === KLASSE.gut) gedeckt += rrMs[ende]; ende++; }
    const k = zeitKennzahlen(rrMs, klasse, nachLuecke, links, ende), abdeckung = Math.min(1, gedeckt / (bis - von));
    return { ...k, abdeckung, guete: guete(k, abdeckung) };
}
