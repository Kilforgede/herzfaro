// Prüft die Pulsänderung nach dem Aufrichten aus dem Lagesensor (kern/aufrichten.js) an einer künstlichen Aufzeichnung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aufrichtenAusLage } from '../app/js/kern/aufrichten.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const T0 = 1_750_000_000_000;
// Lage je Sekunde: liegend (Schwerkraft auf z) bzw. aufrecht (Schwerkraft auf x), ruhig.
const lageVon = (abschnitte) => abschnitte.flatMap(([vonS, bisS, h]) => Array.from({ length: bisS - vonS }, (_, i) => ({ t: T0 + (vonS + i) * 1000, x: h === 'a' ? 1000 : 0, y: 0, z: h === 'a' ? 0 : 1000, bewegung: 0 })));
// Puls nach Sekunde: eine Funktion → Nachrichten mit Schlagabständen
function reihe(bisS, pulsBei) {
    const n = []; let t = 0;
    for (let s = 1; s <= bisS; s++) { const rr = []; while (t + 60000 / pulsBei(t / 1000) <= s * 1000) { const ms = 60000 / pulsBei(t / 1000); t += ms; rr.push(msZuRr(ms)); } n.push({ t: T0 + s * 1000, puls: Math.round(pulsBei(s)), rr }); }
    return n;
}

test('Aufrichten: Liegepuls und Änderung je Minute nach dem Wechsel liegend → aufrecht', () => {
    // 10 min liegen (Puls 60), dann 12 min aufrecht (Puls 90, ab Minute 3 aufrecht 100)
    const lage = lageVon([[0, 600, 'l'], [600, 1320, 'a']]);
    const n = reihe(1320, (s) => (s < 600 ? 60 : s < 780 ? 90 : 100));
    const e = aufrichtenAusLage(n, lage);
    assert.equal(e.length, 1);
    assert.ok(Math.abs(e[0].t - (T0 + 600_000)) <= 31_000, `Zeitpunkt ${(e[0].t - T0) / 1000}`);
    assert.ok(Math.abs(e[0].liegepuls - 60) < 1.5, `Liegepuls ${e[0].liegepuls}`);
    assert.ok(e[0].minuten.length >= 9 && e[0].minuten.length <= 10);
    const m5 = e[0].minuten.find((m) => m.minute === 5);
    assert.ok(Math.abs(m5.aenderung - 40) < 2, `Minute 5: ${m5.aenderung}`);
});

test('Aufrichten: zu kurz gelegen oder zu kurz aufrecht – kein Eintrag; ohne Lagesensor nichts', () => {
    const n = reihe(900, () => 70);
    assert.deepEqual(aufrichtenAusLage(n, lageVon([[0, 90, 'l'], [90, 900, 'a']])), []);
    assert.deepEqual(aufrichtenAusLage(n, lageVon([[0, 600, 'l'], [600, 640, 'a'], [640, 900, 'l']])), []);
    assert.deepEqual(aufrichtenAusLage(n, []), []);
});

test('Bericht: Abschnitt „Puls nach dem Aufrichten“ mit Liegepuls und Minute 5 (Änderung in Klammern)', async () => {
    const { baueBericht } = await import('../app/js/bericht.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    const lage = lageVon([[0, 600, 'l'], [600, 1320, 'a']]);
    const n = reihe(1320, (s) => (s < 600 ? 60 : 100));
    const kopf = { id: 'x', beginn: T0, ende: T0 + 1_320_000, status: 'fertig', art: '', marken: [], geraet: {}, hat: { abstaende: true, lage: true, ekg: false }, nachgeliefert: [], zusammenfassung: null, test: null };
    const b = baueBericht(kopf, n, { lage, jetzt: T0 + 2_000_000 });
    const teil = b.abschnitte.find((a) => a.titel.startsWith('Puls nach dem Aufrichten'));
    assert.ok(teil, b.abschnitte.map((a) => a.titel).join(' / '));
    assert.equal(teil.tabelle.zeilen.length, 1);
    assert.match(teil.tabelle.zeilen[0][5], /^\d+ \(\+\d+\)$/);
});

test('Im Kopf abgelegt und im Zeitraum-Bericht: eine Zeile je Wechsel; nicht erreichte Minuten als Strich', async () => {
    const { packeAufrichten, entpackeAufrichten, saeubereAufrichten } = await import('../app/js/kern/aufrichten.js');
    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    setzeSprache('de');
    // 10 min liegen, 4 min aufrecht – Minute 5 und 10 nicht erreicht
    const lage = lageVon([[0, 600, 'l'], [600, 840, 'a']]);
    const gepackt = packeAufrichten(aufrichtenAusLage(reihe(840, (s) => (s < 600 ? 60 : 100)), lage));
    assert.deepEqual(saeubereAufrichten(JSON.parse(JSON.stringify(gepackt))), gepackt);
    assert.equal(saeubereAufrichten({ v: 1, liste: [[1, 2]] }), null);
    const e = entpackeAufrichten(gepackt);
    assert.equal(e.length, 1);
    assert.deepEqual(e[0].minuten.map((m) => m.minute), [1, 3]);
    const kopf = { id: 'k', beginn: T0, ende: T0 + 840_000, status: 'fertig', art: '', marken: [], zusammenfassung: null, aufrichten: gepackt };
    const b = baueZeitraumBericht([kopf], { von: T0 - 3600_000, bis: T0 + 3600_000, jetzt: T0 + 3600_000 });
    const teil = b.abschnitte.find((a) => a.titel.startsWith('Puls nach dem Aufrichten'));
    assert.ok(teil);
    assert.match(teil.tabelle.zeilen[0][3], /^\d+ \(\+\d+\)$/);
    assert.equal(teil.tabelle.zeilen[0][4], '–');
});

test('Aufrichten: fehlt zwischen Liegen und Aufrecht die Lage (Sensor weg), gibt es keinen Eintrag', () => {
    // liegen 0–10 min, keine Lage 10–60 min (Puls läuft weiter), aufrecht 60–75 min
    const lage = lageVon([[0, 600, 'l'], [3600, 4500, 'a']]);
    const n = reihe(4500, (s) => (s < 1800 ? 60 : 100));
    assert.deepEqual(aufrichtenAusLage(n, lage), []);
});
