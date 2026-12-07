// Puls um die Marken des Nutzers – für den Bericht (Abschnitt „Marken“). Nur Mittelwerte und der höchste Wert aus den Pulswerten des
// Geräts, keine Einordnung. Eigene Festlegung der Fenster (im Bericht genannt): 5 Minuten davor, 1 Minute vor bis 1 Minute nach der
// Marke, 5 Minuten danach. Ein Mittel steht nur, wenn mindestens 80 % der Sekunden einen Pulswert haben (wie kern/kurztest.js).
import { pulsAusWerten } from './kurztest.js';
import { haltungAus } from './lage.js';

export const DAVOR_MS = 5 * 60_000, UM_MS = 60_000, DANACH_MS = 5 * 60_000;
const LAGE_NAH_MS = 5000;

/**
 * @param {Array<{t:number, puls:number}>} nachrichten  zeitlich geordnet
 * @param {Array<{t:number, x:number, y:number, z:number}>} lage  zeitlich geordnet (leer ohne Lagesensor)
 * @param {Array<{t:number, text:string}>} marken
 * @returns {Array<{nr:number, t:number, text:string, haltung:string|null, davor:number|null, um:number|null, danach:number|null, hoechsterDanach:number|null}>}
 */
export function pulsUmMarken(nachrichten, lage, marken) {
    return (marken ?? []).map((m, i) => {
        let hoechster = null;
        for (const n of nachrichten) if (n.t > m.t && n.t <= m.t + DANACH_MS && n.puls > 0 && (hoechster === null || n.puls > hoechster)) hoechster = n.puls;
        let naechste = null;
        for (const e of lage) if (Math.abs(e.t - m.t) <= LAGE_NAH_MS && (!naechste || Math.abs(e.t - m.t) < Math.abs(naechste.t - m.t))) naechste = e;
        return {
            nr: i + 1, t: m.t, text: m.text,
            haltung: naechste ? haltungAus(naechste.x, naechste.y, naechste.z).haltung ?? null : null,
            davor: pulsAusWerten(nachrichten, m.t - DAVOR_MS, m.t),
            um: pulsAusWerten(nachrichten, m.t - UM_MS, m.t + UM_MS),
            danach: pulsAusWerten(nachrichten, m.t, m.t + DANACH_MS),
            hoechsterDanach: hoechster,
        };
    });
}
