// Schlagabstände einer Aufzeichnung als Textdatei – damit eine Ärztin sie in ein eigenes Auswerteprogramm laden kann. Reine
// Datenausgabe: die Abstände, wie der Gurt sie gemeldet hat (1/1024 s, nicht gefiltert, nichts ausgenommen), dazu die Zeit jedes
// Schlags seit Beginn und eine Marke, wo davor etwas fehlt (kern/schlagreihe.js). Zeilen mit „#“ am Anfang sind Erläuterung; die
// Spalten sind durch Tabulatoren getrennt, Dezimalpunkt immer „.“. Herzfaro liest die Datei selbst wieder ein – mit Lücken und Zeiten (kern/fremddatei.js, alsNachrichtenMitLuecken).
import { bildeSchlaege } from './schlagreihe.js';

/**
 * @param {Array<{t:number, rr:number[]}>} nachrichten
 * @param {{beginn:number, kopfzeilen?:string[]}} o  kopfzeilen = Erläuterungen (ohne „#“), in der Sprache der Oberfläche
 * @returns {{text:string, schlaege:number}}
 */
export function schlagabstaendeAlsText(nachrichten, { beginn, kopfzeilen = [] }) {
    const s = bildeSchlaege(nachrichten), zeilen = kopfzeilen.map((z) => `# ${z}`);
    zeilen.push('Time (s)\tRR (ms)\tGap before');
    for (let i = 0; i < s.t.length; i++) zeilen.push(`${((s.t[i] - beginn) / 1000).toFixed(3)}\t${s.rrMs[i].toFixed(3)}\t${s.nachLuecke[i] ? 1 : 0}`);
    return { text: zeilen.join('\n') + '\n', schlaege: s.t.length };
}
