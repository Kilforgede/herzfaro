#!/usr/bin/env node
// Fehlersuche bei Zeitangaben: liest eine Sicherung von Herzfaro (Datei oder Text-Code) und gibt je Aufzeichnung NUR Zeitangaben aus –
// Beginn/Ende, Spanne der Puls-, EKG- und Lage-Daten, wie viel EKG/Lage außerhalb der Aufzeichnung liegt und Zeitsprünge zwischen
// aufeinanderfolgenden Blöcken (in der gespeicherten Reihenfolge). Keine Messwerte, keine Marken, keine Namen.
// Gesundheitsdaten: die Sicherung bleibt, wo sie ist; die Ausgabe gehört nicht ins Git.
//
//   node tools/zeitpruefung.mjs <sicherung.herzfaro|.txt>
import { readFileSync } from 'node:fs';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { liesEin } from '../app/js/speicher/sicherung.js';
import { entpackePuls, entpackeLage, entpackeEkg } from '../app/js/kern/stuecke.js';

const SPRUNG_MS = 60_000;          // Sprung zwischen zwei Blöcken, der gemeldet wird (vor- oder rückwärts)
const RAND_MS = 5000;              // wie RAND_AUFZEICHNUNG_MS in kern/ekg.js

export async function zeitbericht(eingabe) {
    const lager = await new SpeicherLager().oeffne();
    const ein = await liesEin(lager, eingabe);
    const zeilen = [`Eingelesen: ${ein.neu} Aufzeichnungen, unlesbar ${ein.unlesbar}`];
    const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().replace('T', ' ').slice(0, 19) : '–');
    const min = (ms) => (Math.abs(ms) < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`);
    for (const kopf of await lager.listeAufzeichnungen()) {
        const ende = kopf.ende ?? kopf.beginn;
        zeilen.push(`Aufzeichnung ${kopf.id}: ${iso(kopf.beginn)} bis ${iso(kopf.ende)} UTC (${min(ende - kopf.beginn)})${kopf.uebung ? ', Übung' : ''}`);
        const puls = (await lager.liesStuecke(kopf.id, 'puls')).flatMap(entpackePuls);
        if (puls.length) zeilen.push(`  Puls: ${puls.length} Nachrichten, ${iso(puls[0].t)} bis ${iso(puls.at(-1).t)}`);
        for (const [art, entpacke] of [['ekg', entpackeEkg], ['lage', entpackeLage]]) {
            const bloecke = (await lager.liesStuecke(kopf.id, art)).flatMap(entpacke);
            if (!bloecke.length) continue;
            const dauer = (b) => (b.werte ? b.werte.length * b.schrittMs : 0);
            let tMin = Infinity, tMax = -Infinity, aussenMs = 0, aussen = 0, rueck = 0;
            const spruenge = [];
            bloecke.forEach((b, i) => {
                tMin = Math.min(tMin, b.t); tMax = Math.max(tMax, b.t + dauer(b));
                if (b.t + dauer(b) < kopf.beginn - RAND_MS || b.t > ende + RAND_MS) { aussen++; aussenMs += dauer(b); }
                if (i > 0) {
                    const d = b.t - bloecke[i - 1].t;
                    if (d < 0) rueck++;
                    if (Math.abs(d) >= SPRUNG_MS && spruenge.length < 20) spruenge.push(`${iso(bloecke[i - 1].t)} → ${iso(b.t)} (${d > 0 ? '+' : ''}${min(d)})`);
                }
            });
            zeilen.push(`  ${art === 'ekg' ? 'EKG' : 'Lage'}: ${bloecke.length} Blöcke, ${iso(tMin)} bis ${iso(tMax)}; außerhalb der Aufzeichnung ${aussen} Blöcke`
                + (art === 'ekg' ? ` (${min(aussenMs)})` : '') + `; rückwärts ${rueck}`);
            for (const s of spruenge) zeilen.push(`    Sprung ${s}`);
        }
    }
    return zeilen;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('zeitpruefung.mjs')) {
    const datei = process.argv[2];
    if (!datei) { console.error('Aufruf: node tools/zeitpruefung.mjs <sicherung>'); process.exit(2); }
    const roh = readFileSync(datei);
    // Text-Code (auch mit Text davor, wie ihn ausText versteht) oder Datei (beginnt mit gzip 1f 8b)
    const istText = roh[0] !== 0x1f && roh.toString('utf8').includes('HERZSPUR');
    for (const z of await zeitbericht(istText ? roh.toString('utf8') : new Uint8Array(roh))) console.log(z);
}
