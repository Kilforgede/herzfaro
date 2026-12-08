// Schlafphasen-Modell (kern/schlafphasen.js): rechnet genau wie die Python-Fassung, mit der es trainiert wurde
// (tools/schlafmodell/vergleich.py erzeugt die Vergleichswerte aus einer künstlichen Schlagfolge – keine echten Daten).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hfReihe, ladeModell, stufen, phasenImZeitraum, STUFEN } from '../app/js/kern/schlafphasen.js';

const modellJson = JSON.parse(readFileSync(new URL('../app/daten/schlafmodell.json', import.meta.url)));
const v = JSON.parse(readFileSync(new URL('./daten/schlafphasen-vergleich.json', import.meta.url)));
function schlaege() {
    let t = 0; const aus = [];
    for (let i = 0; i < 30000; i++) {
        let rr = 0.9 + 0.1 * Math.sin(i / 7) + 0.05 * Math.sin(i / 53) + 0.08 * Math.sin(i / 1500);
        if (i % 997 === 0) rr *= 1.6;
        t += rr;
        if (i >= 9000 && i < 9040) continue;
        aus.push(Math.round(t * 1e4) / 1e4);
    }
    return aus;
}

test('Schlafphasen: Herzfrequenz-Reihe und Modell wie in Python', () => {
    const s = schlaege(), m = ladeModell(modellJson);
    assert.equal(s.length, v.anzahl);
    const x = hfReihe(s, v.dauer, m.kanaele === 3);
    assert.equal(x.gueltig.reduce((a, b) => a + b, 0), v.gueltig);
    v.hf.forEach((w, i) => assert.ok(Math.abs(x.hf[i * 97] - w) < 1e-4, `hf ${i}`));
    const p = stufen(m, x);
    assert.equal(p.length, v.epochen);
    v.p.forEach((r, i) => r.forEach((w, c) => assert.ok(Math.abs(p[i * 7][c] - w) < 1e-3, `p ${i} ${c}: ${p[i * 7][c]} statt ${w}`)));
    const stufe = p.map((w) => w.indexOf(Math.max(...w)));
    const gleich = stufe.filter((s0, i) => s0 === v.stufe[i]).length;
    assert.ok(gleich >= p.length - 2, `${gleich} von ${p.length} gleich`);
});

test('Schlafphasen: im Zeitraum – Minuten je Stufe, Lücken bleiben leer, zu wenig Gültiges ist nicht auswertbar', () => {
    const m = ladeModell(modellJson), von = Date.UTC(2026, 11, 7, 22), s = schlaege();
    const reihe = { t: Float64Array.from(s, (x) => von + x * 1000) };
    const bis = von + 6 * 3600_000;
    const ph = phasenImZeitraum(m, reihe, von, bis);
    assert.equal(ph.epochen.length, 720);
    assert.ok(ph.auswertbar);
    const summe = Object.values(ph.minuten).reduce((a, b) => a + b, 0), leer = ph.epochen.filter((e) => e === 255).length;
    assert.equal(summe, (720 - leer) / 2);
    assert.ok(ph.epochen.every((e) => e === 255 || e < STUFEN.length));
    // nur jeder 10. Schlag: kaum gültige Abstände
    const duenn = { t: reihe.t.filter((_, i) => i % 10 === 0) };
    assert.equal(phasenImZeitraum(m, duenn, von, bis).auswertbar, false);
});
