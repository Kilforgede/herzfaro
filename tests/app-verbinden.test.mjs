// Prüft die Verbindungs-Handlung der App: Nach einem gescheiterten Verbinden wird die Quelle beendet, und was sie danach
// noch meldet, kommt nicht mehr in Anzeige oder Aufzeichnung (sonst doppelte Werte, wenn sie von sich aus wieder verbindet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../app/js/app.js';
import { Quelle } from '../app/js/geraet/ereignisse.js';

test('Verbinden scheitert: Quelle wird getrennt, ihre späteren Meldungen zählen nicht', async () => {
    class Kaputt extends Quelle {
        art = 'gurt'; getrennt = 0;
        async verbinden() { throw Object.assign(new Error('weg'), { name: 'NetworkError' }); }
        async trennen() { this.getrennt++; }
    }
    const q = new Kaputt();
    await app.verbinde(q, { leise: true });
    assert.equal(q.getrennt, 1);
    assert.equal(app.quelle, null);
    q.melde('messung', { t: Date.now(), puls: 80, rr: [800] });
    q.melde('hinweis', { art: 'verbindung-wieder-da' });
    assert.equal(app.pulsPunkte.length, 0);
    assert.equal(app.juengste.length, 0);
    assert.ok(!app.hinweise.some((h) => h.art === 'verbindung-wieder-da'));
});

// Stilles Verbinden beim Öffnen (Android-App, #26): bis es steht Startseite, Hinweise des Starts bleiben, keine Aufnahme von selbst;
// ein Tipp auf Verbinden bricht es ab, und sein spätes Scheitern ändert an der neuen Quelle nichts.
class Steuerbar extends Quelle {
    art = 'bluetooth'; getrennt = 0; zustand = 'getrennt';
    constructor() { super(); this.fertig = new Promise((ok, nein) => { this.ok = ok; this.nein = nein; }); }
    async verbinden() { this.zustand = 'verbinde'; await this.fertig; this.zustand = 'verbunden'; }
    async trennen() { this.getrennt++; this.zustand = 'getrennt'; this.nein(Object.assign(new Error('abgebrochen'), { name: 'NetworkError' })); }
    get faehigkeiten() { return { ekg: 'nein', lage: 'nein' }; }
}

test('Stilles Verbinden: Startseite bis verbunden, Hinweise bleiben, keine Aufnahme von selbst', async () => {
    app.aendereEinstellung({ sofort: true });
    app.hinweise = [{ art: 'unterbrochen-abgeschlossen' }];
    const q = new Steuerbar();
    const laeuft = app.verbinde(q, { still: true });
    q.melde('hinweis', { art: 'verbindung-verloren' });
    assert.ok(!app.hinweise.some((h) => h.art === 'verbindung-verloren'), 'beim stillen Aufbau kein Hinweis');
    assert.equal(app.quelle, q);
    assert.equal(app.verbunden, false, 'Startseite, solange es nicht steht');
    assert.ok(app.hinweise.some((h) => h.art === 'unterbrochen-abgeschlossen'));
    q.ok();
    await laeuft;
    assert.equal(app.verbunden, true);
    assert.equal(app.zeichnetAuf, false, 'aufgezeichnet wird erst nach Tipp');
    let werte = 0; const weg = app.bei('werte', () => werte++);
    await new Promise((ok) => setTimeout(ok, 1300));
    weg?.();
    assert.ok(werte >= 1, 'der Sekundentakt läuft (geführte Messungen gehen weiter)');
    await app.trenne();
});

test('Stilles Verbinden: Tipp auf Verbinden bricht es ab – sein Scheitern lässt die neue Quelle in Ruhe', async () => {
    const still = new Steuerbar(), hand = new Steuerbar();
    const leise = app.verbinde(still, { still: true });
    const vonHand = app.verbinde(hand);
    hand.ok();
    await Promise.all([leise, vonHand]);
    assert.equal(still.getrennt, 1, 'nur einmal getrennt – ein zweites Trennen träfe die neue Verbindung');
    assert.equal(app.quelle, hand);
    assert.equal(app.verbunden, true);
    await app.trenne();
});

test('Verbinden scheitert, nachdem schon eine geführte Messung lief: Test abgebrochen, der nächste lässt sich starten', async () => {
    globalThis.addEventListener = globalThis.addEventListener || (() => {});
    globalThis.document = globalThis.document || { addEventListener() {}, visibilityState: 'visible' };
    if (!app.rekorder) await app.starte();
    const q = new Steuerbar();
    const laeuft = app.verbinde(q);
    q.zustand = 'verbinde';
    await app.starteTest({ variante: 'frei' });
    assert.ok(app.test, 'Test läuft während des Aufbaus');
    q.nein(Object.assign(new Error('weg'), { name: 'NetworkError' }));
    await laeuft;
    assert.equal(app.test, null);
    assert.equal(app.quelle, null);
    assert.equal(app.zeichnetAuf, false);
});

test('Hinweise „Verbindung verloren“ und „wieder da“ schließen einander aus', () => {
    app.hinweise = [];
    app.hinweis('verbindung-verloren');
    app.hinweis('verbindung-wieder-da');
    app.hinweis('verbindung-verloren');
    assert.deepEqual(app.hinweise.map((h) => h.art), ['verbindung-verloren']);
    app.hinweis('verbindung-wieder-da');
    assert.deepEqual(app.hinweise.map((h) => h.art), ['verbindung-wieder-da']);
    app.hinweise = [];
});
