// Liest Aufzeichnungen zurück (speicher/rekorder.js: liesNachrichten) – künstliche Reihen.
import test from 'node:test';
import assert from 'node:assert/strict';

test('liesNachrichten lässt Nachrichten mit einer Zeit weit außerhalb der Aufzeichnung weg (z. B. 1970)', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { Rekorder, liesNachrichten } = await import('../app/js/speicher/rekorder.js');
    const { Quelle } = await import('../app/js/geraet/ereignisse.js');
    const lager = await new SpeicherLager().oeffne();
    let t = 1_750_000_000_000; const q = new Quelle();
    const r = new Rekorder({ lager, stueckMs: 0, jetzt: () => t });
    const kopf = await r.beginne(q);
    for (let i = 0; i < 20; i++) { t += 1000; q.melde('messung', { t: i === 10 ? 1 : t, puls: 70, rr: [] }); }
    await r.beende();
    const n = await liesNachrichten(lager, kopf.id);
    assert.equal(n.length, 19);
    assert.ok(n.every((x) => x.t > 1_000_000));
});

test('Aufzeichnung endet nie Jahre nach ihrem Beginn (Uhr des Geräts gesprungen)', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { Rekorder } = await import('../app/js/speicher/rekorder.js');
    const { Quelle } = await import('../app/js/geraet/ereignisse.js');
    const lager = await new SpeicherLager().oeffne();
    let t = 1_750_000_000_000; const q = new Quelle();
    const r = new Rekorder({ lager, stueckMs: 0, jetzt: () => t });
    const kopf = await r.beginne(q);
    for (let i = 0; i < 20; i++) { t += 1000; q.melde('messung', { t, puls: 70, rr: [] }); }
    const letzte = t;
    t += 5 * 365 * 86_400_000;               // Uhr springt fünf Jahre vor
    const fertig = await r.beende();
    assert.equal((fertig ?? await lager.liesAufzeichnung(kopf.id)).ende, letzte);
});

test('Laufende Aufzeichnung (ohne Ende): auch nach zurückgestellter Uhr bleiben alle Nachrichten', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { Rekorder, liesNachrichten } = await import('../app/js/speicher/rekorder.js');
    const { Quelle } = await import('../app/js/geraet/ereignisse.js');
    const lager = await new SpeicherLager().oeffne();
    let t = Date.now() + 3600_000;               // Aufzeichnung lief mit vorgehender Uhr
    const q = new Quelle(), r = new Rekorder({ lager, stueckMs: 0, jetzt: () => t });
    const kopf = await r.beginne(q);
    for (let i = 0; i < 10; i++) { t += 1000; q.melde('messung', { t, puls: 70, rr: [] }); }
    await r.sichere();
    assert.equal((await liesNachrichten(lager, kopf.id)).length, 10);
});
