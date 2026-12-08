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
    assert.deepEqual(titel, ['Zeitraum', 'Je Tag', 'Geführte Messungen „Liegen und Stehen“', 'Marken des Nutzers', 'Aufzeichnungen im Einzelnen', 'Gerät, Verfahren und Grenzen der Messung']);
    const jeTag = b.abschnitte[1].tabelle.zeilen;
    assert.equal(jeTag.length, 2);
    assert.deepEqual(jeTag[0].slice(1, 2).concat(jeTag[0][4], jeTag[0][5], jeTag[0][6]), ['1', '42', '–', '1']);
    const messung = b.abschnitte[2].tabelle.zeilen[0];
    assert.equal(messung[1], '62');
    assert.match(messung[2], /^\+3\d in Minute \d+$/);
    assert.match(messung[4], /118\/76 mmHg/);
    assert.deepEqual(b.abschnitte[3].tabelle.zeilen[0].slice(2), ['Schwindel beim Aufstehen', '–', '88', '88', '88']);       // davor zu wenig Werte → –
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
    assert.equal(b.abschnitte.find((a) => a.titel === 'Marken des Nutzers').tabelle.zeilen[0][3], '–');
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

test('Zeitraum-Bericht: Zeit über 100, unter 50 und über der eigenen Grenze je Kalendertag, nur Tage im Zeitraum', async () => {
    const { pulsVerteilung } = await import('../app/js/kern/stunden.js');
    const nacht = reihe(um(9, 23, 50), 1200, (i) => (i < 600 ? 45 : 110));          // 9.6. 23:50 bis 10.6. 0:10
    const frueh = reihe(um(5, 10), 600, () => 120);                                    // vor dem Zeitraum
    const koepfe = [kopf('nacht', um(9, 23, 50), { verteilung: pulsVerteilung(nacht) }), kopf('frueh', um(5, 10), { verteilung: pulsVerteilung(frueh) })];
    const b = baueZeitraumBericht(koepfe, { von: um(6, 0), bis: um(12, 15), jetzt: um(12, 15), eigeneGrenze: 90 });
    const g = b.abschnitte.find((a) => a.titel === 'Zeit mit Puls über 100 und unter 50 je Tag');
    assert.deepEqual(g.tabelle.kopf.slice(1), ['Messzeit', 'über 100', 'unter 50', 'über 90 (eigene Grenze)']);
    assert.equal(g.tabelle.zeilen.length, 2, 'der 5.6. liegt vor dem Zeitraum');
    assert.deepEqual(g.tabelle.zeilen.map((z) => z.slice(1)), [['10 min', '0 s', '10 min', '0 s'], ['10 min', '10 min', '0 s', '10 min']]);
    assert.ok(!verbotene.test(g.erklaerung.join(' ')));
    // ohne Verteilung (ältere Aufzeichnungen vor dem Nachtragen) kein Abschnitt
    assert.ok(!baueZeitraumBericht([kopf('alt', um(9, 8))], { von: um(6, 0), bis: um(12, 15), jetzt: um(12, 15) }).abschnitte.some((a) => a.titel === g.titel));
});

test('Zeitraum-Bericht: eine Nacht, die am Abend vor dem ersten Tag begann, zählt für die Zeit über/unter Grenzen mit', async () => {
    const { pulsVerteilung } = await import('../app/js/kern/stunden.js');
    const { hineinreichend } = await import('../app/js/bericht-zeitraum.js');
    const nacht = reihe(um(5, 23, 50), 1200, () => 45);                               // 5.6. 23:50 bis 6.6. 0:10
    const alle = [kopf('nacht', um(5, 23, 50), { ende: um(6, 0, 10), verteilung: pulsVerteilung(nacht) }), kopf('tag', um(7, 9), { verteilung: pulsVerteilung(reihe(um(7, 9), 60, () => 70)) }),
        kopf('alt', um(1, 9), { ende: um(1, 10) })];
    const gewaehlt = imZeitraum(alle, um(6, 0), um(12, 15));
    assert.deepEqual(gewaehlt.map((k) => k.id), ['tag']);
    const grenzKoepfe = hineinreichend(alle, gewaehlt, um(6, 0));
    assert.deepEqual(grenzKoepfe.map((k) => k.id), ['nacht', 'tag']);
    const b = baueZeitraumBericht(gewaehlt, { von: um(6, 0), bis: um(12, 15), jetzt: um(12, 15), grenzKoepfe });
    const g = b.abschnitte.find((a) => a.titel === 'Zeit mit Puls über 100 und unter 50 je Tag');
    assert.deepEqual(g.tabelle.zeilen.map((z) => z.slice(1, 4)), [['10 min', '0 s', '10 min'], ['1 min', '0 s', '0 s']], 'vom 5.6. nichts, vom 6.6. die 10 Minuten nach Mitternacht');
});

test('Hineinreichende Nacht: Übung und echte Aufzeichnungen werden nicht gemischt', async () => {
    const { hineinreichend } = await import('../app/js/bericht-zeitraum.js');
    const alle = [kopf('echtNacht', um(5, 23), { ende: um(6, 1) }), kopf('uebNacht', um(5, 23, 30), { ende: um(6, 1), uebung: true })];
    assert.deepEqual(hineinreichend(alle, [kopf('uebTag', um(7, 9), { uebung: true })], um(6, 0)).map((k) => k.id), ['uebNacht', 'uebTag']);
    assert.deepEqual(hineinreichend(alle, [kopf('tag', um(7, 9))], um(6, 0)).map((k) => k.id), ['echtNacht', 'tag']);
    assert.deepEqual(hineinreichend(alle, [], um(6, 0)).map((k) => k.id), ['echtNacht']);
});

test('Zeitraum-Bericht: Verhältnis 30:15 als Spalte, sobald eine Messung Schlagabstände hat', () => {
    const liegenAb = um(10, 9), stehenAb = liegenAb + 300_000, ende = stehenAb + 120_000;
    // Ein Schlag je Nachricht; nach dem Aufstehen erst kürzer (Schlag 15: 600 ms), dann wieder länger (Schlag 40: 900 ms).
    const abstand = (k) => (k <= 0 ? 1000 : k <= 15 ? 1000 - 400 * k / 15 : Math.min(900, 600 + 12 * (k - 15)));
    const n = []; let t = liegenAb, k = -300;
    while (t < ende) { const ms = abstand(k); t += ms; n.push({ t, puls: Math.round(60000 / ms), rr: [Math.round(ms * 1.024)] }); k = t > stehenAb ? Math.max(k + 1, 1) : k + 1; }
    const test = { art: 'stehen', variante: 'frei', liegenAb, stehenAb, ende, abgebrochen: false, blutdruck: [], umstaende: [] };
    const b = baueZeitraumBericht([kopf('s', liegenAb, { art: 'Liegen und Stehen', ende, test })], { von: um(6, 0), bis: um(12, 15), jetzt: um(12, 15), nachrichten: new Map([['s', n]]) });
    const teil = b.abschnitte.find((a) => a.titel === 'Geführte Messungen „Liegen und Stehen“');
    const spalte = teil.tabelle.kopf.indexOf('Verhältnis 30:15');
    assert.ok(spalte > 0);
    assert.match(teil.tabelle.zeilen[0][spalte], /^1,[45]\d$/);
    assert.ok(teil.erklaerung.some((x) => x.startsWith('Verhältnis 30:15: längster')));
});

test('Zeitraum-Bericht: Ruhemessung und Tiefes Atmen je als eigene Tabelle', () => {
    const ab = um(8, 0), n = []; let t = ab;
    // Abstand schwingt mit 10 s Periode zwischen 800 und 1200 ms
    while (t < ab + 215_000) { const ms = Math.round(1000 + 200 * Math.sin((2 * Math.PI * (t - ab)) / 10_000)); t += ms; n.push({ t, puls: Math.round(60000 / ms), rr: [Math.round(ms * 1.024)] }); }
    const atmen = { art: 'atmen', haltung: 'sitzend', beginn: ab, ende: ab + 120_000, abgebrochen: false };
    const ruhe = { art: 'ruhe', haltung: 'liegend', beginn: ab, ende: ab + 210_000, abgebrochen: false };
    const b = baueZeitraumBericht([kopf('a', ab, { art: 'Tiefes Atmen', ende: ab + 120_000, test: atmen }), kopf('r', ab + 1, { art: 'Ruhemessung', ende: ab + 210_000, test: ruhe })],
        { von: um(6, 0), bis: um(12, 15), jetzt: um(12, 15), nachrichten: new Map([['a', n], ['r', n]]) });
    const ta = b.abschnitte.find((x) => x.titel === 'Tiefes Atmen'), tr = b.abschnitte.find((x) => x.titel === 'Ruhemessungen');
    assert.ok(ta && tr);
    assert.equal(ta.tabelle.zeilen[0][1], 'sitzend');
    assert.match(ta.tabelle.zeilen[0][4], /^1,\d\d$/);
    assert.equal(tr.tabelle.zeilen[0][1], 'liegend');
    assert.match(tr.tabelle.zeilen[0][3], /^\d+ ms$/);
});

test('Zeitraum-Bericht: eigene Abläufe je Abschnitt mit Puls und Änderung nach dem Wechsel', async () => {
    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    const T = new Date(2026, 11, 7, 10, 0).getTime();
    const n = Array.from({ length: 600 }, (_, i) => ({ t: T + (i + 1) * 1000, puls: i < 300 ? 60 : 90, rr: [] }));
    const test = { art: 'ablauf', schritte: [{ art: 'liegen', min: 5 }, { art: 'stehen', min: 5 }], beginn: T, wechsel: [T, T + 300_000], ende: T + 600_000, abgebrochen: false };
    const kopf = { id: 'a', beginn: T, ende: T + 600_000, status: 'fertig', art: 'Eigener Ablauf', marken: [], test, zusammenfassung: null };
    const b = baueZeitraumBericht([kopf], { von: T - 3600_000, bis: T + 3600_000, jetzt: T + 3600_000, nachrichten: new Map([['a', n]]) });
    const teil = b.abschnitte.find((a) => a.titel === 'Eigene Abläufe');
    assert.equal(teil.tabelle.zeilen.length, 2);
    assert.equal(teil.tabelle.zeilen[1][1], '2. Stehen');
    assert.equal(teil.tabelle.zeilen[1][4], 'Minute 5: 90 (+30)');
});

test('Zeitraum-Bericht: je Marke eine Pulskurve 5 min davor bis 5 min danach, nummeriert wie die Tabelle', async () => {
    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    const T = new Date(2026, 11, 7, 10, 0).getTime();
    const n = Array.from({ length: 1200 }, (_, i) => ({ t: T + (i + 1) * 1000, puls: 70, rr: [] }));
    const kopf = { id: 'z', beginn: T, ende: T + 1_200_000, status: 'fertig', art: 'Alltag', marken: [{ id: 'a', t: T + 300_000, text: 'Schwindel', gesetzt: T }, { id: 'b', t: T + 900_000, text: 'Herzklopfen', gesetzt: T }] };
    const b = baueZeitraumBericht([kopf], { von: T - 3600_000, bis: T + 7200_000, jetzt: T + 7200_000, nachrichten: new Map([['z', n]]) });
    const teil = b.abschnitte.find((a) => a.titel === 'Marken des Nutzers');
    assert.deepEqual(teil.tabelle.zeilen.map((z) => z[0]), ['1', '2']);
    assert.equal(teil.streifen.length, 2);
    assert.deepEqual(teil.streifen.map((s) => [s.nr, s.quelle, s.ohneEkg, s.kurve.bis - s.kurve.von]), [[1, 'z', true, 600_000], [2, 'z', true, 600_000]]);
});

test('Zeitraum-Bericht: Marke mit EKG-Fenster bekommt einen EKG-Streifen, Marke ohne bleibt nur Kurve', () => {
    setzeSprache('de');
    const b = Date.UTC(2026, 11, 7, 8), n = Array.from({ length: 3600 }, (_, i) => ({ t: b + i * 1000, puls: 70, rr: [] }));
    const kopf = { id: 'auf-000001', beginn: b, ende: b + 3600_000, art: 'x', marken: [{ id: 'a', t: b + 600_000, text: 'eins' }, { id: 'b', t: b + 1_800_000, text: 'zwei' }],
        zusammenfassung: { dauerS: 3600, pulsMin: 70, pulsMax: 70, pulsMittel: 70, messzeitS: 3600 }, hat: { ekg: true } };
    const fenster = new Map([[kopf.id, [{ t: b + 600_000, von: b + 585_000, bis: b + 615_000 }]]]);
    const r = baueZeitraumBericht([kopf], { von: b - 86_400_000, bis: b + 86_400_000, jetzt: b + 86_400_000, nachrichten: new Map([[kopf.id, n]]), ekgFenster: fenster });
    const st = r.abschnitte.find((a) => a.streifen)?.streifen;
    assert.equal(st.length, 2);
    assert.equal(st[0].ohneEkg, false); assert.equal(st[0].von, b + 585_000); assert.match(st[0].titel, /EKG/);
    assert.equal(st[1].ohneEkg, true);
    assert.doesNotThrow(() => berichtAlsText(r));
});
