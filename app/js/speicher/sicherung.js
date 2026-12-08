// Sicherung der Ablage: alles in einen Code (kern/tausch.js) und aus einem Code zurück in die Ablage.
// Eingelesen wird nur, was fehlt: Aufzeichnungen, die es auf diesem Gerät schon gibt (gleiche Kennung), bleiben unberührt – bis auf
// EKG und Lage, wenn sie hier fehlen und in der Sicherung stehen (erst der Text-Code ohne EKG, dann die Datei mit allem).
// Ein fremder Code ist fremde Eingabe: Jeder Kopf wird Feld für Feld geprüft und zurechtgestutzt, Unbekanntes fällt weg.
import { packe, entpacke, alsText, ausText, istTextCode, SicherungsFehler, FORMAT_SICHERUNG } from '../kern/tausch.js';
import { FORMAT } from './lager.js';
import { saeubereTest } from '../kern/stehtest.js';
import { saeubereKurztest } from '../kern/kurztest.js';
import { saeubereRuhe } from '../kern/anspannung.js';
import { saeubereVerteilung } from '../kern/stunden.js';
import { saeubereAufrichten } from '../kern/aufrichten.js';
import { saeubereSchlaf } from '../kern/schlaf.js';
import { saeubereAblauf } from '../kern/ablauf.js';
import { saeubereMeditation } from '../kern/meditation.js';
import { saeubereSchlagworte } from '../kern/schlagworte.js';
import { saeubereSchlafphasen } from '../kern/schlafphasen.js';

const ARTEN = ['puls', 'lage', 'ekg'];
const STUECK_FELDER = {
    puls: { t: Float64Array, puls: Uint16Array, anzahl: Uint8Array, rr: Uint16Array },
    lage: { t: Float64Array, werte: Int16Array },
    ekg: { t: Float64Array, laenge: Uint16Array, schrittMs: Float32Array, luecke: Uint8Array, werte: Int16Array },
};

const text = (wert, laenge) => (typeof wert === 'string' ? wert.slice(0, laenge) : '');
const zahl = (wert) => (typeof wert === 'number' && Number.isFinite(wert) ? wert : null);
const zahlOderNull = (objekt, feld) => zahl(objekt?.[feld]);

const saeubereDatei = (roh) => (roh && typeof roh === 'object' ? {
    name: text(roh.name, 80), einheit: roh.einheit === 's' ? 's' : 'ms', einheitAus: ['kopf', 'fit'].includes(roh.einheitAus) ? roh.einheitAus : 'median',
    spalte: typeof roh.spalte === 'string' ? roh.spalte.slice(0, 80) : null, ausgelassen: Math.max(0, Math.round(zahl(roh.ausgelassen) ?? 0)),
    beginnAus: ['name', 'aenderung', 'eingabe', 'fit'].includes(roh.beginnAus) ? roh.beginnAus : 'eingabe',
} : null);

/** Prüft und säubert den Kopf einer Aufzeichnung aus einer Sicherung. Gibt null zurück, wenn er unbrauchbar ist. */
// Beginn und Ende müssen zusammenpassen: Ein Kopf mit Beginn 1970 (oder Ende 2100) ließ Einzelansicht und Bericht über Jahrzehnte
// laufen und die Seite hängen (Prüfung 08.12.2026 mit verfälschten Sicherungen). Das Ende wird darum auf Beginn … Beginn + 31 Tage
// begrenzt (wie rekorder.js schliesseAb) – nicht verworfen, damit ältere Sicherungen lesbar bleiben.
const LAENGSTENS_MS = 31 * 86_400_000;
export function saeubereKopf(roh) {
    if (!roh || typeof roh !== 'object' || typeof roh.id !== 'string' || !/^[\w-]{6,64}$/.test(roh.id) || zahl(roh.beginn) === null) return null;
    const z = roh.zusammenfassung && typeof roh.zusammenfassung === 'object' ? roh.zusammenfassung : null;
    return {
        id: roh.id, format: FORMAT,
        beginn: roh.beginn, ende: Math.max(roh.beginn, Math.min(zahl(roh.ende) ?? roh.beginn, roh.beginn + LAENGSTENS_MS)),      // nie vor dem Beginn, nie über 31 Tage
        status: 'fertig', unterbrochen: roh.unterbrochen === true || roh.status === 'laeuft',
        art: text(roh.art, 80), notiz: text(roh.notiz, 4000),
        schlagworte: saeubereSchlagworte(roh.schlagworte),
        marken: Array.isArray(roh.marken) ? roh.marken.filter((m) => m && zahl(m.t) !== null).slice(0, 5000).map((m) => ({
            id: text(m.id, 40) || 'm' + m.t.toString(36), t: m.t, text: text(m.text, 200), gesetzt: zahl(m.gesetzt) ?? m.t,
        })).sort((a, b) => a.t - b.t) : [],
        geraet: { name: text(roh.geraet?.name, 80), hersteller: text(roh.geraet?.hersteller, 80), modell: text(roh.geraet?.modell, 80), firmware: text(roh.geraet?.firmware, 40) },
        quelleArt: text(roh.quelleArt, 20), uebung: roh.uebung === true,
        hat: { abstaende: roh.hat?.abstaende === true, lage: roh.hat?.lage === true, ekg: roh.hat?.ekg === true },
        nachgeliefert: Array.isArray(roh.nachgeliefert) ? roh.nachgeliefert.filter((n) => n && zahl(n.von) !== null && zahl(n.bis) !== null && zahl(n.anzahl) !== null).slice(0, 2000).map((n) => ({ von: n.von, bis: n.bis, anzahl: n.anzahl })) : [],
        // nur bei fortgesetzten Aufzeichnungen vorhanden (speicher/rekorder.js setzeFort) – fehlt sonst, damit hin und zurück gleich bleibt
        ...(Array.isArray(roh.fortgesetzt) && roh.fortgesetzt.length ? { fortgesetzt: roh.fortgesetzt.filter((f) => f && zahl(f.um) !== null).slice(0, 200).map((f) => ({ um: f.um, vorher: zahl(f.vorher) })) } : {}),
        test: saeubereTest(roh.test) ?? saeubereKurztest(roh.test) ?? saeubereAblauf(roh.test),
        meditation: saeubereMeditation(roh.meditation),
        langzeit: zahl(roh.langzeit?.zielMs) !== null && roh.langzeit.zielMs > 0 ? { zielMs: Math.min(roh.langzeit.zielMs, 30 * 86_400_000), ...(roh.langzeit.nacht === true ? { nacht: true } : {}) } : null,
        ...(roh.datei ? { datei: saeubereDatei(roh.datei) } : {}),   // nur bei Aufzeichnungen aus der Datei einer anderen App
        ruhe: saeubereRuhe(roh.ruhe),          // abgeleitet; fehlt es oder passt es nicht, wird es aus den Rohdaten neu berechnet
        // ebenso abgeleitet; nur vorhanden, wenn schon berechnet – fehlt sonst, damit hin und zurück gleich bleibt
        ...(saeubereVerteilung(roh.verteilung) ? { verteilung: saeubereVerteilung(roh.verteilung) } : {}),
        ...(saeubereAufrichten(roh.aufrichten) ? { aufrichten: saeubereAufrichten(roh.aufrichten) } : {}),
        ...(saeubereSchlaf(roh.schlaf) ? { schlaf: saeubereSchlaf(roh.schlaf) } : {}),
        ...(saeubereSchlafphasen(roh.schlafphasen) ? { schlafphasen: saeubereSchlafphasen(roh.schlafphasen) } : {}),
        zusammenfassung: z ? {
            beginn: zahlOderNull(z, 'beginn'), ende: zahlOderNull(z, 'ende'), dauerS: zahlOderNull(z, 'dauerS') ?? 0, messzeitS: zahlOderNull(z, 'messzeitS') ?? 0,
            pulsMin: zahlOderNull(z, 'pulsMin'), pulsMax: zahlOderNull(z, 'pulsMax'), pulsMittel: zahlOderNull(z, 'pulsMittel'),
            schlaege: zahlOderNull(z, 'schlaege') ?? 0, stilleAnzahl: zahlOderNull(z, 'stilleAnzahl') ?? 0, stilleS: zahlOderNull(z, 'stilleS') ?? 0,
            mitAbstaenden: z.mitAbstaenden === true,
        } : null,
    };
}

function saeubereStueck(art, roh) {
    const felder = STUECK_FELDER[art];
    if (!roh || typeof roh !== 'object') return null;
    const stueck = {};
    for (const [feld, Art] of Object.entries(felder)) {
        if (!(roh[feld] instanceof Art)) return null;
        stueck[feld] = roh[feld];
    }
    // Die Reihen eines Stücks müssen zueinander passen – sonst liefe das Auspacken ins Leere.
    const n = stueck.t.length;
    if (art === 'puls' && (stueck.puls.length !== n || stueck.anzahl.length !== n || stueck.anzahl.reduce((s, a) => s + a, 0) !== stueck.rr.length)) return null;
    if (art === 'lage' && stueck.werte.length !== n * 4) return null;
    if (art === 'ekg' && (stueck.laenge.length !== n || stueck.schrittMs.length !== n || stueck.luecke.length !== n || stueck.laenge.reduce((s, a) => s + a, 0) !== stueck.werte.length)) return null;
    // Abstand der EKG-Werte: 1 bis 100 ms (10 bis 1000 Werte je Sekunde) – alles andere ist kein EKG und brächte das Zeichnen durcheinander.
    if (art === 'ekg' && stueck.schrittMs.some((s) => !(s >= 1 && s <= 100))) return null;
    if (stueck.t.some((t) => !Number.isFinite(t))) return null;
    return stueck;
}

/**
 * Alles (oder die genannten Aufzeichnungen) als Bytes einer Sicherung. Laufende Aufzeichnungen bleiben außen vor.
 * @param {object} lager
 * @param {{ids?:string[]|null, ohneEkg?:boolean, woerter?:object, jetzt?:number}} [o]
 * @returns {Promise<{bytes:Uint8Array, anzahl:number}>}
 */
export async function sichere(lager, { ids = null, ohneEkg = false, woerter = {}, einstellungen = null, jetzt = Date.now() } = {}) {
    const aufzeichnungen = [];
    for (const kopf of await lager.listeAufzeichnungen()) {
        if (kopf.status !== 'fertig' || (ids && !ids.includes(kopf.id))) continue;
        const stuecke = {};
        for (const art of ARTEN) stuecke[art] = art === 'ekg' && ohneEkg ? [] : await lager.liesStuecke(kopf.id, art);
        aufzeichnungen.push({ kopf: ohneEkg ? { ...kopf, hat: { ...kopf.hat, ekg: false } } : kopf, stuecke });
    }
    const bytes = await packe({ app: 'herzspur', format: FORMAT_SICHERUNG, erstellt: jetzt, woerter, ...(einstellungen ? { einstellungen } : {}), aufzeichnungen });
    return { bytes, anzahl: aufzeichnungen.length };
}

/**
 * Große Sicherungen in Teilen (Prüfung 08.12.2026): Über 600 MB ausgepackt lehnt das Einlesen eine Sicherung ab (kern/tausch.js – Schutz
 * vor Zip-Bomben und vor zu viel Arbeitsspeicher), mit durchgehendem EKG wären das gut drei Wochen. Darum wird ab TEIL_BYTES (geschätzt)
 * nach Zeit in mehrere Dateien geteilt; jede ist eine vollständige Sicherung ihrer Aufzeichnungen und lässt sich für sich einlesen.
 * Geschätzt aus Dauer und Inhalt (Bytes je Sekunde, wie kern/stuecke.js packt): Puls ~13, Lage ~16, EKG 130 Werte × 2 Bytes + Blockkopf.
 */
export const TEIL_BYTES = 200_000_000;
export const geschaetzteBytes = (kopf) => {
    const s = Math.max(0, kopf.zusammenfassung?.dauerS ?? ((kopf.ende ?? kopf.beginn) - kopf.beginn) / 1000);
    return Math.round(s * (15 + (kopf.hat?.lage ? 20 : 0) + (kopf.hat?.ekg ? 280 : 0))) + 2000;
};

/** Teile einer Sicherung: [{ids, von, bis, bytes}] nach Beginn geordnet – ein Teil, wenn alles unter die Grenze passt. */
export async function planeTeile(lager, { grenze = TEIL_BYTES } = {}) {
    const koepfe = (await lager.listeAufzeichnungen()).filter((k) => k.status === 'fertig').sort((a, b) => a.beginn - b.beginn);
    const teile = [];
    let teil = null;
    for (const k of koepfe) {
        const bytes = geschaetzteBytes(k), bis = k.ende ?? k.beginn;
        if (!teil || teil.bytes + bytes > grenze) teile.push((teil = { ids: [], von: k.beginn, bis, bytes: 0 }));
        teil.ids.push(k.id); teil.bytes += bytes; teil.bis = Math.max(teil.bis, bis);
    }
    return teile;
}

/**
 * Liest eine Sicherung ein (Bytes einer Datei oder Text-Code).
 * @returns {Promise<{neu:number, vorhanden:number, ergaenzt:number, unlesbar:number, woerter:object, einstellungen?:object}>}  einstellungen:
 *   roh aus der Sicherung (die Oberfläche säubert sie mit ui/einstellungen.js ausSicherung)  ergaenzt: vorhandene, zu denen EKG
 *   oder Lage dazukam. Scheitert das Schreiben (Speicher voll), trägt der Fehler .teil = was bis dahin eingelesen war.
 */
export async function liesEin(lager, eingabe) {
    let bytes = typeof eingabe === 'string' ? ausText(eingabe) : eingabe;
    if (typeof eingabe !== 'string' && istTextCode(bytes)) bytes = ausText(new TextDecoder().decode(bytes));
    const inhalt = await entpacke(bytes);
    if (!inhalt || inhalt.app !== 'herzspur' || !Array.isArray(inhalt.aufzeichnungen)) throw new SicherungsFehler('kein-code');

    let neu = 0, vorhanden = 0, ergaenzt = 0, unlesbar = 0;
    const woerter = { marken: liste(inhalt.woerter?.marken), arten: liste(inhalt.woerter?.arten), schlagworte: liste(inhalt.woerter?.schlagworte) };
    for (const eintrag of inhalt.aufzeichnungen) {
        const kopf = saeubereKopf(eintrag?.kopf);
        if (!kopf) { unlesbar++; continue; }
        const hier = await lager.liesAufzeichnung(kopf.id);
        if (hier) {
            vorhanden++;
            try { if (await ergaenze(lager, hier, kopf, eintrag)) ergaenzt++; }
            catch (fehler) { throw mitTeil(fehler, { neu, vorhanden, ergaenzt, unlesbar, woerter }); }
            continue;
        }
        const stuecke = {};
        let heil = true;
        for (const art of ARTEN) {
            const roh = Array.isArray(eintrag.stuecke?.[art]) ? eintrag.stuecke[art] : [];
            stuecke[art] = roh.map((s) => saeubereStueck(art, s));
            if (stuecke[art].includes(null)) heil = false;
        }
        if (!heil) { unlesbar++; continue; }
        // Erst die Stücke, dann der Kopf: bricht das Einlesen ab, bleibt keine Aufzeichnung ohne Daten sichtbar zurück – und was von ihr
        // schon geschrieben war, wird wieder entfernt (sonst läge es unsichtbar und unlöschbar in der Ablage, gerade wenn sie voll ist).
        try {
            for (const art of ARTEN) for (let nr = 0; nr < stuecke[art].length; nr++) await lager.schreibeStueck(kopf.id, art, nr, stuecke[art][nr]);
            await lager.neueAufzeichnung(kopf);
        } catch (fehler) {
            // Nur aufräumen, wenn es den Kopf nicht gibt – hat ein anderes Fenster dieselbe Sicherung eben eingelesen, bleibt sie.
            if (!(await lager.liesAufzeichnung(kopf.id).catch(() => null))) await lager.loescheAufzeichnung(kopf.id).catch(() => {});
            throw mitTeil(fehler, { neu, vorhanden, ergaenzt, unlesbar, woerter });
        }
        neu++;
    }
    return { neu, vorhanden, ergaenzt, unlesbar, woerter, ...(inhalt.einstellungen && typeof inhalt.einstellungen === 'object' ? { einstellungen: inhalt.einstellungen } : {}) };
}

// IndexedDB meldet manche Fehler als null (transaction.error) – dann ein eigener, damit .teil daran hängen kann.
const mitTeil = (fehler, teil) => { const f = fehler instanceof Error ? fehler : new Error(String(fehler?.name || fehler || 'ablage')); f.teil = teil; return f; };
const liste = (w) => (Array.isArray(w) ? w.filter((x) => typeof x === 'string').slice(0, 12).map((x) => x.slice(0, 200)) : []);

/**
 * EKG und Lage zu einer vorhandenen Aufzeichnung, wenn sie hier fehlen (hat.… nicht gesetzt) und in der Sicherung stehen. Puls und Kopf
 * bleiben, wie sie hier sind. Das Merkmal hat.… kommt erst nach allen Stücken – scheitert es vorher, versucht es das nächste Einlesen
 * noch einmal (gleiche Nummern, nichts doppelt).
 */
async function ergaenze(lager, hier, kopf, eintrag) {
    if (hier.status !== 'fertig') return false;              // eine laufende (fortgesetzte) Aufzeichnung schreibt selbst
    const dazu = {};
    for (const art of ['lage', 'ekg']) {
        if (hier.hat?.[art]) continue;
        const roh = Array.isArray(eintrag.stuecke?.[art]) ? eintrag.stuecke[art] : [];
        const stuecke = roh.map((s) => saeubereStueck(art, s));
        if (!stuecke.length || stuecke.includes(null)) continue;
        // Was hier ohne Merkmal liegt (Reste), ist unsichtbar – erst weg, dann vollständig aus der Sicherung; scheitert es, wieder weg.
        try {
            await lager.loescheStuecke(kopf.id, art);
            for (let nr = 0; nr < stuecke.length; nr++) await lager.schreibeStueck(kopf.id, art, nr, stuecke[nr]);
        } catch (fehler) { await lager.loescheStuecke(kopf.id, art).catch(() => {}); throw fehler; }
        // Merkmal gleich nach jeder Art (frisch gelesen – nichts zurücksetzen, was inzwischen dazukam): scheitert die nächste, ist diese sichtbar.
        const jetzt = await lager.liesAufzeichnung(kopf.id);
        await lager.aendereAufzeichnung(kopf.id, { hat: { ...(jetzt?.hat ?? hier.hat), [art]: true } });
        dazu[art] = true;
    }
    return Object.keys(dazu).length > 0;
}

export { alsText, SicherungsFehler };
