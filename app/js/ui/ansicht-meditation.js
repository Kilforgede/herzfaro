// Ansicht „Geführte Meditation“: Auswahl, dann ein ruhiger Bildschirm – der gerade gesprochene Satz, die Restzeit, der Puls.
// Mit Gurt wird die Meditation aufgezeichnet und bekommt danach ein Messprotokoll; ohne Gurt hört man nur zu.
import { el, setzeText } from './dom.js';
import { t, zahl, uhrDauer } from '../texte/index.js';
import { app, PULS_FRISCH_MS } from '../app.js';
import { MEDITATIONEN } from '../kern/meditation.js';
import { sekundenTakt } from './takt.js';
import { zeigeRuhebild } from './ruhebild.js';

export function ansichtMeditation() { return app.meditation ? lauf() : auswahl(); }

function auswahl() {
    return { knoten: [
        el('section', { class: 'block' },
            el('button', { class: 'textknopf', type: 'button', text: t('test.zurueck'), beiClick: () => app.zeige('messen') }),
            el('h1', { class: 'titel', text: t('meditation.titel') }),
            el('p', { class: 'lauf', style: 'margin-top:12px', text: t(app.verbunden ? 'meditation.was' : 'meditation.ohneGurt') })),
        el('section', { class: 'block knopfreihe' }, MEDITATIONEN.map((welche) =>
            el('button', { class: 'knopf', type: 'button', text: t('meditation.' + welche), beiClick: () => app.starteMeditation(welche) }))),
        el('section', { class: 'block' }, el('ul', { class: 'punkte' }, [1, 2, 3].map((n) => el('li', { text: t('meditation.hinweis.' + n) })))),
    ] };
}

function lauf() {
    const m = app.meditation;
    const satz = el('p', { class: 'meditation-satz', 'aria-live': 'off' });
    const uhr = el('span', { class: 'wert' }), puls = el('span', { class: 'wert' });
    const werte = () => {
        if (app.meditation !== m) return;
        const stelle = m.ton.currentTime, teil = m.teile.findLast((x) => x.ab <= stelle + 0.3);
        setzeText(satz, teil?.text ?? '');
        satz.classList.toggle('still', !teil || stelle > teil.bis + 1.5);            // in der Pause steht der Satz blasser da
        setzeText(uhr, uhrDauer(Math.max(0, Math.ceil((m.dauerS || m.ton.duration || 0) - stelle)) * 1000));
        const frisch = app.letzterPuls && Date.now() - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(puls, frisch ? zahl(app.letzterPuls.w) : '–');
    };
    return {
        werte, entferne: sekundenTakt(m.beginn, werte),
        knoten: [
            app.quelle?.art === 'uebung' && el('div', { class: 'block live-marke', style: 'margin-bottom:10px' }, el('span', { class: 'uebung-marke', text: t('uebung.marke') })),
            el('section', { class: 'block' }, el('h1', { class: 'titel', text: m.titel }),
                !m.aufgezeichnet && el('p', { class: 'leise klein', style: 'margin-top:6px', text: t(app.rekorder.kopf?.langzeit ? 'meditation.inLangzeit' : 'meditation.nurHoeren') })),
            el('section', { class: 'block' }, satz),
            el('section', { class: 'block' }, el('ul', { class: 'zeilen' },
                el('li', {}, el('span', { class: 'was', text: t('meditation.rest') }), uhr),
                m.aufgezeichnet && el('li', {}, el('span', { class: 'was', text: t('live.einheit') }), puls))),
            el('section', { class: 'block knopfreihe' },
                el('button', { class: 'knopf still', type: 'button', text: t('ruhebild.knopf'), beiClick: zeigeRuhebild }),
                el('button', { class: 'textknopf', type: 'button', text: t('meditation.beenden'), beiClick: () => app.beendeMeditation() })),
        ],
    };
}
