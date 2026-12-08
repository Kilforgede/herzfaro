// Achsen-Rechnung für die Kurven (ohne Browser, damit sie prüfbar ist).

/**
 * Wertebereich einer Kurve auf volle Rasterschritte – ruhig: er wächst sofort, schrumpft aber erst, wenn deutlich Platz frei ist.
 * @param {number} min  kleinster sichtbarer Wert
 * @param {number} max  größter sichtbarer Wert
 * @param {object} o
 * @param {number} o.schritt        Abstand der kräftigen Rasterlinien (z. B. 10 Schläge)
 * @param {number} o.mindestSpanne  kleinste Höhe des Bereichs, damit kleine Schwankungen nicht riesig wirken
 * @param {{von:number,bis:number}|null} [o.vorher]  bisheriger Bereich
 * @returns {{von:number,bis:number}}
 */
export function wertebereich(min, max, { schritt, mindestSpanne, vorher = null }) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return vorher ?? { von: 0, bis: mindestSpanne };
    let von = Math.floor((min - schritt * 0.3) / schritt) * schritt;
    let bis = Math.ceil((max + schritt * 0.3) / schritt) * schritt;
    while (bis - von < mindestSpanne) {            // um die Daten herum auffüllen, abwechselnd oben und unten
        if ((bis - max) <= (min - von)) bis += schritt; else von -= schritt;
    }
    if (vorher) {
        const passt = von >= vorher.von && bis <= vorher.bis;
        const zuGross = (vorher.bis - vorher.von) - (bis - von) > 2 * schritt;
        if (passt && !zuGross) return vorher;
    }
    return { von, bis };
}

/** Rasterlinien zwischen von und bis (einschließlich) im Abstand schritt. */
export function rasterlinien(von, bis, schritt) {
    const linien = [];
    const erste = Math.ceil(von / schritt - 1e-9) * schritt;
    for (let wert = erste; wert <= bis + 1e-9; wert += schritt) linien.push(Math.round(wert * 1e6) / 1e6);
    return linien;
}

/**
 * Nächster Punkt zu einem Zeitpunkt in einer nach Zeit geordneten Reihe (für den Zeiger auf der Kurve).
 * @param {Array<{t:number}>} punkte
 * @returns {number} Index oder -1 bei leerer Reihe
 */
export function naechsterPunkt(punkte, t) {
    if (!punkte.length) return -1;
    let links = 0, rechts = punkte.length - 1;
    while (rechts - links > 1) {
        const mitte = (links + rechts) >> 1;
        if (punkte[mitte].t < t) links = mitte; else rechts = mitte;
    }
    return Math.abs(punkte[links].t - t) <= Math.abs(punkte[rechts].t - t) ? links : rechts;
}

/**
 * Lange Reihen für die Anzeige verdichten: je Bildpunkt-Spalte bleiben der kleinste und der größte Wert – Spitzen gehen so nicht
 * verloren. An Lücken (kein Wert für länger als lueckeMs) wird die Linie unterbrochen und die Lücke gemeldet.
 * @param {Array<{t:number,w:number}>} punkte  nach Zeit geordnet
 * @param {{von:number, bis:number, spalten:number, lueckeMs:number}} o
 * @returns {{punkte:Array<{t:number,w:number,bruch?:boolean}>, luecken:Array<{von:number,bis:number}>}}
 */
export function verdichte(punkte, { von, bis, spalten, lueckeMs }) {
    const luecken = [], aus = [];
    const spalteMs = (bis - von) / Math.max(1, spalten);
    let eimer = null, vorher = null, bruch = true;
    const leere = () => {
        if (!eimer) return;
        const [a, b] = eimer.min.t <= eimer.max.t ? [eimer.min, eimer.max] : [eimer.max, eimer.min];
        aus.push(bruch ? { ...a, bruch: true } : a);
        if (b !== a) aus.push(b);
        bruch = false; eimer = null;
    };
    for (const p of punkte) {
        if (p.t < von || p.t > bis) continue;
        if (vorher && p.t - vorher.t > lueckeMs) { leere(); luecken.push({ von: vorher.t, bis: p.t }); bruch = true; }
        const nr = Math.floor((p.t - von) / spalteMs);
        if (!eimer || eimer.nr !== nr) { leere(); eimer = { nr, min: p, max: p }; }
        else { if (p.w < eimer.min.w) eimer.min = p; if (p.w > eimer.max.w) eimer.max = p; }
        vorher = p;
    }
    leere();
    return { punkte: aus, luecken };
}

// Abschnittslängen für glaette(): die kürzeste, bei der ein Abschnitt mindestens PX_JE_EIMER Bildpunkte breit ist.
export const EIMER_MS = [5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000];
const PX_JE_EIMER = 3;
/** Abschnittslänge, die glaette() für diese Spanne und Breite wählt – für mehrere Kurven mit gleichem Verfahren (Stunden-Zeilen). */
export const eimerFuer = (spanneMs, spalten) => EIMER_MS.find((e) => (spanneMs / e) * PX_JE_EIMER <= Math.max(1, spalten)) ?? EIMER_MS.at(-1);

/**
 * Ruhige Kurve für ganze Aufzeichnungen (Nutzer 08.12.2026: die Kurve aus allen Sekundenwerten ist „nur ein Brei“): Die Zeit wird in
 * gleich lange Abschnitte geteilt (eimerMs, an der Uhr ausgerichtet); je Abschnitt ein Punkt in der Mitte mit dem Mittel der Werte (w)
 * und dem niedrigsten und höchsten Wert (min, max). Die Kurve zeichnet das Mittel als Linie und min…max als blasse Fläche – keine
 * Spitze geht verloren. Lücken (Abstand > lueckeMs) unterbrechen die Linie wie bei verdichte().
 * @returns {{punkte:Array<{t:number,w:number,min:number,max:number,n:number,bruch?:boolean}>, luecken:Array<{von:number,bis:number}>, eimerMs:number}}
 */
export function glaette(punkte, { von, bis, spalten, lueckeMs, eimerMs = null }) {
    // Passen alle Werte nebeneinander (höchstens einer je Bildpunkt-Spalte), bleibt die Kurve roh: jeder Wert des Geräts, eimerMs 0.
    if (eimerMs === null) {
        const drin = punkte.filter((p) => p.t >= von && p.t <= bis);
        if (drin.length <= Math.max(1, spalten)) {
            const luecken = [], roh = [];
            drin.forEach((p, i) => {
                const bruch = i === 0 || p.t - drin[i - 1].t > lueckeMs;
                if (i > 0 && bruch) luecken.push({ von: drin[i - 1].t, bis: p.t });
                roh.push(bruch ? { t: p.t, w: p.w, bruch: true } : { t: p.t, w: p.w });
            });
            return { punkte: roh, luecken, eimerMs: 0 };
        }
    }
    const ms = eimerMs ?? eimerFuer(bis - von, spalten);
    const luecken = [], aus = [];
    let eimer = null, vorher = null, bruch = true;
    const leere = () => {
        if (!eimer) return;
        aus.push({ t: Math.min(bis, Math.max(von, eimer.nr * ms + ms / 2)), w:      // Mitte, aber nie außerhalb von…bis (sonst fehlte das Ende)
                   eimer.summe / eimer.n, min: eimer.min, max: eimer.max, n: eimer.n, ...(bruch ? { bruch: true } : {}) });
        bruch = false; eimer = null;
    };
    for (const p of punkte) {
        if (p.t < von || p.t > bis) continue;
        if (vorher && p.t - vorher.t > lueckeMs) { leere(); luecken.push({ von: vorher.t, bis: p.t }); bruch = true; }
        const nr = Math.floor(p.t / ms);
        if (!eimer || eimer.nr !== nr) { leere(); eimer = { nr, summe: 0, n: 0, min: p.w, max: p.w }; }
        eimer.summe += p.w; eimer.n++;
        if (p.w < eimer.min) eimer.min = p.w;
        if (p.w > eimer.max) eimer.max = p.w;
        vorher = p;
    }
    leere();
    return { punkte: aus, luecken, eimerMs: ms };
}

// Kräftige Zeitlinie und die feine, die sie glatt teilt (in Sekunden).
const ZEIT_SCHRITTE_S = [[1, 0.2], [2, 0.5], [5, 1], [10, 2], [15, 5], [30, 10], [60, 10], [120, 30], [300, 60], [600, 120], [900, 300],
    [1800, 600], [3600, 600], [7200, 1800], [10800, 3600], [21600, 3600], [43200, 10800], [86400, 21600]];

/** Abstand der kräftigen und feinen Zeitlinien für eine Zeitspanne: höchstens 8 kräftige Linien. */
export function zeitRaster(dauerMs) {
    const [kraeftig, fein] = ZEIT_SCHRITTE_S.find(([s]) => dauerMs / (s * 1000) <= 8) ?? ZEIT_SCHRITTE_S.at(-1);
    return { kraeftig: kraeftig * 1000, fein: fein * 1000 };
}
