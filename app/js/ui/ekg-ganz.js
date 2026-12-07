// Das ganze EKG einer Aufzeichnung stark verkleinert: eine Zeile je Minute, ein Blatt je Stunde (kern/ekg.js: GANZ).
// Jedes Blatt wird als Bild gezeichnet (8 Bildpunkte je Millimeter, wie ein EKG-Drucker) – als Zeichnung aus Linien wären
// 24 Stunden mehrere Millionen Punkte und für ein Handy zu viel. Schwarz auf Weiß, in jedem Stil.
// Nur auf Wunsch (Einstellung berichtGanz): zum Durchsehen, nicht zum Ausmessen – dafür sind die Streifen da.
import { ekgAusschnitt, mittellinie, spaltenMinMax, GANZ } from '../kern/ekg.js';

const PX = 8, RAND_LINKS = 11, RAND_RECHTS = 1, KOPF = 5, FUSS = 2;
// Maße in Millimetern, so gewählt, dass ein Blatt mit seiner Überschrift auf A4 und auf US-Letter passt.
const BLATT = { quer: { breite: 258, zeile: 2.9 }, hoch: { breite: 184, zeile: 4 } };

/** Die Maße der Übersicht für das gewählte Papier: Breite des Bildes, Zeilenhöhe, Millimeter je Sekunde und je Millivolt. */
export function ganzMass(quer) {
    const b = BLATT[quer ? 'quer' : 'hoch'];
    return { ...b, mmJeS: (b.breite - RAND_LINKS - RAND_RECHTS) / (GANZ.zeileMs / 1000), mmJeMv: GANZ.mmJeMv };
}

/**
 * Zeichnet ein Blatt und gibt es als PNG zurück.
 * @param {Array} bloecke  EKG-Blöcke der Aufzeichnung (entpackeEkg)
 * @param {{von:number, bis:number, zeilen:number}} seite  aus ganzSeiten
 * @param {{quer:boolean, zeitText:(ms:number)=>string, marken?:Array<{t:number, text:string}>, schrift?:string}} o
 * @returns {Promise<Blob|null>}
 */
export async function zeichneGanzSeite(bloecke, seite, { quer, zeitText, marken = [], schrift = 'sans-serif' }) {
    const mass = ganzMass(quer), breite = Math.round(mass.breite * PX), hoehe = Math.round((KOPF + seite.zeilen * mass.zeile + FUSS) * PX);
    const bild = document.createElement('canvas');
    bild.width = breite; bild.height = hoehe;
    const z = bild.getContext('2d');
    if (!z) return null;
    z.fillStyle = '#fff'; z.fillRect(0, 0, breite, hoehe);
    const links = RAND_LINKS * PX, spalten = breite - links - RAND_RECHTS * PX, jeSekunde = spalten / (GANZ.zeileMs / 1000);
    const grundlinie = (zeile) => (KOPF + (zeile + 0.5) * mass.zeile) * PX;

    // Zeitmaß: alle 10 Sekunden eine feine Linie, oben beschriftet.
    z.font = `${2 * PX}px ${schrift}`; z.textBaseline = 'alphabetic'; z.fillStyle = '#555'; z.strokeStyle = '#cfcfcf'; z.lineWidth = 1;
    for (let s = 0; s <= 60; s += 10) {
        const x = Math.round(links + s * jeSekunde) + 0.5;
        z.beginPath(); z.moveTo(x, KOPF * PX - 4); z.lineTo(x, hoehe - FUSS * PX + 4); z.stroke();
        if (s > 0 && s < 60) { const text = `${s} s`; z.fillText(text, x - z.measureText(text).width / 2, 2.6 * PX); }
    }

    const a = ekgAusschnitt(bloecke, seite.von, seite.bis), jeZeile = GANZ.zeileMs / a.schrittMs, jeUv = (mass.mmJeMv * PX) / 1000;
    z.strokeStyle = '#000'; z.lineWidth = 1; z.lineJoin = 'round';
    for (let zeile = 0; zeile < seite.zeilen; zeile++) {
        const i0 = Math.round(zeile * jeZeile), i1 = Math.round((zeile + 1) * jeZeile), mitte = mittellinie(a.werte, i0, Math.min(i1, a.werte.length));
        const { min, max } = spaltenMinMax(a.werte, i0, i1, jeZeile, spalten), y0 = grundlinie(zeile);
        // Uhrzeit vor der ersten Zeile und vor jeder Zeile zu einer vollen 5-Minuten-Marke.
        const beginn = seite.von + zeile * GANZ.zeileMs;
        if (zeile === 0 || Math.round(beginn / 60_000) % 5 === 0) { z.fillStyle = '#000'; z.fillText(zeitText(beginn), 0.5 * PX, y0 + 0.8 * PX); }
        let offen = false;
        z.beginPath();
        for (let sp = 0; sp < spalten; sp++) {
            if (Number.isNaN(min[sp])) { offen = false; continue; }
            const x = links + sp + 0.5, oben = y0 - (max[sp] - mitte) * jeUv, unten = y0 - (min[sp] - mitte) * jeUv;
            if (offen) z.lineTo(x, oben); else { z.moveTo(x, oben); offen = true; }
            if (unten - oben > 0.5) z.lineTo(x, unten);
        }
        z.stroke();
    }

    // Marken des Nutzers: kleines Dreieck an der Stelle, der Text daneben.
    z.font = `${1.9 * PX}px ${schrift}`;
    for (const m of marken) {
        if (!(m.t >= seite.von && m.t < seite.bis)) continue;
        const zeile = Math.floor((m.t - seite.von) / GANZ.zeileMs), x = links + ((m.t - seite.von - zeile * GANZ.zeileMs) / 1000) * jeSekunde, y = grundlinie(zeile) - 0.9 * mass.zeile * PX * 0.5;
        z.fillStyle = '#000';
        z.beginPath(); z.moveTo(x, y + 6); z.lineTo(x - 5, y - 3); z.lineTo(x + 5, y - 3); z.closePath(); z.fill();
        const text = String(m.text ?? '').slice(0, 28), weite = z.measureText(text).width, tx = Math.min(x + 8, breite - weite - 4);
        z.fillStyle = '#fff'; z.fillRect(tx - 2, y - 2 * PX + 2, weite + 4, 2 * PX);
        z.fillStyle = '#000'; z.fillText(text, tx, y);
    }
    return new Promise((fertig) => bild.toBlob((blob) => fertig(blob), 'image/png'));
}
