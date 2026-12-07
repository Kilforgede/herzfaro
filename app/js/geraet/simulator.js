// Übungs-Sensor: liefert künstliche Herzschläge in derselben Gestalt wie ein Bluetooth-Gurt.
// Damit lässt sich die App ausprobieren, wenn kein Gurt da ist oder der Browser kein Bluetooth kann – und beim Entwickeln
// ohne echte Gesundheitsdaten. In der Oberfläche ist er immer deutlich als Übung gekennzeichnet.
import { Quelle } from './ereignisse.js';
import { erzeugeSchlaege, lageBei, schwerkraftFuer, zufallsGenerator, ekgWert, STANDARD_ABLAUF } from '../kern/simulation.js';
import { msZuRr } from '../kern/hr-messung.js';

const LAGE_RATE = 25, EKG_RATE = 130, EKG_BLOCK = 73;

export class UebungsSensor extends Quelle {
    art = 'uebung';
    #optionen; #jetzt; #takt = null; #schlaege = null; #naechster = null; #beginn = 0; #lageAn = false; #ekgAn = false; #ekgBis = 0; #schlagZeiten = []; #zufall;

    /** @param {{ablauf?:Array, saat?:number, ruhepuls?:number, anstieg?:number, jetzt?:()=>number, taktMs?:number}} [optionen] */
    constructor(optionen = {}) {
        super();
        this.#optionen = { ablauf: STANDARD_ABLAUF, saat: 7, taktMs: 1000, ...optionen };
        this.#jetzt = optionen.jetzt ?? (() => Date.now());
        this.#zufall = zufallsGenerator(this.#optionen.saat + 1000);
    }

    async verbinden() {
        this.setzeZustand('verbinde');
        this.geraet = { name: 'Übungs-Sensor', hersteller: '', modell: '', firmware: '' };
        this.akku = 100;
        this.#schlaege = erzeugeSchlaege(this.#optionen);
        this.#naechster = this.#schlaege.next().value;
        this.#beginn = this.#jetzt();
        this.setzeFaehigkeiten({ rr: true, ekg: 'moeglich', lage: 'moeglich' });
        this.setzeZustand('verbunden');
        this.melde('akku', this.akku);
        if (this.#optionen.taktMs > 0) this.#takt = setInterval(() => this.schritt(), this.#optionen.taktMs);
    }

    async trennen() {
        clearInterval(this.#takt); this.#takt = null;
        this.#lageAn = false; this.#ekgAn = false;
        this.setzeFaehigkeiten({ lage: 'moeglich', ekg: 'moeglich' });
        this.setzeZustand('getrennt');
    }

    async starteEkg() { if (this.zustand !== 'verbunden') return false; this.#ekgAn = true; this.#ekgBis = this.#jetzt() - this.#beginn; this.setzeFaehigkeiten({ ekg: 'laeuft' }); return true; }
    async stoppeEkg() { this.#ekgAn = false; this.setzeFaehigkeiten({ ekg: 'moeglich' }); }
    async starteLage() { if (this.zustand !== 'verbunden') return false; this.#lageAn = true; this.setzeFaehigkeiten({ lage: 'laeuft' }); return true; }
    async stoppeLage() { this.#lageAn = false; this.setzeFaehigkeiten({ lage: 'moeglich' }); }
    stoppeStroemeSofort() {}

    /** Ein Takt: alle Schläge melden, die seit dem letzten Takt gefallen sind (wie die Nachricht eines Gurts, etwa jede Sekunde). */
    schritt() {
        if (this.zustand !== 'verbunden') return;
        const t = this.#jetzt();
        const vergangen = t - this.#beginn;
        const rr = [];
        let letzter = null;
        while (this.#naechster.tMs <= vergangen) {
            rr.push(msZuRr(this.#naechster.rrMs));
            letzter = this.#naechster;
            this.#schlagZeiten.push(letzter.tMs);
            this.#naechster = this.#schlaege.next().value;
        }
        // Puls wie ein Gurt ihn meldet: geglättet aus den letzten Schlägen
        if (letzter) this.#puls = this.#puls ? this.#puls * 0.7 + (60000 / letzter.rrMs) * 0.3 : 60000 / letzter.rrMs;
        if (this.#puls) this.melde('messung', { t, puls: Math.round(this.#puls), rr, kontakt: null });

        if (this.#lageAn) {
            const anzahl = Math.max(1, Math.round((this.#optionen.taktMs || 1000) * LAGE_RATE / 1000));
            const werte = new Int32Array(anzahl * 3);
            const lage = lageBei(this.#optionen.ablauf, vergangen / 1000);
            for (let i = 0; i < anzahl; i++) werte.set(schwerkraftFuer(lage, this.#zufall), i * 3);
            this.melde('lage', { t: t - (anzahl - 1) * (1000 / LAGE_RATE), werte, schrittMs: 1000 / LAGE_RATE, luecke: false });
        }
        if (this.#ekgAn) this._meldeEkg(vergangen);
    }

    // Künstliches EKG seit dem letzten Takt, in Blöcken wie vom Gurt (73 Werte bei 130 je Sekunde).
    _meldeEkg(vergangen) {
        const schritt = 1000 / EKG_RATE;
        while (this.#schlagZeiten.length && this.#schlagZeiten[0] < this.#ekgBis - 1000) this.#schlagZeiten.shift();
        const schlaege = [...this.#schlagZeiten, this.#naechster.tMs];
        if (vergangen - this.#ekgBis > 5000) this.#ekgBis = vergangen - 5000;          // nach einer langen Pause nichts nachliefern
        while (this.#ekgBis + EKG_BLOCK * schritt <= vergangen) {
            const werte = new Int32Array(EKG_BLOCK);
            for (let i = 0; i < EKG_BLOCK; i++) werte[i] = ekgWert(this.#ekgBis + i * schritt, schlaege, this.#zufall);
            this.melde('ekg', { t: this.#beginn + this.#ekgBis, werte, schrittMs: schritt, luecke: false });
            this.#ekgBis += EKG_BLOCK * schritt;
        }
    }

    #puls = 0;
}
