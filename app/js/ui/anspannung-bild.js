// Bild „Verlauf über Tage“ zur Anzeige „Anspannung“ (kern/anspannung.js: tagesVerlauf): je Tag ein Punkt (Mittel der Ruhe-Werte),
// eine Linie für das Mittel über 7 Tage und als Fläche der eigene übliche Bereich. Achse in Millisekunden RMSSD, logarithmisch geteilt,
// weil der Bereich mit ln(RMSSD) gerechnet ist. Keine Farbe für „gut“ oder „schlecht“ – oberhalb ist eine Abweichung wie unterhalb.
import { t, zahl, sprache } from '../texte/index.js';

const SVG = 'http://www.w3.org/2000/svg';
const s = (name, eigenschaften = {}, ...kinder) => {
    const knoten = document.createElementNS(SVG, name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) knoten.setAttribute(schluessel, String(wert));
    knoten.append(...kinder);
    return knoten;
};
const BREITE = 700, HOEHE = 300, LINKS = 62, RECHTS = 12, OBEN = 14, UNTEN = 44;
const STUFEN = [5, 10, 15, 20, 30, 40, 50, 70, 100, 150, 200, 300];

/** @param {{tage:Array, bereich:object|null}} verlauf  aus tagesVerlauf  @returns {SVGSVGElement|null}  null ohne Bereich oder mit weniger als 2 Tagen */
export function anspannungBild(verlauf) {
    const { tage, bereich } = verlauf, werte = tage.flatMap((x) => [x.ln, x.sieben]).filter((w) => w !== null);
    if (!bereich || tage.filter((x) => x.ln !== null).length < 2) return null;
    let unten = Math.min(bereich.unten, ...werte) - 0.15, oben = Math.max(bereich.oben, ...werte) + 0.15;
    if (oben - unten < 0.8) { const m = (oben + unten) / 2; unten = m - 0.4; oben = m + 0.4; }
    const flaeche = HOEHE - OBEN - UNTEN, y = (ln) => OBEN + (oben - ln) / (oben - unten) * flaeche;
    const schritt = (BREITE - LINKS - RECHTS) / tage.length, x = (i) => LINKS + (i + 0.5) * schritt;

    const raster = STUFEN.filter((ms) => Math.log(ms) > unten && Math.log(ms) < oben).flatMap((ms) => [
        s('line', { x1: LINKS, x2: BREITE - RECHTS, y1: y(Math.log(ms)), y2: y(Math.log(ms)), style: 'stroke:var(--raster);stroke-width:1' }),
        s('text', { x: LINKS - 8, y: y(Math.log(ms)) + 8, 'text-anchor': 'end', style: 'fill:var(--tinte-2);font-size:24px' }, zahl(ms)),
    ]);
    const band = s('rect', { x: LINKS, width: BREITE - LINKS - RECHTS, y: y(bereich.oben), height: y(bereich.unten) - y(bereich.oben), style: 'fill:var(--spur);fill-opacity:0.2' });
    const tagText = new Intl.DateTimeFormat(sprache(), { day: 'numeric', month: 'numeric' }), jeder = Math.max(1, Math.ceil(tage.length / 5));
    const achse = tage.flatMap((tg, i) => ((tage.length - 1 - i) % jeder === 0
        ? [s('text', { x: x(i), y: HOEHE - 6, 'text-anchor': 'middle', style: 'fill:var(--tinte-2);font-size:24px' }, tagText.format(tg.mittag))] : []));
    // Linie des 7-Tage-Mittels, unterbrochen, wo es keins gibt.
    const linien = [];
    let zug = [];
    tage.forEach((tg, i) => { if (tg.sieben === null) { if (zug.length) linien.push(zug); zug = []; } else zug.push(`${x(i).toFixed(1)},${y(tg.sieben).toFixed(1)}`); });
    if (zug.length) linien.push(zug);
    const linie = linien.map((z) => (z.length > 1 ? s('polyline', { points: z.join(' '), style: 'fill:none;stroke:var(--spur);stroke-width:4;stroke-linejoin:round;stroke-linecap:round' })
        : s('circle', { cx: z[0].split(',')[0], cy: z[0].split(',')[1], r: 3, style: 'fill:var(--spur)' })));
    const punkte = tage.flatMap((tg, i) => (tg.ln === null ? [] : [s('circle', { cx: x(i), cy: y(tg.ln), r: 7, style: 'fill:var(--papier);stroke:var(--tinte);stroke-width:2' },
        s('title', {}, t('anspannung.verlauf.punkt', { tag: tagText.format(tg.mittag), ms: zahl(Math.round(Math.exp(tg.ln))) })))]));
    return s('svg', { class: 'tage-bild', viewBox: `0 0 ${BREITE} ${HOEHE}`, role: 'img', 'aria-label': t('anspannung.verlauf.name') },
        band, ...raster, s('line', { x1: LINKS, x2: BREITE - RECHTS, y1: HOEHE - UNTEN, y2: HOEHE - UNTEN, style: 'stroke:var(--raster);stroke-width:1' }), ...achse, ...linie, ...punkte);
}
