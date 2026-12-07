import test from 'node:test';
import assert from 'node:assert/strict';

test('glaette: je Abschnitt Mittel, niedrigster und höchster Wert; Abschnitt passend zur Breite; Lücke bricht die Linie', async () => {
    const { glaette } = await import('../app/js/kern/skala.js');
    const T = 1_750_000_000_000 - (1_750_000_000_000 % 3_600_000);         // volle Stunde
    const punkte = [];
    for (let s = 0; s < 3600; s++) if (s < 1800 || s >= 1900) punkte.push({ t: T + s * 1000, w: s % 60 === 30 ? 120 : 80 });
    const g = glaette(punkte, { von: T, bis: T + 3_600_000, spalten: 200, lueckeMs: 15_000 });
    assert.equal(g.eimerMs, 60_000);                                       // 60 Abschnitte × 3 px ≤ 200 px
    assert.equal(g.punkte[0].t, T + 30_000);
    assert.equal(g.punkte[0].min, 80); assert.equal(g.punkte[0].max, 120);
    assert.ok(Math.abs(g.punkte[0].w - (59 * 80 + 120) / 60) < 1e-9);
    assert.equal(g.luecken.length, 1);
    assert.ok(g.punkte.find((p) => p.t > T + 1_800_000).bruch);
    assert.equal(glaette(punkte, { von: T, bis: T + 3_600_000, spalten: 1000, lueckeMs: 15_000 }).eimerMs, 15_000);
});
