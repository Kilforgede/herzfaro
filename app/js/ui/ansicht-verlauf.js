// Ansichten „Verlauf“ (alle Aufzeichnungen) und „Einzelansicht“ (eine Aufzeichnung mit Kurve, Zahlen, Marken).
// Gezeigt werden Messwerte und Umstände – keine Einordnung (AGENTS.md).
import { el, fuelle, setzeText } from './dom.js';
import { t, zahl, dauerLang, zeitpunkt, uhrzeit, datum, sprache, datumKurz, APP_NAME } from '../texte/index.js';
import { Spur } from './spur.js';
import { app } from '../app.js';
import { liesNachrichten, liesLage } from '../speicher/rekorder.js';
import { haltungsAbschnitte, meditationsProtokoll, kurztestProtokoll, ablaufProtokoll, text3015, schlafProtokoll, schlafZeiten } from '../bericht.js';
import { lageDerAufzeichnung, haltungsVerlauf } from '../kern/lage.js';
import { haltungBand } from './haltung-band.js';
import { schlafBild } from './schlaf-bild.js';
import { holeSchlafmodell, schlafPhasen } from './schlafmodell.js';
import { glaette, verdichte, zeitRaster, wertebereich } from '../kern/skala.js';
import { STILLE_MS, bildeSchlaege } from '../kern/schlagreihe.js';
import { klassifiziere, abschnitte, zeitKennzahlen, guete, KLASSE, ABSCHNITT_MS } from '../kern/kennzahlen.js';
import { blattAendern, blattLoeschen, markenZeit } from './blatt.js';
import { werteStehtestAus } from '../kern/stehtest.js';
import { aufrichtenAusLage } from '../kern/aufrichten.js';
import { tagesUebersicht } from '../kern/tage.js';
import { monatsBlatt, nachTagen, monatWeiter, tagSchluessel } from '../kern/kalender.js';
import { ortszeit, entpackeRuhe, ueblicheBereiche, zelleFuer, stufeFuer, TAGE_MINDESTENS, EINSCHWING_MS, FENSTER_MS } from '../kern/anspannung.js';
import { ekgBetrachter } from './ekg-betrachter.js';
import { pulsUmMarken } from '../kern/marken.js';
import { schlagabstaendeAlsText } from '../kern/rrdatei.js';
import { ladeHerunter } from './sichern.js';
import { pfeil } from './zeichen.js';
import { woerterDerAufzeichnungen, passtZuWort } from '../kern/schlagworte.js';

// Erklärungen zum Verfahren eingeklappt (Nutzer 07.12.2026: „Erklärtexte verbrauchen mehr Platz als Messwerte“) – ein Tipp klappt sie auf.
const erklaert = (...absaetze) => {
    const da = absaetze.flat().filter(Boolean);
    return da.length ? el('details', { class: 'erklaert' }, el('summary', { text: t('detail.erklaert') }), da.map((a) => el('p', { class: 'lauf leise klein', text: a }))) : null;
};

let verlaufTeil = 'aufzeichnungen';        // welcher Teil des Verlaufs zuletzt offen war: 'aufzeichnungen' | 'tage' | 'kalender'
let verlaufWort = '';                      // Filter der Liste: nur Aufzeichnungen mit dieser Bezeichnung oder diesem Schlagwort ('' = alle)

const zusatzwort = (schluessel) => el('span', { class: 'zusatzwort', text: t(schluessel) });

export function ansichtVerlauf() {
    const liste = el('div', {}, el('p', { class: 'block leise', text: t('verlauf.laedt') }));
    const schalter = el('div', { class: 'wahl', role: 'group', 'aria-label': t('verlauf.titel'), hidden: true });
    const berichtKnopf = el('ul', { class: 'liste wege', style: 'margin-bottom:6px', hidden: true }, el('li', {}, el('button', { type: 'button', beiClick: () => app.zeige('zeitraum') },
        el('span', { class: 'name', text: t('zeitraum.oeffnen') }), el('span', { class: 'rechts' }, pfeil()), el('span', { class: 'unten', text: t('zeitraum.oeffnen.dazu') }))));
    let gilt = true, spur = null;
    const zeichneSchalter = (neu) => fuelle(schalter, [['aufzeichnungen', t('verlauf.teil.aufzeichnungen')], ['tage', t('verlauf.teil.tage')], ['kalender', t('verlauf.teil.kalender')]].map(([wert, text]) =>
        el('button', { type: 'button', text, 'aria-pressed': String(verlaufTeil === wert), beiClick: () => { verlaufTeil = wert; neu(); } })));
    app.lager.listeAufzeichnungen().then(function zeige(koepfe) {
        if (!gilt) return;
        spur?.entferne(); spur = null;
        schalter.hidden = !koepfe.length; berichtKnopf.hidden = !koepfe.some((k) => k.status === 'fertig');
        zeichneSchalter(() => zeige(koepfe));
        if (koepfe.length && verlaufTeil === 'tage') { spur = zeichneTage(liste, koepfe); return; }
        if (koepfe.length && verlaufTeil === 'kalender') { zeichneKalender(liste, koepfe); return; }
        if (!koepfe.length) {
            fuelle(liste,
                el('section', { class: 'block' },
                    el('h2', { class: 'unter', text: t('verlauf.leer.titel') }),
                    el('p', { class: 'lauf leise', style: 'margin-top:8px', text: t('verlauf.leer.text') })),
                el('section', { class: 'block' }, el('button', { class: 'knopf', type: 'button', text: t('verlauf.zurMessung'), beiClick: () => app.zeige('messen') })));
            return;
        }
        // Filter: Bezeichnungen und Schlagworte als Leiste zum Antippen – erst sinnvoll, wenn es mindestens zwei verschiedene gibt.
        const woerter = woerterDerAufzeichnungen(koepfe);
        if (verlaufWort && !woerter.some((w) => passtZuWort({ art: w.wort }, verlaufWort))) verlaufWort = '';
        const filter = woerter.length >= 2 && el('div', { class: 'chips leiste', role: 'group', 'aria-label': t('verlauf.filter') },
            [{ wort: '', text: t('verlauf.filter.alle') }, ...woerter.map((w) => ({ wort: w.wort, text: `${w.wort} ${w.anzahl}` }))].map(({ wort, text }) =>
                el('button', { class: 'chip', type: 'button', text, 'aria-pressed': String(wort ? passtZuWort({ art: wort }, verlaufWort) : !verlaufWort),
                    beiClick: () => { verlaufWort = wort; zeige(koepfe); } })));
        const gezeigt = verlaufWort ? koepfe.filter((k) => passtZuWort(k, verlaufWort)) : koepfe;
        // Nach Tagen gegliedert: je Tag eine Überschrift, darunter die Aufzeichnungen mit Uhrzeit.
        const tage = new Map();
        for (const kopf of gezeigt) { const tag = datum(kopf.beginn); if (!tage.has(tag)) tage.set(tag, []); tage.get(tag).push(kopf); }
        fuelle(liste, filter || [], [...tage.entries()].map(([tag, eintraege]) => [
            el('h2', { class: 'tag', text: tag }),
            el('ul', { class: 'liste' }, eintraege.map(aufzeichnungsZeile)),
        ]));
    });
    return {
        knoten: [el('section', { class: 'block', style: 'margin-bottom:16px' }, el('h1', { class: 'titel', style: 'margin-bottom:14px', text: t('verlauf.titel') }), schalter), berichtKnopf, liste],
        entferne: () => { gilt = false; spur?.entferne(); },
    };
}

// Eine Aufzeichnung als Zeile der Liste: Bezeichnung, Dauer, Uhrzeit, Pulsspanne.
function aufzeichnungsZeile(kopf) {
    const laeuft = kopf.status === 'laeuft', z = kopf.zusammenfassung;
    return el('li', {}, el('button', { type: 'button', beiClick: () => (laeuft ? app.zeige('messen') : app.zeige('detail', kopf.id)) },
        el('span', { class: kopf.art ? 'name' : 'name ohne' }, kopf.art || t('verlauf.ohneNamen'),
            kopf.uebung && zusatzwort('verlauf.uebung'), kopf.quelleArt === 'datei' && zusatzwort('verlauf.datei'), kopf.unterbrochen && zusatzwort('verlauf.unterbrochen')),
        el('span', { class: 'rechts', text: laeuft ? t('verlauf.laeuft') : dauerLang(z?.dauerS ?? 0) }),
        // Untere Zeile über die ganze Breite: Sonst macht die Pulsspanne die rechte Spalte so breit, dass Name und Marken umbrechen.
        el('span', { class: 'unten-zeile' },
            el('span', { class: 'unten', text: [uhrzeit(kopf.beginn), ...(kopf.schlagworte ?? [])].join(' · ') }),
            el('span', { class: 'unten', text: z?.pulsMin != null ? t('verlauf.puls', { von: zahl(z.pulsMin), bis: zahl(z.pulsMax) }) : '' }))));
}

// Kalender: ein Monatsblatt (Montag bis Sonntag). Tage mit Aufzeichnung sind hervorgehoben und tragen einen Punkt je Aufzeichnung
// (höchstens vier); Tippen zeigt darunter die Aufzeichnungen des Tages. Es wird nichts gewertet – nur gezeigt, wann aufgezeichnet wurde.
let kalenderStand = null;       // { jahr, monat, tag } – zuletzt gezeigter Monat und gewählter Tag
function zeichneKalender(ziel, koepfe) {
    const tage = nachTagen(koepfe), juengster = [...tage.keys()].sort().at(-1), heute = ortszeit(Date.now()).tag;
    if (!kalenderStand || !tage.has(kalenderStand.tag)) { const [jahr, monat] = juengster.split('-').map(Number); kalenderStand = { jahr, monat: monat - 1, tag: juengster }; }
    const monatsName = new Intl.DateTimeFormat(sprache(), { month: 'long', year: 'numeric' }), wochentag = new Intl.DateTimeFormat(sprache(), { weekday: 'short' });
    const tagName = new Intl.DateTimeFormat(sprache(), { day: 'numeric', month: 'long' });
    const zeichne = () => {
        const { jahr, monat, tag } = kalenderStand, blatt = monatsBlatt(jahr, monat);
        const blaettere = (schritt) => { kalenderStand = { ...kalenderStand, ...monatWeiter(kalenderStand, schritt) }; zeichne(); };
        fuelle(ziel,
            el('section', { class: 'block' },
                el('div', { class: 'kalender-kopf' },
                    el('button', { class: 'kalender-pfeil', type: 'button', 'aria-label': t('kalender.zurueck'), text: '‹', beiClick: () => blaettere(-1) }),
                    el('h2', { class: 'unter', 'aria-live': 'polite', text: monatsName.format(new Date(jahr, monat, 1)) }),
                    el('button', { class: 'kalender-pfeil', type: 'button', 'aria-label': t('kalender.weiter'), text: '›', beiClick: () => blaettere(1) })),
                el('div', { class: 'kalender', role: 'group', 'aria-label': monatsName.format(new Date(jahr, monat, 1)) },
                    blatt[1].map((f) => el('span', { class: 'kalender-wochentag', 'aria-hidden': 'true', text: wochentag.format(f.mittag) })),
                    blatt.flat().map((f) => {
                        if (!f) return el('span', {});
                        const n = tage.get(f.schluessel)?.length ?? 0, klasse = 'kalender-tag' + (f.schluessel === heute ? ' heute' : '');
                        if (!n) return el('span', { class: klasse + ' leer' }, el('span', { text: String(f.tag) }));
                        return el('button', { class: klasse, type: 'button', 'aria-pressed': String(f.schluessel === tag), 'aria-label': t('kalender.tag', { tag: tagName.format(f.mittag), n: zahl(n) }),
                            beiClick: () => { kalenderStand = { ...kalenderStand, tag: f.schluessel }; zeichne(); } },
                            el('span', { text: String(f.tag) }), el('span', { class: 'kalender-punkte', 'aria-hidden': 'true', text: '•'.repeat(Math.min(4, n)) }));
                    }))),
            tage.has(tag) && tag.startsWith(tagSchluessel(jahr, monat, 1).slice(0, 7))
                ? [el('h2', { class: 'tag', text: datum(tage.get(tag)[0].beginn) }), el('ul', { class: 'liste' }, tage.get(tag).map(aufzeichnungsZeile))]
                : el('p', { class: 'block leise', style: 'margin-top:16px', text: t([...tage.keys()].some((s) => s.startsWith(tagSchluessel(jahr, monat, 1).slice(0, 7))) ? 'kalender.waehle' : 'kalender.monatLeer') }));
    };
    zeichne();
}

// Verlauf über Tage: je Tag eine Zeile aus den Köpfen der Aufzeichnungen (kern/tage.js) und – ab vier Tagen mit Werten – die
// Schwankung in Ruhe als Kurve über die Tage. Messwerte ohne Einordnung. Übungs-Aufzeichnungen zählen nur, solange es keine echten gibt.
function zeichneTage(ziel, koepfe) {
    const echte = koepfe.filter((k) => !k.uebung), tage = tagesUebersicht(echte.length ? echte : koepfe);
    // Nur abgeschlossene Aufzeichnungen zählen – läuft gerade die erste, sagen, warum hier noch nichts steht.
    if (!tage.length) { fuelle(ziel, el('section', { class: 'block' }, el('p', { class: 'lauf leise', text: t('tage.leer') }))); return null; }
    const haltung = ['aufrecht', 'liegend'].sort((a, b) => tage.filter((x) => x.ruhe[b]).length - tage.filter((x) => x.ruhe[a]).length)[0];
    const punkte = tage.filter((x) => x.ruhe[haltung]).map((x) => ({ t: x.mittag, w: x.ruhe[haltung].rmssd })).reverse();
    const TAG = 86_400_000, streifen = punkte.length >= 4 ? el('div', { class: 'streifen ekg' }) : null;
    const ruheText = (x) => ['aufrecht', 'liegend'].filter((h) => x.ruhe[h]).map((h) => t('tage.ruhe.wert', { haltung: t('lage.' + h), rmssd: zahl(Math.round(x.ruhe[h].rmssd)), n: zahl(x.ruhe[h].fenster) })).join(', ');
    fuelle(ziel,
        streifen && [el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('tage.kurve', { haltung: t('lage.' + haltung) }) })), streifen,
            el('div', { class: 'streifen-fuss', style: 'padding-left:44px' }, el('span', { text: datumKurz(punkte[0].t, true) }), el('span', { text: datumKurz(punkte.at(-1).t, true) })),
            el('p', { class: 'block leise klein', style: 'margin-top:8px', text: t('tage.kurve.text') })],
        tage.map((x) => [
            el('h2', { class: 'tag', text: datum(x.mittag) }),
            el('section', { class: 'block' }, el('ul', { class: 'zeilen' },
                el('li', {}, el('span', { class: 'was', text: t('tage.aufgezeichnet') }), el('span', { class: 'wert', text: x.aufzeichnungen ? t('tage.aufgezeichnet.wert', { n: zahl(x.aufzeichnungen), dauer: dauerLang(x.dauerS) }) : '–' })),
                x.pulsMin !== null && el('li', {}, el('span', { class: 'was', text: t('tage.puls') }), el('span', { class: 'wert', text: t('hrv.vonBis', { von: zahl(x.pulsMin), bis: zahl(x.pulsMax) }) })),
                (x.ruhe.aufrecht || x.ruhe.liegend) && el('li', {}, el('span', { class: 'was', text: t('tage.ruhe') }), el('span', { class: 'wert', text: ruheText(x) })),
                x.schlaf.length > 0 && el('li', {}, el('span', { class: 'was', text: t('tage.schlaf') }), el('span', { class: 'wert', text: x.schlaf.map((s) => t(s.imBett ? 'tage.schlaf.bett' : 'tage.schlaf.wert', { von: uhrzeit(s.von), bis: uhrzeit(s.bis), dauer: dauerLang((s.bis - s.von) / 1000) })).join('; ') })),
                x.marken > 0 && el('li', {}, el('span', { class: 'was', text: t('detail.marken') }), el('span', { class: 'wert', text: zahl(x.marken) })))),
        ]));
    if (!streifen) return null;
    const spanne = Math.max(7 * TAG, punkte.at(-1).t - punkte[0].t + TAG);
    const spur = new Spur(streifen, { fensterMs: spanne, zeitFein: TAG, zeitKraeftig: 7 * TAG, wertFein: 5, wertKraeftig: 10, mindestSpanne: 40, lueckeMs: 1.5 * TAG,
        endpunkt: false, randLinks: 44, farbe: '--spur-2', name: t('tage.kurve', { haltung: t('lage.' + haltung) }), achsenText: (w) => zahl(w), zeigerText: (p) => `${zahl(Math.round(p.w))} ms – ${datumKurz(p.t, true)}` });
    spur.setze(punkte, punkte.at(-1).t + TAG / 2);
    return spur;
}

// Anzeige „Anspannung“ zur Ruhemessung (Ausnahme fürs Wohlbefinden, AGENTS.md): Wert der Messung im Vergleich mit dem eigenen
// üblichen Bereich derselben Haltung und Tageszeit – nur in der Einzelansicht, nie im Bericht für den Arzt.
function anspannungDerRuhemessung(kopf) {
    if (!app.einstellungen.anspannung) return null;
    // Mit Lagesensor kann es mehrere Ruhe-Fenster geben – gemeint ist das in der Messzeit (90 s nach Beginn, 2 Minuten).
    const mitte = kopf.test.beginn + EINSCHWING_MS + FENSTER_MS / 2;
    const f = entpackeRuhe(kopf.ruhe).filter((x) => Math.abs(x.t - mitte) <= FENSTER_MS / 2).sort((a, b) => Math.abs(a.t - mitte) - Math.abs(b.t - mitte))[0];
    if (!f) return null;
    const alle = (kopf.uebung ? app.ruheFenster?.uebung : app.ruheFenster?.echt) ?? [], zeit = ortszeit(f.t).zeit;
    // Verglichen wird wie in der laufenden Anzeige mit dem Bereich aus den Werten davor – ohne diese Messung selbst und ohne spätere.
    const eintrag = ueblicheBereiche(alle.filter((x) => x.t < f.t), f.t - 1).get(zelleFuer(f.haltung, zeit));
    const wo = { haltung: t('lage.' + f.haltung), zeit: t('anspannung.zeit.' + zeit), tage: zahl(eintrag?.tage ?? 0) };
    if (!eintrag?.bereich) return { wert: t('anspannung.nochNicht'), dazu: t('anspannung.dazu.sammeln', { ...wo, noetig: zahl(TAGE_MINDESTENS) }) };
    return { wert: t('anspannung.' + stufeFuer(f.ln, eintrag.bereich)), dazu: t(eintrag.bereich.vorlaeufig ? 'anspannung.dazu.vorlaeufig' : 'anspannung.dazu.stufe', wo) };
}

// Messprotokoll der geführten Messung „Liegen und Stehen“: Messwerte mit Verfahren – keine Schwelle, keine Einordnung.
function abschnittProtokoll(kopf, nachrichten) {
    const test = kopf.test, e = werteStehtestAus(nachrichten, test);
    const rund = (w) => zahl(Math.round(w));
    const mitVorzeichen = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));
    const zeile = (was, wert, einheit) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert' }, String(wert), einheit && el('small', { text: einheit })));
    const nichts = t('hrv.nichtAuswertbar');
    const blutdruck = test.blutdruck.map((b) => {
        const seit = test.stehenAb && b.t >= test.stehenAb ? Math.round((b.t - test.stehenAb) / 1000) : null;
        return `${zahl(b.sys)}/${zahl(b.dia)} ${seit === null ? t('protokoll.blutdruck.liegen') : t('protokoll.blutdruck.stehen', { min: zahl(Math.floor(seit / 60)), s: zahl(seit % 60) })}`;
    });
    return [
        el('section', { class: 'block' },
            el('h2', { class: 'unter', text: t('protokoll.titel') }),
            test.abgebrochen && el('p', { class: 'lauf', style: 'margin-top:6px', text: t('protokoll.abgebrochen') + (test.abbruchGrund ? ` (${test.abbruchGrund === 'ohne-tipp' ? t('test.abbruch.ohneTipp', { n: zahl(10) }) : test.abbruchGrund})` : '') })),
        el('section', { class: 'block', style: 'margin-top:10px' },
            el('ul', { class: 'zeilen' },
                zeile(t('protokoll.variante'), t('test.variante.' + test.variante)),
                zeile(t('protokoll.liegen'), dauerLang(e.liegenDauerS)),
                test.stehenAb && zeile(t('protokoll.gestanden'), dauerLang(e.stehenDauerS)),
                zeile(t('protokoll.liegepuls'), e.liegen.puls === null ? nichts : rund(e.liegen.puls), e.liegen.puls !== null && t('einheit.jeMinute')),
                e.minuten.map((m) => zeile(m.minute === 1 ? t('protokoll.minute1') : t('protokoll.minute', { n: zahl(m.minute) }),
                    m.puls === null ? nichts : m.aenderung === null ? rund(m.puls) : t('protokoll.aenderung', { puls: rund(m.puls), aenderung: mitVorzeichen(m.aenderung) }))),
                e.groessteAenderung && zeile(t('protokoll.groesste'), t('protokoll.groesste.wert', { aenderung: mitVorzeichen(e.groessteAenderung.wert), minute: zahl(e.groessteAenderung.minute) })),
                e.anfang.hoechsterPuls !== null && zeile(t('protokoll.anfang'), t('protokoll.anfang.wert', { puls: zahl(e.anfang.hoechsterPuls), s: zahl(e.anfang.nachS) })),
                e.v3015 && zeile(t('protokoll.3015'), text3015(e.v3015)),
                zeile(t('protokoll.blutdruck'), blutdruck.length ? blutdruck.join('; ') : t('protokoll.blutdruck.keiner')),
                zeile(t('protokoll.umstaende'), test.umstaende.length ? test.umstaende.map((u) => { const text = t('test.umstand.' + u); return text.startsWith('test.umstand.') ? u : text; }).join('; ') : t('protokoll.umstaende.keine'))),
            erklaert(t('protokoll.verfahren'), e.v3015 && t('protokoll.3015.verfahren'))),
    ];
}

const mitte = (werte) => { const s = [...werte].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// Schwankung von Schlag zu Schlag: Messwerte mit Verfahren, ohne Einordnung. Liefert den Abschnitt und (bei langen Aufzeichnungen) eine Kurve.
function abschnittSchwankung(nachrichten, beginn, spanne, rasterZeit, reihe = bildeSchlaege(nachrichten)) {
    const zeile = (was, wert, einheit) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert' }, String(wert), einheit && el('small', { text: einheit })));
    const kopf = [el('h2', { class: 'unter', text: t('hrv.titel') }), erklaert(t('hrv.erklaerung'))];
    if (!reihe.t.length) return { knoten: el('section', { class: 'block' }, kopf, el('p', { class: 'leise', style: 'margin-top:10px', text: t('hrv.fehlt') })) };

    const klasse = klassifiziere(reihe.rrMs, reihe.nachLuecke);
    const teile = abschnitte(reihe, klasse), brauchbar = teile.filter((x) => x.guete !== 'nicht-auswertbar');
    const ausgenommen = klasse.reduce((s, k) => s + (k !== KLASSE.gut ? 1 : 0), 0);
    const zeilen = [];
    if (brauchbar.length) {
        const rmssd = brauchbar.map((x) => x.rmssd), sdnn = brauchbar.map((x) => x.sdnn);
        zeilen.push(zeile(t('hrv.rmssd5'), zahl(Math.round(mitte(rmssd))), t('einheit.ms')));
        if (brauchbar.length > 1) zeilen.push(zeile(t('hrv.rmssdSpanne'), t('hrv.vonBis', { von: zahl(Math.round(Math.min(...rmssd))), bis: zahl(Math.round(Math.max(...rmssd))) }), t('einheit.ms')));
        zeilen.push(zeile(t('hrv.sdnn5'), zahl(Math.round(mitte(sdnn))), t('einheit.ms')));
        zeilen.push(zeile(t('hrv.abschnitte'), t('hrv.nVon', { n: zahl(brauchbar.length), gesamt: zahl(teile.length) })));
    } else {
        // Kürzer als 5 Minuten (oder kein Abschnitt auswertbar): Werte über die ganze Aufzeichnung – mit ihrer Dauer, weil sie davon abhängen.
        const k = zeitKennzahlen(reihe.rrMs, klasse, reihe.nachLuecke), dauerS = (reihe.t.at(-1) - reihe.t[0]) / 1000;
        if (dauerS >= 60 && guete(k) !== 'nicht-auswertbar') {
            zeilen.push(zeile(t('hrv.rmssdGanz', { dauer: dauerLang(dauerS) }), zahl(Math.round(k.rmssd)), t('einheit.ms')));
            zeilen.push(zeile(t('hrv.sdnnGanz', { dauer: dauerLang(dauerS) }), zahl(Math.round(k.sdnn)), t('einheit.ms')));
        }
    }
    zeilen.push(zeile(t('hrv.ausgenommen'), t('hrv.nVonAnteil', { n: zahl(ausgenommen), gesamt: zahl(klasse.length), anteil: zahl((100 * ausgenommen) / klasse.length, 1) })));

    // Kurve erst ab vier auswertbaren Abschnitten: darunter sagt sie nichts, was nicht in den Zeilen steht.
    let streifen = null, spur = null, zeichne = () => {};
    if (brauchbar.length >= 4) {
        streifen = el('div', { class: 'streifen ekg' });
        spur = new Spur(streifen, {
            fensterMs: spanne, zeitFein: rasterZeit.fein, zeitKraeftig: rasterZeit.kraeftig, wertFein: 5, wertKraeftig: 10, mindestSpanne: 40, lueckeMs: ABSCHNITT_MS * 1.5,
            endpunkt: false, randLinks: 44, farbe: '--spur-2', name: t('hrv.kurveName'), achsenText: (w) => zahl(w),
            zeigerText: (p) => `${zahl(Math.round(p.w))} ms – ${uhrzeit(p.t)}`,
        });
        zeichne = () => spur.setze(brauchbar.map((x) => ({ t: (x.von + x.bis) / 2, w: x.rmssd })), beginn + spanne);
    }
    return {
        knoten: [
            el('section', { class: 'block' }, kopf),
            streifen, streifen && el('div', { class: 'streifen-fuss', style: 'padding-left:44px' }, el('span', { text: t('hrv.kurveFuss') })),
            el('section', { class: 'block', style: streifen ? '' : 'margin-top:10px' },
                zeilen.length > 1 ? null : el('p', { class: 'leise', style: 'margin-bottom:10px', text: t('hrv.zuKurz') }),
                el('ul', { class: 'zeilen' }, zeilen),
                erklaert(t('hrv.verfahren'))),
        ],
        zeichne, entferne: () => spur?.entferne(),
    };
}

export function ansichtDetail(id) {
    const rumpf = el('div', {}, el('p', { class: 'block leise', text: t('detail.laedt') }));
    let gilt = true, spur = null, schwankung = null, betrachter = null;
    const markenSpuren = new Map();          // aufgeklappte Marken: Feld → Kurve

    (async () => {
        const kopf = await app.lager.liesAufzeichnung(id);
        if (!gilt) return;
        if (!kopf) { fuelle(rumpf, el('p', { class: 'block', text: t('detail.fehlt') })); return; }
        const nachrichten = await liesNachrichten(app.lager, id), lage = kopf.hat?.lage ? await liesLage(app.lager, id) : [];
        if (!gilt) return;
        const lageIn = lageDerAufzeichnung(lage, kopf.beginn, kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn);
        const schlafmodell = (lageIn.length || kopf.langzeit?.nacht) && (kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn) - kopf.beginn > 3 * 3600_000 ? await holeSchlafmodell() : null;
        if (!gilt) return;
        // Die Schlagfolge einmal für die ganze Ansicht (am Handy über eine halbe Sekunde je 20 Stunden)
        const reihe = bildeSchlaege(nachrichten);
        const schlafphasen = schlafmodell ? await schlafPhasen(schlafmodell, id, reihe, schlafZeiten(kopf, nachrichten, lageIn, reihe),
            { kopf, speichere: (teil) => app.lager.aendereAufzeichnung(id, teil) }) : null;
        if (!gilt) return;
        const z = kopf.zusammenfassung, haltung = haltungsAbschnitte(lageIn, nachrichten);
        // Puls nach dem Aufrichten (kern/aufrichten.js) – nicht bei „Liegen und Stehen“, das hat sein eigenes Protokoll.
        const aufrichten = haltung.length > 1 && kopf.test?.art !== 'stehen' && kopf.test?.art !== 'ablauf' ? aufrichtenAusLage(nachrichten, lageIn) : [];
        // Was der EKG-Betrachter zeigt, steht in der Pulskurve oben blass hinterlegt (Nutzer 08.12.2026: EKG und Kurve genau zuordnen).
        let ekgFenster = null, ausschnitt = null;
        betrachter = kopf.hat?.ekg ? ekgBetrachter(kopf, { beiFenster: (a, b) => { ekgFenster = { von: a, bis: b }; if (ausschnitt) zeigeAusschnitt(...ausschnitt); } }) : null;
        const punkte = nachrichten.filter((n) => n.puls > 0).map((n) => ({ t: n.t, w: n.puls }));
        const ende = kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn;
        const spanne = Math.max(60_000, ende - kopf.beginn);
        const raster = zeitRaster(spanne);

        const streifen = el('div', { class: 'streifen verlauf' });
        if (!punkte.length) streifen.append(el('div', { class: 'streifen-leer', text: t('detail.kurveLeer') }));
        // Tipp auf die Kurve: Knopf „EKG hier ansehen“ – springt im EKG-Betrachter genau an diese Uhrzeit (nur mit EKG).
        const ekgHier = el('div', { class: 'block', hidden: true, style: 'margin-top:8px' });
        const zeigeEkgHier = (zeit) => {
            if (!betrachter) return;
            fuelle(ekgHier, el('button', { class: 'knopf still', type: 'button', text: t('detail.ekgHier', { zeit: uhrzeit(zeit, true) }), beiClick: () => betrachter.zeige(zeit) }));
            ekgHier.hidden = false;
        };
        spur = new Spur(streifen, { zeitText: (z, sek) => uhrzeit(z, sek), beiTipp: zeigeEkgHier,
            fensterMs: spanne, zeitFein: raster.fein, zeitKraeftig: raster.kraeftig, wertFein: 5, wertKraeftig: 10, mindestSpanne: 40, lueckeMs: Infinity,
            endpunkt: false, randLinks: 44, name: t('detail.kurveName'), achsenText: (w) => zahl(w),
            zeigerText: (p) => `${zahl(p.w)} – ${uhrzeit(p.t, true)}`,
        });

        schwankung = kopf.hat?.abstaende || nachrichten.some((n) => n.rr.length) ? abschnittSchwankung(nachrichten, kopf.beginn, spanne, raster, reihe) : null;

        // Ausschnitt der Kurve: ganze Aufzeichnung oder eine Uhrstunde groß (Nutzer 08.12.2026: lange Kurven sind sonst ein „Brei“).
        const fussVon = el('span', { text: uhrzeit(kopf.beginn) }), fussBis = el('span', { text: uhrzeit(kopf.beginn + spanne) });
        const bandPlatz = el('div', { class: 'band-platz' }), haltungKurve = lageIn.length ? haltungsVerlauf(lageIn) : [];
        const zeigeAusschnitt = (von, bis) => {
            const r = zeitRaster(bis - von);
            spur.setzeFenster(bis - von, r.fein, r.kraeftig);
            const dicht = glaette(punkte, { von, bis, spalten: Math.max(200, spur.breite - 44), lueckeMs: STILLE_MS });
            ausschnitt = [von, bis];
            spur.setze(dicht.punkte, bis, { luecken: dicht.luecken, marken: kopf.marken.map((m, i) => ({ ...m, nr: i + 1 })).filter((m) => m.t >= von && m.t <= bis), hinterlegt: ekgFenster ? [ekgFenster] : [] });
            setzeText(fussVon, uhrzeit(von)); setzeText(fussBis, uhrzeit(bis));
            fuelle(bandPlatz, haltungBand(haltungKurve, von, bis, 44));
            const unterschrift = rumpf.querySelector('.kaestchen-text');
            if (unterschrift) setzeText(unterschrift, `${t('detail.kaestchen', { zeit: dauerLang(r.fein / 1000), wert: zahl(5) })} ${(dicht.eimerMs ? t('kurve.glatt', { eimer: dauerLang(dicht.eimerMs / 1000) }) : t('kurve.roh'))}${ekgFenster ? ' ' + t('detail.ekgHinterlegt') : ''}`);
        };
        const stundenWahl = [];
        if (spanne > 90 * 60_000 && punkte.length > 1) {
            const erste = new Date(kopf.beginn); erste.setMinutes(0, 0, 0);
            for (let v = erste.getTime(); v < kopf.beginn + spanne && stundenWahl.length < 49; v += 3600_000) stundenWahl.push(v);
        }
        const ausschnittWahl = stundenWahl.length > 0 && el('div', { class: 'block chips', role: 'group', 'aria-label': t('detail.ausschnitt'), style: 'margin-top:10px' },
            [['alles', t('detail.ausschnitt.alles')], ...stundenWahl.map((v) => [String(v), `${uhrzeit(v)}–${uhrzeit(v + 3600_000)}`])].map(([wert, text]) =>
                el('button', { class: 'chip', type: 'button', text, 'aria-pressed': String(wert === 'alles'), beiClick: (e) => {
                    for (const k of e.currentTarget.parentNode.children) k.setAttribute('aria-pressed', String(k === e.currentTarget));
                    if (wert === 'alles') zeigeAusschnitt(kopf.beginn, kopf.beginn + spanne); else zeigeAusschnitt(Number(wert), Number(wert) + 3600_000);
                } })));

        const zeile = (was, wert, einheit) => wert !== null && wert !== undefined && wert !== '' &&
            el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert' }, String(wert), einheit && el('small', { text: einheit })));
        const gurt = kopf.uebung ? t('uebung.geraet') : kopf.quelleArt === 'datei' ? t('fremd.geraet', { name: kopf.datei?.name || kopf.geraet?.name || '' })
            : [kopf.geraet?.hersteller, kopf.geraet?.modell].filter(Boolean).join(' ') || kopf.geraet?.name;

        // Aufgeklappte Marke (Nutzer 08.12.2026: „einige Zeit vor und nach dem Marker alle Daten als Graphen“).
        const MARKE_UM_MS = 5 * 60_000;
        let haltungen = null, markenBereich;
        const oeffneMarke = (feld, m, i) => {
            if (haltungen === null) haltungen = haltungsVerlauf(lageIn);
            if (markenBereich === undefined) {
                let min = Infinity, max = -Infinity;
                for (const p of punkte) { if (p.w < min) min = p.w; if (p.w > max) max = p.w; }
                markenBereich = punkte.length > 1 ? wertebereich(min, max, { schritt: 20, mindestSpanne: 40 }) : null;
            }
            const von = m.t - MARKE_UM_MS, bis = m.t + MARKE_UM_MS, teil = punkte.filter((p) => p.t >= von - STILLE_MS && p.t <= bis);
            const platz = el('div', { class: 'streifen stunde' });
            const h = haltungen.filter((x) => x.bis > von && x.von < bis);
            fuelle(feld, el('p', { class: 'leise klein', text: t('bericht.marken.kurve', { von: uhrzeit(von), bis: uhrzeit(bis) }) }),
                teil.length > 1 && markenBereich ? platz : el('p', { class: 'leise', text: t('marken.keinPuls') }),
                h.length > 0 && el('p', { class: 'leise klein', style: 'margin-top:6px', text: t('marken.haltung', { liste: h.map((x) => `${t('lage.' + x.haltung)} ${uhrzeit(Math.max(x.von, von))}–${uhrzeit(Math.min(x.bis, bis))}`).join(' · ') }) }),
                betrachter && el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('marken.ekgZeigen'), beiClick: () => betrachter.zeige(m.t) }));
            if (!(teil.length > 1 && markenBereich)) return;
            const spur = new Spur(platz, { zeitText: (z, sek) => uhrzeit(z, sek), fensterMs: bis - von, zeitFein: 60_000, zeitKraeftig: 5 * 60_000, wertFein: 10, wertKraeftig: 20, mindestSpanne: 40, bereich: markenBereich,
                lueckeMs: Infinity, endpunkt: false, randLinks: 36, name: t('bericht.marken.kurve', { von: uhrzeit(von), bis: uhrzeit(bis) }), achsenText: (w) => zahl(w), zeigerText: (p) => `${zahl(p.w)} – ${uhrzeit(p.t, true)}` });
            const dicht = verdichte(teil, { von, bis, spalten: Math.max(200, spur.breite - 36), lueckeMs: STILLE_MS });       // ungeglättet (Nutzer 08.12.2026)
            spur.setze(dicht.punkte, bis, { luecken: dicht.luecken, marken: kopf.marken.map((x, j) => ({ ...x, nr: j + 1 })).filter((x) => x.t >= von && x.t <= bis) });
            markenSpuren.set(feld, spur);
        };
        const schliesseMarke = (feld) => { markenSpuren.get(feld)?.entferne(); markenSpuren.delete(feld); fuelle(feld); };
        fuelle(rumpf,
            el('section', { class: 'block' },
                el('button', { class: 'textknopf', type: 'button', text: t('detail.zurueck'), beiClick: () => app.zeige('verlauf') }),
                el('h1', { class: kopf.art ? 'titel' : 'titel leise' }, kopf.art || t('verlauf.ohneNamen'), kopf.uebung && zusatzwort('verlauf.uebung'), kopf.quelleArt === 'datei' && zusatzwort('verlauf.datei')),
                el('p', { class: 'leise', style: 'margin-top:4px', text: zeitpunkt(kopf.beginn) }),
                kopf.schlagworte?.length > 0 && el('p', { class: 'woerter', 'aria-label': t('bericht.schlagworte') }, kopf.schlagworte.map((w) => el('span', { text: w })))),
            kopf.unterbrochen && el('p', { class: 'block leise klein', text: t('detail.unterbrochen') }),
            streifen,
            bandPlatz, ekgHier,
            el('div', { class: 'streifen-fuss', style: 'padding-left:44px' }, fussVon, fussBis),
            ausschnittWahl,
            el('p', { class: 'block leise klein kaestchen-text', style: 'margin-top:8px', text: t('detail.kaestchen', { zeit: dauerLang(raster.fein / 1000), wert: zahl(5) }) }),
            el('section', { class: 'block' },
                el('ul', { class: 'zeilen' },
                    zeile(t('detail.dauer'), dauerLang(z?.dauerS ?? 0)),
                    zeile(t('detail.pulsNiedrig'), z?.pulsMin != null ? zahl(z.pulsMin) : null, t('einheit.jeMinute')),
                    zeile(t('detail.pulsMittel'), z?.pulsMittel != null ? zahl(z.pulsMittel) : null, t('einheit.jeMinute')),
                    zeile(t('detail.pulsHoch'), z?.pulsMax != null ? zahl(z.pulsMax) : null, t('einheit.jeMinute')),
                    zeile(t('detail.schlaege'), z?.mitAbstaenden ? zahl(z.schlaege) : null),
                    zeile(t('detail.stille'), z ? (z.stilleAnzahl ? t('detail.stille.wert', { dauer: dauerLang(z.stilleS), n: zahl(z.stilleAnzahl) }) : t('detail.stille.keine')) : null),
                    zeile(t('bericht.nachgeliefert'), kopf.nachgeliefert?.length ? t('bericht.nachgeliefert.wert', { n: zahl(kopf.nachgeliefert.length), dauer: dauerLang(kopf.nachgeliefert.reduce((s, n) => s + (n.bis - n.von), 0) / 1000) }) : null),
                    zeile(t('detail.gurt'), gurt))),
            kopf.test?.art === 'stehen' && abschnittProtokoll(kopf, nachrichten),
            (kopf.test?.art === 'ruhe' || kopf.test?.art === 'atmen') && (() => {
                const p = kurztestProtokoll(kopf, nachrichten), stand = kopf.test.art === 'ruhe' ? anspannungDerRuhemessung(kopf) : null;
                return el('section', { class: 'block' },
                    el('h2', { class: 'unter', style: 'margin-bottom:8px', text: p.titel }),
                    el('ul', { class: 'zeilen' }, p.zeilen.map(([was, wert]) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert', text: wert }))),
                        stand && el('li', {}, el('span', { class: 'was' }, t('anspannung.titel'), el('small', { class: 'dazu', text: stand.dazu })), el('span', { class: 'wert', text: stand.wert }))),
                    p.tabelle && el('ol', { class: 'marken-liste', style: 'margin-top:10px' }, p.tabelle.zeilen.map(([nr, lang, kurz, unterschied]) => el('li', {},
                        el('span', { class: 'zeit', text: t('kurz.atmen.zeile.zug', { n: nr }) }),
                        el('span', { class: 'text', text: kurz === '–' ? lang : t('kurz.atmen.zeile', { lang, kurz, unterschied }) })))),
                    erklaert(p.text));
            })(),
            // Eigener Ablauf: dieselben Abschnitte wie im Bericht, Tabellen als Zeilenliste (auf dem Handy lesbarer als Spalten).
            kopf.test?.art === 'ablauf' && ablaufProtokoll(kopf, nachrichten).map((p) => el('section', { class: 'block' },
                el('h2', { class: 'unter', style: 'margin-bottom:8px', text: p.titel }),
                p.zeilen?.length > 0 && el('ul', { class: 'zeilen' }, p.zeilen.map(([was, wert]) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert', text: wert })))),
                p.tabelle && el('ol', { class: 'marken-liste ohne-nummer', style: 'margin-top:10px' }, p.tabelle.zeilen.map((z) => el('li', {},
                    el('span', { class: 'zeit', text: z[0] }),
                    el('span', { class: 'text', text: z.slice(1).map((w, k) => (k === 0 ? w : `${p.tabelle.kopf[k + 1]}: ${w}`)).join(' · ') })))),
                erklaert(p.text))),
            kopf.meditation && (() => {
                const p = meditationsProtokoll(kopf, nachrichten);
                return el('section', { class: 'block' },
                    el('h2', { class: 'unter', style: 'margin-bottom:8px', text: p.titel }),
                    el('ul', { class: 'zeilen' }, p.zeilen.map(([was, wert]) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert', text: wert })))),
                    p.tabelle && el('ol', { class: 'marken-liste', style: 'margin-top:10px' }, p.tabelle.zeilen.map(([minute, puls, rmssd]) => el('li', {},
                        el('span', { class: 'zeit', text: t('meditation.zeile.minute', { n: minute }) }), el('span', { class: 'text', text: t('meditation.zeile', { puls, rmssd }) })))),
                    erklaert(p.text[0]));
            })(),
            haltung.length > 0 && el('section', { class: 'block' },
                el('h2', { class: 'unter', text: t('haltung.titel') }),
                el('ol', { class: 'marken-liste' }, haltung.slice(0, 12).map((h) => el('li', {},
                    el('span', { class: 'zeit', text: uhrzeit(h.von, true) }),
                    el('span', { class: 'text', text: t('haltung.zeile', { haltung: t('lage.' + h.haltung), dauer: dauerLang((h.bis - h.von) / 1000), puls: h.puls === null ? '–' : zahl(Math.round(h.puls)) }) })))),
                haltung.length > 12 && el('p', { class: 'leise klein', style: 'margin-top:6px', text: t('haltung.mehr', { n: zahl(haltung.length - 12) }) }),
                erklaert(t('haltung.kurz'))),
            aufrichten.length > 0 && el('section', { class: 'block' },
                el('h2', { class: 'unter', text: t('aufrichten.titel') }),
                el('ol', { class: 'marken-liste' }, aufrichten.slice(0, 12).map((a) => {
                    const m = [...a.minuten].reverse().find((x) => [10, 5, 3, 1].includes(x.minute) && x.puls !== null);
                    const zeichen = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));
                    return el('li', {}, el('span', { class: 'zeit', text: uhrzeit(a.t) }),
                        el('span', { class: 'text', text: a.liegepuls === null || !m ? t('aufrichten.zeile.ohne', { dauer: dauerLang(a.aufrechtS) })
                            : t('aufrichten.zeile', { liegen: zahl(Math.round(a.liegepuls)), minute: zahl(m.minute), puls: zahl(Math.round(m.puls)), aenderung: zeichen(m.aenderung) }) }));
                })),
                aufrichten.length > 12 && el('p', { class: 'leise klein', style: 'margin-top:6px', text: t('haltung.mehr', { n: zahl(aufrichten.length - 12) }) }),
                erklaert(t('aufrichten.kurz'))),
            (() => {
                // Schlaf, geschätzt aus Liegen und Ruhe – automatisch bei Aufzeichnungen über 3 Stunden (wie im Bericht).
                const p = schlafProtokoll(kopf, nachrichten, lageIn, reihe, schlafmodell, schlafphasen);
                return p && el('section', { class: 'block' },
                    el('h2', { class: 'unter', style: 'margin-bottom:8px', text: p.titel }),
                    el('ul', { class: 'zeilen' }, p.zeilen.map(([was, wert]) => el('li', {}, el('span', { class: 'was', text: was }), el('span', { class: 'wert', text: wert })))),
                    p.bilder.map((b) => el('figure', { class: 'schlaf-figur' }, el('figcaption', { class: 'klein leise', text: b.titel }), schlafBild(b.phasen, b.vier))),
                    p.text.length > 0 && erklaert(t('schlaf.kurz'), p.bilder.length > 0 && t('schlaf.phasen.kurz')));
            })(),
            schwankung?.knoten,
            el('section', { class: 'block' },
                el('h2', { class: 'unter', text: t('detail.marken') }),
                // Je Marke der Puls davor, dabei und danach (kern/marken.js, wie im Bericht); mit EKG springt ein Tipp dorthin.
                kopf.marken.length
                    ? el('ol', { class: 'marken-liste' }, pulsUmMarken(nachrichten, lageIn, kopf.marken).map((m, i) => {
                        const w = (x) => (x === null ? '–' : zahl(Math.round(x)));
                        const inhalt = [el('span', { class: 'zeit', text: markenZeit(kopf.marken[i]) }),
                            el('span', { class: 'text' }, m.text, el('small', { class: 'dazu', text: t('marken.puls', { davor: w(m.davor), um: w(m.um), danach: w(m.danach) }) }))];
                        // Ein Tipp klappt die Marke auf: Pulskurve 5 min davor bis 5 min danach, Haltung, Knopf zum EKG (wie im Bericht).
                        const feld = el('div', { class: 'marke-auf', hidden: true });
                        const knopf = el('button', { class: 'marke-knopf', type: 'button', 'aria-expanded': 'false', beiClick: () => {
                            const auf = feld.hidden;
                            feld.hidden = !auf; knopf.setAttribute('aria-expanded', String(auf));
                            if (auf) oeffneMarke(feld, m, i); else schliesseMarke(feld);
                        } }, inhalt);
                        return el('li', {}, knopf, feld);
                    }))
                    : el('p', { class: 'leise', style: 'margin-top:6px', text: t('detail.keineMarken') })),
            betrachter?.knoten,
            kopf.notiz && el('section', { class: 'block' }, el('h2', { class: 'unter', text: t('detail.notiz') }), el('p', { class: 'notiz lauf', style: 'margin-top:6px', text: kopf.notiz })),
            el('section', { class: 'block knopfreihe' },
                el('button', { class: 'knopf', type: 'button', text: t('bericht.knopf'), beiClick: () => app.zeige('bericht', kopf.id) }),
                el('button', { class: 'knopf still', type: 'button', text: t('detail.aendern'), beiClick: () => blattAendern(kopf) }),
                // Schlagabstände als Textdatei für ein Auswerteprogramm (kern/rrdatei.js) – nur, wenn es welche gibt.
                z?.mitAbstaenden && el('button', { class: 'textknopf', type: 'button', text: t('rrdatei.knopf'), beiClick: () => {
                    const { text } = schlagabstaendeAlsText(nachrichten, { beginn: kopf.beginn, kopfzeilen: [
                        t('rrdatei.kopf', { app: APP_NAME, art: kopf.art || t('verlauf.ohneNamen'), beginn: zeitpunkt(kopf.beginn) }),
                        t('rrdatei.spalten'), kopf.uebung ? t('uebung.marke') : t('rrdatei.geraet', { name: [kopf.geraet?.hersteller, kopf.geraet?.modell].filter(Boolean).join(' ') || kopf.geraet?.name || t('zeile.unbekannt') })] });
                    const d = new Date(kopf.beginn), zwei = (n) => String(n).padStart(2, '0');
                    ladeHerunter(new TextEncoder().encode(text), `${APP_NAME.toLowerCase()}-schlagabstaende-${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}_${zwei(d.getHours())}-${zwei(d.getMinutes())}-${zwei(d.getSeconds())}.txt`, 'text/plain')?.catch?.((fehler) => app._notiere('speichern-fehler', fehler?.message || fehler));
                } }),
                el('button', { class: 'textknopf', type: 'button', text: t('detail.loeschen'), beiClick: () => blattLoeschen(kopf) })));

        // Erst jetzt steht die Breite fest: je Bildpunkt-Spalte bleiben kleinster und größter Wert.
        zeigeAusschnitt(kopf.beginn, kopf.beginn + spanne);
        schwankung?.zeichne();
    })();

    return { knoten: [rumpf], entferne: () => { gilt = false; spur?.entferne(); schwankung?.entferne(); betrachter?.entferne(); for (const s of markenSpuren.values()) s.entferne(); } };
}
