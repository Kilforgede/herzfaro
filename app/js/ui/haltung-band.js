// Band „Haltung laut Lagesensor“ unter einer Kurve (ui/spur.js): liegend als dicke, aufrecht als dünne Linie, auf derselben Zeitachse.
import { el } from './dom.js';
import { t, uhrzeit } from '../texte/index.js';

// Band „Haltung laut Lagesensor“ auf derselben Zeitachse wie eine Kurve darüber (Rand links wie die Kurve: 36 px) – unter der
// Kurve an einer Marke und unter jeder Stunden-Zeile. Abschnitte werden auf von…bis zugeschnitten; ohne Abschnitt: null.
export function haltungBand(abschnitte, von, bis, randLinks = 36) {
    const drin = abschnitte.filter((h) => h.bis > von && h.von < bis).map((h) => ({ von: Math.max(h.von, von), bis: Math.min(h.bis, bis), haltung: h.haltung }));
    if (!drin.length) return null;
    return el('div', { class: 'haltung-band', role: 'img', 'aria-label': drin.map((h) => `${uhrzeit(h.von, true)}–${uhrzeit(h.bis, true)} ${t('lage.' + h.haltung)}`).join(', ') },
        el('span', { class: 'haltung-name klein', style: `width:${randLinks - 2}px`, text: t('bericht.marken.haltung') }),
        el('div', { class: 'haltung-innen', style: `left:${randLinks}px` }, drin.map((h) => el('span', { class: `haltung-stueck ${h.haltung}`,
            style: `left:${(100 * (h.von - von) / (bis - von)).toFixed(2)}%;width:${(100 * (h.bis - h.von) / (bis - von)).toFixed(2)}%`, text: t('lage.' + h.haltung) }))));
}
