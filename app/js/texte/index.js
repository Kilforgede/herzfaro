// Texte in der gewählten Sprache. Weitere Sprachen: Datei daneben legen und hier eintragen.
import de from './de.js';
import en from './en.js';

export const SPRACHEN = Object.freeze({ de: { name: 'Deutsch', texte: de }, en: { name: 'English', texte: en } });

let aktuell = 'de';

/** Wählt die Sprache; unbekannte Kürzel fallen auf Deutsch zurück. */
export function setzeSprache(kuerzel) {
    aktuell = SPRACHEN[kuerzel] ? kuerzel : 'de';
    if (typeof document !== 'undefined') document.documentElement.lang = aktuell;
    return aktuell;
}

export const sprache = () => aktuell;

/** Sprache des Geräts, sofern es sie hier gibt. */
export function geraeteSprache(wunsch = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []) {
    for (const eintrag of wunsch) {
        const kuerzel = String(eintrag).slice(0, 2).toLowerCase();
        if (SPRACHEN[kuerzel]) return kuerzel;
    }
    return 'en';        // wer weder Deutsch noch eine andere vorhandene Sprache eingestellt hat, bekommt Englisch
}

/** Name der App – steht nur hier; in den Texten heißt er {app}. Gespeicherte Schlüssel (Ablage, Einstellungen, Kennung der
 *  Sicherung) heißen weiter „herzspur“ und dürfen sich nicht mit dem Namen ändern, sonst wären vorhandene Daten nicht mehr lesbar. */
export const APP_NAME = 'Herzfaro';

/** Text zu einem Schlüssel, Platzhalter {name} ersetzt ({app} immer). Fehlt er, erscheint der Schlüssel selbst – so fällt die Lücke auf. */
export function t(schluessel, werte) {
    const vorlage = SPRACHEN[aktuell].texte[schluessel] ?? SPRACHEN.de.texte[schluessel] ?? schluessel;
    const alle = { app: APP_NAME, ...werte };
    return vorlage.replace(/\{(\w+)\}/g, (_, name) => (name in alle ? String(alle[name]) : '{' + name + '}'));
}

// Formatierer gemerkt je Sprache und Art: Intl-Objekte anzulegen ist teuer – am Zweithandy (WebView 83) kosteten Uhrzeiten und Zahlen
// im Bericht einer 20-Stunden-Aufzeichnung so über 2,5 s.
const formatierer = new Map();
// Höchstens eine Minute alt: ein Intl-Formatierer behält die Zeitzone von seiner Entstehung (Reise, Zeitzone am Handy geändert).
const fmt = (art, mache) => {
    const k = aktuell + '|' + art, jetzt = Date.now();
    let f = formatierer.get(k);
    if (!f || jetzt - f.um > 60_000) formatierer.set(k, (f = { wert: mache(), um: jetzt }));
    return f.wert;
};

/** Zahl in der Schreibweise der Sprache (Komma oder Punkt). */
export function zahl(wert, stellen = 0) {
    return fmt('zahl' + stellen, () => new Intl.NumberFormat(aktuell, { minimumFractionDigits: stellen, maximumFractionDigits: stellen, useGrouping: false })).format(wert);
}

/** Dauer in Sekunden als kurzer Text. */
export function dauer(sekunden) {
    const s = Math.max(0, Math.round(sekunden));
    return s < 60 ? t('dauer.sekunden', { n: s }) : t('dauer.minuten', { m: Math.floor(s / 60), s: s % 60 });
}

/** Laufzeit wie auf einer Stoppuhr: 12:34 oder 1:02:03. */
export function uhrDauer(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), zwei = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${zwei(m)}:${zwei(s % 60)}` : `${m}:${zwei(s % 60)}`;
}

/** Dauer in Worten für Zusammenfassungen: „45 s“, „12 min“, „7 h 05 min“. */
export function dauerLang(sekunden) {
    const s = Math.max(0, Math.round(sekunden));
    if (s < 60) return t('dauer.sekunden', { n: s });
    const minuten = Math.round(s / 60), h = Math.floor(minuten / 60), m = minuten % 60;      // erst runden, dann teilen: nie „1 h 60 min“
    return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/** Datum und Uhrzeit in der Schreibweise der Sprache. */
export function zeitpunkt(ms) {
    return fmt('zeitpunkt', () => new Intl.DateTimeFormat(aktuell, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: stunde(), minute: '2-digit' })).format(ms);
}

// Stunde zweistellig nur bei 24-Stunden-Uhr („09:05“); bei 12 Stunden wie dort üblich „9:05 AM“, nicht „09:05 AM“.
const stunde = () => fmt('stunde', () => (new Intl.DateTimeFormat(aktuell, { hour: 'numeric' }).resolvedOptions().hour12 ? 'numeric' : '2-digit'));

export function uhrzeit(ms, mitSekunden = false) {
    return fmt(mitSekunden ? 'uhrzeit-s' : 'uhrzeit', () => new Intl.DateTimeFormat(aktuell, { hour: stunde(), minute: '2-digit', ...(mitSekunden ? { second: '2-digit' } : {}) })).format(ms);
}

/** Kurzes Datum für Tabellen: „5.12.2026“ (ohneJahr: „5.12.“). */
export function datumKurz(ms, ohneJahr = false) {
    return fmt(ohneJahr ? 'kurz-oj' : 'kurz', () => new Intl.DateTimeFormat(aktuell, { day: 'numeric', month: 'numeric', ...(ohneJahr ? {} : { year: 'numeric' }) })).format(ms);
}

/** Datum als Tages-Überschrift: „Samstag, 5. Dezember 2026“. */
export function datum(ms) {
    return fmt('datum', () => new Intl.DateTimeFormat(aktuell, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })).format(ms);
}
