// Ansicht „Geführte Messung: Liegen und Stehen“. Vorbereitung (Hinweise, Umstände), dann drei ruhige Bildschirme:
// liegen → aufstehen → stehen. Große Zahl für die Restzeit, eine Hauptaktion je Bildschirm, Abbrechen immer erreichbar.
// Ausgewertet wird erst danach (Einzelansicht, Messprotokoll) – hier steht nichts als Zeit, Puls und was zu tun ist.
import { el, setzeText } from './dom.js';
import { t, zahl, uhrDauer, dauerLang } from '../texte/index.js';
import { app, PULS_FRISCH_MS } from '../app.js';
import { STEHEN_MS, BLUTDRUCK_NACH_MIN } from '../kern/stehtest.js';
import { RUHE_GESAMT_MS, ATMEN_RUHIG_MS, ATMEN_GESAMT_MS, ZYKLEN, ZYKLUS_MS, EIN_MS } from '../kern/kurztest.js';
import { EINSCHWING_MS } from '../kern/anspannung.js';
import { saeubereSchritte, schrittMs, gesamtMs, SCHRITT_ARTEN, MINUTEN, HOECHSTENS_SCHRITTE } from '../kern/ablauf.js';
import { blattMarke, blattBlutdruck } from './blatt.js';
import { sekundenTakt } from './takt.js';
import { zeigeRuhebild } from './ruhebild.js';

const rest = (ms) => Math.max(0, Math.ceil(ms / 1000) * 1000);      // Restzeit auf ganze Sekunden aufgerundet: zählt von 5:00 bis 0:00
const UMSTAENDE = ['nuechtern', 'koffein', 'nikotin', 'getrunken', 'kompression', 'medikamente', 'krank', 'schlaf'];

export function ansichtTest() {
    if (app.test) return app.test.art === 'stehen' ? lauf() : app.test.art === 'ablauf' ? ablaufLauf() : kurzLauf();
    return app.testWahl === 'stehen' ? vorbereitung() : app.testWahl === 'ablauf' ? ablaufVorbereitung() : kurzVorbereitung(app.testWahl);
}

// ── Eigener Ablauf (kern/ablauf.js): Schritte selbst aneinanderreihen ──

function ablaufVorbereitung() {
    const zurueck = el('button', { class: 'textknopf', type: 'button', text: t('test.zurueck'), beiClick: () => app.zeige('messen') });
    const kopf = el('section', { class: 'block' }, zurueck, el('h1', { class: 'titel', text: t('ablauf.titel') }),
        el('p', { class: 'lauf', style: 'margin-top:12px', text: t('ablauf.was') }));
    if (!app.verbunden) return { knoten: [kopf, el('section', { class: 'block' }, el('p', { class: 'lauf leise', text: t('test.ohneGurt') }))] };
    let schritte = saeubereSchritte(app.einstellungen.ablauf);
    const liste = el('ol', { class: 'ablauf-liste' }), summe = el('p', { class: 'lauf leise', style: 'margin-top:10px' });
    const dazu = el('div', { class: 'wahl', role: 'group', 'aria-label': t('ablauf.dazu') }), probe = el('div', { class: 'knopfreihe' });
    const start = el('button', { class: 'knopf', type: 'button', text: t('kurz.starten'), beiClick: () => app.starteAblauf(schritte) });
    const merke = () => { app.aendereEinstellung({ ablauf: schritte }); zeichne(); };
    const knopf = (text, label, beiClick, aus = false, klasse = 'stufe') => el('button', { class: klasse, type: 'button', text, 'aria-label': label, disabled: aus, beiClick });
    function zeichne() {
        liste.replaceChildren(...schritte.map((s, i) => el('li', {},
            el('span', { class: 'name', text: t('ablauf.schritt.' + s.art) }),
            s.art === 'atmen'
                ? el('span', { class: 'dauer leise', text: t('ablauf.atmen.dauer') })
                : el('span', { class: 'stufen' },
                    knopf('−', t('ablauf.kuerzer', { schritt: t('ablauf.schritt.' + s.art) }), () => { s.min = Math.max(MINUTEN.kleinste, s.min - 1); merke(); }, s.min <= MINUTEN.kleinste),
                    el('span', { class: 'dauer', text: t('ablauf.minuten', { n: zahl(s.min) }) }),
                    knopf('+', t('ablauf.laenger', { schritt: t('ablauf.schritt.' + s.art) }), () => { s.min = Math.min(MINUTEN.groesste, s.min + 1); merke(); }, s.min >= MINUTEN.groesste)),
            knopf('×', t('ablauf.entfernen', { schritt: t('ablauf.schritt.' + s.art) }), () => { schritte.splice(i, 1); merke(); }, false, 'stufe entf'))));
        dazu.replaceChildren(...SCHRITT_ARTEN.map((art) => el('button', { type: 'button', text: '+ ' + t('ablauf.schritt.' + art), disabled: schritte.length >= HOECHSTENS_SCHRITTE,
            beiClick: () => { schritte.push(art === 'atmen' ? { art, min: 1 } : { art, min: art === 'stehen' ? 10 : 5 }); merke(); } })));
        setzeText(summe, schritte.length ? t('ablauf.zusammen', { dauer: dauerLang(gesamtMs(schritte) / 1000) }) : t('ablauf.leer'));
        start.disabled = !schritte.length;
        probe.replaceChildren(...[el('button', { class: 'knopf still', type: 'button', text: t('ablauf.probieren'), beiClick: () => app.probiereTon() }),
            schritte.some((s) => s.art === 'atmen') && el('button', { class: 'knopf still', type: 'button', text: t('kurz.atmen.takt.probieren'), beiClick: () => app.probiereAtemton() })].filter(Boolean));
    }
    zeichne();
    const ohneRr = app.quelle?.faehigkeiten?.rr === false;
    return { knoten: [
        kopf,
        el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('ablauf.schritte') }), liste, summe),
        el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('ablauf.dazu') }), dazu),
        el('section', { class: 'block' }, el('p', { class: 'lauf leise', style: 'margin-bottom:12px', text: t('ablauf.signal') }), probe,
            ohneRr && el('p', { class: 'lauf leise', style: 'margin-top:8px', text: t('kurz.ohneAbstaende') })),
        el('section', { class: 'block' }, start),
    ] };
}

function ablaufLauf() {
    const test = app.test, i = test.phase, schritt = test.schritte[i], naechster = test.schritte[i + 1];
    const ab = test.wechsel[i], ende = ab + schrittMs(schritt), atmen = schritt.art === 'atmen';
    const uhr = el('div', { class: atmen ? 'zahl atem-wort' : 'zahl', 'aria-live': 'off' }), unterUhr = el('div', { class: 'zahl-einheit' });
    const puls = el('span', { class: 'wert' });
    const atem = el('div', { class: 'atem-takt', 'aria-hidden': 'true' }, el('span', { class: 'atem-balken' }));
    const balken = atem.firstChild;
    let halbZuletzt = -1;
    const werte = () => {
        if (app.test !== test || test.phase !== i) return;
        const jetzt = Date.now(), frisch = app.letzterPuls && jetzt - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(puls, frisch ? zahl(app.letzterPuls.w) : '–');
        if (!atmen) { setzeText(uhr, uhrDauer(rest(ende - jetzt))); setzeText(unterUhr, t('ablauf.rest')); return; }
        const imAtmen = Math.max(0, jetzt - ab), zyklus = Math.min(ZYKLEN, Math.floor(imAtmen / ZYKLUS_MS) + 1);
        const halb = Math.floor(imAtmen / EIN_MS), ein = halb % 2 === 0;
        setzeText(uhr, t(ein ? 'kurz.atmen.ein' : 'kurz.atmen.aus'));
        setzeText(unterUhr, t('kurz.atmen.zyklus', { n: zahl(zyklus), von: zahl(ZYKLEN), rest: zahl(Math.max(1, Math.ceil((EIN_MS - (imAtmen % EIN_MS)) / 1000))) }));
        if (halb !== halbZuletzt) { halbZuletzt = halb; balken.style.width = ein ? '100%' : '8%'; }
    };
    const stoppe = sekundenTakt(ab, werte);
    const danach = naechster ? t('ablauf.danach', { schritt: t('ablauf.schritt.' + naechster.art), dauer: uhrDauer(schrittMs(naechster)) }) : t('ablauf.danach.ende');
    return {
        werte, entferne: stoppe,
        knoten: [
            app.quelle?.art === 'uebung' && el('div', { class: 'block live-marke', style: 'margin-bottom:10px' }, el('span', { class: 'uebung-marke', text: t('uebung.marke') })),
            el('section', { class: 'block' },
                el('p', { class: 'leise klein', text: t('ablauf.stand', { n: zahl(i + 1), von: zahl(test.schritte.length) }) }),
                el('h1', { class: 'titel', text: t('ablauf.jetzt.' + schritt.art) }),
                el('p', { class: 'lauf leise', style: 'margin-top:8px', text: danach })),
            el('div', { class: 'zahlzeile', style: 'margin-top:18px' }, uhr, unterUhr),
            atmen && el('section', { class: 'block' }, atem),
            el('section', { class: 'block' }, el('ul', { class: 'zeilen' }, el('li', {}, el('span', { class: 'was', text: t('live.einheit') }), puls))),
            el('section', { class: 'block knopfreihe' },
                !atmen && el('button', { class: 'knopf still', type: 'button', text: t('ruhebild.knopf'), beiClick: zeigeRuhebild }),
                el('button', { class: 'textknopf', type: 'button', text: t('kurz.abbrechen'), beiClick: () => app.beendeTest({ abgebrochen: true }) })),
        ],
    };
}

// ── Kurze geführte Messungen (kern/kurztest.js): Ruhemessung und Tiefes Atmen ──

function kurzVorbereitung(art) {
    const zurueck = el('button', { class: 'textknopf', type: 'button', text: t('test.zurueck'), beiClick: () => app.zeige('messen') });
    if (!app.verbunden) {
        return { knoten: [
            el('section', { class: 'block' }, zurueck, el('h1', { class: 'titel', text: t('kurz.' + art + '.titel') }), el('p', { class: 'lauf leise', style: 'margin-top:12px', text: t('test.ohneGurt') })),
        ] };
    }
    let haltung = art === 'atmen' ? 'sitzend' : 'liegend';
    const kasten = el('div', { class: 'wahl', role: 'group', 'aria-label': t('kurz.haltung') });
    const zeichne = () => kasten.replaceChildren(...['liegend', 'sitzend'].map((h) =>
        el('button', { type: 'button', text: t('kurz.haltung.' + h), 'aria-pressed': String(haltung === h), beiClick: () => { haltung = h; zeichne(); } })));
    zeichne();
    const ohneRr = app.quelle?.faehigkeiten?.rr === false;
    return { knoten: [
        el('section', { class: 'block' }, zurueck,
            el('h1', { class: 'titel', text: t('kurz.' + art + '.titel') }),
            el('p', { class: 'lauf', style: 'margin-top:12px', text: t('kurz.' + art + '.was') }),
            ohneRr && el('p', { class: 'lauf leise', style: 'margin-top:8px', text: t('kurz.ohneAbstaende') })),
        el('section', { class: 'block' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('kurz.haltung') }), kasten,
            el('p', { class: 'lauf leise klein', style: 'margin-top:8px', text: t('kurz.' + art + '.haltung') })),
        art === 'atmen' && el('section', { class: 'block' },
            el('h2', { class: 'unter', style: 'margin-bottom:8px', text: t('kurz.atmen.takt.titel') }),
            el('p', { class: 'lauf leise', style: 'margin-bottom:12px', text: t('kurz.atmen.takt.text') }),
            el('button', { class: 'knopf still', type: 'button', text: t('kurz.atmen.takt.probieren'), beiClick: () => app.probiereAtemton() })),
        el('section', { class: 'block' }, el('button', { class: 'knopf', type: 'button', text: t('kurz.starten'), beiClick: () => app.starteKurztest({ art, haltung }) })),
    ] };
}

function kurzLauf() {
    const test = app.test, art = test.art, phase = test.phase;
    const uhr = el('div', { class: art === 'atmen' && phase === 'atmen' ? 'zahl atem-wort' : 'zahl', 'aria-live': 'off' }), unterUhr = el('div', { class: 'zahl-einheit' });
    const puls = el('span', { class: 'wert' });
    const atem = el('div', { class: 'atem-takt', 'aria-hidden': 'true' }, el('span', { class: 'atem-balken' }));
    const balken = atem.firstChild;
    let halbZuletzt = -1;
    const werte = () => {
        if (app.test !== test) return;
        const jetzt = Date.now(), seit = jetzt - test.beginn;
        const frisch = app.letzterPuls && jetzt - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(puls, frisch ? zahl(app.letzterPuls.w) : '–');
        if (art === 'ruhe') {
            setzeText(uhr, uhrDauer(rest(RUHE_GESAMT_MS - seit)));
            setzeText(unterUhr, t(seit < EINSCHWING_MS ? 'kurz.ruhe.einschwingen.rest' : 'kurz.ruhe.messen.rest'));
        } else if (phase === 'ruhig') {
            setzeText(uhr, uhrDauer(rest(ATMEN_RUHIG_MS - seit)));
            setzeText(unterUhr, t('kurz.atmen.ruhig.rest'));
        } else {
            // Ein- und Ausatmen im 5-Sekunden-Wechsel; der Balken wächst beim Einatmen und schrumpft beim Ausatmen (eine Bewegung je Hälfte).
            const imAtmen = Math.max(0, seit - ATMEN_RUHIG_MS), zyklus = Math.min(ZYKLEN, Math.floor(imAtmen / ZYKLUS_MS) + 1);
            const halb = Math.floor(imAtmen / EIN_MS), ein = halb % 2 === 0;
            setzeText(uhr, t(ein ? 'kurz.atmen.ein' : 'kurz.atmen.aus'));
            setzeText(unterUhr, t('kurz.atmen.zyklus', { n: zahl(zyklus), von: zahl(ZYKLEN), rest: zahl(Math.max(1, Math.ceil((EIN_MS - (imAtmen % EIN_MS)) / 1000))) }));
            if (halb !== halbZuletzt) { halbZuletzt = halb; balken.style.width = ein ? '100%' : '8%'; }
        }
    };
    const stoppe = sekundenTakt(test.beginn, werte);
    const titel = art === 'ruhe' ? (phase === 'einschwingen' ? 'kurz.ruhe.einschwingen' : 'kurz.ruhe.messen') : (phase === 'ruhig' ? 'kurz.atmen.ruhig' : 'kurz.atmen.atmen');
    const gesamt = art === 'ruhe' ? RUHE_GESAMT_MS : ATMEN_GESAMT_MS;
    return {
        werte, entferne: stoppe,
        knoten: [
            app.quelle?.art === 'uebung' && el('div', { class: 'block live-marke', style: 'margin-bottom:10px' }, el('span', { class: 'uebung-marke', text: t('uebung.marke') })),
            el('section', { class: 'block' }, el('h1', { class: 'titel', text: t(titel) }), el('p', { class: 'lauf leise', style: 'margin-top:8px', text: t(titel + '.text', { haltung: t('kurz.haltung.' + test.haltung), dauer: uhrDauer(gesamt) }) })),
            el('div', { class: 'zahlzeile', style: 'margin-top:18px' }, uhr, unterUhr),
            art === 'atmen' && phase === 'atmen' && el('section', { class: 'block' }, atem),
            el('section', { class: 'block' }, el('ul', { class: 'zeilen' }, el('li', {}, el('span', { class: 'was', text: t('live.einheit') }), puls))),
            el('section', { class: 'block knopfreihe' },
                art === 'ruhe' && el('button', { class: 'knopf still', type: 'button', text: t('ruhebild.knopf'), beiClick: zeigeRuhebild }),
                el('button', { class: 'textknopf', type: 'button', text: t('kurz.abbrechen'), beiClick: () => app.beendeTest({ abgebrochen: true }) })),
        ],
    };
}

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
