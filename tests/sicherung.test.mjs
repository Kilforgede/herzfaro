// Prüft die Sicherung: hin und zurück ergibt dieselben Daten (Datei und Text-Code), Vorhandenes bleibt, Kaputtes und Fremdes
// wird mit klarer Art abgelehnt, fremde Köpfe werden gesäubert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packe, entpacke, alsText, ausText, SicherungsFehler, FORMAT_SICHERUNG } from '../app/js/kern/tausch.js';
import { sichere, liesEin, saeubereKopf } from '../app/js/speicher/sicherung.js';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { Rekorder } from '../app/js/speicher/rekorder.js';
import { UebungsSensor } from '../app/js/geraet/simulator.js';
import { packeEkg } from '../app/js/kern/stuecke.js';

async function lagerMitAufzeichnungen(anzahl = 2) {
    const uhr = { t: 1_750_000_000_000 };
    const lager = await new SpeicherLager().oeffne();
    for (let k = 0; k < anzahl; k++) {
        const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 10 + k });
        await sensor.verbinden(); await sensor.starteLage();
        const rekorder = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
        const kopf = await rekorder.beginne(sensor);
        for (let i = 0; i < 120; i++) { uhr.t += 1000; sensor.schritt(); if (i % 50 === 49) await rekorder.sichere(); }
        await rekorder.setzeMarke('aufgestanden – „Schwindel“ 😵');
        await rekorder.benenne({ art: 'Nacht ' + k, notiz: 'Zeile 1\nZeile 2', schlagworte: ['wenig geschlafen', 'Hitze ' + k] });
        await rekorder.beende();
        await lager.schreibeStueck(kopf.id, 'ekg', 0, packeEkg([{ t: uhr.t, schrittMs: 7.69, luecke: false, werte: Int32Array.from([1, -2, 3000, -20000]) }]));
        await lager.aendereAufzeichnung(kopf.id, { hat: { ...(await lager.liesAufzeichnung(kopf.id)).hat, ekg: true } });   // wie der Rekorder
        uhr.t += 3600_000;
    }
    return lager;
}

async function allesAus(lager) {
    const aus = [];
    for (const kopf of await lager.listeAufzeichnungen()) {
        const stuecke = {};
        for (const art of ['puls', 'lage', 'ekg']) stuecke[art] = await lager.liesStuecke(kopf.id, art);
        aus.push({ kopf, stuecke });
    }
    return aus;
}

test('Packen: verschachtelter Inhalt mit Zahlenreihen kommt Bit für Bit zurück', async () => {
    const inhalt = { a: 1, b: 'ä€😀', c: [true, null, { d: Float64Array.from([1.5, 1e300, -0]) }], e: Int16Array.from([-32768, 32767]), f: new Uint8Array(0), g: Float32Array.from([7.6923]) };
    const zurueck = await entpacke(await packe(inhalt));
    assert.deepEqual(zurueck, inhalt);
    assert.ok(zurueck.e instanceof Int16Array && zurueck.c[2].d instanceof Float64Array);
});

test('Sicherung als Datei: hin und zurück ergibt dieselben Aufzeichnungen', async () => {
    const lager = await lagerMitAufzeichnungen();
    const { bytes, anzahl } = await sichere(lager);
    assert.equal(anzahl, 2);
    const neu = await new SpeicherLager().oeffne();
    assert.deepEqual(await liesEin(neu, bytes), { neu: 2, vorhanden: 0, ergaenzt: 0, unlesbar: 0, woerter: { marken: [], arten: [], schlagworte: [] } });
    assert.deepEqual(await allesAus(neu), await allesAus(lager));
});

test('Sicherung als Text-Code: hin und zurück – auch mit Umbrüchen, Leerzeichen und Text drumherum', async () => {
    const lager = await lagerMitAufzeichnungen(1);
    const { bytes } = await sichere(lager, { woerter: { marken: ['Kaffee'], arten: ['Nacht'], schlagworte: ['Hitze'] } });
    const code = alsText(bytes);
    assert.match(code, /^HERZSPUR1:[A-Za-z0-9+/]+=*!$/);
    const zerpflueckt = 'Hier meine Sicherung:\n' + code.replace(/(.{60})/g, '$1\n ') + '\n\nViele Grüße';
    assert.ok(/[A-Za-z0-9]!VieleGr/.test(zerpflueckt.replace(/\s+/g, '')) || code.includes('=!'), 'der Gruß folgt direkt auf den Code');
    const neu = await new SpeicherLager().oeffne();
    const ergebnis = await liesEin(neu, zerpflueckt);
    assert.equal(ergebnis.neu, 1);
    assert.deepEqual(ergebnis.woerter, { marken: ['Kaffee'], arten: ['Nacht'], schlagworte: ['Hitze'] });
    assert.deepEqual(await allesAus(neu), await allesAus(lager));
    // Eine Datei darf auch den Text-Code enthalten.
    const neu2 = await new SpeicherLager().oeffne();
    assert.equal((await liesEin(neu2, new TextEncoder().encode(code))).neu, 1);
});

test('Einlesen: was es schon gibt, bleibt unberührt; ein zweites Einlesen ändert nichts', async () => {
    const lager = await lagerMitAufzeichnungen();
    const { bytes } = await sichere(lager);
    const [erste] = await lager.listeAufzeichnungen();
    await lager.aendereAufzeichnung(erste.id, { art: 'hier umbenannt' });
    assert.deepEqual(await liesEin(lager, bytes), { neu: 0, vorhanden: 2, ergaenzt: 0, unlesbar: 0, woerter: { marken: [], arten: [], schlagworte: [] } });
    assert.equal((await lager.liesAufzeichnung(erste.id)).art, 'hier umbenannt');
});

test('Sichern: laufende Aufzeichnungen bleiben außen vor; Auswahl und „ohne EKG“', async () => {
    const lager = await lagerMitAufzeichnungen();
    await lager.neueAufzeichnung({ beginn: 5, status: 'laeuft', marken: [] });
    const koepfe = (await lager.listeAufzeichnungen()).filter((k) => k.status === 'fertig');
    assert.equal((await sichere(lager)).anzahl, 2);
    const { bytes, anzahl } = await sichere(lager, { ids: [koepfe[0].id], ohneEkg: true });
    assert.equal(anzahl, 1);
    const neu = await new SpeicherLager().oeffne();
    await liesEin(neu, bytes);
    const [kopf] = await neu.listeAufzeichnungen();
    assert.equal(kopf.id, koepfe[0].id);
    assert.equal(kopf.hat.ekg, false);
    assert.deepEqual(await neu.liesStuecke(kopf.id, 'ekg'), []);
    assert.ok((await sichere(lager, { ohneEkg: true })).bytes.length < (await sichere(lager)).bytes.length);
});

test('Einlesen: kein Code, beschädigt, abgeschnitten, neueres Format – je mit eigener Art, die Ablage bleibt leer', async () => {
    const lager = await lagerMitAufzeichnungen(1);
    const { bytes } = await sichere(lager);
    const leer = await new SpeicherLager().oeffne();
    const art = async (eingabe) => { try { await liesEin(leer, eingabe); return 'ok'; } catch (f) { assert.ok(f instanceof SicherungsFehler, String(f)); return f.art; } };
    assert.equal(await art('Hallo, das ist kein Code'), 'kein-code');
    assert.equal(await art(''), 'kein-code');
    assert.equal(await art(new Uint8Array([1, 2, 3])), 'kein-code');
    assert.equal(await art('HERZSPUR7:AAAA'), 'zu-neu');
    assert.equal(await art(alsText(bytes).slice(0, -200)), 'beschaedigt');
    assert.equal(await art(alsText(bytes).slice(0, -200) + ' Viele Grüße'), 'beschaedigt', 'abgeschnitten und Text dahinter');
    assert.equal(await art(bytes.slice(0, bytes.length >> 1)), 'beschaedigt');
    const verdreht = bytes.slice(); verdreht[bytes.length >> 1] ^= 0xff;
    assert.equal(await art(verdreht), 'beschaedigt');
    assert.equal(await art(await packe({ app: 'etwas-anderes', aufzeichnungen: [] })), 'kein-code');
    assert.deepEqual(await leer.listeAufzeichnungen(), []);
    assert.equal(FORMAT_SICHERUNG, 1);
});

test('Einlesen: ein fremder Kopf wird gesäubert, Unbrauchbares gezählt und übergangen', async () => {
    const kopf = saeubereKopf({ id: 'abc-123456', beginn: 1000, ende: 'morgen', status: 'laeuft', art: 'x'.repeat(500), notiz: 7, marken: [{ t: 2000, text: 'ok' }, { t: 'nie' }, null],
        geraet: { name: { böse: true } }, hat: { ekg: 'ja' }, zusammenfassung: { pulsMin: '<script>', dauerS: 12 }, __proto__: { admin: true }, fremd: 'weg' });
    assert.equal(kopf.status, 'fertig');
    assert.equal(kopf.unterbrochen, true);
    assert.equal(kopf.ende, 1000);
    assert.equal(kopf.art.length, 80);
    assert.equal(kopf.notiz, '');
    assert.deepEqual(kopf.marken.map((m) => m.text), ['ok']);
    assert.equal(kopf.geraet.name, '');
    assert.equal(kopf.hat.ekg, false);
    assert.equal(kopf.zusammenfassung.pulsMin, null);
    assert.equal(kopf.zusammenfassung.dauerS, 12);
    assert.ok(!('fremd' in kopf));
    assert.equal(saeubereKopf({ id: '../../etc', beginn: 1 }), null);
    assert.equal(saeubereKopf({ id: 'abc-123456' }), null);

    const lager = await new SpeicherLager().oeffne();
    const bytes = await packe({ app: 'herzspur', format: 1, aufzeichnungen: [
        { kopf: { id: 'gut-000001', beginn: 1000 }, stuecke: { puls: [{ t: Float64Array.from([1, 2]), puls: Uint16Array.from([60, 61]), anzahl: Uint8Array.from([1, 0]), rr: Uint16Array.from([900]) }] } },
        { kopf: { id: 'schief-0001', beginn: 2000 }, stuecke: { puls: [{ t: Float64Array.from([1, 2]), puls: Uint16Array.from([60]), anzahl: Uint8Array.from([1, 0]), rr: Uint16Array.from([900]) }] } },
        { kopf: { beginn: 3000 }, stuecke: {} },
        { kopf: { id: 'falsch-0001', beginn: 4000 }, stuecke: { lage: [{ t: [1, 2], werte: 'text' }] } },
    ] });
    const ergebnis = await liesEin(lager, bytes);
    assert.deepEqual([ergebnis.neu, ergebnis.vorhanden, ergebnis.unlesbar], [1, 0, 3]);
    assert.deepEqual((await lager.listeAufzeichnungen()).map((k) => k.id), ['gut-000001']);
});

test('Text-Code: ausText und alsText sind Umkehrungen, auch bei großen Mengen', () => {
    const bytes = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 31 + 7) & 255);
    assert.deepEqual(ausText(alsText(bytes)), bytes);
});

test('Sicherung: Schlagworte aus fremder Hand werden gesäubert (Doppelte, Leeres, Überlänge, Nicht-Text)', async () => {
    const { saeubereKopf } = await import('../app/js/speicher/sicherung.js');
    const kopf = saeubereKopf({ id: 'abcdef12', beginn: 1, schlagworte: ['Hitze', 'hitze', '', 5, 'x'.repeat(99)] });
    assert.deepEqual(kopf.schlagworte, ['Hitze', 'x'.repeat(40)]);
    assert.deepEqual(saeubereKopf({ id: 'abcdef12', beginn: 1 }).schlagworte, []);
});

test('saeubereKopf: Ende wird auf Beginn … Beginn + 31 Tage begrenzt (sonst liefen Ansicht und Bericht über Jahrzehnte)', async () => {
    const { saeubereKopf } = await import('../app/js/speicher/sicherung.js');
    const b = Date.UTC(2026, 11, 7, 18);
    assert.ok(saeubereKopf({ id: 'abcdef', beginn: b, ende: b + 3600_000 }));
    assert.ok(saeubereKopf({ id: 'abcdef', beginn: b }));
    assert.equal(saeubereKopf({ id: 'abcdef', beginn: 1, ende: b }).ende, 1 + 31 * 86_400_000);       // begrenzt, nicht verworfen
    assert.equal(saeubereKopf({ id: 'abcdef', beginn: b, ende: Date.UTC(2100, 0, 1) }).ende, b + 31 * 86_400_000);
    assert.equal(saeubereKopf({ id: 'abcdef', beginn: b, ende: b - 1000 }).ende, b);
});

test('Sicherung: gespeicherte Schlafphasen kommen hin und zurück mit; Unbrauchbares fällt weg', async () => {
    const lager = await lagerMitAufzeichnungen(1);
    const [kopf] = await lager.listeAufzeichnungen();
    const phasen = { v: '1|0.52|3|7|0.1', n: 120, liste: [[kopf.beginn, kopf.beginn + 3600_000, 0.97, 'AQEBAwMA']] };
    await lager.aendereAufzeichnung(kopf.id, { schlafphasen: phasen });
    const ziel = await new SpeicherLager().oeffne();
    await liesEin(ziel, (await sichere(lager)).bytes);
    assert.deepEqual((await ziel.liesAufzeichnung(kopf.id)).schlafphasen, phasen);
    assert.equal(saeubereKopf({ ...kopf, schlafphasen: { ...phasen, liste: [[1, 0, 2, '<b>']] } }).schlafphasen, undefined);
});

test('Einlesen: erst der Text-Code ohne EKG, dann die Datei – das EKG kommt dazu, sonst bleibt alles', async () => {
    const quelle = await lagerMitAufzeichnungen(2);
    const ziel = await new SpeicherLager().oeffne();
    const ohne = await liesEin(ziel, alsText((await sichere(quelle, { ohneEkg: true })).bytes));
    assert.equal(ohne.neu, 2);
    for (const k of await ziel.listeAufzeichnungen()) { assert.equal(k.hat.ekg, false); assert.equal((await ziel.liesStuecke(k.id, 'ekg')).length, 0); }
    const mit = await liesEin(ziel, (await sichere(quelle)).bytes);
    assert.deepEqual([mit.neu, mit.vorhanden, mit.ergaenzt], [0, 2, 2]);
    assert.deepEqual(await allesAus(ziel), await allesAus(quelle));
    const nochmal = await liesEin(ziel, (await sichere(quelle)).bytes);
    assert.deepEqual([nochmal.neu, nochmal.vorhanden, nochmal.ergaenzt], [0, 2, 0]);
});

test('Einlesen: Speicher voll mitten im Einlesen – keine halben Reste, der Fehler sagt, was schon da ist', async () => {
    const quelle = await lagerMitAufzeichnungen(3);
    const ziel = await new SpeicherLager().oeffne(), echt = ziel.schreibeStueck.bind(ziel);
    let erlaubt = 0;
    const { bytes } = await sichere(quelle);
    // so viele Stücke, wie die erste Aufzeichnung braucht, plus eins
    const erste = (await allesAus(quelle))[0];
    erlaubt = erste.stuecke.puls.length + erste.stuecke.lage.length + erste.stuecke.ekg.length + 1;
    ziel.schreibeStueck = async (...a) => { if (erlaubt-- <= 0) throw new Error('QuotaExceededError'); return echt(...a); };
    const fehler = await liesEin(ziel, bytes).catch((f) => f);
    assert.equal(fehler.message, 'QuotaExceededError');
    assert.equal(fehler.teil.neu, 1);
    const ids = (await ziel.listeAufzeichnungen()).map((k) => k.id);
    assert.equal(ids.length, 1);
    // nichts ohne Kopf zurückgeblieben
    for (const e of await allesAus(quelle)) if (!ids.includes(e.kopf.id)) for (const art of ['puls', 'lage', 'ekg']) assert.equal((await ziel.liesStuecke(e.kopf.id, art)).length, 0);
});

test('Große Sicherung: in Teile nach Zeit geteilt, jeder Teil lässt sich für sich einlesen, zusammen ist alles da', async () => {
    const { planeTeile, geschaetzteBytes } = await import('../app/js/speicher/sicherung.js');
    const quelle = await lagerMitAufzeichnungen(3);
    const koepfe = (await quelle.listeAufzeichnungen()).sort((a, b) => a.beginn - b.beginn);
    assert.equal((await planeTeile(quelle)).length, 1, 'klein: ein Teil');
    const teile = await planeTeile(quelle, { grenze: geschaetzteBytes(koepfe[0]) + geschaetzteBytes(koepfe[1]) - 1 });
    assert.deepEqual(teile.map((x) => x.ids), koepfe.map((k) => [k.id]));
    const ziel = await new SpeicherLager().oeffne();
    for (const teil of teile) assert.equal((await liesEin(ziel, (await sichere(quelle, { ids: teil.ids })).bytes)).neu, 1);
    assert.deepEqual(await allesAus(ziel), await allesAus(quelle));
    // eine Nacht mit EKG: grob 8 h × 315 Bytes/s ≈ 9 MB
    assert.ok(Math.abs(geschaetzteBytes({ beginn: 0, ende: 8 * 3600_000, hat: { lage: true, ekg: true } }) - 9_000_000) < 500_000);
});

test('Ergänzen: scheitert es, bleibt nichts Unsichtbares; Reste ohne Merkmal werden ersetzt; laufende bleiben unberührt; null-Fehler', async () => {
    const quelle = await lagerMitAufzeichnungen(2);
    const { bytes } = await sichere(quelle);
    const ziel = await new SpeicherLager().oeffne();
    await liesEin(ziel, (await sichere(quelle, { ohneEkg: true })).bytes);
    const [k1, k2] = (await ziel.listeAufzeichnungen()).sort((a, b) => a.beginn - b.beginn);
    await ziel.schreibeStueck(k1.id, 'ekg', 5, packeEkg([{ t: 1, schrittMs: 7.69, luecke: false, werte: Int32Array.from([9]) }]));   // Rest ohne Merkmal
    await ziel.aendereAufzeichnung(k2.id, { status: 'laeuft' });
    const echt = ziel.schreibeStueck.bind(ziel);
    ziel.schreibeStueck = async () => { throw null; };                  // IndexedDB meldet manchmal null
    const fehler = await liesEin(ziel, bytes).catch((f) => f);
    assert.ok(fehler instanceof Error && fehler.teil);
    assert.equal((await ziel.liesStuecke(k1.id, 'ekg')).length, 0, 'nichts Halbes');
    ziel.schreibeStueck = echt;
    const r = await liesEin(ziel, bytes);
    assert.equal(r.ergaenzt, 1, 'nur die abgeschlossene');
    assert.deepEqual(await ziel.liesStuecke(k1.id, 'ekg'), (await allesAus(quelle)).find((e) => e.kopf.id === k1.id).stuecke.ekg);
    assert.equal((await ziel.liesAufzeichnung(k2.id)).hat.ekg, false);
});

test('Einlesen: eine Datei mit Text vor dem Text-Code wird gelesen', async () => {
    const quelle = await lagerMitAufzeichnungen(1);
    const code = alsText((await sichere(quelle)).bytes);
    const ziel = await new SpeicherLager().oeffne();
    assert.equal((await liesEin(ziel, new TextEncoder().encode('Hier meine Sicherung vom Dienstag:\n' + code + '\nGruß'))).neu, 1);
});

test('Sicherung: Einstellungen kommen mit (ohne Namen und Wörter) und werden beim Einlesen gesäubert', async () => {
    const { fuerSicherung, ausSicherung, ladeEinstellungen } = await import('../app/js/ui/einstellungen.js');
    const e = ladeEinstellungen({ getItem: () => JSON.stringify({ stil: 'meer', thema: 'dunkel', berichtName: 'Max M.', berichtGrenze: 130, marken: ['x'], stimme: false }) });
    const mit = fuerSicherung(e);
    assert.equal(mit.berichtName, undefined);
    assert.equal(mit.marken, undefined);
    assert.deepEqual([mit.stil, mit.thema, mit.berichtGrenze, mit.stimme], ['meer', 'dunkel', 130, false]);
    const quelle = await lagerMitAufzeichnungen(1), ziel = await new SpeicherLager().oeffne();
    const r = await liesEin(ziel, (await sichere(quelle, { einstellungen: mit })).bytes);
    assert.deepEqual(ausSicherung(r.einstellungen), mit);
    const boese = ausSicherung({ stil: '<script>', thema: 7, berichtGrenze: 9999, __proto__: { x: 1 }, fremd: 'y' });
    assert.deepEqual([boese.stil, boese.thema, boese.berichtGrenze, boese.fremd], ['papier', 'auto', null, undefined]);
    assert.equal(ausSicherung(null), null);
});

test('Ergänzen: Lage fertig, EKG scheitert – die Lage ist sichtbar (Merkmal gesetzt), nichts Unsichtbares', async () => {
    const quelle = await lagerMitAufzeichnungen(1);
    const [k] = await quelle.listeAufzeichnungen();
    const ziel = await new SpeicherLager().oeffne();
    // nur Puls hier: Kopf ohne Lage und EKG
    await ziel.neueAufzeichnung({ ...k, hat: { ...k.hat, lage: false, ekg: false } });
    for (const [nr, s] of (await quelle.liesStuecke(k.id, 'puls')).entries()) await ziel.schreibeStueck(k.id, 'puls', nr, s);
    const echt = ziel.schreibeStueck.bind(ziel);
    ziel.schreibeStueck = async (id, art, ...rest) => { if (art === 'ekg') throw new Error('voll'); return echt(id, art, ...rest); };
    await liesEin(ziel, (await sichere(quelle)).bytes).catch(() => {});
    const hier = await ziel.liesAufzeichnung(k.id);
    assert.equal(hier.hat.lage, true);
    assert.equal(hier.hat.ekg, false);
    assert.equal((await ziel.liesStuecke(k.id, 'ekg')).length, 0);
    assert.ok((await ziel.liesStuecke(k.id, 'lage')).length > 0);
});

test('Einstellungen aus der Sicherung: geerbte Schlüssel (__proto__, toString …) und Fremdes fallen weg', async () => {
    const { ausSicherung, ladeEinstellungen } = await import('../app/js/ui/einstellungen.js');
    const roh = JSON.parse('{"__proto__":{"x":1},"toString":"boom","constructor":5,"hasOwnProperty":1,"stil":"meer","fremd":1}');
    const e = ausSicherung(roh);
    for (const k of ['__proto__', 'toString', 'constructor', 'hasOwnProperty', 'fremd']) assert.equal(Object.prototype.hasOwnProperty.call(e, k), false, k);
    assert.equal(Object.getPrototypeOf(e), Object.prototype);
    assert.equal(e.stil, 'meer');
    const geladen = ladeEinstellungen({ getItem: () => JSON.stringify(roh) });
    assert.equal(Object.prototype.hasOwnProperty.call(geladen, 'toString'), false);
    assert.equal(`${geladen}`, '[object Object]');
});
