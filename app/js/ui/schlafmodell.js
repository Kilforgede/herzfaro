// Lädt das Schlafphasen-Modell (app/daten/schlafmodell.json, kern/schlafphasen.js) einmal je Sitzung – fehlt es, gibt es keine
// Schlafphasen (null). Über den Offline-Helfer liegt es nach dem ersten Laden auch ohne Netz vor.
import { ladeModell } from '../kern/schlafphasen.js';

let versprechen = null;
export function holeSchlafmodell() {
    if (!versprechen) versprechen = fetch('daten/schlafmodell.json').then((r) => (r.ok ? r.json() : null)).then((j) => (j ? ladeModell(j) : null)).catch(() => null);
    return versprechen;
}
