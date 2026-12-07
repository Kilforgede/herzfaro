// Aus den Nachrichten des Gurts die Reihe der Herzschläge bilden – mit ehrlichen Lücken.
//
// Der Gurt schickt etwa jede Sekunde eine Nachricht mit den seither gemessenen Schlagabständen, aber ohne Zeitstempel; was nicht
// ankommt, ist verloren (Bluetooth SIG, Heart Rate Service 1.0; wissenschaft.md, Abschnitt 1). Die Zeitpunkte der Schläge entstehen
// deshalb durch Aneinanderreihen der Abstände, verankert an der Ankunftszeit auf dem Handy:
//   – erste Nachricht: letzter Schlag = Ankunft, die früheren liegen um ihre Abstände davor (wie in bleakheart);
//   – danach wird weitergezählt; die Kette folgt der Ankunftszeit langsam nach, damit die Uhren von Gurt und Handy nicht auseinanderlaufen;
//   – fehlt Zeit (Ankunft deutlich später, als die Abstände erklären), und zwar über mehrere Nachrichten hinweg oder sehr viel auf
//     einmal, dann ist dazwischen etwas verloren gegangen: Lücke. Sie wird gekennzeichnet und nie aufgefüllt.
// Die Schwellen unten sind eigene Festlegungen (kein veröffentlichtes Verfahren) und stehen deshalb als benannte Konstanten hier.
import { rrZuMs } from './hr-messung.js';

export const LUECKE_ANTEIL = 0.6;          // fehlende Zeit ab diesem Anteil eines Schlagabstands zählt als verdächtig …
export const LUECKE_NACHRICHTEN = 3;       // … und wird zur Lücke, wenn sie so viele Nachrichten in Folge anhält (einmaliges Ruckeln der Funkstrecke nicht)
export const LUECKE_SOFORT_MS = 2500;      // so viel fehlende Zeit ist ohne Abwarten eine Lücke
export const NACHFUEHRUNG = 0.05;          // Anteil, mit dem die Kette je Nachricht der Ankunftszeit nachgeführt wird
export const STILLE_MS = 3500;             // so lange ohne jede Nachricht: Verbindung war weg

/**
 * @param {Array<{t:number, rr:number[]}>} nachrichten  nach Ankunftszeit geordnet; rr in 1/1024 s, ältester zuerst
 * @returns {{t:Float64Array, rrMs:Float32Array, nachLuecke:Uint8Array, luecken:Array<{von:number,bis:number}>}}
 *   t[i] = Zeitpunkt des Schlags in ms seit 1970; rrMs[i] = Abstand zum vorigen Schlag;
 *   nachLuecke[i] = 1, wenn vor diesem Schlag etwas fehlt (sein Abstand verbindet ihn dann NICHT mit dem vorigen Schlag der Reihe)
 */
export function bildeSchlaege(nachrichten) {
    const zeiten = [], abstaende = [], marken = [], luecken = [];
    let letzter = null;            // Zeitpunkt des letzten Schlags der Kette
    let verdacht = 0;              // Nachrichten in Folge mit fehlender Zeit
    let verdachtAb = null;         // wo der Verdacht begann: erster Schlag der ersten verdächtigen Nachricht, Kette davor
    let letzteAnkunft = null;

    for (const n of nachrichten) {
        if (!n.rr || !n.rr.length) { letzteAnkunft = n.t; continue; }
        const ms = n.rr.map(rrZuMs);
        const summe = ms.reduce((a, b) => a + b, 0);
        let start, luecke = false;

        if (letzter === null) {
            start = n.t - summe;
        } else {
            const fehlt = n.t - (letzter + summe);
            const mittel = summe / ms.length;
            verdacht = fehlt > LUECKE_ANTEIL * mittel ? verdacht + 1 : 0;
            if (verdacht === 1) verdachtAb = { index: zeiten.length, letzter };
            if (fehlt > LUECKE_SOFORT_MS) {
                // Stand schon ein Verdacht über mehrere Nachrichten an, war dort vermutlich auch etwas verloren: ebenfalls markieren.
                if (verdacht >= LUECKE_NACHRICHTEN && verdachtAb.index < zeiten.length && !marken[verdachtAb.index]) {
                    marken[verdachtAb.index] = 1;
                    luecken.push({ von: verdachtAb.letzter, bis: zeiten[verdachtAb.index] - abstaende[verdachtAb.index] });
                }
                luecke = true; start = n.t - summe; verdacht = 0;
                luecken.push({ von: letzter, bis: start });
            } else if (verdacht >= LUECKE_NACHRICHTEN) {
                // Bestätigt erst jetzt, entstanden aber vor der ersten verdächtigen Nachricht: Marke dorthin setzen und die Schläge
                // seither als durchgehende Kette neu verankern, die an der Ankunft dieser Nachricht endet.
                start = n.t - summe; verdacht = 0;
                let t = start;
                for (let k = zeiten.length - 1; k >= verdachtAb.index; k--) { zeiten[k] = t; t -= abstaende[k]; }
                if (verdachtAb.index < zeiten.length) {
                    marken[verdachtAb.index] = 1;
                    luecken.push({ von: verdachtAb.letzter, bis: t });
                } else { luecke = true; luecken.push({ von: verdachtAb.letzter, bis: start }); }
            } else if (fehlt < -LUECKE_SOFORT_MS) {
                start = n.t - summe; verdacht = 0;               // Kette der Uhr weit voraus (Uhr gestellt?): neu ansetzen, ohne Lücke zu behaupten
            } else {
                start = letzter + NACHFUEHRUNG * fehlt;
            }
        }

        let t = start;
        ms.forEach((abstand, i) => {
            t += abstand;
            zeiten.push(t); abstaende.push(abstand); marken.push(luecke && i === 0 ? 1 : 0);
        });
        letzter = t;
        letzteAnkunft = n.t;
    }

    return { t: Float64Array.from(zeiten), rrMs: Float32Array.from(abstaende), nachLuecke: Uint8Array.from(marken), luecken };
}

/**
 * Kennzahlen einer Aufzeichnung, die nichts deuten: Dauer, Puls (aus den Meldungen des Gurts), Zahl der Schläge, Lücken.
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten
 */
export function fasseZusammen(nachrichten) {
    const leer = { beginn: null, ende: null, dauerS: 0, messzeitS: 0, pulsMin: null, pulsMax: null, pulsMittel: null, schlaege: 0, stilleAnzahl: 0, stilleS: 0, mitAbstaenden: false };
    if (!nachrichten.length) return leer;
    let pulsMin = Infinity, pulsMax = -Infinity, pulsSumme = 0, pulsZahl = 0, schlaege = 0, stilleAnzahl = 0, stilleMs = 0, vorher = null;
    for (const n of nachrichten) {
        if (n.puls > 0) { pulsMin = Math.min(pulsMin, n.puls); pulsMax = Math.max(pulsMax, n.puls); pulsSumme += n.puls; pulsZahl++; }
        schlaege += n.rr?.length ?? 0;
        if (vorher !== null && n.t - vorher > STILLE_MS) { stilleAnzahl++; stilleMs += n.t - vorher; }
        vorher = n.t;
    }
    const beginn = nachrichten[0].t, ende = nachrichten.at(-1).t;
    return {
        beginn, ende,
        dauerS: Math.round((ende - beginn) / 1000),
        messzeitS: Math.round((ende - beginn - stilleMs) / 1000),
        pulsMin: pulsZahl ? pulsMin : null, pulsMax: pulsZahl ? pulsMax : null, pulsMittel: pulsZahl ? Math.round(pulsSumme / pulsZahl) : null,
        schlaege, stilleAnzahl, stilleS: Math.round(stilleMs / 1000), mitAbstaenden: schlaege > 0,
    };
}
