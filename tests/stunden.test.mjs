// Prüft die Stundenübersicht langer Aufzeichnungen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stundenUebersicht, laengsterAbstand } from '../app/js/kern/stunden.js';

const um = (stunde, minute = 0, sekunde = 0) => new Date(2026, 5, 10, stunde, minute, sekunde).getTime();

test('Stunden: je Uhrstunde niedrigster, mittlerer, höchster Puls und Messzeit; Tag und Nacht getrennt', () => {
    const nachrichten = [];
    for (let s = 0; s < 1800; s++) nachrichten.push({ t: um(21, 30, 0) + s * 1000, puls: 80 + (s % 3) });        // 21:30–22:00
    for (let s = 0; s < 3600; s++) nachrichten.push({ t: um(22) + s * 1000, puls: s === 100 ? 0 : 60 });            // 22–23 Uhr, ein Wert ohne Puls
    const { stunden, tag, nacht } = stundenUebersicht(nachrichten);
    assert.equal(stunden.length, 2);
    assert.deepEqual([stunden[0].von, stunden[0].bis, stunden[0].pulsMin, stunden[0].pulsMax, stunden[0].messzeitS], [um(21), um(22), 80, 82, 1800]);
    assert.equal(Math.round(stunden[0].pulsMittel), 81);
    assert.deepEqual([stunden[1].pulsMin, stunden[1].pulsMittel, stunden[1].pulsMax, stunden[1].messzeitS, stunden[1].liegendS], [60, 60, 60, 3599, null]);
    assert.deepEqual([tag.messzeitS, tag.pulsMax, nacht.messzeitS, nacht.pulsMax], [1800, 82, 3599, 60]);
    assert.deepEqual(stundenUebersicht([]), { stunden: [], tag: { von: null, pulsMin: null, pulsMittel: null, pulsMax: null, messzeitS: 0, liegendS: null, aufrechtS: null }, nacht: { von: null, pulsMin: null, pulsMittel: null, pulsMax: null, messzeitS: 0, liegendS: null, aufrechtS: null } });
});

test('Stunden: mit Lagesensor steht dabei, wie lange gelegen und wie lange aufrecht – eine Pause des Sensors zählt nicht mit', () => {
    const lage = [];
    for (let i = 0; i < 600; i++) lage.push({ t: um(9) + i * 1420, x: -980, y: 0, z: 100 });                 // gut 14 Minuten aufrecht
    for (let i = 0; i < 300; i++) lage.push({ t: um(9, 30) + i * 1420, x: -110, y: 0, z: 960 });             // nach einer Pause: 7 Minuten liegend
    const { stunden, tag } = stundenUebersicht([{ t: um(9, 1), puls: 70 }], lage);
    assert.ok(Math.abs(stunden[0].aufrechtS - 599 * 1.42) < 2);
    assert.ok(Math.abs(stunden[0].liegendS - (299 * 1.42 + 5)) < 2, 'die Pause geht höchstens mit 5 Sekunden ein');
    assert.equal(tag.aufrechtS, stunden[0].aufrechtS);
});

test('Längster Schlagabstand: der größte gemeldete Abstand, nicht über eine Funklücke hinweg und nur im genannten Zeitraum', () => {
    const reihe = { t: [1000, 2000, 6000, 7000, 8300], rrMs: [900, 1000, 4000, 1000, 1300], nachLuecke: [false, false, true, false, false] };
    assert.deepEqual(laengsterAbstand(reihe), { rrMs: 1300, t: 8300 });
    assert.deepEqual(laengsterAbstand(reihe, 0, 7500), { rrMs: 1000, t: 2000 });
    assert.equal(laengsterAbstand({ t: [], rrMs: [], nachLuecke: [] }), null);
});

test('Stunden: eine Stunde nur mit Lagesensor hat keine Pulswerte (null), keine Null; Messzeit zählt Zeit, nicht Nachrichten', () => {
    const nachrichten = [], lage = [];
    for (let s = 0; s < 1800; s++) nachrichten.push({ t: um(9) + s * 2000, puls: 70 });                  // ein Gerät, das alle 2 s sendet: 9–10 Uhr
    for (let s = 0; s < 7200; s++) lage.push({ t: um(9) + s * 1000, x: 0, y: 0, z: 1000 });              // Lagesensor 9–11 Uhr
    const { stunden } = stundenUebersicht(nachrichten, lage);
    assert.equal(stunden.length, 2);
    assert.ok(Math.abs(stunden[0].messzeitS - 3600) <= 2, `Messzeit ${stunden[0].messzeitS}`);
    assert.deepEqual([stunden[1].pulsMin, stunden[1].pulsMittel, stunden[1].pulsMax, stunden[1].messzeitS], [null, null, null, 0]);
});

test('Stunden: jede Zeile umfasst genau eine Stunde – auch über eine Zeitumstellung hinweg', () => {
    // Nacht zum 25.10.2026 (in Mitteleuropa wird die Uhr von 3 auf 2 zurückgestellt); in anderen Zeitzonen ist es eine gewöhnliche Nacht.
    const beginn = new Date(2026, 9, 24, 23, 0, 0).getTime(), nachrichten = [];
    for (let s = 0; s < 6 * 3600; s++) nachrichten.push({ t: beginn + s * 1000, puls: 60 });
    const { stunden } = stundenUebersicht(nachrichten);
    assert.equal(stunden.length, 6);
    assert.ok(stunden.every((s) => s.bis - s.von === 3600_000 && s.messzeitS >= 3599 && s.messzeitS <= 3600), JSON.stringify(stunden.map((s) => s.messzeitS)));
});
