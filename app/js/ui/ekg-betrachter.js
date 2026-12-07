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

const PX_JE_MM = 3.2, ZEILEN = 6, RAND_MM = 9;

export function ekgBetrachter(kopf) {
    const inhalt = el('div', {});
    const knoten = el('section', { class: 'block ekg-betrachter' }, el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('ekgSicht.titel') }), inhalt);
    let gilt = true, bild = 0;

    const lade = async () => {
        fuelle(inhalt, el('p', { class: 'leise', role: 'status', text: t('ekgSicht.laedt') }));
        const alle = await liesEkg(app.lager, kopf.id), bloecke = ekgDerAufzeichnung(alle, kopf.beginn, kopf.ende ?? Date.now());
        if (!gilt) return;
        // EKG mit einer Zeit außerhalb der Aufzeichnung (falsch gestellte Uhr) wird nicht gezeigt – aber gesagt, wie viel.
        const drin = new Set(bloecke), weg = alle.reduce((s, b) => (drin.has(b) ? s : s + b.werte.length * b.schrittMs), 0);
        const ausserhalb = weg >= 1000 && el('p', { class: 'lauf leise klein', style: 'margin-top:12px', text: t('ekgSicht.ausserhalb', { dauer: dauerLang(weg / 1000) }) });
        if (!bloecke.length) { fuelle(inhalt, el('p', { class: 'leise', text: t('ekgSicht.leer') }), ausserhalb); return; }
        const von = bloecke[0].t, letzter = bloecke.at(-1), bis = letzter.t + letzter.werte.length * letzter.schrittMs;
        // So viele ganze Sekunden je Zeile, wie bei lesbarer Größe auf den Bildschirm passen (mindestens 3, höchstens 10).
        const zeileS = Math.max(3, Math.min(10, Math.floor((inhalt.clientWidth / PX_JE_MM - RAND_MM) / MM_JE_S))), fensterMs = ZEILEN * zeileS * 1000;
        const hoechstens = Math.max(0, Math.ceil((bis - von - fensterMs) / 1000));
        let stelle = 0;                                             // Sekunden seit Beginn des EKG
        const zeit = el('p', { class: 'ekg-betrachter-zeit', role: 'status' }), zeilen = el('div', { class: 'ekg-zeilen' }), dazu = el('p', { class: 'leise klein', style: 'margin-top:6px' });
        const schieber = el('input', { type: 'range', min: 0, max: hoechstens, step: 1, value: 0, 'aria-label': t('ekgSicht.stelle') });
        const zeichne = () => {
            const a = von + stelle * 1000, b = Math.min(bis, a + fensterMs);
            setzeText(zeit, `${uhrzeit(a, true)} – ${uhrzeit(b, true)}`);
            fuelle(zeilen, ekgStreifen(bloecke, a, b, { name: t('ekgSicht.titel'), zeitText: (ms) => uhrzeit(ms, true), zeileMs: zeileS * 1000 }) ?? el('p', { class: 'leise', text: t('ekgSicht.leer') }));
            const drin = (kopf.marken ?? []).filter((m) => m.t >= a && m.t <= b);
            dazu.hidden = !drin.length;
            setzeText(dazu, drin.length ? t('ekgSicht.marken', { liste: drin.map((m) => `„${m.text}“ ${uhrzeit(m.t, true)}`).join(', ') }) : '');
        };
        const gehe = (s) => { stelle = Math.max(0, Math.min(hoechstens, Math.round(s))); schieber.value = String(stelle); cancelAnimationFrame(bild); bild = requestAnimationFrame(zeichne); };
        schieber.addEventListener('input', () => gehe(Number(schieber.value)));
        const marken = (kopf.marken ?? []).filter((m) => m.t >= von && m.t <= bis);
        fuelle(inhalt,
            zeit, zeilen, dazu,
            hoechstens > 0 && [schieber,
                el('div', { class: 'knopfreihe zwei', style: 'margin-top:10px' },
                    el('button', { class: 'knopf still', type: 'button', text: t('ekgSicht.zurueck'), beiClick: () => gehe(stelle - fensterMs / 1000) }),
                    el('button', { class: 'knopf still', type: 'button', text: t('ekgSicht.weiter'), beiClick: () => gehe(stelle + fensterMs / 1000) }))],
            marken.length > 0 && el('div', { style: 'margin-top:12px' }, el('p', { class: 'leise klein', text: t('ekgSicht.zuMarke') }),
                el('div', { class: 'ekg-betrachter-marken' }, marken.slice(0, 60).map((m) =>
                    el('button', { class: 'textknopf', type: 'button', text: `${uhrzeit(m.t, true)} ${m.text}`, beiClick: () => gehe((m.t - von - fensterMs / 2) / 1000) })))),
            el('p', { class: 'lauf leise klein', style: 'margin-top:12px', text: t('ekgSicht.massstab') }), ausserhalb);
        zeichne();
    };

    fuelle(inhalt, el('p', { class: 'lauf leise', text: t('ekgSicht.text') }),
        el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('ekgSicht.laden'), beiClick: lade }));
    return { knoten, entferne: () => { gilt = false; cancelAnimationFrame(bild); } };
}
