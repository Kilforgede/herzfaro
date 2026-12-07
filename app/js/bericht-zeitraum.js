// Bericht über einen Zeitraum – mehrere Aufzeichnungen auf einem Blatt, für Ärztinnen und Ärzte (Druck/PDF) und als Text.
// Wie der Einzelbericht (bericht.js): Messwerte und wie sie zustande kamen, kein Urteil, keine Schwelle. Derselbe Aufbau aus
// Abschnitten, damit Bildschirm, Druck und Text aus einer Liste entstehen. Die Anzeige „Anspannung“ kommt hier nicht vor.
import { t, zahl, dauerLang, zeitpunkt, datumKurz, APP_NAME } from './texte/index.js';
import { tagesUebersicht } from './kern/tage.js';
import { werteStehtestAus } from './kern/stehtest.js';
import { blutdruckTexte, FASSUNG } from './bericht.js';

const MARKE_NAH_MS = 5000;      // „Puls zur Zeit der Marke“: der Pulswert des Gurts, der der Marke am nächsten liegt – höchstens so weit weg
const rund = (w) => zahl(Math.round(w));
const mitVorzeichen = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));

/** Beginn des Zeitraums „die letzten n Tage“ (heute mitgezählt), in Ortszeit. */
export function zeitraumBeginn(tage, jetzt = Date.now()) {
    const d = new Date(jetzt);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (tage - 1)).getTime();
}

/** Kalendertag in Ortszeit als Text „JJJJ-MM-TT“ (Wert eines Datumsfelds). */
export function tagText(ms) {
    const d = new Date(ms), zwei = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

/**
 * Eigener Zeitraum aus zwei Datumsfeldern („JJJJ-MM-TT“): von Mitternacht des ersten bis zum Ende des zweiten Tages, in Ortszeit.
 * Vertauschte Tage werden getauscht; ein unlesbares Datum gibt null.
 */
export function eigenerZeitraum(vonText, bisText) {
    const tag = (text) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''));
        if (!m) return null;
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return d.getDate() === Number(m[3]) && d.getMonth() === Number(m[2]) - 1 ? d : null;      // kein 31. Februar
    };
    let a = tag(vonText), b = tag(bisText);
    if (!a || !b) return null;
    if (a > b) [a, b] = [b, a];
    return { von: a.getTime(), bis: new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1).getTime() - 1 };
}

/** Die Aufzeichnungen eines Zeitraums: fertig, Beginn im Zeitraum; Übungs-Aufzeichnungen nur, wenn es keine echten gibt. Älteste zuerst. */
export function imZeitraum(koepfe, von, bis) {
    const drin = koepfe.filter((k) => k.status === 'fertig' && k.beginn >= von && k.beginn <= bis), echte = drin.filter((k) => !k.uebung);
    return (echte.length ? echte : drin).sort((a, b) => a.beginn - b.beginn);
}

/** Pulswert des Gurts, der dem Zeitpunkt am nächsten liegt (höchstens MARKE_NAH_MS entfernt), sonst null. */
export function pulsBei(nachrichten, zeit) {
    let bester = null, abstand = MARKE_NAH_MS;
    for (const n of nachrichten ?? []) {
        if (!(n.puls > 0)) continue;
        const a = Math.abs(n.t - zeit);
        if (a <= abstand) { abstand = a; bester = n.puls; }
        else if (n.t > zeit) break;
    }
    return bester;
}

/**
 * @param {Array} koepfe  Aufzeichnungen des Zeitraums (imZeitraum)
 * @param {{von:number, bis:number, name?:string, jetzt?:number, nachrichten?:Map<string,Array>}} o
 *        nachrichten = Rohdaten je Aufzeichnung, soweit geladen (gebraucht für Marken und geführte Messungen)
 *        wort = die Aufzeichnungen sind nach Bezeichnung oder Schlagwort ausgewählt – das steht dann im Bericht
 */
export function baueZeitraumBericht(koepfe, { von, bis, name = '', wort = '', jetzt = Date.now(), nachrichten = new Map() }) {
    const teile = [], strich = '–';
    const dauerS = koepfe.reduce((s, k) => s + (k.zusammenfassung?.dauerS ?? 0), 0), tage = tagesUebersicht(koepfe).filter((x) => x.aufzeichnungen > 0);
    teile.push({ titel: t('zeitraum.abschnitt'), zeilen: [
        name && [t('bericht.name'), name],
        [t('zeitraum.von'), datumKurz(von)],
        [t('zeitraum.bis'), datumKurz(bis)],
        wort && [t('zeitraum.auswahl'), t('zeitraum.auswahl.wert', { wort })],
        [t('zeitraum.aufzeichnungen'), zahl(koepfe.length)],
        [t('zeitraum.aufgezeichnet'), dauerLang(dauerS)],
        [t('zeitraum.tageMit'), zahl(tage.length)],
        [t('bericht.erstellt'), zeitpunkt(jetzt)],
        koepfe.some((k) => k.uebung) && [t('bericht.hinweis'), t('uebung.marke')],
    ].filter(Boolean), text: koepfe.length ? null : [t('zeitraum.leer')] });
    if (!koepfe.length) return { titel: t('zeitraum.titel'), hinweis: t('bericht.kopfzeile'), abschnitte: teile };

    const ruhe = (r) => (r ? rund(r.rmssd) : strich);
    teile.push({ titel: t('zeitraum.jeTag'), tabelle: {
        kopf: [t('zeitraum.spalte.tag'), t('zeitraum.spalte.anzahl'), t('detail.dauer'), t('zeitraum.spalte.pulsVonBis'), t('zeitraum.spalte.ruheAufrecht'), t('zeitraum.spalte.ruheLiegend'), t('detail.marken')],
        zeilen: [...tage].reverse().map((x) => [datumKurz(x.mittag), zahl(x.aufzeichnungen), dauerLang(x.dauerS), x.pulsMin === null ? strich : t('hrv.vonBis', { von: zahl(x.pulsMin), bis: zahl(x.pulsMax) }), ruhe(x.ruhe.aufrecht), ruhe(x.ruhe.liegend), zahl(x.marken)]),
    } });

    const tests = koepfe.filter((k) => k.test?.art === 'stehen' && nachrichten.has(k.id));
    if (tests.length) {
        const nichts = t('hrv.nichtAuswertbar');
        teile.push({ titel: t('zeitraum.tests'), tabelle: {
            kopf: [t('detail.beginn'), t('protokoll.liegepuls'), t('protokoll.groesste'), t('protokoll.gestanden'), t('protokoll.blutdruck')],
            zeilen: tests.map((k) => {
                const e = werteStehtestAus(nachrichten.get(k.id), k.test), blutdruck = blutdruckTexte(k.test);
                return [zeitpunkt(k.beginn), e.liegen.puls === null ? nichts : rund(e.liegen.puls),
                    e.groessteAenderung ? t('protokoll.groesste.wert', { aenderung: mitVorzeichen(e.groessteAenderung.wert), minute: zahl(e.groessteAenderung.minute) }) : strich,
                    k.test.stehenAb ? dauerLang(e.stehenDauerS) + (k.test.abgebrochen ? ` (${t('zeitraum.abgebrochen')})` : '') : strich,
                    blutdruck.length ? blutdruck.join('; ') : strich];
            }),
        }, text: [t('zeitraum.verfahren.tests')] });
    }

    const marken = koepfe.flatMap((k) => (k.marken ?? []).map((m) => ({ m, k })));
    if (marken.length) teile.push({ titel: t('zeitraum.marken'), tabelle: {
        kopf: [t('zeitraum.spalte.zeitpunkt'), t('bericht.spalte.marke'), t('zeitraum.spalte.pulsMarke')],
        zeilen: marken.map(({ m, k }) => { const puls = pulsBei(nachrichten.get(k.id), m.t); return [zeitpunkt(m.t), m.text, puls === null ? strich : zahl(puls)]; }),
    } });

    teile.push({ titel: t('zeitraum.liste'), tabelle: {
        kopf: [t('detail.beginn'), t('bericht.bezeichnung'), t('detail.dauer'), t('bericht.spalte.min'), t('bericht.spalte.mittel'), t('bericht.spalte.max')],
        zeilen: koepfe.map((k) => { const z = k.zusammenfassung;
            return [zeitpunkt(k.beginn), (k.art || t('verlauf.ohneNamen')) + (k.schlagworte?.length ? ` – ${k.schlagworte.join(', ')}` : '') + (k.unterbrochen ? ` (${t('verlauf.unterbrochen')})` : ''), dauerLang(z?.dauerS ?? 0),
                z?.pulsMin != null ? zahl(z.pulsMin) : strich, z?.pulsMittel != null ? zahl(z.pulsMittel) : strich, z?.pulsMax != null ? zahl(z.pulsMax) : strich]; }),
    } });

    const geraete = [...new Set(koepfe.map((k) => [k.geraet?.hersteller, k.geraet?.modell].filter(Boolean).join(' ')).filter(Boolean))];
    teile.push({ titel: t('bericht.verfahren'), zeilen: [
        geraete.length && [t('detail.gurt'), geraete.join('; ')],
        [t('bericht.app'), `${APP_NAME} ${FASSUNG}`],
    ].filter(Boolean), text: [
        t('bericht.verfahren.puls'),
        tage.some((x) => x.ruhe.aufrecht || x.ruhe.liegend) ? t('zeitraum.verfahren.ruhe') : null,
        marken.length ? t('zeitraum.verfahren.marken') : null,
        koepfe.some((k) => k.nachgeliefert?.length) ? t('bericht.verfahren.nachgeliefert') : null,
        t('zeitraum.verfahren.einzeln'),
    ].filter(Boolean) });
    teile.push({ titel: t('bericht.fehlt'), text: [t('bericht.fehlt.text')] });
    return { titel: t('zeitraum.titel'), hinweis: t('bericht.kopfzeile'), abschnitte: teile };
}
