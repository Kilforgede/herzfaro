// Gesprochene Ansagen: fertige Tondateien aus app/ton/<sprache>/ (vorab lokal erzeugt, tools/stimme/). Die App lädt zur
// Laufzeit nichts von fremden Adressen und spricht auch ohne Internet, sobald die Dateien einmal geladen waren.
// Abgespielt wird über ein gewöhnliches Ton-Element: Das läuft auch weiter, wenn der Bildschirm dunkel ist.
export class Stimme {
    #ton = null;

    /** Im Tipp des Nutzers aufrufen – erst danach lässt der Browser Ansagen ohne weiteren Tipp zu. */
    oeffne() {
        if (this.#ton || typeof Audio === 'undefined') return;
        this.#ton = new Audio();
        this.#ton.preload = 'auto';
    }

    /** Lädt Ansagen vorab, damit sie später auch ohne Netz da sind (der Offline-Helfer merkt sich, was einmal geladen wurde). */
    ladeVor(schluessel, sprache) {
        if (typeof fetch === 'undefined') return;
        for (const s of schluessel) fetch(`ton/${sprache}/${s}.mp3`).catch(() => {});
    }

    /** Spielt eine Ansage. Gibt zurück, ob sie anlief – sonst nimmt der Aufrufer den Signalton. */
    async sprich(schluessel, sprache) {
        if (!this.#ton) return false;
        try {
            this.#ton.src = `ton/${sprache}/${schluessel}.mp3`;
            await this.#ton.play();
            return true;
        } catch { return false; }
    }

    schweige() { try { this.#ton?.pause(); } catch {} }
}
