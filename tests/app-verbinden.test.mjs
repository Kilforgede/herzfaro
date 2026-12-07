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
