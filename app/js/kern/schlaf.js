// Liegezeit in der Nacht („Schlaf, geschätzt“) aus dem Lagesensor – und die Messwerte darin. Keine Schlafphasen, keine Atempausen,
// keine Bewertung (AGENTS.md; tools/notes/wissenschaft.md Abschnitt 6 „Die Nacht: Puls ja, Urteil nein“).
//
// Regel für die Liegezeit (Hayano & Yuda 2022, Ann Noninvasive Electrocardiol 27:e12901, doi:10.1111/anec.12901 – Langzeit-EKG mit
// Lagesensor am Brustkorb): liegend mit einer mittleren Bewegung unter 10 Tausendstel g über mehr als drei Stunden am Stück;
// Unterbrechungen (aufrecht) unter 3 Minuten sind erlaubt. Gelesen in der Zusammenfassung über die Recherche-Notiz
// (research_notes/…/schlaf_alltag_lage.md, Abschnitt 2); die Feinheiten der Auswertung im Volltext sind nicht geprüft.
// Eigene Umsetzung (Folgerung, nicht aus der Quelle): je Minute entscheidet die Mehrheit der Lage-Blöcke über „liegend“, das Mittel
// ihres Bewegungsmaßes (stuecke.js: mittlere Abweichung des Betrags vom Blockmittel) über „ruhig“ – dieses Maß ist der Größe in der
// Quelle ähnlich, aber nicht gleich. Jede Unterbrechung unter 3 Minuten (aufrecht, bewegt oder ohne Werte) wird überbrückt.
//
// Grenzen (aus der Recherche): Ruhiges Wachliegen zählt als Liegezeit; ruhiges Liegen am Tag ebenso. Die Liegezeit ist deshalb
// „geschätzt“ und keine gemessene Schlafdauer.
import { haltungAus } from './lage.js';

export const RUHE_NACHT_MG = 10;                     // Hayano & Yuda 2022
export const MINDEST_MS = 3 * 3600_000;              // mehr als drei Stunden am Stück
export const UNTERBRECHUNG_MS = 3 * 60_000;          // kürzere Unterbrechungen werden überbrückt
const MINUTE = 60_000;

/** Je Minute (ab der vollen Minute): liegend? ruhig? – nur Minuten mit Lage-Werten. */
export function minutenDerLage(eintraege) {
    const minuten = new Map();
    for (const e of eintraege) {
        const h = haltungAus(e.x, e.y, e.z).haltung;
        if (!h) continue;
        const m = Math.floor(e.t / MINUTE) * MINUTE;
        let eintrag = minuten.get(m);
        if (!eintrag) minuten.set(m, (eintrag = { liegend: 0, aufrecht: 0, bewegung: 0, n: 0 }));
        eintrag[h]++; eintrag.bewegung += e.bewegung; eintrag.n++;
    }
    return [...minuten.entries()].sort(([a], [b]) => a - b).map(([von, e]) => ({
        von, liegend: e.liegend > e.aufrecht, ruhig: e.bewegung / e.n < RUHE_NACHT_MG,
    }));
}

/**
 * Liegezeiten nach der Regel oben.
 * @param {Array<{t:number,x:number,y:number,z:number,bewegung:number}>} eintraege  aus entpackeLage(), zeitlich geordnet
 * @returns {Array<{von:number, bis:number, unterbrechungen:Array<{von:number,bis:number,aufrecht:boolean}>, unruhigMin:number}>}
 *   unterbrechungen: überbrückte kurze Zeiten (aufrecht = mindestens eine Minute davon aufrecht);
 *   unruhigMin: Minuten, in denen liegend, aber nicht ruhig (Bewegung ab 10 Tausendstel g)
 */
export function liegezeiten(eintraege) {
    const minuten = minutenDerLage(eintraege);
    const zeiten = [];
    let lauf = null;
    const schliesse = () => { if (lauf && lauf.bis - lauf.von > MINDEST_MS) zeiten.push(lauf); lauf = null; };
    let i = 0;
    while (i < minuten.length) {
        const m = minuten[i];
        if (m.liegend && m.ruhig) {
            if (lauf && m.von - lauf.bis < UNTERBRECHUNG_MS) {
                // Lücke ohne Werte zwischen lauf.bis und m.von wird überbrückt
                if (m.von > lauf.bis) lauf.unterbrechungen.push({ von: lauf.bis, bis: m.von, aufrecht: false });
                lauf.bis = m.von + MINUTE;
            } else { schliesse(); lauf = { von: m.von, bis: m.von + MINUTE, unterbrechungen: [], unruhigMin: 0 }; }
            i++;
            continue;
        }
        // Eine Unterbrechung: so lange, wie die Minuten nicht „liegend und ruhig“ sind
        let j = i, aufrecht = false, unruhig = 0;
        while (j < minuten.length && !(minuten[j].liegend && minuten[j].ruhig)) { if (!minuten[j].liegend) aufrecht = true; else unruhig++; j++; }
        const ende = j < minuten.length ? minuten[j].von : minuten[j - 1].von + MINUTE;
        if (lauf && ende - lauf.bis < UNTERBRECHUNG_MS && j < minuten.length) {
            lauf.unterbrechungen.push({ von: lauf.bis, bis: ende, aufrecht });
            lauf.unruhigMin += unruhig;
            lauf.bis = ende;
        } else schliesse();
        i = j;
    }
    schliesse();
    return zeiten;
}

/**
 * Messwerte in einer Liegezeit – als Zahl mit Verfahren, ohne Einordnung.
 * @param {Array<{t:number,puls:number}>} nachrichten
 * @param {Array<{von:number,bis:number,rmssd:number,guete:string}>} abschnitte5  5-Minuten-Abschnitte (kennzahlen.js abschnitte)
 * @returns {{pulsMittel:number|null, pulsTiefstMinute:number|null, tiefstUm:number|null, rmssdMittel:number|null, rmssdAbschnitte:number}}
 *   pulsTiefstMinute: niedrigstes Ein-Minuten-Mittel (wie Persson 2024; nur Minuten mit mindestens 30 Werten);
 *   rmssdMittel: Mittel der RMSSD aus 5-Minuten-Abschnitten mit Güte „gut“, die ganz in der Liegezeit liegen
 */
export function nachtwerte(nachrichten, abschnitte5, von, bis) {
    let summe = 0, anzahl = 0;
    const minuten = new Map();
    for (const n of nachrichten) {
        if (n.t < von || n.t >= bis || !(n.puls > 0)) continue;
        summe += n.puls; anzahl++;
        const m = Math.floor(n.t / MINUTE) * MINUTE;
        const e = minuten.get(m) ?? { s: 0, n: 0 };
        e.s += n.puls; e.n++; minuten.set(m, e);
    }
    let tiefst = null, tiefstUm = null;
    for (const [m, e] of minuten) if (e.n >= 30 && (tiefst === null || e.s / e.n < tiefst)) { tiefst = e.s / e.n; tiefstUm = m; }
    const gute = abschnitte5.filter((a) => a.von >= von && a.bis <= bis && a.guete === 'gut' && Number.isFinite(a.rmssd));
    return {
        pulsMittel: anzahl ? summe / anzahl : null,
        pulsTiefstMinute: tiefst, tiefstUm,
        rmssdMittel: gute.length ? gute.reduce((s, a) => s + a.rmssd, 0) / gute.length : null,
        rmssdAbschnitte: gute.length,
    };
}

// Kurzfassung je Liegezeit im Kopf der Aufzeichnung – für den Bericht über einen Zeitraum (wie Pulsverteilung und Aufrichten).
export const SCHLAF_V = 1;             // steigt, wenn sich die Berechnung ändert – dann wird nachgetragen (speicher/rekorder.js: ergaenzeRuhe)
const zahlOderNull = (w) => (Number.isFinite(w) ? w : null);

/**
 * Liegezeiten mit ihren Messwerten.
 * @param {Array} nachrichten  @param {Array} lage  auf die Aufzeichnung beschnitten
 * @param {Array} abschnitte5  5-Minuten-Abschnitte der Aufzeichnung (kennzahlen.js abschnitte), [] ohne Schlagabstände
 * @param {{von:number,bis:number}|null} bett  „Schlaf aufzeichnen“ ohne Lagesensor: die ganze Aufzeichnung (Start bis „Aufgewacht“) als
 *   Zeit im Bett – dann ohne Aufstehen und Unruhe (unbekannt: null)
 */
export function schlafUebersicht(nachrichten, lage, abschnitte5 = [], bett = null) {
    if (!lage.length && bett) return [{ von: bett.von, bis: bett.bis, aufgestanden: null, unruhigMin: null, imBett: true, ...nachtwerte(nachrichten, abschnitte5, bett.von, bett.bis) }];
    return liegezeiten(lage).map((z) => {
        const w = nachtwerte(nachrichten, abschnitte5, z.von, z.bis);
        return { von: z.von, bis: z.bis, aufgestanden: z.unterbrechungen.filter((u) => u.aufrecht).map((u) => u.von), unruhigMin: z.unruhigMin, ...w };
    });
}

/** [von, bis, unruhige Minuten, Puls-Mittel, niedrigstes Minutenmittel, um, RMSSD-Mittel, Abschnitte, [Aufstehzeiten]] je Liegezeit. */
export const packeSchlaf = (liste) => ({ v: SCHLAF_V, liste: liste.map((s) => [s.von, s.bis, zahlOderNull(s.unruhigMin), zahlOderNull(s.pulsMittel), zahlOderNull(s.pulsTiefstMinute),
    zahlOderNull(s.tiefstUm), zahlOderNull(s.rmssdMittel), s.rmssdAbschnitte, s.aufgestanden ? [...s.aufgestanden] : null]) });

/** Prüft die Angaben aus einer Sicherung; Unbrauchbares ergibt null – dann wird neu gerechnet. */
export function saeubereSchlaf(roh) {
    if (roh?.v !== SCHLAF_V || !Array.isArray(roh.liste) || roh.liste.length > 500) return null;
    // z[2] und z[8] sind null bei „Schlaf aufzeichnen“ ohne Lagesensor (Zeit im Bett, Aufstehen und Unruhe unbekannt)
    const gut = (z) => Array.isArray(z) && z.length === 9 && Number.isFinite(z[0]) && Number.isFinite(z[1]) && z[1] > z[0] && Number.isFinite(z[7])
        && z.slice(2, 7).every((w) => w === null || Number.isFinite(w)) && (z[8] === null || (Array.isArray(z[8]) && z[8].length <= 1000 && z[8].every(Number.isFinite)));
    return roh.liste.every(gut) ? { v: SCHLAF_V, liste: roh.liste.map((z) => [...z.slice(0, 8), z[8] === null ? null : [...z[8]]]) } : null;
}

export const entpackeSchlaf = (x) => (x?.v === SCHLAF_V && Array.isArray(x.liste) ? x.liste : []).map((z) => ({
    von: z[0], bis: z[1], unruhigMin: z[2], pulsMittel: z[3], pulsTiefstMinute: z[4], tiefstUm: z[5], rmssdMittel: z[6], rmssdAbschnitte: z[7], aufgestanden: z[8], imBett: z[8] === null,
}));
