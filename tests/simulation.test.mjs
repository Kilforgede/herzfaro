// Prüft die künstlichen Herzschläge und den Übungs-Sensor: gleiche Saat ergibt gleiche Reihe, der Verlauf ist plausibel,
// und der Übungs-Sensor meldet sich in derselben Gestalt wie ein Bluetooth-Gurt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { erzeugeSchlaege, zufallsGenerator, lageBei, STANDARD_ABLAUF } from '../app/js/kern/simulation.js';
import { UebungsSensor } from '../app/js/geraet/simulator.js';
import { rrZuMs } from '../app/js/kern/hr-messung.js';

function sammle(optionen, bisS) {
    const schlaege = [];
    for (const s of erzeugeSchlaege(optionen)) { if (s.tMs > bisS * 1000) break; schlaege.push(s); }
    return schlaege;
}
const mittelPuls = (schlaege, vonS, bisS) => {
    const teil = schlaege.filter((s) => s.tMs >= vonS * 1000 && s.tMs < bisS * 1000);
    return 60000 / (teil.reduce((a, s) => a + s.rrMs, 0) / teil.length);
};

test('Zufall: gleiche Saat ergibt dieselbe Reihe, andere Saat eine andere', () => {
    const a = zufallsGenerator(42), b = zufallsGenerator(42), c = zufallsGenerator(43);
    const ra = [a(), a(), a()], rb = [b(), b(), b()], rc = [c(), c(), c()];
    assert.deepEqual(ra, rb);
    assert.notDeepEqual(ra, rc);
    assert.ok(ra.every((x) => x >= 0 && x < 1));
});

test('Schläge: gleiche Saat → dieselbe Reihe; Abstände bleiben im möglichen Bereich', () => {
    const a = sammle({ saat: 3 }, 400), b = sammle({ saat: 3 }, 400);
    assert.deepEqual(a, b);
    assert.ok(a.every((s) => s.rrMs >= 300 && s.rrMs <= 2000));
    assert.ok(a.every((s, i) => i === 0 || Math.abs(s.tMs - a[i - 1].tMs - s.rrMs) < 1e-6), 'Zeitpunkt = Summe der Abstände');
});

test('Verlauf: Ruhepuls im Liegen, Anstieg im Stehen, kurzer Überschwinger nach dem Aufstehen', () => {
    const schlaege = sammle({ saat: 5, ruhepuls: 62, anstieg: 30 }, 900);
    const liegen = mittelPuls(schlaege, 120, 300), stehenSpaet = mittelPuls(schlaege, 600, 900), spitze = mittelPuls(schlaege, 308, 320);
    assert.ok(Math.abs(liegen - 62) < 3, 'Liegen: ' + liegen.toFixed(1));
    assert.ok(Math.abs(stehenSpaet - 92) < 4, 'Stehen: ' + stehenSpaet.toFixed(1));
    assert.ok(spitze > liegen + 12, 'kurz nach dem Aufstehen schon deutlich höher: ' + spitze.toFixed(1));
    assert.equal(lageBei(STANDARD_ABLAUF, 100), 'liegen');
    assert.equal(lageBei(STANDARD_ABLAUF, 400), 'stehen');
    assert.equal(lageBei(STANDARD_ABLAUF, 1000), 'sitzen');
    assert.equal(lageBei(STANDARD_ABLAUF, 1080 + 100), 'liegen', 'der Ablauf wiederholt sich');
});

test('Übungs-Sensor: meldet Zustand, Fähigkeiten und Messungen wie ein Gurt', async () => {
    const uhr = { t: 5_000_000 };
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 9 });
    const zustaende = [], messungen = [];
    sensor.bei('zustand', (z) => zustaende.push(z));
    sensor.bei('messung', (m) => messungen.push(m));
    await sensor.verbinden();
    assert.deepEqual(zustaende, ['verbinde', 'verbunden']);
    assert.deepEqual(sensor.faehigkeiten, { rr: true, ekg: 'moeglich', lage: 'moeglich' });
    assert.equal(sensor.art, 'uebung');

    for (let i = 0; i < 60; i++) { uhr.t += 1000; sensor.schritt(); }
    const alleRr = messungen.flatMap((m) => m.rr);
    const summeMs = alleRr.reduce((a, r) => a + rrZuMs(r), 0);
    assert.ok(Math.abs(summeMs - 60_000) < 1500, 'die gemeldeten Abstände füllen die vergangene Minute: ' + summeMs.toFixed(0));
    assert.ok(messungen.every((m) => m.puls > 40 && m.puls < 120 && Array.isArray(m.rr)));
    assert.equal(messungen.at(-1).t, uhr.t);

    await sensor.trennen();
    uhr.t += 1000; sensor.schritt();
    assert.equal(sensor.zustand, 'getrennt');
});

test('Übungs-Sensor: Lage liefert 25 Werte je Sekunde, Achsen wie am echten Gurt (Längsachse x)', async () => {
    const uhr = { t: 0 };
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t });
    const bloecke = [];
    sensor.bei('lage', (b) => bloecke.push(b));
    await sensor.verbinden();
    assert.equal(await sensor.starteLage(), true);
    uhr.t = 10_000; sensor.schritt();              // liegen
    uhr.t = 400_000; sensor.schritt();             // stehen
    assert.equal(bloecke[0].werte.length, 75);
    const [xL, , zL] = bloecke[0].werte, [xS, , zS] = bloecke[1].werte;
    assert.ok(zL > 900 && Math.abs(xL) < 100, 'Liegen');
    assert.ok(xS < -900 && Math.abs(zS) < 200, 'Stehen');
});

test('Übungs-Sensor: künstliches EKG in Blöcken wie vom Gurt – 130 Werte je Sekunde, lückenlos, eine hohe Zacke je Herzschlag', async () => {
    const uhr = { t: 1_000_000 };
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t });
    const bloecke = [], schlaege = [];
    sensor.bei('ekg', (b) => bloecke.push(b));
    sensor.bei('messung', (m) => schlaege.push(...m.rr));
    await sensor.verbinden();
    assert.equal(await sensor.starteEkg(), true);
    assert.equal(sensor.faehigkeiten.ekg, 'laeuft');
    for (let i = 0; i < 30; i++) { uhr.t += 1000; sensor.schritt(); }
    const werte = bloecke.flatMap((b) => [...b.werte]);
    assert.ok(Math.abs(werte.length - 30 * 130) <= 73, `Anzahl ${werte.length}`);
    assert.ok(bloecke.every((b) => b.werte.length === 73 && !b.luecke));
    for (let i = 1; i < bloecke.length; i++) assert.ok(Math.abs(bloecke[i].t - bloecke[i - 1].t - 73 * (1000 / 130)) < 0.01, 'Blöcke schließen lückenlos an');
    let zacken = 0;
    for (let i = 1; i < werte.length - 1; i++) if (werte[i] > 700 && werte[i] >= werte[i - 1] && werte[i] > werte[i + 1]) zacken++;
    assert.ok(Math.abs(zacken - schlaege.length) <= 2, `${zacken} Zacken bei ${schlaege.length} Schlägen`);
    await sensor.stoppeEkg();
    assert.equal(sensor.faehigkeiten.ekg, 'moeglich');
});
