import test from 'node:test';
import assert from 'node:assert/strict';
import { werteAblaufAus, saeubereAblauf, saeubereSchritte, abschnitteDesAblaufs, gesamtMs, ATMEN_MS } from '../app/js/kern/ablauf.js';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const T0 = 1_750_000_000_000;
// Sinusartige Schwankung um den Puls, damit nichts als Fehlmessung gilt; je Sekunde eine Nachricht.
function reihe(sekunden, pulsBei, { mitRr = true } = {}) {
    const n = []; let schlag = T0, k = 0;
    for (let s = 1; s <= sekunden; s++) {
        const rr = [];
        for (;;) {
            const ab = 60_000 / pulsBei((schlag - T0) / 1000) + 25 * Math.sin(k / 3);
            if (schlag + ab > T0 + s * 1000) break;
            schlag += ab; k++; rr.push(msZuRr(ab));
        }
        n.push({ t: T0 + s * 1000, puls: Math.round(pulsBei(s)), rr: mitRr ? rr : [] });
    }
    return n;
}

test('Schritte säubern: Grenzen, unbekannte Arten, Atmen immer 1 Minute', () => {
    assert.deepEqual(saeubereSchritte([{ art: 'liegen', min: 0 }, { art: 'stehen', min: 99 }, { art: 'tanzen', min: 3 }, { art: 'atmen', min: 7 }, { art: 'sitzen', min: 2.6 }]),
        [{ art: 'liegen', min: 1 }, { art: 'stehen', min: 30 }, { art: 'atmen', min: 1 }, { art: 'sitzen', min: 3 }]);
    assert.equal(gesamtMs([{ art: 'liegen', min: 5 }, { art: 'atmen', min: 1 }]), 5 * 60_000 + ATMEN_MS);
});

test('Ablauf liegen 5 → stehen 10: Puls je Abschnitt und Änderung nach dem Wechsel wie im Stehtest', () => {
    const testAngaben = { art: 'ablauf', schritte: [{ art: 'liegen', min: 5 }, { art: 'stehen', min: 10 }], beginn: T0, wechsel: [T0, T0 + 300_000], ende: T0 + 900_000 };
    const e = werteAblaufAus(reihe(900, (s) => (s < 300 ? 60 : 90)), testAngaben);
    assert.equal(e.vollstaendig, true);
    assert.equal(e.abschnitte.length, 2);
    assert.ok(Math.abs(e.abschnitte[0].puls - 60) < 1.5, String(e.abschnitte[0].puls));
    assert.ok(e.abschnitte[0].rmssd > 0);
    assert.equal(e.abschnitte[0].wechsel, null);
    const w = e.abschnitte[1].wechsel;
    assert.ok(Math.abs(w.vorherPuls - 60) < 1.5);
    assert.equal(w.vorherS, 120);
    assert.equal(w.minuten.length, 10);
    assert.ok(Math.abs(w.minuten[4].aenderung - 30) < 2, String(w.minuten[4].aenderung));
});

test('Atem-Schritt: Werte wie „Tiefes Atmen“, keine Pulsänderung beim und nach dem Atmen; abgebrochen = unvollständig', () => {
    const schritte = [{ art: 'sitzen', min: 2 }, { art: 'atmen', min: 1 }, { art: 'stehen', min: 3 }];
    const wechsel = [T0, T0 + 120_000, T0 + 180_000];
    const e = werteAblaufAus(reihe(300, () => 70), { art: 'ablauf', schritte, beginn: T0, wechsel, ende: T0 + 300_000 });
    assert.equal(e.abschnitte[1].wechsel, null);
    assert.ok(e.abschnitte[1].atmen);
    assert.equal(e.abschnitte[1].atmen.vollstaendig, true);
    assert.equal(e.abschnitte[2].wechsel, null);
    assert.equal(e.abschnitte[2].vollstaendig, false);
    assert.equal(e.vollstaendig, false);
});

test('Ohne Schlagabstände: Puls aus den Werten des Geräts, kein RMSSD', () => {
    const e = werteAblaufAus(reihe(240, (s) => (s < 120 ? 60 : 80), { mitRr: false }),
        { art: 'ablauf', schritte: [{ art: 'liegen', min: 2 }, { art: 'stehen', min: 2 }], beginn: T0, wechsel: [T0, T0 + 120_000], ende: T0 + 240_000 });
    assert.equal(e.ausSchlagabstaenden, false);
    assert.ok(Math.abs(e.abschnitte[1].puls - 80) < 1);
    assert.equal(e.abschnitte[1].rmssd, null);
    assert.ok(Math.abs(e.abschnitte[1].wechsel.minuten[1].aenderung - 20) < 1);
});

test('Abschnitte: nur begonnene, beschnitten auf das Ende; Säubern aus einer Sicherung', () => {
    const roh = { art: 'ablauf', schritte: [{ art: 'liegen', min: 5 }, { art: 'stehen', min: 5 }, { art: 'sitzen', min: 5 }], beginn: T0, wechsel: [T0, T0 + 300_000, 'x'], ende: T0 + 400_000, abgebrochen: true, fremd: 1 };
    const s = saeubereAblauf(JSON.parse(JSON.stringify(roh)));
    assert.deepEqual(s.wechsel, [T0, T0 + 300_000]);
    assert.equal(s.abgebrochen, true);
    assert.equal(s.fremd, undefined);
    const a = abschnitteDesAblaufs(s);
    assert.equal(a.length, 2);
    assert.equal(a[1].bis, T0 + 400_000);
    assert.equal(saeubereAblauf({ art: 'ablauf', schritte: [], beginn: T0 }), null);
    assert.equal(saeubereAblauf({ art: 'stehen' }), null);
});

test('Bericht: Protokoll mit Abschnitten, Puls nach dem Wechsel und tiefem Atmen; DE und EN ohne fehlende Texte', async () => {
    const { ablaufProtokoll } = await import('../app/js/bericht.js');
    const { setzeSprache } = await import('../app/js/texte/index.js');
    const schritte = [{ art: 'liegen', min: 3 }, { art: 'atmen', min: 1 }, { art: 'sitzen', min: 2 }, { art: 'stehen', min: 3 }];
    const wechsel = [T0, T0 + 180_000, T0 + 240_000, T0 + 360_000];
    const kopf = { test: { art: 'ablauf', schritte, beginn: T0, wechsel, ende: T0 + 540_000, abgebrochen: false } };
    const n = reihe(540, (s) => (s < 360 ? 62 : 88));
    for (const sprache of ['de', 'en']) {
        setzeSprache(sprache);
        const teile = ablaufProtokoll(kopf, n);
        assert.equal(teile.length, 3);
        assert.equal(teile[0].tabelle.zeilen.length, 4);
        assert.equal(teile[1].tabelle.zeilen.length, 1);              // nur sitzen → stehen (nach dem Atmen keine Änderung)
        assert.match(teile[1].tabelle.zeilen[0][4], /\(\+2\d\)/);
        assert.equal(teile[2].tabelle.zeilen.length, 1);
        assert.ok(!JSON.stringify(teile).includes('ablauf.'), 'fehlender Text');
    }
    setzeSprache('de');
});

test('Ablauf ohne Ende (Absturz, Neuladen): endet mit der letzten Nachricht, der angefangene Schritt gilt als vorzeitig beendet', () => {
    const schritte = [{ art: 'liegen', min: 2 }, { art: 'stehen', min: 5 }, { art: 'sitzen', min: 2 }];
    const e = werteAblaufAus(reihe(240, () => 70), { art: 'ablauf', schritte, beginn: T0, wechsel: [T0, T0 + 120_000], ende: null });
    assert.equal(e.ohneEnde, true);
    assert.equal(e.abschnitte.length, 2);
    assert.equal(e.abschnitte[1].vollstaendig, false);
    assert.equal(e.abschnitte[1].dauerS, 120);
    assert.equal(e.vollstaendig, false);
});
