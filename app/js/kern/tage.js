// Verlauf über Tage: je Kalendertag (Ortszeit) eine Zeile aus dem, was in den Köpfen der Aufzeichnungen steht – ohne die
// Rohdaten zu lesen. Messwerte, keine Einordnung: wie lange aufgezeichnet wurde, niedrigster und höchster Puls, Zahl der Marken
// und die Schwankung von Schlag zu Schlag in Ruhe (mittlerer Wert der Ruhe-Fenster des Tages, getrennt nach Haltung;
// Ruhe-Fenster: kern/anspannung.js). Eine Aufzeichnung zählt zum Tag ihres Beginns, ein Ruhe-Fenster zum Tag, an dem es lag.
// Schlaf (kern/schlaf.js, Kurzfassung im Kopf): eine Liegezeit zählt zum Tag, an dem sie endet – die Nacht gehört zum Morgen danach.
import { entpackeRuhe, ortszeit } from './anspannung.js';
import { entpackeSchlaf } from './schlaf.js';

const mitte = (werte) => { const s = [...werte].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

/**
 * @param {Array} koepfe  Köpfe fertiger Aufzeichnungen
 * @returns {Array<{tag:string, mittag:number, aufzeichnungen:number, dauerS:number, pulsMin:number|null, pulsMax:number|null, pulsMittel:number|null, marken:number,
 *                  ruhe:{aufrecht:{rmssd:number, fenster:number}|null, liegend:{rmssd:number, fenster:number}|null},
 *                  schlaf:Array<{von:number, bis:number, pulsMittel:number|null, imBett:boolean}>}>}  neuester Tag zuerst
 */
export function tagesUebersicht(koepfe) {
    const tage = new Map();
    const tagFuer = (t) => {
        const schluessel = ortszeit(t).tag;
        if (!tage.has(schluessel)) {
            const [jahr, monat, tag] = schluessel.split('-').map(Number);
            tage.set(schluessel, { tag: schluessel, mittag: new Date(jahr, monat - 1, tag, 12).getTime(), aufzeichnungen: 0, dauerS: 0, pulsMin: null, pulsMax: null, marken: 0, ln: { aufrecht: [], liegend: [] }, mittelSumme: 0, mittelDauer: 0, schlaf: [] });
        }
        return tage.get(schluessel);
    };
    for (const kopf of koepfe) {
        if (kopf.status !== 'fertig') continue;
        const e = tagFuer(kopf.beginn), z = kopf.zusammenfassung;
        e.aufzeichnungen++; e.dauerS += z?.dauerS ?? 0; e.marken += kopf.marken?.length ?? 0;
        if (z?.pulsMin != null) e.pulsMin = e.pulsMin === null ? z.pulsMin : Math.min(e.pulsMin, z.pulsMin);
        if (z?.pulsMax != null) e.pulsMax = e.pulsMax === null ? z.pulsMax : Math.max(e.pulsMax, z.pulsMax);
        // Mittlerer Puls des Tages: Mittel der Aufzeichnungen, gewichtet mit ihrer Dauer (eine lange Nacht zählt mehr als zwei Minuten)
        if (z?.pulsMittel != null && z.dauerS > 0) { e.mittelSumme += z.pulsMittel * z.dauerS; e.mittelDauer += z.dauerS; }
        for (const f of entpackeRuhe(kopf.ruhe)) tagFuer(f.t).ln[f.haltung].push(f.ln);
        for (const s of entpackeSchlaf(kopf.schlaf)) tagFuer(s.bis).schlaf.push({ von: s.von, bis: s.bis, pulsMittel: s.pulsMittel, imBett: s.imBett });
    }
    const ruhe = (ln) => (ln.length ? { rmssd: Math.exp(mitte(ln)), fenster: ln.length } : null);
    return [...tage.values()].sort((a, b) => (a.tag < b.tag ? 1 : -1))
        .map(({ ln, mittelSumme, mittelDauer, ...e }) => ({ ...e, pulsMittel: mittelDauer > 0 ? Math.round(mittelSumme / mittelDauer) : null,
            ruhe: { aufrecht: ruhe(ln.aufrecht), liegend: ruhe(ln.liegend) }, schlaf: e.schlaf.sort((a, b) => a.von - b.von) }));
}

/**
 * Säulen für das Bild „Puls je Tag“: jeder Kalendertag von `von` bis `bis` (Ortszeit) genau einmal, ältester zuerst – auch Tage
 * ohne Aufzeichnung (dann ohne Werte), damit Lücken im Bild als Lücken zu sehen sind. Höchstens `max` Tage (die jüngsten).
 * @param {ReturnType<typeof tagesUebersicht>} tage
 * @returns {Array<{tag:string, mittag:number, pulsMin:number|null, pulsMax:number|null, pulsMittel:number|null}>}
 */
export function tagesSaeulen(tage, von, bis, max = 120) {
    const nachTag = new Map(tage.map((x) => [x.tag, x]));
    const aus = [];
    const start = new Date(von), ende = ortszeit(bis).tag;
    for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12); ; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
        const tag = ortszeit(d.getTime()).tag;
        if (tag > ende) break;
        const x = nachTag.get(tag);
        aus.push({ tag, mittag: d.getTime(), pulsMin: x?.pulsMin ?? null, pulsMax: x?.pulsMax ?? null, pulsMittel: x?.pulsMittel ?? null });
        if (aus.length > 10_000) break;           // Schutz gegen unsinnige Zeiträume
    }
    return aus.slice(-max);
}

