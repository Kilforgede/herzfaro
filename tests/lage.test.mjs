// Prüft Haltung und Ruhe aus dem Lagesensor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { haltungAus, lageImZeitraum } from '../app/js/kern/lage.js';

test('Haltung: aufrecht bis 50° Neigung der Längsachse, darüber liegend – das Vorzeichen (Gurt herum) spielt keine Rolle', () => {
    assert.equal(haltungAus(-980, 10, -90).haltung, 'aufrecht');
    assert.equal(haltungAus(980, 10, 90).haltung, 'aufrecht');
    assert.equal(haltungAus(-20, 30, 1000).haltung, 'liegend');          // Rückenlage
    assert.equal(haltungAus(15, -990, 60).haltung, 'liegend');           // Seitenlage
    assert.ok(Math.abs(haltungAus(-707, 0, -707).neigungGrad - 45) < 0.1);
    assert.equal(haltungAus(-707, 0, -707).haltung, 'aufrecht');
    assert.equal(haltungAus(-600, 0, -800).haltung, 'liegend', '53° – zurückgelehnt zählt als liegend');
    assert.deepEqual(haltungAus(0, 0, 0), { haltung: null, neigungGrad: null });
});

test('Zeitraum: ruhig in einer Haltung, in Bewegung, wechselnde Haltung, ohne Daten', () => {
    const eintrag = (t, x, z, bewegung) => ({ t, x, y: 0, z, bewegung });
    const sitzen = Array.from({ length: 40 }, (_, i) => eintrag(i * 1400, -970, -250, 5 + (i % 3)));
    const r = lageImZeitraum(sitzen, 0, 60_000);
    assert.equal(r.haltung, 'aufrecht');
    assert.equal(r.ruhig, true);
    assert.ok(r.neigungGrad > 10 && r.neigungGrad < 20);

    const gehen = sitzen.map((e, i) => ({ ...e, bewegung: i % 2 ? 35 : 28 }));
    assert.equal(lageImZeitraum(gehen, 0, 60_000).ruhig, false);

    const hinlegen = [...sitzen.slice(0, 20), ...Array.from({ length: 20 }, (_, i) => eintrag((20 + i) * 1400, -30, 1000, 4))];
    const w = lageImZeitraum(hinlegen, 0, 60_000);
    assert.equal(w.haltung, 'wechselnd');
    assert.equal(w.ruhig, false);
    assert.equal(lageImZeitraum(hinlegen, 30_000, 60_000).haltung, 'liegend');

    assert.deepEqual(lageImZeitraum([], 0, 1000), { anzahl: 0, haltung: null, neigungGrad: null, ruhig: false, anteilRuhig: 0 });
    const einZucken = sitzen.map((e, i) => (i === 7 ? { ...e, bewegung: 60 } : e));
    assert.equal(lageImZeitraum(einZucken, 0, 60_000).ruhig, true, 'ein einzelner unruhiger Block von 40 ändert nichts');
});

test('Haltungsverlauf: Abschnitte ohne Spalt; kurzes Aufrichten unter 30 s zählt nicht; eine Lücke trennt', async () => {
    const { haltungsVerlauf } = await import('../app/js/kern/lage.js');
    const e = [];
    const fuege = (vonS, bisS, x, z, bewegung = 4) => { for (let s = vonS; s < bisS; s += 1.4) e.push({ t: Math.round(s * 1000), x, y: 0, z, bewegung }); };
    fuege(0, 5, -980, -100);            // 5 s aufrecht ganz am Anfang: geht im Liegen auf
    fuege(5, 300, -40, 1000);           // liegt
    fuege(300, 312, -900, -300, 40);    // richtet sich 12 s auf: zählt nicht
    fuege(312, 400, -40, 1000);         // liegt weiter
    fuege(400, 1000, -975, -200, 6);    // steht
    fuege(1100, 1200, -975, -200, 6);   // nach 100 s ohne Werte: neuer Abschnitt
    const v = haltungsVerlauf(e);
    assert.deepEqual(v.map((s) => s.haltung), ['liegend', 'aufrecht', 'aufrecht']);
    assert.equal(v[0].von, 0);
    assert.ok(Math.abs(v[0].bis - 400_000) < 1500 && v[0].bis === v[1].von, 'Abschnitte grenzen ohne Spalt aneinander');
    assert.ok(v[0].neigungGrad > 85 && v[1].neigungGrad < 15);
    assert.ok(v[1].bis < 1_001_000 && v[2].von >= 1_100_000, 'über die Lücke hinweg wird nichts behauptet');
    assert.ok(v[0].anteilRuhig > 0.95);
    assert.deepEqual(haltungsVerlauf([]), []);
});

test('Lage der Aufzeichnung: Einträge mit falscher Zeit weit außerhalb fallen weg, Ränder bleiben', async () => {
    const { lageDerAufzeichnung } = await import('../app/js/kern/lage.js');
    const von = 1_000_000, bis = 2_000_000, e = (t) => ({ t, x: -980, y: 0, z: 100, bewegung: 5 });
    const ein = [e(von - 3600_000), e(von - 4000), e(von), e(bis), e(bis + 5000), e(bis + 5001), e(bis + 30 * 3600_000)];
    assert.deepEqual(lageDerAufzeichnung(ein, von, bis).map((x) => x.t), [von - 4000, von, bis, bis + 5000]);
});
