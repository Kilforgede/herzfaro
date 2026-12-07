import test from 'node:test';
import assert from 'node:assert/strict';
import { saeubereSchlagworte, zerlegeSchlagworte, schalteSchlagwort, ergaenzeSchlagworte, hatSchlagwort, SCHLAGWORTE_MAX, SCHLAGWORT_LAENGE } from '../app/js/kern/schlagworte.js';

test('Schlagworte säubern: Leerraum, Leeres, Doppelte ohne Rücksicht auf Groß-/Kleinschreibung, fremde Werte', () => {
    assert.deepEqual(saeubereSchlagworte(['  Schlaf ', 'schlaf', '', '   ', 7, null, 'wenig   geschlafen', 'SCHLAF']), ['Schlaf', 'wenig geschlafen']);
    assert.deepEqual(saeubereSchlagworte('Schlaf'), []);
    assert.deepEqual(saeubereSchlagworte(undefined), []);
});

test('Schlagworte säubern: Länge und Anzahl begrenzt', () => {
    assert.equal(saeubereSchlagworte(['x'.repeat(100)])[0].length, SCHLAGWORT_LAENGE);
    const viele = Array.from({ length: 50 }, (_, i) => 'w' + i);
    assert.equal(saeubereSchlagworte(viele).length, SCHLAGWORTE_MAX);
});

test('Getippter Text wird an Komma, Semikolon und Zeilenumbruch zerlegt', () => {
    assert.deepEqual(zerlegeSchlagworte('Hitze, wenig getrunken;Stress\nhitze,,'), ['Hitze', 'wenig getrunken', 'Stress']);
    assert.deepEqual(zerlegeSchlagworte(''), []);
    assert.deepEqual(zerlegeSchlagworte(null), []);
});

test('An- und abwählen: zweimal tippen nimmt das Wort wieder weg, die Liste davor bleibt unverändert', () => {
    const vorher = ['Schlaf'];
    const an = schalteSchlagwort(vorher, 'Hitze');
    assert.deepEqual(an, ['Schlaf', 'Hitze']);
    assert.deepEqual(vorher, ['Schlaf']);
    assert.deepEqual(schalteSchlagwort(an, 'hitze'), ['Schlaf']);
    assert.deepEqual(schalteSchlagwort(an, '   '), ['Schlaf', 'Hitze']);
});

test('Ergänzen wählt nichts ab; hatSchlagwort vergleicht ohne Groß-/Kleinschreibung', () => {
    assert.deepEqual(ergaenzeSchlagworte(['Schlaf'], ['schlaf', 'Infekt']), ['Schlaf', 'Infekt']);
    assert.deepEqual(ergaenzeSchlagworte(null, ['a']), ['a']);
    assert.ok(hatSchlagwort(['Infekt'], ' infekt '));
    assert.ok(!hatSchlagwort(['Infekt'], 'Hitze'));
    assert.ok(!hatSchlagwort(undefined, 'x'));
});

test('Wörter für den Filter im Verlauf: Bezeichnung und Schlagworte, je Aufzeichnung einmal, häufigste zuerst', async () => {
    const { woerterDerAufzeichnungen, passtZuWort } = await import('../app/js/kern/schlagworte.js');
    const koepfe = [
        { art: 'Schlaf', schlagworte: ['Hitze', 'schlaf'] },       // „schlaf“ doppelt in einer Aufzeichnung zählt einmal
        { art: 'Stehen', schlagworte: ['Hitze'] },
        { art: 'schlaf', schlagworte: [] },
        { art: '', schlagworte: undefined },
        null,
    ];
    assert.deepEqual(woerterDerAufzeichnungen(koepfe), [{ wort: 'Schlaf', anzahl: 2 }, { wort: 'Hitze', anzahl: 2 }, { wort: 'Stehen', anzahl: 1 }]);
    assert.equal(woerterDerAufzeichnungen(koepfe, 1).length, 1);
    assert.deepEqual(woerterDerAufzeichnungen(undefined), []);
    assert.ok(passtZuWort(koepfe[2], 'SCHLAF'));
    assert.ok(passtZuWort(koepfe[1], 'hitze'));
    assert.ok(!passtZuWort(koepfe[1], 'Schlaf'));
    assert.ok(!passtZuWort(null, 'x'));
});
