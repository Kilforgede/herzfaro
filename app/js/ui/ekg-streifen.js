// EKG-Streifen als Zeichnung (SVG) für den Bericht: Rasterpapier in Millimetern, 25 mm je Sekunde, 10 mm je Millivolt.
// Im Druck in Originalgröße, am Bildschirm auf die Breite verkleinert. Gezeichnet wird das Rohsignal (kern/ekg.js).
import { ekgAusschnitt, streifenMass, ZEILE_MS, MM_JE_S, MM_JE_MV } from '../kern/ekg.js';
import { t } from '../texte/index.js';

const SVG = 'http://www.w3.org/2000/svg';
const RAND_LINKS = 8, UEBER_ZEILE = 0.75, ZEITLEISTE = 2.6;   // Zeitleiste über jeder Zeile: jede Sekunde mit Uhrzeit (Nutzer 08.12.2026)      // die Uhrzeit steht im Rand vor der Zeile – so geht zwischen den Zeilen kein Papier verloren
let zaehler = 0;

function s(name, eigenschaften = {}, ...kinder) {
    const knoten = document.createElementNS(SVG, name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) knoten.setAttribute(schluessel, String(wert));
    knoten.append(...kinder);
    return knoten;
}
const mm = (w) => Math.round(w * 100) / 100;

// Striche und Uhrzeiten der vollen Sekunden einer Zeile (beginn…ende), oberhalb des Papiers.
function sekunden(beginn, ende, zeitText, mmJeS) {
    const aus = [];
    for (let t = Math.ceil(beginn / 1000) * 1000; t <= ende; t += 1000) {
        const x = mm(((t - beginn) / 1000) * mmJeS);
        aus.push(s('path', { d: `M${x} ${ZEITLEISTE - 0.7}V${ZEITLEISTE}`, class: 'ekg-sekunde' }));
        if (t + 300 < ende || t === beginn) { const z = s('text', { x: mm(x + 0.3), y: ZEITLEISTE - 0.6, class: 'ekg-sekunde-text' }); z.textContent = zeitText(t); aus.push(z); }
    }
    return aus;
}

// Marken des Nutzers in einer Zeile: senkrechte Linie über das Papier, oben die Nummer.
function markenIn(marken, beginn, ende, mmJeS, hoehe, rechts = Infinity) {
    return marken.filter((m) => m.t >= beginn && m.t < ende).flatMap((m) => {
        const x = mm(((m.t - beginn) / 1000) * mmJeS), w = 1.6 + 1.1 * String(m.nr).length, fx = Math.min(x + 0.15, rechts - w);      // Feld bleibt im Bild
        const nr = s('text', { x: mm(fx + w / 2), y: 2.05, 'text-anchor': 'middle', class: 'ekg-marke-nr' });
        nr.textContent = String(m.nr);
        return [s('path', { d: `M${x} 0V${mm(hoehe)}`, class: 'ekg-marke' }), s('rect', { x: mm(fx), y: 0.25, width: mm(w), height: 2.4, rx: 1.2, class: 'ekg-marke-feld' }), nr];
    });
}

/**
 * Jede Zeile ist ein eigenes Bild: so kann ein Streifen im Druck über den Seitenrand weiterlaufen, statt ganz auf die nächste
 * Seite zu rutschen.
 * @param {Array} bloecke  EKG-Blöcke der Aufzeichnung (entpackeEkg)
 * @param {{name:string, zeitText:(ms:number)=>string, zeileMs?:number}} o  name = Beschreibung für Vorlese-Programme;
 *        zeileMs = Zeit je Zeile (6 s passen auf ein Blatt im Hochformat, 10 s im Querformat);
 *        eichzacke = false: auch die erste Zeile trägt ihre Uhrzeit statt der Eichzacke (Fortsetzung nach einer Lücke im Betrachter);
 *        marken = [{t, nr}]: Marken des Nutzers als senkrechte Linie mit Nummer in der Zeile
 * @returns {SVGElement[]|null}  die Zeilen von oben nach unten; null, wenn im Ausschnitt kein Signal liegt
 */
export function ekgStreifen(bloecke, von, bis, { name, zeitText, zeileMs = ZEILE_MS, mmJeS = MM_JE_S, mmJeMv = MM_JE_MV, eichzacke = true, marken = [] }) {
    const a = ekgAusschnitt(bloecke, von, bis);
    if (!(a.anteil > 0)) return null;
    const zeilen = Math.ceil((bis - von) / zeileMs - 0.001), jeZeile = Math.round(zeileMs / a.schrittMs);
    if (!(jeZeile >= 1) || !(zeilen >= 1 && zeilen <= 2000)) return null;
    const mass = streifenMass(a.werte, jeZeile), hoehe = mass.hoeheMv * mmJeMv;
    const zeileBreite = (zeileMs / 1000) * mmJeS, breite = RAND_LINKS + zeileBreite + 1, gesamt = hoehe + ZEITLEISTE + UEBER_ZEILE;
    const bilder = [];
    for (let z = 0; z < zeilen; z++) {
        const fein = `ekg-fein-${++zaehler}`, grob = `ekg-grob-${zaehler}`, i0 = z * jeZeile, i1 = Math.min(a.werte.length, i0 + jeZeile);
        const mitte = mass.mitten[z] ?? 0, beginn = zeitText(von + z * zeileMs);
        let weg = '', offen = false, da = 0, rand = 0;
        for (let i = i0; i < i1; i++) {
            const w = a.werte[i];
            if (Number.isNaN(w)) { offen = false; continue; }
            const roh = ((mass.obenUv - (w - mitte)) / 1000) * mmJeMv, x = mm(((i - i0) * a.schrittMs / 1000) * mmJeS), y = mm(Math.max(0, Math.min(hoehe, roh)));
            da++; if (roh < 0 || roh > hoehe) rand++;
            weg += `${offen ? 'L' : 'M'}${x} ${y}`; offen = true;
        }
        // Liegt das Signal einer Zeile großteils außerhalb des gezeigten Bereichs (z. B. kurz nach dem Anlegen, solange der Gurt
        // einschwingt), sähe man nur eine Linie am Rand – das wird dazugeschrieben (technischer Hinweis, keine Deutung).
        const ausserhalb = da > 0 && rand / da > 0.3;
        // Die Uhrzeit steht im Rand vor der Zeile (nicht im Signal); die erste Zeile trägt dort die Eichzacke, ihre Zeit nennt die Überschrift.
        const zeit = s('text', { x: 0.2, y: mm(ZEITLEISTE + hoehe / 2 + 0.7), class: 'ekg-zeit', textLength: RAND_LINKS - 0.9, lengthAdjust: 'spacingAndGlyphs' });
        zeit.textContent = beginn;
        const bild = s('svg', { viewBox: `0 0 ${breite} ${mm(gesamt)}`, class: 'ekg-streifen', role: 'img', 'aria-label': `${name} – ${beginn}`, style: `--breite-mm:${breite}mm;--breite-px:${Math.round(breite * 3.4)}px` },
            s('defs', {},
                s('pattern', { id: fein, width: 1, height: 1, patternUnits: 'userSpaceOnUse' }, s('path', { d: 'M1 0H0V1', class: 'ekg-linie-fein' })),
                s('pattern', { id: grob, width: 5, height: 5, patternUnits: 'userSpaceOnUse' },
                    s('rect', { width: 5, height: 5, fill: `url(#${fein})` }), s('path', { d: 'M5 0H0V5', class: 'ekg-linie-grob' }))),
            // Zeitleiste: an jeder vollen Sekunde ein Strich und die Uhrzeit – so lässt sich jeder Schlag auf die Sekunde zuordnen.
            s('g', { transform: `translate(${RAND_LINKS} 0)` }, ...sekunden(von + z * zeileMs, Math.min(bis, von + (z + 1) * zeileMs), zeitText, mmJeS)),
            s('g', { transform: `translate(${RAND_LINKS} ${ZEITLEISTE})` },
                s('rect', { width: zeileBreite, height: hoehe, fill: `url(#${grob})`, class: 'ekg-papier' }),
                s('path', { d: weg || 'M0 0', class: 'ekg-spur' }),
                ausserhalb ? s('text', { x: 2, y: mm(Math.min(hoehe - 1, 4)), class: 'ekg-zeit' }, t('ekg.ausserhalb')) : '',
                ...markenIn(marken, von + z * zeileMs, von + (z + 1) * zeileMs, mmJeS, hoehe, zeileBreite + 1)));
        if (z > 0 || !eichzacke) bild.append(zeit);
        // Eichzacke vor der ersten Zeile: 1 mV hoch, 0,2 s breit (im üblichen Maßstab 10 mm × 5 mm).
        if (z === 0 && eichzacke) bild.append(s('path', { d: `M0.5 ${mm(ZEITLEISTE + hoehe)}h1v-${mmJeMv}h${mm(0.2 * mmJeS)}v${mmJeMv}h1`, class: 'ekg-eich' }));
        bilder.push(bild);
    }
    return bilder;
}
