// Nachtragen der Werte, die die Android-App bei eingefrorener Seite in eine Datei gerettet hatte (speicher/gerettet.js):
// in die laufende Aufzeichnung, nur Puls-Nachrichten, nichts doppelt, nichts vor dem Beginn – und danach schließt schliesseOffeneAb
// die Aufzeichnung mit dem richtigen Ende ab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { liesNachrichten, schliesseOffeneAb } from '../app/js/speicher/rekorder.js';
import { packePuls } from '../app/js/kern/stuecke.js';
import { trageGeretteteNach, pulsAusEreignissen } from '../app/js/speicher/gerettet.js';

const HR = '0000180d-0000-1000-8000-00805f9b34fb', HRM = '00002a37-0000-1000-8000-00805f9b34fb';
const b64 = (...bytes) => Buffer.from(bytes).toString('base64');
// Flags 0x10: 8-Bit-Puls, Schlagabstände folgen
const wert = (t, puls = 62, rr = 1000) => ({ art: 'wert', dienst: HR, merkmal: HRM, wert: b64(0x10, puls, rr & 0xff, rr >> 8), t });

async function laufendeAufzeichnung(beginn, gesichertBis) {
    const lager = await new SpeicherLager().oeffne();
    const kopf = await lager.neueAufzeichnung({ beginn, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: { abstaende: false } });
    const vorhanden = [];
    for (let t = beginn + 1000; t <= gesichertBis; t += 1000) vorhanden.push({ t, puls: 60, rr: [1024] });
    if (vorhanden.length) await lager.schreibeStueck(kopf.id, 'puls', 0, packePuls(vorhanden));
    return { lager, kopf };
}

test('Gerettet: Puls-Nachrichten aus den Ereignissen der App, anderes fällt weg', () => {
    const aus = pulsAusEreignissen([wert(3000, 70, 900), { art: 'getrennt' }, { art: 'wert', merkmal: 'fb005c82-02e7-f387-1cad-8acd2d8df0c8', wert: b64(1, 2, 3), t: 1 }, wert(2000), { art: 'wert', merkmal: HRM, wert: '###', t: 5 }, null]);
    assert.equal(aus.length, 2);
    assert.deepEqual(aus.map((n) => n.t), [2000, 3000], 'nach Zeit geordnet');
    assert.equal(aus[1].puls, 70);
    assert.deepEqual(aus[1].rr, [900]);
});

test('Gerettet: in die laufende Aufzeichnung, nur nach dem Gesicherten; danach stimmt das Ende beim Abschließen', async () => {
    const beginn = 1_000_000;
    const { lager, kopf } = await laufendeAufzeichnung(beginn, beginn + 300_000);       // 5 min gesichert, dann fror die Seite ein
    const ereignisse = [];
    for (let t = beginn - 60_000; t <= beginn + 3_600_000; t += 1000) ereignisse.push(wert(t));   // die App hielt alles, auch Älteres
    const ergebnis = await trageGeretteteNach(lager, ereignisse);
    assert.equal(ergebnis.anzahl, 3300, 'von 5 min bis 60 min nach Beginn');
    assert.equal(ergebnis.von, beginn + 301_000);
    assert.equal(ergebnis.bis, beginn + 3_600_000);
    const alle = await liesNachrichten(lager, kopf.id);
    assert.equal(alle.length, 300 + 3300);
    assert.ok(alle.every((n, i) => i === 0 || n.t > alle[i - 1].t), 'nichts doppelt, aufsteigend');
    assert.equal((await lager.liesAufzeichnung(kopf.id)).hat.abstaende, true);
    assert.equal(await schliesseOffeneAb(lager), 1);
    const zu = await lager.liesAufzeichnung(kopf.id);
    assert.equal(zu.ende, beginn + 3_600_000, 'Ende = letzter geretteter Wert');
    assert.equal(zu.unterbrochen, true);
});

test('Gerettet: ohne laufende Aufzeichnung oder ohne Ereignisse passiert nichts; ein zweites Mal trägt nichts doppelt ein', async () => {
    const leer = await new SpeicherLager().oeffne();
    assert.equal((await trageGeretteteNach(leer, [wert(5000)])).anzahl, 0);
    const { lager, kopf } = await laufendeAufzeichnung(10_000, 20_000);
    assert.equal((await trageGeretteteNach(lager, [])).anzahl, 0);
    assert.equal((await trageGeretteteNach(lager, undefined)).anzahl, 0);
    const ereignisse = [wert(25_000), wert(26_000)];
    assert.equal((await trageGeretteteNach(lager, ereignisse)).anzahl, 2);
    assert.equal((await trageGeretteteNach(lager, ereignisse)).anzahl, 0, 'schon vorhanden');
    assert.equal((await liesNachrichten(lager, kopf.id)).length, 10 + 2);
});

test('Gerettet: zwei laufende Aufzeichnungen – jede Nachricht in die jüngste, die zu ihrer Zeit lief', async () => {
    const lager = await new SpeicherLager().oeffne();
    const alt = await lager.neueAufzeichnung({ beginn: 0, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: {} });
    const neu = await lager.neueAufzeichnung({ beginn: 100_000, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: {} });
    const ergebnis = await trageGeretteteNach(lager, [wert(50_000), wert(150_000)]);
    assert.equal(ergebnis.anzahl, 2);
    assert.deepEqual((await liesNachrichten(lager, neu.id)).map((n) => n.t), [150_000]);
    assert.deepEqual((await liesNachrichten(lager, alt.id)).map((n) => n.t), [50_000]);
});
