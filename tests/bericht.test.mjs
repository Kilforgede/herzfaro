// Prüft den Messbericht: Inhalt aus einer künstlichen geführten Messung, Text-Fassung, beide Sprachen, keine wertenden Wörter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { baueBericht, berichtAlsText, pulsVerlauf } from '../app/js/bericht.js';
import { setzeSprache } from '../app/js/texte/index.js';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { Rekorder, liesNachrichten } from '../app/js/speicher/rekorder.js';
import { UebungsSensor } from '../app/js/geraet/simulator.js';

async function testAufzeichnung() {
    const uhr = { t: 1_750_000_000_000 };
    const lager = await new SpeicherLager().oeffne();
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 8 });
    await sensor.verbinden();
    const rekorder = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    const test = { art: 'stehen', variante: 'frei', liegenSollMs: 300_000, umstaende: ['koffein'], liegenAb: uhr.t, stehenAb: null, ende: null, abgebrochen: false, abbruchGrund: '', blutdruck: [] };
    await rekorder.beginne(sensor, { art: 'Liegen und Stehen', test });
    for (let i = 0; i < 900; i++) {
        uhr.t += 1000; sensor.schritt();
        if (i === 299) { test.stehenAb = uhr.t; await rekorder.setzeMarke('aufgestanden'); }
        if (i === 365) test.blutdruck.push({ t: uhr.t, sys: 121, dia: 79, wann: 'stehen' });
    }
    test.ende = uhr.t;
    await rekorder.setzeTest(test);
    await rekorder.benenne({ notiz: 'erste Zeile\nzweite Zeile' });
    const kopf = await rekorder.beende();
    return { kopf, nachrichten: await liesNachrichten(lager, kopf.id), jetzt: uhr.t };
}

test('Bericht: Abschnitte und Kernwerte einer geführten Messung, Text-Fassung vollständig', async () => {
    setzeSprache('de');
    const { kopf, nachrichten, jetzt } = await testAufzeichnung();
    const bericht = baueBericht(kopf, nachrichten, { name: 'Erika Beispiel', jetzt });
    assert.deepEqual(bericht.abschnitte.map((a) => a.titel), ['Überblick', 'Marken', 'Messprotokoll: Liegen und Stehen', 'Schwankung von Schlag zu Schlag',
        'Notiz', 'Pulsverlauf in Zahlen (je 1 min)', 'Gerät, Verfahren und Grenzen der Messung']);
    // Erklärungen stehen nur noch gesammelt am Ende, nicht mehr in den Abschnitten mit Messwerten.
    assert.ok(bericht.abschnitte.slice(0, -1).every((a) => !a.text?.length || a.titel === 'Notiz'));
    const marken = bericht.abschnitte[1];
    assert.deepEqual(marken.tabelle.kopf.slice(0, 3), ['Nr.', 'Uhrzeit', 'Marke des Nutzers']);
    const protokoll = bericht.abschnitte[2];
    assert.equal(protokoll.tabelle.zeilen.length, 10);
    assert.match(protokoll.tabelle.zeilen[4].join(' '), /^5 8[4-8] \+2[2-6]$/);
    const text = berichtAlsText(bericht);
    for (const erwartet of ['HERZFARO – MESSBERICHT', 'Kein Medizinprodukt', 'Name: Erika Beispiel', 'Puls im Liegen (letzte 2 Minuten): 6', 'Blutdruck: 121/79 mmHg nach 1 min 6 s Stehen',
        'Umstände: heute Koffein', 'aufgestanden', 'zweite Zeile', 'Uhrzeit | Puls Mittel | niedrigster | höchster', 'Lipponen und Tarvainen', 'Keine Blutdruckmessung durch das Gerät']) {
        assert.ok(text.includes(erwartet), `fehlt im Text: ${erwartet}`);
    }
    assert.ok(!/\b(POTS|Diagnose|auffällig|unauffällig|normal|erhöht|krankhaft|Tachykardie)\b/i.test(text), 'keine wertenden Wörter und keine Krankheitsnamen');
    assert.ok(!text.includes('undefined') && !text.includes('NaN') && !/\b(bericht|protokoll|hrv|detail)\.[a-z]/.test(text), 'keine Lücken in den Texten');
    assert.ok(text.split('\n').length > 40);
});

test('Bericht: auf Englisch vollständig und ebenfalls ohne Urteil; ohne Schlagabstände fehlt der Abschnitt zur Schwankung', async () => {
    const { kopf, nachrichten, jetzt } = await testAufzeichnung();
    setzeSprache('en');
    try {
        const text = berichtAlsText(baueBericht(kopf, nachrichten, { jetzt }));
        assert.ok(text.includes('HERZFARO – MEASUREMENT REPORT') && text.includes('Not a medical device') && text.includes('Largest change in minutes 2 to 10'));
        assert.ok(!/\b(POTS|diagnos\w*|abnormal|elevated|tachycardia)\b/i.test(text));
        assert.ok(!/\b(bericht|protokoll|hrv|detail)\.[a-z]/.test(text));
        const ohne = baueBericht({ ...kopf, test: null }, nachrichten.map((n) => ({ ...n, rr: [] })), { jetzt });
        assert.ok(!ohne.abschnitte.some((a) => a.titel === 'Beat-to-beat variation'));
        assert.ok(!ohne.abschnitte.some((a) => a.titel.startsWith('Record:')));
    } finally { setzeSprache('de'); }
});

test('Bericht: mit Lagesensor steht die Haltung je Abschnitt mit mittlerem Puls drin – ohne ihn fehlt der Abschnitt', async () => {
    setzeSprache('de');
    const { kopf, nachrichten, jetzt } = await testAufzeichnung();
    const lage = [];
    for (let t = kopf.beginn; t < kopf.beginn + 900_000; t += 1400) lage.push(t < kopf.beginn + 300_000 ? { t, x: -30, y: 0, z: 1000, bewegung: 3 } : { t, x: -975, y: 0, z: -200, bewegung: 6 });
    const bericht = baueBericht(kopf, nachrichten, { jetzt, lage });
    const teil = bericht.abschnitte.find((a) => a.titel === 'Haltung laut Lagesensor');
    assert.deepEqual(teil.tabelle.zeilen.map((z) => z[1]), ['liegend', 'aufrecht']);
    assert.match(teil.tabelle.zeilen[0][4], /^6\d$/);
    assert.match(teil.tabelle.zeilen[1][4], /^8\d$/);
    assert.equal(teil.zeilen[2][1], '1');
    assert.ok(berichtAlsText(bericht).includes('Ab | Haltung | Dauer | Neigung | Puls Mittel'));
    assert.ok(!baueBericht(kopf, nachrichten, { jetzt }).abschnitte.some((a) => a.titel === 'Haltung laut Lagesensor'));
});

test('Bericht: mit EKG steht ein Anhang mit Streifen um die Marke und am höchsten und niedrigsten Puls drin – ohne EKG nicht', async () => {
    setzeSprache('de');
    const { kopf, nachrichten, jetzt } = await testAufzeichnung();
    const ekg = Array.from({ length: 1600 }, (_, b) => ({ t: kopf.beginn + b * 73 * (1000 / 130), schrittMs: 1000 / 130, luecke: false, werte: new Int16Array(73) }));
    const bericht = baueBericht(kopf, nachrichten, { jetzt, ekg });
    const anhang = bericht.abschnitte.find((a) => a.titel === 'Anhang: EKG-Streifen');
    assert.ok(anhang.streifen.length >= 1 && anhang.streifen.length <= 3);
    assert.ok(anhang.streifen.some((s) => /längster Schlagabstand laut Gerät \(\d,\d\d s\)/.test(s.titel)));
    // Der Streifen an der Marke steht bei den Marken.
    assert.ok(bericht.abschnitte.find((a) => a.titel === 'Marken').streifen.some((s) => /Marke 1 „aufgestanden“/.test(s.titel)));
    assert.ok(anhang.streifen.some((s) => s.titel.includes('höchster Puls der Aufzeichnung')));
    const text = berichtAlsText(bericht);
    assert.ok(text.includes('Streifen 1: ') && text.includes('25 mm je Sekunde und 10 mm je Millivolt') && text.includes('130 Werte je Sekunde') && text.includes('Druckfassung'));
    // ohne EKG: keine EKG-Streifen, aber je Marke die Pulskurve von 5 min davor bis 5 min danach
    const ohne = baueBericht(kopf, nachrichten, { jetzt }).abschnitte;
    assert.ok(!ohne.some((a) => a.streifen?.some((s) => !s.ohneEkg)));
    const umMarke = ohne.find((a) => a.titel === 'Marken').streifen[0];
    assert.ok(umMarke.ohneEkg && umMarke.kurve.bis - umMarke.kurve.von === 10 * 60_000 && /kein EKG/.test(umMarke.titel));
    assert.ok(bericht.abschnitte.find((a) => a.titel === 'Marken').streifen.every((s) => s.kurve && !s.ohneEkg));
    // Sparsamer Maßstab: 60 Sekunden je Streifen, der Text nennt den Maßstab und sagt, dass er verkleinert ist.
    const sparsam = baueBericht(kopf, nachrichten, { jetzt, ekg, massstab: 'sparsam' }), anhangSparsam = sparsam.abschnitte.find((a) => a.titel === 'Anhang: EKG-Streifen');
    assert.ok(anhangSparsam.streifen.every((s) => s.bis - s.von === 60_000));
    const textSparsam = berichtAlsText(sparsam);
    assert.ok(textSparsam.includes('12,5 mm je Sekunde und 5 mm je Millivolt') && textSparsam.includes('0,08 s und 0,2 mV') && textSparsam.includes('sparsamen Maßstab'));
    assert.ok(text.includes('0,04 s und 0,1 mV') && !text.includes('sparsamen Maßstab'));
});

test('Pulsverlauf in Zahlen: Mittel, kleinster und größter Wert je Raster; Raster ohne Werte fehlen', () => {
    const n = [{ t: 1000, puls: 60 }, { t: 30_000, puls: 70 }, { t: 61_000, puls: 80 }, { t: 185_000, puls: 0 }, { t: 190_000, puls: 90 }];
    assert.deepEqual(pulsVerlauf(n, 0, 60_000), [
        { t: 0, mittel: 65, min: 60, max: 70, anzahl: 2 }, { t: 60_000, mittel: 80, min: 80, max: 80, anzahl: 1 }, { t: 180_000, mittel: 90, min: 90, max: 90, anzahl: 1 }]);
});

test('Bericht: eine lange Aufzeichnung bekommt die Stundenübersicht mit Tag und Nacht – eine kurze nicht', () => {
    setzeSprache('de');
    const beginn = new Date(2026, 5, 10, 20, 30).getTime(), sekunden = 3 * 3600;
    const nachrichten = Array.from({ length: sekunden }, (_, i) => ({ t: beginn + i * 1000, puls: i < 5400 ? 75 : 58, rr: [] }));
    const lage = Array.from({ length: 7000 }, (_, i) => ({ t: beginn + i * 1420, x: i < 3800 ? -980 : -110, y: 0, z: i < 3800 ? 100 : 960, bewegung: 5 }));
    const kopf = { id: 'lang', beginn, ende: beginn + sekunden * 1000, status: 'fertig', art: 'Langzeit', marken: [], hat: { lage: true }, geraet: {} };
    const bericht = baueBericht(kopf, nachrichten, { jetzt: beginn + sekunden * 1000, lage });
    const stunden = bericht.abschnitte.find((a) => a.titel === 'Puls je Stunde');
    assert.ok(stunden);
    assert.equal(stunden.tabelle.zeilen.length, 4);                    // 20–21 (halb), 21–22, 22–23, 23–24 (halb)
    assert.deepEqual(stunden.tabelle.zeilen[0].slice(1, 5), ['75', '75', '75', '30']);
    assert.deepEqual(stunden.tabelle.zeilen[2].slice(1, 4), ['58', '58', '58']);
    assert.equal(stunden.tabelle.kopf.length, 7);
    assert.match(stunden.zeilen[0][1], /niedrigster 75, Mittel 75, höchster 75 je Minute – Messzeit 1 h 30 min/);
    assert.match(stunden.zeilen[1][1], /niedrigster 58/);
    const haltung = bericht.abschnitte.find((a) => a.titel === 'Haltung laut Lagesensor');
    assert.deepEqual(haltung.zeilen.slice(-2), [['Mittlerer Puls im Liegen', '58 je Minute'], ['Mittlerer Puls aufrecht', '75 je Minute']]);
    const grenzen = bericht.abschnitte.find((a) => a.titel === 'Zeit mit Puls über 100 und unter 50');
    assert.deepEqual(grenzen.tabelle.kopf, ['Lage', 'Messzeit', 'über 100', 'unter 50']);
    assert.deepEqual(grenzen.tabelle.zeilen.map((z) => z[0]), ['liegend, ruhig', 'aufrecht, ruhig (Sitzen oder Stehen)', 'ohne Lagesensor', 'zusammen']);
    assert.deepEqual(grenzen.tabelle.zeilen.at(-1), ['zusammen', '3 h 00 min', '0 s', '0 s']);
    assert.match(grenzen.erklaerung.join(' '), /Sheldon.*ACC\/AHA\/HRS 2018/);
    assert.ok(!grenzen.erklaerung.join(' ').includes('{'), 'alle Platzhalter gefüllt');
    const mitEigener = baueBericht(kopf, nachrichten, { jetzt: beginn + sekunden * 1000, lage, eigeneGrenze: 70 }).abschnitte.find((a) => a.titel === grenzen.titel);
    assert.equal(mitEigener.tabelle.kopf.at(-1), 'über 70 (eigene Grenze)');
    assert.deepEqual(mitEigener.tabelle.zeilen.at(-1).slice(-1), ['1 h 30 min']);      // die 90 Minuten mit Puls 75
    assert.match(mitEigener.erklaerung.at(-1), /selbst gewählt/);
    const ohneLage = baueBericht(kopf, nachrichten, { jetzt: beginn + sekunden * 1000 }).abschnitte.find((a) => a.titel === grenzen.titel);
    assert.deepEqual(ohneLage.tabelle.zeilen.map((z) => z[0]), ['zusammen']);
    assert.match(ohneLage.erklaerung[0], /Ohne Lagesensor/);
    assert.match(grenzen.erklaerung[0], /In Bewegung/);
    assert.ok(!baueBericht({ ...kopf, ende: beginn + 3600_000 }, nachrichten.slice(0, 3600), {}).abschnitte.some((a) => a.titel === 'Puls je Stunde'));
    // Ein Lage-Eintrag mit falscher Zeit 30 Stunden später bringt keine zusätzliche Stunde und keinen Haltungs-Abschnitt.
    const mitAusreisser = baueBericht(kopf, nachrichten, { jetzt: beginn + sekunden * 1000, lage: [...lage, { t: beginn + 30 * 3600_000, x: -980, y: 0, z: 100, bewegung: 5 }] });
    assert.equal(mitAusreisser.abschnitte.find((a) => a.titel === 'Puls je Stunde').tabelle.zeilen.length, 4);
    assert.deepEqual(mitAusreisser.abschnitte.find((a) => a.titel === 'Haltung laut Lagesensor').tabelle.zeilen, haltung.tabelle.zeilen);
});


test('Eigene Pulsgrenze: nur ganze Zahlen von 60 bis 220, sonst keine', async () => {
    const { eigeneGrenze, ladeEinstellungen } = await import('../app/js/ui/einstellungen.js');
    assert.deepEqual([eigeneGrenze('120'), eigeneGrenze(99.6), eigeneGrenze(''), eigeneGrenze(null), eigeneGrenze(59), eigeneGrenze(221), eigeneGrenze('abc')], [120, 100, null, null, null, null, null]);
    const speicher = { getItem: () => JSON.stringify({ berichtGrenze: 'x' }) };
    assert.equal(ladeEinstellungen(speicher).berichtGrenze, null);
});

test('Dauer: erst auf Minuten runden, dann in Stunden teilen – nie „60 min“', async () => {
    const { dauerLang } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    assert.deepEqual([dauerLang(7170), dauerLang(3599), dauerLang(3540), dauerLang(5400), dauerLang(59)], ['2 h 00 min', '1 h 00 min', '59 min', '1 h 30 min', '59 s']);
});

test('Bericht: unter der Kurve an einer Marke die Haltung laut Lagesensor im selben Zeitraum', async () => {
    const { baueBericht } = await import('../app/js/bericht.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    const T = new Date(2026, 11, 7, 10, 0).getTime();
    const nachrichten = Array.from({ length: 1800 }, (_, i) => ({ t: T + (i + 1) * 1000, puls: i < 900 ? 62 : 90, rr: [] }));
    // je Sekunde ein Lage-Eintrag: 15 min liegend (Schwerkraft quer), dann aufrecht (Schwerkraft längs)
    const lage = Array.from({ length: 1800 }, (_, i) => (i < 900 ? { t: T + i * 1000, x: 0, y: 0, z: 1000, bewegung: 5 } : { t: T + i * 1000, x: 1000, y: 0, z: 0, bewegung: 5 }));
    const kopf = { id: 'h', beginn: T, ende: T + 1_800_000, status: 'fertig', art: 'Alltag', marken: [{ id: 'm', t: T + 900_000, text: 'aufgestanden', gesetzt: T }] };
    const b = baueBericht(kopf, nachrichten, { lage, jetzt: T + 2_000_000 });
    const k = b.abschnitte.find((a) => a.titel === 'Marken').streifen[0].kurve;
    assert.deepEqual(k.haltung.map((h) => h.haltung), ['liegend', 'aufrecht']);
    assert.equal(k.haltung[0].von, k.von);
    assert.equal(k.haltung.at(-1).bis, k.bis);
});
