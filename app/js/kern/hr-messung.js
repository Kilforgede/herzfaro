// Herzfrequenz-Messung des genormten Bluetooth-Dienstes lesen (Dienst 0x180D, Merkmal 0x2A37).
// Jeder Gurt, der den Dienst spricht, schickt dieses Format – nichts hier ist Polar-spezifisch.
// Quelle: Bluetooth SIG, Heart Rate Service 1.0; Aufbau gegengeprüft an Polars BleHrClient.kt (wissenschaft.md, Abschnitt 1).
//
// Aufbau: [Kennbyte][Puls 8 oder 16 Bit][Energie 16 Bit, falls Bit 3][Schlagabstände je 16 Bit, falls Bit 4]
// Schlagabstände in 1/1024 Sekunde, der älteste zuerst. Mehrbyte-Werte: niedriges Byte zuerst.

export const RR_EINHEITEN_JE_SEKUNDE = 1024;

/** Schlagabstand von 1/1024 s in Millisekunden (ungerundet – gerundet wird erst bei der Anzeige). */
export const rrZuMs = (roh) => (roh * 1000) / RR_EINHEITEN_JE_SEKUNDE;

/** Millisekunden in 1/1024 s (für Import fremder Dateien und Tests). */
export const msZuRr = (ms) => Math.round((ms * RR_EINHEITEN_JE_SEKUNDE) / 1000);

/**
 * @param {DataView} dv Wert des Merkmals 0x2A37
 * @returns {{puls:number, rr:number[], rrGemeldet:boolean, kontakt:(boolean|null), energie:(number|null)}|null}
 *   rr: Schlagabstände in 1/1024 s (leer, wenn keine in dieser Nachricht standen);
 *   rrGemeldet: der Gurt hat das Feld für Schlagabstände angekündigt (Bit 4) – unabhängig davon, ob Werte folgten;
 *   kontakt: true/false, wenn der Gurt Hautkontakt meldet, sonst null (der Polar H10 meldet ihn nicht verlässlich);
 *   null, wenn die Nachricht zu kurz ist, um einen Puls zu enthalten.
 */
export function leseHerzfrequenzMessung(dv) {
    if (!dv || dv.byteLength < 2) return null;
    const kenn = dv.getUint8(0);
    const puls16 = (kenn & 0x01) !== 0;
    const kontaktUnterstuetzt = (kenn & 0x04) !== 0;
    const energieDa = (kenn & 0x08) !== 0;
    const rrGemeldet = (kenn & 0x10) !== 0;

    let pos = 1;
    if (dv.byteLength < pos + (puls16 ? 2 : 1)) return null;
    const puls = puls16 ? dv.getUint16(pos, true) : dv.getUint8(pos);
    pos += puls16 ? 2 : 1;

    let energie = null;
    if (energieDa) {
        if (dv.byteLength >= pos + 2) energie = dv.getUint16(pos, true);
        pos += 2;
    }

    const rr = [];
    if (rrGemeldet) {
        for (; pos + 1 < dv.byteLength; pos += 2) rr.push(dv.getUint16(pos, true));
    }

    return {
        puls,
        rr,
        rrGemeldet,
        kontakt: kontaktUnterstuetzt ? (kenn & 0x02) !== 0 : null,
        energie,
    };
}
