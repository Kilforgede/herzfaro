// Schlafphasen mit der Aufzeichnung speichern (ui/schlafmodell.js): einmal gerechnet, beim nächsten Öffnen aus kopf.schlafphasen –
// nur für dasselbe Modell und dieselbe Schlagfolge, nur bei abgeschlossenen Aufzeichnungen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladeModell } from '../app/js/kern/schlafphasen.js';
import { schlafPhasen, modellKennung } from '../app/js/ui/schlafmodell.js';

const modell = ladeModell(JSON.parse(readFileSync(new URL('../app/daten/schlafmodell.json', import.meta.url))));
const von = Date.UTC(2026, 11, 7, 22), bis = von + 4 * 3600_000;
const t = []; for (let z = von, k = 0; z < bis; k++) { t.push(z); z += 950 + 60 * Math.sin(k / 9); }
const reihe = { t: Float64Array.from(t) };

test('Schlafphasen: gespeichert und beim nächsten Mal ohne Rechnen dasselbe', async () => {
    const kopf = { status: 'fertig' };
    const gespeichert = [];
    const erst = await schlafPhasen(modell, 'a1', reihe, [{ von, bis }], { kopf, speichere: async (teil) => { gespeichert.push(teil); Object.assign(kopf, teil); } });
    await new Promise((ok) => setImmediate(ok));
    assert.equal(gespeichert.length, 1);
    assert.equal(kopf.schlafphasen.v, modellKennung(modell));
    assert.equal(kopf.schlafphasen.n, reihe.t.length);
    // Ein Modell, das beim Rechnen scheitern würde: es darf nicht gerechnet werden (neuer Schlüssel, also nicht aus dem Gemerkten der Sitzung)
    const kaputt = { ...modell, gewichte: null };
    const zweit = await schlafPhasen({ ...kaputt, fassung: modell.fassung, pruefung: modell.pruefung, gewichte: { 'aus.bias': modell.gewichte['aus.bias'] } }, 'a2', reihe, [{ von, bis }], { kopf, speichere: async () => assert.fail('nicht neu speichern') });
    const a = erst.get(`${von}|${bis}`), b = zweit.get(`${von}|${bis}`);
    assert.deepEqual([...b.epochen], [...a.epochen]);
    assert.deepEqual(b.minuten, a.minuten);
    assert.equal(b.auswertbar, a.auswertbar);
});

test('Schlafphasen: laufende Aufzeichnung wird nicht beschrieben; andere Schlagfolge rechnet neu', async () => {
    let geschrieben = 0;
    await schlafPhasen(modell, 'b1', reihe, [{ von, bis }], { kopf: { status: 'laeuft' }, speichere: async () => { geschrieben++; } });
    assert.equal(geschrieben, 0);
    const kopf = { status: 'fertig', schlafphasen: { v: modellKennung(modell), n: 5, liste: [[von, bis, 1, 'AAAA']] } };
    const r = await schlafPhasen(modell, 'b2', reihe, [{ von, bis }], { kopf, speichere: async () => { geschrieben++; } });
    assert.equal(geschrieben, 1, 'veraltete Ablage (andere Anzahl Schläge) wird ersetzt');
    assert.ok(r.get(`${von}|${bis}`).epochen.length > 400);
});
