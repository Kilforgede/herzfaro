// Werte nachtragen, die die Android-App gesichert hatte, als die Seite sie nicht mehr abholen konnte.
// Hintergrund (Gerätetest 08.12.2026): Bei ausgeschaltetem Bildschirm friert Android die Seite nach etwa 5 Minuten ein; die Werte des
// Gurts warten dann in der App (MainActivity), bis die Seite wieder läuft. Beendet Android die App vorher (lange Nacht, Speicher knapp)
// oder ist der Akku leer, wären sie verloren – deshalb schreibt die App sie zusätzlich in eine Datei auf dem Gerät (WarteDatei.java)
// und reicht sie beim nächsten Start herein. Hier kommen sie in die Aufzeichnung, die dabei lief – BEVOR schliesseOffeneAb sie als
// unterbrochen abschließt (dann stimmt das Ende).
//
// Puls und Schlagabstände (genormter Dienst) tragen ihre Ankunftszeit. EKG und Lage (Polar-Zusatz) haben eine eigene Uhr im Gurt; sie
// werden mit derselben Regel wie beim Empfang auf die Handy-Uhr umgerechnet (kern/pmd.js ordneBlockEin), angeglichen an die
// Ankunftszeit des ersten geretteten Blocks.
import { leseHerzfrequenzMessung } from '../kern/hr-messung.js';
import { leseDatenblock, ordneBlockEin, MESSART, EKG_RATE } from '../kern/pmd.js';
import { packePuls, packeEkg, packeLage, entpackePuls, entpackeEkg, entpackeLage } from '../kern/stuecke.js';

const PULS_MERKMAL = '00002a37-0000-1000-8000-00805f9b34fb';
const PMD_DATEN = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';
const LAGE_RATE = 25;                         // so startet die App den Lagesensor (app.js starteLage(25))
const JE_STUECK = { puls: 1200, ekg: 600, lage: 1200 };   // geschrieben in Stücken dieser Größe (wie beim Aufnehmen, nur größer)

function ausBase64(text) {
    const roh = atob(text ?? '');
    const bytes = new Uint8Array(roh.length);
    for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
    return bytes;
}

/** Leerer Stand für ordneEin: gelesene Nachrichten und Blöcke, dazu der Zustand von EKG- und Lage-Strom. */
export function neuerStand() {
    return { puls: [], ekg: [], lage: [], strom: { [MESSART.EKG]: { vorigerNs: null, versatzNs: null }, [MESSART.LAGE]: { vorigerNs: null, versatzNs: null } } };
}

/**
 * Liest Ereignisse der App (in Ankunftsreihenfolge) in den Stand ein – auch portionsweise: der Zustand der Ströme läuft weiter.
 * Unlesbares und anderes (Abriss, Akku) fällt still weg.
 */
export function ordneEin(stand, ereignisse) {
    for (const e of Array.isArray(ereignisse) ? ereignisse : []) {
        if (e?.art !== 'wert' || !Number.isFinite(e.t)) continue;
        const merkmal = String(e.merkmal).toLowerCase();
        let dv;
        try { const bytes = ausBase64(e.wert); dv = new DataView(bytes.buffer); } catch { continue; }
        if (merkmal === PULS_MERKMAL) {
            const m = leseHerzfrequenzMessung(dv);
            if (m) stand.puls.push({ t: e.t, puls: m.puls, rr: m.rr });
        } else if (merkmal === PMD_DATEN) {
            let block = null;
            try { block = leseDatenblock(dv); } catch { block = null; }
            if (!block?.werte || !(block.messart in stand.strom)) continue;
            const ekg = block.messart === MESSART.EKG;
            (ekg ? stand.ekg : stand.lage).push(ordneBlockEin(stand.strom[block.messart], block, e.t, ekg ? EKG_RATE : LAGE_RATE));
        }
    }
    return stand;
}

/** Nur die Puls-Nachrichten aus einer Liste von Ereignissen (nach Zeit geordnet). */
export function pulsAusEreignissen(ereignisse) {
    return ordneEin(neuerStand(), ereignisse).puls.sort((a, b) => a.t - b.t);
}

/**
 * Trägt das Gerettete in die laufenden Aufzeichnungen ein: jede Nachricht und jeden Block in die jüngste, die zu seiner Zeit schon lief,
 * und je Art nur, was nach dem zuletzt gesicherten Stück dieser Art liegt – die App bietet auch kurz zuvor Abgeholtes noch einmal an
 * (WarteDatei.RUECKBLICK), doppelt wird nichts. Was ohne laufende Aufzeichnung ankam, gehört nirgends hin.
 * @param {Array|function():Array} quelle  Liste der Ereignisse – oder eine Funktion, die Portionen liefert ([] = fertig)
 * @param {{etappe?:number, fortschritt?:function, verwerfen?:function():boolean, gesichert?:function}} [optionen]  verwerfen: ohne laufende
 *   Aufzeichnung alles ungelesen wegwerfen (true = erledigt) statt abzuholen; gesichert: wird gerufen, wenn alles in der Ablage steht –
 *   erst dann löscht die App ihre Dateien (scheitert oder endet die Seite vorher, kommt beim nächsten Start alles noch einmal)
 * @returns {Promise<{anzahl:number, ekg:number, lage:number, von:number|null, bis:number|null}>}  anzahl = Puls-Nachrichten
 */
export async function trageGeretteteNach(lager, quelle, { etappe = ETAPPE, fortschritt = null, verwerfen = null, gesichert = null } = {}) {
    const stand = neuerStand();
    const ergebnis = { anzahl: 0, ekg: 0, lage: 0, von: null, bis: null };
    const menge = () => stand.puls.length + stand.ekg.length + stand.lage.length;
    // Lief keine Aufzeichnung, gehört nichts irgendwohin: nur leeren (die App löscht ihre Datei, wenn alles abgeholt ist), nicht auswerten –
    // am Handy kostet das Auswerten rund eine Sekunde je Stunde mit EKG (gemessen am Zweithandy, WebView 83).
    let laufend = (await lager.listeAufzeichnungen()).filter((k) => k.status === 'laeuft').sort((a, b) => b.beginn - a.beginn);
    if (!laufend.length) {
        if (verwerfen?.()) return ergebnis;
        if (typeof quelle === 'function') for (let i = 0; i < 100_000; i++) { const portion = quelle(); if (!portion?.length) break; }
        gesichert?.();
        return ergebnis;
    }
    // In Etappen schreiben: nach 48 Stunden mit EKG wären es über 300 000 Blöcke – nicht alle auf einmal im Speicher der Seite.
    // Die Ereignisse kommen in Ankunftsreihenfolge; jede Etappe nimmt je Art nur, was nach dem zuletzt Geschriebenen liegt.
    const schreibe = async () => {
        if (!menge()) return;
        await schreibeEtappe(lager, stand, laufend, ergebnis);
        fortschritt?.(ergebnis);
        stand.puls = []; stand.ekg = []; stand.lage = [];          // der Zustand der Ströme (stand.strom) läuft weiter
    };
    if (typeof quelle === 'function') {
        for (let i = 0; i < 100_000; i++) { const portion = quelle(); if (!portion?.length) break; ordneEin(stand, portion); if (menge() >= etappe) await schreibe(); }
    } else ordneEin(stand, quelle);
    await schreibe();
    gesichert?.();
    return ergebnis;
}

const ETAPPE = 20_000;

async function schreibeEtappe(lager, stand, laufend, ergebnis) {
    for (const art of ['puls', 'ekg', 'lage']) stand[art].sort((a, b) => a.t - b.t);
    for (const [nr, kopf] of laufend.entries()) {
        const bisNaechste = nr > 0 ? laufend[nr - 1].beginn : Infinity;
        const hat = { ...kopf.hat };
        for (const [art, packe, entpacke] of [['puls', packePuls, entpackePuls], ['ekg', packeEkg, entpackeEkg], ['lage', packeLage, entpackeLage]]) {
            // Bis wohin diese Art schon gesichert ist: Ende des letzten Stücks (bei EKG das Ende des letzten Blocks).
            const letztes = await lager.liesLetztesStueck(kopf.id, art);
            const zuletzt = letztes ? entpacke(letztes).at(-1) : null;
            const gesichert = !zuletzt ? -Infinity : art === 'ekg' ? zuletzt.t + (zuletzt.werte.length - 1) * zuletzt.schrittMs : zuletzt.t;
            const ab = Math.max(kopf.beginn, gesichert);
            // Neuere Aufzeichnungen haben das Ihre schon genommen (Schleife von der jüngsten an) – und was nach dem Beginn der nächsten
            // liegt, gehört dieser nicht, auch wenn die nächste es schon gesichert hatte (dann wurde es dort nicht genommen).
            const dazu = stand[art].filter((x) => x.t > ab && x.t < bisNaechste && !x.genommen);
            if (!dazu.length) continue;
            for (const x of dazu) x.genommen = true;
            const rein = dazu.map(({ genommen, ...x }) => x);
            for (let i = 0; i < rein.length; i += JE_STUECK[art]) {
                await lager.schreibeStueck(kopf.id, art, await lager.naechsteNummer(kopf.id, art), packe(rein.slice(i, i + JE_STUECK[art])));
            }
            if (art === 'puls') {
                if (rein.some((n) => n.rr.length)) hat.abstaende = true;
                ergebnis.anzahl += rein.length;
                ergebnis.von = Math.min(ergebnis.von ?? Infinity, rein[0].t);
                ergebnis.bis = Math.max(ergebnis.bis ?? -Infinity, rein.at(-1).t);
            } else {
                hat[art] = true;
                ergebnis[art] += rein.length;
            }
        }
        if (JSON.stringify(hat) !== JSON.stringify(kopf.hat ?? {})) { await lager.aendereAufzeichnung(kopf.id, { hat }); kopf.hat = hat; }
    }
}
