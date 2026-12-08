// Speichern über die Android-App (MainActivity.speichereTeil/speichereFertig): in Stücken, je Speichern eine eigene Nummer, und das
// Ergebnis kommt zurück – erst dann gilt eine Datei als gespeichert (Prüfung 08.12.2026: zwei Speichervorgänge verdarben sich).
import test from 'node:test';
import assert from 'node:assert/strict';

const dateien = new Map(), dialoge = [];
globalThis.HerzfaroAndroid = {
    speichereTeil(nr, b64, erster) { const neu = Buffer.from(b64, 'base64'); dateien.set(nr, erster ? neu : Buffer.concat([dateien.get(nr), neu])); return true; },
    speichereFertig(nr, name) { dialoge.push({ nr, name }); },
};
const { speichereNativ } = await import('../app/js/geraet/android-bruecke.js');

test('Speichern in der App: zwei Dateien hintereinander bleiben getrennt, Ergebnis je Datei', async () => {
    const a = new Uint8Array(2_500_000).map((_, i) => i & 255), b = new Uint8Array(10).fill(7);
    const pa = speichereNativ(a, 'a.herzfaro'), pb = speichereNativ(b, 'b.herzfaro');
    assert.equal(dialoge.length, 2);
    assert.notEqual(dialoge[0].nr, dialoge[1].nr);
    assert.deepEqual(new Uint8Array(dateien.get(dialoge[0].nr)), a);
    assert.deepEqual(new Uint8Array(dateien.get(dialoge[1].nr)), b);
    globalThis.__herzfaroGespeichert(dialoge[1].nr, null, false);       // abgebrochen
    globalThis.__herzfaroGespeichert(dialoge[0].nr, null, true);
    assert.equal(await pa, true);
    assert.equal(await pb, false);
    const pc = speichereNativ(new Uint8Array(0), 'leer.txt');
    globalThis.__herzfaroGespeichert(dialoge[2].nr, 'voll', false);
    await assert.rejects(pc, /voll/);
    assert.equal(dateien.get(dialoge[2].nr).length, 0);
});
