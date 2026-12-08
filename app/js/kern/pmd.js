// Polars eigener Messdaten-Dienst (PMD): EKG-Rohsignal und Beschleunigung des Polar H10.
// Das ist eine ZUSATZFÄHIGKEIT einzelner Geräte – der Kern der App kommt ohne sie aus (AGENTS.md, „Möglichst alle Sensoren“).
// Quellen: Polar BLE SDK (online_measurement.pdf, BlePMDClient.kt, PmdDataFrame.kt, PmdControlPointResponse.kt, PmdTimeStampUtils.kt),
// gegengeprüft an bleakheart und polar-h10-web – Fundstellen in research_notes/…/polar_h10_web_bluetooth.md, Abschnitt 4.
// Am Gerät noch nicht erprobt (wissenschaft.md, Abschnitt 9, Punkte 2, 4, 5).

export const PMD_DIENST = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_STEUERUNG = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_DATEN = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';

export const MESSART = Object.freeze({ EKG: 0, LAGE: 2 });

// Der H10 kennt für das EKG nur 130 Hz bei 14 Bit; für die Beschleunigung 25/50/100/200 Hz, 16 Bit, Bereich 2/4/8 g.
export const EKG_RATE = 130;
export const EKG_AUFLOESUNG = 14;
export const LAGE_RATEN = Object.freeze([25, 50, 100, 200]);
export const LAGE_BEREICHE = Object.freeze([2, 4, 8]);

// Zeitstempel der Datenblöcke zählen Nanosekunden ab 1.1.2000 UTC; die Uhr des H10 springt nach dem Abnehmen zurück und ist nicht
// lesbar. Für absolute Zeiten wird deshalb beim ersten Block an die Uhr des Handys angeglichen (siehe verteileZeiten).
export const NS_2000_BIS_1970 = 946684800000000000n;

const STATUS_TEXT = ['ok', 'unbekannter Befehl', 'unbekannte Messart', 'nicht unterstützt', 'falsche Länge', 'falscher Parameter',
    'läuft schon bzw. ist schon gestoppt', 'falsche Auflösung', 'falsche Abtastrate', 'falscher Bereich', 'Paketgröße passt nicht',
    'falsche Kanalzahl', 'falscher Zustand', 'Gerät lädt', 'Speicher voll'];

const u16 = (wert) => [wert & 0xff, (wert >> 8) & 0xff];

/** Antwort auf das einmalige Lesen des Steuer-Merkmals: welche Messarten kann das Gerät? */
export function leseFaehigkeiten(dv) {
    if (!dv || dv.byteLength < 2 || dv.getUint8(0) !== 0x0f) return { ekg: false, lage: false };
    const bits = dv.getUint8(1);
    return { ekg: (bits & 0x01) !== 0, lage: (bits & 0x04) !== 0 };
}

/** Startbefehl EKG: 02 00 | 00 01 82 00 (130 Hz) | 01 01 0E 00 (14 Bit). */
export function befehlStartEkg() {
    return Uint8Array.from([0x02, MESSART.EKG, 0x00, 0x01, ...u16(EKG_RATE), 0x01, 0x01, ...u16(EKG_AUFLOESUNG)]);
}

/** Startbefehl Beschleunigung: 02 02 | Abtastrate | 16 Bit | Bereich in g. */
export function befehlStartLage(rate = 25, bereich = 2) {
    if (!LAGE_RATEN.includes(rate)) throw new RangeError('Abtastrate muss 25, 50, 100 oder 200 sein');
    if (!LAGE_BEREICHE.includes(bereich)) throw new RangeError('Bereich muss 2, 4 oder 8 sein');
    return Uint8Array.from([0x02, MESSART.LAGE, 0x00, 0x01, ...u16(rate), 0x01, 0x01, ...u16(16), 0x02, 0x01, ...u16(bereich)]);
}

/** Stoppbefehl. Streams müssen vor dem Trennen immer gestoppt werden, sonst bleibt der H10 an, bis die Batterie leer ist. */
export function befehlStopp(messart) {
    return Uint8Array.from([0x03, messart]);
}

/** Nachricht des Steuer-Merkmals deuten: Antwort auf einen Befehl (erstes Byte F0) oder Meldung des Geräts. */
export function leseSteuerAntwort(dv) {
    if (!dv || dv.byteLength < 1) return null;
    if (dv.getUint8(0) !== 0xf0) {
        return { istAntwort: false, vomGeraetGestoppt: dv.getUint8(0) === 0x01 };
    }
    if (dv.byteLength < 4) return null;
    const status = dv.getUint8(3);
    return {
        istAntwort: true,
        befehl: dv.getUint8(1),
        messart: dv.getUint8(2) & 0x3f,
        status,
        ok: status === 0,
        statusText: STATUS_TEXT[status] ?? 'unbekannter Status ' + status,
    };
}

function vorzeichen24(dv, pos) {
    const wert = dv.getUint8(pos) | (dv.getUint8(pos + 1) << 8) | (dv.getUint8(pos + 2) << 16);
    return wert & 0x800000 ? wert - 0x1000000 : wert;
}

/**
 * Datenblock lesen. Kopf: [Messart][Zeitstempel 8 Byte, ns seit 2000, gehört zum LETZTEN Wert][Blockart], danach die Werte.
 * @returns {{messart:number, zeitNs:bigint, werte:(Int32Array|null), kanaele:number, grund?:string}|null}
 *   EKG: werte in Mikrovolt, 1 Kanal. Beschleunigung: werte als x,y,z hintereinander in Tausendstel g, 3 Kanäle.
 *   werte = null mit grund, wenn die Blockart nicht gelesen werden kann (gepackte Blöcke kommen beim H10 nicht vor).
 */
export function leseDatenblock(dv) {
    if (!dv || dv.byteLength < 10) return null;
    const messart = dv.getUint8(0) & 0x3f;
    const zeitNs = dv.getBigUint64(1, true);
    const art = dv.getUint8(9);
    const gepackt = (art & 0x80) !== 0;
    const blockart = art & 0x7f;
    const laenge = dv.byteLength - 10;
    const kopf = { messart, zeitNs };
    if (gepackt) return { ...kopf, werte: null, kanaele: 0, grund: 'gepackter Block' };

    if (messart === MESSART.EKG) {
        if (blockart !== 0 || laenge === 0 || laenge % 3 !== 0) return { ...kopf, werte: null, kanaele: 1, grund: 'unerwartete Blockart ' + blockart };
        const werte = new Int32Array(laenge / 3);
        for (let i = 0; i < werte.length; i++) werte[i] = vorzeichen24(dv, 10 + i * 3);
        return { ...kopf, werte, kanaele: 1 };
    }

    if (messart === MESSART.LAGE) {
        const bytes = blockart === 0 ? 1 : blockart === 1 ? 2 : blockart === 2 ? 3 : 0;
        if (!bytes || laenge === 0 || laenge % (bytes * 3) !== 0) return { ...kopf, werte: null, kanaele: 3, grund: 'unerwartete Blockart ' + blockart };
        const werte = new Int32Array(laenge / bytes);
        for (let i = 0; i < werte.length; i++) {
            const pos = 10 + i * bytes;
            werte[i] = bytes === 1 ? dv.getInt8(pos) : bytes === 2 ? dv.getInt16(pos, true) : vorzeichen24(dv, pos);
        }
        return { ...kopf, werte, kanaele: 3 };
    }

    return { ...kopf, werte: null, kanaele: 0, grund: 'unbekannte Messart ' + messart };
}

/**
 * Zeitpunkte der einzelnen Werte eines Blocks. Die Abtastrate des H10 weicht um bis zu 2 % ab, deshalb wird zwischen den
 * Zeitstempeln aufeinanderfolgender Blöcke verteilt statt mit der Nennrate gerechnet (wie Polars PmdTimeStampUtils).
 * @param {bigint|null} vorigerNs Zeitstempel des vorigen Blocks (null beim ersten)
 * @param {bigint} blockNs Zeitstempel dieses Blocks (letzter Wert)
 * @param {number} anzahl Werte je Kanal in diesem Block
 * @param {number} nennrate Abtastrate in Hz, nur für den ersten Block gebraucht
 * @returns {{schrittNs:number, ersterNs:bigint, luecke:boolean}} luecke = zwischen den Blöcken fehlt etwas (Schritt weicht über 25 % von der Nennrate ab)
 */
export function verteileZeiten(vorigerNs, blockNs, anzahl, nennrate) {
    const nennSchritt = 1e9 / nennrate;
    if (vorigerNs === null || vorigerNs === undefined || blockNs <= vorigerNs) {
        return { schrittNs: nennSchritt, ersterNs: blockNs - BigInt(Math.round(nennSchritt * (anzahl - 1))), luecke: vorigerNs != null };
    }
    const schrittNs = Number(blockNs - vorigerNs) / anzahl;
    const luecke = Math.abs(schrittNs - nennSchritt) / nennSchritt > 0.25;
    if (luecke) return { schrittNs: nennSchritt, ersterNs: blockNs - BigInt(Math.round(nennSchritt * (anzahl - 1))), luecke };
    return { schrittNs, ersterNs: vorigerNs + BigInt(Math.round(schrittNs)), luecke };
}

/**
 * Ordnet einen Datenblock zeitlich ein: Uhr des Gurts → Uhr des Handys, und führt den Zustand des Stroms weiter. Gemeinsam für den
 * Empfang (geraet/bluetooth.js) und das Nachtragen geretteter Blöcke (speicher/gerettet.js), damit beide gleich rechnen.
 * Die Uhr des Gurts ist nicht lesbar und springt zurück: beim ersten Block (und nach einer Lücke) an die Handy-Uhr angleichen.
 * Nach einer Lücke bleibt der Versatz aber stehen, wenn die Uhr des Gurts vorwärts lief und der Block damit nicht in der Zukunft
 * läge: Nach einer Bildschirm-Pause kommen alte Blöcke im Stoß an – ihre Ankunft sagt dann nichts über ihre Zeit.
 * @param {{vorigerNs:bigint|null, versatzNs:bigint|null}} strom  wird fortgeschrieben
 * @param {{zeitNs:bigint, werte:Int32Array, kanaele:number}} block  aus leseDatenblock
 * @param {number} ankunftMs  wann der Block am Handy ankam (ms seit 1970)
 * @param {number} nennrate  Abtastrate in Hz
 * @returns {{t:number, werte:Int32Array, schrittMs:number, luecke:boolean}}  t = Zeit des ersten Werts in ms seit 1970
 */
export function ordneBlockEin(strom, block, ankunftMs, nennrate) {
    const zeiten = verteileZeiten(strom.vorigerNs, block.zeitNs, block.werte.length / block.kanaele, nennrate);
    const jetztNs = BigInt(Math.round(ankunftMs)) * 1_000_000n;
    if (strom.versatzNs === null || strom.versatzNs === undefined) strom.versatzNs = jetztNs - block.zeitNs;
    else if (zeiten.luecke && (block.zeitNs <= strom.vorigerNs || block.zeitNs + strom.versatzNs > jetztNs + 1_000_000_000n)) strom.versatzNs = jetztNs - block.zeitNs;
    strom.vorigerNs = block.zeitNs;
    return { t: Number((zeiten.ersterNs + strom.versatzNs) / 1_000_000n), werte: block.werte, schrittMs: zeiten.schrittNs / 1e6, luecke: zeiten.luecke };
}
