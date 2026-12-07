import test from 'node:test';
import assert from 'node:assert/strict';
import { schlagabstaendeAlsText } from '../app/js/kern/rrdatei.js';
import { liesSchlagabstaende } from '../app/js/kern/fremddatei.js';
import { msZuRr, rrZuMs } from '../app/js/kern/hr-messung.js';

const T0 = 1_750_000_000_000;

test('Schlagabstände als Text: eine Zeile je Schlag, Werte genau wie vom Gurt, Lücke markiert; Herzfaro liest die Datei wieder ein', () => {
    const roh = [];
    let t = T0;
    for (let s = 1; s <= 120; s++) {
        if (s === 60) { t += 10_000; continue; }                        // 10 s ohne Nachricht → Lücke
        const ms = 900 + (s % 5) * 20;
        roh.push(msZuRr(ms)); t += 1000;
    }
    const nachrichten = []; t = T0;
    let k = 0;
    for (let s = 1; s <= 120; s++) {
        if (s === 60) { t += 10_000; continue; }
        t += 1000; nachrichten.push({ t, puls: 65, rr: [roh[k++]] });
    }
    const { text, schlaege } = schlagabstaendeAlsText(nachrichten, { beginn: T0, kopfzeilen: ['Herzfaro – Test'] });
    const zeilen = text.trim().split('\n');
    assert.equal(zeilen[0], '# Herzfaro – Test');
    assert.equal(zeilen[1], 'Time (s)\tRR (ms)\tGap before');
    assert.equal(schlaege, roh.length);
    assert.equal(zeilen.length - 2, roh.length);
    assert.deepEqual(zeilen.slice(2).map((z) => Number(z.split('\t')[1])), roh.map((r) => Number(rrZuMs(r).toFixed(3))));
    assert.ok(zeilen.slice(2).some((z) => z.endsWith('\t1')));
    const ein = liesSchlagabstaende(text);
    assert.equal(ein.einheit, 'ms');
    assert.equal(ein.spalte, 'RR (ms)');
    assert.deepEqual(ein.abstaendeMs.map(msZuRr), roh);
});
