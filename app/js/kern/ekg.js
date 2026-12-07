// EKG-Rohsignal: Ausschnitte für die Streifen im Bericht. Gezeigt wird das Signal, wie der Gurt es liefert – ungefiltert,
// ein Kanal. Hier wird nichts erkannt und nichts beurteilt (AGENTS.md).
// Maßstab der Streifen wie auf üblichem EKG-Papier: 25 mm je Sekunde, 10 mm je Millivolt (wissenschaft.md, Abschnitt 7).

export const STREIFEN_MS = 30_000;              // ein Streifen: mindestens 30 Sekunden (wissenschaft.md: so viel verlangen Ärzte)
export const ZEILE_MS = 6_000;                  // je Zeile 6 Sekunden = 150 mm bei 25 mm/s: passt auf ein A4-Blatt im Hochformat
export const MM_JE_S = 25, MM_JE_MV = 10;
// Papier-Maßstäbe des Berichts. „ueblich“ ist der Standard (wissenschaft.md); „sparsam“ halbiert Schreibgeschwindigkeit und Höhe –
// beides sind Einstellungen, die EKG-Geräte anbieten (12,5 mm/s; 5 mm/mV, „halbe Eichung“), keine Empfehlung: es passt rund viermal
// so viel auf ein Blatt, feine Einzelheiten sind schlechter zu erkennen. Dafür zeigt jeder Streifen 60 statt 30 Sekunden.
export const MASSSTAEBE = Object.freeze({
    ueblich: Object.freeze({ mmJeS: 25, mmJeMv: 10, streifenMs: 30_000, zeileMs: 6_000, zeileQuerMs: 10_000 }),
    sparsam: Object.freeze({ mmJeS: 12.5, mmJeMv: 5, streifenMs: 60_000, zeileMs: 12_000, zeileQuerMs: 20_000 }),
});
const STREIFEN_HOECHSTENS = 8, NAH_MS = 20_000;

/**
 * Das Signal zwischen von und bis auf einem gleichmäßigen Raster; wo nichts aufgezeichnet wurde, steht NaN.
 * @param {Array<{t:number, schrittMs:number, luecke:boolean, werte:ArrayLike<number>}>} bloecke  zeitlich geordnet (entpackeEkg)
 * @returns {{von:number, schrittMs:number, werte:Float32Array, anteil:number}}  werte in Mikrovolt; anteil = Anteil mit Signal
 */
export function ekgAusschnitt(bloecke, von, bis) {
    // Ersten Block suchen, der in den Ausschnitt reichen kann.
    let links = 0, rechts = bloecke.length;
    while (links < rechts) { const mitte = (links + rechts) >> 1; if (bloecke[mitte].t < von - 2000) links = mitte + 1; else rechts = mitte; }
    const schrittMs = bloecke[Math.min(links, bloecke.length - 1)]?.schrittMs || 1000 / 130;
    const n = Math.max(0, Math.round((bis - von) / schrittMs)), werte = new Float32Array(n).fill(NaN);
    let gefuellt = 0, naechste = null, erwartet = null;
    for (let b = Math.max(0, links - 1); b < bloecke.length && bloecke[b].t < bis; b++) {
        const block = bloecke[b];
        // Schließt der Block lückenlos an den vorigen an, zählen die Werte weiter – sonst bestimmt sein Zeitstempel den Platz.
        let stelle = !block.luecke && erwartet !== null && Math.abs(block.t - erwartet) < 3 * schrittMs ? naechste : Math.round((block.t - von) / schrittMs);
        for (let i = 0; i < block.werte.length; i++, stelle++) if (stelle >= 0 && stelle < n && Number.isNaN(werte[stelle])) { werte[stelle] = block.werte[i]; gefuellt++; }
        naechste = stelle; erwartet = block.t + block.werte.length * block.schrittMs;
    }
    return { von, schrittMs, werte, anteil: n ? gefuellt / n : 0 };
}

/**
 * Wo im Bericht ein Streifen steht: um jede Marke des Nutzers, dazu am höchsten und am niedrigsten Puls der Aufzeichnung.
 * Das sind Messwerte und Angaben des Nutzers – keine Auswahl nach dem Aussehen des EKG.
 * @returns {Array<{von:number, bis:number, mitte:number, anlaesse:Array<{art:'marke'|'hoechster'|'niedrigster', text?:string, puls?:number, t:number}>}>}
 */
export function streifenStellen(kopf, nachrichten, ekgVon, ekgBis, streifenMs = STREIFEN_MS, weitere = [], hoechstens = STREIFEN_HOECHSTENS) {
    if (!(ekgBis - ekgVon >= 5000)) return [];
    const anlaesse = (kopf.marken ?? []).map((m, i) => ({ art: 'marke', text: m.text, t: m.t, nr: m.nr ?? i + 1 }));
    let hoch = null, tief = null;
    for (const n of nachrichten) {
        if (!(n.puls > 0) || n.t < ekgVon || n.t > ekgBis) continue;
        if (!hoch || n.puls > hoch.puls) hoch = n;
        if (!tief || n.puls < tief.puls) tief = n;
    }
    if (hoch) anlaesse.push({ art: 'hoechster', puls: hoch.puls, t: hoch.t });
    if (tief && tief !== hoch) anlaesse.push({ art: 'niedrigster', puls: tief.puls, t: tief.t });
    anlaesse.push(...weitere);          // weitere messbare Stellen, z. B. der längste Schlagabstand ({art, t, …})

    const laenge = Math.min(streifenMs, ekgBis - ekgVon), nahMs = NAH_MS * streifenMs / STREIFEN_MS, stellen = [];
    for (const a of anlaesse) {
        if (a.t < ekgVon - 1000 || a.t > ekgBis + 1000) continue;                          // dort lief kein EKG
        const von = Math.max(ekgVon, Math.min(a.t - laenge / 2, ekgBis - laenge));         // am Rand in die Aufzeichnung schieben
        const nah = stellen.find((s) => Math.abs(s.mitte - a.t) < nahMs || Math.abs(s.von - von) < nahMs);
        if (nah) { nah.anlaesse.push(a); continue; }                                       // dicht beieinander: ein Streifen für beide
        if (stellen.length >= hoechstens) continue;
        stellen.push({ von, bis: von + laenge, mitte: a.t, anlaesse: [a] });
    }
    return stellen.sort((a, b) => a.von - b.von);
}

/** Höhe einer Zeile in Millivolt: passend zum Ausschlag des Streifens, zwischen 1 und 4 mV, in Schritten von 0,5 mV. */
export function zeilenSpanneMv(werte) {
    const da = Array.from(werte).filter((w) => !Number.isNaN(w)).sort((a, b) => a - b);
    if (!da.length) return 1;
    const spanne = (da[Math.floor(0.999 * (da.length - 1))] - da[Math.floor(0.001 * (da.length - 1))]) / 1000;
    return Math.min(4, Math.max(1, Math.ceil((spanne * 1.1) / 0.5) * 0.5));
}

/**
 * Maße eines Streifens für das Papier: Jede Zeile wird an ihrem mittleren Wert ausgerichtet; die Zeilenhöhe richtet sich danach,
 * wie weit das Signal im ganzen Streifen über und unter diesen mittleren Wert ausschlägt (0,1.–99,9. Hundertstel, einzelne
 * Störwerte zählen nicht). So nutzt die Zeile ihr Papier aus – ein EKG schlägt meist viel weiter nach oben aus als nach unten.
 * @param {ArrayLike<number>} werte  Mikrovolt, NaN wo nichts aufgezeichnet wurde
 * @param {number} jeZeile           Werte je Zeile
 * @returns {{hoeheMv:number, obenUv:number, mitten:number[]}}  obenUv = so weit liegt der obere Zeilenrand über dem mittleren Wert
 */
export function streifenMass(werte, jeZeile) {
    const mitten = [], ab = [];
    if (!(jeZeile >= 1)) return { hoeheMv: 1, obenUv: 500, mitten };
    for (let i0 = 0; i0 < werte.length; i0 += jeZeile) {
        const i1 = Math.min(werte.length, i0 + jeZeile), mitte = mittellinie(werte, i0, i1);
        mitten.push(mitte);
        for (let i = i0; i < i1; i++) if (!Number.isNaN(werte[i])) ab.push(werte[i] - mitte);
    }
    if (!ab.length) return { hoeheMv: 1, obenUv: 500, mitten };
    ab.sort((a, b) => a - b);
    const unten = ab[Math.floor(0.001 * (ab.length - 1))], oben = ab[Math.floor(0.999 * (ab.length - 1))];
    const hoeheMv = Math.min(4, Math.max(1, Math.ceil(((oben - unten) / 1000 * 1.06) / 0.25) * 0.25));      // in Schritten von 0,25 mV
    return { hoeheMv, obenUv: oben + (hoeheMv * 1000 - (oben - unten)) / 2, mitten };
}

/** Mittlerer Wert (Median) der vorhandenen Werte – jede Zeile wird darauf gesetzt, weil die Grundlinie des Rohsignals wandert. */
export function mittellinie(werte, von = 0, bis = werte.length) {
    const da = [];
    for (let i = von; i < bis; i++) if (!Number.isNaN(werte[i])) da.push(werte[i]);
    if (!da.length) return 0;
    da.sort((a, b) => a - b);
    return da[da.length >> 1];
}

// ── Gesamtübersicht: das ganze EKG stark verkleinert (nur auf Wunsch im Bericht) ──
// Eine Zeile je Minute, 60 Zeilen je Blatt – also ein Blatt je Stunde. Der Maßstab ist eine Festlegung dieser App für das
// Durchsehen, keine Norm (wissenschaft.md: „Ganzes EKG verkleinert“); zum Ausmessen sind die Streifen da.
/** Spielraum an den Rändern der Aufzeichnung: ein Block, der kurz vor dem Beginn anfängt oder kurz nach dem Ende aufhört, gehört dazu. */
export const RAND_AUFZEICHNUNG_MS = 5000;

/**
 * Nur die EKG-Blöcke, die in die Zeit der Aufzeichnung fallen (von…bis, mit RAND_AUFZEICHNUNG_MS Spielraum). Ein Block mit falscher Zeit
 * – Stunden davor oder danach – würde sonst Schieber, Streifen und Übersicht über die ganze Spanne dehnen. Die Rohdaten bleiben unberührt.
 */
export function ekgDerAufzeichnung(bloecke, von, bis) {
    return bloecke.filter((b) => b.t + b.werte.length * b.schrittMs > von - RAND_AUFZEICHNUNG_MS && b.t < bis + RAND_AUFZEICHNUNG_MS);
}

export const GANZ = Object.freeze({ zeileMs: 60_000, zeilenJeSeite: 60, mmJeMv: 2.5, hoechstensSeiten: 24 * 8 });

/**
 * Die Zeilen der Übersicht: Beginn jeder Minute, in der EKG ankam – nur innerhalb der Aufzeichnung (von…bis). Minuten ohne EKG
 * (Gerät ohne EKG-Strom, Funklücke, Bildschirm aus) bekommen keine leere Zeile; vorher füllten sie Blatt um Blatt mit nichts.
 * EKG-Blöcke außerhalb der Aufzeichnung (falscher Zeitstempel) werden nicht gedruckt, aber gezählt, damit der Bericht es sagt.
 * @returns {{zeilen:number[], ausserhalbMs:number}}
 */
export function ganzZeilen(bloecke, von, bis, zeileMs = GANZ.zeileMs) {
    const minuten = new Set();
    let ausserhalbMs = 0;
    for (const b of bloecke) {
        const a = b.t, e = b.t + b.werte.length * b.schrittMs;
        if (!(e > von && a < bis)) { if (e > a) ausserhalbMs += e - a; continue; }
        for (let m = Math.floor(Math.max(a, von) / zeileMs) * zeileMs; m < Math.min(e, bis); m += zeileMs) minuten.add(m);
    }
    return { zeilen: [...minuten].sort((x, y) => x - y).slice(0, GANZ.hoechstensSeiten * GANZ.zeilenJeSeite), ausserhalbMs };
}

/**
 * Teilt die Zeilen (Beginn je Minute, aufsteigend; aus ganzZeilen) in Blätter zu `zeilenJeSeite` Zeilen.
 * @returns {Array<{von:number, bis:number, zeilen:number, beginne:number[], vorige:number|null}>}  bis = Ende der letzten Zeile des Blatts;
 *          vorige = Beginn der letzten Zeile des Blatts davor (damit eine Lücke genau am Blattwechsel markiert wird)
 */
export function ganzSeiten(zeilen, zeileMs = GANZ.zeileMs, zeilenJeSeite = GANZ.zeilenJeSeite) {
    if (!(zeileMs > 0) || !(zeilenJeSeite >= 1)) return [];
    const seiten = [];
    for (let z = 0; z < zeilen.length; z += zeilenJeSeite) {
        const beginne = zeilen.slice(z, z + zeilenJeSeite);
        seiten.push({ von: beginne[0], bis: beginne.at(-1) + zeileMs, zeilen: beginne.length, beginne, vorige: z > 0 ? zeilen[z - 1] : null });
    }
    return seiten;
}

/**
 * Verdichtet die Werte i0…i1 einer Zeile auf `spalten` Bildspalten: je Spalte kleinster und größter Wert (NaN, wo nichts ist).
 * So bleibt jede Zacke sichtbar, auch wenn mehrere Werte auf eine Spalte fallen. jeZeile = Werte einer vollen Zeile.
 */
export function spaltenMinMax(werte, i0, i1, jeZeile, spalten) {
    const min = new Float32Array(spalten).fill(NaN), max = new Float32Array(spalten).fill(NaN);
    for (let i = Math.max(0, i0); i < i1 && i < werte.length; i++) {
        const w = werte[i];
        if (Number.isNaN(w)) continue;
        const sp = Math.min(spalten - 1, Math.floor(((i - i0) / jeZeile) * spalten));
        if (sp < 0) continue;
        if (!(w >= min[sp])) min[sp] = w;
        if (!(w <= max[sp])) max[sp] = w;
    }
    return { min, max };
}


// Kontakt der Elektroden, rein technisch: Ohne Hautkontakt steht das EKG des Polar H10 am Rand seines Messbereichs (am Gerät
// des Nutzers beobachtet 07.12.2026: fest bei +19 297 bzw. −19 300 µV; mit Kontakt etwa −0,8 bis +1,4 mV). Das ist keine Aussage
// über das Herz, sondern darüber, dass das Gerät gerade nichts messen kann (wissenschaft.md, Prüfliste Punkt 6).
export const RAND_UV = 15_000;          // ab hier „am Rand“ – deutlich unter dem beobachteten Anschlag, weit über dem Ausschlag mit Kontakt
export const KONTAKT_FENSTER_MS = 3_000;

/** Anteil der Werte (µV), die am Rand des Messbereichs stehen. */
export function anteilAmRand(werte, randUv = RAND_UV) {
    let n = 0;
    for (const w of werte) if (Math.abs(w) >= randUv) n++;
    return werte.length ? n / werte.length : 0;
}

/** 'ohne' (mindestens die Hälfte am Rand), 'mit' (höchstens 10 %) oder null (dazwischen: den bisherigen Stand behalten). */
export function kontaktStand(werte, randUv = RAND_UV) {
    if (!werte.length) return null;
    const a = anteilAmRand(werte, randUv);
    return a >= 0.5 ? 'ohne' : a <= 0.1 ? 'mit' : null;
}
