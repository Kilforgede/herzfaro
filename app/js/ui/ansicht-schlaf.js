// Ansicht „Schlaf aufzeichnen“ (Nutzer 08.12.2026): kurze Vorbereitung vor dem Schlafengehen, dann eine Aufzeichnung über die Nacht
// (app.starteSchlaf – Langzeit mit Kennzeichen `nacht`, Lagesensor an). Der Start-Knopf steht oben – abends müde, ohne Scrollen. Morgens beendet „Aufgewacht“ sie. Ausgewertet wird wie bei jeder
// langen Aufzeichnung: Liegezeit, Puls und Schwankung darin, geschätzte Schlafphasen (bericht.js schlafProtokoll).
import { el } from './dom.js';
import { t, zahl } from '../texte/index.js';
import { app } from '../app.js';
import { inAndroidApp, akkuFrei, oeffneAkku } from '../geraet/android-bruecke.js';

export function ansichtSchlaf() {
    const q = app.quelle, punkt = (schluessel) => el('li', { text: t(schluessel) });
    const zustand = (name) => t(q?.faehigkeiten?.[name] === 'laeuft' ? 'langzeit.zusatz.ja' : q?.faehigkeiten?.[name] === 'moeglich' && name === 'lage' ? 'schlaf.lage.wirdAn' : 'langzeit.zusatz.nein');
    const ohneLage = q?.faehigkeiten?.lage !== 'laeuft' && q?.faehigkeiten?.lage !== 'moeglich';
    return { knoten: [
        el('section', { class: 'block' },
            el('button', { class: 'textknopf', type: 'button', text: t('langzeit.zurueck'), beiClick: () => app.zeige('messen') }),
            el('h1', { class: 'titel', style: 'margin-top:6px', text: t('schlaf.start.titel') }),
            el('p', { class: 'lauf', style: 'margin-top:12px', text: t('schlaf.start.text') })),
        el('section', { class: 'block' },
            app.zeichnetAuf && el('p', { class: 'leise klein', style: 'margin-bottom:12px', text: t('schlaf.start.laeuftSchon') }),
            el('button', { class: 'knopf', type: 'button', text: t('schlaf.start.knopf'), beiClick: async () => { await app.starteSchlaf(); app.zeige('messen'); } }),
            el('p', { class: 'lauf leise klein', style: 'margin-top:12px', text: t('schlaf.start.morgens') })),
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('langzeit.vorher') }),
            el('ul', { class: 'punkte' }, punkt('langzeit.gurt'), punkt(inAndroidApp ? 'schlaf.start.handy.app' : 'schlaf.start.handy'),
                punkt(inAndroidApp ? 'langzeit.bildschirm.app' : 'schlaf.start.bildschirm')),
            akkuFrei() === false && el('div', { style: 'margin-top:12px' },
                el('p', { class: 'lauf leise klein', text: t('langzeit.akku.text') }),
                el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('langzeit.akku.knopf'), beiClick: () => oeffneAkku() }))),
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('langzeit.aufgezeichnet') }),
            el('ul', { class: 'zeilen' },
                el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.lage') }), el('span', { class: 'wert', text: zustand('lage') })),
                el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.ekg') }), el('span', { class: 'wert', text: zustand('ekg') })),
                el('li', {}, el('span', { class: 'was', text: t('schlaf.start.abstaende') }), el('span', { class: 'wert', text: t(q?.faehigkeiten?.rr === false ? 'langzeit.zusatz.nein' : 'langzeit.zusatz.ja') })),
                q?.akku != null && el('li', {}, el('span', { class: 'was', text: t('langzeit.zeile.akku') }), el('span', { class: 'wert', text: `${zahl(q.akku)} %` }))),
            el('p', { class: 'leise klein', style: 'margin-top:10px', text: t(ohneLage ? 'schlaf.start.ohneLage' : 'schlaf.start.ekg') })),
    ] };
}
