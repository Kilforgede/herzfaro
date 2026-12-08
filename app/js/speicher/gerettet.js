// Werte nachtragen, die die Android-App gesichert hatte, als die Seite sie nicht mehr abholen konnte.
// Hintergrund (Gerätetest 08.12.2026): Bei ausgeschaltetem Bildschirm friert Android die Seite nach etwa 5 Minuten ein; die Werte des
// Gurts warten dann in der App (MainActivity), bis die Seite wieder läuft. Beendet Android die App vorher (lange Nacht, Speicher knapp),
// wären sie verloren – deshalb schreibt die App sie zusätzlich in eine Datei auf dem Gerät und reicht sie beim nächsten Start herein.
// Hier kommen sie in die Aufzeichnung, die dabei lief – BEVOR schliesseOffeneAb sie als unterbrochen abschließt (dann stimmt das Ende).
//
// Nachgetragen werden nur Puls und Schlagabstände (genormter Herzfrequenz-Dienst). EKG und Lage des Polar-Zusatzes brauchen den
// Zustand der laufenden Verbindung zum Einordnen ihrer Zeitstempel (geraet/bluetooth.js) und bleiben in diesem Fall weg.
import { leseHerzfrequenzMessung } from '../kern/hr-messung.js';
import { packePuls } from '../kern/stuecke.js';
import { liesNachrichten } from './rekorder.js';

const PULS_MERKMAL = '00002a37-0000-1000-8000-00805f9b34fb';

function ausBase64(text) {
    const roh = atob(text ?? '');
    const bytes = new Uint8Array(roh.length);
    for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
    return bytes;
}

/** Aus den Ereignissen der App die Puls-Nachrichten: { t, puls, rr }, nach Zeit geordnet. Unlesbares fällt still weg. */
export function pulsAusEreignissen(ereignisse) {
    const aus = [];
    for (const e of Array.isArray(ereignisse) ? ereignisse : []) {
        if (e?.art !== 'wert' || String(e.merkmal).toLowerCase() !== PULS_MERKMAL || !Number.isFinite(e.t)) continue;
        let m = null;
        try { const bytes = ausBase64(e.wert); m = leseHerzfrequenzMessung(new DataView(bytes.buffer)); } catch { continue; }
        if (m) aus.push({ t: e.t, puls: m.puls, rr: m.rr });
    }
    return aus.sort((a, b) => a.t - b.t);
}

/**
 * Trägt die geretteten Puls-Nachrichten in die laufenden Aufzeichnungen ein: jede Nachricht in die jüngste, die zu ihrer Zeit schon
 * lief, und nur, was nach dem bereits Gesicherten liegt (nichts doppelt). Werte ohne laufende Aufzeichnung gehören nirgends hin.
 * @returns {Promise<{anzahl:number, von:number|null, bis:number|null}>}
 */
export async function trageGeretteteNach(lager, ereignisse) {
    const puls = pulsAusEreignissen(ereignisse);
    const ergebnis = { anzahl: 0, von: null, bis: null };
    if (!puls.length) return ergebnis;
    const laufend = (await lager.listeAufzeichnungen()).filter((k) => k.status === 'laeuft').sort((a, b) => b.beginn - a.beginn);
    for (const kopf of laufend) {
        const vorhanden = await liesNachrichten(lager, kopf.id);
        const ab = Math.max(kopf.beginn, vorhanden.at(-1)?.t ?? -Infinity);
        // Neuere Aufzeichnungen haben ihre Nachrichten schon genommen (Schleife von der jüngsten an).
        const dazu = puls.filter((n) => n.t > ab && !n.genommen);
        if (!dazu.length) continue;
        for (const n of dazu) n.genommen = true;
        const nachrichten = dazu.map(({ t, puls: p, rr }) => ({ t, puls: p, rr }));
        await lager.schreibeStueck(kopf.id, 'puls', await lager.naechsteNummer(kopf.id, 'puls'), packePuls(nachrichten));
        if (nachrichten.some((n) => n.rr.length) && !kopf.hat?.abstaende) await lager.aendereAufzeichnung(kopf.id, { hat: { ...kopf.hat, abstaende: true } });
        ergebnis.anzahl += nachrichten.length;
        ergebnis.von = Math.min(ergebnis.von ?? Infinity, nachrichten[0].t);
        ergebnis.bis = Math.max(ergebnis.bis ?? -Infinity, nachrichten.at(-1).t);
    }
    return ergebnis;
}
