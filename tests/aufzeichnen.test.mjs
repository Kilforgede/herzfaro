// Prüft das Aufzeichnen: Stücke packen und auspacken, Ablage, Rekorder mit Übungs-Sensor, Marken, Abschluss, Wiederaufnahme nach Absturz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packePuls, entpackePuls, packeLage, entpackeLage, packeEkg, entpackeEkg } from '../app/js/kern/stuecke.js';
import { SpeicherLager, FORMAT } from '../app/js/speicher/lager.js';
import { Rekorder, liesNachrichten, schliesseOffeneAb, nachZeit } from '../app/js/speicher/rekorder.js';
import { UebungsSensor } from '../app/js/geraet/simulator.js';

test('Stücke: Puls-Nachrichten kommen unverändert wieder heraus', () => {
    const nachrichten = [{ t: 1_700_000_000_123, puls: 72, rr: [820, 851] }, { t: 1_700_000_001_130, puls: 71, rr: [] }, { t: 1_700_000_002_101, puls: 300, rr: [65535] }];
    assert.deepEqual(entpackePuls(packePuls(nachrichten)), nachrichten);
    assert.deepEqual(entpackePuls(packePuls([])), []);
});

test('Stücke: Lage wird je Block gemittelt, Bewegung ist bei ruhigem Sensor klein', () => {
    const ruhig = { t: 1000, schrittMs: 40, werte: Int32Array.from([0, 0, 1000, 2, -2, 998, -2, 2, 1002]) };
    const bewegt = { t: 2000, schrittMs: 40, werte: Int32Array.from([0, 0, 600, 0, 0, 1400, 0, 0, 1000]) };
    const [a, b] = entpackeLage(packeLage([ruhig, bewegt]));
    assert.deepEqual([a.x, a.y, a.z], [0, 0, 1000]);
    assert.equal(a.t, 1040, 'Zeit = Mitte des Blocks');
    assert.ok(a.bewegung <= 2 && b.bewegung > 200);
});

test('Stücke: EKG bleibt Wert für Wert erhalten, samt Blockzeiten und Lücken-Marke', () => {
    const bloecke = [{ t: 5000, schrittMs: 7.6923, luecke: false, werte: Int32Array.from([100, -250, 19999]) }, { t: 5023, schrittMs: 7.7, luecke: true, werte: Int32Array.from([-20000, 0]) }];
    const zurueck = entpackeEkg(packeEkg(bloecke));
    assert.deepEqual(zurueck.map((b) => [...b.werte]), [[100, -250, 19999], [-20000, 0]]);
    assert.deepEqual(zurueck.map((b) => b.luecke), [false, true]);
    assert.equal(zurueck[1].t, 5023);
    assert.ok(Math.abs(zurueck[0].schrittMs - 7.6923) < 1e-4);
});

test('Ablage im Arbeitsspeicher: anlegen, ändern, auflisten (neueste zuerst), Stücke in Reihenfolge, löschen', async () => {
    const lager = await new SpeicherLager().oeffne();
    const a = await lager.neueAufzeichnung({ beginn: 1000, art: 'A' });
    const b = await lager.neueAufzeichnung({ beginn: 2000, art: 'B' });
    assert.equal(a.format, FORMAT);
    assert.notEqual(a.id, b.id);
    await lager.aendereAufzeichnung(a.id, { art: 'A2' });
    assert.deepEqual((await lager.listeAufzeichnungen()).map((k) => k.art), ['B', 'A2']);
    for (const nr of [2, 0, 10, 1]) await lager.schreibeStueck(a.id, 'puls', nr, { nr });
    await lager.schreibeStueck(a.id, 'ekg', 0, { nr: 'ekg' });
    assert.deepEqual((await lager.liesStuecke(a.id, 'puls')).map((s) => s.nr), [0, 1, 2, 10]);
    await lager.loescheAufzeichnung(a.id);
    assert.equal(await lager.liesAufzeichnung(a.id), null);
    assert.deepEqual(await lager.liesStuecke(a.id, 'puls'), []);
    await assert.rejects(() => lager.aendereAufzeichnung('gibt-es-nicht', {}), /unbekannte-aufzeichnung/);
});

async function aufbau() {
    const uhr = { t: 1_750_000_000_000 };
    const lager = await new SpeicherLager().oeffne();
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 4 });
    await sensor.verbinden();
    const rekorder = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    const laufe = (sekunden) => { for (let i = 0; i < sekunden; i++) { uhr.t += 1000; sensor.schritt(); } };
    return { uhr, lager, sensor, rekorder, laufe };
}

test('Rekorder: nimmt auf, sichert in Stücken, schließt mit Zusammenfassung ab', async () => {
    const { lager, sensor, rekorder, laufe } = await aufbau();
    await sensor.starteLage();
    const kopf = await rekorder.beginne(sensor, { art: 'Ruhe' });
    assert.equal(kopf.status, 'laeuft');
    assert.equal(kopf.uebung, true, 'Aufzeichnungen des Übungs-Sensors sind als Übung gekennzeichnet');
    laufe(30); await rekorder.sichere();
    laufe(30); await rekorder.sichere();
    laufe(15);
    const fertig = await rekorder.beende();
    assert.equal(rekorder.laeuft, false);
    assert.equal(fertig.status, 'fertig');
    assert.equal(fertig.unterbrochen, false);
    assert.equal(fertig.art, 'Ruhe');
    assert.deepEqual(fertig.hat, { abstaende: true, lage: true, ekg: false });
    assert.equal(fertig.zusammenfassung.dauerS, 74);
    assert.equal(fertig.zusammenfassung.stilleAnzahl, 0);
    assert.ok(fertig.zusammenfassung.pulsMittel > 50 && fertig.zusammenfassung.pulsMittel < 80);
    assert.equal((await lager.liesStuecke(fertig.id, 'puls')).length, 3, 'drei Stücke: zwei gesichert, eins beim Beenden');
    assert.equal((await liesNachrichten(lager, fertig.id)).length, 75);
    assert.equal((await lager.liesStuecke(fertig.id, 'lage')).length, 3);
});

test('Rekorder: Marken – jetzt, nachträglich, nie vor dem Beginn; Benennen während der Aufzeichnung', async () => {
    const { uhr, rekorder, sensor, laufe } = await aufbau();
    const kopf = await rekorder.beginne(sensor);
    laufe(600);
    const jetzt = await rekorder.setzeMarke('  Schwindel  ');
    const frueher = await rekorder.setzeMarke('aufgestanden', uhr.t - 5 * 60_000);
    const zuFrueh = await rekorder.setzeMarke('vor dem Beginn', uhr.t - 3600_000);
    assert.equal(jetzt.text, 'Schwindel');
    assert.equal(jetzt.t, uhr.t);
    assert.equal(frueher.t, uhr.t - 300_000);
    assert.equal(zuFrueh.t, kopf.beginn);
    await rekorder.benenne({ art: 'Schub am Nachmittag', schlagworte: ['Schub'] });
    const fertig = await rekorder.beende();
    assert.deepEqual(fertig.marken.map((m) => m.text), ['vor dem Beginn', 'aufgestanden', 'Schwindel'], 'nach Zeit geordnet');
    assert.equal(fertig.art, 'Schub am Nachmittag');
    assert.deepEqual(fertig.schlagworte, ['Schub']);
    await assert.rejects(() => rekorder.setzeMarke('zu spät'), /keine-aufzeichnung/);
});

test('Rekorder: Verbindungsabriss mitten in der Aufzeichnung steht als Stille in der Zusammenfassung', async () => {
    const { uhr, rekorder, sensor, laufe } = await aufbau();
    await rekorder.beginne(sensor);
    laufe(60);
    uhr.t += 45_000;                 // 45 s kommt nichts an
    laufe(60);
    const fertig = await rekorder.beende();
    assert.equal(fertig.zusammenfassung.stilleAnzahl, 1);
    assert.ok(fertig.zusammenfassung.stilleS >= 45 && fertig.zusammenfassung.stilleS <= 47);
});

test('Rekorder: scheitert das Speichern, geht nichts verloren – beim nächsten Versuch ist alles da', async () => {
    const { lager, rekorder, sensor, laufe } = await aufbau();
    const echt = lager.schreibeStueck.bind(lager);
    let kaputt = true;
    lager.schreibeStueck = async (...a) => { if (kaputt) throw new Error('QuotaExceededError'); return echt(...a); };
    const fehler = [];
    rekorder.bei('speicherfehler', (f) => fehler.push(f.message));
    const kopf = await rekorder.beginne(sensor);
    laufe(20); await rekorder.sichere();
    assert.deepEqual(fehler, ['QuotaExceededError']);
    kaputt = false;
    laufe(20);
    await rekorder.beende();
    assert.equal((await liesNachrichten(lager, kopf.id)).length, 40);
});

test('Nach einem Absturz: laufende Aufzeichnung wird mit dem Gesicherten abgeschlossen, eine ganz leere entfernt', async () => {
    const { lager, rekorder, sensor, laufe } = await aufbau();
    const kopf = await rekorder.beginne(sensor, { art: 'Nacht' });
    laufe(40); await rekorder.sichere();
    laufe(10);                                     // diese zehn Sekunden gehen mit dem „Absturz“ verloren
    const leer = await lager.neueAufzeichnung({ beginn: 5, status: 'laeuft', marken: [], art: '' });
    assert.equal(await schliesseOffeneAb(lager), 1);
    const danach = await lager.liesAufzeichnung(kopf.id);
    assert.equal(danach.status, 'fertig');
    assert.equal(danach.unterbrochen, true);
    assert.equal(danach.zusammenfassung.dauerS, 39);
    assert.equal(danach.ende, danach.zusammenfassung.ende);
    assert.equal(await lager.liesAufzeichnung(leer.id), null);
    assert.equal(await schliesseOffeneAb(lager), 0, 'ein zweiter Lauf findet nichts mehr');
});

test('Fortsetzen nach dem Neuladen: dieselbe Aufzeichnung läuft weiter, alte Stücke bleiben, die Pause ist eine Lücke', async () => {
    const { uhr, lager, rekorder, sensor, laufe } = await aufbau();
    const kopf = await rekorder.beginne(sensor, { art: 'Nacht' });
    laufe(40); await rekorder.sichere();
    assert.equal(await schliesseOffeneAb(lager), 1);             // Seite neu geladen: beim Start abgeschlossen
    const vorher = await lager.liesAufzeichnung(kopf.id);
    // Ein neuer Rekorder (neue Seite) setzt fort, nach einer Pause von 5 Minuten
    const neu = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    uhr.t += 300_000;
    const weiter = await neu.setzeFort(sensor, kopf.id);
    assert.equal(weiter.status, 'laeuft');
    assert.equal(weiter.fortgesetzt.length, 1);
    assert.equal(weiter.fortgesetzt[0].vorher, vorher.ende);
    laufe(30);
    const fertig = await neu.beende();
    assert.equal(fertig.id, kopf.id);
    assert.equal(fertig.unterbrochen, false);
    assert.equal(fertig.art, 'Nacht', 'Name und Marken bleiben');
    const n = await liesNachrichten(lager, kopf.id);
    assert.ok(n.length >= 69 && n.length <= 72, 'alte und neue Nachrichten: ' + n.length);
    assert.ok(n.every((x, i) => i === 0 || x.t >= n[i - 1].t), 'zeitlich geordnet');
    assert.ok(fertig.zusammenfassung.stilleAnzahl >= 1, 'die Pause steht als Stille in der Zusammenfassung');
    await assert.rejects(() => neu.setzeFort(sensor, 'gibt-es-nicht'), /nicht-fortsetzbar/);
});

test('Speicherfehler: keine Nummer geht verloren, nichts wird doppelt gesichert; Fortsetzen nimmt die höchste Nummer + 1', async () => {
    const { uhr, lager, rekorder, sensor, laufe } = await aufbau();
    await sensor.starteLage();
    const kopf = await rekorder.beginne(sensor, { art: 'Test' });
    laufe(20); await rekorder.sichere();                                   // puls 0, lage 0
    // Die Ablage lehnt das Lage-Stück einmal ab: Puls ist geschrieben, nur Lage kommt zurück in den Puffer
    const echt = lager.schreibeStueck.bind(lager);
    let einmal = true;
    lager.schreibeStueck = async (id, art, nr, daten) => { if (art === 'lage' && einmal) { einmal = false; throw new Error('voll'); } return echt(id, art, nr, daten); };
    laufe(20); await rekorder.sichere();                                   // puls 1 gelingt, lage scheitert
    laufe(20); await rekorder.sichere();                                   // puls 2, lage 1 (mit dem zurückgelegten Rest)
    lager.schreibeStueck = echt;
    const puls = await liesNachrichten(lager, kopf.id);
    assert.equal(puls.length, 60, 'keine Puls-Nachricht doppelt');
    assert.equal(await lager.naechsteNummer(kopf.id, 'puls'), 3);
    assert.equal(await lager.naechsteNummer(kopf.id, 'lage'), 2, 'die gescheiterte Lage hat keine Nummer verbraucht');
    // Eine Lücke in den Nummern (älterer Stand): Fortsetzen überschreibt nichts
    await lager.schreibeStueck(kopf.id, 'puls', 7, (await lager.liesStuecke(kopf.id, 'puls'))[0]);
    assert.equal(await schliesseOffeneAb(lager), 1);
    const neu = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    uhr.t += 60_000;
    await neu.setzeFort(sensor, kopf.id);
    laufe(5); await neu.sichere();
    const stuecke = await lager.liesStuecke(kopf.id, 'puls');
    assert.equal(stuecke.length, 5, 'Stücke 0, 1, 2, 7 bleiben, das neue kommt als 8 dazu');
    assert.equal(await lager.naechsteNummer(kopf.id, 'puls'), 9);
    await neu.beende();
});

test('Blöcke außer der Reihe werden beim Lesen nach Zeit geordnet; geordnete bleiben dieselbe Liste', () => {
    const geordnet = [{ t: 1 }, { t: 2 }, { t: 2 }, { t: 5 }];
    assert.equal(nachZeit(geordnet), geordnet);
    const durcheinander = [{ t: 10, n: 'a' }, { t: 30, n: 'b' }, { t: 20, n: 'c' }, { t: 30, n: 'd' }];
    assert.deepEqual(nachZeit(durcheinander).map((b) => b.n), ['a', 'c', 'b', 'd']);
    assert.deepEqual(durcheinander.map((b) => b.n), ['a', 'b', 'c', 'd'], 'die gelesene Liste bleibt unverändert');
    assert.deepEqual(nachZeit([]), []);
});

test('Sichern scheitert einmal: Stücke bleiben in zeitlicher Reihenfolge, Beenden verliert nichts, Werte von vor dem Beginn fallen weg', async () => {
    const { Quelle } = await import('../app/js/geraet/ereignisse.js');
    for (const mitBeende of [false, true]) {
        const lager = await new SpeicherLager().oeffne(), echt = lager.schreibeStueck.bind(lager);
        let scheitern = 1;
        lager.schreibeStueck = async (...a) => { await new Promise((r) => setTimeout(r, 15)); if (scheitern-- > 0) throw new Error('vorübergehend'); return echt(...a); };
        const q = new Quelle(); let t = 100_000;
        const sende = (n) => { for (let i = 0; i < n; i++) q.melde('messung', { t: t += 1000, puls: 60, rr: [1024] }); };
        const r = new Rekorder({ lager, stueckMs: 0, jetzt: () => t });
        const kopf = await r.beginne(q);
        q.melde('messung', { t: kopf.beginn - 50_000, puls: 99, rr: [] });       // zurückgehaltener Stoß von vor dem Beginn
        sende(5); const a = r.sichere();
        sende(5); const b = r.sichere();
        if (mitBeende) { sende(5); await r.beende(); } else { await a; await b; sende(5); await r.sichere(); await r.beende(); }
        const roh = (await lager.liesStuecke(kopf.id, 'puls')).flatMap(entpackePuls).map((n) => n.t);
        assert.equal(roh.length, 15, `mitBeende=${mitBeende}`);
        assert.deepEqual(roh, [...roh].sort((x, y) => x - y), `Reihenfolge der Stücke, mitBeende=${mitBeende}`);
    }
});

test('Rekorder: „gesichert“ meldet den Zählerstand vom Nehmen des Puffers – erst nach gelungenem Schreiben, nie nach einem Fehlschlag', async () => {
    // Android-App: was abgeholt, aber noch nicht gesichert ist, hält die App bereit (WarteDatei.gesichert) – die Marke darf nie vorauslaufen.
    const { Quelle } = await import('../app/js/geraet/ereignisse.js');
    const lager = await new SpeicherLager().oeffne(), echt = lager.schreibeStueck.bind(lager);
    let scheitern = 0;
    lager.schreibeStueck = async (...a) => { if (scheitern > 0) { scheitern--; throw new Error('voll'); } return echt(...a); };
    const q = new Quelle(); let t = 100_000, zaehler = 0, haelt = false;
    const sende = (n) => { for (let i = 0; i < n; i++) { zaehler++; q.melde('messung', { t: t += 1000, puls: 60, rr: [1024] }); } };
    const r = new Rekorder({ lager, stueckMs: 0, jetzt: () => t, zaehler: () => (haelt ? null : zaehler) });
    const marken = [];
    r.bei('gesichert', (m) => marken.push(m));
    const kopf = await r.beginne(q);
    sende(5); await r.sichere();
    scheitern = 1; sende(5); await r.sichere();             // scheitert: keine Meldung
    haelt = true; sende(5); await r.sichere();              // die Quelle hält etwas zurück: gesichert, aber ohne gültigen Stand
    haelt = false; sende(5); await r.sichere();
    assert.deepEqual(marken, [5, null, 20]);
    await r.beende();
    assert.equal((await liesNachrichten(lager, kopf.id)).length, 20);
});
