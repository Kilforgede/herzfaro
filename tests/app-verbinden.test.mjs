// Prüft die Verbindungs-Handlung der App: Nach einem gescheiterten Verbinden wird die Quelle beendet, und was sie danach
// noch meldet, kommt nicht mehr in Anzeige oder Aufzeichnung (sonst doppelte Werte, wenn sie von sich aus wieder verbindet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../app/js/app.js';
import { Quelle } from '../app/js/geraet/ereignisse.js';

// app.starte() hört auf Ereignisse des Fensters und der Seite – in Node genügen Attrappen.
globalThis.addEventListener = globalThis.addEventListener || (() => {});
globalThis.document = globalThis.document || { addEventListener() {}, visibilityState: 'visible' };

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

// Die Sperre „eine Aufzeichnung je Gerät“ (navigator.locks, in Node wie im Browser): Ihr Nehmen dauert. Ein zweiter Tipp darf die
// gehaltene Sperre nicht verlieren, und reißt in der Wartezeit die Verbindung ab, beginnt keine Messung mit dem getrennten Gurt.
// Verbunden, ohne dass „Sofort aufzeichnen“ schon eine Aufzeichnung begonnen hat.
async function verbundenOhneAufnahme() {
    if (!app.rekorder) await app.starte();
    const q = new Steuerbar(); const laeuft = app.verbinde(q); q.ok(); await laeuft;
    if (app.zeichnetAuf) await app.beendeAufzeichnung({ verwerfen: true });
    return q;
}
const sperreFrei = () => new Promise((ok) => navigator.locks.request('herzspur-aufzeichnung', { ifAvailable: true }, (s) => ok(!!s)));

test('Zweimal schnell „Aufzeichnen“: eine Aufzeichnung, kein falscher Hinweis, die Sperre bleibt in der Hand', async () => {
    if (!app.rekorder) await app.starte();
    const q = await verbundenOhneAufnahme();
    if (app.zeichnetAuf) await app.beendeAufzeichnung({ verwerfen: true });
    app.hinweise = [];
    await Promise.all([app.starteAufzeichnung(), app.starteAufzeichnung()]);
    assert.equal(app.zeichnetAuf, true);
    assert.ok(!app.hinweise.some((h) => h.art === 'anderes-fenster' || h.art === 'speicher-voll'), JSON.stringify(app.hinweise));
    assert.equal(await sperreFrei(), false, 'die Sperre ist gehalten, solange aufgezeichnet wird');
    await app.beendeAufzeichnung({ verwerfen: true });
    assert.equal(await sperreFrei(), true, 'nach dem Ende wieder frei');
    await app.starteAufzeichnung();
    assert.equal(app.zeichnetAuf, true, 'die nächste Aufzeichnung beginnt');
    await app.beendeAufzeichnung({ verwerfen: true });
    await app.trenne();
});

test('Verbindung reißt ab, während die Sperre für eine geführte Messung genommen wird: keine Messung, Sperre frei', async () => {
    if (!app.rekorder) await app.starte();
    const q = await verbundenOhneAufnahme();
    if (app.zeichnetAuf) await app.beendeAufzeichnung({ verwerfen: true });
    // Kurz hält „jemand“ die Sperre – die App versucht es nach 20 und 100 ms erneut; in der Zeit reißt die Verbindung ab.
    let gib; const gehalten = new Promise((ok) => navigator.locks.request('herzspur-aufzeichnung', () => { ok(); return new Promise((g) => { gib = g; }); }));
    await gehalten;
    const start = app.starteTest({ variante: 'frei' });
    await new Promise((ok) => setTimeout(ok, 5));
    q.zustand = 'getrennt';
    gib();
    await start;
    assert.equal(app.test, null, 'keine Messung mit dem getrennten Gurt');
    assert.equal(app.zeichnetAuf, false);
    assert.equal(await sperreFrei(), true, 'die Sperre ist wieder frei');
    await app.trenne();
});

test('Abschließen scheitert (Speicher voll): Hinweis, die Sperre wird trotzdem frei, die nächste Aufzeichnung geht', async () => {
    if (!app.rekorder) await app.starte();
    const q = await verbundenOhneAufnahme();
    await app.starteAufzeichnung();
    assert.equal(app.zeichnetAuf, true);
    const echt = app.rekorder.beende;
    app.rekorder.beende = async function () { await echt.call(this); throw new Error('QuotaExceededError'); };
    app.hinweise = [];
    try { assert.equal(await app.beendeAufzeichnung(), null); } finally { app.rekorder.beende = echt; }
    assert.ok(app.hinweise.some((h) => h.art === 'speicher-voll'));
    assert.equal(await sperreFrei(), true);
    await app.starteAufzeichnung();
    assert.equal(app.zeichnetAuf, true, 'die nächste beginnt');
    await app.beendeAufzeichnung({ verwerfen: true });
    await app.trenne();
});

test('Verbindung reißt ab, während die Aufzeichnung einer geführten Messung angelegt wird: verworfen, keine Messung, Sperre frei', async () => {
    if (!app.rekorder) await app.starte();
    const q = await verbundenOhneAufnahme();
    const echt = app.rekorder.beginne, vorher = (await app.lager.listeAufzeichnungen()).length;
    app.rekorder.beginne = async function (...a) { const k = await echt.apply(this, a); q.zustand = 'getrennt'; return k; };
    try { await app.starteTest({ variante: 'frei' }); } finally { app.rekorder.beginne = echt; }
    assert.equal(app.test, null);
    assert.equal(app.zeichnetAuf, false);
    assert.equal((await app.lager.listeAufzeichnungen()).length, vorher, 'die eben begonnene ist verworfen');
    assert.equal(await sperreFrei(), true);
    await app.trenne();
});

test('Zweimal zugleich beenden: einmal abgeschlossen, beide kommen zurück, Sperre frei', async () => {
    if (!app.rekorder) await app.starte();
    const q = await verbundenOhneAufnahme();
    await app.starteAufzeichnung({ art: 'Probe' });
    const echt = app.rekorder.beende; let n = 0;
    app.rekorder.beende = function () { n++; return echt.call(this); };
    try {
        const [a, b] = await Promise.all([app.beendeAufzeichnung(), app.beendeAufzeichnung()]);
        assert.equal(n, 1);
        assert.ok(a && a.art === 'Probe');
        assert.equal(b, null);
        await app.lager.loescheAufzeichnung(a.id);
    } finally { app.rekorder.beende = echt; }
    assert.equal(await sperreFrei(), true);
    await app.trenne();
});
