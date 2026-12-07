// Weitermessen bei ausgeschaltetem Bildschirm – ein Versuch. Das Handy friert Webseiten ein, sobald der Bildschirm aus ist;
// Seiten, die Ton abspielen, lässt es weiterlaufen. Solange gemessen wird, spielt die App deshalb eine praktisch unhörbare
// Tondatei in Schleife (app/ton/stille.wav). Ob das auf einem bestimmten Handy trägt, zeigt nur der Versuch – am Gerät des
// Nutzers noch zu prüfen (Plan). In der Mitteilungsleiste des Handys erscheint dabei eine Wiedergabe „<Name> misst“.
import { t, APP_NAME } from '../texte/index.js';

export class Hintergrundton {
    #gewuenscht = false; #ton = null; #wartetAufTipp = false;

    setze(gewuenscht) {
        if (gewuenscht === this.#gewuenscht) return;
        this.#gewuenscht = gewuenscht;
        if (gewuenscht) this._spiele();
        else { this.#ton?.pause(); }
    }

    get laeuft() { return !!this.#ton && !this.#ton.paused; }

    _spiele() {
        if (typeof Audio === 'undefined') return;
        if (!this.#ton) {
            this.#ton = new Audio('ton/stille.wav');
            this.#ton.loop = true;
            // Hält das Handy die Wiedergabe an (Anruf, anderer Ton), danach von selbst weiterspielen.
            this.#ton.addEventListener('pause', () => { if (this.#gewuenscht) setTimeout(() => this.#gewuenscht && this._spiele(), 3000); });
        }
        try {
            if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t('hintergrund.wiedergabe'), artist: APP_NAME });
        } catch {}
        this.#ton.play().catch(() => {
            // Ohne Tipp darf der Browser keinen Ton beginnen: beim nächsten Tipp noch einmal.
            if (this.#wartetAufTipp) return;
            this.#wartetAufTipp = true;
            addEventListener('pointerdown', () => { this.#wartetAufTipp = false; if (this.#gewuenscht) this._spiele(); }, { once: true });
        });
    }
}
