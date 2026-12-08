// Einstellungen der App – liegen nur im Speicher dieses Browsers (localStorage), nie auf einem Server.
import { geraeteSprache, SPRACHEN } from '../texte/index.js';
import { saeubereSchritte, VORSCHLAG } from '../kern/ablauf.js';

const SCHLUESSEL = 'herzspur.einstellungen';
// sofort = Aufzeichnung beginnt mit dem Verbinden; marken/arten/schlagworte = zuletzt benutzte eigene Wörter (Vorschläge)
/** Wählbare Stile der Oberfläche: 'papier' ist der Standard (app.css), die übrigen stehen in css/stile.css (tools/stile.py). */
export const STILE = Object.freeze(['papier', 'koralle', 'meer', 'flieder', 'zitrone', 'monitor']);

const STANDARD = Object.freeze({ sprache: null, thema: 'auto', stil: 'papier', wach: true, sofort: true, lageAuto: true, ekgAuto: true, anspannung: true, hintergrund: false, stimme: true, autoVerbinden: true, marken: [], arten: [], schlagworte: [],
    berichtName: '',                                // Name auf dem Bericht – bleibt auf diesem Gerät
    berichtMass: 'ueblich',                         // Maßstab der EKG-Streifen im Bericht: 'ueblich' | 'sparsam' (kern/ekg.js: MASSSTAEBE)
    berichtPapier: '',                              // 'hoch' | 'quer' | '' = selbst wählen lassen (mit EKG: Text hoch, EKG quer; sonst hoch)
    berichtGanz: false,                             // true = das ganze EKG verkleinert an den Bericht hängen (ui/ekg-ganz.js)
    berichtGrenze: null,                            // eigene Pulsgrenze für den Bericht (Schläge je Minute, 60–220) oder null
});

export function ladeEinstellungen(speicher = globalThis.localStorage) {
    let gespeichert = {};
    try { gespeichert = JSON.parse(speicher?.getItem(SCHLUESSEL) ?? '{}') ?? {}; } catch { gespeichert = {}; }
    // Nur bekannte Schlüssel übernehmen – Fremdes (aus einer Sicherung oder älteren Fassung) fällt weg.
    const e = { ...STANDARD };
    if (gespeichert && typeof gespeichert === 'object') for (const k of Object.keys(gespeichert)) if (BEKANNT.includes(k)) e[k] = gespeichert[k];
    if (!SPRACHEN[e.sprache]) e.sprache = geraeteSprache();
    if (!['auto', 'hell', 'dunkel'].includes(e.thema)) e.thema = 'auto';
    if (!STILE.includes(e.stil)) e.stil = 'papier';
    e.wach = e.wach !== false;
    e.sofort = e.sofort !== false;
    e.lageAuto = e.lageAuto !== false;
    e.ekgAuto = e.ekgAuto !== false;
    e.anspannung = e.anspannung !== false;
    e.hintergrund = e.hintergrund === true;
    e.stimme = e.stimme !== false;
    e.autoVerbinden = e.autoVerbinden !== false;      // Android-App: beim Öffnen mit dem zuletzt benutzten Gerät verbinden
    e.berichtName = typeof e.berichtName === 'string' ? e.berichtName.slice(0, 80) : '';
    e.berichtPapier = ['hoch', 'quer', 'gemischt'].includes(e.berichtPapier) ? e.berichtPapier : '';     // '' = hoch (ansicht-bericht.js)
    e.berichtMass = e.berichtMass === 'sparsam' ? 'sparsam' : 'ueblich';
    e.berichtGanz = e.berichtGanz === true;
    e.berichtGrenze = eigeneGrenze(e.berichtGrenze);
    e.ablauf = saeubereSchritte(e.ablauf);                // zuletzt zusammengestellter eigener Ablauf (kern/ablauf.js)
    if (!e.ablauf.length) e.ablauf = VORSCHLAG.map((x) => ({ ...x }));
    delete e.pruefSenden; delete e.pruefGesendet;      // Reste der früheren Testfassung (Prüfdaten) – nicht mehr gebraucht
    for (const liste of ['marken', 'arten', 'schlagworte']) e[liste] = Array.isArray(e[liste]) ? e[liste].filter((w) => typeof w === 'string').slice(0, 12) : [];
    return e;
}

// In der Sicherung (speicher/sicherung.js) mit: alles außer dem Namen auf dem Bericht (bleibt auf diesem Gerät) und den gemerkten
// Wörtern (die stehen dort eigens). Beim Einlesen gesäubert wie beim Laden.
const OHNE = ['berichtName', 'marken', 'arten', 'schlagworte'];
// Nur eigene, bekannte Schlüssel (nicht `in`: das träfe auch __proto__, toString … aus Object.prototype – Prüfung 08.12.2026).
const BEKANNT = [...Object.keys(STANDARD), 'ablauf'];
export const fuerSicherung = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !OHNE.includes(k) && BEKANNT.includes(k)));
export function ausSicherung(roh) {
    if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return null;
    const e = ladeEinstellungen({ getItem: () => JSON.stringify(roh) });
    return fuerSicherung(e);
}

/** Eigene Pulsgrenze: ganze Zahl von 60 bis 220, sonst null (keine). */
export function eigeneGrenze(wert) {
    const n = Math.round(Number(wert));
    return wert !== null && wert !== '' && Number.isFinite(n) && n >= 60 && n <= 220 ? n : null;
}

export function speichereEinstellungen(einstellungen, speicher = globalThis.localStorage) {
    try { speicher?.setItem(SCHLUESSEL, JSON.stringify(einstellungen)); } catch { /* Speicher gesperrt oder voll: Einstellung gilt bis zum Schließen */ }
}

/** Hell, dunkel oder wie das Gerät. */
export function wendeThemaAn(thema) {
    if (thema === 'auto') document.documentElement.removeAttribute('data-thema');
    else document.documentElement.setAttribute('data-thema', thema);
    faerbeLeiste();
}

/** Setzt den Stil der Oberfläche (Farben, Rundungen, Flächen). */
export function wendeStilAn(stil) {
    if (!stil || stil === 'papier') document.documentElement.removeAttribute('data-stil');
    else document.documentElement.setAttribute('data-stil', stil);
    faerbeLeiste();
}

// Die Leiste des Browsers (und der installierten App) nimmt die Farbe des Kopfes oder des Papiers an.
function faerbeLeiste() {
    if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return;
    const art = getComputedStyle(document.documentElement), farbe = (art.getPropertyValue('--kopf-grund') || art.getPropertyValue('--papier')).trim();
    if (farbe) for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', farbe);
    // In der Android-App gibt es keine Browser-Leiste: Die App färbt Status- und Navigationsleiste selbst (MainActivity.leiste).
    try { if (farbe) globalThis.HerzfaroAndroid?.leiste?.(farbe); } catch {}
}

// Stellt das Gerät von hell auf dunkel um (Einstellung „wie das Gerät“), ändern sich die Farben – die Leiste zieht mit.
if (typeof matchMedia !== 'undefined') {
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', faerbeLeiste); } catch {}
}

