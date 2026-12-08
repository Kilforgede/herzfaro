// Ansicht „Messen“: ohne Gurt der Einstieg, mit Gurt die laufende Messung samt Aufzeichnung.
// Jede Ansicht liefert { knoten, werte?(), ekg?(), entferne?() } – werte() trägt nur Zahlen und Kurven nach.
import { el, fuelle, setzeText } from './dom.js';
import { abschnittFremdimport } from './fremdimport.js';
import { herzspurBild, pfeil } from './zeichen.js';
import { t, zahl, dauer, uhrDauer, dauerLang, uhrzeit } from '../texte/index.js';
import { sekundenTakt } from './takt.js';
import { zeigeRuhebild } from './ruhebild.js';
import { TAGE_MINDESTENS } from '../kern/anspannung.js';
import { Spur } from './spur.js';
import { app, PULS_FENSTER_MS, EKG_FENSTER_MS, PULS_FRISCH_MS } from '../app.js';
import { BluetoothGurt, bluetoothVorhanden } from '../geraet/bluetooth.js';
import { inAndroidApp } from '../geraet/android-bruecke.js';
import { UebungsSensor } from '../geraet/simulator.js';
import { blattMarke, blattBeenden, markenZeit } from './blatt.js';

export function ansichtMessen() { return app.verbunden ? live() : start(); }

// Start: noch kein Gurt verbunden.
function start() {
    const kann = bluetoothVorhanden();
    const fort = kann ? app.fortsetzbarJetzt : null;
    const bekannt = kann && inAndroidApp ? app.bekannt : null;
    return { knoten: [
        herzspurBild(),
        // Eben unterbrochen (Seite neu geladen): Weitermachen ist dann die Hauptaktion.
        fort && el('section', { class: 'block fortsetzen' },
            el('p', { class: 'lauf', text: t('start.fortsetzen.text', { beginn: uhrzeit(fort.beginn), ende: uhrzeit(fort.ende ?? fort.beginn) }) }),
            el('button', { class: 'knopf', type: 'button', style: 'margin-top:14px', text: t('start.fortsetzen.knopf'), beiClick: () => app.verbindeUndSetzeFort(new BluetoothGurt()) })),
        // Die Hauptaktion steht gleich unter der Überschrift – auch auf kleinen Handys ohne Scrollen erreichbar (Gerätetest 07.12.2026).
        el('section', { class: 'block' },
            el('h1', { class: 'titel', text: t(kann ? 'start.titel' : 'start.ohneBluetooth.titel') }),
            // Android-App mit zuletzt benutztem Gerät: das ohne Auswahlliste, die Liste als zweiter Knopf (Nutzer 08.12.2026).
            kann && (bekannt
                ? [el('button', { class: fort ? 'knopf still' : 'knopf', type: 'button', style: 'margin-top:16px', text: t('start.verbinden.mit', { name: bekannt.name }), beiClick: () => { bekannt.still = false; app.verbinde(new BluetoothGurt({ bekannt })); } }),
                    el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('start.verbinden.anderes'), beiClick: () => app.verbinde(new BluetoothGurt()) })]
                : el('button', { class: fort ? 'knopf still' : 'knopf', type: 'button', style: 'margin-top:16px', text: t('start.verbinden'), beiClick: () => app.verbinde(new BluetoothGurt()) })),
            el('p', { class: 'lauf leise', style: 'margin-top:14px', text: t(kann ? (bekannt ? (app.einstellungen.autoVerbinden ? 'start.text.bekannt' : 'start.text.bekannt.aus') : inAndroidApp ? 'start.text.app' : 'start.text') : 'start.ohneBluetooth.text') })),
        // Ohne Bluetooth ist das Einlesen der Datei einer anderen App die Hauptaktion (iPhone, Firefox, Safari).
        !kann && el('section', { class: 'block' }, abschnittFremdimport({ hauptknopf: true })),
        el('section', { class: 'block knopfreihe' },
            el('button', { class: 'knopf still', type: 'button', text: t('start.uebung'), beiClick: () => app.verbinde(new UebungsSensor()) }),
            el('button', { class: 'knopf still', type: 'button', text: t('meditation.knopf'), beiClick: () => app.zeige('meditation') })),
        // Uhren und Geräte, die nicht in der Liste stehen: Erklärung zum Aufklappen und die Auswahl aller Bluetooth-Geräte.
        kann && el('details', { class: 'block aufklapp' }, el('summary', { text: t('start.fehlt') }),
            el('ul', { class: 'punkte', style: 'margin-top:12px' }, ['uhr', 'app', 'kann', 'liefert'].map((name) => el('li', { text: t('start.fehlt.' + name) }))),
            el('p', { class: 'lauf leise klein', style: 'margin-top:14px', text: t('start.fehlt.alle.text') }),
            el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('start.fehlt.alle'), beiClick: () => app.verbinde(new BluetoothGurt({ alle: true })) })),
        el('section', { class: 'block' }, el('p', { class: 'lauf leise klein', text: t('start.privat') })),
    ] };
}

function mitEinheit(knoten, wert, einheit) {
    const text = wert + ' ' + einheit;
    if (knoten.dataset.text === text) return;
    knoten.dataset.text = text;
    fuelle(knoten, wert, el('small', { text: einheit }));
}

// Live: Zahl, Spur, Aufzeichnung, Messwerte, Zusatz.
function live() {
    const q = app.quelle;
    const zahlFeld = el('div', { class: 'zahl leer', text: '–' });
    const pulsStreifen = el('div', { class: 'streifen puls' });
    const pulsLeer = el('div', { class: 'streifen-leer', text: t('live.wartet') });
    pulsStreifen.append(pulsLeer);
    const pulsSpur = new Spur(pulsStreifen, {
        fensterMs: PULS_FENSTER_MS, zeitFein: 10_000, zeitKraeftig: 60_000, wertFein: 5, wertKraeftig: 10, mindestSpanne: 40, lueckeMs: 3500,
        name: t('live.kurveName'), achsenText: (w) => zahl(w),
        zeigerText: (p, vor) => `${zahl(p.w)} – ${vor < 1500 ? t('live.jetzt') : t('live.zeigerVor', { dauer: dauer(vor / 1000) })}`,
    });

    // Aufzeichnung: entweder der Start-Knopf oder Stand, Marke und Beenden.
    const uhr = el('span', { class: 'uhr' });
    const letzteMarke = el('p', { class: 'leise klein', style: 'margin-top:10px', hidden: true, role: 'status' });
    // Langzeit-Aufzeichnung: wie viel vom Ziel geschafft ist – und woran zu denken ist.
    const langzeitStand = el('p', { class: 'lauf klein', style: 'margin-top:10px', hidden: !app.rekorder.kopf?.langzeit });
    const zeigeLangzeit = () => { const l = app.rekorder.kopf?.langzeit; if (!l) return; const rest = l.zielMs - app.rekorder.dauerMs;
        if (l.nacht) { setzeText(langzeitStand, t('schlaf.stand', { beginn: uhrzeit(app.rekorder.kopf.beginn) })); return; }
        setzeText(langzeitStand, rest > 0 ? t('langzeit.stand', { rest: dauerLang(Math.ceil(rest / 60_000) * 60), ziel: zahl(Math.round(l.zielMs / 3600_000)) }) : t('langzeit.stand.fertig', { ziel: zahl(Math.round(l.zielMs / 3600_000)) })); };
    zeigeLangzeit();
    const aufzeichnung = el('section', { class: 'block' }, app.zeichnetAuf
        ? [el('div', { class: 'aufz-stand' }, el('span', { class: 'laeuft', text: t('aufz.laeuft') }), uhr),
            el('div', { class: 'aufz-knoepfe' },
                el('button', { class: 'knopf', type: 'button', text: t('aufz.marke'), beiClick: blattMarke }),
                el('button', { class: 'knopf still', type: 'button', text: t(app.rekorder.kopf?.langzeit?.nacht ? 'schlaf.aufgewacht' : 'aufz.beenden'), beiClick: blattBeenden })),
            letzteMarke, langzeitStand]
        : el('button', { class: 'knopf', type: 'button', text: t('aufz.starten'), beiClick: () => app.starteAufzeichnung() }));
    // Wohin es von hier noch geht: je Zeile ein Weg mit einem Satz dazu.
    const weg = (name, beiClick) => el('li', {}, el('button', { type: 'button', beiClick },
        el('span', { class: 'name', text: t('weg.' + name) }), el('span', { class: 'rechts' }, pfeil()), el('span', { class: 'unten', text: t('weg.' + name + '.dazu') })));
    const wege = el('ul', { class: 'liste wege' },
        !app.rekorder.kopf?.langzeit && weg('schlaf', () => app.zeige('schlaf')),
        !app.rekorder.kopf?.langzeit && weg('langzeit', () => app.zeige('langzeit')),
        !app.rekorder.kopf?.langzeit && weg('test', () => app.waehleTest('stehen')),      // würde die Langzeit-Aufzeichnung beenden
        !app.rekorder.kopf?.langzeit && weg('ruhe', () => app.waehleTest('ruhe')),
        !app.rekorder.kopf?.langzeit && weg('atmen', () => app.waehleTest('atmen')),
        !app.rekorder.kopf?.langzeit && weg('ablauf', () => app.waehleTest('ablauf')),
        weg('meditation', () => app.zeige('meditation')),
        app.zeichnetAuf && weg('ruhebild', zeigeRuhebild));

    const schwankung = el('span', { class: 'wert' });
    const schwankungZeile = el('li', {}, el('span', { class: 'was' }, t('hrv.live'), el('small', { class: 'dazu', text: t('hrv.live.dazu') })), schwankung);
    const anspannung = el('span', { class: 'wert' }), anspannungDazu = el('small', { class: 'dazu' });
    const anspannungZeile = el('li', { hidden: true }, el('span', { class: 'was' }, t('anspannung.titel'), anspannungDazu), anspannung);
    const abstand = el('span', { class: 'wert' }), akku = el('span', { class: 'wert' }), gurt = el('span', { class: 'wert' }), firmware = el('span', { class: 'wert' });
    const firmwareZeile = el('li', {}, el('span', { class: 'was', text: t('zeile.firmware') }), firmware);

    const zusatzTeile = {};
    const zusatzZeile = (name) => {
        const wert = el('span', { class: 'wert' });
        const knopf = el('button', { class: 'knopf still schmal', type: 'button', beiClick: () => app.schalteZusatz(name) });
        zusatzTeile[name] = { wert, knopf };
        return el('li', { class: 'mit-knopf' }, el('span', { class: 'was', text: t('zusatz.' + name) }), wert, knopf);
    };
    const ekgStreifen = el('div', { class: 'streifen ekg' });
    const ekgLeer = el('div', { class: 'streifen-leer', text: t('zusatz.ekgWartet') });
    ekgStreifen.append(ekgLeer);
    const ekgSpur = new Spur(ekgStreifen, {
        fensterMs: EKG_FENSTER_MS, zeitFein: 200, zeitKraeftig: 1000, wertFein: 500, wertKraeftig: 1000, mindestSpanne: 3000, lueckeMs: 60,
        endpunkt: false, name: t('zusatz.ekgName'), achsenText: (w) => zahl(w / 1000, w % 1000 ? 1 : 0) + ' mV',
        zeigerText: (p) => zahl(p.w / 1000, 2) + ' mV',
    });
    const ekgBlock = el('div', { hidden: true }, ekgStreifen, el('div', { class: 'streifen-fuss' }, el('span', { text: t('zusatz.ekgFuss') })));
    const lageZeile = el('p', { class: 'leise klein', hidden: true, style: 'margin-top:8px' });
    const zusatz = el('section', { class: 'block' },
        el('h2', { class: 'unter', text: t('zusatz.titel') }),
        el('ul', { class: 'zeilen', style: 'margin-top:10px' }, zusatzZeile('lage'), zusatzZeile('ekg')),
        lageZeile);

    // Die Uhr der Aufzeichnung zählt im eigenen, gleichmäßigen Takt.
    const stoppeUhr = app.rekorder.kopf ? sekundenTakt(app.rekorder.kopf.beginn, () => { if (app.rekorder.kopf) { setzeText(uhr, uhrDauer(app.rekorder.dauerMs)); zeigeLangzeit(); } }) : () => {};

    const werte = () => {
        if (app.quelle !== q) return;
        const jetzt = Date.now();
        const frisch = app.letzterPuls && jetzt - app.letzterPuls.t < PULS_FRISCH_MS;
        setzeText(zahlFeld, frisch ? zahl(app.letzterPuls.w) : '–');
        zahlFeld.classList.toggle('leer', !frisch);
        pulsLeer.hidden = app.pulsPunkte.length > 0;
        const kopf = app.rekorder.kopf;
        pulsSpur.setze(app.pulsPunkte, jetzt, { marken: kopf?.marken ?? [] });

        if (kopf) {
            setzeText(uhr, uhrDauer(app.rekorder.dauerMs));
            const marke = kopf.marken.reduce((spaeteste, m) => (!spaeteste || m.gesetzt > spaeteste.gesetzt ? m : spaeteste), null);
            letzteMarke.hidden = !marke;
            if (marke) setzeText(letzteMarke, t('aufz.letzteMarke', { text: marke.text, zeit: markenZeit(marke) }));
        }

        if (q.faehigkeiten.rr === false) setzeText(abstand, t('zeile.abstand.fehlt'));
        else if (app.letzterAbstandMs === null) setzeText(abstand, t('zeile.abstand.wartet'));
        else mitEinheit(abstand, zahl(app.letzterAbstandMs), t('einheit.ms'));
        schwankungZeile.hidden = q.faehigkeiten.rr === false;
        if (!schwankungZeile.hidden) {
            const s = app.schwankungJetzt(jetzt);
            if (s.guete === 'nicht-auswertbar') setzeText(schwankung, t(s.abdeckung < 0.8 && s.anteilAusgenommen < 0.1 ? 'hrv.live.wartet' : 'hrv.nichtAuswertbar'));
            else mitEinheit(schwankung, zahl(Math.round(s.rmssd)), t('einheit.ms'));
        }
        const a = q.faehigkeiten.rr === false ? null : app.anspannungJetzt(jetzt);
        anspannungZeile.hidden = !a;
        if (a) {
            const wo = a.haltung && a.zeit ? { haltung: t('lage.' + a.haltung), zeit: t('anspannung.zeit.' + a.zeit), tage: zahl(a.tage ?? 0) } : {};
            if (a.zustand === 'stufe') { setzeText(anspannung, t('anspannung.' + a.stufe)); setzeText(anspannungDazu, t(a.vorlaeufig ? 'anspannung.dazu.vorlaeufig' : 'anspannung.dazu.stufe', wo)); }
            else if (a.zustand === 'sammeln') { setzeText(anspannung, t('anspannung.nochNicht')); setzeText(anspannungDazu, t('anspannung.dazu.sammeln', { ...wo, noetig: zahl(TAGE_MINDESTENS) })); }
            else if (a.zustand === 'warten') { setzeText(anspannung, '–'); setzeText(anspannungDazu, t('anspannung.dazu.warten', { dauer: uhrDauer(a.restS * 1000) })); }
            else if (a.zustand === 'ohne-lage') { setzeText(anspannung, '–'); setzeText(anspannungDazu, t('anspannung.dazu.ohneLage')); }
            else { setzeText(anspannung, t('hrv.nichtAuswertbar')); setzeText(anspannungDazu, t('anspannung.dazu.nichtAuswertbar')); }
        }
        if (q.akku === null) setzeText(akku, t('zeile.unbekannt')); else mitEinheit(akku, zahl(q.akku), t('einheit.prozent'));
        setzeText(gurt, q.art === 'uebung' ? t('uebung.geraet') : q.geraet.name || [q.geraet.hersteller, q.geraet.modell].filter(Boolean).join(' ') || t('zeile.unbekannt'));
        firmwareZeile.hidden = !q.geraet.firmware;
        setzeText(firmware, q.geraet.firmware ?? '');

        for (const name of ['lage', 'ekg']) {
            const stand = q.faehigkeiten[name], { wert, knopf } = zusatzTeile[name];
            knopf.hidden = stand === 'nein';
            knopf.disabled = app.startet[name] || q.zustand !== 'verbunden';
            setzeText(knopf, app.startet[name] ? t('zusatz.startet') : t(stand === 'laeuft' ? 'zusatz.aus' : stand === 'gesperrt' ? 'zusatz.nochmal' : 'zusatz.an'));
            setzeText(wert, stand === 'nein' || stand === 'gesperrt' ? t('zusatz.' + stand) : '');
        }
        lageZeile.hidden = !(q.faehigkeiten.lage === 'laeuft' && app.lage);
        if (!lageZeile.hidden) {
            const l = app.lageJetzt(jetzt);
            setzeText(lageZeile, l.haltung ? t('zusatz.lageWerte', { haltung: t('lage.' + l.haltung), ruhe: t(l.anteilRuhig >= 0.9 ? 'lage.ruhig' : 'lage.bewegt'), winkel: zahl(Math.round(l.neigungGrad)) }) : t('zusatz.lageWartet'));
        }
        ekgBlock.hidden = q.faehigkeiten.ekg !== 'laeuft';
        zusatz.hidden = q.faehigkeiten.ekg === 'nein' && q.faehigkeiten.lage === 'nein';
    };

    return {
        knoten: [
            // Zahl und Kurve: untereinander, auf dem quer gehaltenen Handy nebeneinander (app.css, „Handy quer“).
            el('div', { class: 'live-oben' },
                q.art === 'uebung' && el('div', { class: 'block live-marke', style: 'margin-bottom:10px' }, el('span', { class: 'uebung-marke', text: t('uebung.marke') })),
                el('div', { class: 'zahlzeile' }, zahlFeld, el('div', { class: 'zahl-einheit', text: t('live.einheit') })),
                pulsStreifen,
                el('div', { class: 'streifen-fuss' }, el('span', { text: t('live.fensterAnfang') }), el('span', { text: t('live.jetzt') }))),
            aufzeichnung,
            el('section', { style: 'margin-top:22px' }, wege),
            el('section', { class: 'block' },
                el('ul', { class: 'zeilen' },
                    el('li', {}, el('span', { class: 'was', text: t('zeile.abstand') }), abstand),
                    schwankungZeile,
                    anspannungZeile,
                    el('li', {}, el('span', { class: 'was', text: t('zeile.akku') }), akku),
                    el('li', {}, el('span', { class: 'was', text: t('zeile.gurt') }), gurt),
                    firmwareZeile)),
            zusatz,
            ekgBlock,
            el('section', { class: 'block' }, el('button', { class: 'knopf still', type: 'button', text: t('knopf.trennen'), beiClick: () => app.trenne() })),
        ],
        werte,
        ekg: () => { if (app.ekgPunkte.length) { ekgLeer.hidden = true; ekgSpur.setze(app.ekgPunkte, app.ekgPunkte.at(-1).t); } },
        entferne: () => { pulsSpur.entferne(); ekgSpur.entferne(); stoppeUhr(); },
    };
}
