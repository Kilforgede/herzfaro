// Ansicht „Bericht“: der Messbericht zu einer Aufzeichnung – zum Drucken (oder als PDF speichern) und als Text zum Kopieren.
// Bildschirm, Druck und Text kommen aus derselben Liste von Abschnitten (bericht.js).
import { el, fuelle, setzeText } from './dom.js';
import { t, zahl, uhrzeit, datumKurz, dauerLang } from '../texte/index.js';
import { Spur } from './spur.js';
import { app } from '../app.js';
import { eigeneGrenze } from './einstellungen.js';
import { STUNDEN_AB_MS, VERTEILUNG_V } from '../kern/stunden.js';
import { AUFRICHTEN_V } from '../kern/aufrichten.js';
import { liesNachrichten, liesLage, liesEkg } from '../speicher/rekorder.js';
import { ekgStreifen } from './ekg-streifen.js';
import { MASSSTAEBE, ganzSeiten, ganzZeilen, ekgDerAufzeichnung, ekgAusschnitt } from '../kern/ekg.js';
import { haltungsVerlauf, lageDerAufzeichnung } from '../kern/lage.js';
import { haltungBand } from './haltung-band.js';
import { schlafBild } from './schlaf-bild.js';
import { SCHLAF_V } from '../kern/schlaf.js';
import { holeSchlafmodell, schlafPhasen } from './schlafmodell.js';
import { zeichneGanzSeite, ganzMass, ganzBildGroesse } from './ekg-ganz.js';
import { baueBericht, berichtAlsText, schlafZeiten } from '../bericht.js';
import { baueZeitraumBericht, imZeitraum, zeitraumBeginn, eigenerZeitraum, tagText, hineinreichend } from '../bericht-zeitraum.js';
import { glaette, verdichte, zeitRaster, wertebereich, eimerFuer } from '../kern/skala.js';
import { STILLE_MS, bildeSchlaege } from '../kern/schlagreihe.js';
import { woerterDerAufzeichnungen, passtZuWort } from '../kern/schlagworte.js';
import { tagesUebersicht, tagesSaeulen } from '../kern/tage.js';
import { pulsJeTagBild } from './tage-bild.js';

// Papier für Druck und PDF: Hochformat oder Querformat. Die Seitenregel gilt nur, solange ein Bericht offen ist.
// Ohne eigene Wahl alles hoch: Der Druck am Android-Handy hält sich nicht an die Ausrichtung aus der Seite – quer angelegte EKG-Seiten
// kamen dort verkleinert auf Hochformat heraus (Nutzer 07.12.2026). Die EKG-Streifen sind dann für Hochformat angelegt (6 s je Zeile).
// Auf Wunsch „gemischt“: EKG-Seiten quer (10 s je Zeile), Text hoch – über benannte Seiten (CSS `page`, Chrome ab 85, am Rechner).
const STUNDEN_ZEILEN_AB_MS = 90 * 60_000;      // ab dieser Dauer steht die Kurve zusätzlich je Uhrstunde im Bericht
const istGemischt = (mitEkg) => mitEkg && app.einstellungen.berichtPapier === 'gemischt';
const MARKEN_EKG = 30;      // wie MARKEN_KURVEN im Zeitraum-Bericht (bericht-zeitraum.js): so viele Marken bekommen Kurve, Haltung und EKG
const istQuer = (mitEkg) => app.einstellungen.berichtPapier === 'quer' || istGemischt(mitEkg);
function setzePapier(quer, gemischt = false) {
    let regel = document.getElementById('druck-seite');
    if (quer === null) { regel?.remove(); return; }
    if (!regel) { regel = el('style', { id: 'druck-seite' }); document.head.append(regel); }
    // --druckbreite: Breite des bedruckbaren Bereichs der Seiten mit Kurven (hoch: A4 210−2×12 mm; quer: so schmal, dass es auch auf US-Letter 279−2×9 mm passt) – siehe .bericht.papier
    regel.textContent = `:root { --druckbreite: ${quer && !gemischt ? '259mm' : '186mm'}; } @media print { @page { size: ${quer ? 'landscape' : 'portrait'}; margin: ${quer ? '9mm' : '12mm'}; } }`
        + (gemischt ? ' @media print { @page text { size: portrait; margin: 12mm; } .bericht > :not(.mit-streifen) { page: text; } }' : '');
}
// wahl: 'hoch' | 'quer' | 'gemischt' (nur angeboten, wenn der Bericht EKG hat)
function papierWahl(wahl, beiWahl, mitEkg = false) {
    const moeglich = [['hoch', t('bericht.papier.hoch')], ['quer', t('bericht.papier.quer')], ...(mitEkg ? [['gemischt', t('bericht.papier.gemischt')]] : [])];
    return el('div', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.papier') }),
        el('div', { class: 'wahl', role: 'group', 'aria-label': t('bericht.papier') }, moeglich.map(([wert, text]) =>
            el('button', { type: 'button', text, 'aria-pressed': String(wert === wahl), beiClick: () => { app.aendereEinstellung({ berichtPapier: wert }); beiWahl(); } }))));
}
const papierStand = (mitEkg) => (istGemischt(mitEkg) ? 'gemischt' : istQuer(mitEkg) ? 'quer' : 'hoch');

// Tabellen mit mehr als vier Spalten stehen am schmalen Bildschirm als Liste (je Zeile „Spalte: Wert“), im Druck als Tabelle –
// am Handy sah man sonst nur die ersten Spalten und musste seitlich wischen.
const breit = (tabelle) => tabelle.kopf.length > 4;


// Pulskurven um die Marken in die Platzhalter (.marke-kurve) zeichnen – Einzelbericht und Bericht über einen Zeitraum.
// punkteFuer(platz) liefert die Pulswerte der Aufzeichnung, markenFuer(von, bis, platz) die einzuzeichnenden Marken mit Nummer.
// Ohne bereich wird er aus allen Kurven gemeinsam bestimmt (gleiche Skala für alle). Gibt die neuen Spur-Objekte zurück.
function zeichneUmMarken(blatt, punkteFuer, markenFuer, bereich = null) {
    const plaetze = [...blatt.querySelectorAll('.marke-kurve')].map((platz) => {
        const von = Number(platz.dataset.von), bis = Number(platz.dataset.bis);
        return { platz, von, bis, teil: punkteFuer(platz).filter((p) => p.t >= von - STILLE_MS && p.t <= bis) };
    });
    if (!bereich) {
        let min = Infinity, max = -Infinity;
        for (const { teil } of plaetze) for (const p of teil) { if (p.w < min) min = p.w; if (p.w > max) max = p.w; }
        bereich = Number.isFinite(min) ? wertebereich(min, max, { schritt: 20, mindestSpanne: 40 }) : null;
    }
    const neu = [];
    for (const { platz, von, bis, teil } of plaetze) {
        if (teil.length < 2 || !bereich) { platz.closest('.marke-kurve-teil').hidden = true; continue; }       // Titel, Kurve und Haltung zusammen
        const spur = new Spur(platz, { zeitText: (z, sek) => uhrzeit(z, sek), fensterMs: bis - von, zeitFein: 60_000, zeitKraeftig: 5 * 60_000, wertFein: 10, wertKraeftig: 20, mindestSpanne: 40, bereich, markenOben: 22,
            lueckeMs: Infinity, endpunkt: false, randLinks: 36, name: platz.dataset.name, achsenText: (w) => zahl(w), zeigerText: (p) => `${zahl(p.w)} – ${uhrzeit(p.t, true)}` });
        // Um die Marke jeder Pulswert, ungeglättet (Nutzer 08.12.2026: „die alte Linie … keinen Durchschnitt“).
        const dicht = verdichte(teil, { von, bis, spalten: Math.max(200, spur.breite - 36), lueckeMs: STILLE_MS });
        const ekgVon = Number(platz.dataset.ekgVon), ekgBis = Number(platz.dataset.ekgBis);
        spur.setze(dicht.punkte, bis, { luecken: dicht.luecken, marken: markenFuer(von, bis, platz), hinterlegt: platz.dataset.ekgVon ? [{ von: ekgVon, bis: ekgBis }] : [] });
        neu.push(spur);
    }
    return neu;
}

// Ein Abschnitt des Berichts als Knoten: Zeilen, Tabelle, EKG-Streifen, Absätze.
function abschnittKnoten(a, ekg = [], quer = false, mass = MASSSTAEBE.ueblich, marken = []) {
    return el('section', a.streifen?.some((s) => !s.ohneEkg) ? { class: 'bricht mit-streifen' } : a.streifen ? { class: 'bricht' } : a.verfahren ? { class: 'bricht verfahren' } : a.tabelle?.zeilen.length > 12 ? { class: 'bricht' } : {},
        el('h2', { class: 'unter', text: a.titel }),
        a.zeilen?.length && el('dl', {}, a.zeilen.map(([was, wert]) => [el('dt', { text: was }), el('dd', { text: wert })])),
        a.schlafBilder?.map((b) => el('figure', { class: 'schlaf-figur' }, el('figcaption', { class: 'klein', text: b.titel }), schlafBild(b.phasen, b.vier))),
        a.tabelle && (a.nurText
            ? el('p', { class: 'leise klein', text: t('bericht.verlauf.imText') })
            : [breit(a.tabelle) && el('ol', { class: 'tabelle-liste' }, a.tabelle.zeilen.slice(0, a.tabelle.kurzBis ?? Infinity).map((z) => el('li', {},
                el('span', { class: 'liste-kopf', text: z.slice(0, a.tabelle.kopfSpalten ?? 1).filter((w) => w !== '').join(' · ') }),
                el('span', { class: 'rest', text: z.slice(a.tabelle.kopfSpalten ?? 1).map((w, i) => `${a.tabelle.kopf[i + (a.tabelle.kopfSpalten ?? 1)]}: ${w}`).join(' · ') })))),
            el('div', { class: breit(a.tabelle) ? 'tabelle-rahmen breit' : 'tabelle-rahmen' }, el('table', {}, el('thead', {}, el('tr', {}, a.tabelle.kopf.map((k) => el('th', { class: String(k).length > 22 ? 'lang' : null, text: k })))),
                el('tbody', {}, a.tabelle.zeilen.slice(0, a.tabelle.kurzBis ?? Infinity).map((z) => el('tr', {}, z.map((w) => el('td', { ...(String(w).length > 24 ? { class: 'lang' } : {}), text: w }))))))),
                a.tabelle.zeilen.length > (a.tabelle.kurzBis ?? Infinity) && el('p', { class: 'leise klein', text: t('bericht.mehrImText', { n: zahl(a.tabelle.zeilen.length - a.tabelle.kurzBis) }) })]),
        a.streifen?.map((st) => el('figure', { class: st.kurve ? 'ekg-bild um-marke' : 'ekg-bild' }, el('figcaption', { class: 'klein', text: st.titel }),
            // Pulskurve um die Marke: Platzhalter, die Kurve zeichnet zeichne() hinein, sobald der Platz feststeht.
            st.kurve && el('div', { class: 'marke-kurve-teil' }, el('div', { class: 'marke-kurve-name klein', text: st.kurve.titel }),
                el('div', { class: 'streifen stunde marke-kurve', 'data-von': String(st.kurve.von), 'data-bis': String(st.kurve.bis), 'data-name': st.kurve.titel, 'data-quelle': st.quelle ?? '', 'data-nr': String(st.nr ?? ''), 'data-ekg-von': st.ohneEkg ? '' : String(st.von), 'data-ekg-bis': st.ohneEkg ? '' : String(st.bis) }),
                haltungBand(st.kurve.haltung ?? [], st.kurve.von, st.kurve.bis)),
            !st.ohneEkg && el('div', { class: 'ekg-zeilen' }, ekgStreifen(ekg, st.von, st.bis, { name: st.titel, zeitText: (ms) => uhrzeit(ms, true), zeileMs: quer ? mass.zeileQuerMs : mass.zeileMs, mmJeS: mass.mmJeS, mmJeMv: mass.mmJeMv, marken })))),
        a.verfahren ? el('div', { class: 'verfahren-text' }, (a.text ?? []).map((absatz) => el('p', { class: 'lauf klein', text: absatz })))
            : a.text?.map((absatz) => el('p', { class: 'lauf klein', text: absatz })));
}

// Ansicht „Bericht über einen Zeitraum“: mehrere Aufzeichnungen auf einem Blatt (bericht-zeitraum.js).
let zeitraumWahl = '7';
let eigenVon = '', eigenBis = '';        // eigener Zeitraum als „JJJJ-MM-TT“ – leer: die letzten 7 Tage vorbelegen
let zeitraumWort = '';         // nur Aufzeichnungen mit dieser Bezeichnung oder diesem Schlagwort ('' = alle)
export function ansichtZeitraum() {
    const blatt = el('article', { class: 'bericht' }, el('p', { class: 'leise', text: t('zeitraum.laedt') }));
    // Kurven an den Marken (canvas): beim Drucken Papierfarben und neu zeichnen, wie im Einzelbericht.
    let spuren = [];
    const entferneSpuren = () => { for (const s of spuren) s.entferne(); spuren = []; };
    const papierFarben = (an) => { blatt.classList.toggle('papier', an); for (const s of spuren) s._zeichne(); };
    const vorDruck = () => papierFarben(true), nachDruck = () => papierFarben(false);
    window.addEventListener('beforeprint', vorDruck); window.addEventListener('afterprint', nachDruck);
    const stand = el('p', { class: 'lauf klein', role: 'status', hidden: true });
    const zumSelbstKopieren = el('textarea', { class: 'code', readonly: true, rows: 8, hidden: true });
    const nameFeld = el('input', { type: 'text', maxlength: 80, autocomplete: 'off', value: app.einstellungen.berichtName ?? '' });
    const wahl = el('div', { class: 'wahl', role: 'group', 'aria-label': t('zeitraum.wahl') });
    const wortWahl = el('div');
    const datumsfeld = (wert, beiWahl) => {
        const feld = el('input', { type: 'date', value: wert, max: tagText(Date.now()) });
        feld.addEventListener('change', () => { if (feld.value) { beiWahl(feld.value); zeichne(); } });
        return feld;
    };
    const eigen = el('div', { class: 'zwei-felder', hidden: true });
    const papier = el('div');
    const geladen = new Map();          // Rohdaten je Aufzeichnung – nur für die, die Marken oder eine geführte Messung haben
    const lageGeladen = new Map();      // Lage je Aufzeichnung mit Marken (klein: ein Eintrag je Block)
    // EKG an den Marken: je Aufzeichnung einzeln geladen, nur die Blöcke um die Marken bleiben – nie mehr Speicher als beim Einzelbericht.
    const ekgGeladen = new Map();       // id → { massstab, fenster: [{ t, von, bis }], bloecke }
    let gilt = true, bericht = null, koepfe = null, lauf = 0;

    const zeichne = async () => {
        setzePapier(istQuer(false)); fuelle(papier, papierWahl(papierStand(false), zeichne));
        fuelle(wahl, [['7', t('zeitraum.wahl.7')], ['30', t('zeitraum.wahl.30')], ['alles', t('zeitraum.wahl.alles')], ['eigen', t('zeitraum.wahl.eigen')]].map(([wert, text]) =>
            el('button', { type: 'button', text, 'aria-pressed': String(zeitraumWahl === wert), beiClick: () => { zeitraumWahl = wert; zeichne(); } })));
        const meiner = ++lauf, jetzt = Date.now();
        if (koepfe == null) {
            let liste = await app.lager.listeAufzeichnungen();
            // Fehlt einer Aufzeichnung die Pulsverteilung noch (gerade eingelesen, noch nicht nachgetragen), fehlte sie sonst still in
            // „Zeit mit Puls über … je Tag“ – erst nachtragen lassen (höchstens zwei Runden; scheitert es, bleibt es beim nächsten Start).
            for (let i = 0; i < 2 && liste.some((k) => k.status === 'fertig' && (k.verteilung?.v !== VERTEILUNG_V || k.aufrichten?.v !== AUFRICHTEN_V || k.schlaf?.v !== SCHLAF_V)); i++) {
                await app.aktualisiereBereiche();
                if (!gilt || meiner !== lauf) return;
                liste = await app.lager.listeAufzeichnungen();
            }
            koepfe = liste;
        }
        if (!eigenVon) { eigenVon = tagText(zeitraumBeginn(7, jetzt)); eigenBis = tagText(jetzt); }
        eigen.hidden = zeitraumWahl !== 'eigen';
        if (!eigen.hidden && !eigen.childElementCount) fuelle(eigen,
            el('label', { class: 'feld' }, el('span', { text: t('zeitraum.von') }), datumsfeld(eigenVon, (w) => { eigenVon = w; })),
            el('label', { class: 'feld' }, el('span', { text: t('zeitraum.bis') }), datumsfeld(eigenBis, (w) => { eigenBis = w; })));
        const selbst = zeitraumWahl === 'eigen' ? eigenerZeitraum(eigenVon, eigenBis) : null;
        const von = selbst ? selbst.von
            : zeitraumWahl === 'alles' ? Math.min(jetzt, ...koepfe.filter((k) => k.status === 'fertig').map((k) => k.beginn)) : zeitraumBeginn(Number(zeitraumWahl === 'eigen' ? 7 : zeitraumWahl), jetzt);
        const bis = selbst ? selbst.bis : jetzt;
        // Auswahl nach Wort: angeboten wird, was in den fertigen Aufzeichnungen vorkommt; ein verschwundenes Wort fällt weg.
        const woerter = woerterDerAufzeichnungen(koepfe.filter((k) => k.status === 'fertig'));
        if (zeitraumWort && !woerter.some((w) => passtZuWort({ art: w.wort }, zeitraumWort))) zeitraumWort = '';
        fuelle(wortWahl, woerter.length >= 2 && [
            el('p', { class: 'feld-titel', style: 'margin:14px 0 8px', text: t('zeitraum.nurWort') }),
            el('div', { class: 'chips leiste', style: 'margin:0 calc(-1 * var(--rand))', role: 'group', 'aria-label': t('zeitraum.nurWort') },
                [{ wort: '', text: t('verlauf.filter.alle') }, ...woerter.map((w) => ({ wort: w.wort, text: w.wort }))].map(({ wort, text }) =>
                    el('button', { class: 'chip', type: 'button', text, 'aria-pressed': String(wort ? passtZuWort({ art: wort }, zeitraumWort) : !zeitraumWort),
                        beiClick: () => { zeitraumWort = wort; zeichne(); } }))),
        ]);
        const passend = zeitraumWort ? koepfe.filter((k) => passtZuWort(k, zeitraumWort)) : koepfe, gewaehlt = imZeitraum(passend, von, bis);
        let markenBisher = 0;          // Kurven, Haltung und EKG gibt es nur für die ersten MARKEN_EKG Marken – nur dafür laden
        for (const k of gewaehlt) {
            if (!gilt || meiner !== lauf) return;
            const frei = Math.max(0, MARKEN_EKG - markenBisher); markenBisher += k.marken?.length ?? 0;
            if ((k.marken?.length || k.test?.art === 'stehen' || k.test?.art === 'ruhe' || k.test?.art === 'atmen' || k.test?.art === 'ablauf') && !geladen.has(k.id)) geladen.set(k.id, await liesNachrichten(app.lager, k.id));
            if (frei && k.marken?.length && k.hat?.lage && !lageGeladen.has(k.id)) lageGeladen.set(k.id, await liesLage(app.lager, k.id));      // Haltungsband an den Marken
            const massstab = app.einstellungen.berichtMass === 'sparsam' ? 'sparsam' : 'ueblich';
            if (frei && k.marken?.length && k.hat?.ekg && ekgGeladen.get(k.id)?.massstab !== massstab) {
                const alle = ekgDerAufzeichnung(await liesEkg(app.lager, k.id), k.beginn, k.ende ?? k.beginn), halb = MASSSTAEBE[massstab].streifenMs / 2;
                const fenster = [], bloecke = new Set();
                for (const m of k.marken.slice(0, frei)) {
                    const von = m.t - halb, bis = m.t + halb, teil = alle.filter((b) => b.t < bis && b.t + b.werte.length * b.schrittMs > von);
                    if (ekgAusschnitt(teil, von, bis).anteil > 0) { fenster.push({ t: m.t, von, bis }); teil.forEach((b) => bloecke.add(b)); }
                }
                ekgGeladen.set(k.id, { massstab, fenster, bloecke: [...bloecke] });
            }
        }
        // Für die gespeicherten Schlafphasen der Nächte (nur zum Abgleich, gerechnet wird hier nichts)
        const schlafmodell = gewaehlt.some((k) => k.schlafphasen) || passend.some((k) => k.schlafphasen) ? await holeSchlafmodell() : null;
        if (!gilt || meiner !== lauf) return;
        bericht = baueZeitraumBericht(gewaehlt, { schlafmodell, von, bis: Math.min(bis, jetzt), name: nameFeld.value.trim(), wort: zeitraumWort, jetzt, nachrichten: geladen, lage: lageGeladen, ekgFenster: new Map([...ekgGeladen].map(([id, e]) => [id, e.fenster])), eigeneGrenze: app.einstellungen.berichtGrenze, grenzKoepfe: hineinreichend(passend, gewaehlt, von) });
        // Bild „Puls je Tag“ nach dem Abschnitt zum Zeitraum – nur am Bildschirm und im Druck; die Text-Fassung hat die Tabelle „Je Tag“.
        const bild = pulsJeTagBild(tagesSaeulen(tagesUebersicht(gewaehlt), von, Math.min(bis, jetzt)));
        const ekgAlle = gewaehlt.flatMap((k) => ekgGeladen.get(k.id)?.bloecke ?? []).sort((a, b) => a.t - b.t);
        const markenAlle = gewaehlt.flatMap((k) => k.marken ?? []).map((m, i) => ({ t: m.t, nr: i + 1 }));
        fuelle(blatt, el('h1', { class: 'titel', text: bericht.titel }), el('p', { class: 'lauf klein', style: 'margin-top:6px', text: bericht.hinweis }),
            bericht.abschnitte.map((a, nr) => [
                nr === 1 && bild && el('section', { class: 'bild-tage' }, el('h2', { class: 'unter', text: t('zeitraum.bild.titel') }), bild,
                    el('p', { class: 'leise klein', style: 'margin-top:6px', text: t('zeitraum.bild.text') })),
                abschnittKnoten(a, ekgAlle, istQuer(false), MASSSTAEBE[app.einstellungen.berichtMass === 'sparsam' ? 'sparsam' : 'ueblich'], markenAlle),
            ]));
        entferneSpuren();
        const punkteVon = new Map();
        spuren = zeichneUmMarken(blatt, (platz) => {
            const id = platz.dataset.quelle;
            if (!punkteVon.has(id)) punkteVon.set(id, (geladen.get(id) ?? []).filter((n) => n.puls > 0).map((n) => ({ t: n.t, w: n.puls })));
            return punkteVon.get(id);
        }, (von, bis, platz) => [{ t: (von + bis) / 2, nr: Number(platz.dataset.nr) || 1 }]);
    };
    nameFeld.addEventListener('change', () => { app.aendereEinstellung({ berichtName: nameFeld.value.trim().slice(0, 80) }); zeichne(); });
    const kopiere = async () => {
        if (!bericht) return;
        const text = berichtAlsText(bericht);
        zumSelbstKopieren.hidden = true;
        try { await navigator.clipboard.writeText(text); stand.hidden = false; setzeText(stand, t('bericht.kopiert')); }
        catch { zumSelbstKopieren.value = text; zumSelbstKopieren.hidden = false; stand.hidden = false; setzeText(stand, t('sichern.selbstKopieren')); }
    };
    const grenzeFeld = el('input', { type: 'number', inputmode: 'numeric', min: 60, max: 220, step: 1, value: app.einstellungen.berichtGrenze ?? '' });
    grenzeFeld.addEventListener('change', () => { const g = eigeneGrenze(grenzeFeld.value); grenzeFeld.value = g ?? ''; app.aendereEinstellung({ berichtGrenze: g }); zeichne(); });
    zeichne();
    return {
        knoten: [el('section', { class: 'block nicht-drucken' },
            el('button', { class: 'textknopf', type: 'button', text: t('zeitraum.zurueck'), beiClick: () => app.zeige('verlauf') }),
            el('div', { style: 'margin-top:6px' }, wahl),
            eigen,
            wortWahl,
            el('label', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.nameFeld') }), nameFeld),
            el('label', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.grenzeFeld') }), grenzeFeld,
                el('span', { class: 'leise klein', text: t('bericht.grenzeFeld.zeitraum') })),
            papier,
            el('div', { class: 'knopfreihe', style: 'margin-top:14px' },
                el('button', { class: 'knopf', type: 'button', text: t('bericht.drucken'), beiClick: () => { papierFarben(true); window.print(); } }),
                el('button', { class: 'knopf still', type: 'button', text: t('bericht.kopieren'), beiClick: kopiere })),
            stand, zumSelbstKopieren),
        el('div', { class: 'block' }, blatt)],
        entferne: () => { gilt = false; setzePapier(null); entferneSpuren(); window.removeEventListener('beforeprint', vorDruck); window.removeEventListener('afterprint', nachDruck); },
    };
}

export function ansichtBericht(id) {
    const rumpf = el('div', {}, el('p', { class: 'block leise', text: t('detail.laedt') }));
    let gilt = true, spuren = [], aufraeumen = () => {}, papierFarben = () => {}, druckHoerer = () => {};
    const entferneSpuren = () => { for (const s of spuren) s.entferne(); spuren = []; };

    (async () => {
        const kopf = await app.lager.liesAufzeichnung(id);
        if (!gilt) return;
        if (!kopf) { fuelle(rumpf, el('p', { class: 'block', text: t('detail.fehlt') })); return; }
        const nachrichten = await liesNachrichten(app.lager, id), lage = kopf.hat?.lage ? await liesLage(app.lager, id) : [];
        const ekg = kopf.hat?.ekg ? await liesEkg(app.lager, id) : [];
        const schlafmodell = kopf.ende - kopf.beginn > 3 * 3600_000 || !kopf.ende ? await holeSchlafmodell() : null;
        if (!gilt) return;
        // Schlafphasen vorab im Hintergrund (am Handy Sekunden je Nacht) – danach baut jede Neuberechnung des Berichts sie nicht neu.
        const lageFuerSchlaf = lageDerAufzeichnung(lage, kopf.beginn, kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn);
        const reihe = bildeSchlaege(nachrichten);             // einmal – jede Neuberechnung des Berichts nimmt sie mit
        const schlafphasen = schlafmodell ? await schlafPhasen(schlafmodell, id, reihe, schlafZeiten(kopf, nachrichten, lageFuerSchlaf, reihe),
            { kopf, speichere: (teil) => app.lager.aendereAufzeichnung(id, teil) }) : null;
        if (!gilt) return;

        const blatt = el('article', { class: 'bericht' });
        // Drucken: die Kurven sind Bilder (canvas) und behalten ihre Farben – in der dunklen Ansicht wären Raster und Felder schwarz
        // auf dem Papier (Nutzer-PDF 08.12.2026). Vor dem Drucken bekommt das Blatt Papierfarben und die Kurven werden neu gezeichnet.
        // In der Android-App meldet niemand das Ende des Druckens; dort bleiben die Papierfarben, bis man den Bericht verlässt.
        papierFarben = (an) => { blatt.classList.toggle('papier', an); for (const s of spuren) s._zeichne(); return ganzAlleZeigen(an); };
        const vorDruck = () => papierFarben(true), nachDruck = () => papierFarben(false);
        window.addEventListener('beforeprint', vorDruck); window.addEventListener('afterprint', nachDruck);
        druckHoerer = () => { window.removeEventListener('beforeprint', vorDruck); window.removeEventListener('afterprint', nachDruck); };
        const stand = el('p', { class: 'lauf klein', role: 'status', hidden: true });
        const zumSelbstKopieren = el('textarea', { class: 'code', readonly: true, rows: 8, hidden: true });
        const nameFeld = el('input', { type: 'text', maxlength: 80, autocomplete: 'off', value: app.einstellungen.berichtName ?? '' });
        const papier = el('div');
        let bericht = null;
        const grenzeFeld = el('input', { type: 'number', inputmode: 'numeric', min: 60, max: 220, step: 1, value: app.einstellungen.berichtGrenze ?? '' });

        // Auf Wunsch: das ganze EKG verkleinert, ein Blatt je Stunde (ui/ekg-ganz.js). Wird nur neu gezeichnet, wenn sich Wahl oder Papier ändern.
        const ganz = el('section', { class: 'ekg-ganz', hidden: true });
        // Nur Minuten mit EKG und nur innerhalb der Aufzeichnung – sonst füllen Stunden ohne EKG Blatt um Blatt mit leeren Zeilen.
        const aufzEnde = Math.max(kopf.ende ?? 0, nachrichten.at(-1)?.t ?? 0, kopf.beginn) + 5000;
        const ganzZ = ekg.length ? ganzZeilen(ekg, kopf.beginn - 5000, aufzEnde) : { zeilen: [], ausserhalbMs: 0 };
        const ekgIn = ekgDerAufzeichnung(ekg, kopf.beginn, aufzEnde - 5000);
        const ekgBis = ekgIn.length ? ekgIn.at(-1).t + ekgIn.at(-1).werte.length * ekgIn.at(-1).schrittMs : 0;
        const seiten = ganzSeiten(ganzZ.zeilen);
        let ganzArt = '', ganzLauf = 0, ganzAdressen = [], ganzBeobachter = null, ganzAlle = false, ganzBilder = [];
        const raeumeGanz = () => { ganzLauf++; ganzBeobachter?.disconnect(); ganzBeobachter = null; ganzBilder = []; for (const a of ganzAdressen) URL.revokeObjectURL(a); ganzAdressen = []; };
        // Am Bildschirm liegen nur die Blätter in der Nähe der sichtbaren Stelle als Bild im Speicher (je Blatt etwa 12 MB; 20 Stunden
        // sind 20 Blätter – zu viel für schwache Handys). Zum Drucken werden alle gezeigt (ganzAlleZeigen).
        const LEER = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
        const ganzZeige = (nr, an) => { const b = ganzBilder[nr], a = ganzAdressen[nr]; if (b && a) { const ziel = an || ganzAlle ? a : LEER; if (b.getAttribute('src') !== ziel) b.src = ziel; } };
        const ganzAlleZeigen = async (an) => {
            ganzAlle = an || !ganzBeobachter;              // ohne Beobachter (am Rechner) bleiben immer alle geladen
            ganzBilder.forEach((b, nr) => ganzZeige(nr, an || b.dataset.nah === '1'));
            if (an) await Promise.all(ganzBilder.filter((b) => b.decode && ganzAdressen[ganzBilder.indexOf(b)]).map((b) => b.decode().catch(() => {})));
        };
        const zeichneGanz = async (quer) => {
            const art = app.einstellungen.berichtGanz && seiten.length ? (quer ? 'quer' : 'hoch') : '';
            if (art === ganzArt) return;
            ganzArt = art; raeumeGanz();
            ganz.hidden = !art;
            if (!art) { fuelle(ganz); return; }
            const meiner = ganzLauf, mass = ganzMass(quer), fortschritt = el('p', { class: 'leise klein nicht-drucken', role: 'status' }), blaetter = el('div');
            fuelle(ganz, el('h2', { class: 'unter nicht-drucken', text: t('bericht.ganz.titel') }), fortschritt, blaetter, el('p', { class: 'lauf klein', text: t('bericht.ganz.hinweis') }),
                ganzZ.ausserhalbMs >= 60_000 && el('p', { class: 'lauf klein', text: t('bericht.ganz.ausserhalb', { dauer: dauerLang(ganzZ.ausserhalbMs / 1000) }) }));
            const schrift = getComputedStyle(document.body).fontFamily;
            // Alle Blätter gleich mit ihrer Größe anlegen (Bild noch leer) – sonst wächst die Seite beim Zeichnen Blatt für Blatt und
            // springt, während man liest oder scrollt. Die Bilder kommen danach nacheinander hinein.
            const bilder = seiten.map((s, nr) => {
                const von = uhrzeit(s.von), bis = uhrzeit(Math.min(s.bis, ekgBis)), g = ganzBildGroesse(s, quer);
                const bild = el('img', { alt: t('bericht.ganz.bildName', { von, bis }), width: g.breite, height: g.hoehe, style: `--breite-mm:${mass.breite}mm` });
                // Platzhalter mit festem Seitenverhältnis über padding-top – width/height am Bild halten den Platz erst ab Chrome 88 frei.
                blaetter.append(el('figure', { class: 'ekg-ganz-blatt' },
                    el('figcaption', { class: 'klein', text: t('bericht.ganz.blatt', { datum: datumKurz(s.von), von, bis, nr: zahl(nr + 1), n: zahl(seiten.length), mmS: zahl(mass.mmJeS, 1), mmMv: zahl(mass.mmJeMv, 1) }) }),
                    el('div', { class: 'ekg-ganz-platz', style: `padding-top:${((100 * g.hoehe) / g.breite).toFixed(3)}%` }, bild)));
                return bild;
            });
            ganzBilder = bilder;
            // Nur auf Geräten mit Fingerbedienung (Handy, Tablet): am Rechner ist Speicher kein Problem, und beim Drucken über das Menü des
            // Browsers (Strg+P) wären fern liegende Blätter sonst noch nicht geladen.
            if (typeof IntersectionObserver === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
                ganzAlle = false;
                blaetter.before(el('p', { class: 'leise klein nicht-drucken', text: t('bericht.ganz.druckKnopf') }));      // Menü-Druck des Browsers lädt ferne Blätter evtl. nicht rechtzeitig
                ganzBeobachter = new IntersectionObserver((eintraege) => {
                    for (const e of eintraege) { const b = e.target.querySelector('img'), nr = bilder.indexOf(b); b.dataset.nah = e.isIntersecting ? '1' : ''; ganzZeige(nr, e.isIntersecting); }
                }, { rootMargin: '1200px 0px' });
                for (const b of bilder) ganzBeobachter.observe(b.closest('figure'));
            } else ganzAlle = true;
            for (let nr = 0; nr < seiten.length; nr++) {
                setzeText(fortschritt, t('bericht.ganz.laedt', { nr: zahl(nr + 1), n: zahl(seiten.length) }));
                await new Promise((weiter) => setTimeout(weiter, 30));           // die Seite bleibt bedienbar, auch beim Scrollen
                if (!gilt || meiner !== ganzLauf) return;
                const blob = await zeichneGanzSeite(ekg, seiten[nr], { quer, zeitText: (ms) => uhrzeit(ms), marken: kopf.marken, schrift });
                if (!gilt || meiner !== ganzLauf) return;
                if (!blob) { bilder[nr].closest('figure').hidden = true; continue; }
                ganzAdressen[nr] = URL.createObjectURL(blob);
                ganzZeige(nr, bilder[nr].dataset.nah === '1');
            }
            fortschritt.hidden = true;
        };

        const zeichne = () => {
            entferneSpuren();
            const quer = istQuer(ekg.length > 0);
            const massstab = app.einstellungen.berichtMass === 'sparsam' ? 'sparsam' : 'ueblich', mass = MASSSTAEBE[massstab];
            setzePapier(quer, istGemischt(ekg.length > 0));
            fuelle(papier, papierWahl(papierStand(ekg.length > 0), zeichne, ekg.length > 0), ekg.length > 0 && el('div', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.massstab') }),
                el('div', { class: 'wahl', role: 'group', 'aria-label': t('bericht.massstab') }, ['ueblich', 'sparsam'].map((wert) =>
                    el('button', { type: 'button', text: t('bericht.massstab.' + wert), 'aria-pressed': String(wert === massstab), beiClick: () => { app.aendereEinstellung({ berichtMass: wert }); zeichne(); } }))),
                el('p', { class: 'leise klein', text: t('bericht.massstab.text') })),
                seiten.length > 0 && el('div', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.ganz') }),
                    el('div', { class: 'wahl', role: 'group', 'aria-label': t('bericht.ganz') }, [false, true].map((wert) =>
                        el('button', { type: 'button', text: t(wert ? 'bericht.ganz.an' : 'bericht.ganz.aus'), 'aria-pressed': String(wert === (app.einstellungen.berichtGanz === true)), beiClick: () => { app.aendereEinstellung({ berichtGanz: wert }); zeichne(); } }))),
                    el('p', { class: 'leise klein', text: t('bericht.ganz.text', { n: zahl(seiten.length) }) })));
            zeichneGanz(quer);
            bericht = baueBericht(kopf, nachrichten, { name: nameFeld.value.trim(), lage, ekg, massstab, eigeneGrenze: app.einstellungen.berichtGrenze, schlafmodell, schlafphasen, reihe });
            const punkte = nachrichten.filter((n) => n.puls > 0).map((n) => ({ t: n.t, w: n.puls }));
            const ende = kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn, spanne = Math.max(60_000, ende - kopf.beginn), raster = zeitRaster(spanne);
            const streifen = el('div', { class: 'streifen verlauf' });
            const haltungen = lage.length ? haltungsVerlauf(lageDerAufzeichnung(lage, kopf.beginn, ende)) : [];
            // Lange Aufzeichnungen zusätzlich je Uhrstunde eine Zeile mit gleichem Raster und gleicher Skala – auf der Übersicht wären
            // 20 Stunden nur noch ein Band (Nutzer 07.12.2026). Eine Zeile = 60 Minuten, feine Linie alle 5, kräftige alle 15 Minuten.
            const stunden = [];
            if (spanne > STUNDEN_ZEILEN_AB_MS && punkte.length > 1) {
                const erste = new Date(kopf.beginn); erste.setMinutes(0, 0, 0);
                for (let von = erste.getTime(); von < kopf.beginn + spanne; von += 3600_000) stunden.push({ von, bis: von + 3600_000, knoten: el('div', { class: 'streifen stunde' }) });
            }
            fuelle(blatt,
                el('h1', { class: 'titel', text: bericht.titel }),
                el('p', { class: 'lauf klein', style: 'margin-top:6px', text: bericht.hinweis }),
                bericht.abschnitte.map((a) => [
                    abschnittKnoten(a, ekg, quer, mass, kopf.marken.map((m, i) => ({ t: m.t, nr: i + 1 }))),
                    // Die Kurve steht nach dem Überblick (bericht.js: kurveNach).
                    a.kurveNach && punkte.length > 1 && el('section', {}, el('h2', { class: 'unter', text: t('bericht.kurve') }), streifen,
                        el('div', { class: 'streifen-fuss', style: 'padding-left:44px' }, el('span', { text: uhrzeit(kopf.beginn) }), el('span', { text: uhrzeit(kopf.beginn + spanne) })),
                        el('p', { class: 'lauf klein kurve-glatt' })),
                    a.stundenNach && stunden.length > 0 && el('section', { class: 'kurve-stunden' }, el('h2', { class: 'unter', text: t('bericht.kurve.stunden') }),
                        el('p', { class: 'lauf klein stunden-glatt', text: t('bericht.kurve.stunden.text') }),
                        haltungen.length > 0 && el('p', { class: 'lauf klein', text: t('bericht.kurve.stunden.haltung') }),
                        stunden.map((s) => el('div', { class: 'stunde-zeile' }, el('div', { class: 'stunde-name klein', text: `${uhrzeit(s.von)}–${uhrzeit(s.bis)}` }), s.knoten, haltungBand(haltungen, s.von, s.bis)))),
                ]));
            if (punkte.length > 1) {
                const spur = new Spur(streifen, { zeitText: (z, sek) => uhrzeit(z, sek), fensterMs: spanne, zeitFein: raster.fein, zeitKraeftig: raster.kraeftig, wertFein: 5, wertKraeftig: 10, mindestSpanne: 40, lueckeMs: Infinity,
                    endpunkt: false, randLinks: 44, name: t('detail.kurveName'), achsenText: (w) => zahl(w), zeigerText: (p) => `${zahl(p.w)} – ${uhrzeit(p.t, true)}` });
                const dicht = glaette(punkte, { von: kopf.beginn, bis: kopf.beginn + spanne, spalten: Math.max(200, spur.breite - 44), lueckeMs: STILLE_MS });
                spur.setze(dicht.punkte, kopf.beginn + spanne, { luecken: dicht.luecken, marken: kopf.marken });
                const unter = blatt.querySelector('.kurve-glatt');
                if (unter) setzeText(unter, (dicht.eimerMs ? t('kurve.glatt', { eimer: dauerLang(dicht.eimerMs / 1000) }) : t('kurve.roh')));
                spuren.push(spur);
            }
            let min = Infinity, max = -Infinity;
            for (const p of punkte) { if (p.w < min) min = p.w; if (p.w > max) max = p.w; }
            const bereich = punkte.length > 1 ? wertebereich(min, max, { schritt: 20, mindestSpanne: 40 }) : null;
            // Pulskurven um die Marken: gleiche Skala wie die Stunden-Zeilen, Raster 1 und 5 Minuten.
            if (bereich) spuren.push(...zeichneUmMarken(blatt, () => punkte, (von, bis) => kopf.marken.map((m, i) => ({ ...m, nr: i + 1 })).filter((m) => m.t >= von && m.t <= bis), bereich));
            else for (const platz of blatt.querySelectorAll('.marke-kurve')) platz.closest('.marke-kurve-teil').hidden = true;
            if (stunden.length) {
                // Punkte sind nach Zeit geordnet: Stunde per Halbierungssuche statt alle Punkte je Stunde durchgehen; die Breite einmal
                // lesen – jedes Lesen nach dem Zeichnen der vorigen Stunde zwang den Browser zum Neu-Layout (Zweithandy, 20 Stunden).
                const ab = (z) => { let a = 0, b = punkte.length; while (a < b) { const c = (a + b) >> 1; if (punkte[c].t < z) a = c + 1; else b = c; } return a; };
                let spalten = null;
                for (const s of stunden) {
                    const spur = new Spur(s.knoten, { zeitText: (z, sek) => uhrzeit(z, sek), fensterMs: 3600_000, zeitFein: 5 * 60_000, zeitKraeftig: 15 * 60_000, wertFein: 10, wertKraeftig: 20, mindestSpanne: 40, bereich, markenOben: 22,
                        lueckeMs: Infinity, endpunkt: false, randLinks: 36, name: t('bericht.kurve.stunde', { von: uhrzeit(s.von), bis: uhrzeit(s.bis) }),
                        achsenText: (w) => zahl(w), zeigerText: (p) => `${zahl(p.w)} – ${uhrzeit(p.t, true)}` });
                    const teil = punkte.slice(ab(s.von - STILLE_MS), ab(s.bis + 1));
                    if (spalten === null) spalten = Math.max(200, spur.breite - 36);
                    // Alle Stunden-Zeilen mit derselben Abschnittslänge (aus einer vollen Stunde) – sonst wäre eine angebrochene Zeile roh, die anderen gemittelt.
                    const dicht = glaette(teil, { von: s.von, bis: s.bis, spalten, lueckeMs: STILLE_MS, eimerMs: eimerFuer(3600_000, spalten) });
                    spur.setze(dicht.punkte, s.bis, { luecken: dicht.luecken, marken: kopf.marken.map((m, i) => ({ ...m, nr: i + 1 })).filter((m) => m.t >= s.von && m.t < s.bis) });
                    const unter = blatt.querySelector('.stunden-glatt');
                    if (unter && !unter.dataset.fertig) { unter.dataset.fertig = '1'; setzeText(unter, `${t('bericht.kurve.stunden.text')} ${(dicht.eimerMs ? t('kurve.glatt', { eimer: dauerLang(dicht.eimerMs / 1000) }) : t('kurve.roh'))}`); }
                    spuren.push(spur);
                }
            }
        };
        nameFeld.addEventListener('change', () => { app.aendereEinstellung({ berichtName: nameFeld.value.trim().slice(0, 80) }); zeichne(); });
        grenzeFeld.addEventListener('change', () => { const g = eigeneGrenze(grenzeFeld.value); grenzeFeld.value = g ?? ''; app.aendereEinstellung({ berichtGrenze: g }); zeichne(); });

        const kopiere = async () => {
            const text = berichtAlsText(bericht);
            zumSelbstKopieren.hidden = true;
            try { await navigator.clipboard.writeText(text); stand.hidden = false; setzeText(stand, t('bericht.kopiert')); }
            catch { zumSelbstKopieren.value = text; zumSelbstKopieren.hidden = false; stand.hidden = false; setzeText(stand, t('sichern.selbstKopieren')); }
        };

        fuelle(rumpf,
            el('section', { class: 'block nicht-drucken' },
                el('button', { class: 'textknopf', type: 'button', text: t('bericht.zurueck'), beiClick: () => app.zeige('detail', id) }),
                el('label', { class: 'feld', style: 'margin-top:6px' }, el('span', { text: t('bericht.nameFeld') }), nameFeld),
                (kopf.ende ?? nachrichten.at(-1)?.t ?? kopf.beginn) - kopf.beginn >= STUNDEN_AB_MS && el('label', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('bericht.grenzeFeld') }), grenzeFeld,
                    el('span', { class: 'leise klein', text: t('bericht.grenzeFeld.text') })),
                papier,
                el('div', { class: 'knopfreihe', style: 'margin-top:14px' },
                    el('button', { class: 'knopf', type: 'button', text: t('bericht.drucken'), beiClick: async () => { await papierFarben(true); window.print(); } }),
                    el('button', { class: 'knopf still', type: 'button', text: t('bericht.kopieren'), beiClick: kopiere })),
                stand, zumSelbstKopieren),
            el('div', { class: 'block' }, blatt, ganz));
        aufraeumen = raeumeGanz;
        zeichne();
    })();

    return { knoten: [rumpf], entferne: () => { gilt = false; entferneSpuren(); setzePapier(null); aufraeumen(); druckHoerer(); } };
}
