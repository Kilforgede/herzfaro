// Prüft das Monatsblatt der Kalenderansicht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monatsBlatt, nachTagen, monatWeiter, tagSchluessel } from '../app/js/kern/kalender.js';

test('Kalender: Dezember 2026 beginnt an einem Dienstag und hat fünf Wochen von Montag bis Sonntag', () => {
    const blatt = monatsBlatt(2026, 11);
    assert.equal(blatt.length, 5);
    assert.ok(blatt.every((w) => w.length === 7));
    assert.deepEqual(blatt[0].map((f) => f?.tag ?? 0), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(blatt[4].map((f) => f?.tag ?? 0), [28, 29, 30, 31, 0, 0, 0]);
    assert.equal(blatt[0][5].schluessel, '2026-12-05');
    assert.equal(new Date(blatt[0][5].mittag).getHours(), 12);
});

test('Kalender: Februar im Schaltjahr, ein Monat mit sechs Wochen und der Wechsel über den Jahresrand', () => {
    assert.equal(monatsBlatt(2028, 1).flat().filter(Boolean).length, 29);
    assert.equal(monatsBlatt(2026, 7).length, 6);                 // August 2026: beginnt am Samstag
    assert.deepEqual(monatWeiter({ jahr: 2026, monat: 11 }, 1), { jahr: 2027, monat: 0 });
    assert.deepEqual(monatWeiter({ jahr: 2026, monat: 0 }, -1), { jahr: 2025, monat: 11 });
    assert.equal(tagSchluessel(2026, 0, 9), '2026-01-09');
});

test('Kalender: Aufzeichnungen liegen am Tag ihres Beginns (Ortszeit)', () => {
    const a = { id: 'a', beginn: new Date(2026, 11, 5, 23, 50).getTime() }, b = { id: 'b', beginn: new Date(2026, 11, 6, 0, 10).getTime() }, c = { id: 'c', beginn: new Date(2026, 11, 5, 8).getTime() };
    const tage = nachTagen([b, a, c]);
    assert.deepEqual([...tage.keys()], ['2026-12-06', '2026-12-05']);
    assert.deepEqual(tage.get('2026-12-05').map((k) => k.id), ['a', 'c']);
});
