// Monatsblatt für die Kalenderansicht des Verlaufs: Wochen von Montag bis Sonntag, jeder Tag mit seinem Schlüssel (JJJJ-MM-TT, Ortszeit).
// Reine Datumsrechnung – welche Aufzeichnungen an einem Tag liegen, ordnet `nachTagen` zu (Tag des Beginns).
import { ortszeit } from './anspannung.js';

const zwei = (n) => String(n).padStart(2, '0');
export const tagSchluessel = (jahr, monat, tag) => `${jahr}-${zwei(monat + 1)}-${zwei(tag)}`;

/**
 * @param {number} jahr
 * @param {number} monat  0 = Januar
 * @returns {Array<Array<{schluessel:string, tag:number, mittag:number}|null>>}  Wochen mit je 7 Feldern; null = Feld außerhalb des Monats
 */
export function monatsBlatt(jahr, monat) {
    const tage = new Date(jahr, monat + 1, 0).getDate(), versatz = (new Date(jahr, monat, 1).getDay() + 6) % 7;      // Montag = 0
    const felder = [...Array(versatz).fill(null), ...Array.from({ length: tage }, (_, i) => ({ schluessel: tagSchluessel(jahr, monat, i + 1), tag: i + 1, mittag: new Date(jahr, monat, i + 1, 12).getTime() }))];
    while (felder.length % 7) felder.push(null);
    return Array.from({ length: felder.length / 7 }, (_, w) => felder.slice(w * 7, w * 7 + 7));
}

/** Aufzeichnungen nach dem Tag ihres Beginns: Schlüssel → Köpfe (in der gegebenen Reihenfolge). */
export function nachTagen(koepfe) {
    const tage = new Map();
    for (const kopf of koepfe) { const s = ortszeit(kopf.beginn).tag; if (!tage.has(s)) tage.set(s, []); tage.get(s).push(kopf); }
    return tage;
}

/** Der Monat davor (−1) oder danach (+1). */
export function monatWeiter({ jahr, monat }, schritt) {
    const d = new Date(jahr, monat + schritt, 1);
    return { jahr: d.getFullYear(), monat: d.getMonth() };
}
