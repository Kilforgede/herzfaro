// Prüft den Import von Schlagabständen aus Dateien anderer Apps: Spalte, Einheit, Dezimalkomma, Ablehnen, Startzeit aus dem Namen,
// nachgebildete Nachrichten und den Weg bis zur fertigen Aufzeichnung (künstliche Reihen, keine echten Daten).
import test from 'node:test';
import assert from 'node:assert/strict';
import { liesSchlagabstaende, alsNachrichten, startAusDateiname, NACHRICHT_MS } from '../app/js/kern/fremddatei.js';
import { bildeSchlaege } from '../app/js/kern/schlagreihe.js';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { legeAusDateiAn, liesNachrichten } from '../app/js/speicher/rekorder.js';
import { sichere, liesEin } from '../app/js/speicher/sicherung.js';

const reihe = (n = 60) => Array.from({ length: n }, (_, i) => 800 + 40 * Math.sin(i / 3) + (i % 7));
const fehlerArt = (fn) => { try { fn(); } catch (f) { return f.art; } return null; };

test('Fremddatei: ein Wert je Zeile in ms (Elite HRV, Kubios-Text)', () => {
    const werte = reihe();
    const r = liesSchlagabstaende(werte.map((w) => w.toFixed(3)).join('\n') + '\n');
    assert.equal(r.einheit, 'ms'); assert.equal(r.einheitAus, 'median'); assert.equal(r.spalte, null); assert.equal(r.ausgelassen, 0);
    assert.equal(r.abstaendeMs.length, werte.length);
    r.abstaendeMs.forEach((ms, i) => assert.ok(Math.abs(ms - werte[i]) < 0.001));
    assert.ok(Math.abs(r.dauerMs - werte.reduce((a, b) => a + b, 0)) < 0.1);
});

test('Fremddatei: Sekunden mit Dezimalkomma, Windows-Zeilenenden, BOM', () => {
    const r = liesSchlagabstaende('﻿' + reihe(20).map((w) => (w / 1000).toFixed(3).replace('.', ',')).join('\r\n'));
    assert.equal(r.einheit, 's');
    assert.ok(r.abstaendeMs.every((ms) => ms > 700 && ms < 900));
});

test('Fremddatei: Tabelle mit Kopfzeile – Spalte nach Namen, Einheit aus dem Kopf', () => {
    const werte = reihe(30);
    let zeit = 0;
    const text = 'Timestamp (s),RR Interval (ms),Event Type\n' + werte.map((w) => { zeit += w / 1000; return `${zeit.toFixed(3)},${w.toFixed(1)},`; }).join('\n');
    const r = liesSchlagabstaende(text);
    assert.equal(r.spalte, 'RR Interval (ms)'); assert.equal(r.einheit, 'ms'); assert.equal(r.einheitAus, 'kopf');
    assert.equal(r.abstaendeMs.length, 30);
    assert.ok(Math.abs(r.abstaendeMs[0] - werte[0]) < 0.06);
});

test('Fremddatei: Semikolon und Tabulator, Kopf in Sekunden, Kommentarzeilen', () => {
    const werte = reihe(15);
    const semi = '# Erzeugt von irgendwas\nzeit;ibi_s\n' + werte.map((w, i) => `${i};${(w / 1000).toFixed(4).replace('.', ',')}`).join('\n');
    const a = liesSchlagabstaende(semi);
    assert.equal(a.spalte, 'ibi_s'); assert.equal(a.einheit, 's'); assert.equal(a.einheitAus, 'kopf');
    const tab = 'nr\tRR\n' + werte.map((w, i) => `${i}\t${Math.round(w)}`).join('\n');
    const b = liesSchlagabstaende(tab);
    assert.equal(b.spalte, 'RR'); assert.equal(b.einheit, 'ms'); assert.equal(b.abstaendeMs.length, 15);
});

test('Fremddatei: ohne Kopf in einer Tabelle wird die erste plausible Spalte genommen', () => {
    const r = liesSchlagabstaende(reihe(12).map((w, i) => `${i * 1000} ${Math.round(w)}`).join('\n'));
    assert.equal(r.abstaendeMs.length, 12);
    assert.ok(r.abstaendeMs.every((ms) => ms > 700));
});

test('Fremddatei: auffällige Werte bleiben stehen, unmögliche und Text werden ausgelassen und gezählt', () => {
    const werte = [...reihe(20), 1900, 300, 0, -5, 120000];
    const r = liesSchlagabstaende(werte.join('\n') + '\nkaputt\n');
    assert.equal(r.abstaendeMs.length, 22);          // 1900 und 300 bleiben (Rohdaten zuerst)
    assert.equal(r.ausgelassen, 4);                  // 0, −5, 120 000 ms, „kaputt“
});

test('Fremddatei: abgelehnt werden leere, zu kurze und unplausible Dateien', () => {
    assert.equal(fehlerArt(() => liesSchlagabstaende('')), 'leer');
    assert.equal(fehlerArt(() => liesSchlagabstaende('800\n810\n790')), 'zu-wenige');
    assert.equal(fehlerArt(() => liesSchlagabstaende(Array.from({ length: 30 }, (_, i) => 5000 + i).join('\n'))), 'unplausibel');
    assert.equal(fehlerArt(() => liesSchlagabstaende('a,b\n' + Array.from({ length: 30 }, (_, i) => `${i},x${i}`).join('\n'))), 'keine-spalte');
});

test('Fremddatei: Startzeit aus dem Dateinamen (Elite HRV) in Ortszeit', () => {
    assert.equal(startAusDateiname('2015-05-12 07-48-32.txt'), new Date(2015, 4, 12, 7, 48, 32).getTime());
    assert.equal(startAusDateiname('export_2026-12-07T06:30:00.csv'), new Date(2026, 11, 7, 6, 30, 0).getTime());
    assert.equal(startAusDateiname('rr.txt'), null);
    assert.equal(startAusDateiname('2026-13-07 06-30-00.txt'), null);
});

test('Fremddatei: nachgebildete Nachrichten setzen die Schläge genau an ihren Platz', () => {
    const werte = reihe(400), beginn = 1_700_000_000_000;
    const nachrichten = alsNachrichten(werte, beginn);
    assert.ok(nachrichten.every((n) => n.rr.length >= 1 && n.rr.length <= 9 && n.puls > 50 && n.puls < 100));
    assert.ok(nachrichten.length >= Math.floor(werte.reduce((a, b) => a + b, 0) / NACHRICHT_MS) - 1);
    assert.equal(nachrichten.flatMap((n) => n.rr).length, werte.length);
    const s = bildeSchlaege(nachrichten);
    assert.equal(s.luecken.length, 0);
    let soll = beginn;          // Rundung auf 1/1024 s und das Nachführen der Kette: wenige Millisekunden
    werte.forEach((w, i) => { soll += w; assert.ok(Math.abs(s.t[i] - soll) < 3, `Schlag ${i}: ${s.t[i] - soll} ms daneben`); });
});

test('Fremddatei: als fertige Aufzeichnung anlegen, sichern und wieder einlesen', async () => {
    const lager = new SpeicherLager();
    const werte = reihe(1500), beginn = 1_700_000_000_000;
    const kopf = await legeAusDateiAn(lager, {
        nachrichten: alsNachrichten(werte, beginn), beginn, art: 'Abend',
        datei: { name: '2023-11-14 22-13-20.txt', einheit: 'ms', einheitAus: 'median', spalte: null, ausgelassen: 2, beginnAus: 'name' },
    });
    assert.equal(kopf.status, 'fertig'); assert.equal(kopf.quelleArt, 'datei'); assert.equal(kopf.art, 'Abend');
    assert.equal(kopf.hat.abstaende, true); assert.equal(kopf.zusammenfassung.schlaege, 1500);
    assert.equal(kopf.datei.ausgelassen, 2);
    assert.equal((await liesNachrichten(lager, kopf.id)).flatMap((n) => n.rr).length, 1500);

    const { bytes } = await sichere(lager);
    const ziel = new SpeicherLager();
    await liesEin(ziel, bytes);
    const zurueck = (await ziel.listeAufzeichnungen())[0];
    assert.deepEqual(zurueck.datei, kopf.datei);
    assert.equal(zurueck.quelleArt, 'datei');
    assert.deepEqual(await liesNachrichten(ziel, kopf.id), await liesNachrichten(lager, kopf.id));
});

test('Fremddatei: Aufzeichnung aus einer FIT-Datei übersteht Sichern und Einlesen mit Herkunftsangaben', async () => {
    const lager = new SpeicherLager();
    const werte = reihe(200), beginn = 1_700_000_000_000;
    const kopf = await legeAusDateiAn(lager, {
        nachrichten: alsNachrichten(werte, beginn), beginn,
        datei: { name: 'uhr.fit', einheit: 'ms', einheitAus: 'fit', spalte: null, ausgelassen: 0, beginnAus: 'fit' },
    });
    const { bytes } = await sichere(lager);
    const ziel = new SpeicherLager();
    await liesEin(ziel, bytes);
    const zurueck = (await ziel.listeAufzeichnungen())[0];
    assert.deepEqual(zurueck.datei, kopf.datei);
    assert.equal(zurueck.datei.einheitAus, 'fit');
    assert.equal(zurueck.datei.beginnAus, 'fit');
});

test('Fremddatei: lange Pause ergibt leere Nachrichten im Sekundentakt statt einer Stille', async () => {
    const { fasseZusammen } = await import('../app/js/kern/schlagreihe.js');
    const werte = [...reihe(20), 5200, ...reihe(20)];
    const nachrichten = alsNachrichten(werte, 0);
    assert.ok(nachrichten.some((n) => n.rr.length === 0));
    for (let i = 1; i < nachrichten.length; i++) assert.ok(nachrichten[i].t - nachrichten[i - 1].t <= 2000 && nachrichten[i].t >= nachrichten[i - 1].t);
    assert.equal(fasseZusammen(nachrichten).stilleAnzahl, 0);
    const s = bildeSchlaege(nachrichten);
    assert.equal(s.luecken.length, 0); assert.equal(s.t.length, werte.length);
});

test('Fremddatei: Bericht nennt die Datei als Gerät und das Leseverfahren', async () => {
    const { baueBericht, berichtAlsText } = await import('../app/js/bericht.js');
    const lager = new SpeicherLager();
    const werte = reihe(400), beginn = 1_700_000_000_000;
    const kopf = await legeAusDateiAn(lager, { nachrichten: alsNachrichten(werte, beginn), beginn,
        datei: { name: 'rr.txt', einheit: 's', einheitAus: 'median', spalte: null, ausgelassen: 3, beginnAus: 'aenderung' } });
    const text = berichtAlsText(baueBericht(kopf, await liesNachrichten(lager, kopf.id), { jetzt: beginn + 3_600_000 }));
    assert.match(text, /rr\.txt/);
    assert.match(text, /CardioTrace/);
    assert.match(text, /Speicherzeitpunkt|time the file was saved/);
});
