// Messbericht zu einer Aufzeichnung – für Ärztinnen und Ärzte (Druck/PDF) und als Text zum Kopieren (auch für eine KI).
// Sachlich, verfahrens-offen, ohne Urteil: Messwerte, wie sie zustande kamen, und was fehlt (wissenschaft.md, Abschnitt 7).
// Der Bericht ist eine Liste von Abschnitten mit Zeilen; Bildschirm, Druck und Text entstehen aus derselben Liste, damit nichts
// auseinanderläuft. Die Anzeige „Anspannung“ (Wohlbefinden) kommt hier bewusst nicht vor (AGENTS.md).
import { t, zahl, dauerLang, zeitpunkt, uhrzeit, APP_NAME } from './texte/index.js';
import { bildeSchlaege, fasseZusammen } from './kern/schlagreihe.js';
import { klassifiziere, abschnitte, zeitKennzahlen, guete, KLASSE, VERFAHREN } from './kern/kennzahlen.js';
import { werteStehtestAus } from './kern/stehtest.js';
import { haltungsVerlauf, GRENZWINKEL_GRAD, VERWEIL_MS, lageDerAufzeichnung } from './kern/lage.js';
import { streifenStellen, MASSSTAEBE, ekgDerAufzeichnung, ekgAusschnitt, RAND_AUFZEICHNUNG_MS } from './kern/ekg.js';

const MARKE_KURVE_MS = 5 * 60_000;    // Pulskurve um jede Marke: 5 Minuten davor bis 5 Minuten danach (wie die Mittel in der Tabelle)
const MARKEN_STREIFEN = 30;          // höchstens so viele EKG-Streifen an Marken (eine Nacht mit vielen Marken bliebe sonst ohne Ende)
import { werteMeditationAus } from './kern/meditation.js';
import { werteRuheAus, werteAtmenAus, ZYKLEN } from './kern/kurztest.js';
import { aufrichtenAusLage, MINUTEN_ZEIGEN } from './kern/aufrichten.js';
import { werteAblaufAus } from './kern/ablauf.js';
import { pulsUmMarken } from './kern/marken.js';
import { EINSCHWING_MS, FENSTER_MS } from './kern/anspannung.js';
import { phasenImZeitraum } from './kern/schlafphasen.js';
import { schlafUebersicht, MINDEST_MS as SCHLAF_AB_MS, RUHE_NACHT_MG, UNTERBRECHUNG_MS } from './kern/schlaf.js';
import { stundenUebersicht, laengsterAbstand, pulsGrenzen, STUNDEN_AB_MS, PULS_UEBER, PULS_UNTER, GRENZ_ARTEN } from './kern/stunden.js';

export const FASSUNG = '0.4 (2026-12-07)';   // Datum in ISO-Schreibweise: in jeder Sprache eindeutig

const rund = (w) => zahl(Math.round(w));
const mitVorzeichen = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));
const mitte = (werte) => { const s = [...werte].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

/** Mittlerer Puls je Zeitraster (1 oder 5 Minuten) aus den Pulswerten des Gurts; Raster ohne Werte fehlen. */
export function pulsVerlauf(nachrichten, beginn, rasterMs) {
    const eimer = new Map();
    for (const n of nachrichten) {
        if (!(n.puls > 0)) continue;
        const nr = Math.floor((n.t - beginn) / rasterMs), e = eimer.get(nr) ?? { summe: 0, anzahl: 0, min: Infinity, max: -Infinity };
        e.summe += n.puls; e.anzahl++; e.min = Math.min(e.min, n.puls); e.max = Math.max(e.max, n.puls);
        eimer.set(nr, e);
    }
    return [...eimer.entries()].sort(([a], [b]) => a - b).map(([nr, e]) => ({ t: beginn + nr * rasterMs, mittel: e.summe / e.anzahl, min: e.min, max: e.max, anzahl: e.anzahl }));
}

/**
 * @param {object} kopf         Kopf der Aufzeichnung
 * @param {Array} nachrichten   Rohdaten (Puls-Nachrichten)
 * @param {{name?:string, jetzt?:number, lage?:Array}} [o]  lage = Einträge des Lagesensors (liesLage), ekg = EKG-Blöcke (liesEkg) – jeweils wenn aufgezeichnet
 * @returns {{titel:string, hinweis:string, abschnitte:Array<{titel:string, zeilen?:Array<[string,string]>, tabelle?:{kopf:string[], zeilen:string[][]}, text?:string[]}>}}
 */
export function baueBericht(kopf, nachrichten, { name = '', jetzt = Date.now(), lage = [], ekg = [], massstab = 'ueblich', eigeneGrenze = null, schlafmodell = null, schlafphasen = null, reihe: reiheVorher = null } = {}) {
    const z = kopf.zusammenfassung ?? fasseZusammen(nachrichten);
    const ende = kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn;
    // Lage-Einträge mit falscher Zeit weit außerhalb der Aufzeichnung (wie beim EKG) brächten sonst leere Stunden und Haltungs-Abschnitte.
    lage = lageDerAufzeichnung(lage, kopf.beginn, ende, RAND_AUFZEICHNUNG_MS);
    const reihe = reiheVorher ?? bildeSchlaege(nachrichten), klasse = klassifiziere(reihe.rrMs, reihe.nachLuecke);
    const ausgenommen = klasse.reduce((s, k) => s + (k !== KLASSE.gut ? 1 : 0), 0);
    const teile = [];

    // Seite 1 ist der Überblick (Nutzer 07.12.2026: „Erklärtexte verbrauchen mehr Platz als Messwerte“): die wichtigsten Angaben in
    // wenigen Zeilen, danach die Kurve (ansicht-bericht.js: kurveNach) und gleich die Marken mit ihren Messwerten und EKG.
    // Alle Erklärungen zum Verfahren stehen gesammelt am Ende (siehe unten: „Verfahren und Grenzen der Messung“).
    const haltung = haltungsAbschnitte(lage, nachrichten);
    const haltungSumme = (art) => haltung.filter((h) => h.haltung === art).reduce((s, h) => s + (h.bis - h.von), 0) / 1000;
    const gleicherTag = new Date(kopf.beginn).toDateString() === new Date(ende).toDateString();
    // stundenNach: die Kurve je Uhrstunde folgt den Marken (oder, ohne Marken, dem Überblick) – die Marken stehen so immer vorn.
    teile.push({ titel: t('bericht.ueberblick'), kurveNach: true, stundenNach: !kopf.marken?.length, zeilen: [
        name && [t('bericht.name'), name],
        [t('bericht.bezeichnung'), [kopf.art || t('verlauf.ohneNamen'), kopf.schlagworte?.length ? `(${kopf.schlagworte.join(', ')})` : ''].filter(Boolean).join(' ')],
        [t('bericht.zeitraum'), `${zeitpunkt(kopf.beginn)} – ${gleicherTag ? uhrzeit(ende) : zeitpunkt(ende)} (${dauerLang(z.dauerS)})`],
        kopf.langzeit && !kopf.langzeit.nacht && [t('bericht.langzeit'), t('bericht.langzeit.wert', { ziel: zahl(Math.round(kopf.langzeit.zielMs / 3600_000)) })],
        kopf.langzeit?.nacht && [t('bericht.langzeit'), t('schlaf.bericht.art')],
        [t('bericht.puls.kurz'), z.pulsMin != null ? t('bericht.puls.wert', { min: zahl(z.pulsMin), mittel: zahl(z.pulsMittel), max: zahl(z.pulsMax) }) : '–'],
        [t('detail.stille'), z.stilleAnzahl ? t('detail.stille.wert', { dauer: dauerLang(z.stilleS), n: zahl(z.stilleAnzahl) }) : t('detail.stille.keine')],
        haltung.length > 0 && [t('bericht.haltung.kurz'), t('bericht.haltung.kurz.wert', { liegend: dauerLang(haltungSumme('liegend')), aufrecht: dauerLang(haltungSumme('aufrecht')) })],
        [t('detail.marken'), kopf.marken?.length ? zahl(kopf.marken.length) : t('bericht.marken.keine')],
        kopf.unterbrochen && [t('bericht.hinweis'), t('detail.unterbrochen')],
        kopf.uebung && [t('bericht.hinweis'), t('uebung.marke')],
        [t('bericht.erstellt'), zeitpunkt(jetzt)],
    ].filter(Boolean) });

    // Marken des Nutzers mit dem Puls davor, dabei und danach, der Haltung und – wenn EKG lief – einem Streifen genau an der Marke.
    const ekgIn = ekgDerAufzeichnung(ekg, kopf.beginn, ende);          // Blöcke mit falscher Zeit weit außerhalb dehnen sonst die Spanne
    const mass = MASSSTAEBE[massstab] ?? MASSSTAEBE.ueblich;
    const ekgVerfahren = () => [t('bericht.ekg.verfahren', { rate: zahl(Math.round(1000 / ekg[0].schrittMs)), mmS: zahl(mass.mmJeS, mass.mmJeS % 1 ? 1 : 0), mmMv: zahl(mass.mmJeMv), kS: zahl(1 / mass.mmJeS, 2), kMv: zahl(1 / mass.mmJeMv, 1) }),
                mass === MASSSTAEBE.sparsam ? t('bericht.ekg.sparsam') : null].filter(Boolean).join(' ');
    let marksMitStreifen = false;
    const ekgVon = ekgIn[0]?.t, ekgBis = ekgIn.length ? ekgIn.at(-1).t + ekgIn.at(-1).werte.length * ekgIn.at(-1).schrittMs : null;
    if (kopf.marken?.length) {
        const um = pulsUmMarken(nachrichten, lage, kopf.marken), mitLage = lage.length > 0, w = (x) => (x === null ? '–' : rund(x));
        // Je Marke ein Streifen (höchstens MARKEN_STREIFEN), nur wo dort wirklich EKG liegt – kein leerer Rahmen in einer EKG-Lücke.
        const stellen = ekgIn.length ? streifenStellen({ marken: kopf.marken }, [], ekgVon, ekgBis, mass.streifenMs, [], MARKEN_STREIFEN).filter((s) => ekgAusschnitt(ekgIn, s.von, s.bis).anteil > 0) : [];
        const nummer = (a) => a.nr;
        // Um jede Marke die Pulskurve von 5 Minuten davor bis 5 Minuten danach (Nutzer 08.12.2026: „einige Zeit vor und nach dem
        // Marker alle Daten als Graphen“) – auch dort, wo kein EKG lief; dann nur die Kurve.
        const gezeigt = new Set(stellen.flatMap((s) => s.anlaesse.map((a) => a.nr)));
        const ohneEkg = um.filter((m) => !gezeigt.has(m.nr)).slice(0, Math.max(0, MARKEN_STREIFEN - stellen.length))
            .map((m) => ({ von: m.t, bis: m.t, mitte: m.t, ohneEkg: true, anlaesse: [{ art: 'marke', text: m.text, t: m.t, nr: m.nr }] }));
        const umMarken = [...stellen, ...ohneEkg].sort((a, b) => a.mitte - b.mitte);
        const titelUm = (s) => s.anlaesse.map((a) => t('bericht.marken.streifen', { nr: zahl(nummer(a) ?? 0), text: a.text, zeit: uhrzeit(a.t, true) })).join('; ');
        teile.push({ titel: t('detail.marken'), stundenNach: true,
            tabelle: { kopfSpalten: 3, kopf: [t('ablauf.spalte.nr'), t('bericht.spalte.zeit'), t('bericht.spalte.marke'), ...(mitLage ? [t('haltung.spalte.haltung')] : []),
                t('bericht.marken.davor'), t('bericht.marken.um'), t('bericht.marken.danach'), t('bericht.marken.hoechster')],
                zeilen: um.map((m) => [zahl(m.nr), uhrzeit(m.t, true), m.text, ...(mitLage ? [m.haltung ? t('lage.' + m.haltung) : '–'] : []), w(m.davor), w(m.um), w(m.danach), m.hoechsterDanach === null ? '–' : zahl(m.hoechsterDanach)]) },
            streifen: umMarken.length ? umMarken.map((s) => ({ von: s.von, bis: s.bis, ohneEkg: s.ohneEkg === true,
                kurve: { von: s.mitte - MARKE_KURVE_MS, bis: s.mitte + MARKE_KURVE_MS, titel: t('bericht.marken.kurve', { von: uhrzeit(s.mitte - MARKE_KURVE_MS), bis: uhrzeit(s.mitte + MARKE_KURVE_MS) }),
                    // Haltung laut Lagesensor im selben Zeitraum – als Band unter der Kurve (nur mit Lagesensor)
                    haltung: haltung.filter((h) => h.bis > s.mitte - MARKE_KURVE_MS && h.von < s.mitte + MARKE_KURVE_MS)
                        .map((h) => ({ von: Math.max(h.von, s.mitte - MARKE_KURVE_MS), bis: Math.min(h.bis, s.mitte + MARKE_KURVE_MS), haltung: h.haltung })) },
                titel: s.ohneEkg ? `${titelUm(s)} (${t('bericht.marken.ohneEkg')})` : `${titelUm(s)} – ${t('bericht.marken.ekgVonBis', { von: uhrzeit(s.von, true), bis: uhrzeit(s.bis, true) })}` })) : undefined,
            text: [t('bericht.marken.verfahren', { n: zahl(MARKEN_STREIFEN) }), t('bericht.marken.kurve.verfahren'), stellen.length > 0 && ekgVerfahren()].filter(Boolean) });
        marksMitStreifen = stellen.length > 0;
    }

    // Lange Aufzeichnung (Langzeit): Puls je Uhrstunde, Tag und Nacht getrennt – mit Lagesensor auch Liege- und Aufrecht-Zeit.
    if (ende - kopf.beginn >= STUNDEN_AB_MS) {
        const u = stundenUebersicht(nachrichten, lage), mitLage = lage.length > 0, minuten = (s) => zahl(Math.round(s / 60));
        const halb = (e) => (e.messzeitS ? t('bericht.stunden.wert', { min: zahl(e.pulsMin), mittel: rund(e.pulsMittel), max: zahl(e.pulsMax), dauer: dauerLang(e.messzeitS) }) : '–');
        if (u.stunden.length) teile.push({ titel: t('bericht.stunden'),
            zeilen: [[t('bericht.stunden.tag'), halb(u.tag)], [t('bericht.stunden.nacht'), halb(u.nacht)]],
            tabelle: {
                kopf: [t('bericht.stunden.spalte'), t('bericht.spalte.min'), t('bericht.spalte.mittel'), t('bericht.spalte.max'), t('bericht.stunden.messzeit'), ...(mitLage ? [t('bericht.stunden.liegend'), t('bericht.stunden.aufrecht')] : [])],
                zeilen: u.stunden.map((s) => [`${uhrzeit(s.von)}–${uhrzeit(s.bis)}`, ...(s.pulsMin === null ? ['–', '–', '–'] : [zahl(s.pulsMin), rund(s.pulsMittel), zahl(s.pulsMax)]), minuten(s.messzeitS), ...(mitLage ? [minuten(s.liegendS), minuten(s.aufrechtS)] : [])]),
            },
            text: [t('bericht.stunden.verfahren')] });
        // Zeit über und unter festen Pulsgrenzen, mit Lagesensor getrennt nach liegend, aufrecht-ruhig und bewegt.
        // Dazu auf Wunsch eine selbst gewählte Grenze (z. B. die, ab der Beschwerden kommen) – ohne Empfehlung (wissenschaft.md, Abschnitt 6).
        const g = pulsGrenzen(nachrichten, lage), eigen = eigeneGrenze ? pulsGrenzen(nachrichten, lage, { ueber: eigeneGrenze }) : null;
        const zeile = (art, e, ee) => [t('bericht.grenzen.' + art), dauerLang(e.messzeitS), dauerLang(e.ueberS), dauerLang(e.unterS), ...(ee ? [dauerLang(ee.ueberS)] : [])];
        if (g.gesamt.messzeitS) teile.push({ titel: t('bericht.grenzen', { ueber: zahl(PULS_UEBER), unter: zahl(PULS_UNTER) }),
            tabelle: { kopf: [t('bericht.grenzen.spalte'), t('bericht.grenzen.messzeit'), t('bericht.grenzen.ueber', { n: zahl(PULS_UEBER) }), t('bericht.grenzen.unter', { n: zahl(PULS_UNTER) }),
                ...(eigen ? [t('bericht.grenzen.eigen', { n: zahl(eigeneGrenze) })] : [])],
                zeilen: [...(g.mitLage ? GRENZ_ARTEN.filter((a) => g.je[a].messzeitS > 0).map((a) => zeile(a, g.je[a], eigen?.je[a])) : []), zeile('gesamt', g.gesamt, eigen?.gesamt)] },
            text: [t(g.mitLage ? 'bericht.grenzen.verfahren' : 'bericht.grenzen.verfahrenOhneLage', { ueber: zahl(PULS_UEBER), unter: zahl(PULS_UNTER), fenster: zahl(VERWEIL_MS / 1000) }), t('bericht.grenzen.grenzen', { ueber: zahl(PULS_UEBER), unter: zahl(PULS_UNTER) }),
                eigen && t('bericht.grenzen.eigenText', { n: zahl(eigeneGrenze) })].filter(Boolean) });
    }

    // Schlaf, geschätzt aus Liegen und Ruhe (Aufgabe #16) – automatisch bei Aufzeichnungen über 3 Stunden.
    const schlaf = schlafProtokoll(kopf, nachrichten, lage, reihe, schlafmodell, schlafphasen);
    if (schlaf) teile.push({ titel: schlaf.titel, zeilen: schlaf.zeilen, text: schlaf.text, schlafBilder: schlaf.bilder });

    if (kopf.test?.art === 'stehen') {
        const test = kopf.test, e = werteStehtestAus(nachrichten, test), nichts = t('hrv.nichtAuswertbar');
        const blutdruck = blutdruckTexte(test);
        teile.push({ titel: t('protokoll.titel'),
            zeilen: [
                test.abgebrochen && [t('bericht.hinweis'), t('protokoll.abgebrochen') + (test.abbruchGrund ? ` (${test.abbruchGrund === 'ohne-tipp' ? t('test.abbruch.ohneTipp', { n: zahl(10) }) : test.abbruchGrund})` : '')],
                [t('protokoll.variante'), t('test.variante.' + test.variante)],
                [t('protokoll.liegen'), dauerLang(e.liegenDauerS)],
                test.stehenAb && [t('protokoll.gestanden'), dauerLang(e.stehenDauerS)],
                [t('protokoll.liegepuls'), e.liegen.puls === null ? nichts : `${rund(e.liegen.puls)} ${t('einheit.jeMinute')}`],
                e.groessteAenderung && [t('protokoll.groesste'), t('protokoll.groesste.wert', { aenderung: mitVorzeichen(e.groessteAenderung.wert), minute: zahl(e.groessteAenderung.minute) })],
                e.anfang.hoechsterPuls !== null && [t('protokoll.anfang'), t('protokoll.anfang.wert', { puls: zahl(e.anfang.hoechsterPuls), s: zahl(e.anfang.nachS) })],
                e.v3015 && [t('protokoll.3015'), text3015(e.v3015)],
                [t('protokoll.blutdruck'), blutdruck.length ? blutdruck.join('; ') : t('protokoll.blutdruck.keiner')],
                [t('protokoll.umstaende'), test.umstaende.length ? test.umstaende.map((u) => { const text = t('test.umstand.' + u); return text.startsWith('test.umstand.') ? u : text; }).join('; ') : t('protokoll.umstaende.keine')],
            ].filter(Boolean),
            tabelle: e.minuten.length ? {
                kopf: [t('bericht.spalte.minute'), t('bericht.spalte.puls'), t('bericht.spalte.aenderung')],
                zeilen: e.minuten.map((m) => [zahl(m.minute), m.puls === null ? nichts : rund(m.puls), m.aenderung === null ? '–' : mitVorzeichen(m.aenderung)]),
            } : null,
            text: [t('protokoll.verfahren'), e.v3015 && t('protokoll.3015.verfahren')].filter(Boolean) });
    }

    if (kopf.meditation) teile.push(meditationsProtokoll(kopf, nachrichten));
    if (kopf.test?.art === 'ruhe' || kopf.test?.art === 'atmen') teile.push(kurztestProtokoll(kopf, nachrichten));
    if (kopf.test?.art === 'ablauf') teile.push(...ablaufProtokoll(kopf, nachrichten));

    // Haltung laut Lagesensor – nur, wenn er lief. Je Abschnitt der mittlere Puls: ein Messwert, keine Einordnung.
    if (haltung.length) {
        const summe = haltungSumme;
        // Mittlerer Puls je Haltung über die ganze Aufzeichnung: alle Pulswerte aus den Abschnitten dieser Haltung, jeder gleich gewichtet.
        const pulsIn = (art) => { const da = haltung.filter((h) => h.haltung === art && h.pulsWerte > 0), n = da.reduce((s, h) => s + h.pulsWerte, 0); return n ? da.reduce((s, h) => s + h.puls * h.pulsWerte, 0) / n : null; };
        teile.push({ titel: t('haltung.titel'),
            zeilen: [[t('haltung.liegend'), dauerLang(summe('liegend'))], [t('haltung.aufrecht'), dauerLang(summe('aufrecht'))], [t('haltung.wechsel'), zahl(haltung.length - 1)],
                pulsIn('liegend') !== null && [t('haltung.pulsLiegend'), `${rund(pulsIn('liegend'))} ${t('einheit.jeMinute')}`],
                pulsIn('aufrecht') !== null && [t('haltung.pulsAufrecht'), `${rund(pulsIn('aufrecht'))} ${t('einheit.jeMinute')}`]].filter(Boolean),
            tabelle: { kopfSpalten: 2, kopf: [t('haltung.spalte.von'), t('haltung.spalte.haltung'), t('haltung.spalte.dauer'), t('haltung.spalte.neigung'), t('bericht.spalte.mittel')], kurzBis: 12,
                zeilen: haltung.map((h) => [uhrzeit(h.von, true), t('lage.' + h.haltung), dauerLang((h.bis - h.von) / 1000), `${rund(h.neigungGrad)}°`, h.puls === null ? '–' : rund(h.puls)]) },
            text: [t('haltung.verfahren', { grenze: zahl(GRENZWINKEL_GRAD), verweil: zahl(VERWEIL_MS / 1000) }), t('haltung.verfahren.puls')] });
    }

    // Pulsänderung nach dem Aufrichten im Alltag (Lagesensor) – nicht bei der geführten Messung, die hat ihr eigenes Protokoll.
    // Nicht bei geführten Wechseln – „Liegen und Stehen“ und der eigene Ablauf haben ihr eigenes Protokoll.
    const aufrichten = haltung.length > 1 && kopf.test?.art !== 'stehen' && kopf.test?.art !== 'ablauf' ? aufrichtenAusLage(nachrichten, lage) : [];
    if (aufrichten.length) {
        const zelle = (a, minute) => { const m = a.minuten.find((x) => x.minute === minute); return !m ? '–' : m.puls === null ? t('hrv.nichtAuswertbar') : m.aenderung === null ? rund(m.puls) : `${rund(m.puls)} (${mitVorzeichen(m.aenderung)})`; };
        teile.push({ titel: t('aufrichten.titel'),
            tabelle: { kopf: [t('aufrichten.spalte.zeit'), t('aufrichten.spalte.gelegen'), t('protokoll.liegepuls'), ...MINUTEN_ZEIGEN.map((m) => t('aufrichten.spalte.minute', { n: zahl(m) })), t('aufrichten.spalte.aufrecht')], kurzBis: 20,
                zeilen: aufrichten.map((a) => [uhrzeit(a.t), dauerLang(a.liegenS), a.liegepuls === null ? t('hrv.nichtAuswertbar') : rund(a.liegepuls), ...MINUTEN_ZEIGEN.map((m) => zelle(a, m)), dauerLang(a.aufrechtS)]) },
            text: [t('aufrichten.verfahren')] });
    }

    // Schwankung von Schlag zu Schlag – nur, wenn Schlagabstände da sind.
    if (reihe.t.length) {
        const abschn = abschnitte(reihe, klasse), brauchbar = abschn.filter((a) => a.guete !== 'nicht-auswertbar');
        const zeilen = [];
        if (brauchbar.length) {
            const rmssd = brauchbar.map((a) => a.rmssd), sdnn = brauchbar.map((a) => a.sdnn), pnn = brauchbar.map((a) => a.pnn50);
            zeilen.push([t('hrv.rmssd5'), `${rund(mitte(rmssd))} ms`]);
            if (brauchbar.length > 1) zeilen.push([t('hrv.rmssdSpanne'), `${t('hrv.vonBis', { von: rund(Math.min(...rmssd)), bis: rund(Math.max(...rmssd)) })} ms`]);
            zeilen.push([t('hrv.sdnn5'), `${rund(mitte(sdnn))} ms`]);
            zeilen.push([t('bericht.pnn50'), `${zahl(mitte(pnn), 1)} %`]);
            zeilen.push([t('hrv.abschnitte'), t('hrv.nVon', { n: zahl(brauchbar.length), gesamt: zahl(abschn.length) })]);
        } else {
            const k = zeitKennzahlen(reihe.rrMs, klasse, reihe.nachLuecke), dauerS = (reihe.t.at(-1) - reihe.t[0]) / 1000;
            if (dauerS >= 60 && guete(k) !== 'nicht-auswertbar') {
                zeilen.push([t('hrv.rmssdGanz', { dauer: dauerLang(dauerS) }), `${rund(k.rmssd)} ms`]);
                zeilen.push([t('hrv.sdnnGanz', { dauer: dauerLang(dauerS) }), `${rund(k.sdnn)} ms`]);
            } else zeilen.push([t('hrv.titel'), t('hrv.zuKurz')]);
        }
        zeilen.push([t('hrv.ausgenommen'), t('hrv.nVonAnteil', { n: zahl(ausgenommen), gesamt: zahl(klasse.length), anteil: zahl((100 * ausgenommen) / klasse.length, 1) })]);
        teile.push({ titel: t('hrv.titel'), zeilen, text: [t('hrv.erklaerung')] });
    }

    if (kopf.notiz) teile.push({ titel: t('detail.notiz'), text: kopf.notiz.split('\n'), textBleibt: true });

    // Pulsverlauf in Zahlen: je Minute, bei langen Aufzeichnungen je 5 Minuten.
    const rasterMin = z.dauerS > 3 * 3600 ? 5 : 1, verlauf = pulsVerlauf(nachrichten, kopf.beginn, rasterMin * 60_000);
    if (verlauf.length) teile.push({ titel: t('bericht.verlauf', { n: zahl(rasterMin) }), nurText: true,
        tabelle: { kopf: [t('bericht.spalte.zeit'), t('bericht.spalte.mittel'), t('bericht.spalte.min'), t('bericht.spalte.max')], zeilen: verlauf.map((v) => [uhrzeit(v.t), rund(v.mittel), zahl(v.min), zahl(v.max)]) } });

    // Anhang: EKG-Streifen am höchsten und niedrigsten Puls und am längsten Schlagabstand (die an den Marken stehen bei den Marken).
    if (ekgIn.length) {
        const lang = laengsterAbstand(reihe, ekgVon, ekgBis);
        const stellen = streifenStellen({ marken: [] }, nachrichten, ekgVon, ekgBis, mass.streifenMs, lang ? [{ art: 'laengster', t: lang.t - lang.rrMs / 2, rrMs: lang.rrMs }] : []).filter((s) => ekgAusschnitt(ekgIn, s.von, s.bis).anteil > 0);
        const anlass = (a) => a.art === 'marke' ? t('bericht.ekg.marke', { text: a.text, zeit: uhrzeit(a.t, true) })
            : a.art === 'laengster' ? t('bericht.ekg.laengster', { s: zahl(a.rrMs / 1000, 2), zeit: uhrzeit(a.t, true) })
            : t('bericht.ekg.' + a.art, { puls: zahl(a.puls), zeit: uhrzeit(a.t, true) });
        if (stellen.length) teile.push({ titel: t('bericht.ekg'),
            streifen: stellen.map((s) => ({ von: s.von, bis: s.bis, titel: `${uhrzeit(s.von, true)} – ${uhrzeit(s.bis, true)}: ${s.anlaesse.map(anlass).join('; ')}` })),
            text: [marksMitStreifen ? null : ekgVerfahren()].filter(Boolean), nurImText: [t('bericht.ekg.nurDruck')] });
    }

    // Alle Erklärungen gesammelt ans Ende: in den Abschnitten stehen nur Messwerte; hier je Abschnitt, wie gerechnet wurde.
    const erklaert = [];
    for (const teil of teile) {
        if (!teil.text?.length || teil.textBleibt) continue;
        teil.text.forEach((absatz, i) => erklaert.push(i === 0 ? `${teil.titel}: ${absatz}` : absatz));
        teil.erklaerung = teil.text; teil.text = null;         // bleibt am Abschnitt erreichbar (Tests, spätere Ansichten)
    }
    teile.push({ titel: t('bericht.verfahren'), verfahren: true, zeilen: [
        [t('detail.gurt'), kopf.uebung ? t('uebung.geraet') : kopf.quelleArt === 'datei' ? t('fremd.geraet', { name: kopf.datei?.name || kopf.geraet?.name || t('zeile.unbekannt') })
            : [kopf.geraet?.hersteller, kopf.geraet?.modell, kopf.geraet?.firmware && `${t('zeile.firmware')} ${kopf.geraet.firmware}`].filter(Boolean).join(', ') || kopf.geraet?.name || t('zeile.unbekannt')],
        [t('bericht.app'), `${APP_NAME} ${FASSUNG}`],
        kopf.fortgesetzt?.length && [t('bericht.fortgesetzt'), kopf.fortgesetzt.map((f) => { const kurz = f.vorher && f.um - f.vorher < 600_000; return f.vorher ? t('bericht.fortgesetzt.wert', { von: uhrzeit(f.vorher, kurz), bis: uhrzeit(f.um, kurz) }) : uhrzeit(f.um); }).join(', ')],
        kopf.nachgeliefert?.length && [t('bericht.nachgeliefert'), t('bericht.nachgeliefert.wert', { n: zahl(kopf.nachgeliefert.length), dauer: dauerLang(kopf.nachgeliefert.reduce((s, n) => s + (n.bis - n.von), 0) / 1000) })],
        [t('bericht.daten'), [t('bericht.daten.puls'), kopf.hat?.abstaende && t('bericht.daten.abstaende'), kopf.hat?.lage && t('bericht.daten.lage'), kopf.hat?.ekg && t('bericht.daten.ekg')].filter(Boolean).join(', ')],
    ].filter(Boolean), text: [
        t('bericht.verfahren.puls'),
        reihe.t.length ? t('bericht.verfahren.schwankung', { alpha: zahl(VERFAHREN.alpha, 1), fenster: zahl(VERFAHREN.fenster), median: zahl(VERFAHREN.medianFenster) }) : null,
        t('bericht.verfahren.luecken'),
        kopf.quelleArt !== 'datei' && !kopf.uebung ? t('bericht.verfahren.kontakt') : null,
        kopf.quelleArt === 'datei' && kopf.datei ? t(kopf.datei.einheitAus === 'fit' ? 'bericht.verfahren.fit' : 'bericht.verfahren.datei', {
            name: kopf.datei.name, einheit: t(kopf.datei.einheit === 's' ? 'fremd.einheit.s' : 'fremd.einheit.ms'),
            beginn: `${zeitpunkt(kopf.beginn)} (${t('bericht.verfahren.datei.beginn.' + kopf.datei.beginnAus)})`, n: zahl(kopf.datei.ausgelassen),
        }) : null,
        kopf.nachgeliefert?.length ? t('bericht.verfahren.nachgeliefert') : null,
        ...erklaert,
        t('bericht.fehlt.text'),
    ].filter(Boolean) });


    return { titel: t('bericht.titel'), hinweis: t('bericht.kopfzeile'), abschnitte: teile };
}

/** Messprotokoll einer geführten Meditation als Berichts-Abschnitt (auch für die Einzelansicht). */
export function meditationsProtokoll(kopf, nachrichten) {
    const m = kopf.meditation, e = werteMeditationAus(nachrichten, { von: m.beginn, bis: m.ende ?? kopf.ende ?? nachrichten.at(-1)?.t ?? m.beginn });
    const nichts = t('hrv.nichtAuswertbar'), puls = (w) => (w === null ? nichts : `${rund(w)} ${t('einheit.jeMinute')}`), ms = (w) => (w === null ? nichts : `${rund(w)} ms`);
    return { titel: t('meditation.protokoll'),
        zeilen: [
            [t('meditation.welche'), t('meditation.name.' + m.art)],
            [t('detail.dauer'), dauerLang(e.dauerS) + (m.vollstaendig ? '' : ` (${t('meditation.vorzeitig')})`)],
            e.anfang && [t('meditation.puls.anfang'), puls(e.anfang.puls)],
            e.ende && [t('meditation.puls.ende'), puls(e.ende.puls)],
            e.anfang && e.ausSchlagabstaenden && [t('meditation.rmssd.anfang'), ms(e.anfang.rmssd)],
            e.ende && e.ausSchlagabstaenden && [t('meditation.rmssd.ende'), ms(e.ende.rmssd)],
        ].filter(Boolean),
        tabelle: e.minuten.length ? { kopf: [t('meditation.spalte.minute'), t('bericht.spalte.puls'), t('meditation.spalte.rmssd')],
            zeilen: e.minuten.map((x) => [zahl(x.minute), x.puls === null ? nichts : rund(x.puls), x.rmssd === null ? (e.ausSchlagabstaenden ? nichts : '–') : rund(x.rmssd)]) } : null,
        text: [t('meditation.verfahren')] };
}

/**
 * Schlaf, geschätzt (kern/schlaf.js): Liegezeiten in Ruhe über mehr als 3 Stunden – je mit Aufstehen, unruhigen Minuten, Puls und
 * Schwankung darin. Nur bei Aufzeichnungen über 3 Stunden; ohne Lagesensor ein Satz, warum nichts geschätzt wird. Keine Note.
 * Mit Schlafphasen-Modell (kern/schlafphasen.js, nur wenn es geladen ist und Schlagabstände da sind) dazu je Liegezeit die geschätzten
 * Phasen als Minuten und als Bild (bilder: Daten für ui/schlaf-bild.js).
 * @returns {{titel:string, zeilen:Array<[string,string]>, text:string[], bilder:Array<{phasen:object, vier:boolean, titel:string}>}|null}
 */
const schlafBett = (kopf, lage, ende) => (!lage.length && kopf.langzeit?.nacht ? { von: kopf.beginn, bis: ende } : null);

/** Die Liegezeiten, für die schlafProtokoll Schlafphasen zeigt – damit die Oberfläche sie vorher im Hintergrund rechnen kann. */
export function schlafZeiten(kopf, nachrichten, lage, reihe = bildeSchlaege(nachrichten)) {
    const ende = kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn;
    if (ende - kopf.beginn <= SCHLAF_AB_MS || !reihe.t.length) return [];
    const bett = schlafBett(kopf, lage, ende);
    if (!lage.length && !bett) return [];
    return schlafUebersicht(nachrichten, lage, [], bett).map((z) => ({ von: z.von, bis: z.bis }));
}

export function schlafProtokoll(kopf, nachrichten, lage, reihe = bildeSchlaege(nachrichten), modell = null, vorberechnet = null) {
    const ende = kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn;
    if (ende - kopf.beginn <= SCHLAF_AB_MS) return null;
    const titel = t('schlaf.titel');
    // „Schlaf aufzeichnen“ ohne Lagesensor (Gurte ohne Beschleunigungssensor): die ganze Aufzeichnung gilt als Zeit im Bett.
    const bett = schlafBett(kopf, lage, ende);
    if (!lage.length && !bett) return { titel, zeilen: [[t('schlaf.titel.kurz'), t('schlaf.ohneLage')]], text: [], bilder: [] };
    const abschn = reihe.t.length ? abschnitte(reihe) : [], zeiten = schlafUebersicht(nachrichten, lage, abschn, bett);
    const text = bett ? [t('schlaf.bett.verfahren')]
        : [t('schlaf.verfahren', { mg: zahl(RUHE_NACHT_MG), stunden: zahl(SCHLAF_AB_MS / 3600_000), minuten: zahl(UNTERBRECHUNG_MS / 60_000) }), t('schlaf.grenzen', { stunden: zahl(SCHLAF_AB_MS / 3600_000) })];
    if (!zeiten.length) return { titel, zeilen: [[t('schlaf.titel.kurz'), t('schlaf.keine', { stunden: zahl(SCHLAF_AB_MS / 3600_000) })]], text, bilder: [] };
    const nichts = t('hrv.nichtAuswertbar'), mehrere = zeiten.length > 1;
    const zeilen = [], bilder = [], vier = modell?.zeigen === 'vier', mitPhasen = Boolean(modell) && reihe.t.length > 0;
    const dauer = (min) => dauerLang(min * 60);
    zeiten.forEach((z) => {
        const w = z, auf = z.aufgestanden;
        zeilen.push([z.imBett ? t('schlaf.bett') : mehrere ? t('schlaf.zeit.am', { tag: zeitpunkt(z.von) }) : t('schlaf.zeit'), t('schlaf.zeit.wert', { von: uhrzeit(z.von), bis: uhrzeit(z.bis), dauer: dauerLang((z.bis - z.von) / 1000) })]);
        if (auf) zeilen.push([t('schlaf.aufgestanden', { minuten: zahl(UNTERBRECHUNG_MS / 60_000) }), auf.length ? t('schlaf.aufgestanden.wert', { n: zahl(auf.length), um: auf.map((u) => uhrzeit(u)).join(', ') }) : t('schlaf.keinmal')]);
        if (z.unruhigMin !== null) zeilen.push([t('schlaf.unruhig'), t('schlaf.minuten', { n: zahl(z.unruhigMin) })]);
        zeilen.push([t('schlaf.puls'), w.pulsMittel === null ? nichts : t('schlaf.puls.wert', { mittel: rund(w.pulsMittel), tiefst: w.pulsTiefstMinute === null ? nichts : rund(w.pulsTiefstMinute), um: w.tiefstUm === null ? '–' : uhrzeit(w.tiefstUm) })]);
        if (reihe.t.length) zeilen.push([t('schlaf.rmssd'), w.rmssdMittel === null ? nichts : t('schlaf.rmssd.wert', { ms: rund(w.rmssdMittel), n: zahl(w.rmssdAbschnitte) })]);
        if (mitPhasen) {
            // vorberechnet: von der Oberfläche im Hintergrund gerechnet (ui/schlafmodell.js schlafPhasen) – sonst hier
            const ph = vorberechnet?.get(`${z.von}|${z.bis}`) ?? phasenImZeitraum(modell, reihe, z.von, z.bis), m = ph.minuten;
            if (!ph.auswertbar) zeilen.push([t('schlaf.phasen'), t('schlaf.phasen.nicht', { anteil: zahl(Math.round(100 * ph.anteilGueltig)) })]);
            else {
                zeilen.push([t('schlaf.phasen'), vier
                    ? t('schlaf.phasen.vier', { wach: dauer(m.wach), rem: dauer(m.rem), leicht: dauer(m.leicht), tief: dauer(m.tief) })
                    : t('schlaf.phasen.drei', { wach: dauer(m.wach), rem: dauer(m.rem), nrem: dauer(m.leicht + m.tief) })]);
                bilder.push({ phasen: ph, vier, titel: t('schlaf.phasen.bildTitel', { von: uhrzeit(z.von), bis: uhrzeit(z.bis) }) });
            }
        }
    });
    if (mitPhasen) {
        const p = modell.pruefung;
        text.push(t('schlaf.phasen.verfahren', { naechte: zahl(p.naechte), kappa: zahl(vier ? p.kappa4 : p.kappa3, 2), treffer: zahl(Math.round(100 * (vier ? p.genau4 : p.genau3))),
            stufen: t(vier ? 'schlaf.phasen.stufen.vier' : 'schlaf.phasen.stufen.drei'), gueltig: zahl(100 * 0.8) }));
    } else if (reihe.t.length === 0) text.push(t('schlaf.phasen.ohneAbstaende'));
    return { titel, zeilen, text, bilder };
}

/** Messprotokoll der Ruhemessung oder von „Tiefes Atmen“ (kern/kurztest.js) – Zahlen mit Verfahren, ohne Normwert. */
export function kurztestProtokoll(kopf, nachrichten) {
    const test = kopf.test, nichts = t('hrv.nichtAuswertbar');
    const puls = (w) => (w === null ? nichts : `${rund(w)} ${t('einheit.jeMinute')}`), ms = (w) => (w === null ? nichts : `${rund(w)} ms`);
    const kopfZeilen = [test.abgebrochen && [t('bericht.hinweis'), t('kurz.abgebrochen')], [t('kurz.haltung.protokoll'), t('kurz.haltung.' + test.haltung)]];
    if (test.art === 'ruhe') {
        const e = werteRuheAus(nachrichten, test);
        return { titel: t('kurz.ruhe.protokoll'),
            zeilen: [...kopfZeilen,
                [t('kurz.ruhe.fenster'), t('kurz.ruhe.fenster.wert', { ab: zahl(EINSCHWING_MS / 1000), dauer: zahl(FENSTER_MS / 60_000) })],
                [t('kurz.ruhe.puls'), e.vollstaendig ? puls(e.puls) : t('kurz.zuKurz')],
                e.ausSchlagabstaenden && [t('kurz.ruhe.rmssd'), e.vollstaendig ? ms(e.rmssd) : t('kurz.zuKurz')],
                e.ausSchlagabstaenden && e.vollstaendig && [t('hrv.ausgenommen'), t('hrv.nVon', { n: zahl(e.ausgenommen), gesamt: zahl(e.abstaende) })],
            ].filter(Boolean),
            text: [t('kurz.ruhe.verfahren'), !e.ausSchlagabstaenden && t('kurz.ohneAbstaende')].filter(Boolean) };
    }
    const e = werteAtmenAus(nachrichten, test);
    return { titel: t('kurz.atmen.protokoll'),
        zeilen: [...kopfZeilen,
            [t('kurz.atmen.ruhepuls'), puls(e.ruhePuls)],
            e.ausSchlagabstaenden && [t('kurz.atmen.unterschied'), e.gewertet ? puls(e.unterschied) : nichts],
            e.ausSchlagabstaenden && [t('kurz.atmen.ei'), e.gewertet ? zahl(e.ei, 2) : nichts],
            e.ausSchlagabstaenden && [t('kurz.atmen.gewertet'), t('hrv.nVon', { n: zahl(e.gewertet), gesamt: zahl(ZYKLEN) })],
        ].filter(Boolean),
        tabelle: e.ausSchlagabstaenden ? { kopf: [t('kurz.atmen.spalte.zug'), t('kurz.atmen.spalte.laengster'), t('kurz.atmen.spalte.kuerzester'), t('kurz.atmen.spalte.unterschied')],
            zeilen: e.zyklen.map((z) => (z.gewertet ? [zahl(z.nr), rund(z.laengsterMs), rund(z.kuerzesterMs), rund(z.unterschied)] : [zahl(z.nr), t('kurz.atmen.nichtGewertet'), '–', '–'])) } : null,
        text: [t('kurz.atmen.verfahren'), !e.ausSchlagabstaenden && t('kurz.ohneAbstaende')].filter(Boolean) };
}

/**
 * Messprotokoll eines eigenen Ablaufs (kern/ablauf.js): Abschnitte, Puls nach jedem Wechsel, tiefes Atmen – als Liste von Abschnitten
 * des Berichts. Zahlen mit Verfahren, ohne Normwert.
 */
export function ablaufProtokoll(kopf, nachrichten) {
    const test = kopf.test, e = werteAblaufAus(nachrichten, test), nichts = t('hrv.nichtAuswertbar');
    const name = (art) => t('ablauf.schritt.' + art);
    const teile = [{ titel: t('ablauf.protokoll'),
        zeilen: [test.abgebrochen && [t('bericht.hinweis'), t('kurz.abgebrochen')], e.ohneEnde && [t('bericht.hinweis'), t('ablauf.ohneEnde')],
            [t('ablauf.geplant'), test.schritte.map((s) => s.art === 'atmen' ? name(s.art) : `${name(s.art)} ${t('ablauf.minuten', { n: zahl(s.min) })}`).join(' → ')]].filter(Boolean),
        tabelle: { kopfSpalten: 2, kopf: [t('ablauf.spalte.nr'), t('ablauf.spalte.schritt'), t('ablauf.spalte.ab'), t('detail.dauer'), t('bericht.spalte.puls'), ...(e.ausSchlagabstaenden ? [t('meditation.spalte.rmssd')] : [])],
            zeilen: e.abschnitte.map((a) => [zahl(a.nr), name(a.art), uhrzeit(a.von, true), dauerLang(a.dauerS) + (a.vollstaendig ? '' : ' ' + t('ablauf.vorzeitig')),
                a.puls === null ? nichts : rund(a.puls), ...(e.ausSchlagabstaenden ? [a.rmssd === null ? nichts : rund(a.rmssd)] : [])]) },
        text: [t('ablauf.verfahren'), !e.ausSchlagabstaenden && t('kurz.ohneAbstaende')].filter(Boolean) }];
    const wechsel = e.abschnitte.filter((a) => a.wechsel);
    if (wechsel.length) {
        const zelle = (a, minute) => { const m = a.wechsel.minuten.find((x) => x.minute === minute); return !m ? '–' : m.puls === null ? nichts : m.aenderung === null ? rund(m.puls) : `${rund(m.puls)} (${mitVorzeichen(m.aenderung)})`; };
        teile.push({ titel: t('ablauf.wechsel.titel'),
            tabelle: { kopfSpalten: 2, kopf: [t('ablauf.spalte.nr'), t('ablauf.spalte.wechsel'), t('ablauf.spalte.vorher'), ...MINUTEN_ZEIGEN.map((m) => t('aufrichten.spalte.minute', { n: zahl(m) }))],
                zeilen: wechsel.map((a) => [zahl(a.nr), `${name(e.abschnitte[a.nr - 2]?.art ?? '')} → ${name(a.art)}`,
                    a.wechsel.vorherPuls === null ? nichts : rund(a.wechsel.vorherPuls), ...MINUTEN_ZEIGEN.map((m) => zelle(a, m))]) },
            text: [t('ablauf.wechsel.verfahren')] });
    }
    const atmen = e.abschnitte.filter((a) => a.atmen);
    if (atmen.length && e.ausSchlagabstaenden) {
        teile.push({ titel: t('ablauf.atmen.titel'),
            tabelle: { kopf: [t('ablauf.spalte.nr'), t('kurz.atmen.unterschied'), t('kurz.atmen.ei'), t('kurz.atmen.gewertet')],
                zeilen: atmen.map((a) => [zahl(a.nr), a.atmen.gewertet ? `${rund(a.atmen.unterschied)} ${t('einheit.jeMinute')}` : nichts,
                    a.atmen.gewertet ? zahl(a.atmen.ei, 2) : nichts, t('hrv.nVon', { n: zahl(a.atmen.gewertet), gesamt: zahl(ZYKLEN) })]) },
            text: [t('kurz.atmen.verfahren')] });
    }
    return teile;
}

/** Abschnitte gleicher Haltung (kern/lage.js), je mit dem mittleren Puls aus den Pulswerten des Gurts. */
export function haltungsAbschnitte(lage, nachrichten) {
    const stuecke = haltungsVerlauf(lage);
    let i = 0;
    return stuecke.map((s) => {
        let summe = 0, anzahl = 0;
        while (i < nachrichten.length && nachrichten[i].t < s.von) i++;
        for (; i < nachrichten.length && nachrichten[i].t <= s.bis; i++) if (nachrichten[i].puls > 0) { summe += nachrichten[i].puls; anzahl++; }
        return { ...s, puls: anzahl ? summe / anzahl : null, pulsWerte: anzahl };
    });
}

/** Selbst eingetragene Blutdruckwerte einer geführten Messung als Texte („118/76 mmHg im Liegen“). */
export function blutdruckTexte(test) {
    return (test.blutdruck ?? []).map((b) => {
        const seit = test.stehenAb && b.t >= test.stehenAb ? Math.round((b.t - test.stehenAb) / 1000) : null;
        return `${zahl(b.sys)}/${zahl(b.dia)} mmHg ${seit === null ? t('protokoll.blutdruck.liegen') : t('protokoll.blutdruck.stehen', { min: zahl(Math.floor(seit / 60)), s: zahl(seit % 60) })}`;
    });
}

/** Der Bericht als reiner Text (zum Kopieren in eine Nachricht, ein Dokument oder eine KI). */
export function berichtAlsText(bericht) {
    const zeilen = [bericht.titel.toUpperCase(), bericht.hinweis, ''];
    for (const a of bericht.abschnitte) {
        zeilen.push(a.titel, '-'.repeat(Math.min(60, a.titel.length)));
        for (const [was, wert] of a.zeilen ?? []) zeilen.push(`${was}: ${wert}`);
        if (a.tabelle) {
            zeilen.push(a.tabelle.kopf.join(' | '));
            for (const z of a.tabelle.zeilen) zeilen.push(z.join(' | '));
        }
        // Marken ohne EKG haben nur die Pulskurve – im Text keine „Streifen“-Nummer.
        let nrStreifen = 0;
        for (const s of a.streifen ?? []) zeilen.push(s.ohneEkg ? `${t('bericht.marken.kurveText')}: ${s.titel}` : `${t('bericht.ekg.streifen', { n: zahl(++nrStreifen) })}: ${s.titel}`);
        for (const absatz of [...(a.text ?? []), ...(a.nurImText ?? [])]) zeilen.push(absatz);
        zeilen.push('');
    }
    return zeilen.join('\n').trimEnd() + '\n';
}

/** Verhältnis 30:15 als Text: Zahl mit den beiden Abständen, oder warum keine Zahl genannt wird. */
export function text3015(v) {
    return v.grund ? t('protokoll.3015.' + v.grund)
        : t('protokoll.3015.wert', { wert: zahl(v.wert, 2), lang: zahl(v.lang.ms / 1000, 2), sl: zahl(v.lang.schlag), kurz: zahl(v.kurz.ms / 1000, 2), sk: zahl(v.kurz.schlag) });
}
