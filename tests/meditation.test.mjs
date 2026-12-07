// Prüft das Messprotokoll der geführten Meditation an einer künstlichen Reihe mit bekanntem Verlauf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { werteMeditationAus, saeubereMeditation } from '../app/js/kern/meditation.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const T0 = 1_750_000_000_000;
// Puls fällt über die Zeit von 75 auf 60, die Atemschwingung der Schlagabstände wächst von klein auf groß.
function nachrichten(sekunden, { mitAbstaenden = true } = {}) {
    const aus = [];
    let naechster = 800, schlag = 0;
    for (let s = 1; s <= sekunden; s++) {
        const rr = [];
        let letzter = 0;
        while (naechster <= s * 1000) {
            const anteil = naechster / (sekunden * 1000), mittel = 800 + 200 * anteil, hub = 10 + 50 * anteil;
            letzter = Math.round(mittel + hub * Math.sin((2 * Math.PI * naechster) / 4700) + (schlag++ % 3) - 1);
            rr.push(msZuRr(letzter)); naechster += letzter;
        }
        aus.push({ t: T0 + s * 1000, puls: Math.round(60000 / (800 + 200 * (s / sekunden))), rr: mitAbstaenden ? rr : [] });
    }
    return aus;
}

test('Meditation: Anfang und Ende je 2 Minuten, dazu jede Minute – Puls sinkt, Schwankung wächst wie in der künstlichen Reihe', () => {
    const e = werteMeditationAus(nachrichten(600), { von: T0, bis: T0 + 600_000 });
    assert.equal(e.dauerS, 600);
    assert.equal(e.minuten.length, 10);
    assert.ok(Math.abs(e.anfang.puls - 73) < 2.5, `Anfang ${e.anfang.puls}`);
    assert.ok(Math.abs(e.ende.puls - 61) < 2.5, `Ende ${e.ende.puls}`);
    assert.ok(e.ende.rmssd > 2 * e.anfang.rmssd, `RMSSD ${e.anfang.rmssd} → ${e.ende.rmssd}`);
    assert.ok(e.minuten[0].puls > e.minuten[9].puls + 8 && e.minuten[9].rmssd > e.minuten[0].rmssd);
    assert.equal(e.ausSchlagabstaenden, true);
});

test('Meditation: kürzer als 4 Minuten – kein Anfang/Ende; Gurt ohne Schlagabstände – Puls ja, Schwankung nein', () => {
    const kurz = werteMeditationAus(nachrichten(200), { von: T0, bis: T0 + 200_000 });
    assert.equal(kurz.anfang, null);
    assert.equal(kurz.ende, null);
    assert.deepEqual(kurz.minuten.map((m) => m.minute), [1, 2, 3]);
    const ohne = werteMeditationAus(nachrichten(600, { mitAbstaenden: false }), { von: T0, bis: T0 + 600_000 });
    assert.equal(ohne.ausSchlagabstaenden, false);
    assert.ok(Math.abs(ohne.anfang.puls - 73) < 2.5 && ohne.anfang.rmssd === null && ohne.minuten[4].rmssd === null);
    const leer = werteMeditationAus([], { von: T0, bis: T0 + 600_000 });
    assert.equal(leer.anfang.puls, null);
});

test('Meditation: Angaben werden gesäubert', () => {
    assert.deepEqual(saeubereMeditation({ art: 'atem', beginn: 5, ende: 'x', vollstaendig: 'ja', fremd: 1 }), { art: 'atem', beginn: 5, ende: null, vollstaendig: false });
    assert.equal(saeubereMeditation({ art: 'yoga', beginn: 5 }), null);
    assert.equal(saeubereMeditation({ art: 'koerper' }), null);
    assert.equal(saeubereMeditation(null), null);
});

test('Meditation aus einer Sicherung: ein unsinniges Ende wird verworfen, die Minuten-Reihe bleibt begrenzt', () => {
    assert.equal(saeubereMeditation({ art: 'atem', beginn: T0, ende: 9e15 }).ende, null);
    assert.equal(saeubereMeditation({ art: 'atem', beginn: T0, ende: T0 - 5 }).ende, null);
    assert.equal(saeubereMeditation({ art: 'atem', beginn: T0, ende: T0 + 300_000 }).ende, T0 + 300_000);
    assert.ok(werteMeditationAus([], { von: T0, bis: 9e15 }).minuten.length <= 360);
});
