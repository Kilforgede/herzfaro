// Bildschirm anlassen, solange gemessen wird. Belegt ist die Messung im Browser nur bei wachem Bildschirm
// (wissenschaft.md, Abschnitt 1) – ob sie bei gesperrtem Bildschirm weiterläuft, ist am Gerät noch zu prüfen.
// Der Browser gibt die Sperre frei, sobald die Seite verdeckt ist; beim Zurückkommen wird sie neu angefordert.

export const wachhaltenMoeglich = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

export class Wachhalter {
    #gewuenscht = false; #sperre = null;

    constructor() {
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.#fordere(); });
        }
    }

    setze(gewuenscht) {
        this.#gewuenscht = gewuenscht;
        if (gewuenscht) this.#fordere();
        else { this.#sperre?.release().catch(() => {}); this.#sperre = null; }
    }

    async #fordere() {
        if (!this.#gewuenscht || this.#sperre || !wachhaltenMoeglich()) return;
        try {
            this.#sperre = await navigator.wakeLock.request('screen');
            this.#sperre.addEventListener('release', () => { this.#sperre = null; });
        } catch { this.#sperre = null; }      // z. B. Energiesparmodus: dann eben ohne
    }
}
