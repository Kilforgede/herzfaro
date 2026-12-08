// Zwei kurze geführte Messungen (Entscheidungen des Nutzers vom 07.12.2026) – Messprotokolle als Zahlen mit Verfahren, ohne Normwerte
// und ohne Einordnung. Fundstellen: tools/notes/wissenschaft.md, Abschnitt 3 („Tiefes Atmen am Wortlaut“) und Abschnitt 4
// („Eigener üblicher Bereich“).
//
// „Ruhemessung“ – für Geräte ohne Lagesensor, damit die Anzeige „Anspannung“ auch dort eigene Ruhe-Werte bekommt: Die Person wählt
//   liegend oder sitzend und bleibt still. Wie bei den Ruhe-Fenstern mit Lagesensor (kern/anspannung.js): erst 90 s einschwingen,
//   dann 2 Minuten messen (Krejčí 2018, Laborde 2017; Muñoz 2015). Die Haltung stammt hier aus der Angabe der Person, nicht vom Sensor.
// „Tiefes Atmen“ – 1 Minute ruhig, dann 6 Atemzüge zu je 5 s ein und 5 s aus nach dem Takt der App (Novak 2011; Hansen 2024).
//   Je 10-s-Zyklus der längste und der kürzeste Schlagabstand im ganzen Zyklus (nicht streng nach Ein- und Ausatmen getrennt, weil
//   keine Quelle die Verzögerung zwischen Atmung und Puls festlegt – eigene Festlegung). Ausgewiesen werden beide Fassungen:
//   Pulsunterschied (Schläge je Minute, Mittel über die Zyklen – Novak) und Verhältnis E:I (Mittel der längsten ÷ Mittel der kürzesten
//   Abstände – Hansen). Ein Zyklus mit Lücke oder stark abweichendem Abstand zählt nicht (eigene Festlegung); genannt wird, wie viele zählen.
import { bildeSchlaege } from './schlagreihe.js';
import { klassifiziere, zeitfenster, KLASSE } from './kennzahlen.js';
import { EINSCHWING_MS, FENSTER_MS } from './anspannung.js';

export const RUHE_GESAMT_MS = EINSCHWING_MS + FENSTER_MS;           // 3:30
export const ATMEN_RUHIG_MS = 60_000, ZYKLUS_MS = 10_000, ZYKLEN = 6, EIN_MS = 5_000;
export const ATMEN_GESAMT_MS = ATMEN_RUHIG_MS + ZYKLEN * ZYKLUS_MS;  // 2:00
const MINDEST_SCHLAEGE_JE_ZYKLUS = 3;
export const HALTUNGEN = Object.freeze(['liegend', 'sitzend']);

// Puls als Mittel der Pulswerte des Geräts – für Gurte ohne Schlagabstände.
export function pulsAusWerten(nachrichten, a, b) {
    let summe = 0, anzahl = 0;
    for (const n of nachrichten) if (n.t > a && n.t <= b && n.puls > 0) { summe += n.puls; anzahl++; }
    return anzahl > 0 && anzahl >= ((b - a) / 1000) * 0.8 ? summe / anzahl : null;
}

/**
 * Messprotokoll der Ruhemessung.
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten
 * @param {{beginn:number, ende:number|null}} test
 * @returns {{vollstaendig:boolean, von:number, bis:number, puls:number|null, rmssd:number|null, guete:string|null, ausgenommen:number, abstaende:number, ausSchlagabstaenden:boolean}}
 */
export function werteRuheAus(nachrichten, test) {
    const von = test.beginn + EINSCHWING_MS, bis = von + FENSTER_MS;
    // ohne Ende (Absturz, Neuladen): bis zur letzten Nachricht – wie bei werteAblaufAus und werteStehtestAus
    const vollstaendig = (test.ende ?? nachrichten.at(-1)?.t ?? 0) >= bis - 500;
    const schlaege = bildeSchlaege(nachrichten), mitAbstaenden = schlaege.t.length > 0;
    if (!mitAbstaenden) return { vollstaendig, von, bis, puls: vollstaendig ? pulsAusWerten(nachrichten, von, bis) : null, rmssd: null, guete: null, ausgenommen: 0, abstaende: 0, ausSchlagabstaenden: false };
    const k = zeitfenster(schlaege, klassifiziere(schlaege.rrMs, schlaege.nachLuecke), von, bis), gut = vollstaendig && k.guete !== 'nicht-auswertbar';
    return { vollstaendig, von, bis, puls: gut ? k.puls : null, rmssd: gut ? k.rmssd : null, guete: vollstaendig ? k.guete : null, ausgenommen: k.ausgenommen, abstaende: k.anzahl, ausSchlagabstaenden: true };
}

/**
 * Messprotokoll „Tiefes Atmen“.
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten
 * @param {{beginn:number, ende:number|null}} test
 * @returns {{ruhePuls:number|null, zyklen:Array<{nr:number, gewertet:boolean, laengsterMs:number|null, kuerzesterMs:number|null, unterschied:number|null}>,
 *            gewertet:number, unterschied:number|null, ei:number|null, ausSchlagabstaenden:boolean, vollstaendig:boolean}}
 */
export function werteAtmenAus(nachrichten, test) {
    const atmenAb = test.beginn + ATMEN_RUHIG_MS, ende = test.ende ?? nachrichten.at(-1)?.t ?? 0;
    const schlaege = bildeSchlaege(nachrichten), mitAbstaenden = schlaege.t.length > 0;
    const klasse = mitAbstaenden ? klassifiziere(schlaege.rrMs, schlaege.nachLuecke) : null;
    let ruhePuls = null;
    if (mitAbstaenden) { const k = zeitfenster(schlaege, klasse, test.beginn, atmenAb); ruhePuls = k.guete !== 'nicht-auswertbar' ? k.puls : null; }
    else ruhePuls = pulsAusWerten(nachrichten, test.beginn, atmenAb);
    const zyklen = [];
    for (let nr = 1; nr <= ZYKLEN; nr++) {
        const a = atmenAb + (nr - 1) * ZYKLUS_MS, b = a + ZYKLUS_MS;
        const z = { nr, gewertet: false, laengsterMs: null, kuerzesterMs: null, unterschied: null };
        zyklen.push(z);
        if (!mitAbstaenden || ende < b - 500) continue;
        let laengster = -Infinity, kuerzester = Infinity, anzahl = 0, sauber = true;
        for (let i = 0; i < schlaege.t.length; i++) {
            if (schlaege.t[i] <= a || schlaege.t[i] > b) continue;
            if (klasse[i] !== KLASSE.gut || schlaege.nachLuecke[i]) { sauber = false; break; }
            anzahl++; laengster = Math.max(laengster, schlaege.rrMs[i]); kuerzester = Math.min(kuerzester, schlaege.rrMs[i]);
        }
        if (!sauber || anzahl < MINDEST_SCHLAEGE_JE_ZYKLUS) continue;
        Object.assign(z, { gewertet: true, laengsterMs: laengster, kuerzesterMs: kuerzester, unterschied: 60_000 / kuerzester - 60_000 / laengster });
    }
    const gute = zyklen.filter((z) => z.gewertet), mittel = (werte) => werte.reduce((s, w) => s + w, 0) / werte.length;
    return {
        ruhePuls, zyklen, gewertet: gute.length,
        unterschied: gute.length ? mittel(gute.map((z) => z.unterschied)) : null,
        ei: gute.length ? mittel(gute.map((z) => z.laengsterMs)) / mittel(gute.map((z) => z.kuerzesterMs)) : null,
        ausSchlagabstaenden: mitAbstaenden, vollstaendig: ende >= atmenAb + ZYKLEN * ZYKLUS_MS - 500,
    };
}

/** Prüft und säubert die Angaben zu einer kurzen geführten Messung (auch beim Einlesen einer Sicherung); sonst null. */
export function saeubereKurztest(roh) {
    if (!roh || typeof roh !== 'object' || (roh.art !== 'ruhe' && roh.art !== 'atmen')) return null;
    const zahl = (w) => (typeof w === 'number' && Number.isFinite(w) ? w : null);
    if (zahl(roh.beginn) === null) return null;
    const ende = zahl(roh.ende);
    return {
        art: roh.art, haltung: HALTUNGEN.includes(roh.haltung) ? roh.haltung : 'sitzend', beginn: roh.beginn,
        ende: ende !== null && ende >= roh.beginn && ende - roh.beginn <= 3600_000 ? ende : null, abgebrochen: roh.abgebrochen === true,
    };
}
