// Stundenübersicht einer langen Aufzeichnung (Langzeit-Aufzeichnung): je Uhrstunde niedrigster, mittlerer und höchster Puls aus den
// Pulswerten des Gurts, die Messzeit und – wenn der Lagesensor lief – wie lange die Person lag und wie lange sie aufrecht war.
// Dazu dieselben Werte für Tag (6–22 Uhr) und Nacht (22–6 Uhr). Reine Beschreibung, keine Schwelle, keine Einordnung.
// Grundlage: Berichte von Langzeit-EKGs nennen den Puls über den Tag; die Empfehlung ISHNE-HRS 2017 (wissenschaft.md) stellt
// den Abgleich mit den Beschwerden des Patienten in den Mittelpunkt – der steht im Bericht bei den Marken.
import { haltungAus } from './lage.js';

export const STUNDEN_AB_MS = 2 * 3600_000;      // ab dieser Dauer steht die Stundenübersicht im Bericht
const STUNDE = 3600_000, LAGE_HOECHSTENS_MS = 5000, PULS_HOECHSTENS_MS = 3000, PULS_ERSTER_MS = 1000;
// Beginn der Uhrstunde – aus den Minuten gerechnet, damit die doppelte Stunde der Zeitumstellung im Herbst zwei Zeilen bekommt.
const stundeVon = (t) => { const d = new Date(t); return t - d.getMinutes() * 60_000 - d.getSeconds() * 1000 - d.getMilliseconds(); };
const leer = () => ({ summe: 0, anzahl: 0, messMs: 0, min: Infinity, max: -Infinity, liegendMs: 0, aufrechtMs: 0 });
const fertig = (von, e, mitLage) => ({ von, pulsMin: e.anzahl ? e.min : null, pulsMittel: e.anzahl ? e.summe / e.anzahl : null, pulsMax: e.anzahl ? e.max : null,
    messzeitS: Math.round(e.messMs / 1000), liegendS: mitLage ? Math.round(e.liegendMs / 1000) : null, aufrechtS: mitLage ? Math.round(e.aufrechtMs / 1000) : null });

/**
 * @param {Array<{t:number, puls:number}>} nachrichten  Messzeit = Zeit zwischen aufeinanderfolgenden Nachrichten mit Pulswert (höchstens 3 s je
 *        Nachricht – darüber ist es eine Lücke); so stimmt sie auch für Geräte, die nicht jede Sekunde senden
 * @param {Array<{t:number, x:number, y:number, z:number}>} [lage]  Einträge des Lagesensors
 * @returns {{stunden:Array, tag:object, nacht:object}}  stunden nach Zeit geordnet; tag = 6–22 Uhr, nacht = 22–6 Uhr (Ortszeit)
 */
export function stundenUebersicht(nachrichten, lage = []) {
    const stunden = new Map(), tag = leer(), nacht = leer(), mitLage = lage.length > 0;
    const fuer = (t) => { const von = stundeVon(t); if (!stunden.has(von)) stunden.set(von, leer()); return stunden.get(von); };
    const halb = (t) => { const h = new Date(t).getHours(); return h >= 6 && h < 22 ? tag : nacht; };
    let vorige = null;
    for (const n of nachrichten) {
        if (!(n.puls > 0)) { vorige = null; continue; }
        const abstand = vorige === null ? PULS_ERSTER_MS : n.t - vorige, mess = abstand > 0 && abstand <= PULS_HOECHSTENS_MS ? abstand : PULS_ERSTER_MS;
        vorige = n.t;
        for (const e of [fuer(n.t), halb(n.t)]) { e.summe += n.puls; e.anzahl++; e.messMs += mess; e.min = Math.min(e.min, n.puls); e.max = Math.max(e.max, n.puls); }
    }
    for (let i = 1; i < lage.length; i++) {
        const dauer = Math.min(LAGE_HOECHSTENS_MS, lage[i].t - lage[i - 1].t), h = haltungAus(lage[i].x, lage[i].y, lage[i].z).haltung;
        if (!h || !(dauer > 0)) continue;
        for (const e of [fuer(lage[i].t), halb(lage[i].t)]) e[h === 'aufrecht' ? 'aufrechtMs' : 'liegendMs'] += dauer;
    }
    return { stunden: [...stunden.entries()].sort(([a], [b]) => a - b).map(([von, e]) => ({ ...fertig(von, e, mitLage), bis: von + STUNDE })), tag: fertig(null, tag, mitLage), nacht: fertig(null, nacht, mitLage) };
}

/** Der längste Schlagabstand, den der Gurt gemeldet hat – nicht über eine Funklücke hinweg. null, wenn es keine Abstände gibt. */
export function laengsterAbstand(reihe, von = -Infinity, bis = Infinity) {
    let bester = null;
    for (let i = 0; i < reihe.t.length; i++) {
        if (reihe.nachLuecke?.[i] || reihe.t[i] < von || reihe.t[i] > bis) continue;
        if (!bester || reihe.rrMs[i] > bester.rrMs) bester = { rrMs: reihe.rrMs[i], t: reihe.t[i] };
    }
    return bester;
}
