// Eigener Ablauf (Entscheidung des Nutzers #17 vom 07.12.2026): Die Person reiht Schritte selbst aneinander – liegen, sitzen, stehen
// je 1 bis 30 Minuten, „tief atmen“ (6 Atemzüge nach Takt, 1 Minute). Die App gibt bei jedem Wechsel ein Signal und schreibt ein
// Messprotokoll je Abschnitt – als Zahlen mit Verfahren, ohne Normwerte und ohne Einordnung. Nichts wird neu erfunden:
//   – Puls und RMSSD eines Abschnitts: Kennzahlen über den ganzen Abschnitt (kern/kennzahlen.js: zeitfenster, Güte wie dort);
//   – Pulsänderung nach einem Wechsel: genau wie im Messprotokoll „Liegen und Stehen“ (kern/stehtest.js: werteStehtestAus) –
//     Ausgangswert = Mittel der letzten 2 Minuten des vorigen Abschnitts (kürzerer Abschnitt: dessen ganze Dauer), je Minute danach
//     das Mittel dieser Minute und die Änderung; Fundstellen in wissenschaft.md Abschnitt 2;
//   – „tief atmen“: wie die geführte Messung „Tiefes Atmen“ (kern/kurztest.js: werteAtmenAus; wissenschaft.md Abschnitt 3).
// Eigene Festlegungen (so im Bericht benannt): Der Wechsel zählt ab dem Signal der App (wer sich umlagert, braucht einige Sekunden);
// nach einem Atem-Schritt und beim Atem-Schritt selbst gibt es keine Pulsänderung, weil das tiefe Atmen den Puls absichtlich verändert.
import { bildeSchlaege } from './schlagreihe.js';
import { klassifiziere, zeitfenster } from './kennzahlen.js';
import { werteStehtestAus, LIEGE_FENSTER_MS } from './stehtest.js';
import { werteAtmenAus, pulsAusWerten, ATMEN_RUHIG_MS, ZYKLEN, ZYKLUS_MS } from './kurztest.js';

export const SCHRITT_ARTEN = Object.freeze(['liegen', 'sitzen', 'stehen', 'atmen']);
export const MINUTEN = Object.freeze({ kleinste: 1, groesste: 30 });
export const HOECHSTENS_SCHRITTE = 12;
export const ATMEN_MS = ZYKLEN * ZYKLUS_MS;                          // 1 Minute
export const VORSCHLAG = Object.freeze([{ art: 'liegen', min: 5 }, { art: 'sitzen', min: 3 }, { art: 'stehen', min: 10 }]);
export const MINUTEN_ZEIGEN = Object.freeze([1, 3, 5, 10]);
const RAND_MS = 10_000;

export const schrittMs = (s) => (s.art === 'atmen' ? ATMEN_MS : s.min * 60_000);
export const gesamtMs = (schritte) => schritte.reduce((summe, s) => summe + schrittMs(s), 0);

/** Säubert eine Liste von Schritten (Eingabe, Einstellungen, Sicherung); unbrauchbare Schritte fallen weg. */
export function saeubereSchritte(roh) {
    if (!Array.isArray(roh)) return [];
    return roh.filter((s) => s && SCHRITT_ARTEN.includes(s.art)).slice(0, HOECHSTENS_SCHRITTE).map((s) => (s.art === 'atmen' ? { art: 'atmen', min: 1 }
        : { art: s.art, min: Math.min(MINUTEN.groesste, Math.max(MINUTEN.kleinste, Math.round(Number.isFinite(s.min) ? s.min : 1))) }));
}

/**
 * Abschnitte mit Zeiten: Beginn aus test.wechsel (Zeitpunkte der Signale), geplantes Ende aus der Dauer, beschnitten auf das Ende.
 * @returns {Array<{nr:number, art:string, min:number, von:number, bis:number, geplantBis:number, vollstaendig:boolean}>}
 */
export function abschnitteDesAblaufs(test) {
    const ende = test.ende ?? Infinity, aus = [];
    (test.schritte ?? []).forEach((s, i) => {
        const von = test.wechsel?.[i];
        if (!Number.isFinite(von) || von >= ende) return;
        const geplantBis = von + schrittMs(s), naechster = test.wechsel?.[i + 1];
        const bis = Math.min(geplantBis, ende, Number.isFinite(naechster) ? naechster : Infinity);
        aus.push({ nr: i + 1, art: s.art, min: s.min, von, bis, geplantBis, vollstaendig: bis >= geplantBis - 500 });
    });
    return aus;
}

/**
 * Messprotokoll des eigenen Ablaufs.
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten
 * @param {{schritte:Array, wechsel:number[], ende:number|null}} test
 */
export function werteAblaufAus(nachrichten, test) {
    const schlaege = bildeSchlaege(nachrichten), mitAbstaenden = schlaege.t.length > 0;
    const klasse = mitAbstaenden ? klassifiziere(schlaege.rrMs, schlaege.nachLuecke) : null;
    // Nach einem Absturz oder Neuladen mitten im Ablauf fehlt das Ende: dann endet er mit der letzten Nachricht, nicht „wie geplant“.
    const ohneEnde = !Number.isFinite(test.ende);
    if (ohneEnde) test = { ...test, ende: nachrichten.at(-1)?.t ?? test.beginn };
    const liste = abschnitteDesAblaufs(test);
    const abschnitte = liste.map((a, i) => {
        const dauerS = Math.round((a.bis - a.von) / 1000);
        const teil = nachrichten.filter((n) => n.t >= (liste[i - 1]?.von ?? a.von) - RAND_MS && n.t <= a.bis + RAND_MS);
        // Puls über den ganzen Abschnitt – aus Schlagabständen, ersatzweise aus den Pulswerten des Geräts (wie kern/kurztest.js).
        let puls = null, rmssd = null, guete = null;
        if (mitAbstaenden) {
            const k = zeitfenster(schlaege, klasse, a.von, a.bis);
            guete = k.guete;
            if (k.guete !== 'nicht-auswertbar') { puls = k.puls; rmssd = k.rmssd; }
        } else puls = pulsAusWerten(teil, a.von, a.bis);
        const vorher = liste[i - 1];
        let wechsel = null, atmen = null;
        if (a.art === 'atmen') {
            const e = werteAtmenAus(teil, { beginn: a.von - ATMEN_RUHIG_MS, ende: a.bis });
            atmen = { gewertet: e.gewertet, unterschied: e.unterschied, ei: e.ei, zyklen: e.zyklen, vollstaendig: e.vollstaendig };
        } else if (vorher && vorher.art !== 'atmen' && vorher.bis >= a.von - 1000) {
            const e = werteStehtestAus(teil, { liegenAb: vorher.von, stehenAb: a.von, ende: a.bis });
            wechsel = { vorherPuls: e.liegen.puls, vorherS: Math.round(Math.min(LIEGE_FENSTER_MS, a.von - vorher.von) / 1000),
                minuten: e.minuten.map((m) => ({ minute: m.minute, puls: m.puls, aenderung: m.aenderung })) };
        }
        return { ...a, dauerS, puls, rmssd, guete, wechsel, atmen };
    });
    return { abschnitte, ausSchlagabstaenden: mitAbstaenden, ohneEnde, vollstaendig: liste.length === (test.schritte ?? []).length && liste.every((a) => a.vollstaendig) };
}

/** Prüft und säubert die Angaben zu einem eigenen Ablauf (auch beim Einlesen einer Sicherung); sonst null. */
export function saeubereAblauf(roh) {
    if (!roh || typeof roh !== 'object' || roh.art !== 'ablauf') return null;
    const schritte = saeubereSchritte(roh.schritte), zahl = (w) => (typeof w === 'number' && Number.isFinite(w) ? w : null);
    const beginn = zahl(roh.beginn);
    if (!schritte.length || beginn === null) return null;
    const wechsel = [];
    for (const w of Array.isArray(roh.wechsel) ? roh.wechsel.slice(0, schritte.length) : []) {
        if (zahl(w) === null || w < (wechsel.at(-1) ?? beginn) || w - beginn > 24 * 3600_000) break;
        wechsel.push(w);
    }
    const ende = zahl(roh.ende);
    return { art: 'ablauf', schritte, beginn, wechsel: wechsel.length ? wechsel : [beginn],
        ende: ende !== null && ende >= beginn && ende - beginn <= 24 * 3600_000 ? ende : null, abgebrochen: roh.abgebrochen === true };
}
