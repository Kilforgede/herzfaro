// Prüft den Bericht über einen Zeitraum.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setzeSprache } from '../app/js/texte/index.js';
import { baueZeitraumBericht, imZeitraum, zeitraumBeginn, pulsBei } from '../app/js/bericht-zeitraum.js';
import { berichtAlsText } from '../app/js/bericht.js';
import { packeRuhe } from '../app/js/kern/anspannung.js';

setzeSprache('de');
const um = (tag, stunde, minute = 0) => new Date(2026, 5, tag, stunde, minute).getTime();
const kopf = (id, beginn, mehr = {}) => ({ id, status: 'fertig', beginn, ende: beginn + 600_000, art: '', marken: [], uebung: false, geraet: { hersteller: 'Polar Electro Oy', modell: 'H10' },
    zusammenfassung: { dauerS: 600, pulsMin: 60, pulsMittel: 72, pulsMax: 95 }, ...mehr });
const reihe = (beginn, sekunden, puls) => Array.from({ length: sekunden }, (_, i) => ({ t: beginn + i * 1000, puls: puls(i), rr: [] }));     // ohne Schlagabstände: gerechnet wird aus den Pulswerten
const verbotene = /auffällig|unauffällig|normal|krank|POTS|Diagnose|erhöht|zu hoch|zu niedrig/i;

test('Zeitraum: Beginn „letzte 7 Tage“ ist Mitternacht vor sechs Tagen; gewählt werden fertige Aufzeichnungen, Übung nur ohne echte', () => {
    assert.equal(zeitraumBeginn(7, um(12, 15)), um(6, 0));
    const koepfe = [kopf('a', um(5, 23)), kopf('b', um(6, 1)), kopf('c', um(12, 9), { status: 'laeuft' }), kopf('d', um(10, 9), { uebung: true }), kopf('e', um(11, 9))];
    assert.deepEqual(imZeitraum(koepfe, um(6, 0), um(12, 15)).map((k) => k.id), ['b', 'e']);
    assert.deepEqual(imZeitraum([kopf('d', um(10, 9), { uebung: true })], um(6, 0), um(12, 15)).map((k) => k.id), ['d']);
});

test('Zeitraum: Puls zur Zeit der Marke ist der nächste Pulswert, höchstens 5 Sekunden entfernt', () => {
    const n = [{ t: 1000, puls: 70 }, { t: 2000, puls: 0 }, { t: 3000, puls: 90 }, { t: 20_000, puls: 100 }];
    assert.equal(pulsBei(n, 2100), 90);
    assert.equal(pulsBei(n, 1400), 70);
    assert.equal(pulsBei(n, 12_000), null);
    assert.equal(pulsBei(undefined, 1000), null);
});

test('Zeitraum-Bericht: Tage, Marken mit Puls, geführte Messung und Liste – ohne wertende Wörter', () => {
    const liegenAb = um(10, 9), stehenAb = liegenAb + 300_000, ende = stehenAb + 600_000;
    const koepfe = [
        kopf('eins', um(9, 8), { art: 'Morgens', marken: [{ id: 'm1', t: um(9, 8) + 120_000, text: 'Schwindel beim Aufstehen', gesetzt: 0 }],
            ruhe: packeRuhe([{ t: um(9, 8, 3), ln: Math.log(42), haltung: 'aufrecht' }]) }),
        kopf('zwei', liegenAb, { art: 'Liegen und Stehen', ende, zusammenfassung: { dauerS: 900, pulsMin: 58, pulsMittel: 80, pulsMax: 118 },
            test: { art: 'stehen', variante: 'frei', liegenAb, stehenAb, ende, abgebrochen: false, blutdruck: [{ t: liegenAb + 60_000, sys: 118, dia: 76 }], umstaende: [] } }),
    ];
    const nachrichten = new Map([['eins', reihe(um(9, 8), 600, () => 88)], ['zwei', reihe(liegenAb, 900, (i) => (i < 300 ? 62 : Math.round(97 + 3 * Math.sin(i * 2 * Math.PI / 4.7))))]]);
    const b = baueZeitraumBericht(koepfe, { von: um(6, 0), bis: um(12, 15), name: 'M. Muster', jetzt: um(12, 15), nachrichten });
    const titel = b.abschnitte.map((a) => a.titel);
    assert.deepEqual(titel, ['Zeitraum', 'Je Tag', 'Geführte Messungen „Liegen und Stehen“', 'Marken des Nutzers', 'Aufzeichnungen im Einzelnen', 'Gerät, Verfahren und Güte', 'Was dieser Bericht nicht enthält'].map((x, i) => (i === 5 ? titel[5] : x)));
    const jeTag = b.abschnitte[1].tabelle.zeilen;
    assert.equal(jeTag.length, 2);
    assert.deepEqual(jeTag[0].slice(1, 2).concat(jeTag[0][4], jeTag[0][5], jeTag[0][6]), ['1', '42', '–', '1']);
    const messung = b.abschnitte[2].tabelle.zeilen[0];
    assert.equal(messung[1], '62');
    assert.match(messung[2], /^\+3\d in Minute \d+$/);
    assert.match(messung[4], /118\/76 mmHg/);
    assert.deepEqual(b.abschnitte[3].tabelle.zeilen[0].slice(1), ['Schwindel beim Aufstehen', '88']);
    assert.equal(b.abschnitte[4].tabelle.zeilen.length, 2);
    const text = berichtAlsText(b);
    assert.match(text, /M\. Muster/);
    assert.doesNotMatch(text.replace(/Schwindel beim Aufstehen/g, ''), verbotene);
});

test('Zeitraum-Bericht: ohne Aufzeichnung steht nur der Zeitraum mit dem Satz dazu; ohne Rohdaten bleibt der Puls an der Marke leer', () => {
    const leer = baueZeitraumBericht([], { von: um(6, 0), bis: um(12, 15) });
    assert.equal(leer.abschnitte.length, 1);
    assert.deepEqual(leer.abschnitte[0].text, ['In diesem Zeitraum gibt es keine Aufzeichnung.']);
    const b = baueZeitraumBericht([kopf('x', um(9, 8), { marken: [{ id: 'm', t: um(9, 8, 1), text: 'Herzrasen', gesetzt: 0 }] })], { von: um(6, 0), bis: um(12, 15) });
    assert.equal(b.abschnitte.find((a) => a.titel === 'Marken des Nutzers').tabelle.zeilen[0][2], '–');
    assert.ok(!b.abschnitte.some((a) => a.titel.startsWith('Geführte')));
});

test('Zeitraum-Bericht nach Wort: die Auswahl steht im Bericht, Bezeichnung und Schlagworte stehen in der Liste', () => {
    setzeSprache('de');
    const k = kopf('w', um(9, 8), { art: 'Schlaf', schlagworte: ['Hitze', 'wenig geschlafen'] });
    const b = baueZeitraumBericht([k], { von: um(6, 0), bis: um(12, 15), wort: 'Hitze' });
    const zeilen = b.abschnitte[0].zeilen;
    assert.ok(zeilen.some(([was, wert]) => was === 'Auswahl' && wert.includes('„Hitze“')));
    assert.ok(berichtAlsText(b).includes('Schlaf – Hitze, wenig geschlafen'));
    const ohne = baueZeitraumBericht([k], { von: um(6, 0), bis: um(12, 15) });
    assert.ok(!ohne.abschnitte[0].zeilen.some(([was]) => was === 'Auswahl'));
});

test('Eigener Zeitraum: ganze Tage in Ortszeit, vertauschte Tage getauscht, Unlesbares ergibt null', async () => {
    const { eigenerZeitraum, tagText } = await import('../app/js/bericht-zeitraum.js');
    const z = eigenerZeitraum('2026-06-03', '2026-06-05');
    assert.equal(z.von, new Date(2026, 5, 3).getTime());
    assert.equal(z.bis, new Date(2026, 5, 6).getTime() - 1);
    assert.deepEqual(eigenerZeitraum('2026-06-05', '2026-06-03'), z);
    const einTag = eigenerZeitraum('2026-06-04', '2026-06-04');
    assert.equal(einTag.bis - einTag.von, 86_400_000 - 1);
    assert.equal(eigenerZeitraum('2026-02-31', '2026-03-01'), null);
    assert.equal(eigenerZeitraum('', '2026-03-01'), null);
    assert.equal(eigenerZeitraum('4.6.2026', '2026-06-05'), null);
    assert.equal(tagText(new Date(2026, 0, 9, 23, 59).getTime()), '2026-01-09');
    // Aufzeichnungen am letzten Tag bis kurz vor Mitternacht gehören dazu
    const k = kopf('spaet', new Date(2026, 5, 5, 23, 30).getTime());
    assert.equal(imZeitraum([k], z.von, z.bis).length, 1);
});
