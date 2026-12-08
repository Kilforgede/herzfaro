// Dunkler Ruhe-Bildschirm: Das Display bleibt an (sonst friert das Handy die Seite ein und es kommen keine Werte mehr), zeigt
// aber fast nur Schwarz – das spart Strom und stört nachts nicht. Zweimal tippen holt die App zurück; ein einzelner Tipp
// (im Schlaf, in der Hosentasche) tut nichts. Uhrzeit und Puls stehen sehr dunkel da und wandern, damit sich nichts einbrennt.
import { el, setzeText } from './dom.js';
import { t, zahl, uhrzeit } from '../texte/index.js';
import { app, PULS_FRISCH_MS } from '../app.js';

let offen = null;

export function ruhebildOffen() { return offen !== null; }

export function schliesseRuhebild() {
    if (!offen) return;
    clearInterval(offen.takt);
    offen.abmelden();
    offen.knoten.remove();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    offen = null;
}

export function zeigeRuhebild() {
    if (offen) return;
    const zeile = el('div', { class: 'ruhebild-zeile' });
    const hinweis = el('div', { class: 'ruhebild-hinweis', text: t('ruhebild.zurueck') });
    const knoten = el('div', { class: 'ruhebild', role: 'button', tabindex: '0', 'aria-label': t('ruhebild.zurueck') }, zeile, hinweis);
    let letzterTipp = 0, platz = 0;
    const zeichne = () => {
        const frisch = app.letzterPuls && Date.now() - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(zeile, `${uhrzeit(Date.now())}   ${frisch ? zahl(app.letzterPuls.w) : '–'}`);
        zeile.style.top = `${20 + (platz++ % 5) * 12}%`;                      // wandert langsam nach unten und wieder nach oben
    };
    knoten.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (Date.now() - letzterTipp < 600) schliesseRuhebild();
        else { letzterTipp = Date.now(); hinweis.classList.add('sichtbar'); setTimeout(() => hinweis.classList.remove('sichtbar'), 2500); }
    });
    knoten.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') schliesseRuhebild(); });
    document.body.append(knoten);
    knoten.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    // Verbindung weg, Aufzeichnung zu Ende oder die geführte Messung verlangt etwas: zurück zur App.
    // Beim eigenen Ablauf auch bei jedem Wechsel: Wer den nächsten Schritt nicht kennt, soll ihn sehen.
    // Nur neue Hinweise holen zurück – einer, der schon beim Öffnen stand (z. B. „Speicher nicht dauerhaft“), sonst bei jedem Wechsel.
    const mitMeditation = !!app.meditation, ablaufSchritt = app.test?.art === 'ablauf' ? app.test.phase : null, schonDa = new Set(app.hinweise);
    const pruefe = () => { if ((mitMeditation ? !app.meditation : !app.verbunden) || app.hinweise.some((h) => !schonDa.has(h)) || (app.test && app.test.phase === 'aufstehen')
        || (ablaufSchritt !== null && app.test?.phase !== ablaufSchritt)) schliesseRuhebild(); };
    const ab = [app.bei('neu', pruefe), app.bei('hinweise', pruefe)];
    offen = { knoten, takt: setInterval(zeichne, 20_000), abmelden: () => ab.forEach((a) => a()) };
    zeichne();
}
