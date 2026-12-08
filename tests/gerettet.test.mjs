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

// EKG-Block wie vom H10: Messart 0, Zeitstempel (ns, Uhr des Gurts), Blockart 0, je Wert 3 Bytes
function ekgBlock(zeitNs, anzahl = 73, wert = 100) {
    const b = Buffer.alloc(10 + anzahl * 3);
    b.writeUInt8(0, 0); b.writeBigUInt64LE(zeitNs, 1); b.writeUInt8(0, 9);
    for (let i = 0; i < anzahl; i++) b.writeIntLE(wert, 10 + i * 3, 3);
    return b.toString('base64');
}
const PMD = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';

test('Gerettet: EKG-Blöcke werden mit der Regel des Empfangs auf die Handy-Uhr umgerechnet und nachgetragen', async () => {
    const beginn = 1_000_000;
    const { lager, kopf } = await laufendeAufzeichnung(beginn, beginn + 10_000);
    const schritt = 73n * 1_000_000_000n / 130n;                 // 73 Werte bei 130 Hz
    const gurtStart = 5_000_000_000_000n;                          // beliebige Uhr des Gurts
    const ereignisse = [];
    for (let i = 0; i < 20; i++) {
        const ankunft = beginn + 20_000 + Math.round(Number(schritt * BigInt(i)) / 1e6) + 40;   // kommt ~40 ms nach dem letzten Wert an
        ereignisse.push({ art: 'wert', dienst: 'fb005c80-02e7-f387-1cad-8acd2d8df0c8', merkmal: PMD, wert: ekgBlock(gurtStart + schritt * BigInt(i)), t: ankunft });
        ereignisse.push(wert(ankunft));
    }
    // portionsweise wie aus der App
    const portionen = [ereignisse.slice(0, 15), ereignisse.slice(15), []];
    const ergebnis = await trageGeretteteNach(lager, () => portionen.shift() ?? []);
    assert.equal(ergebnis.ekg, 20);
    assert.equal(ergebnis.anzahl, 20);
    const zu = await lager.liesAufzeichnung(kopf.id);
    assert.equal(zu.hat.ekg, true);
    const { entpackeEkg } = await import('../app/js/kern/stuecke.js');
    const bloecke = (await lager.liesStuecke(kopf.id, 'ekg')).flatMap(entpackeEkg);
    assert.equal(bloecke.length, 20);
    // der letzte Wert des ersten Blocks liegt an seiner Ankunft (minus 40 ms Weg), die Blöcke schließen lückenlos an
    const ende0 = bloecke[0].t + bloecke[0].schrittMs * 72;
    assert.ok(Math.abs(ende0 - (beginn + 20_000 + 40)) <= 2, `Ende erster Block ${ende0}`);
    assert.ok(bloecke.every((b, i) => i === 0 || Math.abs(b.t - (bloecke[i - 1].t + 73 * bloecke[i - 1].schrittMs)) <= 2), 'lückenlos');
    assert.ok(bloecke.every((b) => !b.luecke || b === bloecke[0]));
    // Die App bietet kurz zuvor Abgeholtes noch einmal an (Rückblick): schon Gesichertes kommt nicht doppelt
    const nochmal = await trageGeretteteNach(lager, ereignisse);
    assert.deepEqual([nochmal.anzahl, nochmal.ekg], [0, 0]);
    assert.equal((await lager.liesStuecke(kopf.id, 'ekg')).flatMap(entpackeEkg).length, 20);
});

test('Gerettet: in Etappen geschrieben ergibt dasselbe wie auf einmal – nichts doppelt, nichts fehlt', async () => {
    const beginn = 1_000_000;
    const ereignisse = [];
    const schritt = 73n * 1_000_000_000n / 130n;
    for (let i = 0; i < 400; i++) {
        const t = beginn + 20_000 + i * 562;
        ereignisse.push({ art: 'wert', merkmal: PMD, wert: ekgBlock(5_000_000_000_000n + schritt * BigInt(i)), t: t + 40 });
        if (i % 2 === 0) ereignisse.push(wert(t));
    }
    const { entpackeEkg } = await import('../app/js/kern/stuecke.js');
    const ergebnisse = [];
    for (const etappe of [1_000_000, 37]) {
        const { lager, kopf } = await laufendeAufzeichnung(beginn, beginn + 10_000);
        // die ersten 50 sind schon gesichert (wie nach dem Rückblick der App) – sie dürfen nicht noch einmal hinein
        await trageGeretteteNach(lager, ereignisse.slice(0, 50));
        const alle = ereignisse;
        let i = 0;
        const r = await trageGeretteteNach(lager, () => { const p = alle.slice(i, i + 30); i += 30; return p; }, { etappe });
        const bloecke = (await lager.liesStuecke(kopf.id, 'ekg')).flatMap(entpackeEkg);
        const puls = await liesNachrichten(lager, kopf.id);
        ergebnisse.push({ r, ekg: bloecke.map((b) => b.t), puls: puls.map((n) => n.t) });
    }
    assert.deepEqual(ergebnisse[1].r, ergebnisse[0].r);
    assert.equal(ergebnisse[0].r.ekg, 400 - 33);
    assert.equal(ergebnisse[0].r.anzahl, 200 - 17);
    assert.equal(ergebnisse[0].ekg.length, 400);
    assert.ok(ergebnisse[1].ekg.every((t, i) => i === 0 || t > ergebnisse[1].ekg[i - 1]), 'EKG aufsteigend, nichts doppelt');
    assert.deepEqual(ergebnisse[1].ekg, ergebnisse[0].ekg);
    assert.deepEqual(ergebnisse[1].puls, ergebnisse[0].puls);
});

test('Gerettet: ohne laufende Aufzeichnung wird nur geleert; mit ihr meldet jede Etappe den Fortschritt', async () => {
    const leer = await new SpeicherLager().oeffne();
    const portionen = [[wert(1000)], [wert(2000)], []];
    let geholt = 0;
    const r = await trageGeretteteNach(leer, () => { geholt++; return portionen.shift() ?? []; });
    let verworfen = 0;
    await trageGeretteteNach(leer, () => { throw new Error('nicht abholen'); }, { verwerfen: () => { verworfen++; return true; } });
    assert.equal(verworfen, 1, 'mit verwerfen wird nichts abgeholt');
    assert.equal(r.anzahl, 0);
    assert.equal(geholt, 3, 'bis zum Ende abgeholt (die App löscht dann ihre Datei)');
    const { lager } = await laufendeAufzeichnung(10_000, 10_000);
    const ereignisse = [];
    for (let t = 11_000; t < 61_000; t += 1000) ereignisse.push(wert(t));
    const meldungen = [];
    let i = 0;
    await trageGeretteteNach(lager, () => { const p = ereignisse.slice(i, i + 10); i += 10; return p; }, { etappe: 20, fortschritt: (e) => meldungen.push(e.anzahl) });
    assert.deepEqual(meldungen, [20, 40, 50]);
});

test('Gerettet: „gesichert“ erst, wenn alles in der Ablage steht – scheitert das Schreiben, bleibt es bei der App', async () => {
    // Die App löscht ihre geretteten Dateien erst danach (WarteDatei.Gerettet.fertig) – sonst wären sie bei einem Absturz mitten im
    // Nachtragen weg (Prüfung 08.12.2026).
    const { lager } = await laufendeAufzeichnung(10_000, 10_000);
    const ereignisse = []; for (let t = 11_000; t < 61_000; t += 1000) ereignisse.push(wert(t));
    let gesichert = 0, i = 0;
    await trageGeretteteNach(lager, () => { const p = ereignisse.slice(i, i + 10); i += 10; return p; }, { etappe: 20, gesichert: () => gesichert++ });
    assert.equal(gesichert, 1);
    const kaputt = (await laufendeAufzeichnung(10_000, 10_000)).lager;
    kaputt.schreibeStueck = async () => { throw new Error('voll'); };
    gesichert = 0; i = 0;
    await assert.rejects(trageGeretteteNach(kaputt, () => { const p = ereignisse.slice(i, i + 10); i += 10; return p; }, { etappe: 20, gesichert: () => gesichert++ }));
    assert.equal(gesichert, 0);
    gesichert = 0;
    await trageGeretteteNach(await new SpeicherLager().oeffne(), () => [], { gesichert: () => gesichert++ });
    assert.equal(gesichert, 1, 'ohne laufende Aufzeichnung: geleert, die App darf löschen');
});

test('Gerettet: was die jüngere Aufzeichnung schon gesichert hat, landet nicht in der älteren', async () => {
    const lager = await new SpeicherLager().oeffne();
    const alt = await lager.neueAufzeichnung({ beginn: 0, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: {} });
    const neu = await lager.neueAufzeichnung({ beginn: 100_000, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: {} });
    await lager.schreibeStueck(neu.id, 'puls', 0, packePuls([{ t: 150_000, puls: 60, rr: [1000] }]));
    await trageGeretteteNach(lager, [wert(50_000), wert(150_000), wert(160_000)]);
    assert.deepEqual((await liesNachrichten(lager, alt.id)).map((n) => n.t), [50_000]);
    assert.deepEqual((await liesNachrichten(lager, neu.id)).map((n) => n.t), [150_000, 160_000]);
});

test('Gerettet: EKG an der Naht – live anders an die Handy-Uhr gelegt als beim Retten: nichts doppelt, nichts fehlt', async () => {
    const { ordneBlockEin, leseDatenblock, MESSART, EKG_RATE } = await import('../app/js/kern/pmd.js');
    const { packeEkg, entpackeEkg } = await import('../app/js/kern/stuecke.js');
    const beginn = 1_000_000, schritt = 73n * 1_000_000_000n / 130n, gurtStart = 5_000_000_000_000n;
    const ereignisse = [];
    for (let i = 0; i < 60; i++) {
        // jeder Block mit anderem Inhalt (wie echtes EKG), Ankunft mit Schwankung
        const ankunft = beginn + 1_000 + Math.round(Number(schritt * BigInt(i)) / 1e6) + 40 + ((i * 37) % 90);
        ereignisse.push({ art: 'wert', merkmal: PMD, wert: ekgBlock(gurtStart + schritt * BigInt(i), 73, 100 + i), t: ankunft });
    }
    // Live: ab Block 0 an die Handy-Uhr gelegt, Block 0–39 gesichert – der erste Block kam 80 ms später als „üblich“ (Versatz anders)
    const lager = await new SpeicherLager().oeffne();
    const kopf = await lager.neueAufzeichnung({ beginn, ende: null, status: 'laeuft', unterbrochen: false, marken: [], hat: {} });
    const strom = { vorigerNs: null, versatzNs: null };
    const live = ereignisse.slice(0, 40).map((e, i) => ordneBlockEin(strom, leseDatenblock(new DataView(Uint8Array.from(Buffer.from(e.wert, 'base64')).buffer)), e.t + (i === 0 ? 80 : 0), EKG_RATE));
    await lager.schreibeStueck(kopf.id, 'ekg', 0, packeEkg(live));
    // Gerettet: ab Block 34 (Rückblick), anders verankert
    await trageGeretteteNach(lager, ereignisse.slice(34));
    const bloecke = (await lager.liesStuecke(kopf.id, 'ekg')).flatMap(entpackeEkg);
    assert.equal(bloecke.length, 60, 'jeder Block genau einmal');
    assert.deepEqual(bloecke.map((b) => b.werte[0]), Array.from({ length: 60 }, (_, i) => 100 + i));
    assert.ok(bloecke.every((b, i) => i === 0 || Math.abs(b.t - (bloecke[i - 1].t + 73 * bloecke[i - 1].schrittMs)) <= 2), 'lückenlos an der Naht');
});

test('Abschließen beim Beenden war gescheitert (beendet vermerkt): beim nächsten Start nicht „unterbrochen“, Ende wie beendet', async () => {
    const beginn = 2_000_000;
    const { lager, kopf } = await laufendeAufzeichnung(beginn, beginn + 60_000);
    await lager.aendereAufzeichnung(kopf.id, { beendet: true, ende: beginn + 61_500 });
    assert.equal(await schliesseOffeneAb(lager), 1);
    const zu = await lager.liesAufzeichnung(kopf.id);
    assert.equal(zu.status, 'fertig');
    assert.equal(zu.unterbrochen, false, 'nicht zum Weitermachen anbieten');
    assert.equal(zu.ende, beginn + 61_500);
});
