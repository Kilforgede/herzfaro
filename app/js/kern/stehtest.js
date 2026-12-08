// Geführte Messung „Liegen und Stehen“: Auswertung als Messprotokoll – Zahlen mit Verfahren, ohne Schwelle und ohne Einordnung
// (AGENTS.md: die App deutet nicht). Fundstellen: tools/notes/wissenschaft.md, Abschnitt 2.
//
// Ablauf (von den Fachgesellschaften getragen: freies Stehen nach Liegeruhe, 10 Minuten; nicht länger werten):
//   Liegen mindestens 5 Minuten → Aufstehen → 10 Minuten Stehen, dabei Blutdruck nach 1 und 3 Minuten, wenn ein Gerät da ist.
//
// Wie gerechnet wird – kein Konsens schreibt ein Mittelungsfenster vor; das Folgende sind die Folgerungen der Recherche und
// stehen so im Protokoll:
//   Liegepuls        Mittel über die letzten 2 Minuten des Liegens
//   Stehpuls         je Stehminute 1 bis 10 das Mittel über diese Minute; nie ein einzelner Schlag
//   Anfangsreaktion  die erste Stehminute wird getrennt ausgewiesen (der Puls schwingt dort bei jedem Menschen kurz über),
//                    dazu der höchste Sekundenwert des Gurts in dieser Minute
//   Änderung         Stehpuls der Minute minus Liegepuls; größte Änderung in den Minuten 2 bis 10 mit ihrer Minute
//   Verhältnis 30:15 längster Schlagabstand in Schlag 20–40 ÷ kürzester in Schlag 5–25 nach dem Aufstehen (Fenster nach Hansen u. a.
//                    2024, wissenschaft.md Abschnitt 3); gezählt ab dem Tipp „Ich stehe“ – wie dort, wo das EKG erst nach dem
//                    Aufstehen startet. Lücke ab Schlag 1 oder stark abweichender Abstand: keine Zahl (dort wurde verworfen).
// Der Puls eines Fensters ist 60 000 ÷ mittlerer Schlagabstand der verwendeten Abstände (kennzahlen.js nimmt stark abweichende
// aus); liefert der Gurt keine Abstände, das Mittel seiner Pulswerte. Ein Fenster zählt nur, wenn mindestens 80 % seiner Zeit
// mit Messwerten gedeckt sind – sonst „nicht auswertbar“.
import { bildeSchlaege } from './schlagreihe.js';
import { klassifiziere, KLASSE } from './kennzahlen.js';

export const LIEGEN_MINDESTENS_MS = 5 * 60_000;
export const STEHEN_MS = 10 * 60_000;
export const LIEGE_FENSTER_MS = 2 * 60_000;
export const BLUTDRUCK_NACH_MIN = Object.freeze([1, 3]);
export const FENSTER_30_15 = Object.freeze({ kurzVon: 5, kurzBis: 25, langVon: 20, langBis: 40 });

/**
 * Verhältnis 30:15 aus der Schlagreihe: Schlag 1 ist der erste Schlag nach `stehenAb`.
 * @returns {{wert:number, kurz:{ms:number, schlag:number}, lang:{ms:number, schlag:number}}|{grund:'zuWenig'|'luecke'|'ausnahme'}}
 */
export function verhaeltnis3015(reihe, klasse, stehenAb, f = FENSTER_30_15) {
    let erster = 0;
    while (erster < reihe.t.length && reihe.t[erster] <= stehenAb) erster++;
    if (reihe.t.length - erster < f.langBis) return { grund: 'zuWenig' };
    const index = (schlag) => erster + schlag - 1;
    // Von Schlag 1 an: eine Lücke (auch eine über den Tipp hinweg) oder ein verpasster/doppelt gezählter Schlag verschiebt die Zählung.
    const ende = Math.max(f.kurzBis, f.langBis), fensterAb = Math.min(f.kurzVon, f.langVon);
    for (let s = 1; s <= ende; s++) {
        const k = klasse[index(s)];
        if (reihe.nachLuecke[index(s)]) return { grund: 'luecke' };
        if (k === KLASSE.verpasst || k === KLASSE.doppelt || (s >= fensterAb && k !== KLASSE.gut)) return { grund: 'ausnahme' };
    }
    let kurz = null, lang = null;
    for (let s = f.kurzVon; s <= f.kurzBis; s++) if (!kurz || reihe.rrMs[index(s)] < kurz.ms) kurz = { ms: reihe.rrMs[index(s)], schlag: s };
    for (let s = f.langVon; s <= f.langBis; s++) if (!lang || reihe.rrMs[index(s)] > lang.ms) lang = { ms: reihe.rrMs[index(s)], schlag: s };
    return { wert: lang.ms / kurz.ms, kurz, lang };
}
const MINDEST_ABDECKUNG = 0.8;

/**
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten  Rohdaten der Aufzeichnung
 * @param {{liegenAb:number, stehenAb:number|null, ende:number|null, aufstehenAb?:number|null}} zeiten  ms seit 1970; stehenAb = Tipp „Ich stehe“;
 *        aufstehenAb = Signal zum Aufstehen (ab da bewegt man sich – gehört nicht mehr zum Liegen)
 * @returns {{
 *   liegenDauerS:number, stehenDauerS:number, vollstaendig:boolean,
 *   liegen:{puls:number|null, abdeckung:number},
 *   minuten:Array<{minute:number, puls:number|null, aenderung:number|null, abdeckung:number}>,
 *   anfang:{hoechsterPuls:number|null, nachS:number|null},
 *   groessteAenderung:{wert:number, minute:number}|null,
 *   ausgenommen:number, abstaende:number, ausSchlagabstaenden:boolean,
 *   v3015: Rückgabe von verhaeltnis3015 oder null (nicht aufgestanden oder keine Schlagabstände) }}
 */
export function werteStehtestAus(nachrichten, { liegenAb, stehenAb, ende, aufstehenAb = null }) {
    const schluss = ende ?? nachrichten.at(-1)?.t ?? liegenAb;
    const reihe = bildeSchlaege(nachrichten);
    const klasse = klassifiziere(reihe.rrMs, reihe.nachLuecke);
    const ausSchlagabstaenden = reihe.t.length > 0;

    // Mittlerer Puls und Abdeckung in [von, bis): aus Schlagabständen, ersatzweise aus den Pulswerten des Gurts (einer je Sekunde).
    const fenster = (von, bis) => {
        if (!(bis > von)) return { puls: null, abdeckung: 0 };
        let summe = 0, anzahl = 0, gedeckt = 0;
        if (ausSchlagabstaenden) {
            for (let i = 0; i < reihe.t.length; i++) {
                if (reihe.t[i] <= von || reihe.t[i] > bis || klasse[i] !== KLASSE.gut) continue;
                summe += reihe.rrMs[i]; anzahl++; gedeckt += reihe.rrMs[i];
            }
        } else {
            let vorher = null;
            for (const n of nachrichten) {
                if (n.t <= von || n.t > bis || !(n.puls > 0)) { vorher = n.t; continue; }
                summe += 60_000 / n.puls; anzahl++;
                gedeckt += Math.min(1500, vorher === null ? 1000 : n.t - vorher);
                vorher = n.t;
            }
        }
        const abdeckung = Math.min(1, gedeckt / (bis - von));
        return { puls: anzahl && abdeckung >= MINDEST_ABDECKUNG ? 60_000 / (summe / anzahl) : null, abdeckung };
    };

    // Die Liegezeit endet mit dem Signal zum Aufstehen, nicht erst mit dem Tipp „Ich stehe“ (dazwischen steht man auf).
    const liegenEnde = Math.min(stehenAb ?? schluss, aufstehenAb ?? Infinity);
    const liegen = fenster(Math.max(liegenAb, liegenEnde - LIEGE_FENSTER_MS), liegenEnde);
    const minuten = [];
    let groessteAenderung = null;
    if (stehenAb !== null && stehenAb !== undefined) {
        const stehenEnde = Math.min(schluss, stehenAb + STEHEN_MS);
        for (let minute = 1; stehenAb + minute * 60_000 <= stehenEnde + 500; minute++) {
            const f = fenster(stehenAb + (minute - 1) * 60_000, stehenAb + minute * 60_000);
            const aenderung = f.puls !== null && liegen.puls !== null ? f.puls - liegen.puls : null;
            minuten.push({ minute, puls: f.puls, aenderung, abdeckung: f.abdeckung });
            if (minute >= 2 && aenderung !== null && (!groessteAenderung || aenderung > groessteAenderung.wert)) groessteAenderung = { wert: aenderung, minute };
        }
    }

    // Anfangsreaktion: höchster Sekundenwert des Gurts in der ersten Stehminute.
    const anfang = { hoechsterPuls: null, nachS: null };
    if (stehenAb !== null && stehenAb !== undefined) {
        for (const n of nachrichten) {
            if (n.t < stehenAb || n.t > stehenAb + 60_000 || !(n.puls > 0)) continue;
            if (anfang.hoechsterPuls === null || n.puls > anfang.hoechsterPuls) { anfang.hoechsterPuls = n.puls; anfang.nachS = Math.round((n.t - stehenAb) / 1000); }
        }
    }

    const stehenDauerS = stehenAb ? Math.max(0, Math.round((Math.min(schluss, stehenAb + STEHEN_MS) - stehenAb) / 1000)) : 0;
    return {
        liegenDauerS: Math.max(0, Math.round((liegenEnde - liegenAb) / 1000)), stehenDauerS,
        vollstaendig: stehenDauerS >= STEHEN_MS / 1000 - 1,
        liegen, minuten, anfang, groessteAenderung,
        ausgenommen: klasse.reduce((s, k) => s + (k !== KLASSE.gut ? 1 : 0), 0), abstaende: klasse.length, ausSchlagabstaenden,
        v3015: stehenAb && ausSchlagabstaenden ? verhaeltnis3015(reihe, klasse, stehenAb) : null,
    };
}

/** Prüft und säubert die Angaben zu einer geführten Messung (auch beim Einlesen einer Sicherung). */
export function saeubereTest(roh) {
    if (!roh || typeof roh !== 'object' || roh.art !== 'stehen') return null;
    const zahl = (w) => (typeof w === 'number' && Number.isFinite(w) ? w : null);
    const text = (w, n) => (typeof w === 'string' ? w.slice(0, n) : '');
    if (zahl(roh.liegenAb) === null) return null;
    return {
        art: 'stehen',
        variante: roh.variante === 'angelehnt' ? 'angelehnt' : 'frei',
        liegenSollMs: zahl(roh.liegenSollMs) ?? LIEGEN_MINDESTENS_MS,
        liegenAb: roh.liegenAb, stehenAb: zahl(roh.stehenAb), ende: zahl(roh.ende), aufstehenAb: zahl(roh.aufstehenAb),
        abgebrochen: roh.abgebrochen === true, abbruchGrund: text(roh.abbruchGrund, 200),
        umstaende: Array.isArray(roh.umstaende) ? roh.umstaende.filter((u) => typeof u === 'string').slice(0, 20).map((u) => u.slice(0, 60)) : [],
        blutdruck: Array.isArray(roh.blutdruck) ? roh.blutdruck.filter((b) => b && zahl(b.t) !== null && zahl(b.sys) !== null && zahl(b.dia) !== null).slice(0, 30)
            .map((b) => ({ t: b.t, sys: Math.round(b.sys), dia: Math.round(b.dia), wann: text(b.wann, 20) })) : [],
    };
}
