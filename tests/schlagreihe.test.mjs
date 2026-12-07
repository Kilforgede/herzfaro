// Prüft, wie aus den Nachrichten des Gurts die Reihe der Herzschläge wird: Zeitpunkte, Lücken, Nachführen der Uhr, Zusammenfassung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bildeSchlaege, fasseZusammen } from '../app/js/kern/schlagreihe.js';
import { erzeugeSchlaege } from '../app/js/kern/simulation.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

// Baut aus künstlichen Schlägen die Nachrichten eines Gurts: jede Sekunde eine, mit den seither gefallenen Schlägen.
// ruckeln(i) = Verspätung der i-ten Nachricht in ms; verloren(i) = true lässt die Nachricht nie ankommen.
function nachrichtenAus({ dauerS, saat = 1, ruckeln = () => 0, verloren = () => false, beginn = 1_700_000_000_000 }) {
    const quelle = erzeugeSchlaege({ saat });
    const nachrichten = [];
    let naechster = quelle.next().value, i = 0;
    for (let s = 1; s <= dauerS; s++, i++) {
        const rr = [];
        let puls = 0;
        while (naechster.tMs <= s * 1000) { rr.push(msZuRr(naechster.rrMs)); puls = Math.round(60000 / naechster.rrMs); naechster = quelle.next().value; }
        if (!verloren(i)) nachrichten.push({ t: beginn + s * 1000 + ruckeln(i), puls: puls || 60, rr });
    }
    return nachrichten;
}

test('Schlagreihe: ungestört – keine Lücke, Zeitpunkte wachsen, Abstand = Abstand der Zeitpunkte', () => {
    const r = bildeSchlaege(nachrichtenAus({ dauerS: 300 }));
    assert.equal(r.luecken.length, 0);
    assert.ok(r.t.length > 250);
    for (let i = 1; i < r.t.length; i++) {
        assert.ok(r.t[i] > r.t[i - 1]);
        assert.ok(Math.abs(r.t[i] - r.t[i - 1] - r.rrMs[i]) < 60, 'Kette folgt den Abständen (bis auf die kleine Nachführung)');
    }
    assert.equal(r.nachLuecke.reduce((a, b) => a + b, 0), 0);
});

test('Schlagreihe: Ruckeln der Funkstrecke (verspätete Nachrichten) erzeugt keine Lücke', () => {
    const r = bildeSchlaege(nachrichtenAus({ dauerS: 600, ruckeln: (i) => (i % 7 === 3 ? 600 : i % 11 === 5 ? 350 : 0) }));
    assert.equal(r.luecken.length, 0);
});

test('Schlagreihe: eine verlorene Nachricht wird als Lücke erkannt und nicht überbrückt', () => {
    const r = bildeSchlaege(nachrichtenAus({ dauerS: 120, verloren: (i) => i === 60 }));
    assert.equal(r.luecken.length, 1);
    const stelle = r.nachLuecke.indexOf(1);
    assert.ok(stelle > 0);
    assert.ok(r.t[stelle] - r.t[stelle - 1] > r.rrMs[stelle] + 500, 'zwischen den Schlägen fehlt mehr Zeit, als der gemeldete Abstand erklärt');
    assert.ok(r.luecken[0].bis > r.luecken[0].von);
});

test('Schlagreihe: Abriss von 20 Sekunden ist sofort eine Lücke', () => {
    const r = bildeSchlaege(nachrichtenAus({ dauerS: 120, verloren: (i) => i >= 50 && i < 70 }));
    assert.equal(r.luecken.length, 1);
    assert.ok(r.luecken[0].bis - r.luecken[0].von > 18_000);
});

test('Schlagreihe: läuft die Uhr des Gurts etwas anders als die des Handys, entsteht über Stunden keine falsche Lücke', () => {
    // Handy-Uhr 0,05 % schneller als der Gurt: je Nachricht 0,5 ms mehr – über 3 Stunden wären das 5,4 s ohne Nachführung.
    const r = bildeSchlaege(nachrichtenAus({ dauerS: 3 * 3600, ruckeln: (i) => i * 0.5 }));
    assert.equal(r.luecken.length, 0);
});

test('Schlagreihe: Nachrichten ohne Schlagabstände ergeben keine Schläge; leere Eingabe ist leer', () => {
    assert.equal(bildeSchlaege([{ t: 1000, rr: [] }, { t: 2000, rr: [] }]).t.length, 0);
    assert.equal(bildeSchlaege([]).t.length, 0);
});

test('Zusammenfassung: Dauer, Puls, Schläge und Stille – ohne jede Wertung', () => {
    const nachrichten = nachrichtenAus({ dauerS: 120, verloren: (i) => i >= 50 && i < 70 });
    const z = fasseZusammen(nachrichten);
    assert.equal(z.dauerS, 119);
    assert.equal(z.stilleAnzahl, 1);
    assert.ok(z.stilleS >= 20 && z.stilleS <= 22);
    assert.equal(z.messzeitS, z.dauerS - z.stilleS);
    assert.ok(z.pulsMin <= z.pulsMittel && z.pulsMittel <= z.pulsMax);
    assert.ok(z.schlaege > 80 && z.mitAbstaenden);
    assert.deepEqual(Object.keys(z).sort(), ['beginn', 'dauerS', 'ende', 'messzeitS', 'mitAbstaenden', 'pulsMax', 'pulsMin', 'pulsMittel', 'schlaege', 'stilleAnzahl', 'stilleS']);
    assert.equal(fasseZusammen([]).dauerS, 0);
    assert.equal(fasseZusammen([{ t: 1, puls: 0, rr: [] }, { t: 2000, puls: 0, rr: [] }]).pulsMittel, null);
});
