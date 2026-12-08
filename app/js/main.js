// Herzspur – Einstieg. Baut das Gerüst (Kopf, Hinweise, Ansicht, Fußleiste) und zeigt die Ansicht, die der Zustand verlangt.
// Der Zustand und alle Handlungen liegen in app.js; die Ansichten in ui/ansicht-*.js.
import { inAndroidApp, updateFassung } from './geraet/android-bruecke.js';     // zuerst: bildet in der Android-App navigator.bluetooth nach
import './ergaenzungen.js';                                    // gleich danach: fehlende Funktionen älterer Browser
import { el, fuelle, setzeText } from './ui/dom.js';
import { zeichenSpur, symbol, stilBild } from './ui/zeichen.js';
import { t, setzeSprache, sprache, SPRACHEN, dauerLang, APP_NAME, zahl } from './texte/index.js';
import { wendeThemaAn, wendeStilAn, STILE } from './ui/einstellungen.js';
import { Wachhalter, wachhaltenMoeglich } from './ui/wach.js';
import { Hintergrundton } from './ui/hintergrund.js';
import { app } from './app.js';
import { ansichtMessen } from './ui/ansicht-messen.js';
import { ansichtVerlauf, ansichtDetail } from './ui/ansicht-verlauf.js';
import { abschnittSichern } from './ui/sichern.js';
import { ansichtTest } from './ui/ansicht-test.js';
import { ansichtBericht, ansichtZeitraum } from './ui/ansicht-bericht.js';
import { ansichtLangzeit } from './ui/ansicht-langzeit.js';
import { ansichtSchlaf } from './ui/ansicht-schlaf.js';
import { ansichtMeditation } from './ui/ansicht-meditation.js';
import { anspannungBild } from './ui/anspannung-bild.js';
import { tagesVerlauf, haeufigsteZelle, TAGE_MINDESTENS } from './kern/anspannung.js';

const wurzel = document.getElementById('app');
const wach = new Wachhalter();
const hintergrund = new Hintergrundton();
let ansicht = null;            // { knoten, werte?, ekg?, entferne? } der gerade gezeigten Ansicht

setzeSprache(app.einstellungen.sprache);
wendeStilAn(app.einstellungen.stil);
wendeThemaAn(app.einstellungen.thema);

const kopfStand = el('div', { class: 'kopf-stand' });
const meldungen = el('div', { class: 'meldungen', role: 'status', 'aria-live': 'polite' });
const nachholen = el('div', { class: 'nachholen', role: 'status', 'aria-live': 'polite', hidden: true });
const buehne = el('div');
const fuss = el('nav', { class: 'fuss' });
fuelle(wurzel,
    el('header', { class: 'kopf nicht-drucken' }, el('div', { class: 'kopf-name' }, zeichenSpur(), el('span', { text: APP_NAME })), kopfStand),
    el('main', { class: 'inhalt' }, meldungen, nachholen, buehne),
    fuss);

function zeichneFuss() {
    const aktiv = app.ansicht === 'detail' || app.ansicht === 'bericht' || app.ansicht === 'zeitraum' ? 'verlauf' : app.ansicht === 'test' || app.ansicht === 'langzeit' || app.ansicht === 'schlaf' || app.ansicht === 'meditation' ? 'messen' : app.ansicht;
    fuss.hidden = !!app.test || !!app.meditation;      // während der geführten Messung oder Meditation gibt es nur sie
    wurzel.classList.toggle('ohne-fuss', fuss.hidden);  // quer: dann auch keine leere Spalte links (app.css, „Handy quer“)
    fuelle(fuss, ['messen', 'verlauf', 'mehr'].map((name) => el('button', {
        type: 'button', 'aria-current': aktiv === name ? 'page' : null, beiClick: () => app.zeige(name),
    }, symbol(name), el('span', { text: t('nav.' + name) }))));
}

function zeichneHinweise() {
    fuelle(meldungen, app.hinweise.map((h) => el('div', { class: 'meldung' },
        el('strong', { text: t(`hinweis.${h.art}.titel`) }),
        el('span', { text: t(`hinweis.${h.art}.text`, { grund: h.grund || '–' }) }),
        el('div', {}, el('button', { type: 'button', text: t('knopf.schliessen'), beiClick: () => app.schliesseHinweis(h) })))));
}

function werte() {
    const q = app.quelle;
    setzeText(kopfStand, t('zustand.' + (q ? q.zustand : 'getrennt')));      // nur der Zustand; der Name des Gurts steht in der Zeile „Gurt“
    ansicht?.werte?.();
}

function zeichne() {
    ansicht?.entferne?.();
    wach.setze(app.einstellungen.wach && app.verbunden);
    hintergrund.setze(app.einstellungen.hintergrund && !!app.quelle && !inAndroidApp);   // in der App hält der Mess-Dienst die Verbindung
    zeichneFuss();
    zeichneHinweise();
    ansicht = app.test || app.ansicht === 'test' ? ansichtTest()          // läuft die geführte Messung, gibt es nur sie
        : app.meditation || app.ansicht === 'meditation' ? ansichtMeditation()
        : app.ansicht === 'mehr' ? ansichtMehr()
        : app.ansicht === 'verlauf' ? ansichtVerlauf()
        : app.ansicht === 'detail' ? ansichtDetail(app.detailId)
        : app.ansicht === 'bericht' ? ansichtBericht(app.detailId)
        : app.ansicht === 'zeitraum' ? ansichtZeitraum()
        : app.ansicht === 'langzeit' && app.verbunden && !app.rekorder.kopf?.langzeit ? ansichtLangzeit()
        : app.ansicht === 'schlaf' && app.verbunden && !app.rekorder.kopf?.langzeit ? ansichtSchlaf()
        : ansichtMessen();
    fuelle(buehne, ansicht.knoten);
    scrollTo(0, 0);
    werte();
    ansicht.ekg?.();
}

// Mehr: Sprache, Ansicht, Bildschirm, Aufzeichnen, Hinweise zur App.
function ansichtMehr() {
    const wahl = (eintraege, aktiv, beiWahl, name) => el('div', { class: 'wahl', role: 'group', 'aria-label': name },
        eintraege.map(([wert, text]) => el('button', { type: 'button', text, 'aria-pressed': String(wert === aktiv), beiClick: () => beiWahl(wert) })));
    const abschnitt = (titel, ...kinder) => el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: titel }), kinder);
    const setze = (teil) => { app.aendereEinstellung(teil); zeichne(); };
    // Ein Schalter als ganze Zeile: Name, kurze Erklärung, rechts der Schieber. Lange Erklärungen stehen darunter.
    const schalter = (name, schluessel, { text = null, moeglich = true, ohne = null } = {}) => [
        el('li', {}, moeglich
            ? el('button', { class: 'schalt-zeile', type: 'button', role: 'switch', 'aria-checked': String(!!app.einstellungen[name]), beiClick: () => setze({ [name]: !app.einstellungen[name] }) },
                el('span', { class: 'schalt-text' }, el('span', { text: t(schluessel + '.kurz') }), el('small', { text: t(schluessel + '.dazu') })), el('span', { class: 'schalt-knopf', 'aria-hidden': 'true' }))
            : el('div', { class: 'schalt-zeile' }, el('span', { class: 'schalt-text' }, el('span', { text: t(schluessel + '.kurz') }), el('small', { text: ohne })))),
        text && el('li', { class: 'schalt-mehr' }, el('p', { class: 'lauf leise klein', text })),
    ];
    const mitName = (name, knoten) => el('div', { class: 'feld' }, el('span', { text: name }), knoten);
    return { knoten: [
        el('section', { class: 'block' }, el('h1', { class: 'titel', text: t('mehr.titel') })),
        el('section', { class: 'block gruppe' }, el('h2', { class: 'unter', text: t('mehr.gruppe.darstellung') }),
            mitName(t('mehr.sprache'), wahl(Object.entries(SPRACHEN).map(([k, s]) => [k, s.name]), sprache(), (k) => setze({ sprache: setzeSprache(k) }), t('mehr.sprache'))),
            mitName(t('mehr.ansicht'), wahl(['auto', 'hell', 'dunkel'].map((k) => [k, t('mehr.ansicht.' + k)]), app.einstellungen.thema, (k) => { wendeThemaAn(k); setze({ thema: k }); }, t('mehr.ansicht'))),
            mitName(t('mehr.stil'), el('div', { class: 'stil-wahl', role: 'group', 'aria-label': t('mehr.stil') }, STILE.map((name) =>
                el('button', { class: 'stil-kachel', type: 'button', 'aria-pressed': String(app.einstellungen.stil === name), beiClick: () => { wendeStilAn(name); setze({ stil: name }); } },
                    stilBild(name), el('span', { text: t('mehr.stil.' + name) })))))),
        el('section', { class: 'teil' }, el('h2', { class: 'unter block', style: 'margin-bottom:10px', text: t('mehr.gruppe.messen') }),
            el('ul', { class: 'schalt-liste' },
                inAndroidApp && schalter('autoVerbinden', 'mehr.autoVerbinden'),
                schalter('sofort', 'mehr.sofort'),
                schalter('lageAuto', 'mehr.lageAuto'),
                schalter('ekgAuto', 'mehr.ekgAuto'),
                schalter('wach', 'mehr.wach', { moeglich: wachhaltenMoeglich(), ohne: t('mehr.wach.fehlt') }),
                !inAndroidApp && schalter('hintergrund', 'mehr.hintergrund', { text: t('mehr.hintergrund.text') }))),
        el('section', { class: 'teil' }, el('h2', { class: 'unter block', style: 'margin-bottom:10px', text: t('mehr.gruppe.anzeige') }),
            el('div', { class: 'block gruppe', style: 'margin-bottom:16px' }, mitName(t('mehr.stimme'), wahl([[true, t('mehr.stimme.an')], [false, t('mehr.stimme.aus')]], app.einstellungen.stimme, (k) => setze({ stimme: k }), t('mehr.stimme')))),
            el('ul', { class: 'schalt-liste' }, schalter('anspannung', 'mehr.anspannung', { text: t('mehr.anspannung.text') })),
            app.einstellungen.anspannung && anspannungVerlauf()),
        abschnittSichern(),
        updateAbschnitt(),
        abschnitt(t('mehr.ueber.titel'),
            el('p', { class: 'lauf', text: t('mehr.ueber.text') }),
            el('p', { class: 'lauf', text: t('start.privat') }),
            el('p', { class: 'lauf leise', text: t('mehr.notfall') }),
            technikProtokoll(),
            // Ein einfacher Verweis – öffnet die Seite nur, wenn man ihn antippt; die App selbst ruft nichts auf.
            el('p', { class: 'lauf leise klein' }, t('mehr.kilforge')),
            el('p', { class: 'lauf leise klein verweise' },
                el('a', { class: 'verweis', href: t('mehr.kilforge.adresse'), target: '_blank', rel: 'noopener noreferrer', text: 'kilforge.de' }), ' · ',
                el('a', { class: 'verweis', href: t('mehr.impressum.adresse'), target: '_blank', rel: 'noopener noreferrer', text: t('mehr.impressum') }), ' · ',
                el('a', { class: 'verweis', href: t('mehr.datenschutz.adresse'), target: '_blank', rel: 'noopener noreferrer', text: t('mehr.datenschutz') }), ' · ',
                el('a', { class: 'verweis', href: t('mehr.quelle.adresse'), target: '_blank', rel: 'noopener noreferrer', text: t('mehr.quelle') }))),
    ] };
}

app.bei('neu', zeichne);
app.bei('werte', werte);
app.bei('ekg', () => ansicht?.ekg?.());
app.bei('hinweise', zeichneHinweise);
// Der Bildschirm war aus: Die gestauten Messwerte laufen ein und werden eingeordnet – die Zeile sagt, was die App gerade tut.
app.bei('nachholen', () => {
    const n = app.nachholen;
    nachholen.hidden = !n;
    if (!n) return;
    nachholen.classList.toggle('fertig', n.fertig);
    nachholen.classList.toggle('nacht', !!document.querySelector('.ruhebild'));     // über dem Ruhe-Bildschirm dunkel bleiben
    fuelle(nachholen, el('span', { text: n.fertig ? t('nachholen.fertig', { dauer: dauerLang(n.dauerS) }) : t(n.gerettet ? 'nachholen.gerettet' : n.anzahl ? 'nachholen.laeuft' : 'nachholen.beginnt', { dauer: dauerLang(n.anzahl) }) }), !n.fertig && el('span', { class: 'nachholen-balken', 'aria-hidden': 'true' }));
});
document.fonts?.ready.then(() => werte());      // Kurven noch einmal zeichnen, sobald die Schrift da ist

// Ohne „await“ auf oberster Ebene: ältere Browser (WebView vor Chrome 89, etwa Android 8 ohne Aktualisierung) lesen die Datei sonst gar nicht.
// Offline-Helfer anmelden (sw.js): danach startet die App auch ohne Internet. Scheitert das, läuft alles wie bisher – nur eben mit Netz.
// In der Android-App liegen die Dateien schon im Gerät – dort braucht es keinen Offline-Helfer.
app.starte().then(() => {
    if ('serviceWorker' in navigator && !inAndroidApp) navigator.serviceWorker.register('sw.js').catch(() => {});
});

// „Mehr“ → Nach Update suchen (nur die APK von kilforge.de, Nutzer #33 a): ein Verweis auf die Download-Seite. Die App öffnet ihn im
// Browser des Handys (MainActivity: fremde Adressen gehen nach draußen) – sie selbst hat keine Internet-Berechtigung und fragt nichts ab.
function updateAbschnitt() {
    const fassung = updateFassung();
    if (!fassung) return null;
    return el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('mehr.update.titel') }),
        el('p', { class: 'lauf', text: t('mehr.update.text', { fassung }) }),
        el('a', { class: 'knopf still', href: t('mehr.update.adresse'), target: '_blank', rel: 'noopener noreferrer', text: t('mehr.update.knopf') }));
}

// „Mehr“ → Anspannung: Verlauf über Tage (kern/anspannung.js: tagesVerlauf) – nur echte Aufzeichnungen, nicht der Übungs-Sensor.
function anspannungVerlauf() {
    const fenster = app.ruheFenster?.echt ?? [], jetzt = Date.now(), zelle = haeufigsteZelle(fenster, jetzt);
    const kasten = el('div', { class: 'block anspannung-verlauf' }, el('h3', { class: 'unter', text: t('anspannung.verlauf.titel') }));
    const v = zelle ? tagesVerlauf(fenster, jetzt, zelle) : null, bild = v ? anspannungBild(v) : null;
    if (!bild) {
        kasten.append(el('p', { class: 'lauf klein leise', text: v?.bereich ? t('anspannung.verlauf.zuletztWenig') : t('anspannung.verlauf.fehlt', { n: zahl(TAGE_MINDESTENS) }) }));
        return kasten;
    }
    const [haltung, zeit] = zelle.split('-');
    kasten.append(
        el('p', { class: 'lauf' }, v.stufe ? t('anspannung.verlauf.stand', { stufe: t('anspannung.' + v.stufe), haltung: t('lage.' + haltung), zeit: t('anspannung.zeit.' + zeit) })
            : t('anspannung.verlauf.ohneStand', { haltung: t('lage.' + haltung), zeit: t('anspannung.zeit.' + zeit) })),
        bild,
        el('p', { class: 'lauf klein leise', text: t('anspannung.verlauf.erklaerung') }));
    return kasten;
}

// „Mehr“ → Technisches Protokoll dieser Sitzung (app.protokoll): Verbindungszustände, Geräteangaben, Hinweise, Zeitangleichungen –
// keine Messwerte. Bleibt auf dem Gerät; wer bei der Fehlersuche helfen will, kopiert es selbst.
function technikProtokoll() {
    const feld = el('textarea', { class: 'code', readonly: true, rows: 8, 'aria-label': t('mehr.technik') });
    const kasten = el('details', { class: 'aufklapp' }, el('summary', { text: t('mehr.technik') }), el('p', { class: 'lauf klein leise', text: t('mehr.technik.text') }), feld);
    kasten.addEventListener('toggle', () => {
        if (!kasten.open) return;
        const zwei = (n) => String(n).padStart(2, '0'), zeit = (ms) => { const d = new Date(ms); return `${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}`; };
        feld.value = app.protokoll.slice(-300).map((e) => `${zeit(e.t)} ${e.was} ${e.mehr}`).join('\n') || t('mehr.technik.leer');
    });
    return kasten;
}
