// Bild „Schlafphasen (Schätzung)“ über eine Liegezeit (kern/schlafphasen.js phasenImZeitraum): eine Stufenlinie über die Zeit,
// je Stufe eine Zeile (wach oben, darunter REM, leicht, tief – wie in Schlaflabor-Berichten üblich). Eine Farbe (--spur), keine Wertung.
// Ohne gültige Werte bleibt die Linie unterbrochen. Bei drei Stufen (Modell zeigt Leicht/Tief nicht getrennt) heißt die unterste „Nicht-REM“.
import { t, uhrzeit } from '../texte/index.js';
import { STUFEN, EPOCHE_S } from '../kern/schlafphasen.js';

const SVG = 'http://www.w3.org/2000/svg';
const s = (name, eigenschaften = {}, ...kinder) => {
    const knoten = document.createElementNS(SVG, name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) knoten.setAttribute(schluessel, String(wert));
    knoten.append(...kinder);
    return knoten;
};
const BREITE = 700, LINKS = 170, RECHTS = 30, OBEN = 10, ZEILE = 50, UNTEN = 46, SCHRIFT = 28;

/**
 * @param {{von:number, epochen:Uint8Array}} phasen
 * @param {boolean} vier  Leicht und Tief getrennt zeigen
 * @returns {SVGSVGElement|null}
 */
export function schlafBild(phasen, vier) {
    const { von, epochen } = phasen;
    if (!epochen.length) return null;
    const zeilen = vier ? ['wach', 'rem', 'leicht', 'tief'] : ['wach', 'rem', 'nrem'];
    const zeileVon = (i) => { const st = STUFEN[i]; return zeilen.indexOf(vier || (st !== 'leicht' && st !== 'tief') ? st : 'nrem'); };
    const hoehe = OBEN + zeilen.length * ZEILE + UNTEN, breit = BREITE - LINKS - RECHTS;
    const x = (e) => LINKS + (e / epochen.length) * breit, y = (z) => OBEN + z * ZEILE + ZEILE / 2;
    const teile = [];
    zeilen.forEach((name, z) => {
        teile.push(s('line', { x1: LINKS, x2: BREITE - RECHTS, y1: y(z), y2: y(z), style: 'stroke:var(--raster);stroke-width:1.5' }));
        teile.push(s('text', { x: LINKS - 12, y: y(z) + 9, 'text-anchor': 'end', style: `fill:var(--tinte-2);font-size:${SCHRIFT}px` }, t('schlaf.stufe.' + name)));
    });
    // Stufenlinie: je Lauf gleicher Stufe ein waagrechtes Stück, dazwischen senkrecht; Lücken (255) unterbrechen
    let d = '', offen = false;
    for (let e = 0; e < epochen.length; e++) {
        if (epochen[e] === 255) { offen = false; continue; }
        const z = zeileVon(epochen[e]);
        d += offen ? `L${x(e).toFixed(1)},${y(z)}` : `M${x(e).toFixed(1)},${y(z)}`;
        d += `L${x(e + 1).toFixed(1)},${y(z)}`;
        offen = true;
    }
    teile.push(s('path', { d, fill: 'none', style: 'stroke:var(--spur);stroke-width:4;stroke-linejoin:round' }));
    // Uhrzeiten unten: volle Stunden als Linie, beschriftet höchstens etwa fünf (sonst stoßen sie aneinander)
    const bis = von + epochen.length * EPOCHE_S * 1000, schritt = Math.max(1, Math.ceil((bis - von) / 3600_000 / 5));
    for (let h = Math.ceil(von / 3600_000) * 3600_000; h <= bis; h += 3600_000) {
        const xx = LINKS + ((h - von) / (bis - von)) * breit;
        teile.push(s('line', { x1: xx, x2: xx, y1: OBEN, y2: hoehe - UNTEN, style: 'stroke:var(--raster);stroke-width:1' }));
        if (new Date(h).getHours() % schritt === 0) teile.push(s('text', { x: xx, y: hoehe - 10, 'text-anchor': 'middle', style: `fill:var(--tinte-2);font-size:${SCHRIFT}px` }, uhrzeit(h)));
    }
    return s('svg', { class: 'schlaf-bild', viewBox: `0 0 ${BREITE} ${hoehe}`, role: 'img', 'aria-label': t('schlaf.phasen.bild') }, ...teile);
}
