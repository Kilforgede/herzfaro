// Künstliche Herzschläge für den Übungs-Sensor und für Tests. Kein Modell eines echten Herzens – nur plausible Reihen mit
// bekanntem Verlauf (Liegen, Aufstehen, Stehen), an denen sich Anzeige und Auswertung prüfen lassen, ohne dass ein Gurt
// angelegt ist und ohne echte Gesundheitsdaten im Repo (AGENTS.md).

/** Zufallszahlen in [0,1) aus einer Saat – gleiche Saat, gleiche Reihe (Verfahren „mulberry32“). */
export function zufallsGenerator(saat = 1) {
    let a = saat >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ZUSCHLAG = { liegen: 0, sitzen: 6, stehen: 1, gehen: 1.5 };   // stehen/gehen als Vielfaches von „anstieg“, sitzen fest in Schlägen
// Achsen wie am echten Gurt (H10, am Gerät des Nutzers gemessen): Die Längsachse des Körpers ist x, aufrecht zeigt sie etwa −1 g.
const SCHWERKRAFT = { liegen: [-30, 0, 1000], sitzen: [-965, 0, -260], stehen: [-985, 0, -90], gehen: [-985, 0, -90] };

export const STANDARD_ABLAUF = Object.freeze([
    { lage: 'liegen', dauerS: 300 },
    { lage: 'stehen', dauerS: 600 },
    { lage: 'sitzen', dauerS: 180 },
]);

function abschnittBei(ablauf, tS) {
    const gesamt = ablauf.reduce((s, a) => s + a.dauerS, 0);
    let rest = tS % gesamt, beginn = tS - rest;
    for (const a of ablauf) {
        if (rest < a.dauerS) return { ...a, beginnS: beginn };
        rest -= a.dauerS; beginn += a.dauerS;
    }
    return { ...ablauf[0], beginnS: tS };
}

/** Lage zum Zeitpunkt tS (der Ablauf wiederholt sich endlos). */
export const lageBei = (ablauf, tS) => abschnittBei(ablauf, tS).lage;

/**
 * Erzeugt Herzschläge nacheinander.
 * @param {object} [o]
 * @param {number} [o.saat]       gleiche Saat → gleiche Reihe
 * @param {Array<{lage:string,dauerS:number}>} [o.ablauf] wiederholt sich endlos
 * @param {number} [o.ruhepuls]   Puls im Liegen
 * @param {number} [o.anstieg]    zusätzliche Schläge im Stehen (eingeschwungen)
 * @param {number} [o.atemzuegeJeMin] Atemfrequenz; der Puls schwankt im Atemtakt
 * @param {number} [o.atemSchwankung] Anteil, um den der Schlagabstand im Atemtakt schwankt
 * @param {number} [o.rauschen]   zufälliger Anteil je Schlag
 * @yields {{tMs:number, rrMs:number, lage:string}} tMs = Zeitpunkt des Schlags ab Beginn
 */
export function* erzeugeSchlaege({
    saat = 1, ablauf = STANDARD_ABLAUF, ruhepuls = 62, anstieg = 24,
    atemzuegeJeMin = 14, atemSchwankung = 0.045, rauschen = 0.012,
} = {}) {
    const zufall = zufallsGenerator(saat);
    const normal = () => Math.sqrt(-2 * Math.log(1 - zufall())) * Math.cos(2 * Math.PI * zufall());
    let tMs = 0, puls = ruhepuls, vorigeLage = ablauf[0].lage, aufgestandenS = -1e9;
    while (true) {
        const tS = tMs / 1000;
        const ab = abschnittBei(ablauf, tS);
        if (ab.lage !== vorigeLage) {
            if (vorigeLage === 'liegen' && (ab.lage === 'stehen' || ab.lage === 'gehen')) aufgestandenS = tS;
            vorigeLage = ab.lage;
        }
        const ziel = ruhepuls + (ab.lage === 'sitzen' ? ZUSCHLAG.sitzen : ZUSCHLAG[ab.lage] * anstieg);
        const letzterAbstandS = 60 / puls;
        puls += (ziel - puls) * (1 - Math.exp(-letzterAbstandS / 22));          // nähert sich dem Ziel mit etwa 22 s Zeitkonstante
        const seitAufstehen = tS - aufgestandenS;
        const spitze = 13 * Math.exp(-(((seitAufstehen - 14) / 7) ** 2));        // kurzer Überschwinger rund 14 s nach dem Aufstehen
        const drift = 1.5 * Math.sin((2 * Math.PI * tS) / 97);
        const atem = atemSchwankung * (ab.lage === 'liegen' ? 1 : 0.5) * Math.sin((2 * Math.PI * tS * atemzuegeJeMin) / 60);
        const rrMs = Math.max(300, Math.min(2000, (60000 / (puls + spitze + drift)) * (1 + atem + rauschen * normal())));
        tMs += rrMs;
        yield { tMs, rrMs, lage: ab.lage };
    }
}

/** Beschleunigungswerte (x,y,z in Tausendstel g) für eine Lage, mit leichtem Zittern. */
export function schwerkraftFuer(lage, zufall) {
    const [x, y, z] = SCHWERKRAFT[lage] ?? SCHWERKRAFT.stehen;
    const zittern = lage === 'gehen' ? 120 : 12;
    return [x, y, z].map((w) => Math.round(w + (zufall() - 0.5) * 2 * zittern));
}

// Künstliches EKG für den Übungs-Sensor: je Herzschlag fünf glatte Wellen (wie P, Q, R, S, T), dazu eine langsam wandernde
// Grundlinie und etwas Rauschen. Es sieht aus wie ein EKG, ist aber keines – nur zum Ausprobieren der Anzeige.
const EKG_WELLEN = [[-160, 22, 110], [-22, 7, -90], [0, 9, 1100], [24, 8, -220], [250, 48, 280]];     // [Abstand zum Schlag ms, Breite ms, Höhe µV]

/** Wert des künstlichen EKG (µV) zur Zeit tMs; schlaege = Zeitpunkte der Schläge in der Nähe (ms), zufall() liefert 0…1. */
export function ekgWert(tMs, schlaege, zufall = () => 0.5) {
    let wert = 60 * Math.sin((2 * Math.PI * tMs) / 4300) + (zufall() - 0.5) * 24;
    for (const schlag of schlaege) {
        const dt = tMs - schlag;
        if (dt < -300 || dt > 450) continue;
        for (const [ab, breite, hoehe] of EKG_WELLEN) wert += hoehe * Math.exp(-0.5 * ((dt - ab) / breite) ** 2);
    }
    return Math.round(wert);
}
