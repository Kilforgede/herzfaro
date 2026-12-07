// Prüft die Achsen-Rechnung der Kurven und dass kein Text in einer Sprache fehlt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wertebereich, rasterlinien, naechsterPunkt } from '../app/js/kern/skala.js';
import { SPRACHEN, t, setzeSprache, geraeteSprache, dauer, APP_NAME } from '../app/js/texte/index.js';

test('Wertebereich: volle Rasterschritte, Mindesthöhe, Daten liegen innen', () => {
    const b = wertebereich(62, 71, { schritt: 10, mindestSpanne: 40 });
    assert.ok(b.von % 10 === 0 && b.bis % 10 === 0);
    assert.ok(b.bis - b.von >= 40);
    assert.ok(b.von < 62 && b.bis > 71);
});

test('Wertebereich: bleibt ruhig, wächst sofort, schrumpft erst bei viel freiem Platz', () => {
    const o = { schritt: 10, mindestSpanne: 40 };
    const erst = wertebereich(60, 75, o);
    assert.deepEqual(wertebereich(63, 74, { ...o, vorher: erst }), erst, 'kleine Änderung: gleicher Bereich');
    const hoch = wertebereich(60, 118, { ...o, vorher: erst });
    assert.ok(hoch.bis > 118, 'Anstieg: sofort größer');
    const zurueck = wertebereich(60, 75, { ...o, vorher: hoch });
    assert.ok(zurueck.bis < hoch.bis, 'danach wieder kleiner');
    assert.deepEqual(wertebereich(NaN, NaN, { ...o, vorher: erst }), erst, 'ohne Daten: bisheriger Bereich');
});

test('Rasterlinien und nächster Punkt', () => {
    assert.deepEqual(rasterlinien(41, 79, 10), [50, 60, 70]);
    assert.deepEqual(rasterlinien(40, 60, 10), [40, 50, 60]);
    const punkte = [{ t: 0 }, { t: 1000 }, { t: 2000 }, { t: 5000 }];
    assert.equal(naechsterPunkt(punkte, 1400), 1);
    assert.equal(naechsterPunkt(punkte, 3600), 3);
    assert.equal(naechsterPunkt(punkte, -50), 0);
    assert.equal(naechsterPunkt([], 10), -1);
});

test('Texte: jede Sprache hat genau dieselben Schlüssel und dieselben Platzhalter, nichts ist leer', () => {
    const de = SPRACHEN.de.texte;
    const platzhalter = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const [kuerzel, { texte }] of Object.entries(SPRACHEN)) {
        assert.deepEqual(Object.keys(texte).sort(), Object.keys(de).sort(), 'Schlüssel in ' + kuerzel);
        for (const [schluessel, text] of Object.entries(texte)) {
            assert.ok(text.trim().length > 0, `${kuerzel}: „${schluessel}“ ist leer`);
            assert.equal(platzhalter(text), platzhalter(de[schluessel]), `${kuerzel}: Platzhalter in „${schluessel}“`);
        }
    }
});

test('Texte: Sprache wählen, Platzhalter füllen, Sprache des Geräts erkennen', () => {
    setzeSprache('en');
    assert.equal(t('nav.messen'), 'Measure');
    assert.equal(dauer(75), '1 min 15 s');
    setzeSprache('xx');
    assert.equal(t('nav.messen'), 'Messen', 'unbekannte Sprache → Deutsch');
    assert.equal(t('hinweis.zusatz-abgelehnt.text', { grund: 'falsche Abtastrate' }), 'Antwort des Geräts: falsche Abtastrate.');
    assert.equal(t('gibt.es.nicht'), 'gibt.es.nicht', 'fehlender Text fällt auf');
    assert.equal(geraeteSprache(['de-AT', 'en']), 'de');
    assert.equal(geraeteSprache(['fr-FR']), 'en');
});

test('Texte: keine Krankheitsnamen und keine wertenden Wörter in der Oberfläche', () => {
    const verboten = /\b(POTS|Vorhofflimmern|atrial fibrillation|Diagnose|diagnos\w*|auffällig|unauffällig|abnormal|krankhaft|Tachykardie|tachycardia|Arrhythmi\w*)\b/i;
    for (const [kuerzel, { texte }] of Object.entries(SPRACHEN)) {
        for (const [schluessel, text] of Object.entries(texte)) assert.ok(!verboten.test(text), `${kuerzel}: „${schluessel}“ enthält ein Wort, das die App nicht verwendet`);
    }
});

import { verdichte, zeitRaster } from '../app/js/kern/skala.js';

test('Verdichten: Spitzen bleiben erhalten, die Reihe wird kürzer, Zeiten bleiben geordnet', () => {
    const punkte = Array.from({ length: 10_000 }, (_, i) => ({ t: i * 1000, w: 60 + (i === 4321 ? 90 : i % 7) }));
    const { punkte: kurz, luecken } = verdichte(punkte, { von: 0, bis: 10_000_000, spalten: 400, lueckeMs: 3500 });
    assert.ok(kurz.length <= 800 && kurz.length >= 400);
    assert.equal(Math.max(...kurz.map((p) => p.w)), 150, 'die eine Spitze ist noch da');
    assert.equal(luecken.length, 0);
    for (let i = 1; i < kurz.length; i++) assert.ok(kurz[i].t >= kurz[i - 1].t);
    assert.equal(kurz[0].bruch, true);
    assert.equal(kurz.filter((p) => p.bruch).length, 1);
});

test('Verdichten: eine Lücke bricht die Linie und wird gemeldet – auch wenn sie schmaler als eine Spalte ist', () => {
    const punkte = [...Array.from({ length: 100 }, (_, i) => ({ t: i * 1000, w: 60 })), ...Array.from({ length: 100 }, (_, i) => ({ t: 130_000 + i * 1000, w: 70 }))];
    const { punkte: kurz, luecken } = verdichte(punkte, { von: 0, bis: 230_000, spalten: 4, lueckeMs: 3500 });
    assert.deepEqual(luecken, [{ von: 99_000, bis: 130_000 }]);
    assert.equal(kurz.filter((p) => p.bruch).length, 2);
});

test('Zeit-Raster: 4 bis 8 kräftige Linien, feine teilen sie glatt', () => {
    for (const dauer of [30_000, 120_000, 15 * 60_000, 3600_000, 8 * 3600_000, 24 * 3600_000]) {
        const { kraeftig, fein } = zeitRaster(dauer);
        assert.ok(dauer / kraeftig <= 8 && dauer / kraeftig >= 1, `${dauer}: ${dauer / kraeftig} Linien`);
        assert.ok(Number.isInteger(kraeftig / fein) && kraeftig / fein >= 2);
    }
    assert.deepEqual(zeitRaster(8 * 3600_000), { kraeftig: 3600_000, fein: 600_000 });
});

test('Texte: der Name der App steht nur an einer Stelle und wird überall eingesetzt', () => {
    for (const kuerzel of Object.keys(SPRACHEN)) {
        setzeSprache(kuerzel);
        for (const [schluessel, text] of Object.entries(SPRACHEN[kuerzel].texte)) {
            assert.ok(!/herzspur/i.test(text), `${kuerzel}: „${schluessel}“ nennt den alten Namen fest`);
            assert.ok(!t(schluessel).includes('{app}'), `${kuerzel}: „${schluessel}“ – {app} nicht ersetzt`);
        }
    }
    setzeSprache('de');
    assert.ok(t('mehr.ueber.titel').includes(APP_NAME));
    assert.equal(t('hintergrund.wiedergabe', { app: 'X' }), 'X misst');   // eigener Wert geht vor
});
