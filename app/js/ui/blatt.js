// Blätter: kurze Eingaben, die von unten über die Ansicht kommen (Marke setzen, Aufzeichnung beenden, ändern, löschen).
// Gebaut mit dem dialog-Element des Browsers: „Zurück“ und Escape schließen, der Fokus bleibt im Blatt.
import { el, fuelle } from './dom.js';
import { t, uhrzeit } from '../texte/index.js';
import { app } from '../app.js';
import { schalteSchlagwort, ergaenzeSchlagworte, zerlegeSchlagworte, hatSchlagwort, saeubereSchlagworte } from '../kern/schlagworte.js';

/** Öffnet ein Blatt. baue(schliesse) liefert die Kinder. */
function oeffne(titel, baue) {
    const blatt = el('dialog', { class: 'blatt', 'aria-label': titel });
    const schliesse = () => blatt.close();
    blatt.addEventListener('close', () => blatt.remove());
    blatt.addEventListener('click', (e) => { if (e.target === blatt) schliesse(); });      // Tippen neben das Blatt
    // Der Fokus liegt zuerst auf der Überschrift, nicht auf einem Eingabefeld – sonst springt auf dem Handy sofort die Tastatur auf.
    fuelle(blatt, el('h2', { class: 'unter', tabindex: -1, autofocus: true, text: titel }), baue(schliesse));
    document.body.append(blatt);
    blatt.showModal();
    return schliesse;
}

const woerter = (eigene, schluessel) => {
    const alle = [...eigene, ...t(schluessel).split(',')];
    return alle.filter((w, i) => alle.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i).slice(0, 14);
};

/** Marke setzen: ein Tipp auf ein Wort genügt. Davor lässt sich wählen, dass es schon ein paar Minuten her ist. */
export function blattMarke() {
    oeffne(t('marke.titel'), (schliesse) => {
        let vorMinuten = 0;
        const setze = async (text) => { if (!String(text).trim()) return; schliesse(); await app.setzeMarke(text, vorMinuten); };
        const wann = el('div', { class: 'wahl', role: 'group', 'aria-label': t('marke.wann') });
        const zeichneWann = () => fuelle(wann, [0, 1, 5, 10].map((m) => el('button', {
            type: 'button', text: t('marke.wann.' + m), 'aria-pressed': String(m === vorMinuten), beiClick: () => { vorMinuten = m; zeichneWann(); },
        })));
        zeichneWann();
        const eingabe = el('input', { type: 'text', maxlength: 200, autocomplete: 'off', enterkeyhint: 'done' });
        // Reihenfolge: erst „wann“ (steht auf „jetzt“), dann die Wörter – ein Tipp auf ein Wort speichert sofort.
        return [
            el('div', {}, el('p', { class: 'leise klein', style: 'margin-bottom:6px', text: t('marke.wann') }), wann),
            el('div', { class: 'chips' }, woerter(app.einstellungen.marken, 'marke.vorschlaege').map((w) => el('button', { class: 'chip', type: 'button', text: w, beiClick: () => setze(w) }))),
            el('form', { beiSubmit: (e) => { e.preventDefault(); setze(eingabe.value); } },
                el('label', { class: 'feld' }, el('span', { text: t('marke.eingabe') }), eingabe),
                el('button', { class: 'knopf still', type: 'submit', style: 'margin-top:12px', text: t('marke.speichern') })),
            el('button', { class: 'textknopf', type: 'button', text: t('knopf.abbrechen'), beiClick: schliesse }),
        ];
    });
}

/** Schlagworte wählen: eigene zuletzt benutzte und Vorschläge zum Antippen, dazu ein Feld für eigene Wörter. */
function felderSchlagworte(anfang = []) {
    let gewaehlt = saeubereSchlagworte(anfang);
    const chips = el('div', { class: 'chips' });
    const zeichne = () => {
        // Die Reihenfolge bleibt beim Antippen stehen (kein Springen); nur Gewähltes, das nicht im Angebot steht, kommt vorn dazu.
        const grund = woerter(app.einstellungen.schlagworte ?? [], 'schlagworte.vorschlaege');
        const angebot = saeubereSchlagworte([...gewaehlt.filter((w) => !hatSchlagwort(grund, w)), ...grund]);
        fuelle(chips, angebot.map((w) => el('button', {
            class: 'chip', type: 'button', text: w, 'aria-pressed': String(hatSchlagwort(gewaehlt, w)),
            beiClick: () => { gewaehlt = schalteSchlagwort(gewaehlt, w); zeichne(); },
        })));
    };
    zeichne();
    const eingabe = el('input', { type: 'text', maxlength: 120, autocomplete: 'off', enterkeyhint: 'done' });
    const nimmDazu = () => { const neu = zerlegeSchlagworte(eingabe.value); if (!neu.length) return; gewaehlt = ergaenzeSchlagworte(gewaehlt, neu); eingabe.value = ''; zeichne(); };
    eingabe.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nimmDazu(); } });
    return {
        knoten: [
            el('p', { class: 'feld-titel', text: t('schlagworte.titel') }),
            el('p', { class: 'leise klein', text: t('schlagworte.hilfe') }),
            chips,
            el('div', { class: 'feld-mit-knopf' },
                el('label', { class: 'feld' }, el('span', { text: t('schlagworte.eigenes') }), eingabe),
                el('button', { class: 'knopf still', type: 'button', text: t('schlagworte.dazu'), beiClick: nimmDazu })),
        ],
        // Was noch im Feld steht, gilt mit – sonst ginge ein getipptes Wort ohne „Dazu“ still verloren.
        werte: () => ergaenzeSchlagworte(gewaehlt, zerlegeSchlagworte(eingabe.value)),
    };
}

function felderNameNotiz(art = '', notiz = '', schlagworte = []) {
    const name = el('input', { type: 'text', maxlength: 80, autocomplete: 'off', value: art });
    const text = el('textarea', { maxlength: 4000, rows: 3 });
    text.value = notiz;
    const chips = el('div', { class: 'chips' });
    const zeichneChips = () => fuelle(chips, woerter(app.einstellungen.arten, 'ende.vorschlaege').map((w) => el('button', {
        class: 'chip', type: 'button', text: w, 'aria-pressed': String(name.value.trim().toLowerCase() === w.toLowerCase()),
        beiClick: () => { name.value = name.value.trim().toLowerCase() === w.toLowerCase() ? '' : w; zeichneChips(); },
    })));
    name.addEventListener('input', zeichneChips);
    zeichneChips();
    const worte = felderSchlagworte(schlagworte);
    return {
        knoten: [
            el('label', { class: 'feld' }, el('span', { text: t('ende.art') }), name),
            chips,
            el('p', { class: 'leise klein', text: t('ende.artHilfe') }),
            ...worte.knoten,
            el('label', { class: 'feld' }, el('span', { text: t('ende.notiz') }), text),
        ],
        werte: () => ({ art: name.value.trim(), notiz: text.value.trim(), schlagworte: worte.werte() }),
    };
}

/** Aufzeichnung beenden: benennen, speichern – oder weiter aufzeichnen, oder verwerfen (mit Rückfrage). */
export function blattBeenden() {
    oeffne(t('ende.titel'), (schliesse) => {
        const felder = felderNameNotiz(app.rekorder.kopf?.art ?? '', app.rekorder.kopf?.notiz ?? '', app.rekorder.kopf?.schlagworte ?? []);
        const verwerfen = el('div');
        const zeigeVerwerfen = (frage) => fuelle(verwerfen, frage
            ? [el('p', { text: t('ende.verwerfenFrage') }),
                el('button', { class: 'knopf still', type: 'button', style: 'margin-top:10px', text: t('ende.verwerfenJa'),
                    beiClick: async () => { schliesse(); await app.beendeAufzeichnung({ verwerfen: true }); } })]
            : el('button', { class: 'textknopf', type: 'button', text: t('ende.verwerfen'), beiClick: () => zeigeVerwerfen(true) }));
        zeigeVerwerfen(false);
        return [
            ...felder.knoten,
            el('div', { class: 'knopfreihe' },
                el('button', { class: 'knopf', type: 'button', text: t('ende.speichern'), beiClick: async () => {
                    schliesse();
                    const kopf = await app.beendeAufzeichnung(felder.werte());
                    if (kopf) app.zeige('detail', kopf.id);
                } }),
                el('button', { class: 'knopf still', type: 'button', text: t('ende.weiter'), beiClick: schliesse })),
            verwerfen,
        ];
    });
}

/** Name, Schlagworte und Notiz einer gespeicherten Aufzeichnung ändern. */
export function blattAendern(kopf) {
    oeffne(t('detail.aendern'), (schliesse) => {
        const felder = felderNameNotiz(kopf.art, kopf.notiz, kopf.schlagworte);
        return [
            ...felder.knoten,
            el('div', { class: 'knopfreihe' },
                el('button', { class: 'knopf', type: 'button', text: t('detail.aendern.speichern'), beiClick: async () => {
                    const werte = felder.werte();
                    schliesse();
                    await app.lager.aendereAufzeichnung(kopf.id, werte);
                    app.merkeWort('arten', werte.art);
                    app.merkeWoerter('schlagworte', werte.schlagworte);
                    app.zeige('detail', kopf.id);
                } }),
                el('button', { class: 'knopf still', type: 'button', text: t('knopf.abbrechen'), beiClick: schliesse })),
        ];
    });
}

/** Aufzeichnung löschen – mit Rückfrage, weil es sich nicht zurückholen lässt. */
export function blattLoeschen(kopf) {
    oeffne(t('loeschen.titel'), (schliesse) => [
        el('p', { text: t('loeschen.text') }),
        el('div', { class: 'knopfreihe' },
            el('button', { class: 'knopf still', type: 'button', text: t('loeschen.ja'), beiClick: async () => {
                schliesse();
                await app.lager.loescheAufzeichnung(kopf.id);
                app.nachAenderung();
                app.zeige('verlauf');
            } }),
            el('button', { class: 'knopf', type: 'button', text: t('knopf.abbrechen'), beiClick: schliesse })),
    ]);
}

/** Blutdruck eintragen (während der geführten Messung): zwei Zahlen vom eigenen Gerät. */
export function blattBlutdruck() {
    oeffne(t('test.blutdruck'), (schliesse) => {
        const feld = (max) => el('input', { type: 'number', inputmode: 'numeric', min: 30, max, step: 1, autocomplete: 'off' });
        const sys = feld(300), dia = feld(200);
        return [
            el('form', { beiSubmit: (e) => { e.preventDefault(); const s = Number(sys.value), d = Number(dia.value); if (!(s >= 30 && s <= 300 && d >= 30 && d <= 200)) return; schliesse(); app.testBlutdruck(s, d); } },
                el('label', { class: 'feld' }, el('span', { text: t('test.blutdruck.sys') }), sys),
                el('label', { class: 'feld', style: 'margin-top:12px' }, el('span', { text: t('test.blutdruck.dia') }), dia),
                el('button', { class: 'knopf', type: 'submit', style: 'margin-top:14px', text: t('test.blutdruck.speichern') })),
            el('button', { class: 'textknopf', type: 'button', text: t('knopf.abbrechen'), beiClick: schliesse }),
        ];
    });
}

export const markenZeit = (marke) => uhrzeit(marke.t, true);
