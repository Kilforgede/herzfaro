// Prüft den eigenen Ablauf in der App (app.js): Schritte nach der Uhr, Wechsel zur geplanten Zeit, Marke je Schritt, Ende mit
// Angaben im Kopf, gemerkte Zusammenstellung. Gerät und Uhr sind Attrappen.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, visibilityState: 'visible' };
const { app } = await import('../app/js/app.js');
const { Quelle } = await import('../app/js/geraet/ereignisse.js');
const { msZuRr } = await import('../app/js/kern/hr-messung.js');

const echtJetzt = Date.now;
let uhr = 1_750_000_000_000;
Date.now = () => uhr;

class Gurt extends Quelle {
    art = 'gurt';
    async verbinden() { this.setzeZustand('verbunden'); }
    async trennen() { this.setzeZustand('getrennt'); }
    sende(sekunden) { for (let s = 0; s < sekunden; s++) { uhr += 1000; this.melde('messung', { t: uhr, puls: 60, rr: [msZuRr(1000 + (s % 3) * 15)] }); app._testTakt(); } }
}

test('Eigener Ablauf: liegen 1 → tief atmen → stehen 1, Wechsel zur geplanten Zeit, Marken, Protokoll-Angaben', async () => {
    await app.starte();
    const g = new Gurt();
    await app.verbinde(g);
    const beginn = uhr;
    await app.starteAblauf([{ art: 'liegen', min: 1 }, { art: 'atmen', min: 1 }, { art: 'stehen', min: 1 }, { art: 'quatsch' }]);
    assert.equal(app.test?.art, 'ablauf');
    assert.equal(app.test.schritte.length, 3);
    assert.deepEqual(app.einstellungen.ablauf.map((s) => s.art), ['liegen', 'atmen', 'stehen']);
    g.sende(61);
    assert.equal(app.test.phase, 1);
    assert.equal(app.test.wechsel[1], beginn + 60_000);
    g.sende(60);
    assert.equal(app.test.phase, 2);
    assert.equal(app.test.wechsel[2], beginn + 120_000);
    g.sende(60);
    for (let i = 0; i < 200 && app.ansicht !== 'detail'; i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.equal(app.test, null);
    const kopf = (await app.lager.listeAufzeichnungen()).find((k) => k.test?.art === 'ablauf');
    assert.equal(kopf.status, 'fertig');
    assert.deepEqual(kopf.test.wechsel, [beginn, beginn + 60_000, beginn + 120_000]);
    assert.equal(kopf.test.phase, undefined);
    assert.equal(kopf.test.taktFuer, undefined);
    assert.equal(kopf.test.abgebrochen, false);
    assert.deepEqual(kopf.marken.map((m) => m.text), ['Liegen', 'Tief atmen', 'Stehen']);
    await app.trenne();
    Date.now = echtJetzt;
});
