// Prüft die Stundenübersicht langer Aufzeichnungen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stundenUebersicht, laengsterAbstand, pulsGrenzen, pulsVerteilung, grenzenJeTag, saeubereVerteilung } from '../app/js/kern/stunden.js';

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

test('Pulsgrenzen: Zeit über 100 und unter 50, getrennt nach liegend, aufrecht-ruhig, bewegt und ohne Lagesensor', () => {
    const nachrichten = [], lage = [];
    // 9:00–9:10 liegend still, Puls 45; 9:10–9:20 aufrecht still, Puls 110; 9:20–9:30 aufrecht in Bewegung, Puls 120; 9:30–9:35 ohne Lagesensor, Puls 105
    for (let s = 0; s < 2100; s++) nachrichten.push({ t: um(9) + s * 1000, puls: s < 600 ? 45 : s < 1200 ? 110 : s < 1800 ? 120 : 105 });
    for (let t = um(9); t < um(9, 30); t += 1420) {
        const liegt = t < um(9, 10), bewegt = t >= um(9, 20);
        lage.push({ t, x: liegt ? -110 : -980, y: 0, z: liegt ? 960 : 100, bewegung: bewegt ? 35 : 5 });
    }
    const g = pulsGrenzen(nachrichten, lage);
    const nahe = (a, b, toleranz = 40) => assert.ok(Math.abs(a - b) <= toleranz, `${a} statt etwa ${b}`);
    assert.equal(g.mitLage, true);
    nahe(g.je.liegend.messzeitS, 600); nahe(g.je.liegend.unterS, 600); assert.equal(g.je.liegend.ueberS, 0);
    nahe(g.je.aufrecht.ueberS, 600); assert.equal(g.je.aufrecht.unterS, 0);
    nahe(g.je.bewegt.ueberS, 600);
    nahe(g.je.ohneLage.messzeitS, 300, 6); nahe(g.je.ohneLage.ueberS, 300, 6);
    assert.equal(g.gesamt.messzeitS, 2100);
    assert.equal(g.gesamt.ueberS, 1500); assert.equal(g.gesamt.unterS, 600);
    assert.equal(g.je.liegend.messzeitS + g.je.aufrecht.messzeitS + g.je.bewegt.messzeitS + g.je.ohneLage.messzeitS, 2100);
});

test('Pulsgrenzen: genau 100 und genau 50 zählen nicht; Werte ohne Puls und Lücken zählen nicht als Messzeit', () => {
    const n = [{ t: 0, puls: 100 }, { t: 1000, puls: 50 }, { t: 2000, puls: 0 }, { t: 60_000, puls: 101 }, { t: 61_000, puls: 49 }];
    const g = pulsGrenzen(n);
    assert.deepEqual(g.gesamt, { messzeitS: 4, ueberS: 1, unterS: 1 });
    assert.equal(g.mitLage, false);
    assert.deepEqual(g.je.ohneLage, g.gesamt);
});

test('Pulsgrenzen: nach einer Bewegung zählt die Zeit noch 30 Sekunden als bewegt, Einträge ohne Bewegungsmaß als ruhig', () => {
    const nachrichten = Array.from({ length: 120 }, (_, s) => ({ t: um(9) + s * 1000, puls: 70 }));
    const lage = Array.from({ length: 85 }, (_, i) => ({ t: um(9) + i * 1420, x: -980, y: 0, z: 100, bewegung: i < 21 ? 40 : 5 }));   // bis ~0:30 bewegt
    const g = pulsGrenzen(nachrichten, lage);
    assert.ok(g.je.bewegt.messzeitS >= 50 && g.je.bewegt.messzeitS <= 60, `bewegt ${g.je.bewegt.messzeitS}`);
    const ohneMass = pulsGrenzen(nachrichten, lage.map(({ bewegung, ...e }) => e));
    assert.equal(ohneMass.je.bewegt.messzeitS, 0);
    assert.equal(ohneMass.je.aufrecht.messzeitS, 120);
});

test('Pulsgrenzen: liefert der nächste Lage-Block keine Haltung, zählt der andere Nachbar', () => {
    const T = um(9);
    const g = pulsGrenzen([{ t: T + 1000, puls: 120 }], [{ t: T + 900, x: 0, y: 0, z: 0, bewegung: 5 }, { t: T + 2000, x: -980, y: 0, z: 100, bewegung: 5 }]);
    assert.equal(g.je.aufrecht.ueberS, 1);
    assert.equal(g.je.ohneLage.messzeitS, 0);
});

test('Pulsverteilung je Tag: Sekunden je Puls und Art, über Mitternacht getrennt; daraus Zeit über/unter jeder Grenze', () => {
    const nachrichten = [];
    for (let s = 0; s < 1200; s++) nachrichten.push({ t: um(23, 50) + s * 1000, puls: s < 600 ? 45 : 110 });   // 23:50–0:10
    const v = pulsVerteilung(nachrichten);
    const heute = '2026-06-10', morgen = '2026-06-11';
    assert.deepEqual(Object.keys(v.tage).sort(), [heute, morgen]);
    assert.deepEqual(v.tage[heute].ohneLage, [[45, 600]]);
    assert.deepEqual(v.tage[morgen].ohneLage, [[110, 600]]);
    const g = grenzenJeTag([v, undefined, { v: 99 }], { eigene: 100 });
    assert.deepEqual(g.get(heute), { messS: 600, ueberS: 0, unterS: 600, eigenS: 0 });
    assert.deepEqual(g.get(morgen), { messS: 600, ueberS: 600, unterS: 0, eigenS: 600 });
    assert.equal(grenzenJeTag([v]).get(morgen).eigenS, null);
    // dieselben Zahlen wie pulsGrenzen über die ganze Aufzeichnung
    const p = pulsGrenzen(nachrichten);
    assert.equal(p.gesamt.ueberS, 600); assert.equal(p.gesamt.unterS, 600);
});

test('Pulsverteilung aus einer Sicherung: gültige bleibt gleich, alles Fremde ergibt null', () => {
    const v = pulsVerteilung(Array.from({ length: 30 }, (_, s) => ({ t: um(9) + s * 1000, puls: 70 + (s % 3) })));
    assert.deepEqual(saeubereVerteilung(JSON.parse(JSON.stringify(v))), v);
    assert.equal(saeubereVerteilung(null), null);
    assert.equal(saeubereVerteilung({ v: 1, tage: { 'gestern': {} } }), null);
    assert.equal(saeubereVerteilung({ v: 1, tage: { '2026-06-10': { fremd: [[70, 1]] } } }), null);
    assert.equal(saeubereVerteilung({ v: 1, tage: { '2026-06-10': { liegend: [[70, -1]] } } }), null);
    assert.equal(saeubereVerteilung({ v: 1, tage: { '2026-06-10': { liegend: [[70.5, 1]] } } }), null);
});

test('Pulsverteilung aus einer Sicherung: auch unsinnig hohe Pulswerte aus Fremddateien bleiben erhalten (hin und zurück gleich)', () => {
    const v = pulsVerteilung([{ t: um(9), puls: 600 }, { t: um(9) + 1000, puls: 70 }]);
    assert.deepEqual(saeubereVerteilung(JSON.parse(JSON.stringify(v))), v);
});

test('Stunden: Lage-Zeitpunkte mit Bruchteilen von Millisekunden ergeben keine zusätzlichen Zeilen', () => {
    const beginn = new Date(2026, 11, 7, 10, 56).getTime();
    const nachrichten = Array.from({ length: 3.5 * 3600 }, (_, i) => ({ t: beginn + (i + 1) * 1000, puls: 70 }));
    const lage = Array.from({ length: 3.5 * 3600 }, (_, i) => ({ t: beginn + i * 1000 + 480.3 + (i % 7) * 0.137, x: 0, y: 0, z: 1000 }));
    const s = stundenUebersicht(nachrichten, lage);
    assert.equal(s.stunden.length, 5);                       // 10, 11, 12, 13, 14 Uhr – 10:56 bis 14:26
    assert.ok(s.stunden.every((h) => h.pulsMittel === 70));
});

test('Pulsverteilung: trägt die Zeitzone; aus einer anderen Zeitzone wird sie neu gerechnet, ältere ohne Zeitzone bleiben', async () => {
    const { zeitzone } = await import('../app/js/kern/stunden.js');
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { Rekorder, ergaenzeRuhe } = await import('../app/js/speicher/rekorder.js');
    const { UebungsSensor } = await import('../app/js/geraet/simulator.js');
    const uhr = { t: Date.UTC(2026, 5, 20, 10) };
    const lager = await new SpeicherLager().oeffne();
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 4 });
    await sensor.verbinden(); await sensor.starteLage();
    const rekorder = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    await rekorder.beginne(sensor, {});
    for (let i = 0; i < 120; i++) { uhr.t += 1000; sensor.schritt(); }
    const kopf = await rekorder.beende();
    assert.equal(kopf.verteilung.tz, zeitzone());
    assert.deepEqual(saeubereVerteilung(kopf.verteilung), kopf.verteilung, 'tz bleibt beim Säubern');
    // wie aus einer Sicherung eines Geräts in Tokio: falscher Tag als Schlüssel
    const fremd = zeitzone() === 'Asia/Tokyo' ? 'Europe/Berlin' : 'Asia/Tokyo', omFremd = kopf.verteilung.om.map((m) => m + 540);
    // gleicher Abstand unter anderem Namen: nichts zu tun
    const gleich = { ...kopf.verteilung, tz: 'Etc/Anders-Benannt' };
    await lager.aendereAufzeichnung(kopf.id, { verteilung: gleich });
    await ergaenzeRuhe(lager);
    assert.deepEqual((await lager.liesAufzeichnung(kopf.id)).verteilung, gleich);
    await lager.aendereAufzeichnung(kopf.id, { verteilung: { ...kopf.verteilung, tz: fremd, om: omFremd, tage: { '2026-06-21': kopf.verteilung.tage[Object.keys(kopf.verteilung.tage)[0]] } } });
    await ergaenzeRuhe(lager);
    assert.deepEqual((await lager.liesAufzeichnung(kopf.id)).verteilung, kopf.verteilung);
    // ohne tz (ältere Fassung): bleibt, wie es ist
    const alt = { v: kopf.verteilung.v, tage: { '2026-06-21': {} } };
    await lager.aendereAufzeichnung(kopf.id, { verteilung: alt });
    await ergaenzeRuhe(lager);
    assert.deepEqual((await lager.liesAufzeichnung(kopf.id)).verteilung, alt);
});
