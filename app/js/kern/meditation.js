// Geführte Meditation: Messprotokoll der Aufzeichnung – Puls und Schwankung von Schlag zu Schlag am Anfang, am Ende und Minute
// für Minute. Zahlen mit Verfahren, ohne Einordnung: Ob und wie sich etwas verändert hat, liest der Mensch selbst ab.
// Wie gerechnet wird: je Fenster der Puls aus dem mittleren Schlagabstand und RMSSD (kennzahlen.js; stark abweichende Abstände
// gehen nicht ein, ein Fenster mit 10 % oder mehr solcher Abstände oder mit weniger als 80 % Abdeckung ist „nicht auswertbar“).
// „Anfang“ und „Ende“ sind die ersten und die letzten 2 Minuten (2 Minuten genügen für RMSSD: wissenschaft.md, Abschnitt 4).
import { bildeSchlaege } from './schlagreihe.js';
import { klassifiziere, zeitfenster } from './kennzahlen.js';

export const MEDITATIONEN = Object.freeze(['atem', 'koerper', 'astralreise', 'universum']);
const HOECHSTENS_MS = 6 * 3600_000;      // länger dauert keine Meditation – schützt vor unsinnigen Angaben aus einer eingelesenen Sicherung
export const RAND_MS = 120_000;

/**
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten
 * @param {{von:number, bis:number}} zeit  Beginn und Ende der Meditation (ms seit 1970)
 * @returns {{dauerS:number, anfang:{puls:number|null, rmssd:number|null}|null, ende:{puls:number|null, rmssd:number|null}|null,
 *            minuten:Array<{minute:number, puls:number|null, rmssd:number|null}>, ausSchlagabstaenden:boolean}}
 */
export function werteMeditationAus(nachrichten, { von, bis }) {
    const schlaege = bildeSchlaege(nachrichten), klasse = klassifiziere(schlaege.rrMs, schlaege.nachLuecke), mitAbstaenden = schlaege.t.length > 0;
    const fenster = (a, b) => {
        if (mitAbstaenden) {
            const k = zeitfenster(schlaege, klasse, a, b), gut = k.guete !== 'nicht-auswertbar';
            return { puls: gut ? k.puls : null, rmssd: gut ? k.rmssd : null };
        }
        // Gurt ohne Schlagabstände: Mittel seiner Pulswerte, keine Schwankung.
        let summe = 0, anzahl = 0;
        for (const n of nachrichten) if (n.t > a && n.t <= b && n.puls > 0) { summe += n.puls; anzahl++; }
        return { puls: anzahl >= (b - a) / 1000 * 0.8 ? summe / anzahl : null, rmssd: null };
    };
    const dauer = Math.max(0, bis - von), minuten = [];
    for (let m = 1; von + m * 60_000 <= bis + 500 && m <= HOECHSTENS_MS / 60_000; m++) minuten.push({ minute: m, ...fenster(von + (m - 1) * 60_000, von + m * 60_000) });
    const mitRand = dauer >= 2 * RAND_MS;
    return { dauerS: Math.round(dauer / 1000), anfang: mitRand ? fenster(von, von + RAND_MS) : null, ende: mitRand ? fenster(bis - RAND_MS, bis) : null, minuten, ausSchlagabstaenden: mitAbstaenden };
}

/** Prüft und säubert die Angaben zu einer Meditation (auch beim Einlesen einer Sicherung). */
export function saeubereMeditation(roh) {
    if (!roh || typeof roh !== 'object' || !MEDITATIONEN.includes(roh.art)) return null;
    const zahl = (w) => (typeof w === 'number' && Number.isFinite(w) ? w : null);
    if (zahl(roh.beginn) === null) return null;
    const ende = zahl(roh.ende);
    return { art: roh.art, beginn: roh.beginn, ende: ende !== null && ende >= roh.beginn && ende - roh.beginn <= HOECHSTENS_MS ? ende : null, vollstaendig: roh.vollstaendig === true };
}
