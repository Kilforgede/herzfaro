// Pulsänderung nach dem Aufrichten im Alltag – aus dem Lagesensor, ohne geführte Messung. Ein Messwert („+42 Schläge in Minute 5“),
// keine Schwelle und keine Einordnung (AGENTS.md: „Pulsänderung nach einem Lagewechsel als Messwert“ wird gebaut).
// Gerechnet wird genau wie im Messprotokoll „Liegen und Stehen“ (kern/stehtest.js, Fundstellen in wissenschaft.md Abschnitt 2):
// Liegepuls = Mittel der letzten 2 Minuten im Liegen, je Minute nach dem Aufrichten das Mittel dieser Minute, Änderung = Minute
// minus Liegepuls, gewertet höchstens 10 Minuten. Eigene Festlegungen (nicht geprüft, so im Bericht benannt):
//   – gezählt wird jeder Wechsel liegend → aufrecht nach mindestens 2 Minuten Liegen (sonst gibt es keinen Liegepuls über 2 Minuten),
//     wenn danach mindestens 1 Minute aufrecht folgt;
//   – der Zeitpunkt des Aufrichtens ist der Beginn des aufrechten Abschnitts laut Lagesensor (kern/lage.js: haltungsVerlauf) – auf
//     wenige Sekunden genau; Sitzen und Stehen unterscheidet der Sensor nicht.
import { haltungsVerlauf, LUECKE_MS } from './lage.js';
import { werteStehtestAus, LIEGE_FENSTER_MS, STEHEN_MS } from './stehtest.js';

export const LIEGEN_VORHER_MS = LIEGE_FENSTER_MS;   // 2 Minuten
export const AUFRECHT_MINDESTENS_MS = 60_000;
export const MINUTEN_ZEIGEN = Object.freeze([1, 3, 5, 10]);
const RAND_MS = 10_000;

/**
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten  zeitlich geordnet
 * @param {Array} lage  Lage-Einträge der Aufzeichnung
 * @returns {Array<{t:number, liegenS:number, aufrechtS:number, liegepuls:number|null, minuten:Array<{minute:number, puls:number|null, aenderung:number|null}>}>}
 */
export function aufrichtenAusLage(nachrichten, lage) {
    const stuecke = haltungsVerlauf(lage), aus = [];
    for (let i = 1; i < stuecke.length; i++) {
        const vorher = stuecke[i - 1], jetzt = stuecke[i];
        if (vorher.haltung !== 'liegend' || jetzt.haltung !== 'aufrecht') continue;
        // Dazwischen fehlt Lage (Sensor kurz weg): wann aufgerichtet wurde, ist unbekannt – kein Eintrag statt eines falschen.
        if (jetzt.von - vorher.bis > LUECKE_MS) continue;
        if (jetzt.von - vorher.von < LIEGEN_VORHER_MS || jetzt.bis - jetzt.von < AUFRECHT_MINDESTENS_MS) continue;
        const stehenAb = jetzt.von, ende = Math.min(jetzt.bis, stehenAb + STEHEN_MS), liegenAb = Math.max(vorher.von, stehenAb - LIEGEN_VORHER_MS);
        // Nur den Ausschnitt rechnen – bei 24 Stunden sonst je Wechsel die ganze Schlagreihe.
        const teil = nachrichten.filter((n) => n.t >= liegenAb - RAND_MS && n.t <= ende + RAND_MS);
        const e = werteStehtestAus(teil, { liegenAb, stehenAb, ende });
        aus.push({ t: stehenAb, liegenS: Math.round((stehenAb - vorher.von) / 1000), aufrechtS: Math.round((jetzt.bis - jetzt.von) / 1000),
            liegepuls: e.liegen.puls, minuten: e.minuten.map((m) => ({ minute: m.minute, puls: m.puls, aenderung: m.aenderung })) });
    }
    return aus;
}

// ── Im Kopf der Aufzeichnung (abgeleitet, jederzeit neu berechenbar) – für den Bericht über einen Zeitraum ──
export const AUFRICHTEN_V = 2;      // steigt, wenn sich die Berechnung ändert – dann wird nachgetragen (speicher/rekorder.js: ergaenzeRuhe)
                                    // (2: keine Wechsel über Lage-Lücken, Lage auf die Aufzeichnung beschnitten, Werte ungerundet)
// Ungerundet: der Zeitraum-Bericht rechnet die Änderung daraus genau wie der Einzelbericht (sonst wiche sie um 1 ab).
const ganz = (w) => (w === null || w === undefined || !Number.isFinite(w) ? null : w);

/** [Zeit, gelegen s, aufrecht s, Liegepuls, Puls Minute 1, 3, 5, 10] je Wechsel. */
export const packeAufrichten = (liste) => ({ v: AUFRICHTEN_V, liste: liste.map((a) => [a.t, a.liegenS, a.aufrechtS, ganz(a.liegepuls),
    ...MINUTEN_ZEIGEN.map((m) => ganz(a.minuten.find((x) => x.minute === m)?.puls))]) });

/** Prüft die Angaben aus einer Sicherung; Unbrauchbares ergibt null – dann wird neu gerechnet. */
export function saeubereAufrichten(roh) {
    if (roh?.v !== AUFRICHTEN_V || !Array.isArray(roh.liste)) return null;
    const gut = (z) => Array.isArray(z) && z.length === 4 + MINUTEN_ZEIGEN.length && Number.isFinite(z[0]) && Number.isFinite(z[1]) && Number.isFinite(z[2])
        && z.slice(3).every((w) => w === null || Number.isFinite(w));
    return roh.liste.length <= 5000 && roh.liste.every(gut) ? { v: AUFRICHTEN_V, liste: roh.liste.map((z) => [...z]) } : null;
}

/** Zurück in die Form von aufrichtenAusLage – minuten nur für 1, 3, 5, 10 und nur, soweit die Person so lange aufrecht war. */
export const entpackeAufrichten = (x) => (x?.v === AUFRICHTEN_V && Array.isArray(x.liste) ? x.liste : []).map((z) => ({
    t: z[0], liegenS: z[1], aufrechtS: z[2], liegepuls: z[3],
    minuten: MINUTEN_ZEIGEN.map((minute, i) => ({ minute, puls: z[4 + i], aenderung: z[4 + i] !== null && z[3] !== null ? z[4 + i] - z[3] : null }))
        .filter((m) => z[2] * 1000 >= m.minute * 60_000 - 500),
}));
