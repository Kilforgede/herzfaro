// Körperhaltung und Ruhe aus dem Lagesensor (Beschleunigung am Brustgurt). Messwerte, keine Einordnung.
// Fundstellen: tools/notes/wissenschaft.md, Abschnitt 6 („Lage-Erkennung: Liegen sicher, Sitzen oder Stehen offen“).
//
// Haltung: Winkel zwischen der Längsachse des Körpers und der Schwerkraft. Grenze 50° – aufrecht bei 0–50°, liegend darüber
// (Lugade 2014; dort nur aus der Zusammenfassung bekannt). Sitzen und Stehen kann ein einzelner Sensor am Rumpf nicht verlässlich
// trennen – beides heißt hier „aufrecht“. Zurückgelehntes Sitzen über 50° zählt als liegend; der Winkel wird deshalb mit angegeben.
//
// Eigene Festlegungen (am ersten Gerät geprüft, H10 mit Software 5.0.0, 05.12.2026 – keine veröffentlichte Angabe;
// gemessen: Rückenlage 84° Neigung, Stehen 9°, Sitzen 11–23°):
//   – Die Längsachse des Körpers ist die x-Achse des Sensors; ihr Vorzeichen hängt davon ab, wie herum der Gurt sitzt, deshalb
//     zählt nur der Betrag.
//   – Ruhe: Das Bewegungsmaß eines Datenblocks (mittlere Abweichung des Betrags der Beschleunigung von seinem Blockmittel, siehe
//     stuecke.js) liegt unter 20 Tausendstel g. Stillsitzen ergab 1–15, Aufstehen und Gehen 23–41.
//   – Ein Zeitraum gilt als „ruhig in einer Haltung“, wenn mindestens 90 % seiner Blöcke ruhig sind und alle dieselbe Haltung zeigen.
//   – Im Verlauf zählt ein Wechsel der Haltung erst, wenn die neue Haltung 30 Sekunden anhält (gegen Flattern an der Grenze;
//     Folgerung der Recherche). Fehlen länger als 10 Sekunden Werte, endet der Abschnitt dort.

export const GRENZWINKEL_GRAD = 50;
export const RUHE_BIS_MG = 20;
export const VERWEIL_MS = 30_000;
export const ANTEIL_RUHIG = 0.9;
export const LUECKE_MS = 10_000;

/** Haltung aus einem Blockmittel x, y, z (Tausendstel g). */
export function haltungAus(x, y, z) {
    const betrag = Math.hypot(x, y, z);
    if (!(betrag > 300)) return { haltung: null, neigungGrad: null };          // freier Fall oder kein Signal: keine Aussage
    const neigungGrad = (Math.acos(Math.min(1, Math.abs(x) / betrag)) * 180) / Math.PI;
    return { haltung: neigungGrad <= GRENZWINKEL_GRAD ? 'aufrecht' : 'liegend', neigungGrad };
}

/**
 * Fasst die Lage-Einträge eines Zeitraums zusammen.
 * @param {Array<{t:number,x:number,y:number,z:number,bewegung:number}>} eintraege  aus entpackeLage()
 * @param {number} von  @param {number} bis  ms seit 1970
 * @returns {{anzahl:number, haltung:'aufrecht'|'liegend'|'wechselnd'|null, neigungGrad:number|null, ruhig:boolean, anteilRuhig:number}}
 */
export function lageImZeitraum(eintraege, von, bis) {
    let anzahl = 0, ruhige = 0, aufrecht = 0, liegend = 0, winkel = 0;
    for (const e of eintraege) {
        if (e.t < von || e.t > bis) continue;
        const h = haltungAus(e.x, e.y, e.z);
        if (!h.haltung) continue;
        anzahl++; winkel += h.neigungGrad;
        if (e.bewegung < RUHE_BIS_MG) ruhige++;
        if (h.haltung === 'aufrecht') aufrecht++; else liegend++;
    }
    if (!anzahl) return { anzahl: 0, haltung: null, neigungGrad: null, ruhig: false, anteilRuhig: 0 };
    const haltung = aufrecht === anzahl ? 'aufrecht' : liegend === anzahl ? 'liegend' : 'wechselnd';
    const anteilRuhig = ruhige / anzahl;
    return { anzahl, haltung, neigungGrad: winkel / anzahl, ruhig: haltung !== 'wechselnd' && anteilRuhig >= ANTEIL_RUHIG, anteilRuhig };
}

/**
 * Verlauf der Haltung über eine Aufzeichnung: aufeinanderfolgende Abschnitte „aufrecht“ oder „liegend“.
 * @param {Array<{t:number,x:number,y:number,z:number,bewegung:number}>} eintraege  zeitlich geordnet
 * @returns {Array<{von:number, bis:number, haltung:'aufrecht'|'liegend', neigungGrad:number, anteilRuhig:number}>}
 */
export function haltungsVerlauf(eintraege, verweilMs = VERWEIL_MS) {
    // 1. Läufe gleicher Haltung ohne Lücke.
    const laeufe = [];
    for (const e of eintraege) {
        const h = haltungAus(e.x, e.y, e.z);
        if (!h.haltung) continue;
        const letzter = laeufe.at(-1);
        if (letzter && letzter.haltung === h.haltung && e.t - letzter.bis <= LUECKE_MS) {
            letzter.bis = e.t; letzter.n++; letzter.winkel += h.neigungGrad; letzter.ruhige += e.bewegung < RUHE_BIS_MG ? 1 : 0;
        } else laeufe.push({ von: e.t, bis: e.t, haltung: h.haltung, n: 1, winkel: h.neigungGrad, ruhige: e.bewegung < RUHE_BIS_MG ? 1 : 0 });
    }
    const angrenzend = (a, b) => b.von - a.bis <= LUECKE_MS;
    const nimmAuf = (ziel, lauf) => { ziel.n += lauf.n; ziel.winkel += lauf.winkel; ziel.ruhige += lauf.ruhige; };
    // 2. Kurze Läufe gehen im vorangehenden Abschnitt auf; gleiche Haltung wächst zusammen.
    const stuecke = [];
    for (const lauf of laeufe) {
        const letzter = stuecke.at(-1);
        if (letzter && angrenzend(letzter, lauf) && (lauf.haltung === letzter.haltung || lauf.bis - lauf.von < verweilMs)) {
            letzter.bis = lauf.bis;
            if (lauf.haltung === letzter.haltung) nimmAuf(letzter, lauf);
        } else {
            if (letzter && angrenzend(letzter, lauf)) letzter.bis = lauf.von;       // ohne Spalt aneinander
            stuecke.push({ ...lauf });
        }
    }
    // 3. Ein kurzer Abschnitt ganz am Anfang (oder nach einer Lücke) geht im folgenden auf.
    for (let i = 0; i < stuecke.length - 1; i++) {
        const a = stuecke[i], b = stuecke[i + 1];
        if (a.bis - a.von < verweilMs && angrenzend(a, b)) { b.von = a.von; stuecke.splice(i, 1); i--; }
    }
    return stuecke.map((s) => ({ von: s.von, bis: s.bis, haltung: s.haltung, neigungGrad: s.winkel / s.n, anteilRuhig: s.ruhige / s.n }));
}

/**
 * Nur die Lage-Einträge in der Zeit der Aufzeichnung (von…bis, mit 5 s Spielraum an den Rändern). Einträge mit falscher Zeit
 * – Stunden davor oder danach, etwa nach einem Sprung der Uhr des Geräts – brächten sonst leere Stunden und falsche
 * Haltungs-Abschnitte. Die gespeicherten Rohdaten bleiben unberührt.
 */
export function lageDerAufzeichnung(eintraege, von, bis, randMs = 5000) {
    return eintraege.filter((e) => e.t >= von - randMs && e.t <= bis + randMs);
}
