// Prüft die Auswertung der geführten Messung „Liegen und Stehen“ an künstlichen Reihen mit bekanntem Verlauf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { werteStehtestAus, saeubereTest, STEHEN_MS } from '../app/js/kern/stehtest.js';
import { erzeugeSchlaege } from '../app/js/kern/simulation.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const BEGINN = 1_750_000_000_000;

// Nachrichten wie vom Gurt: jede Sekunde eine. liegenS Sekunden liegen, dann stehen.
function nachrichtenFuer({ liegenS = 300, stehenS = 600, ruhepuls = 62, anstieg = 24, mitAbstaenden = true, ausfall = null }) {
    const quelle = erzeugeSchlaege({ saat: 7, ruhepuls, anstieg, ablauf: [{ lage: 'liegen', dauerS: liegenS }, { lage: 'stehen', dauerS: 100_000 }] });
    const nachrichten = [];
    let naechster = quelle.next().value;
    for (let s = 1; s <= liegenS + stehenS; s++) {
        const rr = [];
        let puls = 0;
        while (naechster.tMs <= s * 1000) { rr.push(msZuRr(naechster.rrMs)); puls = Math.round(60000 / naechster.rrMs); naechster = quelle.next().value; }
        if (ausfall && s >= ausfall[0] && s < ausfall[1]) continue;
        nachrichten.push({ t: BEGINN + s * 1000, puls: puls || ruhepuls, rr: mitAbstaenden ? rr : [] });
    }
    return nachrichten;
}
const zeiten = (liegenS = 300, stehenS = 600) => ({ liegenAb: BEGINN, stehenAb: BEGINN + liegenS * 1000, ende: BEGINN + (liegenS + stehenS) * 1000 });

test('Stehtest: Liegepuls, zehn Stehminuten, Änderung – passend zum bekannten Verlauf der künstlichen Reihe', () => {
    const e = werteStehtestAus(nachrichtenFuer({}), zeiten());
    assert.equal(e.vollstaendig, true);
    assert.equal(e.liegenDauerS, 300);
    assert.equal(e.stehenDauerS, 600);
    assert.ok(Math.abs(e.liegen.puls - 62) < 2.5, `Liegepuls ${e.liegen.puls}`);
    assert.equal(e.minuten.length, 10);
    assert.deepEqual(e.minuten.map((m) => m.minute), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const m of e.minuten.slice(2)) {
        assert.ok(Math.abs(m.puls - 86) < 3, `Minute ${m.minute}: ${m.puls}`);
        assert.ok(Math.abs(m.aenderung - 24) < 3.5, `Minute ${m.minute}: +${m.aenderung}`);
        assert.ok(m.abdeckung > 0.95);
    }
    assert.ok(e.groessteAenderung.minute >= 2 && Math.abs(e.groessteAenderung.wert - 24) < 4);
    assert.ok(e.anfang.hoechsterPuls > 86 && e.anfang.nachS > 5 && e.anfang.nachS < 40, 'der kurze Überschwinger nach dem Aufstehen steht bei der Anfangsreaktion');
    assert.equal(e.ausSchlagabstaenden, true);
});

test('Stehtest: die erste Minute geht nicht in die größte Änderung ein', () => {
    const e = werteStehtestAus(nachrichtenFuer({ anstieg: 4 }), zeiten());      // kleiner Daueranstieg, aber Überschwinger in Minute 1
    assert.ok(e.minuten[0].aenderung > e.groessteAenderung.wert || e.groessteAenderung.minute >= 2);
    assert.ok(e.groessteAenderung.minute >= 2);
});

test('Stehtest: abgebrochen nach gut drei Minuten Stehen – nur volle Minuten, als unvollständig gekennzeichnet', () => {
    const e = werteStehtestAus(nachrichtenFuer({ stehenS: 200 }), zeiten(300, 200));
    assert.equal(e.vollstaendig, false);
    assert.equal(e.stehenDauerS, 200);
    assert.deepEqual(e.minuten.map((m) => m.minute), [1, 2, 3]);
});

test('Stehtest: noch im Liegen abgebrochen – Liegepuls ja, Stehminuten keine', () => {
    const e = werteStehtestAus(nachrichtenFuer({ liegenS: 200, stehenS: 0 }), { liegenAb: BEGINN, stehenAb: null, ende: BEGINN + 200_000 });
    assert.ok(e.liegen.puls > 55 && e.liegen.puls < 70);
    assert.deepEqual(e.minuten, []);
    assert.equal(e.groessteAenderung, null);
    assert.equal(e.anfang.hoechsterPuls, null);
});

test('Stehtest: eine Minute ohne Signal ist „nicht auswertbar“ (kein Wert), die anderen bleiben', () => {
    const e = werteStehtestAus(nachrichtenFuer({ ausfall: [300 + 240, 300 + 300] }), zeiten());
    assert.equal(e.minuten[4].puls, null);
    assert.equal(e.minuten[4].aenderung, null);
    assert.ok(e.minuten[4].abdeckung < 0.2);
    assert.ok(e.minuten[3].puls > 80 && e.minuten[5].puls > 80);
});

test('Stehtest: Gurt ohne Schlagabstände – Auswertung aus den Pulswerten', () => {
    const e = werteStehtestAus(nachrichtenFuer({ mitAbstaenden: false }), zeiten());
    assert.equal(e.ausSchlagabstaenden, false);
    assert.ok(Math.abs(e.liegen.puls - 62) < 3);
    assert.ok(Math.abs(e.minuten[6].aenderung - 24) < 4);
});

test('Stehtest: länger als 10 Minuten gestanden – gewertet werden nur die ersten zehn', () => {
    const e = werteStehtestAus(nachrichtenFuer({ stehenS: 900 }), zeiten(300, 900));
    assert.equal(e.minuten.length, 10);
    assert.equal(e.stehenDauerS, STEHEN_MS / 1000);
});

test('Stehtest: Angaben werden gesäubert (auch aus fremden Sicherungen)', () => {
    const t = saeubereTest({ art: 'stehen', variante: 'kopfüber', liegenAb: 1000, stehenAb: 'gleich', abgebrochen: 'ja', abbruchGrund: 'x'.repeat(999),
        umstaende: ['nuechtern', 7, 'y'.repeat(200)], blutdruck: [{ t: 2000, sys: 118.4, dia: 76, wann: 'stehen-1' }, { t: 3000, sys: 'hoch', dia: 80 }, null], fremd: 1 });
    assert.equal(t.variante, 'frei');
    assert.equal(t.stehenAb, null);
    assert.equal(t.abgebrochen, false);
    assert.equal(t.abbruchGrund.length, 200);
    assert.deepEqual(t.umstaende.map((u) => u.length), [9, 60]);
    assert.deepEqual(t.blutdruck, [{ t: 2000, sys: 118, dia: 76, wann: 'stehen-1' }]);
    assert.ok(!('fremd' in t));
    assert.equal(saeubereTest({ art: 'anderes', liegenAb: 1 }), null);
    assert.equal(saeubereTest({ art: 'stehen' }), null);
    assert.equal(saeubereTest(null), null);
});

test('Verhältnis 30:15: längster Abstand in Schlag 20–40 ÷ kürzester in Schlag 5–25, gezählt ab „Ich stehe“', async () => {
    const { verhaeltnis3015 } = await import('../app/js/kern/stehtest.js');
    const { KLASSE } = await import('../app/js/kern/kennzahlen.js');
    // Bekannte Reihe: 10 Schläge vor dem Aufstehen, danach Schlag k mit Abstand 1000 − 10·k ms bis Schlag 15, dann wieder länger.
    const rr = [...Array(10).fill(1000), ...Array.from({ length: 60 }, (_, i) => { const k = i + 1; return k <= 15 ? 1000 - 10 * k : 850 + 8 * (k - 15); })];
    const t = []; let jetzt = 0; for (const r of rr) { jetzt += r; t.push(jetzt); }
    const reihe = { t: Float64Array.from(t), rrMs: Float32Array.from(rr), nachLuecke: new Uint8Array(rr.length) };
    const gut = new Uint8Array(rr.length).fill(KLASSE.gut), stehenAb = t[9];
    const v = verhaeltnis3015(reihe, gut, stehenAb);
    assert.equal(v.kurz.schlag, 15); assert.equal(v.kurz.ms, 850);
    assert.equal(v.lang.schlag, 40); assert.equal(v.lang.ms, 850 + 8 * 25);
    assert.ok(Math.abs(v.wert - 1050 / 850) < 1e-9);
    // Ein stark abweichender Abstand oder eine Lücke in Schlag 5–40: keine Zahl. Außerhalb (Schlag 3, Schlag 45) zählt nicht.
    const mit = (i, k) => { const x = Uint8Array.from(gut); x[i] = k; return x; };
    assert.deepEqual(verhaeltnis3015(reihe, mit(9 + 30, KLASSE.verpasst), stehenAb), { grund: 'ausnahme' });
    assert.equal(verhaeltnis3015(reihe, mit(9 + 45, KLASSE.verpasst), stehenAb).wert, v.wert);
    const luecke = { ...reihe, nachLuecke: Uint8Array.from(reihe.nachLuecke, (_, i) => (i === 9 + 5 ? 1 : 0)) };
    assert.deepEqual(verhaeltnis3015(luecke, gut, stehenAb), { grund: 'luecke' });
    // Lücke direkt nach dem Tipp (Schlag 1) oder verpasster Schlag in Schlag 1–4 verschieben die Zählung: keine Zahl.
    const lueckeAm1 = { ...reihe, nachLuecke: Uint8Array.from(reihe.nachLuecke, (_, i) => (i === 10 ? 1 : 0)) };
    assert.deepEqual(verhaeltnis3015(lueckeAm1, gut, stehenAb), { grund: 'luecke' });
    assert.deepEqual(verhaeltnis3015(reihe, mit(9 + 2, KLASSE.verpasst), stehenAb), { grund: 'ausnahme' });
    assert.equal(verhaeltnis3015(reihe, mit(9 + 2, KLASSE.kurzLang), stehenAb).wert, v.wert);
    assert.deepEqual(verhaeltnis3015(reihe, gut, t[40]), { grund: 'zuWenig' });
});

test('Verhältnis 30:15 im Messprotokoll: mit Schlagabständen eine Zahl über 1, ohne Abstände oder ohne Aufstehen keine Angabe', () => {
    const e = werteStehtestAus(nachrichtenFuer({}), zeiten());
    assert.ok(e.v3015.wert > 1, JSON.stringify(e.v3015));
    assert.equal(werteStehtestAus(nachrichtenFuer({ mitAbstaenden: false }), zeiten()).v3015, null);
    assert.equal(werteStehtestAus(nachrichtenFuer({}), { liegenAb: BEGINN, stehenAb: null, ende: null }).v3015, null);
});

test('Liegepuls endet mit dem Signal zum Aufstehen, nicht erst mit dem Tipp „Ich stehe“', async () => {
    const { werteStehtestAus } = await import('../app/js/kern/stehtest.js');
    const a = 1_000_000, signal = a + 600_000, tipp = signal + 20_000;
    // liegend 60, beim Aufstehen (zwischen Signal und Tipp) 110, danach 90
    const n = Array.from({ length: 1300 }, (_, i) => { const t = a + i * 1000; return { t, puls: t <= signal ? 60 : t <= tipp ? 110 : 90, rr: [] }; });
    const mit = werteStehtestAus(n, { liegenAb: a, stehenAb: tipp, ende: tipp + 600_000, aufstehenAb: signal });
    const ohne = werteStehtestAus(n, { liegenAb: a, stehenAb: tipp, ende: tipp + 600_000 });
    assert.equal(Math.round(mit.liegen.puls), 60);
    assert.ok(ohne.liegen.puls > 60);
});
