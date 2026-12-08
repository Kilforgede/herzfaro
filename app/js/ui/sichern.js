// Abschnitt „Sichern und auf ein anderes Gerät bringen“ in der Ansicht „Mehr“: Sicherung als Datei oder Text-Code, Einlesen.
// Zweck ist allein Sichern und Gerätewechsel – Ärzte und KI bekommen den Bericht, nicht diesen Code.
import { el, fuelle, setzeText } from './dom.js';
import { t, zahl, APP_NAME } from '../texte/index.js';
import { app } from '../app.js';
import { sichere, liesEin, alsText } from '../speicher/sicherung.js';
import { abschnittFremdimport } from './fremdimport.js';
import { speichereNativ, inAndroidApp } from '../geraet/android-bruecke.js';

// Die Zwischenablage von Android fasst nur etwa ein Megabyte; darüber scheitert das Kopieren oder das Einfügen.
const TEXT_HOECHSTENS = 800_000;

const groesse = (bytes) => (bytes < 1_000_000 ? t('groesse.kb', { n: zahl(Math.max(1, Math.round(bytes / 1000))) }) : t('groesse.mb', { n: zahl(bytes / 1_000_000, 1) }));
const woerter = () => ({ marken: app.einstellungen.marken, arten: app.einstellungen.arten, schlagworte: app.einstellungen.schlagworte ?? [] });

export function ladeHerunter(bytes, name, art = 'application/octet-stream') {
    if (speichereNativ(bytes, name, art)) return;          // Android-App: Speichern-Dialog des Systems
    const adresse = URL.createObjectURL(new Blob([bytes], { type: art }));
    const verweis = el('a', { href: adresse, download: name, hidden: true });
    document.body.append(verweis);
    verweis.click();
    verweis.remove();
    setTimeout(() => URL.revokeObjectURL(adresse), 60_000);
}

export function abschnittSichern() {
    const stand = el('p', { class: 'lauf klein', style: 'margin-top:12px', role: 'status', hidden: true });
    const zumSelbstKopieren = el('textarea', { class: 'code', readonly: true, rows: 5, hidden: true, 'aria-label': t('einlesen.feld') });
    zumSelbstKopieren.addEventListener('focus', () => zumSelbstKopieren.select());
    const melde = (text) => { stand.hidden = !text; setzeText(stand, text); };
    const knoepfe = [];
    const beschaeftigt = async (aufgabe) => {
        for (const k of knoepfe) k.disabled = true;
        zumSelbstKopieren.hidden = true;
        melde(t('sichern.arbeitet'));
        try { await aufgabe(); }
        finally { for (const k of knoepfe) k.disabled = false; }
    };

    const alsDatei = () => beschaeftigt(async () => {
        try {
            const { bytes, anzahl } = await sichere(app.lager, { woerter: woerter() });
            if (!anzahl) return melde(t('sichern.leer'));
            ladeHerunter(bytes, `${APP_NAME.toLowerCase()}-sicherung-${new Date().toISOString().slice(0, 10)}.${APP_NAME.toLowerCase()}`);
            melde(t(inAndroidApp ? 'sichern.datei.fertig.app' : 'sichern.datei.fertig', { n: zahl(anzahl), groesse: groesse(bytes.length) }));
        } catch (fehler) { melde(t('sichern.fehler', { grund: String(fehler?.message || fehler) })); }
    });

    const alsTextCode = () => beschaeftigt(async () => {
        try {
            let { bytes, anzahl } = await sichere(app.lager, { woerter: woerter() });
            if (!anzahl) return melde(t('sichern.leer'));
            // Länge vorher ausrechnen (Base64: 4 Zeichen je 3 Bytes) – den Text eines großen Codes erst zu bauen, kostete Hunderte MB.
            const laenge = (b) => Math.ceil(b.length / 3) * 4 + 40;
            let ohneEkg = false;
            if (laenge(bytes) > TEXT_HOECHSTENS) {
                ({ bytes, anzahl } = await sichere(app.lager, { woerter: woerter(), ohneEkg: true }));
                ohneEkg = true;
            }
            if (laenge(bytes) > TEXT_HOECHSTENS) return melde(t('sichern.zuLang', { groesse: groesse(laenge(bytes)) }));
            const code = alsText(bytes);
            try {
                await navigator.clipboard.writeText(code);
                melde(t(ohneEkg ? 'sichern.kopiert.ohneEkg' : 'sichern.kopiert', { n: zahl(anzahl), groesse: groesse(code.length) }));
            } catch {
                zumSelbstKopieren.value = code; zumSelbstKopieren.hidden = false;
                melde(t('sichern.selbstKopieren'));
            }
        } catch (fehler) { melde(t('sichern.fehler', { grund: String(fehler?.message || fehler) })); }
    });

    const uebernimm = (ergebnis) => {
        app.nachAenderung();
        for (const wort of [...ergebnis.woerter.marken].reverse()) app.merkeWort('marken', wort);
        for (const wort of [...ergebnis.woerter.arten].reverse()) app.merkeWort('arten', wort);
        app.merkeWoerter('schlagworte', ergebnis.woerter.schlagworte);
    };
    const liesEinUndMelde = (eingabe) => beschaeftigt(async () => {
        try {
            const ergebnis = await liesEin(app.lager, eingabe);
            uebernimm(ergebnis);
            melde(t('einlesen.fertig', { neu: zahl(ergebnis.neu), vorhanden: zahl(ergebnis.vorhanden) })
                + (ergebnis.ergaenzt ? ' ' + t('einlesen.ergaenzt', { n: zahl(ergebnis.ergaenzt) }) : '')
                + (ergebnis.unlesbar ? ' ' + t('einlesen.unlesbar', { n: zahl(ergebnis.unlesbar) }) : ''));
        } catch (fehler) {
            const art = fehler?.art;
            // Was vor dem Fehler schon eingelesen war, ist da – zeigen und sagen (z. B. Speicher voll mitten im Einlesen).
            if (fehler?.teil) uebernimm(fehler.teil);
            melde((['kein-code', 'beschaedigt', 'zu-neu', 'zu-gross'].includes(art) ? t('einlesen.fehler.' + art) : t('einlesen.fehler.sonst', { grund: String(fehler?.message || fehler) }))
                + (fehler?.teil?.neu || fehler?.teil?.ergaenzt ? ' ' + t('einlesen.teilweise', { neu: zahl(fehler.teil.neu), ergaenzt: zahl(fehler.teil.ergaenzt) }) : ''));
        }
    });

    const dateiWahl = el('input', { type: 'file', hidden: true });
    dateiWahl.addEventListener('change', async () => {
        const datei = dateiWahl.files?.[0];
        dateiWahl.value = '';
        if (datei) liesEinUndMelde(new Uint8Array(await datei.arrayBuffer()));
    });

    const feld = el('textarea', { class: 'code', rows: 4, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const einfuegen = el('form', { hidden: true, style: 'margin-top:12px', beiSubmit: (e) => { e.preventDefault(); const code = feld.value; feld.value = ''; einfuegen.hidden = true; liesEinUndMelde(code); } },
        el('label', { class: 'feld' }, el('span', { text: t('einlesen.feld') }), feld),
        el('button', { class: 'knopf still', type: 'submit', style: 'margin-top:12px', text: t('einlesen.los') }));

    // Ehrlich sagen, wenn der Browser nicht zugesagt hat, die Daten zu behalten (er darf sie dann bei knappem Speicher löschen).
    // In der Android-App gibt es kein Browser-Menü zum Installieren: dort sagen, wann die Daten weg sind (App oder ihre Daten gelöscht).
    const zusage = el('p', { class: 'lauf klein', style: 'margin-bottom:14px', hidden: !inAndroidApp, text: t(inAndroidApp ? 'sichern.inApp' : 'sichern.ohneZusage') });
    if (!inAndroidApp) navigator.storage?.persisted?.().then((dauerhaft) => { zusage.hidden = dauerhaft || !app.lager.dauerhaft; }).catch(() => {});

    const belegt = el('p', { class: 'leise klein', style: 'margin-bottom:14px', hidden: true });
    navigator.storage?.estimate?.().then((e) => { if (e?.usage > 0) { belegt.hidden = false; setzeText(belegt, t('sichern.belegt', { groesse: groesse(e.usage) })); } }).catch(() => {});

    const knopf = (text, beiClick, klasse = 'knopf still') => { const k = el('button', { class: klasse, type: 'button', text, beiClick }); knoepfe.push(k); return k; };
    return el('section', { class: 'block' },
        el('h2', { class: 'unter', style: 'margin-bottom:10px', text: t('sichern.titel') }),
        el('p', { class: 'lauf leise', style: 'margin-bottom:14px', text: t(inAndroidApp ? 'sichern.text.app' : 'sichern.text') }),
        zusage, belegt,
        el('div', { class: 'knopfreihe' }, knopf(t('sichern.datei'), alsDatei), knopf(t('sichern.kopieren'), alsTextCode)),
        el('h3', { class: 'klein', style: 'margin:20px 0 10px;font-weight:700', text: t('einlesen.titel') }),
        el('div', { class: 'knopfreihe' }, knopf(t('einlesen.datei'), () => dateiWahl.click()), knopf(t('einlesen.text'), () => { einfuegen.hidden = !einfuegen.hidden; if (!einfuegen.hidden) feld.focus(); })),
        dateiWahl, einfuegen, stand, zumSelbstKopieren,
        abschnittFremdimport());
}
