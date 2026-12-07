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

test('eigene Schlagabstand-Datei wieder einlesen: Lücke bleibt Lücke, Zeiten stimmen, Startzeit aus dem Dateinamen', async () => {
    const { alsNachrichtenMitLuecken, startAusDateiname } = await import('../app/js/kern/fremddatei.js');
    const { bildeSchlaege } = await import('../app/js/kern/schlagreihe.js');
    const nachrichten = []; let t = T0;
    for (let s = 1; s <= 200; s++) { if (s === 100) t += 20_000; t += 1000; nachrichten.push({ t, puls: 60, rr: [msZuRr(1000)] }); }
    const { text } = schlagabstaendeAlsText(nachrichten, { beginn: T0 });
    const ein = liesSchlagabstaende(text);
    assert.equal(ein.laeufe.length >= 2, true);
    const zurueck = bildeSchlaege(alsNachrichtenMitLuecken(ein, T0)), vorher = bildeSchlaege(nachrichten);
    assert.equal(zurueck.t.length, vorher.t.length);
    for (let i = 0; i < vorher.t.length; i++) assert.ok(Math.abs(zurueck.t[i] - vorher.t[i]) < 5, `Schlag ${i}: ${zurueck.t[i] - vorher.t[i]} ms`);
    assert.deepEqual([...zurueck.nachLuecke].map((x, i) => (x ? i : -1)).filter((i) => i > 0), [...vorher.nachLuecke].map((x, i) => (x ? i : -1)).filter((i) => i > 0));
    assert.equal(startAusDateiname('herzfaro-schlagabstaende-2026-12-07_06-30-15.txt'), new Date(2026, 11, 7, 6, 30, 15).getTime());
});
