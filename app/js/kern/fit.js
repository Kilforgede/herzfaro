// Schlagabstände aus Garmin-FIT-Dateien lesen (Uhren und Gurte von Garmin und anderen, die FIT schreiben).
// Eigener, kleiner Leser nach der veröffentlichten Formatbeschreibung – nur so viel, wie für Schlagabstände nötig ist.
// Fundstellen (wissenschaft.md, Abschnitt 1 „Datei-Import“):
//   – Aufbau (Kopf, Datensatz-Kopf, Definitionen, Basistypen, Prüfsumme): Garmin, „FIT Protocol“, developer.garmin.com/fit/protocol
//   – Nachrichten und Felder: Garmin FIT JavaScript SDK, src/profile.js (Profil 21.223.0):
//       hrv (78):            Feld 0 time – uint16, Liste, Faktor 1000, Einheit s  → Rohwert = Millisekunden
//       beat_intervals (290): Feld 253 timestamp, Feld 0 timestamp_ms, Feld 1 time – uint16, Liste, Einheit ms
//       file_id (0): Feld 4 time_created; session (18): Feld 2 start_time; record (20): Feld 253 timestamp
//   – Zeit-Nullpunkt: FIT_EPOCH_MS = 631065600000 (SDK, src/utils.js), also 31.12.1989 00:00 UTC
// Rohdaten zuerst: Die Abstände werden nicht bereinigt; ungültige Einträge (0xFFFF) werden übergangen und gezählt.

export const FIT_EPOCH_MS = 631_065_600_000;
const NACHRICHT = { FILE_ID: 0, SESSION: 18, RECORD: 20, HRV: 78, BEAT_INTERVALS: 290 };
const TIMESTAMP = 253;
const BASIS_GROESSE = { 0x00: 1, 0x01: 1, 0x02: 1, 0x83: 2, 0x84: 2, 0x85: 4, 0x86: 4, 0x07: 1, 0x88: 4, 0x89: 8, 0x0a: 1, 0x8b: 2, 0x8c: 4, 0x0d: 1, 0x8e: 8, 0x8f: 8, 0x90: 8 };

class FitFehler extends Error { constructor(art) { super(art); this.art = art; } }

/** Ist das eine FIT-Datei? (Kennung „.FIT“ an Byte 8–11) */
export function istFit(bytes) {
    return bytes.length >= 12 && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54;
}

/** Prüfsumme nach der Formatbeschreibung (CRC-16, Tabelle mit 16 Einträgen, je Halbbyte). */
export function fitCrc(bytes, anfang = 0, ende = bytes.length, crc = 0) {
    const t = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
    for (let i = anfang; i < ende; i++) {
        const b = bytes[i];
        let tmp = t[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ t[b & 0xf];
        tmp = t[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ t[(b >> 4) & 0xf];
    }
    return crc;
}

/**
 * Liest die Schlagabstände einer FIT-Datei (auch mehrere aneinandergehängte).
 * @param {Uint8Array} bytes
 * @returns {{abstaendeMs:number[], nachricht:'hrv'|'beat_intervals', beginn:number|null, beginnAus:'sitzung'|'zeitstempel'|'datei'|null, ausgelassen:number}}
 * @throws Fehler mit .art: 'fit-beschaedigt' | 'fit-ohne-abstaende'
 */
export function liesFit(bytes) {
    const funde = { hrv: [], beat: [], ausgelassenHrv: 0, ausgelassenBeat: 0, sitzung: null, ersterStempel: null, erstellt: null, beatBeginn: null };
    let pos = 0;
    while (pos + 12 <= bytes.length && istFit(bytes.subarray(pos))) {
        const kopf = bytes[pos];
        const dv = new DataView(bytes.buffer, bytes.byteOffset + pos);
        if (kopf < 12) throw new FitFehler('fit-beschaedigt');
        const groesse = dv.getUint32(4, true);
        const ende = pos + kopf + groesse;
        if (ende + 2 > bytes.length) throw new FitFehler('fit-beschaedigt');
        if (fitCrc(bytes, pos, ende) !== (bytes[ende] | (bytes[ende + 1] << 8))) throw new FitFehler('fit-beschaedigt');
        liesDatensaetze(bytes, pos + kopf, ende, funde);
        pos = ende + 2;
    }
    if (pos === 0) throw new FitFehler('fit-beschaedigt');

    // Die Nachricht mit mehr Abständen gilt; beide zugleich kommen kaum vor.
    const mitBeat = funde.beat.length > funde.hrv.length;
    const abstaendeMs = mitBeat ? funde.beat : funde.hrv;
    if (!abstaendeMs.length) throw new FitFehler('fit-ohne-abstaende');
    let beginn = null, beginnAus = null;
    if (mitBeat && funde.beatBeginn !== null) { beginn = funde.beatBeginn; beginnAus = 'zeitstempel'; }
    else if (funde.sitzung !== null) { beginn = funde.sitzung; beginnAus = 'sitzung'; }
    else if (funde.ersterStempel !== null) { beginn = funde.ersterStempel; beginnAus = 'zeitstempel'; }
    else if (funde.erstellt !== null) { beginn = funde.erstellt; beginnAus = 'datei'; }
    return { abstaendeMs, nachricht: mitBeat ? 'beat_intervals' : 'hrv', beginn, beginnAus, ausgelassen: mitBeat ? funde.ausgelassenBeat : funde.ausgelassenHrv };
}

const zeitAusFit = (sekunden) => (sekunden >= 0x10000000 && sekunden !== 0xffffffff ? FIT_EPOCH_MS + sekunden * 1000 : null);   // darunter: Gerätezeit seit Einschalten

function liesDatensaetze(bytes, pos, ende, funde) {
    const definitionen = new Map();
    let letzterStempel = null;                 // für Datensätze mit verkürztem Zeitstempel im Kopf
    while (pos < ende) {
        const h = bytes[pos++];
        if ((h & 0x80) === 0 && (h & 0x40)) {
            // Definition: reserviert, Architektur, globale Nummer, Felder (je 3 Byte), ggf. Entwickler-Felder
            if (pos + 5 > ende) throw new FitFehler('fit-beschaedigt');
            const klein = bytes[pos + 1] === 0;
            const nummer = klein ? bytes[pos + 2] | (bytes[pos + 3] << 8) : (bytes[pos + 2] << 8) | bytes[pos + 3];
            const anzahl = bytes[pos + 4];
            pos += 5;
            const felder = [];
            for (let i = 0; i < anzahl; i++, pos += 3) felder.push({ nr: bytes[pos], groesse: bytes[pos + 1], basis: bytes[pos + 2] });
            let entwickler = 0;
            if (h & 0x20) {
                const n = bytes[pos++];
                for (let i = 0; i < n; i++, pos += 3) entwickler += bytes[pos + 1];
            }
            if (pos > ende) throw new FitFehler('fit-beschaedigt');
            definitionen.set(h & 0x0f, { nummer, klein, felder, entwickler });
            continue;
        }
        const verkuerzt = (h & 0x80) !== 0;
        const lokal = verkuerzt ? (h >> 5) & 0x03 : h & 0x0f;
        const def = definitionen.get(lokal);
        if (!def) throw new FitFehler('fit-beschaedigt');
        if (verkuerzt && letzterStempel !== null) {
            const versatz = h & 0x1f;
            letzterStempel = (letzterStempel & ~0x1f) + versatz + (versatz >= (letzterStempel & 0x1f) ? 0 : 0x20);
        }
        const werte = {};
        for (const f of def.felder) {
            if (pos + f.groesse > ende) throw new FitFehler('fit-beschaedigt');
            werte[f.nr] = { pos, ...f };
            pos += f.groesse;
        }
        pos += def.entwickler;
        verarbeite(bytes, def, werte, funde, (s) => { letzterStempel = s; }, verkuerzt ? letzterStempel : null);
    }
}

function zahlen(bytes, feld, klein) {
    const g = BASIS_GROESSE[feld.basis] ?? 1;
    const dv = new DataView(bytes.buffer, bytes.byteOffset + feld.pos, feld.groesse);
    const liste = [];
    for (let i = 0; i + g <= feld.groesse; i += g) liste.push(g === 1 ? dv.getUint8(i) : g === 2 ? dv.getUint16(i, klein) : dv.getUint32(i, klein));
    return { liste, ungueltig: g === 1 ? 0xff : g === 2 ? 0xffff : 0xffffffff };
}

function verarbeite(bytes, def, werte, funde, merkeStempel, stempelAusKopf) {
    const eins = (nr) => { const f = werte[nr]; if (!f) return null; const { liste, ungueltig } = zahlen(bytes, f, def.klein); return liste.length && liste[0] !== ungueltig ? liste[0] : null; };
    let stempel = eins(TIMESTAMP);
    if (stempel !== null) merkeStempel(stempel); else stempel = stempelAusKopf;
    const zeit = stempel !== null ? zeitAusFit(stempel) : null;

    if (def.nummer === NACHRICHT.FILE_ID) {
        const erstellt = eins(4);
        if (erstellt !== null && funde.erstellt === null) funde.erstellt = zeitAusFit(erstellt);
    } else if (def.nummer === NACHRICHT.SESSION) {
        const start = eins(2);
        if (start !== null && funde.sitzung === null) funde.sitzung = zeitAusFit(start);
    } else if (def.nummer === NACHRICHT.HRV && werte[0]) {
        const { liste, ungueltig } = zahlen(bytes, werte[0], def.klein);
        for (const w of liste) { if (w === ungueltig || w === 0) funde.ausgelassenHrv++; else funde.hrv.push(w); }
    } else if (def.nummer === NACHRICHT.BEAT_INTERVALS && werte[1]) {
        const { liste, ungueltig } = zahlen(bytes, werte[1], def.klein);
        if (funde.beatBeginn === null && zeit !== null) funde.beatBeginn = zeit + (eins(0) ?? 0);
        for (const w of liste) { if (w === ungueltig || w === 0) funde.ausgelassenBeat++; else funde.beat.push(w); }
    }
    if (zeit !== null && funde.ersterStempel === null && def.nummer === NACHRICHT.RECORD) funde.ersterStempel = zeit;
}
