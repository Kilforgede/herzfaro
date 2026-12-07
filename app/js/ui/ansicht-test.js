// Ansicht „Geführte Messung: Liegen und Stehen“. Vorbereitung (Hinweise, Umstände), dann drei ruhige Bildschirme:
// liegen → aufstehen → stehen. Große Zahl für die Restzeit, eine Hauptaktion je Bildschirm, Abbrechen immer erreichbar.
// Ausgewertet wird erst danach (Einzelansicht, Messprotokoll) – hier steht nichts als Zeit, Puls und was zu tun ist.
import { el, setzeText } from './dom.js';
import { t, zahl, uhrDauer } from '../texte/index.js';
import { app, PULS_FRISCH_MS } from '../app.js';
import { STEHEN_MS, BLUTDRUCK_NACH_MIN } from '../kern/stehtest.js';
import { blattMarke, blattBlutdruck } from './blatt.js';
import { sekundenTakt } from './takt.js';
import { zeigeRuhebild } from './ruhebild.js';

const rest = (ms) => Math.max(0, Math.ceil(ms / 1000) * 1000);      // Restzeit auf ganze Sekunden aufgerundet: zählt von 5:00 bis 0:00
const UMSTAENDE = ['nuechtern', 'koffein', 'nikotin', 'getrunken', 'kompression', 'medikamente', 'krank', 'schlaf'];

export function ansichtTest() { return app.test ? lauf() : vorbereitung(); }

function vorbereitung() {
    if (!app.verbunden) {
        return { knoten: [
            el('section', { class: 'block' }, el('h1', { class: 'titel', text: t('test.titel') }), el('p', { class: 'lauf leise', style: 'margin-top:12px', text: t('test.ohneGurt') })),
            el('section', { class: 'block' }, el('button', { class: 'knopf', type: 'button', text: t('test.zurueck'), beiClick: () => app.zeige('messen') })),
        ] };
    }
    const wahl = { variante: 'frei', liegenMin: 5, umstaende: new Set() };
    const gruppe = (name, eintraege, feld) => {
        const kasten = el('div', { class: 'wahl', role: 'group', 'aria-label': name });
        const zeichne = () => kasten.replaceChildren(...eintraege.map(([wert, text]) => el('button', { type: 'button', text, 'aria-pressed': String(wahl[feld] === wert), beiClick: () => { wahl[feld] = wert; zeichne(); } })));
        zeichne();
        return kasten;
    };
    const umstaende = el('div', { class: 'chips' }, UMSTAENDE.map((u) => {
        const chip = el('button', { class: 'chip', type: 'button', text: t('test.umstand.' + u), 'aria-pressed': 'false' });
        chip.addEventListener('click', () => { if (wahl.umstaende.has(u)) wahl.umstaende.delete(u); else wahl.umstaende.add(u); chip.setAttribute('aria-pressed', String(wahl.umstaende.has(u))); });
        return chip;
    }));
    return { knoten: [
        el('section', { class: 'block' },
            el('button', { class: 'textknopf', type: 'button', text: t('test.zurueck'), beiClick: () => app.zeige('messen') }),
            el('h1', { class: 'titel', text: t('test.titel') }),
            el('p', { class: 'lauf', style: 'margin-top:12px', text: t('test.was') })),
        el('section', { class: 'block' },
            el('h2', { class: 'unter', style: 'margin-bottom:8px', text: t('test.sicher.titel') }),
            el('ul', { class: 'punkte' }, [1, 2, 3, 4].map((n) => el('li', { text: t('test.sicher.' + n) })))),
        el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('test.variante') }),
            gruppe(t('test.variante'), [['frei', t('test.variante.frei')], ['angelehnt', t('test.variante.angelehnt')]], 'variante')),
        el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('test.liegezeit') }),
            gruppe(t('test.liegezeit'), [[5, t('test.liegezeit.5')], [10, t('test.liegezeit.10')]], 'liegenMin')),
        el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('test.umstaende') }), umstaende),
        el('section', { class: 'block' },
            el('h2', { class: 'unter', style: 'margin-bottom:8px', text: t('test.signal.titel') }),
            el('p', { class: 'lauf leise', style: 'margin-bottom:12px', text: t('test.signal.text') }),
            el('button', { class: 'knopf still', type: 'button', text: t('test.signal.probieren'), beiClick: () => app.probiereSignal() })),
        el('section', { class: 'block' }, el('button', { class: 'knopf', type: 'button', text: t('test.starten'),
            beiClick: () => app.starteTest({ variante: wahl.variante, liegenSollMs: wahl.liegenMin * 60_000, umstaende: [...wahl.umstaende] }) })),
    ] };
}

function lauf() {
    const test = app.test, phase = test.phase;
    const uhr = el('div', { class: 'zahl', 'aria-live': 'off' });
    const unterUhr = el('div', { class: 'zahl-einheit' });
    const puls = el('span', { class: 'wert' });
    const blutdruckHinweis = el('p', { class: 'lauf', role: 'status', hidden: true, text: t('test.blutdruck.jetzt') });
    const blutdruckWerte = el('p', { class: 'leise klein', hidden: true });

    const werte = () => {
        if (app.test !== test) return;
        const jetzt = Date.now();
        const frisch = app.letzterPuls && jetzt - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(puls, frisch ? zahl(app.letzterPuls.w) : '–');
        if (phase === 'liegen') {
            setzeText(uhr, uhrDauer(rest(test.liegenSollMs - (jetzt - test.liegenAb))));
        } else if (phase === 'stehen') {
            const seit = jetzt - test.stehenAb;
            setzeText(uhr, uhrDauer(rest(STEHEN_MS - seit)));
            setzeText(unterUhr, t('test.stehen.minute', { n: zahl(Math.min(10, Math.floor(seit / 60_000) + 1)) }));
            // Eine Minute lang an den Blutdruck erinnern, jeweils nach 1 und 3 Minuten – solange noch keiner für diesen Zeitpunkt eingetragen ist.
            blutdruckHinweis.hidden = !BLUTDRUCK_NACH_MIN.some((m) => seit >= m * 60_000 && seit < (m + 1) * 60_000 && !test.blutdruck.some((b) => b.t >= test.stehenAb + m * 60_000));
        }
        blutdruckWerte.hidden = !test.blutdruck.length;
        if (test.blutdruck.length) setzeText(blutdruckWerte, t('protokoll.blutdruck') + ': ' + test.blutdruck.map((b) => `${zahl(b.sys)}/${zahl(b.dia)}`).join(', '));
    };

    const kopf = { liegen: ['test.liegen.titel', 'test.liegen.text'], aufstehen: ['test.aufstehen.titel', 'test.aufstehen.text'], stehen: ['test.stehen.titel', 'test.stehen.text'] }[phase];
    if (phase === 'liegen') setzeText(unterUhr, t('test.liegen.rest'));
    // Die Uhr zählt im eigenen, gleichmäßigen Takt – nicht erst, wenn der Gurt den nächsten Wert schickt.
    const stoppe = phase === 'liegen' ? sekundenTakt(test.liegenAb, werte) : phase === 'stehen' ? sekundenTakt(test.stehenAb, werte) : () => {};
    return {
        werte, entferne: stoppe,
        knoten: [
            // Mit dem Übungs-Sensor auch hier sagen, dass die Werte nicht echt sind (wie in der Messansicht).
            app.quelle?.art === 'uebung' && el('div', { class: 'block live-marke', style: 'margin-bottom:10px' }, el('span', { class: 'uebung-marke', text: t('uebung.marke') })),
            el('section', { class: 'block' }, el('h1', { class: 'titel', text: t(kopf[0]) }), el('p', { class: 'lauf leise', style: 'margin-top:8px', text: t(kopf[1]) })),
            phase !== 'aufstehen' && el('div', { class: 'zahlzeile', style: 'margin-top:18px' }, uhr, unterUhr),
            phase === 'aufstehen' && el('section', { class: 'block' }, el('button', { class: 'knopf riesig', type: 'button', text: t('test.ichStehe'), beiClick: () => app.testIchStehe() })),
            phase === 'stehen' && el('section', { class: 'block' }, blutdruckHinweis),
            el('section', { class: 'block' },
                el('ul', { class: 'zeilen' }, el('li', {}, el('span', { class: 'was', text: t('live.einheit') }), puls)),
                blutdruckWerte),
            el('section', { class: 'block knopfreihe' },
                phase === 'stehen' && el('button', { class: 'knopf', type: 'button', text: t('test.abbrechen'), beiClick: () => app.beendeTest({ abgebrochen: true }) }),
                el('button', { class: 'knopf still', type: 'button', text: t('test.blutdruck'), beiClick: blattBlutdruck }),
                phase === 'stehen' && el('button', { class: 'knopf still', type: 'button', text: t('test.beschwerde'), beiClick: blattMarke }),
                phase === 'liegen' && el('button', { class: 'knopf still', type: 'button', text: t('ruhebild.knopf'), beiClick: zeigeRuhebild }),
                phase !== 'stehen' && el('button', { class: 'textknopf', type: 'button', text: t('test.abbrechenLiegen'), beiClick: () => app.beendeTest({ abgebrochen: true }) })),
        ],
    };
}
