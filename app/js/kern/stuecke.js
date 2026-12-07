// Rohdaten einer Aufzeichnung in Stücke packen und wieder auspacken.
// Gespeichert wird, was der Gurt geschickt hat, so wie es ankam (AGENTS.md: „Rohdaten vor Deutung“) – in dichten Zahlenreihen,
// damit eine Nacht wenig Platz braucht. Alles hier ist verlustfrei bis auf die genannten Rundungen.

const int16 = (wert) => Math.max(-32768, Math.min(32767, Math.round(wert)));

/**
 * Puls-Stück: Nachrichten des genormten Herzfrequenz-Dienstes.
 * @param {Array<{t:number, puls:number, rr:number[]}>} nachrichten  t = Ankunft in ms seit 1970; rr in 1/1024 s
 */
export function packePuls(nachrichten) {
    const rr = nachrichten.flatMap((n) => n.rr);
    return {
        t: Float64Array.from(nachrichten, (n) => n.t),
        puls: Uint16Array.from(nachrichten, (n) => n.puls),
        anzahl: Uint8Array.from(nachrichten, (n) => n.rr.length),
        rr: Uint16Array.from(rr),
    };
}

export function entpackePuls(stueck) {
    const nachrichten = [];
    let pos = 0;
    for (let i = 0; i < stueck.t.length; i++) {
        const anzahl = stueck.anzahl[i];
        nachrichten.push({ t: stueck.t[i], puls: stueck.puls[i], rr: Array.from(stueck.rr.subarray(pos, pos + anzahl)) });
        pos += anzahl;
    }
    return nachrichten;
}

/**
 * Lage-Stück: je Datenblock des Beschleunigungssensors ein Eintrag – Mittel von x, y, z (Tausendstel g) und ein Maß der Bewegung
 * (mittlere Abweichung des Betrags vom Blockmittel, Tausendstel g). Die einzelnen 25 Werte je Sekunde werden nicht aufbewahrt:
 * für Liegen/Aufrecht und Ruhe/Bewegung genügt das Blockmittel, und es spart den Platz von über 10 MB je Tag.
 * @param {Array<{t:number, werte:Int32Array|number[], schrittMs:number}>} bloecke  werte = x,y,z hintereinander
 */
export function packeLage(bloecke) {
    const t = new Float64Array(bloecke.length), werte = new Int16Array(bloecke.length * 4);
    bloecke.forEach((block, i) => {
        const n = block.werte.length / 3;
        let x = 0, y = 0, z = 0;
        const betraege = new Float64Array(n);
        for (let k = 0; k < n; k++) {
            const a = block.werte[k * 3], b = block.werte[k * 3 + 1], c = block.werte[k * 3 + 2];
            x += a; y += b; z += c; betraege[k] = Math.hypot(a, b, c);
        }
        const mittelBetrag = betraege.reduce((s, w) => s + w, 0) / n;
        const bewegung = betraege.reduce((s, w) => s + Math.abs(w - mittelBetrag), 0) / n;
        t[i] = block.t + ((n - 1) * block.schrittMs) / 2;          // Mitte des Blocks
        werte.set([int16(x / n), int16(y / n), int16(z / n), int16(bewegung)], i * 4);
    });
    return { t, werte };
}

export function entpackeLage(stueck) {
    return Array.from(stueck.t, (t, i) => ({
        t, x: stueck.werte[i * 4], y: stueck.werte[i * 4 + 1], z: stueck.werte[i * 4 + 2], bewegung: stueck.werte[i * 4 + 3],
    }));
}

/**
 * EKG-Stück: Rohsignal in Mikrovolt als 16-Bit-Zahlen (der H10 liefert ±20 000 µV – passt ohne Verlust), dazu je Datenblock
 * die Zeit des ersten Werts, der Abstand der Werte und ob davor etwas fehlt.
 * @param {Array<{t:number, werte:Int32Array|number[], schrittMs:number, luecke:boolean}>} bloecke
 */
export function packeEkg(bloecke) {
    const gesamt = bloecke.reduce((s, b) => s + b.werte.length, 0);
    const werte = new Int16Array(gesamt);
    let pos = 0;
    for (const block of bloecke) { for (let k = 0; k < block.werte.length; k++) werte[pos++] = int16(block.werte[k]); }
    return {
        t: Float64Array.from(bloecke, (b) => b.t),
        laenge: Uint16Array.from(bloecke, (b) => b.werte.length),
        schrittMs: Float32Array.from(bloecke, (b) => b.schrittMs),
        luecke: Uint8Array.from(bloecke, (b) => (b.luecke ? 1 : 0)),
        werte,
    };
}

export function entpackeEkg(stueck) {
    const bloecke = [];
    let pos = 0;
    for (let i = 0; i < stueck.t.length; i++) {
        bloecke.push({ t: stueck.t[i], schrittMs: stueck.schrittMs[i], luecke: stueck.luecke[i] === 1, werte: stueck.werte.subarray(pos, pos + stueck.laenge[i]) });
        pos += stueck.laenge[i];
    }
    return bloecke;
}
