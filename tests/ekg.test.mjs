// Prüft die EKG-Ausschnitte für den Bericht: Raster mit Lücken, Auswahl der Stellen, Zeilenhöhe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ekgAusschnitt, streifenStellen, zeilenSpanneMv, mittellinie, streifenMass, STREIFEN_MS, MASSSTAEBE } from '../app/js/kern/ekg.js';

const SCHRITT = 1000 / 130;
// Blöcke zu 73 Werten ab t0; der Wert ist die laufende Nummer, damit sich jede Stelle nachprüfen lässt.
function bloeckeAb(t0, anzahl, ersteNummer = 0) {
    return Array.from({ length: anzahl }, (_, b) => ({ t: t0 + b * 73 * SCHRITT, schrittMs: SCHRITT, luecke: false, werte: Int16Array.from({ length: 73 }, (_, i) => ersteNummer + b * 73 + i) }));
}

test('EKG-Ausschnitt: lückenlose Blöcke ergeben eine lückenlose Reihe in der richtigen Reihenfolge', () => {
    const a = ekgAusschnitt(bloeckeAb(10_000, 60), 12_000, 22_000);
    assert.equal(a.werte.length, 1300);
    assert.equal(a.anteil, 1);
    assert.equal(a.werte[0], Math.round(2000 / SCHRITT));
    for (let i = 1; i < a.werte.length; i++) assert.equal(a.werte[i] - a.werte[i - 1], 1, `Stelle ${i}`);
});

test('EKG-Ausschnitt: wo nichts aufgezeichnet wurde, steht nichts – vor dem Beginn, in einer Lücke, nach dem Ende', () => {
    const bloecke = [...bloeckeAb(10_000, 10), ...bloeckeAb(20_000, 10, 5000)];           // 10,0–15,6 s und 20,0–25,6 s
    const a = ekgAusschnitt(bloecke, 8_000, 28_000);
    const bei = (ms) => a.werte[Math.round((ms - 8000) / SCHRITT)];
    assert.ok(Number.isNaN(bei(9_000)) && Number.isNaN(bei(17_000)) && Number.isNaN(bei(27_000)));
    assert.ok(bei(12_000) > 200 && bei(12_000) < 300);
    assert.ok(bei(22_000) > 5200 && bei(22_000) < 5300);
    assert.ok(a.anteil > 0.5 && a.anteil < 0.6);
    assert.equal(ekgAusschnitt([], 0, 1000).anteil, 0);
});

test('EKG-Streifen: je Marke einer, dazu höchster und niedrigster Puls; Nahes teilt sich einen Streifen; am Rand verschoben', () => {
    const beginn = 1_000_000, ende = beginn + 600_000;
    const nachrichten = Array.from({ length: 600 }, (_, i) => ({ t: beginn + i * 1000, puls: i === 300 ? 131 : i === 500 ? 52 : 70 + (i % 7), rr: [] }));
    const kopf = { marken: [{ t: beginn + 5_000, text: 'Schwindel' }, { t: beginn + 295_000, text: 'aufgestanden' }, { t: beginn + 900_000, text: 'nach dem EKG' }] };
    const s = streifenStellen(kopf, nachrichten, beginn, ende);
    assert.equal(s.length, 3);
    assert.deepEqual(s.map((x) => x.anlaesse.map((a) => a.art)), [['marke'], ['marke', 'hoechster'], ['niedrigster']]);
    assert.equal(s[0].von, beginn, 'am Anfang in die Aufzeichnung geschoben');
    assert.ok(s.every((x) => x.bis - x.von === STREIFEN_MS && x.von >= beginn && x.bis <= ende));
    assert.equal(s[1].anlaesse[1].puls, 131);
    assert.deepEqual(streifenStellen(kopf, nachrichten, beginn, beginn + 2000), [], 'zu wenig EKG für einen Streifen');
    const viele = { marken: Array.from({ length: 30 }, (_, i) => ({ t: beginn + i * 21_000, text: 'm' + i })) };
    assert.equal(streifenStellen(viele, [], beginn, beginn + 3_600_000).length, 8, 'höchstens acht Streifen');
});

test('EKG-Streifen: Zeilenhöhe passt sich dem Ausschlag an, einzelne Ausreißer zählen nicht; Mittellinie ist der mittlere Wert', () => {
    const ruhig = Float32Array.from({ length: 4000 }, (_, i) => (i % 100 === 0 ? 1100 : (i % 9) * 10));
    assert.equal(zeilenSpanneMv(ruhig), 1.5);
    const gross = Float32Array.from({ length: 4000 }, (_, i) => (i % 100 < 3 ? 2600 : -200));
    assert.equal(zeilenSpanneMv(gross), 3.5);
    const stoerung = Float32Array.from({ length: 4000 }, (_, i) => (i === 17 ? 12_000 : i % 100 === 0 ? 1100 : 0));
    assert.equal(zeilenSpanneMv(stoerung), 1.5, 'ein einzelner Störwert vergrößert die Zeile nicht');
    assert.equal(zeilenSpanneMv(Float32Array.from([NaN, NaN])), 1);
    const klein = Float32Array.from({ length: 4000 }, (_, i) => (i % 100 === 0 ? 700 : 0));
    assert.equal(zeilenSpanneMv(klein), 1, 'ein kleiner Ausschlag bekommt eine niedrige Zeile – so passt mehr auf das Blatt');
    assert.equal(mittellinie(Float32Array.from([NaN, 5, 300, 7, NaN, 6])), 7);
});

test('EKG-Streifen: die Zeile nutzt ihr Papier aus – hoher Ausschlag nach oben, kleiner nach unten, wandernde Grundlinie', () => {
    // Zwei Zeilen zu 1000 Werten; die zweite liegt 3 mV höher (Grundlinie gewandert). Zacke +1,1 mV, Senke −0,25 mV.
    const werte = Float32Array.from({ length: 2000 }, (_, i) => (i < 1000 ? 0 : 3000) + (i % 100 === 0 ? 1100 : i % 100 === 2 ? -250 : 0));
    const m = streifenMass(werte, 1000);
    assert.deepEqual(m.mitten, [0, 3000]);
    assert.equal(m.hoeheMv, 1.5, '1,35 mV Ausschlag mit Luft → 1,5 mV statt 2,5 mV bei mittiger Grundlinie');
    assert.ok(m.obenUv >= 1100 && m.obenUv - m.hoeheMv * 1000 <= -250, 'Zacke und Senke liegen beide im Blatt');
    assert.equal(m.obenUv - 1100, -250 - (m.obenUv - 1500), 'oben und unten gleich viel Luft');
    assert.deepEqual(streifenMass(Float32Array.from([NaN, NaN]), 1000), { hoeheMv: 1, obenUv: 500, mitten: [0] });
});

test('EKG-Streifen im sparsamen Maßstab: 60 Sekunden je Streifen, Nahes fällt in größerem Abstand zusammen', () => {
    const von = 1_000_000, bis = von + 600_000;
    const kopf = { marken: [{ t: von + 100_000, text: 'a' }, { t: von + 135_000, text: 'b' }, { t: von + 400_000, text: 'c' }] };
    const ueblich = streifenStellen(kopf, [], von, bis), sparsam = streifenStellen(kopf, [], von, bis, MASSSTAEBE.sparsam.streifenMs);
    assert.deepEqual(ueblich.map((s) => [s.bis - s.von, s.anlaesse.length]), [[30_000, 1], [30_000, 1], [30_000, 1]]);
    assert.deepEqual(sparsam.map((s) => [s.bis - s.von, s.anlaesse.length]), [[60_000, 2], [60_000, 1]]);
    assert.equal(MASSSTAEBE.sparsam.mmJeS * 2, MASSSTAEBE.ueblich.mmJeS);
    assert.equal(MASSSTAEBE.sparsam.zeileQuerMs / 1000 * MASSSTAEBE.sparsam.mmJeS, 250, 'eine Zeile im Querformat bleibt 250 mm breit');
});


test('Gesamtübersicht: nur Minuten mit EKG innerhalb der Aufzeichnung, Blätter zu 60 Zeilen; je Spalte kleinster und größter Wert', async () => {
    const { ganzSeiten, ganzZeilen, spaltenMinMax } = await import('../app/js/kern/ekg.js');
    const block = (t) => ({ t, schrittMs: 1000 / 130, luecke: false, werte: new Float32Array(73) });
    const von = 1_750_000_000_000 + 23_000, bloecke = [];
    for (let t = von; t < von + 150 * 60_000; t += 73_000 / 130) bloecke.push(block(t));
    const seiten = ganzSeiten(ganzZeilen(bloecke, von, von + 150 * 60_000).zeilen);
    assert.deepEqual(seiten.map((s) => s.zeilen), [60, 60, 31]);
    assert.equal(seiten[0].von % 60_000, 0);
    assert.ok(seiten[0].von <= von && seiten.at(-1).bis >= von + 150 * 60_000);
    assert.deepEqual(ganzSeiten([]), []);
    // 3,5 Stunden Aufzeichnung, EKG nur in der ersten und letzten halben Stunde, dazu ein Block mit falscher Uhr 30 Stunden später:
    // vorher 37 Blätter fast ohne Inhalt, jetzt nur die 60 Minuten mit EKG.
    const beginn = Date.UTC(2026, 11, 7, 15, 0), ende = beginn + 3.5 * 3600_000, teils = [];
    for (let t = beginn; t + 73_000 / 130 <= beginn + 1800_000; t += 73_000 / 130) teils.push(block(t));
    for (let t = ende - 1800_000; t + 73_000 / 130 <= ende; t += 73_000 / 130) teils.push(block(t));
    teils.push(block(ende + 30 * 3600_000));
    const z = ganzZeilen(teils, beginn, ende);
    assert.equal(z.zeilen.length, 60);
    assert.ok(z.ausserhalbMs > 500 && z.ausserhalbMs < 600, String(z.ausserhalbMs));
    const s2 = ganzSeiten(z.zeilen);
    assert.equal(s2.length, 1);
    assert.equal(s2[0].beginne[30] - s2[0].beginne[29], 2.5 * 3600_000 + 60_000, 'die Lücke von 2,5 Stunden kostet keine Zeile');
    assert.equal(s2[0].vorige, null);
    assert.equal(seiten[1].vorige, seiten[0].beginne.at(-1), 'jedes Blatt kennt die letzte Zeile davor – für die Lückenlinie am Blattwechsel');
    const werte = Float32Array.from([0, 5, -3, NaN, NaN, NaN, 7, 8]);
    const { min, max } = spaltenMinMax(werte, 0, 8, 8, 4);
    assert.deepEqual([...min].map((w) => (Number.isNaN(w) ? null : w)), [0, -3, null, 7]);
    assert.deepEqual([...max].map((w) => (Number.isNaN(w) ? null : w)), [5, -3, null, 8]);
    // Eine angefangene Zeile füllt nur ihren Teil der Spalten.
    assert.ok(Number.isNaN(spaltenMinMax(werte, 0, 4, 8, 4).max[3]));
});

test('Kontakt: EKG am Rand des Messbereichs = ohne Kontakt (am H10 beobachtet), normaler Ausschlag = mit, dazwischen offen', async () => {
    const { kontaktStand, anteilAmRand } = await import('../app/js/kern/ekg.js');
    const mit = Array.from({ length: 390 }, (_, i) => (i % 130 === 0 ? 1400 : -200 + (i % 7) * 10));    // 3 s mit R-Zacken um 1,4 mV
    const ohne = Array(390).fill(19297);                                                               // Anschlag wie beobachtet
    assert.equal(kontaktStand(mit), 'mit');
    assert.equal(kontaktStand(ohne), 'ohne');
    assert.equal(kontaktStand(Array(390).fill(-19300)), 'ohne');
    assert.equal(kontaktStand([...mit.slice(0, 260), ...ohne.slice(0, 130)]), null, 'ein Drittel am Rand: Stand bleibt');
    assert.equal(kontaktStand([]), null);
    assert.equal(anteilAmRand([0, 15000, -15000, 14999]), 0.5);
});

test('EKG der Aufzeichnung: Blöcke mit falscher Zeit weit außerhalb fallen weg, Blöcke am Rand bleiben', async () => {
    const { ekgDerAufzeichnung } = await import('../app/js/kern/ekg.js');
    const b = (t) => ({ t, schrittMs: 1000 / 130, luecke: false, werte: new Float32Array(73) });
    const von = 1_000_000, bis = 2_000_000;
    const bloecke = [b(von - 3000), b(von + 10), b(bis - 100), b(bis + 4000), b(bis + 30 * 3600_000), b(von - 3600_000)];
    assert.deepEqual(ekgDerAufzeichnung(bloecke, von, bis).map((x) => x.t), [von - 3000, von + 10, bis - 100, bis + 4000]);
});
