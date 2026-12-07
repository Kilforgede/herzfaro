// Bild „Puls je Tag“ für den Bericht über einen Zeitraum: je Kalendertag ein Strich vom niedrigsten zum höchsten Puls, ein
// Querstrich am mittleren Puls (Mittel der Aufzeichnungen, gewichtet mit ihrer Dauer – kern/tage.js). Tage ohne Aufzeichnung
// bleiben leer. Raster wie auf dem Papier der App: waagrecht alle 10 Schläge je Minute (dünn alle 5). Keine Grenzlinie, keine
// Farbe für „hoch“ oder „niedrig“ – das Bild zeigt Messwerte, es wertet nicht (AGENTS.md).
// Als SVG, damit es im Druck und im PDF scharf bleibt; Farben kommen aus den Variablen der App (im Druck schwarz auf weiß).
import { t, zahl, sprache } from '../texte/index.js';

const SVG = 'http://www.w3.org/2000/svg';
const s = (name, eigenschaften = {}, ...kinder) => {
    const knoten = document.createElementNS(SVG, name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) knoten.setAttribute(schluessel, String(wert));
    knoten.append(...kinder);
    return knoten;
};

const BREITE = 700, HOEHE = 250, LINKS = 46, RECHTS = 10, OBEN = 12, UNTEN = 36;

/**
 * @param {Array<{tag:string, mittag:number, pulsMin:number|null, pulsMax:number|null, pulsMittel:number|null}>} saeulen  (tagesSaeulen)
 * @returns {SVGSVGElement|null}  null, wenn weniger als zwei Tage Werte haben
 */
export function pulsJeTagBild(saeulen) {
    const mitWert = saeulen.filter((x) => x.pulsMin !== null && x.pulsMax !== null);
    if (mitWert.length < 2) return null;
    let unten = Math.floor((Math.min(...mitWert.map((x) => x.pulsMin)) - 5) / 10) * 10;
    let oben = Math.ceil((Math.max(...mitWert.map((x) => x.pulsMax)) + 5) / 10) * 10;
    if (oben - unten < 40) { const mitte = (oben + unten) / 2; unten = Math.floor((mitte - 20) / 10) * 10; oben = unten + 40; }
    const flaeche = HOEHE - OBEN - UNTEN, y = (w) => OBEN + (oben - w) / (oben - unten) * flaeche;
    const schritt = (BREITE - LINKS - RECHTS) / saeulen.length, x = (i) => LINKS + (i + 0.5) * schritt;
    const dicke = Math.max(2, Math.min(10, schritt * 0.45));

    const raster = [];
    for (let w = unten; w <= oben; w += 5) {
        const kraeftig = w % 10 === 0;
        raster.push(s('line', { x1: LINKS, x2: BREITE - RECHTS, y1: y(w), y2: y(w), style: `stroke:var(${kraeftig ? '--raster' : '--raster-fein'});stroke-width:1` }));
        if (kraeftig) raster.push(s('text', { x: LINKS - 8, y: y(w) + 6, 'text-anchor': 'end', style: 'fill:var(--tinte-2);font-size:17px' }, zahl(w)));
    }
    const jeder = Math.max(1, Math.ceil(saeulen.length / 7));
    const tagText = new Intl.DateTimeFormat(sprache(), { day: 'numeric', month: 'numeric' });
    const achse = saeulen.flatMap((sa, i) => [
        s('line', { x1: x(i), x2: x(i), y1: HOEHE - UNTEN, y2: HOEHE - UNTEN + 5, style: 'stroke:var(--raster);stroke-width:1' }),
        (saeulen.length - 1 - i) % jeder === 0 && s('text', { x: x(i), y: HOEHE - 8, 'text-anchor': 'middle', style: 'fill:var(--tinte-2);font-size:17px' }, tagText.format(sa.mittag)),
    ].filter(Boolean));
    const striche = saeulen.flatMap((sa, i) => {
        if (sa.pulsMin === null || sa.pulsMax === null) return [];
        const titel = s('title', {}, t('zeitraum.bild.tag', { tag: tagText.format(sa.mittag), von: zahl(sa.pulsMin), bis: zahl(sa.pulsMax), mittel: sa.pulsMittel === null ? '–' : zahl(sa.pulsMittel) }));
        const kinder = [titel, s('line', { x1: x(i), x2: x(i), y1: y(sa.pulsMax), y2: y(sa.pulsMin), style: `stroke:var(--spur);stroke-width:${dicke};stroke-linecap:round` })];
        if (sa.pulsMittel !== null) kinder.push(s('line', { x1: x(i) - dicke * 1.3, x2: x(i) + dicke * 1.3, y1: y(sa.pulsMittel), y2: y(sa.pulsMittel), style: 'stroke:var(--tinte);stroke-width:3;stroke-linecap:round' }));
        return [s('g', {}, ...kinder)];
    });
    return s('svg', { class: 'tage-bild', viewBox: `0 0 ${BREITE} ${HOEHE}`, role: 'img', 'aria-label': t('zeitraum.bild.name', { n: zahl(mitWert.length) }) },
        s('line', { x1: LINKS, x2: BREITE - RECHTS, y1: HOEHE - UNTEN, y2: HOEHE - UNTEN, style: 'stroke:var(--raster);stroke-width:1' }),
        ...raster, ...achse, ...striche);
}
