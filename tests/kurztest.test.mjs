// Prüft die kurzen geführten Messungen (kern/kurztest.js): Ruhemessung für Geräte ohne Lagesensor und „Tiefes Atmen“ –
// an künstlichen Reihen mit bekanntem Verlauf. Zahlen ohne Normwert; geprüft wird nur, dass richtig gerechnet wird.
import test from 'node:test';
import assert from 'node:assert/strict';
import { werteRuheAus, werteAtmenAus, saeubereKurztest, RUHE_GESAMT_MS, ATMEN_GESAMT_MS, ATMEN_RUHIG_MS } from '../app/js/kern/kurztest.js';
import { ruheFenster } from '../app/js/kern/anspannung.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const T0 = 1_750_000_000_000;
// Schläge nach einer Funktion abstand(tMs seit Beginn) → Nachrichten im Sekundentakt wie beim Gurt.
function reihe(sekunden, abstand, { verloren = () => false, mitAbstaenden = true } = {}) {
    const aus = [];
    let t = 0, schlag = abstand(0);
    for (let s = 1; s <= sekunden; s++) {
        const rr = [];
        while (t + schlag <= s * 1000) { t += schlag; rr.push(msZuRr(schlag)); schlag = abstand(t); }
        if (!verloren(s)) aus.push({ t: T0 + s * 1000, puls: rr.length ? Math.round(60000 / (rrMsMittel(rr))) : 0, rr: mitAbstaenden ? rr : [] });
    }
    return aus;
}
const ruhig = (t) => Math.round(1000 + 40 * Math.sin((2 * Math.PI * t) / 4700) + ((t / 997) % 3) - 1);
const rrMsMittel = (rr) => rr.reduce((s, r) => s + (r * 1000) / 1024, 0) / rr.length;

test('Ruhemessung: Puls und RMSSD aus den 2 Minuten nach 90 s Einschwingen', () => {
    // vorher (Einschwingen) schneller, dann um 1000 ms mit Atemschwingung → Puls 60, RMSSD einige zehn ms
    const n = reihe(215, (t) => (t < 90_000 ? 700 : ruhig(t)));
    const e = werteRuheAus(n, { beginn: T0, ende: T0 + RUHE_GESAMT_MS });
    assert.equal(e.vollstaendig, true);
    assert.ok(Math.abs(e.puls - 60) < 1, `Puls ${e.puls}`);
    assert.ok(e.rmssd > 20 && e.rmssd < 70, `RMSSD ${e.rmssd}`);
    assert.equal(e.ausSchlagabstaenden, true);
});

test('Ruhemessung: vorzeitig beendet – keine Werte; ohne Schlagabstände nur Puls', () => {
    const n = reihe(215, () => 1000);
    const kurz = werteRuheAus(n, { beginn: T0, ende: T0 + 150_000 });
    assert.equal(kurz.vollstaendig, false);
    assert.equal(kurz.rmssd, null);
    const ohne = werteRuheAus(reihe(215, () => 1000, { mitAbstaenden: false }), { beginn: T0, ende: T0 + RUHE_GESAMT_MS });
    assert.equal(ohne.ausSchlagabstaenden, false);
    assert.ok(Math.abs(ohne.puls - 60) < 1);
    assert.equal(ohne.rmssd, null);
});

test('Ruhe-Fenster: ohne Lagesensor nur aus einer vollständigen geführten Ruhemessung, mit der angegebenen Haltung', () => {
    const n = reihe(215, ruhig);
    assert.deepEqual(ruheFenster(n, []), []);
    const liegend = ruheFenster(n, [], { art: 'ruhe', haltung: 'liegend', beginn: T0, ende: T0 + RUHE_GESAMT_MS });
    assert.equal(liegend.length, 1);
    assert.equal(liegend[0].haltung, 'liegend');
    assert.equal(liegend[0].t, T0 + 90_000 + 60_000);
    assert.equal(ruheFenster(n, [], { art: 'ruhe', haltung: 'sitzend', beginn: T0, ende: T0 + RUHE_GESAMT_MS })[0].haltung, 'aufrecht');
    assert.deepEqual(ruheFenster(n, [], { art: 'ruhe', haltung: 'sitzend', beginn: T0, ende: T0 + 200_000 }), []);
    assert.deepEqual(ruheFenster(n, [], { art: 'stehen', liegenAb: T0 }), []);
});

// Atmung: Abstand schwingt mit 10 s Periode zwischen 800 und 1200 ms (Puls 75 bis 50) – ab der zweiten Minute.
const atmend = (t) => (t < ATMEN_RUHIG_MS ? 1000 : 1000 + 200 * Math.sin((2 * Math.PI * (t - ATMEN_RUHIG_MS)) / 10_000));

test('Tiefes Atmen: je Zyklus längster und kürzester Abstand; Pulsunterschied und Verhältnis E:I', () => {
    const e = werteAtmenAus(reihe(125, atmend), { beginn: T0, ende: T0 + ATMEN_GESAMT_MS });
    assert.equal(e.vollstaendig, true);
    assert.ok(Math.abs(e.ruhePuls - 60) < 1, `Ruhepuls ${e.ruhePuls}`);
    assert.equal(e.zyklen.length, 6);
    assert.equal(e.gewertet, 6);
    // längster nahe 1200, kürzester nahe 800 → E:I nahe 1,5, Unterschied nahe 75 − 50 = 25
    assert.ok(e.ei > 1.35 && e.ei < 1.55, `E:I ${e.ei}`);
    assert.ok(e.unterschied > 18 && e.unterschied < 27, `Unterschied ${e.unterschied}`);
});

test('Tiefes Atmen: ein Zyklus mit verlorener Nachricht zählt nicht; ohne Schlagabstände kein Ergebnis', () => {
    const e = werteAtmenAus(reihe(125, atmend, { verloren: (s) => s === 85 }), { beginn: T0, ende: T0 + ATMEN_GESAMT_MS });
    assert.equal(e.gewertet, 5);
    assert.equal(e.zyklen[2].gewertet, false);
    const ohne = werteAtmenAus(reihe(125, atmend, { mitAbstaenden: false }), { beginn: T0, ende: T0 + ATMEN_GESAMT_MS });
    assert.equal(ohne.ausSchlagabstaenden, false);
    assert.equal(ohne.ei, null);
    assert.equal(ohne.gewertet, 0);
});

test('Tiefes Atmen: abgebrochen nach drei Zyklen – nur die fertigen zählen', () => {
    const e = werteAtmenAus(reihe(125, atmend), { beginn: T0, ende: T0 + ATMEN_RUHIG_MS + 30_000 });
    assert.equal(e.vollstaendig, false);
    assert.equal(e.gewertet, 3);
});

test('Kurze Messungen: Angaben werden gesäubert, Fremdes ergibt null', () => {
    assert.equal(saeubereKurztest(null), null);
    assert.equal(saeubereKurztest({ art: 'xyz', beginn: 1 }), null);
    assert.equal(saeubereKurztest({ art: 'ruhe' }), null);
    assert.deepEqual(saeubereKurztest({ art: 'atmen', haltung: 'kopfstand', beginn: 5, ende: 2, abgebrochen: 'ja', boese: 1 }),
        { art: 'atmen', haltung: 'sitzend', beginn: 5, ende: null, abgebrochen: false });
});

test('Ruhe-Fenster beim Abschließen: berechneRuhe liest die Angaben der Ruhemessung aus dem Kopf (ohne Lagesensor)', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { berechneRuhe } = await import('../app/js/speicher/rekorder.js');
    const { packePuls } = await import('../app/js/kern/stuecke.js');
    const { entpackeRuhe } = await import('../app/js/kern/anspannung.js');
    const lager = await new SpeicherLager().oeffne();
    const kopf = await lager.neueAufzeichnung({ beginn: T0, ende: T0 + RUHE_GESAMT_MS, status: 'fertig', marken: [], test: { art: 'ruhe', haltung: 'sitzend', beginn: T0, ende: T0 + RUHE_GESAMT_MS, abgebrochen: false } });
    await lager.schreibeStueck(kopf.id, 'puls', 0, packePuls(reihe(215, ruhig)));
    const fenster = entpackeRuhe(await berechneRuhe(lager, kopf.id));
    assert.equal(fenster.length, 1);
    assert.equal(fenster[0].haltung, 'aufrecht');
});

test('Ruhe-Fenster der geführten Ruhemessung auch mit Lagesensor: Haltung laut Sensor; Unruhe im Fenster → kein Wert', () => {
    const n = reihe(215, ruhig);
    const test = { art: 'ruhe', haltung: 'sitzend', beginn: T0, ende: T0 + RUHE_GESAMT_MS };
    // Lage-Einträge je Sekunde, erst ab 1,4 s nach Beginn und bis 1 s vor Ende (wie beim Gurt) – liegend (Schwerkraft auf z), ruhig
    const lage = (bewegung) => Array.from({ length: 208 }, (_, i) => ({ t: T0 + 1400 + i * 1000, x: 0, y: 0, z: 1000, bewegung: bewegung(i) }));
    const still = ruheFenster(n, lage(() => 0), test);
    assert.equal(still.length, 1);
    assert.equal(still[0].haltung, 'liegend');
    assert.deepEqual(ruheFenster(n, lage((i) => (i > 100 && i < 160 ? 500 : 0)), test), []);
});

test('Ruhemessung und Tiefes Atmen ohne Ende (Absturz): bis zur letzten Nachricht ausgewertet', async () => {
    const { werteRuheAus, werteAtmenAus, RUHE_GESAMT_MS, ATMEN_GESAMT_MS } = await import('../app/js/kern/kurztest.js');
    const b = 1_000_000, n = (dauer) => Array.from({ length: Math.ceil(dauer / 1000) + 2 }, (_, i) => ({ t: b + i * 1000, puls: 70, rr: [] }));
    assert.equal(werteRuheAus(n(RUHE_GESAMT_MS), { beginn: b, ende: null }).vollstaendig, true);
    assert.equal(werteRuheAus(n(30_000), { beginn: b, ende: null }).vollstaendig, false);
    assert.equal(werteAtmenAus(n(ATMEN_GESAMT_MS), { beginn: b, ende: null }).ruhePuls, 70);
});
