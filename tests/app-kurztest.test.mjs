// Prüft den Ablauf der kurzen geführten Messungen in der App (app.js): Start, Phasenwechsel nach der Uhr, Ende mit Protokoll-Angaben
// im Kopf der Aufzeichnung, Abbruch. Gerät und Uhr sind Attrappen; die Uhr wird über Date.now gestellt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../app/js/app.js';
import { Quelle } from '../app/js/geraet/ereignisse.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

// Die App will in starte() Fenster-Ereignisse anmelden – hier gibt es kein Fenster.
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, visibilityState: 'visible' };
const echtJetzt = Date.now;
let uhr = 1_750_000_000_000;
Date.now = () => uhr;

class Gurt extends Quelle {
    art = 'gurt';
    async verbinden() { this.setzeZustand('verbunden'); }
    async trennen() { this.setzeZustand('getrennt'); }
    sende(sekunden) { for (let s = 0; s < sekunden; s++) { uhr += 1000; this.melde('messung', { t: uhr, puls: 60, rr: [msZuRr(1000 + (s % 3) * 15)], kontakt: true }); app._testTakt(); } }
}

test('Ruhemessung: einschwingen → messen → von selbst fertig; Kopf mit Angaben, Haltung wie gewählt', async () => {
    await app.starte();
    const g = new Gurt();
    await app.verbinde(g);
    assert.ok(app.verbunden);
    await app.starteKurztest({ art: 'ruhe', haltung: 'liegend' });
    assert.equal(app.test?.art, 'ruhe');
    assert.equal(app.test.phase, 'einschwingen');
    g.sende(95);
    assert.equal(app.test.phase, 'messen');
    g.sende(120);
    for (let i = 0; i < 200 && app.ansicht !== 'detail'; i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.equal(app.test, null);
    const kopf = (await app.lager.listeAufzeichnungen()).find((k) => k.test?.art === 'ruhe');
    assert.equal(kopf.test.haltung, 'liegend');
    assert.equal(kopf.test.abgebrochen, false);
    assert.ok(kopf.test.ende - kopf.test.beginn >= 210_000);
    assert.equal(kopf.status, 'fertig');
    assert.equal(app.ansicht, 'detail');
});

test('Tiefes Atmen: ruhig → atmen; Abbrechen beendet die Messung und vermerkt es', async () => {
    const g = app.quelle;
    await app.starteKurztest({ art: 'atmen', haltung: 'sitzend' });
    assert.equal(app.test?.phase, 'ruhig');
    g.sende(61);
    assert.equal(app.test.phase, 'atmen');
    await app.beendeTest({ abgebrochen: true });
    assert.equal(app.test, null);
    const kopf = (await app.lager.listeAufzeichnungen()).find((k) => k.test?.art === 'atmen');
    assert.equal(kopf.test.abgebrochen, true);
    assert.ok(app.hinweise.some((h) => h.art === 'kurz-abgebrochen'));
    await app.trenne();
    Date.now = echtJetzt;
});
