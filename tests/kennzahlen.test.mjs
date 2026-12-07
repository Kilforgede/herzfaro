// Prüft die Kennzahlen der Herzschlag-Variabilität an Reihen mit bekanntem Ergebnis und an künstlichen Reihen mit eingebauten
// Fehlmessungen (verpasster Schlag, doppelt gezählter Schlag, versetzter Schlag) – keine echten Gesundheitsdaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { klassifiziere, zeitKennzahlen, abschnitte, letztesFenster, guete, KLASSE, VERFAHREN } from '../app/js/kern/kennzahlen.js';
import { erzeugeSchlaege } from '../app/js/kern/simulation.js';

const nahe = (ist, soll, toleranz = 1e-9) => assert.ok(Math.abs(ist - soll) <= toleranz, `${ist} statt ${soll}`);
const gut = (n) => new Uint8Array(n);

function reihe(anzahl, optionen = {}) {
    const quelle = erzeugeSchlaege({ saat: 3, ablauf: [{ lage: 'liegen', dauerS: 100_000 }], ...optionen });
    return Float64Array.from({ length: anzahl }, () => quelle.next().value.rrMs);
}
const alsSchlaege = (rrMs, beginn = 1_700_000_000_000, luecken = []) => {
    const t = new Float64Array(rrMs.length), nachLuecke = new Uint8Array(rrMs.length);
    let zeit = beginn;
    rrMs.forEach((rr, i) => { const l = luecken.find((x) => x.vor === i); if (l) { zeit += l.ms; nachLuecke[i] = 1; } zeit += rr; t[i] = zeit; });
    return { t, rrMs, nachLuecke };
};

test('Kennzahlen: nachgerechnet an einer kleinen Reihe (SDNN mit N−1, RMSSD über N−1 Unterschiede, pNN50 je Unterschied)', () => {
    const rr = [800, 810, 790, 860, 800];
    const k = zeitKennzahlen(rr, gut(5));
    assert.equal(k.verwendet, 5);
    nahe(k.mittelRr, 812);
    nahe(k.puls, 60000 / 812);
    nahe(k.sdnn, Math.sqrt((144 + 4 + 484 + 2304 + 144) / 4));
    nahe(k.rmssd, Math.sqrt((100 + 400 + 4900 + 3600) / 4));
    nahe(k.pnn50, 50);
    assert.equal(k.unterschiede, 4);
    const leer = zeitKennzahlen([], gut(0));
    assert.deepEqual([leer.rmssd, leer.sdnn, leer.puls, leer.anteilAusgenommen], [null, null, null, 0]);
});

test('Kennzahlen: über Ausgenommenes und über Lücken wird kein Unterschied gebildet', () => {
    const rr = [800, 810, 1600, 805, 815, 820];
    const klasse = Uint8Array.from([0, 0, KLASSE.verpasst, 0, 0, 0]);
    const k = zeitKennzahlen(rr, klasse);
    assert.equal(k.ausgenommen, 1);
    assert.equal(k.unterschiede, 3, '800→810, 805→815, 815→820 – nicht 810→805');
    nahe(k.rmssd, Math.sqrt((100 + 100 + 25) / 3));
    const mitLuecke = zeitKennzahlen([800, 810, 805, 815], gut(4), Uint8Array.from([0, 0, 1, 0]));
    assert.equal(mitLuecke.unterschiede, 2);
});

test('Ausnahmen: eine saubere Reihe mit Atemschwankung bleibt (fast) vollständig', () => {
    for (const optionen of [{}, { ruhepuls: 48, atemSchwankung: 0.09 }, { ruhepuls: 95, atemSchwankung: 0.02, rauschen: 0.004 }, { saat: 9, ablauf: undefined }]) {
        const rr = reihe(1500, optionen.ablauf === undefined && 'ablauf' in optionen ? { saat: 9 } : optionen);
        const klasse = klassifiziere(rr);
        const anteil = klasse.filter((k) => k !== KLASSE.gut).length / rr.length;
        assert.ok(anteil < 0.004, `ausgenommen ${(anteil * 100).toFixed(2)} %`);
    }
});

test('Ausnahmen: verpasster Schlag (doppelter Abstand) wird gefunden und als solcher eingestuft', () => {
    const rr = Array.from(reihe(400));
    for (const stelle of [60, 200, 333]) rr.splice(stelle, 2, rr[stelle] + rr[stelle + 1]);
    const klasse = klassifiziere(rr);
    for (const stelle of [60, 200, 333]) assert.equal(klasse[stelle], KLASSE.verpasst, `Stelle ${stelle}`);      // jeweils in der schon veränderten Reihe eingesetzt
    assert.ok(klasse.filter((k) => k !== KLASSE.gut).length <= 5, 'kaum Beifang');
});

test('Ausnahmen: doppelt gezählter Schlag (ein Abstand in zwei Teile zerlegt) wird gefunden', () => {
    const rr = Array.from(reihe(400));
    for (const stelle of [300, 150, 50]) rr.splice(stelle, 1, rr[stelle] * 0.45, rr[stelle] * 0.55);
    const klasse = klassifiziere(rr);
    for (const stelle of [50, 151, 302]) assert.ok(klasse[stelle] !== KLASSE.gut && klasse[stelle + 1] !== KLASSE.gut, `Stelle ${stelle}: ${klasse[stelle]}, ${klasse[stelle + 1]}`);
    assert.ok(klasse.filter((k) => k !== KLASSE.gut).length <= 9);
});

test('Ausnahmen: versetzter Schlag (kurz, dann lang) – beide Abstände gehen nicht in die Kennzahl ein', () => {
    const rr = Array.from(reihe(400));
    for (const stelle of [80, 240]) { const verschub = rr[stelle] * 0.3; rr[stelle] -= verschub; rr[stelle + 1] += verschub; }
    const klasse = klassifiziere(rr);
    for (const stelle of [80, 240]) assert.ok(klasse[stelle] !== KLASSE.gut && klasse[stelle + 1] !== KLASSE.gut, `Stelle ${stelle}: ${klasse[stelle]}, ${klasse[stelle + 1]}`);
    const sauber = zeitKennzahlen(reihe(400), gut(400)), bereinigt = zeitKennzahlen(rr, klasse), roh = zeitKennzahlen(rr, gut(400));
    assert.ok(Math.abs(bereinigt.rmssd - sauber.rmssd) < 1.5, `bereinigt ${bereinigt.rmssd.toFixed(1)} gegen ungestört ${sauber.rmssd.toFixed(1)}`);
    assert.ok(roh.rmssd > sauber.rmssd * 1.3, 'ohne Ausnahme wäre RMSSD deutlich verfälscht');
});

test('Ausnahmen: über eine Lücke hinweg wird nicht verglichen; kurze Abschnitte bleiben ungeprüft', () => {
    const ruhig = Array.from(reihe(200)), schnell = Array.from(reihe(200, { ruhepuls: 110 }));
    const klasse = klassifiziere([...ruhig, ...schnell], Uint8Array.from({ length: 400 }, (_, i) => (i === 200 ? 1 : 0)));
    assert.ok(klasse.subarray(195, 206).every((k) => k === KLASSE.gut), 'der Sprung von Puls 62 auf 110 an der Lücke ist keine Fehlmessung');
    assert.deepEqual([...klassifiziere([800, 400, 1600, 800])], [0, 0, 0, 0]);
});

test('Strittige Stelle „Th2“ oder „2Th“: beide Fassungen sind einstellbar, die weitere nimmt nie weniger als verpasst an', () => {
    const rr = Array.from(reihe(600, { atemSchwankung: 0.08 }));
    for (const stelle of [100, 300, 500]) rr.splice(stelle, 2, (rr[stelle] + rr[stelle + 1]) * 0.93);      // etwas zu kurz für „genau doppelt“
    const eng = klassifiziere(rr, null, VERFAHREN), weit = klassifiziere(rr, null, { ...VERFAHREN, schwelleVerpasst: 2 });
    const verpasst = (k) => k.filter((x) => x === KLASSE.verpasst).length;
    assert.equal(VERFAHREN.schwelleVerpasst, 1, 'Voreinstellung: Fassung der beiden offenen Nachbauten');
    assert.ok(verpasst(weit) >= verpasst(eng));
    assert.equal(eng.filter((x) => x !== KLASSE.gut).length, weit.filter((x) => x !== KLASSE.gut).length, 'ausgenommen wird in beiden Fassungen dasselbe – nur die Einstufung ändert sich');
});

test('Abschnitte: feste 5 Minuten ab dem ersten Schlag, der angebrochene Rest zählt nicht, Güte nach Anteil und Abdeckung', () => {
    const rr = reihe(1300);                                   // gut 20 Minuten bei Puls 62
    const schlaege = alsSchlaege(rr);
    const teile = abschnitte(schlaege);
    assert.equal(teile.length, Math.floor((schlaege.t.at(-1) - (schlaege.t[0] - rr[0])) / 300_000));
    for (const teil of teile) {
        assert.equal(teil.bis - teil.von, 300_000);
        assert.equal(teil.guete, 'gut');
        assert.ok(teil.abdeckung > 0.99 && teil.rmssd > 5 && teil.rmssd < 80 && teil.sdnn > 5);
    }
    assert.equal(teile.reduce((s, x) => s + x.anzahl, 0) <= rr.length, true);

    // Zwei Minuten Lücke im zweiten Abschnitt: zu wenig Abdeckung → nicht auswertbar; die anderen bleiben gut.
    const mitLuecke = abschnitte(alsSchlaege(rr, undefined, [{ vor: 400, ms: 120_000 }]));
    assert.equal(mitLuecke[0].guete, 'gut');
    assert.equal(mitLuecke[1].guete, 'nicht-auswertbar');
    assert.ok(mitLuecke[1].abdeckung < 0.8);
    assert.equal(abschnitte(alsSchlaege(reihe(100))).length, 0, 'unter 5 Minuten gibt es keinen Abschnitt');
    assert.deepEqual(abschnitte({ t: [], rrMs: [], nachLuecke: [] }), []);
});

test('Güte: gut unter 5 %, eingeschränkt ab 5 %, nicht auswertbar ab 10 % oder bei zu wenigen Unterschieden', () => {
    const k = (anteil, unterschiede = 200) => ({ anteilAusgenommen: anteil, unterschiede });
    assert.equal(guete(k(0)), 'gut');
    assert.equal(guete(k(0.049)), 'gut');
    assert.equal(guete(k(0.05)), 'eingeschraenkt');
    assert.equal(guete(k(0.10)), 'nicht-auswertbar');
    assert.equal(guete(k(0, 10)), 'nicht-auswertbar');
    assert.equal(guete(k(0), 0.5), 'nicht-auswertbar');
});

test('Laufende Anzeige: Kennzahlen über die letzten 60 Sekunden, mit Abdeckung', () => {
    const rr = reihe(300), schlaege = alsSchlaege(rr), jetzt = schlaege.t.at(-1);
    const fenster = letztesFenster(schlaege, jetzt);
    assert.ok(fenster.anzahl >= 55 && fenster.anzahl <= 70, `${fenster.anzahl} Schläge in 60 s`);
    assert.equal(fenster.guete, 'gut');
    assert.ok(fenster.abdeckung > 0.97);
    const zuFrueh = letztesFenster(alsSchlaege(reihe(20)), alsSchlaege(reihe(20)).t.at(-1));
    assert.equal(zuFrueh.guete, 'nicht-auswertbar', 'nach 20 Schlägen gibt es noch keinen Wert');
    const spaeter = letztesFenster(schlaege, jetzt + 40_000);
    assert.equal(spaeter.guete, 'nicht-auswertbar', '40 s ohne Schläge: Abdeckung zu gering');
});

test('mitlaufendes Fenster: gleiche Werte wie jedes Fenster einzeln sortiert (auch kurze Reihen, gleiche Werte)', async () => {
    const { mitlaufend } = await import('../app/js/kern/kennzahlen.js');
    let saat = 7; const zufall = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
    const einzeln = (w, breite, k) => { const h = breite >> 1; return Float64Array.from(w, (_, i) => k(Float64Array.from(w.subarray(Math.max(0, i - h), Math.min(w.length, i + h + 1))).sort())); };
    const k = (s) => s[0] + 3 * s[s.length >> 1] + 7 * s[s.length - 1];
    for (const [n, breite] of [[1, 11], [3, 11], [11, 11], [400, 5], [400, 6], [400, 91], [50, 91]]) {
        const w = Float64Array.from({ length: n }, () => Math.round(zufall() * 20));
        assert.deepEqual(mitlaufend(w, breite, k), einzeln(w, breite, k), `n=${n} breite=${breite}`);
    }
});
