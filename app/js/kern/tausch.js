// Sicherung: Aufzeichnungen verlustfrei in einen Code packen und wieder auspacken – als Datei oder als Text zum Kopieren.
// Zweck ist allein Sichern und Gerätewechsel; Ärzte und KI arbeiten mit dem Bericht, nicht hiermit.
//
// Aufbau (Formatnummer 1), vor dem Verdichten:
//   4 Byte  Kennung „HSPR“
//   1 Byte  Formatnummer
//   4 Byte  Länge des Verzeichnisses (uint32, little endian)
//   n Byte  Verzeichnis als JSON (UTF-8): der Inhalt, wobei jede Zahlenreihe durch { "$reihe": Nummer } ersetzt ist,
//           dazu "reihen": [{ art, laenge }] in Reihenfolge der Nummern
//   …       die Zahlenreihen hintereinander, roh (little endian)
// Das Ganze wird mit gzip verdichtet. Der Text-Code ist „HERZSPUR1:“ + Base64 derselben Bytes + „!“ als Schlusszeichen; Leerzeichen
// und Umbrüche darin sind egal, Text davor und dahinter auch (das Schlusszeichen trennt den Code von einem Gruß dahinter). Ältere Formatnummern bleiben lesbar (AGENTS.md); eine neuere als die eigene wird mit klarer Meldung abgelehnt.

export const FORMAT_SICHERUNG = 1;
const KENNUNG = [0x48, 0x53, 0x50, 0x52];                // „HSPR“
const TEXT_VORSATZ = 'HERZSPUR1:', TEXT_SCHLUSS = '!';
const REIHEN = { Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array };
const HOECHSTENS_BYTES = 600 * 1024 * 1024;              // ausgepackt; schützt vor „Zip-Bomben“ beim Einlesen fremder Codes

/** Fehler beim Einlesen mit einer Art, zu der die Oberfläche einen Text hat. */
export class SicherungsFehler extends Error {
    constructor(art, mehr = '') { super(art + (mehr ? ': ' + mehr : '')); this.name = 'SicherungsFehler'; this.art = art; }
}

async function durchStrom(bytes, strom) {
    const schreiber = strom.writable.getWriter();
    schreiber.write(bytes).catch(() => {}); schreiber.close().catch(() => {});
    const teile = [];
    let gesamt = 0;
    const leser = strom.readable.getReader();
    for (;;) {
        const { done, value } = await leser.read();
        if (done) break;
        gesamt += value.length;
        if (gesamt > HOECHSTENS_BYTES) { leser.cancel().catch(() => {}); throw new SicherungsFehler('zu-gross'); }
        teile.push(value);
    }
    const aus = new Uint8Array(gesamt);
    let pos = 0;
    for (const teil of teile) { aus.set(teil, pos); pos += teil.length; }
    return aus;
}

/**
 * Packt einen Inhalt (verschachtelte Objekte, Listen, Zahlen, Texte, Wahrheitswerte, null und Zahlenreihen) in Bytes.
 * @returns {Promise<Uint8Array>}
 */
export async function packe(inhalt) {
    const reihen = [];
    const ersetze = (wert) => {
        if (ArrayBuffer.isView(wert)) {
            const art = wert.constructor.name;
            if (!REIHEN[art]) throw new Error('Zahlenreihe dieser Art kann nicht gesichert werden: ' + art);
            reihen.push(wert);
            return { $reihe: reihen.length - 1 };
        }
        if (Array.isArray(wert)) return wert.map(ersetze);
        if (wert && typeof wert === 'object') return Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, ersetze(v)]));
        return wert;
    };
    const verzeichnis = new TextEncoder().encode(JSON.stringify({
        inhalt: ersetze(inhalt),
        reihen: reihen.map((r) => ({ art: r.constructor.name, laenge: r.length })),
    }));
    const roh = new Uint8Array(9 + verzeichnis.length + reihen.reduce((s, r) => s + r.byteLength, 0));
    roh.set(KENNUNG, 0);
    roh[4] = FORMAT_SICHERUNG;
    new DataView(roh.buffer).setUint32(5, verzeichnis.length, true);
    roh.set(verzeichnis, 9);
    let pos = 9 + verzeichnis.length;
    for (const r of reihen) { roh.set(new Uint8Array(r.buffer, r.byteOffset, r.byteLength), pos); pos += r.byteLength; }
    return durchStrom(roh, new CompressionStream('gzip'));
}

/** Packt Bytes einer Sicherung wieder aus. Wirft SicherungsFehler mit art: 'kein-code' | 'beschaedigt' | 'zu-neu' | 'zu-gross'. */
export async function entpacke(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 20 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new SicherungsFehler('kein-code');
    let roh;
    try { roh = await durchStrom(bytes, new DecompressionStream('gzip')); }
    catch (fehler) { if (fehler instanceof SicherungsFehler) throw fehler; throw new SicherungsFehler('beschaedigt'); }
    if (roh.length < 9 || KENNUNG.some((b, i) => roh[i] !== b)) throw new SicherungsFehler('kein-code');
    if (roh[4] > FORMAT_SICHERUNG) throw new SicherungsFehler('zu-neu', String(roh[4]));
    const laenge = new DataView(roh.buffer, roh.byteOffset).getUint32(5, true);
    if (9 + laenge > roh.length) throw new SicherungsFehler('beschaedigt');
    let verzeichnis;
    try { verzeichnis = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(roh.subarray(9, 9 + laenge))); }
    catch { throw new SicherungsFehler('beschaedigt'); }
    if (!verzeichnis || !Array.isArray(verzeichnis.reihen)) throw new SicherungsFehler('beschaedigt');

    let pos = 9 + laenge;
    const reihen = verzeichnis.reihen.map(({ art, laenge: anzahl }) => {
        const Art = REIHEN[art];
        if (!Art || !Number.isInteger(anzahl) || anzahl < 0) throw new SicherungsFehler('beschaedigt');
        const groesse = anzahl * Art.BYTES_PER_ELEMENT;
        if (pos + groesse > roh.length) throw new SicherungsFehler('beschaedigt');
        const reihe = new Art(roh.buffer.slice(roh.byteOffset + pos, roh.byteOffset + pos + groesse));     // Kopie: richtig ausgerichtet
        pos += groesse;
        return reihe;
    });
    const setzeEin = (wert) => {
        if (Array.isArray(wert)) return wert.map(setzeEin);
        if (wert && typeof wert === 'object') {
            if ('$reihe' in wert) { const r = reihen[wert.$reihe]; if (!r) throw new SicherungsFehler('beschaedigt'); return r; }
            return Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, setzeEin(v)]));
        }
        return wert;
    };
    return setzeEin(verzeichnis.inhalt);
}

/** Bytes → Text-Code zum Kopieren. */
export function alsText(bytes) {
    let binaer = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binaer += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return TEXT_VORSATZ + btoa(binaer) + TEXT_SCHLUSS;
}

/** Text-Code → Bytes. Leerzeichen, Umbrüche und Text um den Code herum (z. B. aus einer Nachricht) stören nicht. */
export function ausText(text) {
    const kompakt = String(text ?? '').replace(/\s+/g, '');
    const start = kompakt.indexOf(TEXT_VORSATZ);
    if (start < 0) throw new SicherungsFehler(/HERZSPUR\d+:/.test(kompakt) ? 'zu-neu' : 'kein-code');
    // Bis zum Schlusszeichen; fehlt es (abgeschnitten kopiert), so weit die Zeichen passen – die Prüfsumme deckt den Rest auf.
    const code = /^[A-Za-z0-9+/]*={0,2}/.exec(kompakt.slice(start + TEXT_VORSATZ.length).split(TEXT_SCHLUSS)[0])[0];
    let binaer;
    try { binaer = atob(code); } catch { throw new SicherungsFehler('beschaedigt'); }
    const bytes = new Uint8Array(binaer.length);
    for (let i = 0; i < binaer.length; i++) bytes[i] = binaer.charCodeAt(i);
    return bytes;
}

/** Ist das der Anfang eines Text-Codes? (Dateien dürfen auch den Text-Code enthalten.) */
// Eine Datei mit dem Text-Code – auch mit Text davor (z. B. eine gespeicherte Nachricht „Hier meine Sicherung: HERZSPUR1:…“). Die
// Datei-Sicherung beginnt mit den gzip-Bytes 1f 8b und ist nie Text.
export const istTextCode = (bytes) => bytes.length > 12 && !(bytes[0] === 0x1f && bytes[1] === 0x8b)
    && new TextDecoder().decode(bytes.subarray(0, 64 * 1024)).includes('HERZSPUR');
