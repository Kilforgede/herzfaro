#!/usr/bin/env node
// Zufallstest der Lückenerkennung (kern/schlagreihe.js, bildeSchlaege): künstliche Schläge je Puls, Nachrichten im Sekundentakt wie
// beim Gurt, ein Teil geht verloren, ein Teil kommt verspätet. Gezählt wird, wie die Marken zu den wahren Verlusten passen:
//   genau     – Marke am ersten Schlag nach dem Verlust
//   versetzt  – Marke höchstens 4 Schläge daneben
//   verpasst  – Verlust ohne Marke in der Nähe
//   falsch    – Marke ohne Verlust in der Nähe (z. B. bei Puls um 60 durch Phasenschlupf)
// Die Annahmen (2 % Verlust, 5 % der Nachrichten 0,1–0,6 s verspätet, Puls ±3 %) sind geschätzt, keine Messung – Zahlen nur zum
// Vergleich zweier Verfahren auf denselben Reihen (fester Startwert), nicht als Güteangabe.
//
//   node tools/lueckentest.mjs [pfad/zu/schlagreihe.js]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { msZuRr } from '../app/js/kern/hr-messung.js';

const VERLUST = 0.02, VERSPAETET = 0.05, LAEUFE = 6, DAUER_S = 1800, NAEHE = 4;

export function lueckentest(bildeSchlaege, { pulse = [50, 60, 75, 90, 120, 130], saat = 12345 } = {}) {
    const z = () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
    const erg = [];
    for (const puls of pulse) {
        const e = { puls, verluste: 0, genau: 0, versetzt: 0, verpasst: 0, falsch: 0 };
        for (let lauf = 0; lauf < LAEUFE; lauf++) {
            const mittel = 60000 / puls, schlaege = [];
            let t = z() * 1000;
            while (t < DAUER_S * 1000) { t += mittel * (0.97 + 0.06 * z()); schlaege.push(t); }
            const nachrichten = [], wahr = [];
            let b = 0, idx = 0, offen = false;
            for (let s = 1; s <= DAUER_S - 10; s++) {
                const rr = [];
                while (b < schlaege.length && schlaege[b] <= s * 1000) { rr.push(msZuRr(schlaege[b] - (schlaege[b - 1] ?? schlaege[b] - mittel))); b++; }
                const verloren = z() < VERLUST && rr.length > 0;
                const spaet = z() < VERSPAETET ? 100 + 500 * z() : z() * 30;
                if (verloren) { offen = true; e.verluste++; continue; }
                if (rr.length) { if (offen) { wahr.push(idx); offen = false; } idx += rr.length; }
                nachrichten.push({ t: 1e12 + s * 1000 + spaet, rr });
            }
            nachrichten.sort((a, c) => a.t - c.t);
            const r = bildeSchlaege(nachrichten), marken = [];
            r.nachLuecke.forEach((m, i) => { if (m) marken.push(i); });
            const istWahr = new Set(wahr);
            for (const m of marken) {
                if (istWahr.has(m)) e.genau++;
                else if (wahr.some((w) => Math.abs(w - m) <= NAEHE)) e.versetzt++;
                else e.falsch++;
            }
            for (const w of wahr) if (!marken.some((m) => Math.abs(m - w) <= NAEHE)) e.verpasst++;
        }
        erg.push(e);
    }
    return erg;
}

if (process.argv[1]?.endsWith('lueckentest.mjs')) {
    const pfad = process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : '../app/js/kern/schlagreihe.js';
    const { bildeSchlaege } = await import(pfad);
    console.log('Puls  Verluste  genau  versetzt  verpasst  falsch');
    for (const e of lueckentest(bildeSchlaege)) {
        console.log([e.puls, e.verluste, e.genau, e.versetzt, e.verpasst, e.falsch].map((x, i) => String(x).padStart([4, 9, 6, 9, 9, 7][i])).join(' '));
    }
}
