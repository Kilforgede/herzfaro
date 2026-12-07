// Prüft das Lesen der Bluetooth-Daten: genormte Herzfrequenz-Messung (jeder Gurt) und Polars EKG-/Lage-Blöcke (Zusatz).
import test from 'node:test';
import assert from 'node:assert/strict';
import { leseHerzfrequenzMessung, rrZuMs, msZuRr } from '../app/js/kern/hr-messung.js';
import { leseFaehigkeiten, befehlStartEkg, befehlStartLage, befehlStopp, leseSteuerAntwort, leseDatenblock, verteileZeiten, MESSART } from '../app/js/kern/pmd.js';

const dv = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('Herzfrequenz-Messung: Puls 8 Bit ohne Schlagabstände', () => {
    const m = leseHerzfrequenzMessung(dv(0x00, 72));
    assert.deepEqual(m, { puls: 72, rr: [], rrGemeldet: false, kontakt: null, energie: null });
});

test('Herzfrequenz-Messung: Puls 8 Bit mit zwei Schlagabständen, ältester zuerst', () => {
    // 0x10 = Schlagabstände vorhanden; 820 = 0x0334, 851 = 0x0353 (in 1/1024 s)
    const m = leseHerzfrequenzMessung(dv(0x10, 75, 0x34, 0x03, 0x53, 0x03));
    assert.equal(m.puls, 75);
    assert.deepEqual(m.rr, [820, 851]);
    assert.equal(m.rrGemeldet, true);
});

test('Herzfrequenz-Messung: Puls 16 Bit, Energie und Schlagabstand', () => {
    // 0x19 = 16-Bit-Puls + Energie + Schlagabstände; Puls 300, Energie 1234 kJ, Abstand 512
    const m = leseHerzfrequenzMessung(dv(0x19, 0x2c, 0x01, 0xd2, 0x04, 0x00, 0x02));
    assert.equal(m.puls, 300);
    assert.equal(m.energie, 1234);
    assert.deepEqual(m.rr, [512]);
});

test('Herzfrequenz-Messung: Hautkontakt nur, wenn der Gurt ihn meldet', () => {
    assert.equal(leseHerzfrequenzMessung(dv(0x06, 60)).kontakt, true);   // unterstützt + Kontakt
    assert.equal(leseHerzfrequenzMessung(dv(0x04, 60)).kontakt, false);  // unterstützt, kein Kontakt
    assert.equal(leseHerzfrequenzMessung(dv(0x02, 60)).kontakt, null);   // nicht unterstützt → keine Aussage
});

test('Herzfrequenz-Messung: Feld angekündigt, aber leer – und ein überzähliges Byte am Ende wird übergangen', () => {
    assert.deepEqual(leseHerzfrequenzMessung(dv(0x10, 64)).rr, []);
    assert.equal(leseHerzfrequenzMessung(dv(0x10, 64)).rrGemeldet, true);
    assert.deepEqual(leseHerzfrequenzMessung(dv(0x10, 64, 0x00, 0x04, 0x99)).rr, [1024]);
});

test('Herzfrequenz-Messung: zu kurze Nachricht ergibt null statt eines falschen Werts', () => {
    assert.equal(leseHerzfrequenzMessung(dv(0x00)), null);
    assert.equal(leseHerzfrequenzMessung(dv(0x01, 0x40)), null);
    assert.equal(leseHerzfrequenzMessung(null), null);
});

test('Schlagabstand: 1024 Einheiten sind genau eine Sekunde, hin und zurück', () => {
    assert.equal(rrZuMs(1024), 1000);
    assert.equal(msZuRr(1000), 1024);
    assert.ok(Math.abs(rrZuMs(msZuRr(857)) - 857) < 0.5);
});

test('Polar: Fähigkeiten des H10 (0F 05 …) = EKG und Lage', () => {
    assert.deepEqual(leseFaehigkeiten(dv(0x0f, 0x05, 0x00)), { ekg: true, lage: true });
    assert.deepEqual(leseFaehigkeiten(dv(0x0f, 0x04, 0x00)), { ekg: false, lage: true });
    assert.deepEqual(leseFaehigkeiten(dv(0x00, 0x05)), { ekg: false, lage: false });
});

test('Polar: Startbefehl EKG stimmt Byte für Byte mit der dokumentierten Folge überein', () => {
    assert.deepEqual([...befehlStartEkg()], [0x02, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0e, 0x00]);
});

test('Polar: Startbefehl Lage (200 Hz, 2 g) und Stoppbefehle', () => {
    assert.deepEqual([...befehlStartLage(200, 2)], [0x02, 0x02, 0x00, 0x01, 0xc8, 0x00, 0x01, 0x01, 0x10, 0x00, 0x02, 0x01, 0x02, 0x00]);
    assert.deepEqual([...befehlStartLage(25, 8)].slice(4, 6), [25, 0]);
    assert.throws(() => befehlStartLage(30, 2), RangeError);
    assert.deepEqual([...befehlStopp(MESSART.EKG)], [0x03, 0x00]);
    assert.deepEqual([...befehlStopp(MESSART.LAGE)], [0x03, 0x02]);
});

test('Polar: Antwort auf einen Befehl und Meldung des Geräts', () => {
    const ok = leseSteuerAntwort(dv(0xf0, 0x02, 0x00, 0x00, 0x00));
    assert.equal(ok.ok, true);
    assert.equal(ok.messart, MESSART.EKG);
    const fehler = leseSteuerAntwort(dv(0xf0, 0x02, 0x02, 0x08, 0x00));
    assert.equal(fehler.ok, false);
    assert.equal(fehler.statusText, 'falsche Abtastrate');
    assert.deepEqual(leseSteuerAntwort(dv(0x01, 0x00)), { istAntwort: false, vomGeraetGestoppt: true });
});

test('Polar: EKG-Block – 24-Bit-Werte mit Vorzeichen in Mikrovolt, Zeitstempel in Nanosekunden', () => {
    // Zeit 0x0000000000000102 = 258 ns; Werte: +1000 (E8 03 00), −2 (FE FF FF), +20000 (20 4E 00)
    const block = leseDatenblock(dv(0x00, 0x02, 0x01, 0, 0, 0, 0, 0, 0, 0x00, 0xe8, 0x03, 0x00, 0xfe, 0xff, 0xff, 0x20, 0x4e, 0x00));
    assert.equal(block.messart, MESSART.EKG);
    assert.equal(block.zeitNs, 258n);
    assert.deepEqual([...block.werte], [1000, -2, 20000]);
});

test('Polar: Lage-Block – x, y, z als 16 Bit mit Vorzeichen in Tausendstel g', () => {
    // Blockart 1; (−16, 12, 1000) und (0, −1000, 3)
    const block = leseDatenblock(dv(0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0x01, 0xf0, 0xff, 0x0c, 0x00, 0xe8, 0x03, 0x00, 0x00, 0x18, 0xfc, 0x03, 0x00));
    assert.equal(block.kanaele, 3);
    assert.deepEqual([...block.werte], [-16, 12, 1000, 0, -1000, 3]);
});

test('Polar: unlesbare Blöcke werden gemeldet, nicht geraten', () => {
    assert.equal(leseDatenblock(dv(0x00, 1, 2, 3)), null);                                              // kürzer als der Kopf
    assert.equal(leseDatenblock(dv(0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0x81, 1, 2, 3)).werte, null);          // gepackt
    assert.equal(leseDatenblock(dv(0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0x00, 1, 2)).werte, null);             // Länge kein Vielfaches von 3
});

test('Polar: Zeitpunkte der Werte – erster Block mit Nennrate, weitere zwischen den Zeitstempeln verteilt', () => {
    const erster = verteileZeiten(null, 1_000_000_000n, 73, 130);
    assert.equal(erster.luecke, false);
    assert.ok(Math.abs(erster.schrittNs - 1e9 / 130) < 1);
    // 73 Werte in 0,5725 s → Schritt weicht 2 % von der Nennrate ab: noch keine Lücke
    const zweiter = verteileZeiten(1_000_000_000n, 1_572_500_000n, 73, 130);
    assert.equal(zweiter.luecke, false);
    assert.ok(Math.abs(zweiter.schrittNs - 572_500_000 / 73) < 1);
    assert.equal(zweiter.ersterNs, 1_000_000_000n + BigInt(Math.round(572_500_000 / 73)));
    // doppelter Abstand → dazwischen fehlt ein Block
    assert.equal(verteileZeiten(1_000_000_000n, 2_150_000_000n, 73, 130).luecke, true);
});
