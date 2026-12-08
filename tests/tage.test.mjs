// Prüft die Übersicht über Tage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tagesUebersicht, tagesSaeulen } from '../app/js/kern/tage.js';
import { packeRuhe } from '../app/js/kern/anspannung.js';

const um = (tag, stunde, minute = 0) => new Date(2026, 5, tag, stunde, minute).getTime();
const kopf = (beginn, { dauerS = 600, min = 60, max = 90, marken = 0, ruhe = [], status = 'fertig' } = {}) =>
    ({ status, beginn, marken: Array.from({ length: marken }, (_, i) => ({ t: beginn + i })), zusammenfassung: { dauerS, pulsMin: min, pulsMax: max }, ruhe: packeRuhe(ruhe) });

test('Tage: je Tag Dauer, Pulsspanne, Marken und mittlere Schwankung in Ruhe je Haltung – neuester Tag zuerst', () => {
    const tage = tagesUebersicht([
        kopf(um(10, 9), { dauerS: 1200, min: 58, max: 110, marken: 2, ruhe: [{ t: um(10, 9, 5), ln: Math.log(30), haltung: 'aufrecht' }, { t: um(10, 9, 8), ln: Math.log(50), haltung: 'aufrecht' }, { t: um(10, 9, 12), ln: Math.log(40), haltung: 'aufrecht' }] }),
        kopf(um(10, 20), { dauerS: 300, min: 52, max: 80, ruhe: [{ t: um(10, 20, 3), ln: Math.log(60), haltung: 'liegend' }] }),
        kopf(um(12, 8), { marken: 1 }),
        kopf(um(12, 10), { status: 'laeuft' }),
    ]);
    assert.deepEqual(tage.map((t) => t.tag), ['2026-06-12', '2026-06-10']);
    const zehn = tage[1];
    assert.deepEqual([zehn.aufzeichnungen, zehn.dauerS, zehn.pulsMin, zehn.pulsMax, zehn.marken], [2, 1500, 52, 110, 2]);
    assert.ok(Math.abs(zehn.ruhe.aufrecht.rmssd - 40) < 0.1 && zehn.ruhe.aufrecht.fenster === 3);
    assert.ok(Math.abs(zehn.ruhe.liegend.rmssd - 60) < 0.1);
    assert.equal(zehn.mittag, um(10, 12));
    assert.deepEqual([tage[0].aufzeichnungen, tage[0].ruhe.aufrecht, tage[0].ruhe.liegend], [1, null, null]);
});

test('Tage: ein Ruhe-Fenster nach Mitternacht zählt zum neuen Tag, die Aufzeichnung zum Tag ihres Beginns; ohne Werte bleibt alles leer', () => {
    const tage = tagesUebersicht([kopf(um(10, 23), { dauerS: 7200, ruhe: [{ t: um(10, 23, 30), ln: 4, haltung: 'liegend' }, { t: um(11, 0, 30), ln: 4.2, haltung: 'liegend' }] })]);
    assert.deepEqual(tage.map((t) => [t.tag, t.aufzeichnungen, t.ruhe.liegend?.fenster ?? 0]), [['2026-06-11', 0, 1], ['2026-06-10', 1, 1]]);
    assert.deepEqual(tagesUebersicht([]), []);
    assert.equal(tagesUebersicht([{ status: 'fertig', beginn: um(3, 9), marken: [], zusammenfassung: null }])[0].pulsMin, null);
});

test('Tage: mittlerer Puls des Tages ist das Mittel der Aufzeichnungen, gewichtet mit ihrer Dauer', () => {
    const mit = (beginn, dauerS, mittel) => ({ ...kopf(beginn, { dauerS }), zusammenfassung: { dauerS, pulsMin: 50, pulsMax: 120, pulsMittel: mittel } });
    const [tag] = tagesUebersicht([mit(um(3, 1), 3000, 60), mit(um(3, 12), 1000, 100), mit(um(3, 13), 0, 200)]);
    assert.equal(tag.pulsMittel, 70);                       // (60·3000 + 100·1000) / 4000; ohne Dauer zählt nicht
    assert.equal(tagesUebersicht([kopf(um(4, 9))])[0].pulsMittel, null);
});

test('Säulen „Puls je Tag“: jeder Tag des Zeitraums genau einmal, ältester zuerst, leere Tage ohne Werte, höchstens max', () => {
    const mit = (beginn, mittel) => ({ ...kopf(beginn), zusammenfassung: { dauerS: 600, pulsMin: 55, pulsMax: 99, pulsMittel: mittel } });
    const tage = tagesUebersicht([mit(um(3, 9), 70), mit(um(5, 22), 80)]);
    const s = tagesSaeulen(tage, um(2, 15), um(5, 23));
    assert.deepEqual(s.map((x) => x.tag), ['2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05']);
    assert.deepEqual(s.map((x) => x.pulsMittel), [null, 70, null, 80]);
    assert.equal(s[1].pulsMin, 55);
    assert.equal(tagesSaeulen(tage, um(2, 0), um(5, 0), 2).length, 2);
    assert.equal(tagesSaeulen(tage, um(2, 0), um(5, 0), 2)[0].tag, '2026-06-04');
    // über die Umstellung auf Sommerzeit (29.03.2026) ohne doppelten oder fehlenden Tag
    const z = tagesSaeulen([], new Date(2026, 2, 28).getTime(), new Date(2026, 2, 30, 23).getTime());
    assert.deepEqual(z.map((x) => x.tag), ['2026-03-28', '2026-03-29', '2026-03-30']);
});

test('Tage: eine Nacht zählt zum Morgen, an dem sie endet', async () => {
    const { packeSchlaf } = await import('../app/js/kern/schlaf.js');
    const abend = new Date(2026, 11, 7, 23, 0).getTime(), morgen = new Date(2026, 11, 8, 6, 30).getTime();
    const tage = tagesUebersicht([{ status: 'fertig', beginn: abend - 3600_000, marken: [], zusammenfassung: { dauerS: 8.5 * 3600 },
        schlaf: packeSchlaf([{ von: abend, bis: morgen, aufgestanden: [], unruhigMin: 0, pulsMittel: 58, pulsTiefstMinute: 50, tiefstUm: abend + 3600_000, rmssdMittel: null, rmssdAbschnitte: 0 }]) }]);
    const tag8 = tage.find((x) => x.tag.endsWith('-12-08')), tag7 = tage.find((x) => x.tag.endsWith('-12-07'));
    assert.equal(tag8.schlaf.length, 1);
    assert.equal(tag8.schlaf[0].bis, morgen);
    assert.equal(tag7.schlaf.length, 0);
});
