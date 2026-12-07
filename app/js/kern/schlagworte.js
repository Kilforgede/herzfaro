// Freie Schlagworte einer Aufzeichnung (AGENTS.md: „freie Schlagworte … Die App gibt Vorschläge, schreibt aber keine feste Liste vor“).
// Reine Funktionen ohne Browser: säubern, aus getipptem Text zerlegen, an- und abwählen. Groß-/Kleinschreibung zählt beim
// Vergleich nicht („Schlaf“ und „schlaf“ sind dasselbe Schlagwort); behalten wird die zuerst geschriebene Form.
export const SCHLAGWORTE_MAX = 30;
export const SCHLAGWORT_LAENGE = 40;

const gleich = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Säubert eine Liste: nur Texte, Leerraum zusammengezogen, nicht leer, höchstens 40 Zeichen, keine Doppelten, höchstens 30. */
export function saeubereSchlagworte(liste) {
    if (!Array.isArray(liste)) return [];
    const aus = [];
    for (const roh of liste) {
        if (typeof roh !== 'string') continue;
        const wort = roh.replace(/\s+/g, ' ').trim().slice(0, SCHLAGWORT_LAENGE).trim();
        if (wort && !aus.some((w) => gleich(w, wort))) aus.push(wort);
        if (aus.length >= SCHLAGWORTE_MAX) break;
    }
    return aus;
}

/** Getippter Text → Schlagworte: Komma, Semikolon und Zeilenumbruch trennen. */
export const zerlegeSchlagworte = (text) => saeubereSchlagworte(String(text ?? '').split(/[,;\n]/));

/** Wählt ein Wort an oder – wenn es schon da ist – ab. Gibt eine neue Liste zurück. */
export function schalteSchlagwort(liste, wort) {
    const sauber = saeubereSchlagworte([wort])[0];
    if (!sauber) return saeubereSchlagworte(liste);
    const bisher = saeubereSchlagworte(liste);
    return bisher.some((w) => gleich(w, sauber)) ? bisher.filter((w) => !gleich(w, sauber)) : saeubereSchlagworte([...bisher, sauber]);
}

/** Fügt Wörter hinzu (z. B. aus dem Eingabefeld), ohne vorhandene abzuwählen. */
export const ergaenzeSchlagworte = (liste, neu) => saeubereSchlagworte([...(Array.isArray(liste) ? liste : []), ...neu]);

/** Ist das Wort in der Liste? (ohne Rücksicht auf Groß-/Kleinschreibung) */
export const hatSchlagwort = (liste, wort) => Array.isArray(liste) && liste.some((w) => typeof w === 'string' && gleich(w, String(wort).trim()));

/**
 * Wörter, nach denen sich der Verlauf filtern lässt: Bezeichnung (art) und Schlagworte aller Aufzeichnungen, je Aufzeichnung
 * einmal gezählt, häufigste zuerst (bei Gleichstand das zuerst gefundene – die Liste kommt neueste zuerst).
 * @param {Array<{art?:string, schlagworte?:string[]}>} koepfe
 * @returns {Array<{wort:string, anzahl:number}>}
 */
export function woerterDerAufzeichnungen(koepfe, max = 12) {
    const zaehler = new Map();      // klein geschrieben → { wort, anzahl, zuerst }
    let nr = 0;
    for (const kopf of Array.isArray(koepfe) ? koepfe : []) {
        for (const wort of saeubereSchlagworte([kopf?.art ?? '', ...(Array.isArray(kopf?.schlagworte) ? kopf.schlagworte : [])])) {
            const schluessel = wort.toLocaleLowerCase();
            const eintrag = zaehler.get(schluessel) ?? { wort, anzahl: 0, zuerst: nr++ };
            eintrag.anzahl++;
            zaehler.set(schluessel, eintrag);
        }
    }
    return [...zaehler.values()].sort((a, b) => b.anzahl - a.anzahl || a.zuerst - b.zuerst).slice(0, max).map(({ wort, anzahl }) => ({ wort, anzahl }));
}

/** Gehört die Aufzeichnung zu diesem Wort (als Bezeichnung oder Schlagwort)? */
export const passtZuWort = (kopf, wort) => hatSchlagwort([kopf?.art ?? '', ...(Array.isArray(kopf?.schlagworte) ? kopf.schlagworte : [])], wort);
