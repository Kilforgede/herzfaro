// Prüft die Anzeige „Anspannung“: Ruhe-Fenster, eigener üblicher Bereich je Haltung und Tageszeit, Stand in diesem Augenblick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ruheFenster, ueblicheBereiche, stufeFuer, standJetzt, packeRuhe, entpackeRuhe, saeubereRuhe, ortszeit, zelleFuer, FENSTER_MS, EINSCHWING_MS, TAGE_MINDESTENS, tagesVerlauf, haeufigsteZelle, VERLAUF_TAGE, zellenTag, VERFAHREN_NR } from '../app/js/kern/anspannung.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const TAG = 86_400_000;
const mittag = (tageZurueck = 0) => new Date(2026, 5, 20 - tageZurueck, 12, 0, 0).getTime();      // Ortszeit, tagsüber

// Nachrichten wie vom Gurt (eine je Sekunde): Die Schlagabstände schwingen mit der Atmung (alle 4,7 s) um rr → RMSSD ≈ 1,6 × hub.
// (Nicht genau alle 4 s: eine Reihe, die sich exakt alle vier Schläge wiederholt, nimmt die Ausnahme-Erkennung fast ganz aus.)
function nachrichtenAb(t0, sekunden, { rr = 1000, hub = 25 } = {}) {
    const aus = [];
    let schlag = 0, naechster = rr;
    for (let s = 1; s <= sekunden; s++) {
        const abstaende = [];
        while (naechster <= s * 1000) { const a = Math.round(rr + 1.8 * hub * Math.sin((2 * Math.PI * naechster) / 4700) + (schlag++ % 3) - 1); abstaende.push(msZuRr(a)); naechster += a; }
        aus.push({ t: t0 + s * 1000, puls: Math.round(60000 / rr), rr: abstaende });
    }
    return aus;
}
const lageAb = (t0, vonS, bisS, { liegend = false, bewegung = 4 } = {}) => {
    const aus = [];
    for (let s = vonS; s < bisS; s += 1.42) aus.push({ t: Math.round(t0 + s * 1000), x: liegend ? -100 : -975, y: 0, z: liegend ? 960 : -200, bewegung });
    return aus;
};

test('Ruhe-Fenster: erst nach 90 s in der Haltung, je 2 Minuten, nur still – Bewegung und fehlender Lagesensor ergeben keine', () => {
    const t0 = mittag(), nachrichten = nachrichtenAb(t0, 900);
    const still = ruheFenster(nachrichten, lageAb(t0, 0, 900));
    assert.equal(still.length, 6, '900 s − 90 s Einschwingen = 6 Fenster zu 2 Minuten');
    assert.equal(still[0].t, t0 + EINSCHWING_MS + FENSTER_MS / 2);
    assert.ok(still.every((f) => f.haltung === 'aufrecht' && Math.abs(Math.exp(f.ln) - 40) < 4), `RMSSD ${Math.exp(still[0]?.ln)}`);

    assert.deepEqual(ruheFenster(nachrichten, lageAb(t0, 0, 900, { bewegung: 35 })), [], 'in Bewegung');
    assert.deepEqual(ruheFenster(nachrichten, []), [], 'ohne Lagesensor');

    // 5 min liegen, dann aufstehen: nach dem Wechsel beginnt das Einschwingen neu.
    const wechsel = ruheFenster(nachrichten, [...lageAb(t0, 0, 300, { liegend: true }), ...lageAb(t0, 300, 900)]);
    assert.deepEqual(wechsel.map((f) => f.haltung), ['liegend', 'aufrecht', 'aufrecht', 'aufrecht', 'aufrecht']);
    assert.ok(wechsel[1].t - FENSTER_MS / 2 >= t0 + 300_000 + EINSCHWING_MS - 2000);

    // Eine Minute Bewegung mittendrin kostet nur die betroffenen Fenster.
    const mitUnruhe = ruheFenster(nachrichten, [...lageAb(t0, 0, 400), ...lageAb(t0, 400, 460, { bewegung: 40 }), ...lageAb(t0, 460, 900)]);
    assert.ok(mitUnruhe.length >= 4 && mitUnruhe.length < 6);
    assert.ok(mitUnruhe.every((f) => f.t + FENSTER_MS / 2 <= t0 + 401_000 || f.t - FENSTER_MS / 2 >= t0 + 440_000));
});

test('Ruhe-Fenster überstehen das Packen für den Kopf; Fremdes und andere Verfahrensnummern ergeben nichts', () => {
    const fenster = [{ t: 1000, ln: 3.6889, haltung: 'aufrecht' }, { t: 2000, ln: 4.1, haltung: 'liegend' }];
    assert.deepEqual(entpackeRuhe(packeRuhe(fenster)), [{ t: 1000, ln: 3.689, haltung: 'aufrecht' }, { t: 2000, ln: 4.1, haltung: 'liegend' }]);
    assert.deepEqual(entpackeRuhe({ v: 99, fenster: [[1, 2, 0]] }), []);
    assert.deepEqual(entpackeRuhe({ v: VERFAHREN_NR, fenster: [[1, 'x', 0], 'quatsch', [1, 2]] }), []);
    assert.deepEqual(entpackeRuhe(null), []);
    assert.deepEqual(saeubereRuhe(packeRuhe(fenster)), packeRuhe(fenster));
    assert.equal(saeubereRuhe({ v: VERFAHREN_NR, fenster: [[1, 2, 0], 'quatsch'] }), null, 'Unbrauchbares wird neu berechnet statt übernommen');
    assert.equal(saeubereRuhe(undefined), null);
});

// Fenster über viele Tage: je Tag „jeTag“ Werte um „mitte“ herum.
function tageFenster(tage, { mitte = Math.log(40), streuTag = 0.15, streuInnen = 0.05, jeTag = 4, haltung = 'aufrecht', stunde = 12 } = {}) {
    const aus = [];
    for (let d = 1; d <= tage; d++) {
        const tagMitte = mitte + streuTag * Math.sin(d * 2.4);
        for (let i = 0; i < jeTag; i++) aus.push({ t: new Date(2026, 5, 20 - d, stunde, i * 5, 0).getTime(), ln: tagMitte + streuInnen * (i % 2 ? 1 : -1), haltung });
    }
    return aus;
}

test('Üblicher Bereich: erst ab 10 Tagen, vorläufig bis 21, je Haltung und Tageszeit getrennt, älter als 60 Tage zählt nicht', () => {
    const jetzt = mittag();
    assert.equal(ueblicheBereiche(tageFenster(9), jetzt).get('aufrecht-tag').bereich, null);
    assert.equal(ueblicheBereiche(tageFenster(9), jetzt).get('aufrecht-tag').tage, 9);
    const b14 = ueblicheBereiche(tageFenster(14), jetzt).get('aufrecht-tag');
    assert.equal(b14.tage, 14);
    assert.equal(b14.bereich.vorlaeufig, true);
    assert.ok(Math.abs(b14.bereich.mittel - Math.log(40)) < 0.05);
    assert.ok(b14.bereich.sd > 0.1 && b14.bereich.sd < 0.2, `sd ${b14.bereich.sd}`);
    assert.equal(ueblicheBereiche(tageFenster(30), jetzt).get('aufrecht-tag').bereich.vorlaeufig, false);

    const gemischt = [...tageFenster(12), ...tageFenster(12, { haltung: 'liegend', mitte: Math.log(60) }), ...tageFenster(12, { stunde: 23, mitte: Math.log(70) })];
    const b = ueblicheBereiche(gemischt, jetzt);
    assert.deepEqual([...b.keys()].sort(), ['aufrecht-nacht', 'aufrecht-tag', 'liegend-tag']);
    assert.ok(Math.abs(Math.exp(b.get('liegend-tag').bereich.mittel) - 60) < 3 && Math.abs(Math.exp(b.get('aufrecht-nacht').bereich.mittel) - 70) < 3.5);

    assert.equal(ueblicheBereiche(tageFenster(80), jetzt).get('aufrecht-tag').tage, 60, 'nur die letzten 60 Tage');
    assert.equal(zelleFuer('liegend', ortszeit(new Date(2026, 5, 20, 5, 59).getTime()).zeit), 'liegend-nacht');
    assert.equal(ortszeit(new Date(2026, 5, 20, 6, 0).getTime()).zeit, 'tag');
});

test('Üblicher Bereich: ein Tag mit sehr vielen Werten zählt nicht mehr als die anderen; sehr gleichmäßige Werte bekommen die Mindestbreite', () => {
    const jetzt = mittag();
    const eben = tageFenster(12, { streuTag: 0, streuInnen: 0 });
    assert.equal(ueblicheBereiche(eben, jetzt).get('aufrecht-tag').bereich.sd, 0.1);
    const mitNacht = [...eben, ...Array.from({ length: 200 }, (_, i) => ({ t: new Date(2026, 5, 19, 14, 0, i).getTime(), ln: Math.log(40) + 1, haltung: 'aufrecht' }))];
    const m = ueblicheBereiche(mitNacht, jetzt).get('aufrecht-tag').bereich.mittel;
    assert.ok(m - Math.log(40) < 0.1, `Mittel verschoben um ${m - Math.log(40)}`);
});

test('Stufe: unter dem Bereich „niedriger“, darin „üblich“, darüber „höher“', () => {
    const bereich = { unten: 3.5, oben: 3.9 };
    assert.equal(stufeFuer(3.4, bereich), 'niedriger');
    assert.equal(stufeFuer(3.5, bereich), 'ueblich');
    assert.equal(stufeFuer(3.9, bereich), 'ueblich');
    assert.equal(stufeFuer(4.0, bereich), 'hoeher');
});

test('Stand jetzt: ohne Lagesensor, warten (Einschwingen, Bewegung), sammeln, Stufe', () => {
    const jetzt = mittag(), t0 = jetzt - 600_000, nachrichten = nachrichtenAb(t0, 600), leer = new Map();
    assert.equal(standJetzt(nachrichten, [], leer, jetzt).zustand, 'ohne-lage');
    assert.equal(standJetzt(nachrichten, lageAb(t0, 0, 500), leer, jetzt).zustand, 'ohne-lage', 'Lagesensor seit 100 s still');

    const frisch = standJetzt(nachrichten, lageAb(jetzt - 60_000, 0, 60), leer, jetzt);
    assert.equal(frisch.zustand, 'warten');
    assert.ok(Math.abs(frisch.restS - 150) <= 3, `Rest ${frisch.restS}`);

    const bewegt = standJetzt(nachrichten, [...lageAb(t0, 0, 560), ...lageAb(t0, 560, 580, { bewegung: 40 }), ...lageAb(t0, 580, 600)], leer, jetzt);
    assert.equal(bewegt.zustand, 'warten');
    assert.ok(bewegt.restS > 90 && bewegt.restS <= 101, `Rest ${bewegt.restS}`);

    const umgelegt = standJetzt(nachrichten, [...lageAb(t0, 0, 500), ...lageAb(t0, 500, 600, { liegend: true })], leer, jetzt);
    assert.equal(umgelegt.zustand, 'warten');
    assert.equal(umgelegt.haltung, 'liegend');
    assert.ok(Math.abs(umgelegt.restS - 110) <= 3);

    const lage = lageAb(t0, 0, 600);
    const sammeln = standJetzt(nachrichten, lage, ueblicheBereiche(tageFenster(4), jetzt), jetzt);
    assert.deepEqual([sammeln.zustand, sammeln.tage, sammeln.haltung, sammeln.zeit], ['sammeln', 4, 'aufrecht', 'tag']);
    assert.equal(standJetzt(nachrichten, lage, leer, jetzt).tage, 0);

    const bereiche = ueblicheBereiche(tageFenster(TAGE_MINDESTENS + 15), jetzt);                    // üblich um 40 ms
    const ueblich = standJetzt(nachrichten, lage, bereiche, jetzt);
    assert.deepEqual([ueblich.zustand, ueblich.stufe, ueblich.vorlaeufig], ['stufe', 'ueblich', false]);
    assert.ok(Math.abs(ueblich.rmssd - 40) < 4 && ueblich.untenMs < 37 && ueblich.obenMs > 43, `RMSSD ${ueblich.rmssd}`);
    assert.equal(standJetzt(nachrichtenAb(t0, 600, { hub: 8 }), lage, bereiche, jetzt).stufe, 'niedriger');
    assert.equal(standJetzt(nachrichtenAb(t0, 600, { hub: 60 }), lage, bereiche, jetzt).stufe, 'hoeher');
    assert.equal(standJetzt(nachrichtenAb(t0, 600).map((n) => ({ ...n, rr: [] })), lage, bereiche, jetzt).zustand, 'nicht-auswertbar');
});

test('Aufzeichnung: beim Abschließen stehen die Ruhe-Fenster im Kopf; bei älteren Aufzeichnungen werden sie nachgetragen', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { Rekorder, ergaenzeRuhe } = await import('../app/js/speicher/rekorder.js');
    const { UebungsSensor } = await import('../app/js/geraet/simulator.js');
    const uhr = { t: mittag() };
    const lager = await new SpeicherLager().oeffne();
    const sensor = new UebungsSensor({ taktMs: 0, jetzt: () => uhr.t, saat: 3 });
    await sensor.verbinden();
    await sensor.starteLage();
    const rekorder = new Rekorder({ lager, jetzt: () => uhr.t, stueckMs: 0 });
    await rekorder.beginne(sensor, {});
    for (let i = 0; i < 600; i++) { uhr.t += 1000; sensor.schritt(); }           // 5 min liegen, 5 min stehen
    const kopf = await rekorder.beende();
    const fenster = entpackeRuhe(kopf.ruhe);
    assert.ok(fenster.length >= 2 && fenster.length <= 3, `${fenster.length} Fenster`);
    assert.deepEqual([...new Set(fenster.map((f) => f.haltung))], ['liegend', 'aufrecht']);

    await lager.aendereAufzeichnung(kopf.id, { ruhe: undefined });               // wie eine Aufzeichnung von vor dieser Fassung
    const koepfe = await ergaenzeRuhe(lager);
    assert.deepEqual(koepfe[0].ruhe, kopf.ruhe);
    assert.deepEqual((await lager.liesAufzeichnung(kopf.id)).ruhe, kopf.ruhe);
});

test('Verlauf über Tage: Tagesmittel, 7-Tage-Mittel erst ab 3 Tagen mit Wert, Stufe des letzten 7-Tage-Mittels gegen den üblichen Bereich', () => {
    const jetzt = mittag();                                   // Werte liegen auf den 20 Tagen vor dem 20.06.
    const fenster = tageFenster(20);
    assert.equal(haeufigsteZelle(fenster, jetzt), 'aufrecht-tag');
    assert.equal(haeufigsteZelle([], jetzt), null);
    const v = tagesVerlauf(fenster, jetzt, 'aufrecht-tag');
    assert.equal(v.tage.length, VERLAUF_TAGE);
    assert.equal(v.tage.at(-1).tag, ortszeit(jetzt).tag);
    assert.equal(v.tage.at(-1).ln, null, 'heute noch kein Wert');
    assert.ok(v.tage.at(-2).ln !== null);
    const erster = v.tage.findIndex((x) => x.ln !== null);
    assert.equal(v.tage[erster].sieben, null, 'ein Tag allein ergibt kein 7-Tage-Mittel');
    assert.equal(v.tage[erster + 1].sieben, null);
    assert.ok(v.tage[erster + 2].sieben !== null, 'ab drei Tagen mit Wert');
    assert.ok(v.bereich && Math.abs(v.sieben - Math.log(40)) < 0.15);
    assert.equal(v.stufe, 'ueblich');
    // Die letzten 7 Tage deutlich niedriger: das 7-Tage-Mittel fällt unter den Bereich.
    const tiefer = fenster.map((f) => (f.t > jetzt - 7 * 86_400_000 ? { ...f, ln: f.ln - 0.6 } : f));
    assert.equal(tagesVerlauf(tiefer, jetzt, 'aufrecht-tag').stufe, 'niedriger');
    // Ohne Bereich (zu wenige Tage) keine Stufe.
    assert.equal(tagesVerlauf(tageFenster(5), jetzt, 'aufrecht-tag').stufe, null);
});

test('Nachts zählt eine Nacht als ein Tag (der des Abends) – für Bereich und Verlauf', () => {
    assert.equal(zellenTag(new Date(2026, 11, 4, 23, 0).getTime()), '2026-12-04');
    assert.equal(zellenTag(new Date(2026, 11, 5, 4, 0).getTime()), '2026-12-04');
    assert.equal(zellenTag(new Date(2026, 11, 5, 12, 0).getTime()), '2026-12-05');
    // Zwei Nächte (4./5. und 5./6.12., je 23–5 Uhr): zwei Tage, nicht drei – und damit noch kein 7-Tage-Mittel.
    const fenster = [];
    for (const abend of [4, 5]) for (let h = 0; h < 6; h++) fenster.push({ t: new Date(2026, 11, abend, 23 + h, 0).getTime(), ln: Math.log(abend === 4 ? 30 : 60), haltung: 'liegend' });
    const v = tagesVerlauf(fenster, new Date(2026, 11, 6, 12).getTime(), 'liegend-nacht');
    assert.deepEqual(v.tage.filter((x) => x.ln !== null).map((x) => [x.tag, Math.round(Math.exp(x.ln))]), [['2026-12-04', 30], ['2026-12-05', 60]]);
    assert.ok(v.tage.every((x) => x.sieben === null));
    assert.equal(ueblicheBereiche(fenster, new Date(2026, 11, 6, 12).getTime()).get('liegend-nacht').tage, 2);
});

test('Nacht der Zeitumstellung: auch die Stunde nach dem Zurückstellen gehört zum Abend davor', () => {
    // 25.10.2026, 5:30 Ortszeit (in Mitteleuropa schon Winterzeit) – in jeder Zeitzone vor 6 Uhr, also Abend des 24.
    assert.equal(zellenTag(new Date(2026, 9, 25, 5, 30).getTime()), '2026-10-24');
    assert.equal(zellenTag(new Date(2026, 9, 25, 5, 59).getTime()), '2026-10-24');
    assert.equal(zellenTag(new Date(2026, 9, 25, 6, 0).getTime()), '2026-10-25');
});
