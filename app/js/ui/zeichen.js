// Kleine Zeichnungen der Oberfläche (SVG): das Zeichen im Kopf, die Symbole der Fußleiste, der Pfeil der Listen und die
// gezeichnete Herzspur der Startseite. Reine Zier – für Vorlese-Programme ausgeblendet.
const SVG = 'http://www.w3.org/2000/svg';
function s(name, eigenschaften = {}, ...kinder) {
    const knoten = document.createElementNS(SVG, name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) knoten.setAttribute(schluessel, String(wert));
    knoten.append(...kinder);
    return knoten;
}
const strich = (d, mehr = {}) => s('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...mehr });
const bild = (klasse, breite, hoehe, ...kinder) => s('svg', { class: klasse, viewBox: `0 0 ${breite} ${hoehe}`, width: breite, height: hoehe, 'aria-hidden': 'true', focusable: 'false' }, ...kinder);

/** Das Zeichen neben dem Namen: ein Herzschlag als Strich. */
export const zeichenSpur = () => bild('zeichen-spur', 28, 16, strich('M1 10h6l2-2 2 2h2l2 4 3-13 3 11 1-2h5', { 'stroke-width': 2 }));

const SYMBOLE = {
    messen: () => [strich('M2 13h5l2.5-7 4 13 2.5-6h6')],
    verlauf: () => [strich('M5 5v3M19 5v3M3.5 9.5h17'), s('rect', { x: 3.5, y: 6.5, width: 17, height: 14, rx: 2.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }), strich('M8 14h3M8 17h7')],
    mehr: () => [strich('M4 8h8M17 8h3M4 16h3M12 16h8'), s('circle', { cx: 14.5, cy: 8, r: 2.4, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }), s('circle', { cx: 9.5, cy: 16, r: 2.4, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 })],
};
/** Symbol der Fußleiste: 'messen' | 'verlauf' | 'mehr'. */
export const symbol = (name) => bild('symbol', 24, 24, ...(SYMBOLE[name]?.() ?? []));

/** Der Pfeil am Ende einer Zeile, die irgendwohin führt. */
export const pfeil = () => bild('pfeil', 10, 16, strich('M2 2l6 6-6 6', { 'stroke-width': 2 }));

/** Die Herzspur der Startseite: ein Papierstreifen mit Raster, auf den sich einmal eine Spur zeichnet. */
export function herzspurBild() {
    const schlag = 'l12 0q5-9 10 0l7 0 3 6 6-46 6 56 3-16 9 0q9-15 18 0l16 0';      // ein Schlag: kleine Welle, Zacke, breite Welle
    return s('svg', { class: 'herzspur-bild', viewBox: '0 0 600 112', preserveAspectRatio: 'xMinYMid slice', 'aria-hidden': 'true', focusable: 'false' },
        s('defs', {},
            s('pattern', { id: 'hs-fein', width: 8, height: 8, patternUnits: 'userSpaceOnUse' }, s('path', { d: 'M8 0H0V8', class: 'herzspur-fein' })),
            s('pattern', { id: 'hs-grob', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, s('rect', { width: 40, height: 40, fill: 'url(#hs-fein)' }), s('path', { d: 'M40 0H0V40', class: 'herzspur-grob' }))),
        s('rect', { width: 600, height: 112, fill: 'url(#hs-grob)' }),
        s('path', { d: 'M0 66l18 0' + schlag.repeat(6), class: 'herzspur-linie', pathLength: 1 }));
}

// Vorschau der Stile: Papier, Raster und Spur in den Farben der hellen Fassung (dieselben wie in tools/stile.py; „papier“ aus app.css).
const STIL_FARBEN = {
    papier: ['#EEF3EE', '#C3D3C7', '#5743C9', '#14211C'], koralle: ['#FFF3EF', '#EDC4B8', '#D0244A', '#B81E3D'], meer: ['#EFF5FB', '#B7CDE2', '#0A6FB8', '#0A5A9C'],
    flieder: ['#F5F0FB', '#CDBDE5', '#A8248F', '#7429AE'], zitrone: ['#FFF8D6', '#DFC96E', '#0B50CF', '#0B46B5'], monitor: ['#000000', '#1E3827', '#39FF6A', '#39FF6A'],
};
/** Kleine Vorschau eines Stils für die Auswahl: Papier mit Raster, Spur und einem Balken in der Knopffarbe. */
export function stilBild(name) {
    const [papier, raster, spur, knopf] = STIL_FARBEN[name] ?? STIL_FARBEN.papier;
    return s('svg', { class: 'stil-bild', viewBox: '0 0 100 54', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
        s('rect', { width: 100, height: 54, fill: papier }),
        s('path', { d: 'M0 13.5H100M0 27H100M0 40.5H100M25 0V54M50 0V54M75 0V54', stroke: raster, 'stroke-width': 1, fill: 'none', 'vector-effect': 'non-scaling-stroke' }),
        s('path', { d: 'M0 30h22l4-4 4 4h6l3 5 5-28 5 34 3-11h8q5-8 10 0h30', stroke: spur, 'stroke-width': 2.4, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }),
        s('rect', { x: 62, y: 42, width: 32, height: 7, rx: 3.5, fill: knopf }));
}

