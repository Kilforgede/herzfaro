// Prüft den FIT-Leser (kern/fit.js) mit künstlich gebauten Dateien nach der Formatbeschreibung von Garmin:
// Kopf, Definitionen, Daten, verkürzte Zeitstempel, große/kleine Byte-Reihenfolge, Prüfsumme, aneinandergehängte Dateien.
import test from 'node:test';
import assert from 'node:assert/strict';
import { liesFit, istFit, fitCrc, FIT_EPOCH_MS } from '../app/js/kern/fit.js';
import { liesFremddatei } from '../app/js/kern/fremddatei.js';

const U8 = 0x02, U16 = 0x84, U32 = 0x86;

/** Baut eine FIT-Datei aus Datensätzen (Byte-Listen). */
function fitDatei(datensaetze, { kopfGroesse = 14 } = {}) {
    const daten = datensaetze.flat();
    const kopf = [kopfGroesse, 0x20, 0x08, 0x08, ...u32(daten.length, true), 0x2e, 0x46, 0x49, 0x54];
    if (kopfGroesse === 14) kopf.push(0, 0);
    const ohne = Uint8Array.from([...kopf, ...daten]);
    const crc = fitCrc(ohne);
    return Uint8Array.from([...ohne, crc & 0xff, crc >> 8]);
}
const u16 = (v, klein) => (klein ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
const u32 = (v, klein) => { const b = [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]; return klein ? b : b.reverse(); };
/** Definition: lokale Nummer, globale Nummer, Felder [nr, groesse, basis] */
const definition = (lokal, global, felder, klein = true) => [0x40 | lokal, 0, klein ? 0 : 1, ...u16(global, klein), felder.length, ...felder.flat()];
const fitZeit = (ms) => Math.round((ms - FIT_EPOCH_MS) / 1000);

const BEGINN = Date.UTC(2026, 11, 1, 22, 15, 0);

test('FIT: Kennung, Prüfsumme nach Beschreibung', () => {
    const d = fitDatei([]);
    assert.ok(istFit(d));
    assert.ok(!istFit(new TextEncoder().encode('800\n810\n820\n830\n840\n850\n')));
    // Bekannter Wert: CRC-16 (Polynom 0xA001, wie in der Beschreibung) über „123456789“ ist 0xBB3D.
    assert.equal(fitCrc(new TextEncoder().encode('123456789')), 0xbb3d);
});

test('FIT: hrv-Nachrichten mit Sitzungsbeginn, ungültige Werte werden gezählt', () => {
    const abstaende = Array.from({ length: 40 }, (_, i) => 800 + (i % 5) * 10);
    const hrv = [];
    for (let i = 0; i < abstaende.length; i += 5) {
        const stueck = abstaende.slice(i, i + 5);
        hrv.push([0x01, ...stueck.flatMap((w) => u16(w, true))]);
    }
    const datei = fitDatei([
        definition(0, 0, [[4, 4, U32]]), [0x00, ...u32(fitZeit(BEGINN) - 60, true)],              // file_id time_created
        definition(1, 78, [[0, 10, U16]]),                                                           // hrv: 5 × uint16
        ...hrv,
        [0x01, ...u16(812, true), ...u16(0xffff, true), ...u16(0xffff, true), ...u16(0xffff, true), ...u16(0xffff, true)],
        definition(2, 18, [[253, 4, U32], [2, 4, U32]]), [0x02, ...u32(fitZeit(BEGINN) + 600, true), ...u32(fitZeit(BEGINN), true)],
    ]);
    const r = liesFit(datei);
    assert.equal(r.nachricht, 'hrv');
    assert.deepEqual(r.abstaendeMs, [...abstaende, 812]);
    assert.equal(r.ausgelassen, 4);
    assert.equal(r.beginn, BEGINN);
    assert.equal(r.beginnAus, 'sitzung');
});

test('FIT: große Byte-Reihenfolge, verkürzte Zeitstempel und Datei-Zeit als Rückfall', () => {
    const abstaende = Array.from({ length: 12 }, (_, i) => 950 + i);
    const datei = fitDatei([
        definition(0, 0, [[4, 4, U32]], false), [0x00, ...u32(fitZeit(BEGINN), false)],
        definition(3, 20, [[253, 4, U32], [3, 1, U8]]), [0x03, ...u32(fitZeit(BEGINN) + 5, true), 70],
        definition(1, 20, [[3, 1, U8]]),
        [0x80 | (1 << 5) | ((fitZeit(BEGINN) + 7) & 0x1f), 71],                                       // verkürzter Zeitstempel
        definition(2, 78, [[0, 24, U16]], false), [0x02, ...abstaende.flatMap((w) => u16(w, false))],
    ]);
    const r = liesFit(datei);
    assert.deepEqual(r.abstaendeMs, abstaende);
    assert.equal(r.beginnAus, 'zeitstempel');                // erster Zeitstempel einer record-Nachricht vor der Datei-Zeit
    assert.equal(r.beginn, BEGINN + 5000);
});

test('FIT: beat_intervals mit Zeitstempel und Millisekunden; Entwicklerfelder werden übersprungen', () => {
    const abstaende = Array.from({ length: 15 }, () => 1000);
    const datei = fitDatei([
        // Definition mit Entwicklerfeld (Bit 5): ein Feld mit 3 Byte, das übersprungen werden muss
        [0x40 | 0x20 | 4, 0, 0, ...u16(290, true), 3, 253, 4, U32, 0, 2, U16, 1, 30, U16, 1, 0, 3, 0],
        [0x04, ...u32(fitZeit(BEGINN), true), ...u16(250, true), ...abstaende.flatMap((w) => u16(w, true)), 9, 9, 9],
    ]);
    const r = liesFit(datei);
    assert.equal(r.nachricht, 'beat_intervals');
    assert.deepEqual(r.abstaendeMs, abstaende);
    assert.equal(r.beginn, BEGINN + 250);
});

test('FIT: aneinandergehängte Dateien werden beide gelesen', () => {
    const teil = (start) => fitDatei([definition(0, 78, [[0, 20, U16]]), [0x00, ...Array.from({ length: 10 }, (_, i) => u16(start + i, true)).flat()]]);
    const a = teil(700), b = teil(900);
    const r = liesFit(Uint8Array.from([...a, ...b]));
    assert.equal(r.abstaendeMs.length, 20);
    assert.equal(r.abstaendeMs[10], 900);
    assert.equal(r.beginn, null);
});

test('FIT: beschädigte und leere Dateien werden mit Grund abgelehnt', () => {
    const gut = fitDatei([definition(0, 78, [[0, 20, U16]]), [0x00, ...Array.from({ length: 10 }, () => u16(800, true)).flat()]]);
    const kaputt = gut.slice(); kaputt[20] ^= 0xff;
    assert.throws(() => liesFit(kaputt), (f) => f.art === 'fit-beschaedigt');
    assert.throws(() => liesFit(gut.slice(0, gut.length - 5)), (f) => f.art === 'fit-beschaedigt');
    const ohne = fitDatei([definition(0, 0, [[4, 4, U32]]), [0x00, ...u32(fitZeit(BEGINN), true)]]);
    assert.throws(() => liesFit(ohne), (f) => f.art === 'fit-ohne-abstaende');
    // Daten ohne vorherige Definition
    assert.throws(() => liesFit(fitDatei([[0x00, 1, 2]])), (f) => f.art === 'fit-beschaedigt');
});

test('FIT über liesFremddatei: gleiche Prüfungen wie bei Textdateien, Werte über 60 s ausgelassen', () => {
    const werte = [...Array.from({ length: 11 }, () => 820), 65000];
    const datei = fitDatei([definition(0, 78, [[0, werte.length * 2, U16]]), [0x00, ...werte.flatMap((w) => u16(w, true))]]);
    const r = liesFremddatei(datei);
    assert.equal(r.format, 'fit');
    assert.equal(r.einheitAus, 'fit');
    assert.equal(r.abstaendeMs.length, 11);
    assert.equal(r.ausgelassen, 1);
    assert.equal(r.dauerMs, 11 * 820);
    const wenig = fitDatei([definition(0, 78, [[0, 6, U16]]), [0x00, ...[800, 800, 800].flatMap((w) => u16(w, true))]]);
    assert.throws(() => liesFremddatei(wenig), (f) => f.art === 'zu-wenige');
    // Text geht weiter denselben Weg
    const text = liesFremddatei(new TextEncoder().encode(Array.from({ length: 12 }, () => '0.8').join('\n')));
    assert.equal(text.format, 'text');
    assert.equal(text.einheit, 's');
});
