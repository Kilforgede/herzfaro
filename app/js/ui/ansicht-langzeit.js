// Ansicht „Langzeit-Aufzeichnung“: Vorbereitung einer Aufzeichnung über 24 oder 48 Stunden. Sie ist eine gewöhnliche Aufzeichnung
// mit Ziel-Dauer (Kopf-Feld `langzeit`); der Bericht bekommt dadurch „Puls je Stunde“ und die Streifen an den Marken.
// Wozu: Bei Beschwerden, die täglich auftreten, zeichnen Ärzte 24–48 Stunden auf; am wichtigsten ist dabei das Tagebuch –
// was wurde wann gespürt (wissenschaft.md, Abschnitt 7: Konsens ISHNE-HRS 2017). Die App wertet nichts.
import { el } from './dom.js';
import { t, zahl } from '../texte/index.js';
import { app } from '../app.js';
import { inAndroidApp, akkuFrei, oeffneAkku } from '../geraet/android-bruecke.js';

let stunden = 24;
export function ansichtLangzeit() {
    const q = app.quelle, punkt = (schluessel, werte) => el('li', { text: t(schluessel, werte) });
    const wahl = el('div', { class: 'wahl', role: 'group', 'aria-label': t('langzeit.dauer') }, [24, 48].map((h) =>
        el('button', { type: 'button', text: t('langzeit.stunden', { n: zahl(h) }), 'aria-pressed': String(h === stunden), beiClick: (e) => { stunden = h; for (const k of wahl.children) k.setAttribute('aria-pressed', String(k === e.currentTarget)); } })));
    const zusatz = (name) => (q?.faehigkeiten?.[name] === 'laeuft' ? t('langzeit.zusatz.ja') : t('langzeit.zusatz.nein'));
    return { knoten: [
        el('section', { class: 'block' },
            el('button', { class: 'textknopf', type: 'button', text: t('langzeit.zurueck'), beiClick: () => app.zeige('messen') }),
            el('h1', { class: 'titel', style: 'margin-top:6px', text: t('langzeit.titel') }),
            el('p', { class: 'lauf', style: 'margin-top:12px', text: t('langzeit.text') })),
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('langzeit.vorher') }),
            el('ul', { class: 'punkte' }, punkt('langzeit.gurt'), punkt(inAndroidApp ? 'langzeit.handy.app' : 'langzeit.handy'),
                punkt(inAndroidApp ? 'langzeit.bildschirm.app' : 'langzeit.bildschirm'), punkt('langzeit.reichweite')),
            // In der App: Manche Handys beenden trotz Benachrichtigung, solange die Akku-Optimierung für die App an ist.
            akkuFrei() === false && el('div', { style: 'margin-top:12px' },
                el('p', { class: 'lauf leise klein', text: t('langzeit.akku.text') }),
                el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('langzeit.akku.knopf'), beiClick: () => oeffneAkku() }))),
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('langzeit.tagebuch') }),
            el('ul', { class: 'punkte' }, punkt('langzeit.marken'), punkt('langzeit.nachtragen'), punkt('langzeit.alltag'))),
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('langzeit.aufgezeichnet') }),
            el('ul', { class: 'zeilen' },
                el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.ekg') }), el('span', { class: 'wert', text: zusatz('ekg') })),
                el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.lage') }), el('span', { class: 'wert', text: zusatz('lage') })),
                q?.akku != null && el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.akku') }), el('span', { class: 'wert', text: `${zahl(q.akku)} %` }))),
            el('p', { class: 'leise klein', style: 'margin-top:10px', text: t('langzeit.zusatz.text') })),
        el('section', { class: 'block' }, el('p', { class: 'lauf leise klein', text: t('langzeit.grenzen') })),
        el('section', { class: 'block' },
            el('div', { class: 'feld' }, el('span', { text: t('langzeit.dauer') }), wahl),
            app.zeichnetAuf && el('p', { class: 'leise klein', style: 'margin-top:10px', text: t('langzeit.laeuftSchon') }),
            el('button', { class: 'knopf', type: 'button', style: 'margin-top:14px', text: t(app.zeichnetAuf ? 'langzeit.weiter' : 'langzeit.starten'),
                beiClick: async () => { await app.starteLangzeit(stunden * 3600_000); app.zeige('messen'); } })),
    ] };
}
