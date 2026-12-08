// EKG-Betrachter der Einzelansicht: am Bildschirm durch das ganze aufgezeichnete EKG blättern – Schieber, Schritt-Knöpfe und
// Sprung zu den Marken. Gezeigt wird das Rohsignal auf Millimeter-Raster (ui/ekg-streifen.js), so viele Sekunden je Zeile, wie
// auf den Bildschirm passen. Geladen wird das EKG erst auf Knopfdruck (eine Nacht sind einige Millionen Werte).
// Die App wertet das EKG nicht aus; der Betrachter zeigt nur.
import { el, fuelle, setzeText } from './dom.js';
import { t, uhrzeit, dauerLang } from '../texte/index.js';
import { app } from '../app.js';
import { liesEkg } from '../speicher/rekorder.js';
import { ekgStreifen } from './ekg-streifen.js';
import { MM_JE_S, ekgDerAufzeichnung } from '../kern/ekg.js';

const PX_JE_MM = 3.2, ZEILEN = 6, RAND_MM = 9, LUECKE_MS = 2000;

// beiFenster(von, bis): meldet den gezeigten Zeitraum – die Einzelansicht hinterlegt ihn in der Pulskurve.
export function ekgBetrachter(kopf, { beiFenster = null } = {}) {
    const inhalt = el('div', {});
    const knoten = el('section', { class: 'block ekg-betrachter' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('ekgSicht.titel') }), inhalt);
    let gilt = true, bild = 0, springe = null, geladen = null;

    const lade = () => { if (!geladen) geladen = ladeEinmal(); return geladen; };     // einmal laden, auch wenn zwei Wege gleichzeitig fragen
    const ladeEinmal = async () => {
        fuelle(inhalt, el('p', { class: 'leise', role: 'status', text: t('ekgSicht.laedt') }));
        const alle = await liesEkg(app.lager, kopf.id), bloecke = ekgDerAufzeichnung(alle, kopf.beginn, kopf.ende ?? Date.now());
        if (!gilt) return;
        // EKG mit einer Zeit außerhalb der Aufzeichnung (falsch gestellte Uhr) wird nicht gezeigt – aber gesagt, wie viel.
        const drin = new Set(bloecke), weg = alle.reduce((s, b) => (drin.has(b) ? s : s + b.werte.length * b.schrittMs), 0);
        const ausserhalb = weg >= 1000 && el('p', { class: 'lauf leise klein', style: 'margin-top:12px', text: t('ekgSicht.ausserhalb', { dauer: dauerLang(weg / 1000) }) });
        if (!bloecke.length) { fuelle(inhalt, el('p', { class: 'leise', text: t('ekgSicht.leer') }), ausserhalb); return; }
        const von = bloecke[0].t, letzter = bloecke.at(-1), bis = letzter.t + letzter.werte.length * letzter.schrittMs;
        // So viele ganze Sekunden je Zeile, wie bei lesbarer Größe auf den Bildschirm passen (mindestens 3, höchstens 10).
        const zeileS = Math.max(3, Math.min(10, Math.floor((inhalt.clientWidth / PX_JE_MM - RAND_MM) / MM_JE_S))), zeileMs = zeileS * 1000;
        // Geblättert wird nur über Zeiten mit EKG: zusammenhängende Stücke (Lücke unter 2 s zählt nicht), darin Zeilen fester Länge.
        // Jede Ansicht ist so voll; wo EKG fehlt, steht eine Zeile „kein EKG von … bis …“ (Nutzer 07.12.2026: leere Flächen beim Blättern).
        const stuecke = [];
        for (const blk of bloecke) {
            const a = blk.t, b = blk.t + blk.werte.length * blk.schrittMs, letztes = stuecke.at(-1);
            if (letztes && a - letztes.bis < LUECKE_MS) letztes.bis = Math.max(letztes.bis, b); else stuecke.push({ von: a, bis: b });
        }
        const reihen = [];
        stuecke.forEach((st, k) => { for (let a = st.von; a < st.bis; a += zeileMs) reihen.push({ von: a, bis: Math.min(st.bis, a + zeileMs), stueck: k }); });
        if (!reihen.length) { fuelle(inhalt, el('p', { class: 'leise', text: t('ekgSicht.leer') }), ausserhalb); return; }
        const hoechstens = Math.max(0, reihen.length - ZEILEN);
        let stelle = 0;                                             // erste gezeigte Zeile
        const zeit = el('p', { class: 'ekg-betrachter-zeit', role: 'status', style: 'margin-top:6px' }), zeilen = el('div', { class: 'ekg-zeilen' }), dazu = el('p', { class: 'leise klein' });
        const schieber = el('input', { type: 'range', min: 0, max: hoechstens, step: 1, value: 0, 'aria-label': t('ekgSicht.stelle') });
        const zeichne = () => {
            const teil = reihen.slice(stelle, stelle + ZEILEN), a = teil[0].von, b = teil.at(-1).bis;
            setzeText(zeit, `${uhrzeit(a, true)} – ${uhrzeit(b, true)}`);
            beiFenster?.(a, b);
            const knoten = [];
            for (let i = 0; i < teil.length;) {
                let j = i;
                while (j + 1 < teil.length && teil[j + 1].stueck === teil[i].stueck) j++;
                if (i > 0) knoten.push(el('p', { class: 'ekg-luecke leise klein', text: t('ekgSicht.ohne', { von: uhrzeit(stuecke[teil[i - 1].stueck].bis, true), bis: uhrzeit(teil[i].von, true), dauer: dauerLang((teil[i].von - stuecke[teil[i - 1].stueck].bis) / 1000) }) }));
                // höchstens bis zum Ende des Stücks – sonst zeigte die letzte, angebrochene Zeile schon den Anfang des nächsten Stücks
                knoten.push(ekgStreifen(bloecke, teil[i].von, Math.min(teil[i].von + (j - i + 1) * zeileMs, stuecke[teil[i].stueck].bis), { name: t('ekgSicht.titel'), zeitText: (ms) => uhrzeit(ms, true), zeileMs, eichzacke: i === 0, marken: (kopf.marken ?? []).map((m, k) => ({ t: m.t, nr: k + 1 })) }));
                i = j + 1;
            }
            // Schieber und Knöpfe stehen ÜBER dem EKG: ändert sich die Höhe der Zeilen, springt nichts unter dem Finger weg. (Früher hielt
            // eine Mindesthöhe den Platz – nach hohen Zeilen am Anfang blieb darunter eine große leere Fläche; Nutzer 07./08.12.2026.)
            fuelle(zeilen, knoten);
            const drin = (kopf.marken ?? []).filter((m) => m.t >= a && m.t <= b);
            setzeText(dazu, drin.length ? t('ekgSicht.marken', { liste: drin.map((m) => `„${m.text}“ ${uhrzeit(m.t, true)}`).join(', ') }) : '');
        };
        const gehe = (z) => { stelle = Math.max(0, Math.min(hoechstens, Math.round(z))); schieber.value = String(stelle); cancelAnimationFrame(bild); bild = requestAnimationFrame(zeichne); };
        const zeileBei = (ms) => { const i = reihen.findIndex((r) => r.bis > ms); return i < 0 ? reihen.length - 1 : i; };
        schieber.addEventListener('input', () => gehe(Number(schieber.value)));
        springe = (ms) => gehe(zeileBei(ms) - Math.floor(ZEILEN / 2));
        const marken = (kopf.marken ?? []).filter((m) => m.t >= von && m.t <= bis);
        fuelle(inhalt,
            hoechstens > 0 && [
                el('div', { class: 'knopfreihe zwei' },
                    el('button', { class: 'knopf still', type: 'button', text: t('ekgSicht.zurueck'), beiClick: () => gehe(stelle - ZEILEN) }),
                    el('button', { class: 'knopf still', type: 'button', text: t('ekgSicht.weiter'), beiClick: () => gehe(stelle + ZEILEN) })),
                schieber],
            zeit, dazu, zeilen,
            marken.length > 0 && el('div', { style: 'margin-top:12px' }, el('p', { class: 'leise klein', text: t('ekgSicht.zuMarke') }),
                el('div', { class: 'ekg-betrachter-marken' }, marken.slice(0, 60).map((m) =>
                    el('button', { class: 'textknopf', type: 'button', text: `${uhrzeit(m.t, true)} ${m.text}`, beiClick: () => gehe(zeileBei(m.t) - Math.floor(ZEILEN / 2)) })))),
            el('p', { class: 'lauf leise klein', style: 'margin-top:12px', text: t('ekgSicht.massstab') }), ausserhalb);
        zeichne();
    };

    fuelle(inhalt, el('p', { class: 'lauf leise', text: t('ekgSicht.text') }),
        el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('ekgSicht.laden'), beiClick: lade }));
    /** Zeigt das EKG um den Zeitpunkt ms (lädt es, falls nötig) und rollt den Betrachter ins Bild – z. B. beim Tipp auf eine Marke. */
    const zeige = async (ms) => {
        await lade();
        if (!gilt || !springe) return;
        springe(ms);
        knoten.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    return { knoten, zeige, entferne: () => { gilt = false; cancelAnimationFrame(bild); } };
}
