// Anzeige „Anspannung“: die Schwankung von Schlag zu Schlag (RMSSD) im Vergleich mit dem eigenen üblichen Bereich der Person.
// Eine Anzeige fürs Wohlbefinden – die einzige Stelle, an der die App einordnet (AGENTS.md, „Eine Ausnahme
// fürs Wohlbefinden“). Kein Vergleich mit anderen Menschen, kein Krankheitsbezug, keine Warnung, nicht im Bericht.
// Fundstellen und Prüfstand: tools/notes/wissenschaft.md, Abschnitt 4 („Eigener üblicher Bereich“), ausführlich in
// research_notes/Eigener Bereich der Herzschlag-Variabilität.md.
//
// Aus Quellen übernommen:
//   – gerechnet wird mit dem natürlichen Logarithmus von RMSSD, weil RMSSD schief verteilt ist (Plews 2012; Shaffer & Ginsberg 2017)
//   – üblicher Bereich = Mittel ± 1 Standardabweichung der eigenen Werte aus den letzten 60 Tagen (Beschreibung von HRV4Training;
//     Kubios nennt mit „etwa 68 % deiner Werte“ dasselbe) – das ist Hersteller-Dokumentation, keine geprüfte Studie
//   – ein Wert über dem Bereich ist eine Abweichung, kein „besser“ (Vesterinen 2016; Shaffer & Ginsberg 2017)
//   – Ruhe-Bedingungen: gleiche Haltung, still, erst nach 60–90 s Einschwingen messen (Krejčí 2018; Laborde 2017); 2 Minuten
//     genügen für RMSSD (Muñoz 2015); gleich lange Fenster vergleichen (Laborde 2017); nur zur gleichen Tageszeit vergleichen
//     (Sammito 2024); Fenster mit 10 % oder mehr ausgenommenen Abständen zählen nicht (Altini & Plews 2021)
//   – rund zwei Wochen, bis ein Bereich brauchbar ist, drei Wochen bis er sich gesetzt hat (Plews 2012, Kubios, Garmin)
// Eigene Festlegungen – in keiner Quelle geprüft und so auch in der App benannt:
//   – der laufende Vergleich während einer Messung überhaupt (alle Quellen vergleichen eine feste Morgen- oder Nachtmessung)
//   – Ruhe-Fenster aus allen Aufzeichnungen statt einer festen Morgenmessung; dafür getrennte Bereiche je Haltung und je
//     Tageszeit (6–22 Uhr und 22–6 Uhr)
//   – die Breite des Bereichs gilt für ein einzelnes 2-Minuten-Fenster: Streuung von Tag zu Tag plus Streuung innerhalb der Tage;
//     so liegt bei unveränderter Verfassung etwa jeder dritte Wert außerhalb – das steht in der App
//   – mindestens ±0,1 (rund ±10 %) breit, weil die Messung selbst etwa so stark streut (Altini & Plews 2021: rund 12 %)
//   – mindestens 10 Tage mit Werten; „vorläufig“ bis 21 Tage
import { bildeSchlaege } from './schlagreihe.js';
import { klassifiziere, zeitfenster } from './kennzahlen.js';
import { haltungAus, haltungsVerlauf, lageImZeitraum, RUHE_BIS_MG } from './lage.js';

export const VERFAHREN_NR = 3;                  // steigt, wenn sich die Ruhe-Fenster anders berechnen – dann wird neu gerechnet (2: Lückenmarke der Schlagreihe am Beginn des Verdachts; 3: geführte Ruhemessung auch mit Lagesensor, 07.12.2026)
export const FENSTER_MS = 120_000;
export const EINSCHWING_MS = 90_000;
export const TAGE_ZURUECK = 60, TAGE_MINDESTENS = 10, TAGE_VORLAEUFIG_BIS = 21;
export const MINDEST_SD = 0.1;
const WEITER_MS = 30_000, TAG_MS = 86_400_000, LAGE_LUECKE_MS = 10_000, LAGE_MINDESTENS = 40;

/** Tag (Ortszeit, „2026-12-05“) und Tageszeit eines Zeitpunkts. */
export function ortszeit(t) {
    const d = new Date(t), zwei = (n) => String(n).padStart(2, '0');
    return { tag: `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`, zeit: d.getHours() >= 6 && d.getHours() < 22 ? 'tag' : 'nacht' };
}
export const zelleFuer = (haltung, zeit) => `${haltung}-${zeit}`;
/** Tag, zu dem ein Wert für Bereich und Verlauf zählt: nachts (22–6 Uhr) der Tag des Abends – eine Nacht ist ein Tag, nicht zwei. */
export function zellenTag(t) {
    // Über das Datum, nicht über „minus 6 Stunden“ – sonst fiele in der Nacht der Zeitumstellung eine Stunde auf den falschen Tag.
    const d = new Date(t);
    return d.getHours() < 6 ? ortszeit(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12).getTime()).tag : ortszeit(t).tag;
}

/**
 * Ruhe-Fenster einer Aufzeichnung: 2 Minuten in gleicher Haltung und still (Lagesensor), frühestens 90 s nach einem Wechsel,
 * mit auswertbarer Schwankung. Bei einer vollständigen geführten Ruhemessung (kern/kurztest.js) zählt deren festes Fenster (90 s nach
 * Beginn, 2 Minuten) – auch mit Lagesensor, dessen Abschnitte sonst fast nie die ganzen 3:30 lang sind. Haltung: laut Lagesensor, wenn er
 * das Fenster abdeckt (und dort Unruhe gemessen hat, zählt es nicht); sonst die Angabe der Person (sitzend zählt als aufrecht).
 * Ohne Lagesensor und ohne geführte Ruhemessung lässt sich Ruhe nicht feststellen.
 * @param {object|null} [test]  Angaben zur geführten Messung aus dem Kopf der Aufzeichnung
 * @returns {Array<{t:number, ln:number, haltung:'aufrecht'|'liegend'}>}  t = Mitte des Fensters, ln = ln(RMSSD in ms)
 */
export function ruheFenster(nachrichten, lage, test = null) {
    if (test?.art === 'ruhe') return gefuehrtesFenster(nachrichten, test, lage);
    if (!lage.length) return [];
    const schlaege = bildeSchlaege(nachrichten);
    if (!schlaege.t.length) return [];
    const klasse = klassifiziere(schlaege.rrMs, schlaege.nachLuecke), aus = [];
    let ab = 0;                                                    // Lage-Einträge sind geordnet: nicht jedes Mal von vorn suchen
    for (const stueck of haltungsVerlauf(lage)) {
        let von = stueck.von + EINSCHWING_MS;
        while (von + FENSTER_MS <= stueck.bis) {
            while (ab < lage.length && lage[ab].t < von) ab++;
            let bis = ab;
            while (bis < lage.length && lage[bis].t <= von + FENSTER_MS) bis++;
            const l = lageImZeitraum(lage.slice(ab, bis), von, von + FENSTER_MS);
            const k = l.ruhig && l.anzahl >= LAGE_MINDESTENS ? zeitfenster(schlaege, klasse, von, von + FENSTER_MS) : null;
            if (k && k.guete !== 'nicht-auswertbar' && k.rmssd > 0) { aus.push({ t: von + FENSTER_MS / 2, ln: Math.log(k.rmssd), haltung: stueck.haltung }); von += FENSTER_MS; }
            else von += WEITER_MS;
        }
    }
    return aus;
}

// Das Fenster der geführten Ruhemessung: 90 s nach dem Beginn, 2 Minuten lang – nur wenn die Messung so lange lief.
function gefuehrtesFenster(nachrichten, test, lage = []) {
    const von = test.beginn + EINSCHWING_MS;
    if (!Number.isFinite(von) || !((test.ende ?? 0) >= von + FENSTER_MS - 500)) return [];
    let haltung = test.haltung === 'liegend' ? 'liegend' : 'aufrecht';
    const l = lage.length ? lageImZeitraum(lage, von, von + FENSTER_MS) : null;
    if (l && l.anzahl >= LAGE_MINDESTENS) { if (!l.ruhig) return []; haltung = l.haltung; }
    const schlaege = bildeSchlaege(nachrichten);
    if (!schlaege.t.length) return [];
    const k = zeitfenster(schlaege, klassifiziere(schlaege.rrMs, schlaege.nachLuecke), von, von + FENSTER_MS);
    return k.guete !== 'nicht-auswertbar' && k.rmssd > 0 ? [{ t: von + FENSTER_MS / 2, ln: Math.log(k.rmssd), haltung }] : [];
}

/** Ruhe-Fenster platzsparend für den Kopf der Aufzeichnung: [Zeit, ln × 1000, 0 = aufrecht / 1 = liegend]. */
export const packeRuhe = (fenster) => ({ v: VERFAHREN_NR, fenster: fenster.map((f) => [f.t, Math.round(f.ln * 1000), f.haltung === 'liegend' ? 1 : 0]) });
export const entpackeRuhe = (ruhe) => (ruhe?.v === VERFAHREN_NR && Array.isArray(ruhe.fenster) ? ruhe.fenster : [])
    .filter((f) => Array.isArray(f) && f.length === 3 && f.every(Number.isFinite)).map(([t, ln, h]) => ({ t, ln: ln / 1000, haltung: h === 1 ? 'liegend' : 'aufrecht' }));

/** Prüft die Ruhe-Fenster aus einer Sicherung; Unbrauchbares ergibt null – dann werden sie aus den Rohdaten neu berechnet. */
export function saeubereRuhe(roh) {
    if (roh?.v !== VERFAHREN_NR || !Array.isArray(roh.fenster)) return null;
    const fenster = roh.fenster.filter((f) => Array.isArray(f) && f.length === 3 && f.every(Number.isFinite)).slice(0, 50_000).map(([t, ln, h]) => [t, Math.round(ln), h === 1 ? 1 : 0]);
    return fenster.length === roh.fenster.length ? { v: VERFAHREN_NR, fenster } : null;
}

/**
 * Üblicher Bereich je Zelle (Haltung × Tageszeit) aus den Ruhe-Fenstern der letzten 60 Tage.
 * Jeder Tag zählt gleich viel, egal wie lange an ihm aufgezeichnet wurde.
 * @returns {Map<string, {tage:number, bereich:{mittel:number, sd:number, unten:number, oben:number, vorlaeufig:boolean}|null}>}
 */
export function ueblicheBereiche(fenster, jetzt) {
    const zellen = new Map();
    for (const f of fenster) {
        if (f.t > jetzt || f.t < jetzt - TAGE_ZURUECK * TAG_MS) continue;
        const o = ortszeit(f.t), zelle = zelleFuer(f.haltung, o.zeit);
        if (!zellen.has(zelle)) zellen.set(zelle, new Map());
        const tage = zellen.get(zelle), schluessel = zellenTag(f.t), tag = tage.get(schluessel) ?? { n: 0, summe: 0, quadrate: 0 };
        tag.n++; tag.summe += f.ln; tag.quadrate += f.ln * f.ln;
        tage.set(schluessel, tag);
    }
    const aus = new Map();
    for (const [zelle, tage] of zellen) {
        const n = tage.size;
        if (n < TAGE_MINDESTENS) { aus.set(zelle, { tage: n, bereich: null }); continue; }
        const mittelJeTag = [...tage.values()].map((d) => d.summe / d.n), mittel = mittelJeTag.reduce((s, m) => s + m, 0) / n;
        const zwischen = mittelJeTag.reduce((s, m) => s + (m - mittel) ** 2, 0) / (n - 1);
        const mehrfach = [...tage.values()].filter((d) => d.n >= 2);
        const innerhalb = mehrfach.length ? mehrfach.reduce((s, d) => s + Math.max(0, d.quadrate - d.summe * d.summe / d.n) / (d.n - 1), 0) / mehrfach.length : 0;
        const sd = Math.max(MINDEST_SD, Math.sqrt(zwischen + innerhalb));
        aus.set(zelle, { tage: n, bereich: { mittel, sd, unten: mittel - sd, oben: mittel + sd, vorlaeufig: n < TAGE_VORLAEUFIG_BIS } });
    }
    return aus;
}

/** 'niedriger' (Schwankung unter dem üblichen Bereich) | 'ueblich' | 'hoeher'. */
export const stufeFuer = (ln, bereich) => (ln < bereich.unten ? 'niedriger' : ln > bereich.oben ? 'hoeher' : 'ueblich');

/**
 * Stand der Anzeige in diesem Augenblick.
 * @param {Array} nachrichten  Nachrichten des Gurts aus den letzten Minuten ({t, rr})
 * @param {Array} lage         Lage-Einträge der letzten Minuten
 * @param {Map} bereiche       aus ueblicheBereiche()
 * @returns {{zustand:'ohne-lage'|'warten'|'nicht-auswertbar'|'sammeln'|'stufe', restS?:number, haltung?:string, zeit?:string,
 *            tage?:number, rmssd?:number, stufe?:string, vorlaeufig?:boolean, untenMs?:number, obenMs?:number}}
 */
export function standJetzt(nachrichten, lage, bereiche, jetzt) {
    const letzte = lage.at(-1);
    if (!letzte || jetzt - letzte.t > LAGE_LUECKE_MS) return { zustand: 'ohne-lage' };
    // Seit wann dieselbe Haltung ohne Lücke? Und wann zuletzt Bewegung?
    const haltung = haltungAus(letzte.x, letzte.y, letzte.z).haltung;
    let seit = letzte.t, unruhe = -Infinity;
    for (let i = lage.length - 1; i >= 0; i--) {
        const e = lage[i];
        if (seit - e.t > LAGE_LUECKE_MS || haltungAus(e.x, e.y, e.z).haltung !== haltung) break;
        seit = e.t;
        if (unruhe === -Infinity && e.bewegung >= RUHE_BIS_MG) unruhe = e.t;
    }
    const ruhe = lageImZeitraum(lage, jetzt - FENSTER_MS, jetzt);
    const rest = Math.max(seit + EINSCHWING_MS + FENSTER_MS - jetzt, ruhe.ruhig ? 0 : unruhe + FENSTER_MS - jetzt, ruhe.ruhig || !haltung ? 0 : 1000);
    if (!haltung || rest > 0) return { zustand: 'warten', restS: Math.max(1, Math.ceil(rest / 1000)), haltung };

    const schlaege = bildeSchlaege(nachrichten);
    const k = zeitfenster(schlaege, klassifiziere(schlaege.rrMs, schlaege.nachLuecke), jetzt - FENSTER_MS, jetzt);
    if (k.guete === 'nicht-auswertbar' || !(k.rmssd > 0)) return { zustand: 'nicht-auswertbar', haltung };
    const zeit = ortszeit(jetzt).zeit, eintrag = bereiche.get(zelleFuer(haltung, zeit));
    if (!eintrag?.bereich) return { zustand: 'sammeln', haltung, zeit, tage: eintrag?.tage ?? 0, rmssd: k.rmssd };
    const b = eintrag.bereich;
    return { zustand: 'stufe', stufe: stufeFuer(Math.log(k.rmssd), b), vorlaeufig: b.vorlaeufig, haltung, zeit, tage: eintrag.tage, rmssd: k.rmssd, untenMs: Math.exp(b.unten), obenMs: Math.exp(b.oben) };
}

// ── Verlauf über Tage ──
// Aus Quellen: Tageswert = Mittel der ln RMSSD eines Tages; stabiler Wert = gleitendes Mittel über 7 Tage, nur wenn mindestens 3 der
// 7 Tage einen Wert haben (Plews 2012, Vesterinen 2016, HRV4Training; mindestens 3 von 7: Plews 2014). Verglichen wird mit
// demselben üblichen Bereich wie die Anzeige (ueblicheBereiche). Eigene Festlegung: 28 Tage im Bild; je Haltung und Tageszeit getrennt
// wie der Bereich – gezeigt wird die Zelle mit den meisten Tagen. Eine Nacht zählt als ein Tag (der des Abends, zellenTag).
export const SIEBEN_TAGE = 7, SIEBEN_MINDESTENS = 3, VERLAUF_TAGE = 28;

const tagVon = (d) => ortszeit(d.getTime()).tag;

/** Die Zelle (Haltung und Tageszeit) mit den meisten Tagen mit Ruhe-Werten in den letzten 60 Tagen; null ohne Werte. */
export function haeufigsteZelle(fenster, jetzt) {
    const tage = new Map();
    for (const f of fenster) {
        if (f.t > jetzt || f.t < jetzt - TAGE_ZURUECK * TAG_MS) continue;
        const o = ortszeit(f.t), zelle = zelleFuer(f.haltung, o.zeit);
        if (!tage.has(zelle)) tage.set(zelle, new Set());
        tage.get(zelle).add(zellenTag(f.t));
    }
    let beste = null;
    for (const [zelle, menge] of tage) if (!beste || menge.size > beste.tage) beste = { zelle, tage: menge.size };
    return beste?.zelle ?? null;
}

/**
 * Verlauf einer Zelle über die letzten Kalendertage.
 * @returns {{tage:Array<{tag:string, mittag:number, ln:number|null, sieben:number|null}>, bereich:object|null, stufe:string|null, sieben:number|null}}
 *          ln = Tagesmittel, sieben = gleitendes 7-Tage-Mittel (null bei weniger als 3 Tagen mit Wert); stufe/sieben = Stand des letzten Tages
 */
export function tagesVerlauf(fenster, jetzt, zelle, anzahl = VERLAUF_TAGE) {
    const jeTag = new Map();
    for (const f of fenster) {
        if (f.t > jetzt || f.t < jetzt - TAGE_ZURUECK * TAG_MS) continue;
        const o = ortszeit(f.t);
        if (zelleFuer(f.haltung, o.zeit) !== zelle) continue;
        const schluessel = zellenTag(f.t), d = jeTag.get(schluessel) ?? { n: 0, summe: 0 };
        d.n++; d.summe += f.ln; jeTag.set(schluessel, d);
    }
    // Kalendertage rückwärts über das Datum (nicht über 24 Stunden – sonst verrutscht es an der Zeitumstellung).
    const heute = new Date(jetzt), tage = [];
    for (let i = anzahl + SIEBEN_TAGE - 2; i >= 0; i--) {
        const d = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - i, 12);
        const wert = jeTag.get(tagVon(d));
        tage.push({ tag: tagVon(d), mittag: d.getTime(), ln: wert ? wert.summe / wert.n : null });
    }
    for (let i = 0; i < tage.length; i++) {
        const mitWert = tage.slice(Math.max(0, i - SIEBEN_TAGE + 1), i + 1).filter((x) => x.ln !== null);
        tage[i].sieben = i >= SIEBEN_TAGE - 1 && mitWert.length >= SIEBEN_MINDESTENS ? mitWert.reduce((s, x) => s + x.ln, 0) / mitWert.length : null;
    }
    const sichtbar = tage.slice(SIEBEN_TAGE - 1), bereich = ueblicheBereiche(fenster, jetzt).get(zelle)?.bereich ?? null, letzter = sichtbar.at(-1)?.sieben ?? null;
    return { tage: sichtbar, bereich, sieben: letzter, stufe: bereich && letzter !== null ? stufeFuer(letzter, bereich) : null };
}
