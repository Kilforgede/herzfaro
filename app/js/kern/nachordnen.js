// Nachgelieferte Nachrichten zeitlich richtig einordnen. Ist der Bildschirm des Handys aus, friert es die Seite ein; die
// Nachrichten des Gurts gehen dabei nicht verloren, sondern stauen sich und kommen beim Aufwachen in einem Stoß an – alle
// innerhalb von ein, zwei Sekunden. Gemessen am 05.12.2026 (H10, Chrome auf Android): nach 106,6 s Pause
// 108 Nachrichten in 1,7 s, ihre Schlagabstände ergeben zusammen 108,0 s; nach 42,7 s Pause 43 Nachrichten; nach 112,5 s 114.
// Der Gurt sendet eine Nachricht je Sekunde – die gestauten Nachrichten füllen die Pause also lückenlos.
//
// Regel (eigene Festlegung aus dieser Messung): Kommen nach einer Pause von mehr als 2,5 s mehrere Nachrichten dicht hintereinander
// (unter 250 ms Abstand), gelten sie als nachgeliefert. Passt ihre Zahl zur Pause (0,7 bis 1,4 s je Nachricht), werden sie
// gleichmäßig über die Pause verteilt; sind es zu wenige (ein Teil ging verloren), stehen sie im üblichen Sekundenabstand am Ende
// der Pause, und davor bleibt eine Lücke. Die Schlagabstände selbst sind davon unberührt – nur wann die Nachricht war, wird
// berichtigt, auf etwa eine Sekunde genau. Aufzeichnung und Bericht nennen solche Zeiträume.
//
// Ergänzt nach dem Gegenlesen am 05.12.2026 (jeder Fall mit Test):
// – Folgt auf einen Stoß gleich die nächste Pause (Bildschirm wieder aus), beginnt mit der nächsten Nachricht ein neuer Stoß.
// – Stockt ein Stoß kurz (unter 0,8 s) und ist er für die Pause noch zu klein, gehört das Folgende noch dazu.
// – Reißt die Verbindung ab, während ein zu kleiner Stoß gehalten wird, war der Gurt nur am Anfang der Pause in Reichweite:
//   die Nachrichten stehen dann am Anfang der Pause, nicht am Ende.
// – Der Takt des Geräts (üblich 1 s) wird aus den laufenden Nachrichten mitgeführt, für Geräte, die seltener senden.
// – Springt die Uhr des Handys zurück, bleiben die Nachrichten bei ihrer Ankunftszeit.

export const PAUSE_MS = 2500, STOSS_MS = 250, ABSCHLUSS_MS = 400, STOCKUNG_MS = 800;
const SOLL_VON = 0.7, SOLL_BIS = 1.4, TAKT_ANFANG_MS = 1000, TAKT_VON_MS = 400, TAKT_BIS_MS = 3000;

export class Zeitordner {
    #letzteAn = null; #letzteZeit = null; #halte = []; #takt = TAKT_ANFANG_MS;

    /** true, solange Nachrichten zurückgehalten werden – dann nach `abschlussMs` ohne neue Nachricht leere() aufrufen. */
    get haelt() { return this.#halte.length > 0; }
    /** So viele Nachrichten sind gerade zurückgehalten (für die Anzeige „holt Messwerte nach“). */
    get haeltAnzahl() { return this.#halte.length; }
    /** So lange ohne neue Nachricht, bis das Zurückgehaltene freigegeben wird: länger, solange der Stoß für die Pause noch zu klein ist. */
    get abschlussMs() { return this.#vollstaendig() ? ABSCHLUSS_MS : STOCKUNG_MS; }

    // Füllt das Zurückgehaltene die Pause (oder ist es sogar mehr)? Dann ist der Stoß zu Ende.
    #vollstaendig() {
        const n = this.#halte.length;
        return n > 0 && (this.#halte[n - 1].an - this.#letzteZeit) / n <= SOLL_BIS * this.#takt;
    }

    /**
     * Nimmt eine Nachricht mit ihrer Ankunftszeit entgegen.
     * @returns {{nachrichten:Array, nachgeliefert:{von:number, bis:number, anzahl:number}|null}} was jetzt weitergegeben werden kann –
     *          jede Nachricht mit berichtigter Zeit t
     */
    nimm(nachricht, an) {
        const aus = { nachrichten: [], nachgeliefert: null };
        const pause = this.#letzteAn === null ? 0 : an - this.#letzteAn;
        this.#letzteAn = an;
        if (this.#halte.length) {
            if (pause < STOSS_MS && pause >= 0) { this.#halte.push({ nachricht, an }); return aus; }      // der Stoß geht weiter
            if (pause >= 0 && pause < STOCKUNG_MS && !this.#vollstaendig()) { this.#halte.push({ nachricht, an }); return aus; }   // kurze Stockung im Stoß
            this.#gibFrei(aus);                                                               // der Stoß ist vorbei
            if (pause > PAUSE_MS) { this.#halte.push({ nachricht, an }); return aus; }       // … und nach neuer Pause beginnt der nächste
        } else if (pause > PAUSE_MS && this.#letzteZeit !== null) {
            this.#halte.push({ nachricht, an });                                              // vielleicht der Anfang eines Stoßes: kurz abwarten
            return aus;
        } else if (pause >= TAKT_VON_MS && pause <= TAKT_BIS_MS) {
            this.#takt += 0.2 * (pause - this.#takt);                                         // Takt des Geräts mitführen
        }
        this.#letzteZeit = an;
        aus.nachrichten.push({ ...nachricht, t: an });
        return aus;
    }

    /**
     * Gibt Zurückgehaltenes frei (vom Aufrufer per Zeitgeber nach `abschlussMs`, vor dem Beenden einer Aufzeichnung oder beim Abriss).
     * amAnfang = true: Die Verbindung ist abgerissen – ein zu kleiner Stoß stammt dann vom Anfang der Pause.
     */
    leere({ amAnfang = false } = {}) {
        const aus = { nachrichten: [], nachgeliefert: null };
        this.#gibFrei(aus, amAnfang);
        return aus;
    }

    /** Nach einem Verbindungsabriss beginnt die Zählung neu: was danach kommt, ist nicht nachgeliefert. */
    setzeZurueck() { this.#letzteAn = null; this.#letzteZeit = null; this.#halte = []; }

    #gibFrei(aus, amAnfang = false) {
        const n = this.#halte.length;
        if (!n) return;
        const beginn = this.#letzteZeit, ende = this.#halte[n - 1].an;
        if (n === 1 || !(ende > beginn)) {
            // Eine einzelne Nachricht nach einer Pause ist eine echte Lücke (Funk, Gerät verrutscht) – sie bleibt, wo sie ankam.
            // Dasselbe gilt, wenn die Uhr des Handys zurückgesprungen ist: dann lässt sich nichts verteilen.
            for (const h of this.#halte) aus.nachrichten.push({ ...h.nachricht, t: h.an });
        } else {
            const soll = (ende - beginn) / n, zuWenige = soll > SOLL_BIS * this.#takt;
            const schritt = zuWenige ? this.#takt : soll;
            const zeit = zuWenige && amAnfang ? (i) => beginn + (i + 1) * schritt : (i) => ende - (n - 1 - i) * schritt;
            this.#halte.forEach((h, i) => aus.nachrichten.push({ ...h.nachricht, t: Math.round(zeit(i)) }));
            aus.nachgeliefert = { von: aus.nachrichten[0].t, bis: aus.nachrichten[n - 1].t, anzahl: n };
        }
        this.#letzteZeit = Math.max(beginn ?? -Infinity, aus.nachrichten[aus.nachrichten.length - 1].t, amAnfang ? -Infinity : ende);
        this.#halte = [];
    }
}
