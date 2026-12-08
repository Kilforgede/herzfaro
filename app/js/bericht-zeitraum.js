// Bericht über einen Zeitraum – mehrere Aufzeichnungen auf einem Blatt, für Ärztinnen und Ärzte (Druck/PDF) und als Text.
// Wie der Einzelbericht (bericht.js): Messwerte und wie sie zustande kamen, kein Urteil, keine Schwelle. Derselbe Aufbau aus
// Abschnitten, damit Bildschirm, Druck und Text aus einer Liste entstehen. Die Anzeige „Anspannung“ kommt hier nicht vor.
import { t, zahl, dauerLang, zeitpunkt, datumKurz, uhrzeit, APP_NAME } from './texte/index.js';
import { tagesUebersicht } from './kern/tage.js';
import { werteStehtestAus } from './kern/stehtest.js';
import { werteRuheAus, werteAtmenAus, ZYKLEN } from './kern/kurztest.js';
import { entpackeAufrichten, MINUTEN_ZEIGEN } from './kern/aufrichten.js';
import { werteAblaufAus } from './kern/ablauf.js';
import { pulsUmMarken } from './kern/marken.js';
import { blutdruckTexte, FASSUNG, haltungsAbschnitte } from './bericht.js';
import { lageDerAufzeichnung } from './kern/lage.js';
import { grenzenJeTag, PULS_UEBER, PULS_UNTER } from './kern/stunden.js';
import { entpackeSchlaf, RUHE_NACHT_MG, MINDEST_MS as SCHLAF_AB_MS, UNTERBRECHUNG_MS } from './kern/schlaf.js';
import { modellKennung, gespeichertePhasen, MINDEST_GUELTIG } from './kern/schlafphasen.js';

const MARKE_NAH_MS = 5000;      // „Puls zur Zeit der Marke“: der Pulswert des Gurts, der der Marke am nächsten liegt – höchstens so weit weg
const rund = (w) => zahl(Math.round(w));
const MARKE_KURVE_MS = 5 * 60_000, MARKEN_KURVEN = 30;      // wie im Einzelbericht (bericht.js)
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

/**
 * Für die Zeit über/unter Grenzen je Tag: die gewählten Aufzeichnungen und dazu die, die vor dem Zeitraum begannen und in ihn
 * hineinreichen (die Nacht vom Abend davor) – gezählt werden davon nur die Werte im Zeitraum. Wie bei imZeitraum: Übung und echte nie gemischt.
 */
export function hineinreichend(alle, gewaehlt, von) {
    const mitUebung = gewaehlt.length > 0 && gewaehlt.every((k) => k.uebung);
    const davor = alle.filter((k) => k.status === 'fertig' && k.beginn < von && (k.ende ?? k.beginn) >= von && k.uebung === mitUebung);
    return [...davor, ...gewaehlt];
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
export function baueZeitraumBericht(koepfe, { von, bis, name = '', wort = '', jetzt = Date.now(), nachrichten = new Map(), lage = new Map(), ekgFenster = new Map(), eigeneGrenze = null, grenzKoepfe = koepfe, schlafmodell = null }) {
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

    // Zeit über und unter Pulsgrenzen je Kalendertag (aus der Pulsverteilung im Kopf jeder Aufzeichnung, kern/stunden.js) –
    // nach der Uhrzeit der Werte: was nach Mitternacht gemessen wurde, zählt zum nächsten Tag.
    const grenzen = grenzenJeTag(grenzKoepfe.map((k) => k.verteilung), { eigene: eigeneGrenze });
    const grenzTage = [...grenzen.entries()].filter(([tag]) => tag >= tagText(von) && tag <= tagText(bis) && grenzen.get(tag).messS > 0).sort(([a], [b]) => (a < b ? -1 : 1));      // ältester Tag zuerst, wie „Je Tag“
    if (grenzTage.length) teile.push({ titel: t('zeitraum.grenzen', { ueber: zahl(PULS_UEBER), unter: zahl(PULS_UNTER) }), tabelle: {
        kopf: [t('zeitraum.spalte.tag'), t('bericht.grenzen.messzeit'), t('bericht.grenzen.ueber', { n: zahl(PULS_UEBER) }), t('bericht.grenzen.unter', { n: zahl(PULS_UNTER) }),
            ...(eigeneGrenze ? [t('bericht.grenzen.eigen', { n: zahl(eigeneGrenze) })] : [])],
        zeilen: grenzTage.map(([tag, e]) => [datumKurz(new Date(`${tag}T12:00:00`).getTime()), dauerLang(e.messS), dauerLang(e.ueberS), dauerLang(e.unterS), ...(eigeneGrenze ? [dauerLang(e.eigenS)] : [])]),
    }, text: [t('zeitraum.grenzen.verfahren'), t('bericht.grenzen.grenzen', { ueber: zahl(PULS_UEBER), unter: zahl(PULS_UNTER) }), eigeneGrenze && t('bericht.grenzen.eigenText', { n: zahl(eigeneGrenze) })].filter(Boolean) });

    const tests = koepfe.filter((k) => k.test?.art === 'stehen' && nachrichten.has(k.id));
    if (tests.length) {
        const nichts = t('hrv.nichtAuswertbar');
        const ergebnisse = tests.map((k) => werteStehtestAus(nachrichten.get(k.id), k.test));
        const mit3015 = ergebnisse.some((e) => e.v3015);          // Spalte nur, wenn wenigstens ein Gurt Schlagabstände lieferte
        teile.push({ titel: t('zeitraum.tests'), tabelle: {
            kopf: [t('detail.beginn'), t('protokoll.liegepuls'), t('protokoll.groesste'), ...(mit3015 ? [t('protokoll.3015')] : []), t('protokoll.gestanden'), t('protokoll.blutdruck')],
            zeilen: tests.map((k, i) => {
                const e = ergebnisse[i], blutdruck = blutdruckTexte(k.test);
                return [zeitpunkt(k.beginn), e.liegen.puls === null ? nichts : rund(e.liegen.puls),
                    e.groessteAenderung ? t('protokoll.groesste.wert', { aenderung: mitVorzeichen(e.groessteAenderung.wert), minute: zahl(e.groessteAenderung.minute) }) : strich,
                    ...(mit3015 ? [!e.v3015 ? strich : e.v3015.grund ? t('zeitraum.3015.keine') : zahl(e.v3015.wert, 2)] : []),
                    k.test.stehenAb ? dauerLang(e.stehenDauerS) + (k.test.abgebrochen ? ` (${t('zeitraum.abgebrochen')})` : '') : strich,
                    blutdruck.length ? blutdruck.join('; ') : strich];
            }),
        }, text: [t('zeitraum.verfahren.tests'), mit3015 && t('protokoll.3015.verfahren'), mit3015 && t('zeitraum.3015.grund')].filter(Boolean) });
    }

    // Puls nach dem Aufrichten im Alltag (Lagesensor; im Kopf jeder Aufzeichnung abgelegt, kern/aufrichten.js) – je Wechsel eine Zeile.
    // Auch aus Aufzeichnungen, die vor dem Zeitraum begannen (Nacht davor → Aufstehen am Morgen); die Zeitprüfung verhindert Doppeltes.
    const aufrichten = grenzKoepfe.flatMap((k) => entpackeAufrichten(k.aufrichten)).filter((a) => a.t >= von && a.t <= bis).sort((a, b) => a.t - b.t);
    if (aufrichten.length) {
        const nichts = t('hrv.nichtAuswertbar'), vz = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));
        const zelle = (a, minute) => { const m = a.minuten.find((x) => x.minute === minute); return !m ? strich : m.puls === null ? nichts : m.aenderung === null ? rund(m.puls) : `${rund(m.puls)} (${vz(m.aenderung)})`; };
        teile.push({ titel: t('aufrichten.titel'), tabelle: {
            kopf: [t('zeitraum.spalte.zeitpunkt'), t('protokoll.liegepuls'), ...MINUTEN_ZEIGEN.map((m) => t('aufrichten.spalte.minute', { n: zahl(m) }))],
            zeilen: aufrichten.map((a) => [zeitpunkt(a.t), a.liegepuls === null ? nichts : rund(a.liegepuls), ...MINUTEN_ZEIGEN.map((m) => zelle(a, m))]),
        }, text: [t('aufrichten.verfahren')] });
    }

    // Schlaf, geschätzt aus Liegen und Ruhe (kern/schlaf.js; im Kopf jeder Aufzeichnung abgelegt) – je Liegezeit eine Zeile, auch aus
    // Aufzeichnungen, die vor dem Zeitraum begannen; gezählt wird eine Liegezeit, die im Zeitraum endet. Schlafphasen stehen nur im
    // Einzelbericht (sie brauchen die ganze Schlagreihe) – hier nur, wenn sie beim Öffnen der Nacht geschätzt und mit ihr gespeichert
    // wurden (kopf.schlafphasen, gleiches Modell); nach „Aufgewacht – beenden“ öffnet die App die Nacht, dann sind sie da.
    const kennung = schlafmodell ? modellKennung(schlafmodell) : null, vier = schlafmodell?.zeigen === 'vier';
    const schlaf = grenzKoepfe.flatMap((k) => entpackeSchlaf(k.schlaf).map((s) => ({ ...s, phasen: kennung ? gespeichertePhasen(k, kennung, s.von, s.bis) : null })))
        .filter((s) => s.bis >= von && s.bis <= bis).sort((a, b) => a.von - b.von);
    if (schlaf.length) {
        const nichts = t('hrv.nichtAuswertbar'), mitRmssd = schlaf.some((s) => s.rmssdAbschnitte > 0), mitPhasen = schlaf.some((s) => s.phasen);
        const dauer = (min) => dauerLang(min * 60);
        const phasenText = (ph) => (!ph ? strich : !ph.auswertbar ? t('schlaf.phasen.nicht', { anteil: zahl(Math.round(100 * ph.anteilGueltig)) })
            : vier ? t('schlaf.phasen.vier', { wach: dauer(ph.minuten.wach), rem: dauer(ph.minuten.rem), leicht: dauer(ph.minuten.leicht), tief: dauer(ph.minuten.tief) })
                : t('schlaf.phasen.drei', { wach: dauer(ph.minuten.wach), rem: dauer(ph.minuten.rem), nrem: dauer(ph.minuten.leicht + ph.minuten.tief) }));
        teile.push({ titel: t('schlaf.titel'), tabelle: {
            kopf: [t('zeitraum.spalte.nacht'), t('schlaf.zeit'), t('detail.dauer'), t('zeitraum.schlaf.aufgestanden'), t('schlaf.unruhig'), t('zeitraum.schlaf.puls'), t('zeitraum.schlaf.tiefst'), ...(mitRmssd ? [t('zeitraum.schlaf.rmssd')] : []), ...(mitPhasen ? [t('schlaf.phasen')] : [])],
            zeilen: schlaf.map((s) => [datumKurz(s.von), `${uhrzeit(s.von)}–${uhrzeit(s.bis)}${s.imBett ? ` (${t('zeitraum.schlaf.imBett')})` : ''}`, dauerLang((s.bis - s.von) / 1000),
                !s.aufgestanden ? strich : s.aufgestanden.length ? `${zahl(s.aufgestanden.length)}× (${s.aufgestanden.map((u) => uhrzeit(u)).join(', ')})` : zahl(0),
                s.unruhigMin === null ? strich : t('schlaf.minuten', { n: zahl(s.unruhigMin) }), s.pulsMittel === null ? nichts : rund(s.pulsMittel),
                s.pulsTiefstMinute === null ? nichts : `${rund(s.pulsTiefstMinute)} (${uhrzeit(s.tiefstUm)})`, ...(mitRmssd ? [s.rmssdMittel === null ? nichts : `${rund(s.rmssdMittel)} ms`] : []), ...(mitPhasen ? [phasenText(s.phasen)] : [])]),
        }, text: [t('schlaf.verfahren', { mg: zahl(RUHE_NACHT_MG), stunden: zahl(SCHLAF_AB_MS / 3600_000), minuten: zahl(UNTERBRECHUNG_MS / 60_000) }), t('schlaf.grenzen', { stunden: zahl(SCHLAF_AB_MS / 3600_000) }), schlaf.some((s) => s.imBett) && t('zeitraum.schlaf.imBettText'),
            mitPhasen ? t('schlaf.phasen.verfahren', { naechte: zahl(schlafmodell.pruefung.naechte), kappa: zahl(vier ? schlafmodell.pruefung.kappa4 : schlafmodell.pruefung.kappa3, 2),
                treffer: zahl(Math.round(100 * (vier ? schlafmodell.pruefung.genau4 : schlafmodell.pruefung.genau3))), stufen: t(vier ? 'schlaf.phasen.stufen.vier' : 'schlaf.phasen.stufen.drei'), gueltig: zahl(100 * MINDEST_GUELTIG) })
                : t('zeitraum.schlaf.phasen'), mitPhasen && schlaf.some((s) => !s.phasen) && t('zeitraum.schlaf.phasenFehlen')].filter(Boolean) });
    }

    // Kurze geführte Messungen (kern/kurztest.js): je Messung eine Zeile – Zahlen mit Verfahren, ohne Normwert.
    const atmen = koepfe.filter((k) => k.test?.art === 'atmen' && nachrichten.has(k.id));
    if (atmen.length) {
        const nichts = t('hrv.nichtAuswertbar');
        teile.push({ titel: t('zeitraum.atmen'), tabelle: { kopfSpalten: 2,
            kopf: [t('detail.beginn'), t('kurz.haltung'), t('kurz.atmen.ruhepuls'), t('kurz.atmen.unterschied'), t('kurz.atmen.ei'), t('kurz.atmen.gewertet')],
            zeilen: atmen.map((k) => {
                const e = werteAtmenAus(nachrichten.get(k.id), k.test), mit = e.ausSchlagabstaenden && e.gewertet;
                return [zeitpunkt(k.beginn), t('kurz.haltung.' + k.test.haltung), e.ruhePuls === null ? nichts : rund(e.ruhePuls),
                    mit ? rund(e.unterschied) : strich, mit ? zahl(e.ei, 2) : strich, e.ausSchlagabstaenden ? t('hrv.nVon', { n: zahl(e.gewertet), gesamt: zahl(ZYKLEN) }) : strich];
            }),
        }, text: [t('kurz.atmen.verfahren')] });
    }
    // Eigene Abläufe (kern/ablauf.js): je Abschnitt eine Zeile; nach einem Wechsel die späteste erreichte Minute 1/3/5/10 mit Änderung.
    const ablaeufe = koepfe.filter((k) => k.test?.art === 'ablauf' && nachrichten.has(k.id));
    if (ablaeufe.length) {
        const nichts = t('hrv.nichtAuswertbar'), vz = (w) => (Math.round(w) >= 0 ? '+' : '−') + zahl(Math.abs(Math.round(w)));
        teile.push({ titel: t('zeitraum.ablauf'), tabelle: { kopfSpalten: 2,
            kopf: [t('detail.beginn'), t('ablauf.spalte.schritt'), t('detail.dauer'), t('bericht.spalte.puls'), t('zeitraum.ablauf.wechsel')],
            zeilen: ablaeufe.flatMap((k) => werteAblaufAus(nachrichten.get(k.id), k.test).abschnitte.map((a, i) => {
                const m = a.wechsel && [...a.wechsel.minuten].reverse().find((x) => [10, 5, 3, 1].includes(x.minute) && x.puls !== null);
                return [i === 0 ? zeitpunkt(k.beginn) : '', `${zahl(a.nr)}. ${t('ablauf.schritt.' + a.art)}`, dauerLang(a.dauerS), a.puls === null ? nichts : rund(a.puls),
                    m ? (m.aenderung === null ? t('zeitraum.ablauf.wechsel.ohne', { minute: zahl(m.minute), puls: rund(m.puls) }) : t('zeitraum.ablauf.wechsel.wert', { minute: zahl(m.minute), puls: rund(m.puls), aenderung: vz(m.aenderung) })) : strich];
            })),
        }, text: [t('ablauf.wechsel.verfahren')] });
    }
    const ruhemessungen = koepfe.filter((k) => k.test?.art === 'ruhe' && nachrichten.has(k.id));
    if (ruhemessungen.length) {
        const nichts = t('hrv.nichtAuswertbar');
        teile.push({ titel: t('zeitraum.ruhe'), tabelle: { kopfSpalten: 2,
            kopf: [t('detail.beginn'), t('kurz.haltung'), t('bericht.spalte.puls'), t('kurz.ruhe.rmssd')],
            zeilen: ruhemessungen.map((k) => {
                const e = werteRuheAus(nachrichten.get(k.id), k.test);
                return [zeitpunkt(k.beginn), t('kurz.haltung.' + k.test.haltung), !e.vollstaendig ? t('kurz.zuKurz') : e.puls === null ? nichts : rund(e.puls),
                    !e.ausSchlagabstaenden ? strich : !e.vollstaendig ? t('kurz.zuKurz') : e.rmssd === null ? nichts : `${rund(e.rmssd)} ms`];
            }),
        }, text: [t('kurz.ruhe.verfahren')] });
    }

    const marken = koepfe.flatMap((k) => (k.marken ?? []).map((m) => ({ m, k })));
    // Haltung laut Lagesensor je Aufzeichnung (nur wo Lage geladen ist) – für das Band unter der Kurve an jeder Marke wie im Einzelbericht.
    const haltungVon = new Map();
    const haltungUm = (k, von, bis) => {
        if (!lage.get(k.id)?.length) return [];
        if (!haltungVon.has(k.id)) haltungVon.set(k.id, haltungsAbschnitte(lageDerAufzeichnung(lage.get(k.id), k.beginn, k.ende ?? k.beginn), nachrichten.get(k.id) ?? []));
        return haltungVon.get(k.id).filter((h) => h.bis > von && h.von < bis).map((h) => ({ von: Math.max(h.von, von), bis: Math.min(h.bis, bis), haltung: h.haltung }));
    };
    // Wie im Einzelbericht (kern/marken.js): Puls 5 min davor, ±1 min, 5 min danach und der höchste danach.
    // Dazu je Marke (höchstens MARKEN_KURVEN) die Pulskurve 5 min davor bis 5 min danach, nummeriert wie die Tabelle.
    if (marken.length) teile.push({ titel: t('zeitraum.marken'), tabelle: { kopfSpalten: 3,
        kopf: [t('ablauf.spalte.nr'), t('zeitraum.spalte.zeitpunkt'), t('bericht.spalte.marke'), t('bericht.marken.davor'), t('bericht.marken.um'), t('bericht.marken.danach'), t('bericht.marken.hoechster')],
        zeilen: marken.map(({ m, k }, i) => {
            const [u] = pulsUmMarken(nachrichten.get(k.id) ?? [], [], [m]), w = (x) => (x === null ? strich : rund(x));
            return [zahl(i + 1), zeitpunkt(m.t), m.text, w(u.davor), w(u.um), w(u.danach), u.hoechsterDanach === null ? strich : zahl(u.hoechsterDanach)];
        }),
    }, streifen: marken.slice(0, MARKEN_KURVEN).filter(({ k }) => nachrichten.has(k.id)).map(({ m, k }) => {
        // EKG um die Marke, wenn dort welches liegt (ekgFenster: id → [{ t, von, bis }], ansicht-bericht.js lädt es Aufzeichnung für Aufzeichnung)
        const f = (ekgFenster.get(k.id) ?? []).find((x) => x.t === m.t);
        return { von: f ? f.von : m.t, bis: f ? f.bis : m.t, ohneEkg: !f, quelle: k.id, nr: marken.findIndex((x) => x.m === m) + 1,
        titel: `${zahl(marken.findIndex((x) => x.m === m) + 1)}. ${zeitpunkt(m.t)} „${m.text}“` + (f ? ` – ${t('bericht.marken.ekgVonBis', { von: uhrzeit(f.von, true), bis: uhrzeit(f.bis, true) })}` : ''),
        kurve: { von: m.t - MARKE_KURVE_MS, bis: m.t + MARKE_KURVE_MS, titel: t('bericht.marken.kurve', { von: uhrzeit(m.t - MARKE_KURVE_MS), bis: uhrzeit(m.t + MARKE_KURVE_MS) }), haltung: haltungUm(k, m.t - MARKE_KURVE_MS, m.t + MARKE_KURVE_MS) } }; }),
    text: marken.length > MARKEN_KURVEN ? [t('zeitraum.marken.kurven', { n: zahl(MARKEN_KURVEN) })] : undefined });

    teile.push({ titel: t('zeitraum.liste'), tabelle: { kopfSpalten: 2,
        kopf: [t('detail.beginn'), t('bericht.bezeichnung'), t('detail.dauer'), t('bericht.spalte.min'), t('bericht.spalte.mittel'), t('bericht.spalte.max')],
        zeilen: koepfe.map((k) => { const z = k.zusammenfassung;
            return [zeitpunkt(k.beginn), (k.art || t('verlauf.ohneNamen')) + (k.schlagworte?.length ? ` – ${k.schlagworte.join(', ')}` : '') + (k.unterbrochen ? ` (${t('verlauf.unterbrochen')})` : ''), dauerLang(z?.dauerS ?? 0),
                z?.pulsMin != null ? zahl(z.pulsMin) : strich, z?.pulsMittel != null ? zahl(z.pulsMittel) : strich, z?.pulsMax != null ? zahl(z.pulsMax) : strich]; }),
    } });

    // Wie beim Einzelbericht: Erklärungen nicht in jedem Abschnitt, sondern gesammelt am Ende (teil.erklaerung hält sie je Abschnitt).
    const erklaert = [];
    for (const teil of teile) {
        if (!teil.text?.length || !teil.tabelle) continue;
        teil.text.forEach((absatz, i) => erklaert.push(i === 0 ? `${teil.titel}: ${absatz}` : absatz));
        teil.erklaerung = teil.text; teil.text = null;
    }
    const geraete = [...new Set(koepfe.map((k) => [k.geraet?.hersteller, k.geraet?.modell].filter(Boolean).join(' ')).filter(Boolean))];
    teile.push({ titel: t('bericht.verfahren'), verfahren: true, zeilen: [
        geraete.length && [t('detail.gurt'), geraete.join('; ')],
        [t('bericht.app'), `${APP_NAME} ${FASSUNG}`],
    ].filter(Boolean), text: [
        t('bericht.verfahren.puls'),
        tage.some((x) => x.ruhe.aufrecht || x.ruhe.liegend) ? t('zeitraum.verfahren.ruhe') : null,
        marken.length ? t('zeitraum.verfahren.marken') : null,
        koepfe.some((k) => k.nachgeliefert?.length) ? t('bericht.verfahren.nachgeliefert') : null,
        t('zeitraum.verfahren.einzeln'),
        ...erklaert,
        t('bericht.fehlt.text'),
    ].filter(Boolean) });
    return { titel: t('zeitraum.titel'), hinweis: t('bericht.kopfzeile'), abschnitte: teile };
}
