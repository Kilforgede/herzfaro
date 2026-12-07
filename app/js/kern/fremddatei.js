// Schlagabstände aus Dateien anderer Apps lesen (Elite HRV, HRV Logger, Kubios-Textausgabe, Tabellen mit einer RR-Spalte).
// Der Weg für Geräte und Browser ohne Bluetooth (iPhone, Firefox, Safari) – wissenschaft.md, Abschnitt 1 „Datei-Import“.
//
// Die Leseregeln folgen den veröffentlichten Regeln von CardioTrace (README, Abschnitt „Import“):
//   – ein Wert je Zeile, oder eine Tabelle (Komma, Semikolon, Tabulator, Leerzeichen);
//   – in Tabellen die Spalte mit dem Namen RR / RRI / IBI / NN / PPI / Interval, sonst die erste Spalte mit plausiblem Median;
//   – Einheit aus der Kopfzeile (ms, s), sonst Sekunden, wenn der Median unter 10 liegt; Dezimalkomma erlaubt;
//   – abgelehnt werden Dateien mit weniger als 10 Werten oder überwiegend Werten außerhalb 250–2000 ms.
// Die Werte werden NICHT bereinigt: auch auffällige Abstände bleiben stehen (Rohdaten zuerst; die Auswertung nimmt sie wie beim
// Gurt aus). Ausgelassen werden nur Zeilen ohne Zahl und Werte, die kein Schlagabstand sein können (≤ 0 oder über 60 s).
// Elite HRV schreibt die Startzeit nur in den Dateinamen („2015-05-12 07-48-32“); andere Dateien haben keine.
import { msZuRr } from './hr-messung.js';
import { istFit, liesFit } from './fit.js';

export const MIN_WERTE = 10;
export const PLAUSIBEL_MS = [250, 2000];
export const SEKUNDEN_UNTER = 10;             // Median darunter: die Werte sind Sekunden
export const HOECHSTENS_MS = 60_000;          // längerer Wert ist kein Schlagabstand (passt auch nicht in 1/1024 s zu 16 Bit)
export const HOECHSTENS_WERTE = 500_000;      // gut 4 Tage bei Puls 80
export const NACHRICHT_MS = 1000;             // so viel Zeit fasst eine nachgebildete Nachricht (wie der Gurt: etwa eine je Sekunde)

const SPALTEN_NAME = /^(rr|rri|ibi|nn|ppi|interval)\b|\b(rr|rri|ibi|nn|ppi)\b/i;

class LeseFehler extends Error { constructor(art) { super(art); this.art = art; } }

const median = (werte) => {
    if (!werte.length) return NaN;
    const s = [...werte].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const alsZahl = (feld) => {
    const roh = String(feld).trim().replace(/^"(.*)"$/, '$1').trim();
    if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(roh)) return NaN;
    return Number(roh.replace(',', '.'));
};

/** Trennzeichen der Zeilen erkennen. Ein Komma ist Dezimalkomma, wenn jede Zeile höchstens eines hat und keine Kopfzeile Kommas trennt. */
function trennzeichen(zeilen) {
    const probe = zeilen.slice(0, 200);
    if (probe.some((z) => z.includes('\t'))) return '\t';
    if (probe.some((z) => z.includes(';'))) return ';';
    if (probe.some((z) => z.includes(','))) {
        const kopf = probe.find((z) => Number.isNaN(alsZahl(z)) && /[a-z]/i.test(z));
        const einzelnesDezimalkomma = probe.every((z) => (z.match(/,/g)?.length ?? 0) <= 1 && !z.includes('.') && !Number.isNaN(alsZahl(z)));
        if (!(einzelnesDezimalkomma && !(kopf && kopf.includes(',')))) return ',';
    }
    if (probe.some((z) => /\S\s+\S/.test(z.trim()))) return /\s+/;
    return null;
}

const einheitAusName = (name) => {
    const n = name.toLowerCase();
    if (/\(\s*ms\s*\)|\[\s*ms\s*\]|_ms\b|\bms\b|millisec/.test(n)) return 'ms';
    if (/\(\s*s\s*\)|\[\s*s\s*\]|_s\b|\bsec\b|\bseconds?\b/.test(n)) return 's';
    return null;
};

/**
 * Startzeit aus dem Dateinamen (Ortszeit), z. B. Elite HRV „2015-05-12 07-48-32.txt“ oder „…2026-12-07T06:30:00…“.
 * @returns {number|null} ms seit 1970
 */
export function startAusDateiname(name) {
    const m = String(name ?? '').match(/(\d{4})-(\d{2})-(\d{2})[ T_](\d{2})[-:.h](\d{2})(?:[-:.m](\d{2}))?/);
    if (!m) return null;
    const [j, mo, t, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
    if (mo < 1 || mo > 12 || t < 1 || t > 31 || h > 23 || mi > 59 || s > 59) return null;
    const datum = new Date(j, mo - 1, t, h, mi, s);
    return Number.isNaN(datum.getTime()) ? null : datum.getTime();
}

/** Gemeinsame Prüfung für alle Dateiarten: genug Werte, nicht zu viele, überwiegend im Bereich von Schlagabständen. */
export function pruefeAbstaende(abstaendeMs) {
    if (abstaendeMs.length > HOECHSTENS_WERTE) throw new LeseFehler('zu-viele');
    if (abstaendeMs.length < MIN_WERTE) throw new LeseFehler('zu-wenige');
    const plausibel = abstaendeMs.filter((ms) => ms >= PLAUSIBEL_MS[0] && ms <= PLAUSIBEL_MS[1]).length;
    if (plausibel * 2 < abstaendeMs.length) throw new LeseFehler('unplausibel');
}

/**
 * Liest eine Datei beliebiger unterstützter Art: Garmin FIT (binär, kern/fit.js) oder Text.
 * @param {Uint8Array} bytes
 * @returns wie liesSchlagabstaende, dazu bei FIT: format 'fit', nachricht, beginn (ms oder null), beginnAus
 */
export function liesFremddatei(bytes) {
    if (!istFit(bytes)) return { format: 'text', ...liesSchlagabstaende(new TextDecoder().decode(bytes)) };
    const fit = liesFit(bytes);
    const abstaendeMs = fit.abstaendeMs.filter((ms) => ms <= HOECHSTENS_MS);
    pruefeAbstaende(abstaendeMs);
    return {
        format: 'fit', abstaendeMs, einheit: 'ms', einheitAus: 'fit', spalte: null,
        ausgelassen: fit.ausgelassen + fit.abstaendeMs.length - abstaendeMs.length,
        dauerMs: abstaendeMs.reduce((a, b) => a + b, 0),
        nachricht: fit.nachricht, beginn: fit.beginn, beginnAus: fit.beginnAus,
    };
}

/**
 * Liest die Schlagabstände einer Textdatei.
 * @param {string} text  Inhalt der Datei
 * @returns {{abstaendeMs:number[], einheit:'ms'|'s', einheitAus:'kopf'|'median', spalte:string|null, ausgelassen:number, dauerMs:number,
 *            laeufe:Array<{beginnMs:number, abstaendeMs:number[]}>|null}}  laeufe nur bei Herzfaros eigener Datei (Zeit seit Beginn, Lücken)
 * @throws Fehler mit .art: 'leer' | 'keine-spalte' | 'zu-wenige' | 'unplausibel' | 'zu-viele'
 */
export function liesSchlagabstaende(text) {
    const zeilen = String(text ?? '').replace(/^﻿/, '').split(/\r\n|\r|\n/).map((z) => z.trim()).filter((z) => z && !z.startsWith('#'));
    if (!zeilen.length) throw new LeseFehler('leer');
    const trenner = trennzeichen(zeilen);
    const zellen = zeilen.map((z) => (trenner ? z.split(trenner).map((f) => f.trim()) : [z]));

    // Kopfzeile: die erste Zeile vor den Zahlen, in der kein Feld eine Zahl ist.
    let kopf = null, start = 0;
    for (let i = 0; i < Math.min(zellen.length, 50); i++) {
        if (zellen[i].some((f) => !Number.isNaN(alsZahl(f)))) break;
        kopf = zellen[i]; start = i + 1;
    }
    const daten = zellen.slice(start);
    const breite = Math.max(1, ...daten.slice(0, 200).map((z) => z.length));

    let spalte = -1, einheit = null, einheitAus = 'median';
    if (kopf) {
        spalte = kopf.findIndex((f) => SPALTEN_NAME.test(f.replace(/^"(.*)"$/, '$1')));
        if (spalte >= 0) { einheit = einheitAusName(kopf[spalte]); if (einheit) einheitAus = 'kopf'; }
    }
    if (spalte < 0) {
        // Erste Spalte, deren Median als Schlagabstand passt (in ms oder in s).
        for (let s = 0; s < breite; s++) {
            const m = median(daten.slice(0, 500).map((z) => alsZahl(z[s] ?? '')).filter(Number.isFinite));
            if ((m >= PLAUSIBEL_MS[0] && m <= PLAUSIBEL_MS[1]) || (m >= PLAUSIBEL_MS[0] / 1000 && m <= PLAUSIBEL_MS[1] / 1000)) { spalte = s; break; }
        }
        if (spalte < 0) throw new LeseFehler(breite > 1 ? 'keine-spalte' : 'unplausibel');
        if (kopf?.[spalte]) { const e = einheitAusName(kopf[spalte]); if (e) { einheit = e; einheitAus = 'kopf'; } }
    }

    const roh = [];
    let ausgelassen = 0;
    for (const z of daten) {
        const wert = alsZahl(z[spalte] ?? '');
        if (Number.isFinite(wert)) roh.push(wert); else ausgelassen++;
    }
    if (!einheit) einheit = median(roh) < SEKUNDEN_UNTER ? 's' : 'ms';
    const faktor = einheit === 's' ? 1000 : 1;

    const abstaendeMs = [];
    for (const wert of roh) {
        const ms = wert * faktor;
        if (ms > 0 && ms <= HOECHSTENS_MS) abstaendeMs.push(ms); else ausgelassen++;
    }
    pruefeAbstaende(abstaendeMs);

    // Eigene Datei (kern/rrdatei.js: „Time (s)“, „RR (ms)“, „Gap before“): Funklücken bleiben Lücken – die Abstände werden in
    // zusammenhängende Läufe geteilt, jeder mit seiner Zeit seit Beginn. Sonst lägen nach einer Lücke alle Schläge zu früh.
    let laeufe = null;
    const zeitSpalte = kopf ? kopf.indexOf('Time (s)') : -1, lueckeSpalte = kopf ? kopf.indexOf('Gap before') : -1;
    if (zeitSpalte >= 0 && lueckeSpalte >= 0 && einheit === 'ms') {
        laeufe = [];
        for (const z of daten) {
            const ms = alsZahl(z[spalte] ?? ''), zeit = alsZahl(z[zeitSpalte] ?? '') * 1000;
            if (!(ms > 0 && ms <= HOECHSTENS_MS) || !Number.isFinite(zeit)) continue;
            const lauf = laeufe.at(-1);
            if (!lauf || z[lueckeSpalte] === '1') laeufe.push({ beginnMs: zeit - ms, abstaendeMs: [ms] }); else lauf.abstaendeMs.push(ms);
        }
    }

    return {
        abstaendeMs, einheit, einheitAus, laeufe,
        spalte: kopf?.[spalte]?.replace(/^"(.*)"$/, '$1') || null,
        ausgelassen,
        dauerMs: abstaendeMs.reduce((a, b) => a + b, 0),
    };
}

/**
 * Bildet aus den Abständen Nachrichten in der Gestalt des genormten Herzfrequenz-Dienstes, damit eingelesene Dateien durch dieselben
 * Rechenwege laufen wie Aufzeichnungen vom Gurt: etwa jede Sekunde eine Nachricht mit den Schlägen seit der vorigen, in Sekunden ohne
 * Schlag eine leere. Zeitpunkt einer Nachricht ist der ihres letzten Schlags (so setzt kern/schlagreihe.js die Schläge wieder genau an
 * ihren Platz). Der Puls einer Nachricht ist 60 000 ÷ mittlerer Abstand ihrer Schläge; eine leere behält den vorigen.
 * Abstände werden auf 1/1024 s gerundet wie beim Gurt (höchstens 0,49 ms Unterschied).
 * @param {number[]} abstaendeMs
 * @param {number} beginn  Zeitpunkt vor dem ersten Abstand (ms seit 1970)
 * @returns {Array<{t:number, puls:number, rr:number[]}>}
 */
export function alsNachrichtenMitLuecken(gelesen, beginn) {
    if (!gelesen.laeufe?.length) return alsNachrichten(gelesen.abstaendeMs, beginn);
    return gelesen.laeufe.flatMap((l) => alsNachrichten(l.abstaendeMs, beginn + l.beginnMs));
}

export function alsNachrichten(abstaendeMs, beginn) {
    const nachrichten = [];
    let t = beginn, rr = [], summe = 0, puls = 0, takt = beginn + NACHRICHT_MS;
    const schliesse = (zeit) => {
        if (rr.length) puls = Math.max(1, Math.min(65535, Math.round((60_000 * rr.length) / summe)));
        nachrichten.push({ t: Math.round(zeit), puls, rr: rr.map(msZuRr) });
        rr = []; summe = 0;
    };
    for (const ms of abstaendeMs) {
        // Sekunden ohne Schlag (lange Pause): leere Nachrichten wie beim Gurt, damit es nicht wie eine abgerissene Verbindung aussieht.
        while (t + ms > takt + NACHRICHT_MS) { if (rr.length || nachrichten.length) schliesse(rr.length ? t : takt); takt += NACHRICHT_MS; }
        t += ms; rr.push(ms); summe += ms;
        if (t >= takt || rr.length >= 9) { schliesse(t); while (takt <= t) takt += NACHRICHT_MS; }
    }
    if (rr.length) schliesse(t);
    return nachrichten;
}
