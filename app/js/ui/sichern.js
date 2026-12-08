// Abschnitt „Sichern und auf ein anderes Gerät bringen“ in der Ansicht „Mehr“: Sicherung als Datei oder Text-Code, Einlesen.
// Zweck ist allein Sichern und Gerätewechsel – Ärzte und KI bekommen den Bericht, nicht diesen Code.
import { el, fuelle, setzeText } from './dom.js';
import { t, zahl, datumKurz, APP_NAME, setzeSprache } from '../texte/index.js';
import { app } from '../app.js';
import { sichere, liesEin, alsText, planeTeile, geschaetzteBytes } from '../speicher/sicherung.js';
import { abschnittFremdimport } from './fremdimport.js';
import { speichereNativ, inAndroidApp } from '../geraet/android-bruecke.js';
import { fuerSicherung, ausSicherung, wendeThemaAn, wendeStilAn } from './einstellungen.js';

// Die Zwischenablage von Android fasst nur etwa ein Megabyte; darüber scheitert das Kopieren oder das Einfügen.
const TEXT_HOECHSTENS = 800_000;

const groesse = (bytes) => (bytes < 1_000_000 ? t('groesse.kb', { n: zahl(Math.max(1, Math.round(bytes / 1000))) }) : t('groesse.mb', { n: zahl(bytes / 1_000_000, 1) }));
// Datum für den Dateinamen nach der Uhr des Geräts (toISOString gäbe kurz nach Mitternacht noch den Vortag).
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dateiName = (zusatz = '') => `${APP_NAME.toLowerCase()}-sicherung-${heute()}${zusatz}.${APP_NAME.toLowerCase()}`;
const einstellungenFuerSicherung = () => fuerSicherung(app.einstellungen);
const woerter = () => ({ marken: app.einstellungen.marken, arten: app.einstellungen.arten, schlagworte: app.einstellungen.schlagworte ?? [] });

/** @returns {Promise<boolean>|null}  Android-App: true = gespeichert, false = abgebrochen (Fehler: abgelehnt); Browser: null (Download angestoßen) */
export function ladeHerunter(bytes, name, art = 'application/octet-stream') {
    const nativ = speichereNativ(bytes, name, art);        // Android-App: Speichern-Dialog des Systems
    if (nativ) return nativ;
    const adresse = URL.createObjectURL(new Blob([bytes], { type: art }));
    const verweis = el('a', { href: adresse, download: name, hidden: true });
    document.body.append(verweis);
    verweis.click();
    verweis.remove();
    setTimeout(() => URL.revokeObjectURL(adresse), 60_000);
    return null;
}

// Nach dem Übernehmen von Einstellungen wird „Mehr“ neu gezeichnet – die Meldung kommt dann in den neuen Abschnitt.
let spaeterMelden = null;

export function abschnittSichern() {
    const stand = el('p', { class: 'lauf klein', style: 'margin-top:12px', role: 'status', hidden: true });
    const zumSelbstKopieren = el('textarea', { class: 'code', readonly: true, rows: 5, hidden: true, 'aria-label': t('einlesen.feld') });
    zumSelbstKopieren.addEventListener('focus', () => zumSelbstKopieren.select());
    const melde = (text) => { stand.hidden = !text; setzeText(stand, text); };
    if (spaeterMelden) { melde(spaeterMelden); spaeterMelden = null; }
    const knoepfe = [];
    const beschaeftigt = async (aufgabe) => {
        for (const k of knoepfe) k.disabled = true;
        zumSelbstKopieren.hidden = true;
        melde(t('sichern.arbeitet'));
        try { await aufgabe(); }
        finally { for (const k of knoepfe) k.disabled = false; }
    };

    // Speichern und ehrlich melden: in der Android-App erst nach der Rückmeldung, dass die Datei geschrieben ist (abgebrochen: kein Häkchen).
    const speichereUndMelde = async (bytes, anzahl, name) => {
        const geschrieben = await ladeHerunter(bytes, name);
        if (geschrieben === false) { melde(t('sichern.abgebrochen')); return false; }
        melde(t(inAndroidApp ? 'sichern.datei.fertig.app' : 'sichern.datei.fertig', { n: zahl(anzahl), groesse: groesse(bytes.length) }));
        return true;
    };

    // Sehr große Sicherungen kommen in mehreren Dateien (speicher/sicherung.js planeTeile) – je Teil ein Knopf, jeder für sich einlesbar.
    // Ein Teil ist ein Zeitraum (ab seinem Beginn bis zum Beginn des nächsten; der letzte offen): was nach dem Planen fertig wird, kommt
    // so in den letzten Teil, und zusammen bleibt alles vollständig.
    const teileListe = el('div', { class: 'knopfreihe', style: 'margin-top:12px;flex-direction:column', hidden: true });
    const speichereTeil = (von, bis, nr, n, knopfTeil) => beschaeftigt(async () => {
        try {
            const ids = (await app.lager.listeAufzeichnungen()).filter((k) => k.status === 'fertig' && k.beginn >= von && k.beginn < bis).map((k) => k.id);
            if (!ids.length) return melde(t('sichern.leer'));
            const { bytes, anzahl } = await sichere(app.lager, { ids, woerter: woerter(), einstellungen: einstellungenFuerSicherung() });
            if (await speichereUndMelde(bytes, anzahl, dateiName(`-teil-${nr}-von-${n}`))) {
                knopfTeil.classList.add('erledigt'); setzeText(knopfTeil, '✓ ' + knopfTeil.textContent.replace(/^✓ /, ''));
            }
        } catch (fehler) { melde(fehler?.message === 'beschaeftigt' ? t('sichern.beschaeftigt') : t('sichern.fehler', { grund: String(fehler?.message || fehler) })); }
    });
    const alsDatei = () => beschaeftigt(async () => {
        try {
            const teile = await planeTeile(app.lager);
            if (teile.length > 1) {
                knoepfe.splice(0, knoepfe.length, ...knoepfe.filter((k) => !teileListe.contains(k)));
                fuelle(teileListe, ...teile.map((teil, i) => {
                    const von = i === 0 ? -Infinity : teil.von, bis = i === teile.length - 1 ? Infinity : teile[i + 1].von;
                    const k = el('button', { class: 'knopf still', type: 'button', text: t('sichern.teil', { nr: zahl(i + 1), n: zahl(teile.length), von: datumKurz(teil.von), bis: datumKurz(teil.bis) }) });
                    k.addEventListener('click', () => speichereTeil(von, bis, i + 1, teile.length, k));
                    knoepfe.push(k);
                    return k;
                }));
                teileListe.hidden = false;
                return melde(t('sichern.teile', { n: zahl(teile.length) }));
            }
            const { bytes, anzahl } = await sichere(app.lager, { woerter: woerter(), einstellungen: einstellungenFuerSicherung() });
            if (!anzahl) return melde(t('sichern.leer'));
            await speichereUndMelde(bytes, anzahl, dateiName());
        } catch (fehler) { melde(fehler?.message === 'beschaeftigt' ? t('sichern.beschaeftigt') : t('sichern.fehler', { grund: String(fehler?.message || fehler) })); }
    });

    const alsTextCode = () => beschaeftigt(async () => {
        try {
            // Viel EKG passt ohnehin nicht in einen Text-Code: dann gleich ohne – die ganze Sicherung erst zu bauen, kostete viel Speicher.
            const geschaetzt = (await app.lager.listeAufzeichnungen()).filter((k) => k.status === 'fertig').reduce((s, k) => s + geschaetzteBytes(k), 0);
            let ohneEkg = geschaetzt > 20 * TEXT_HOECHSTENS;
            let { bytes, anzahl } = await sichere(app.lager, { woerter: woerter(), einstellungen: einstellungenFuerSicherung(), ohneEkg });
            if (!anzahl) return melde(t('sichern.leer'));
            // Länge vorher ausrechnen (Base64: 4 Zeichen je 3 Bytes) – den Text eines großen Codes erst zu bauen, kostete Hunderte MB.
            const laenge = (b) => Math.ceil(b.length / 3) * 4 + 40;
            if (!ohneEkg && laenge(bytes) > TEXT_HOECHSTENS) {
                ({ bytes, anzahl } = await sichere(app.lager, { woerter: woerter(), einstellungen: einstellungenFuerSicherung(), ohneEkg: true }));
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
        } catch (fehler) { melde(fehler?.message === 'beschaeftigt' ? t('sichern.beschaeftigt') : t('sichern.fehler', { grund: String(fehler?.message || fehler) })); }
    });

    const uebernimm = (ergebnis) => {
        app.nachAenderung();
        for (const wort of [...ergebnis.woerter.marken].reverse()) app.merkeWort('marken', wort);
        for (const wort of [...ergebnis.woerter.arten].reverse()) app.merkeWort('arten', wort);
        app.merkeWoerter('schlagworte', ergebnis.woerter.schlagworte);
    };
    const liesEinUndMelde = (eingabe) => beschaeftigt(async () => {
        try {
            // Einstellungen (Farbe, Stil, Sprache, …) nur übernehmen, wenn hier noch nichts lag – also beim Umzug oder nach Verlust der Ablage.
            const vorherLeer = !(await app.lager.listeAufzeichnungen()).length;
            const ergebnis = await liesEin(app.lager, eingabe);
            uebernimm(ergebnis);
            const einstellungen = vorherLeer && ergebnis.neu ? ausSicherung(ergebnis.einstellungen) : null;
            if (einstellungen) {
                app.aendereEinstellung(einstellungen);
                setzeSprache(app.einstellungen.sprache); wendeStilAn(app.einstellungen.stil); wendeThemaAn(app.einstellungen.thema);
            }
            const text = (t('einlesen.fertig', { neu: zahl(ergebnis.neu), vorhanden: zahl(ergebnis.vorhanden) })
                + (ergebnis.ergaenzt ? ' ' + t('einlesen.ergaenzt', { n: zahl(ergebnis.ergaenzt) }) : '')
                + (ergebnis.unlesbar ? ' ' + t('einlesen.unlesbar', { n: zahl(ergebnis.unlesbar) }) : '')
                + (einstellungen ? ' ' + t('einlesen.einstellungen') : ''));
            if (einstellungen) { spaeterMelden = text; app.zeige(app.ansicht); }      // neu zeichnen (Sprache, Stil), Meldung im neuen Abschnitt
            else melde(text);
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
        dateiWahl, einfuegen, stand, teileListe, zumSelbstKopieren,
        abschnittFremdimport());
}
