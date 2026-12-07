// Prüft das zeitliche Einordnen nachgelieferter Nachrichten – mit dem Muster, das am Handy des Nutzers gemessen wurde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Zeitordner } from '../app/js/kern/nachordnen.js';

const T0 = 1_750_000_000_000;
function spiele(ankuenfte) {
    const ordner = new Zeitordner(), aus = [], stoesse = [];
    const nimm = (e) => { aus.push(...e.nachrichten); if (e.nachgeliefert) stoesse.push(e.nachgeliefert); };
    ankuenfte.forEach((an, nr) => nimm(ordner.nimm({ nr, puls: 70, rr: [] }, an)));
    nimm(ordner.leere());
    return { aus, stoesse };
}

test('Im Takt: jede Nachricht behält ihre Ankunftszeit, nichts wird zurückgehalten', () => {
    const an = Array.from({ length: 20 }, (_, i) => T0 + i * 990);
    const { aus, stoesse } = spiele(an);
    assert.deepEqual(aus.map((m) => m.t), an);
    assert.deepEqual(stoesse, []);
});

test('Bildschirm aus: 106,6 s Pause, dann 108 Nachrichten in 1,7 s – sie füllen die Pause gleichmäßig und in der richtigen Reihenfolge', () => {
    const vorher = Array.from({ length: 60 }, (_, i) => T0 + i * 990), letzte = vorher.at(-1);
    const stoss = Array.from({ length: 108 }, (_, i) => letzte + 106_600 + Math.round(i * 15.6));
    const nachher = Array.from({ length: 30 }, (_, i) => stoss.at(-1) + 600 + i * 990);
    const { aus, stoesse } = spiele([...vorher, ...stoss, ...nachher]);
    assert.equal(aus.length, 198);
    assert.deepEqual(aus.map((m) => m.nr), Array.from({ length: 198 }, (_, i) => i), 'Reihenfolge bleibt');
    const abstaende = aus.slice(1).map((m, i) => m.t - aus[i].t);
    assert.ok(Math.max(...abstaende) < 1100 && Math.min(...abstaende) > 550, `Abstände ${Math.min(...abstaende)}–${Math.max(...abstaende)} ms: keine Lücke, kein Haufen`);
    assert.equal(stoesse.length, 1);
    assert.equal(stoesse[0].anzahl, 108);
    assert.ok(Math.abs(stoesse[0].von - (letzte + 1000)) < 300 && stoesse[0].bis === stoss.at(-1));
    assert.equal(aus[59 + 108].t, stoss.at(-1), 'die letzte nachgelieferte Nachricht steht bei ihrer Ankunft');
});

test('Zu wenige Nachrichten für die Pause (ein Teil ging verloren): sie stehen im Sekundenabstand am Ende, davor bleibt die Lücke', () => {
    const vorher = [T0, T0 + 1000, T0 + 2000], stoss = Array.from({ length: 20 }, (_, i) => T0 + 2000 + 120_000 + i * 10);
    const { aus, stoesse } = spiele([...vorher, ...stoss]);
    assert.equal(aus[3].t, stoss.at(-1) - 19 * 1000);
    assert.ok(aus[3].t - aus[2].t > 99_000, 'die Lücke davor bleibt sichtbar');
    assert.equal(stoesse[0].anzahl, 20);
});

test('Eine einzelne Nachricht nach einer Pause ist eine echte Lücke – sie bleibt bei ihrer Ankunft; nach dem Zurücksetzen zählt nichts als nachgeliefert', () => {
    const { aus, stoesse } = spiele([T0, T0 + 1000, T0 + 9000, T0 + 10_000, T0 + 11_000]);
    assert.deepEqual(aus.map((m) => m.t), [T0, T0 + 1000, T0 + 9000, T0 + 10_000, T0 + 11_000]);
    assert.deepEqual(stoesse, []);
    const ordner = new Zeitordner();
    ordner.nimm({}, T0); ordner.setzeZurueck();
    assert.equal(ordner.nimm({}, T0 + 60_000).nachrichten.length, 1);
    assert.equal(ordner.haelt, false);
});

test('Zurückhalten: der Anfang eines Stoßes wird erst weitergegeben, wenn klar ist, was er ist', () => {
    const ordner = new Zeitordner();
    assert.equal(ordner.nimm({ nr: 0 }, T0).nachrichten.length, 1);
    assert.equal(ordner.nimm({ nr: 1 }, T0 + 30_000).nachrichten.length, 0);
    assert.equal(ordner.haelt, true);
    assert.equal(ordner.nimm({ nr: 2 }, T0 + 30_020).nachrichten.length, 0);
    const frei = ordner.nimm({ nr: 3 }, T0 + 31_000);                     // wieder im Takt: der Stoß ist vorbei
    assert.deepEqual(frei.nachrichten.map((m) => m.nr), [1, 2, 3]);
    assert.equal(frei.nachrichten[2].t, T0 + 31_000);
    assert.equal(frei.nachrichten[0].t, T0 + 29_020, 'zwei Nachrichten für 30 s Pause: am Ende, im Sekundenabstand');
    assert.equal(ordner.haelt, false);
});

// ── Fälle aus dem Gegenlesen am 05.12.2026 ──
const groessterAbstand = (aus) => Math.max(...aus.slice(1).map((m, i) => m.t - aus[i].t));
const aufsteigend = (aus) => aus.every((m, i) => i === 0 || m.t >= aus[i - 1].t);

test('Zwei Pausen hintereinander: friert die Seite gleich nach dem Stoß wieder ein, wird auch der zweite Stoß eingeordnet', () => {
    const an = Array.from({ length: 5 }, (_, i) => T0 + i * 1000);
    let t = an.at(-1) + 50_000;                                    // 50 s Pause
    for (let i = 0; i < 50; i++) an.push(t + i * 15);              // Stoß 1 – der Zeitgeber kommt nicht mehr zum Zug
    t = an.at(-1) + 60_000;                                        // gleich wieder 60 s eingefroren
    for (let i = 0; i < 60; i++) an.push(t + i * 15);              // Stoß 2
    const { aus, stoesse } = spiele(an);
    assert.equal(aus.length, an.length);
    assert.deepEqual(stoesse.map((s) => s.anzahl), [50, 60]);
    assert.ok(aufsteigend(aus) && aus.every((m, i) => m.nr === i));
    assert.ok(groessterAbstand(aus) < 1500, `größter Abstand ${groessterAbstand(aus)} ms`);
});

test('Stockung im Stoß: 0,3 s Pause mitten im Nachliefern zerreißt die Einordnung nicht', () => {
    const an = Array.from({ length: 5 }, (_, i) => T0 + i * 1000);
    let t = an.at(-1) + 106_000;
    for (let i = 0; i < 40; i++) an.push(t + i * 15);
    t = an.at(-1) + 300;                                           // Hauptfaden kurz beschäftigt
    for (let i = 0; i < 68; i++) an.push(t + i * 15);
    const { aus, stoesse } = spiele(an);
    assert.deepEqual(stoesse.map((s) => s.anzahl), [108]);
    assert.ok(aufsteigend(aus));
    assert.ok(groessterAbstand(aus) < 1500, `größter Abstand ${groessterAbstand(aus)} ms`);
});

test('Nach einem vollständigen Stoß bleibt die nächste Nachricht bei ihrer Ankunft – auch wenn sie schon nach 0,3 s kommt', () => {
    const an = Array.from({ length: 5 }, (_, i) => T0 + i * 1000);
    const t = an.at(-1) + 60_000;
    for (let i = 0; i < 60; i++) an.push(t + i * 15);
    an.push(an.at(-1) + 300, an.at(-1) + 1300);
    const { aus, stoesse } = spiele(an);
    assert.deepEqual(stoesse.map((s) => s.anzahl), [60]);
    assert.deepEqual(aus.slice(-2).map((m) => m.t), an.slice(-2));
});

test('Abriss in der Pause: ein zu kleiner Stoß steht am Anfang der Pause, wenn die Verbindung danach weg ist – sonst am Ende', () => {
    const baue = () => { const o = new Zeitordner(); for (let i = 0; i < 5; i++) o.nimm({ nr: i }, T0 + i * 1000); const t = T0 + 4000 + 100_000; for (let i = 0; i < 30; i++) o.nimm({ nr: 5 + i }, t + i * 15); return o; };
    const anfang = baue().leere({ amAnfang: true }).nachrichten, ende = baue().leere().nachrichten;
    assert.equal(anfang[0].t, T0 + 5000);
    assert.equal(anfang.at(-1).t, T0 + 4000 + 30_000);
    assert.equal(ende.at(-1).t, T0 + 4000 + 100_000 + 29 * 15);
    assert.ok(Math.abs(ende[0].t - (ende.at(-1).t - 29_000)) < 5);
});

test('Gerät sendet alle 2 Sekunden: der Takt wird mitgeführt, der Stoß füllt die Pause ganz', () => {
    const an = Array.from({ length: 30 }, (_, i) => T0 + i * 2000);
    const t = an.at(-1) + 100_000;
    for (let i = 0; i < 50; i++) an.push(t + i * 15);
    const { aus, stoesse } = spiele(an);
    assert.equal(stoesse[0].anzahl, 50);
    assert.ok(groessterAbstand(aus) < 2600, `größter Abstand ${groessterAbstand(aus)} ms`);
});

test('Uhr springt zurück: die Nachrichten bleiben bei ihrer Ankunftszeit, keine Zeiten vor der Zeit', () => {
    const o = new Zeitordner(), aus = [];
    for (let i = 0; i < 5; i++) aus.push(...o.nimm({ nr: i }, T0 + i * 1000).nachrichten);
    for (let i = 0; i < 3; i++) aus.push(...o.nimm({ nr: 5 + i }, T0 + 4000 + 10_000 + i * 15).nachrichten);
    for (let i = 0; i < 3; i++) aus.push(...o.nimm({ nr: 8 + i }, T0 - 5000 + i * 15).nachrichten);       // Uhr 19 s zurückgestellt
    const rest = o.leere();
    aus.push(...rest.nachrichten);
    assert.equal(aus.length, 11);
    assert.ok(aus.every((m) => Number.isFinite(m.t)));
    assert.deepEqual(aus.slice(-3).map((m) => m.t), [T0 - 5000, T0 - 4985, T0 - 4970]);
});
