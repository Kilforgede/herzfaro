// Schlagabstände aus der Datei einer anderen App als neue Aufzeichnung anlegen (kern/fremddatei.js).
// Für Geräte und Browser ohne Bluetooth der Weg, {app} trotzdem zu nutzen. Erst lesen und zeigen, was gefunden wurde,
// dann mit geprüftem Beginn anlegen – die Datei sagt die Uhrzeit selten selbst.
import { el, fuelle } from './dom.js';
import { t, zahl, dauerLang } from '../texte/index.js';
import { app } from '../app.js';
import { liesFremddatei, alsNachrichtenMitLuecken, startAusDateiname } from '../kern/fremddatei.js';
import { legeAusDateiAn } from '../speicher/rekorder.js';

const HOECHSTENS_BYTES = 20_000_000;

// Wert für <input type="datetime-local"> in Ortszeit, auf die Sekunde.
const alsFeldwert = (ms) => {
    const d = new Date(ms), zwei = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}T${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}`;
};

/** @param {{hauptknopf?:boolean}} o  hauptknopf = als Hauptaktion zeigen (Startseite ohne Bluetooth) */
export function abschnittFremdimport({ hauptknopf = false } = {}) {
    const stand = el('p', { class: 'lauf klein', style: 'margin-top:12px', role: 'status', hidden: true });
    const formular = el('div', { hidden: true, style: 'margin-top:12px' });
    const melde = (text, ...dazu) => { stand.hidden = !text; fuelle(stand, text, ...dazu); };
    const wahlReihe = el('div', { class: 'knopfreihe' });
    // Eine Hauptaktion je Bildschirm: Während das Formular offen ist, tritt der Wahlknopf zurück.
    const schliesseFormular = () => { formular.hidden = true; fuelle(formular); wahlReihe.hidden = false; };

    const zeigeFormular = (datei, gelesen) => {
        let beginn = gelesen.beginn ?? null, beginnAus = 'fit';
        if (beginn === null) { beginn = startAusDateiname(datei.name); beginnAus = 'name'; }
        if (beginn === null) { beginn = Math.round((datei.lastModified || Date.now()) - gelesen.dauerMs); beginnAus = 'aenderung'; }
        const feldBeginn = el('input', { type: 'datetime-local', step: 1, value: alsFeldwert(beginn), required: true });
        const feldArt = el('input', { type: 'text', maxlength: 80, autocomplete: 'off', placeholder: t('fremd.art.beispiel') });
        const einheit = t(gelesen.einheit === 's' ? 'fremd.einheit.s' : 'fremd.einheit.ms')
            + ' – ' + t('fremd.einheitAus.' + gelesen.einheitAus);
        const anlegen = el('button', { class: 'knopf', type: 'submit', text: t('fremd.anlegen') });
        const form = el('form', { beiSubmit: async (e) => {
            e.preventDefault();
            const gewaehlt = new Date(feldBeginn.value).getTime();
            if (!Number.isFinite(gewaehlt)) { feldBeginn.focus(); return; }
            anlegen.disabled = true;
            melde(t('sichern.arbeitet'));
            try {
                const kopf = await legeAusDateiAn(app.lager, {
                    nachrichten: alsNachrichtenMitLuecken(gelesen, gewaehlt), beginn: gewaehlt, art: feldArt.value,
                    datei: { name: datei.name, einheit: gelesen.einheit, einheitAus: gelesen.einheitAus, spalte: gelesen.spalte, ausgelassen: gelesen.ausgelassen,
                        beginnAus: gewaehlt === beginn ? beginnAus : 'eingabe' },
                });
                if (feldArt.value.trim()) app.merkeWort('arten', feldArt.value.trim());
                app.nachAenderung();
                schliesseFormular();
                melde(t('fremd.fertig') + ' ', el('button', { class: 'textknopf', type: 'button', text: t('fremd.ansehen'), beiClick: () => app.zeige('detail', kopf.id) }));
            } catch (fehler) {
                anlegen.disabled = false;
                melde(t('fremd.fehler.sonst', { grund: String(fehler?.message || fehler) }));
            }
        } },
            el('p', { class: 'lauf' }, t('fremd.gefunden', { n: zahl(gelesen.abstaendeMs.length), dauer: dauerLang(gelesen.dauerMs / 1000) })),
            el('p', { class: 'lauf leise klein', style: 'margin-top:6px', text: [
                t('fremd.datei', { name: datei.name }),
                gelesen.spalte ? t('fremd.spalte', { spalte: gelesen.spalte }) : null,
                einheit,
                gelesen.ausgelassen ? t('fremd.ausgelassen', { n: zahl(gelesen.ausgelassen) }) : null,
            ].filter(Boolean).join(' · ') }),
            el('label', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('fremd.beginn') }), feldBeginn),
            el('p', { class: 'lauf leise klein', style: 'margin-top:6px', text: t('fremd.beginn.' + beginnAus) }),
            el('label', { class: 'feld', style: 'margin-top:14px' }, el('span', { text: t('fremd.art') }), feldArt),
            el('div', { class: 'knopfreihe', style: 'margin-top:16px' }, anlegen,
                el('button', { class: 'knopf still', type: 'button', text: t('fremd.abbrechen'), beiClick: () => { schliesseFormular(); melde(''); } })));
        fuelle(formular, form);
        formular.hidden = false; wahlReihe.hidden = true;
        melde('');
    };

    const dateiWahl = el('input', { type: 'file', hidden: true, accept: '.txt,.csv,.tsv,.rr,.hrm,.fit,text/plain,text/csv,text/tab-separated-values' });
    dateiWahl.addEventListener('change', async () => {
        const datei = dateiWahl.files?.[0];
        dateiWahl.value = '';
        if (!datei) return;
        schliesseFormular();
        if (datei.size > HOECHSTENS_BYTES) return melde(t('fremd.fehler.zu-viele'));
        try {
            zeigeFormular(datei, liesFremddatei(new Uint8Array(await datei.arrayBuffer())));
        } catch (fehler) {
            const art = fehler?.art;
            melde(['leer', 'keine-spalte', 'zu-wenige', 'unplausibel', 'zu-viele', 'fit-beschaedigt', 'fit-ohne-abstaende'].includes(art) ? t('fremd.fehler.' + art) : t('fremd.fehler.sonst', { grund: String(fehler?.message || fehler) }));
        }
    });

    wahlReihe.append(el('button', { class: hauptknopf ? 'knopf' : 'knopf still', type: 'button', text: t('fremd.waehlen'), beiClick: () => dateiWahl.click() }));
    return el('div', { class: 'fremdimport' },
        el('h3', { class: 'klein', style: 'margin:20px 0 10px;font-weight:700', text: t('fremd.titel') }),
        el('p', { class: 'lauf leise klein', style: 'margin-bottom:12px', text: t('fremd.text') }),
        wahlReihe,
        dateiWahl, formular, stand);
}

