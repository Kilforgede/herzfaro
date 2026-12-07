// Kleinster Ereignis-Verteiler für die Geräteschicht (kein DOM nötig, damit er auch in Tests läuft).
export class Ereignisse {
    #hoerer = new Map();

    /** Meldet einen Hörer an und gibt eine Funktion zum Abmelden zurück. */
    bei(name, fn) {
        if (!this.#hoerer.has(name)) this.#hoerer.set(name, new Set());
        this.#hoerer.get(name).add(fn);
        return () => this.#hoerer.get(name)?.delete(fn);
    }

    melde(name, daten) {
        for (const fn of [...(this.#hoerer.get(name) ?? [])]) {
            try { fn(daten); } catch (fehler) { console.error('Fehler in Hörer für „' + name + '“:', fehler); }
        }
    }
}

/**
 * Gemeinsame Gestalt aller Datenquellen (Bluetooth-Gurt, Übungs-Sensor, später Datei-Import).
 * Ereignisse:
 *   'zustand'      → 'getrennt' | 'waehle' | 'verbinde' | 'verbunden' | 'unterbrochen'
 *   'messung'      → { t, puls, rr:number[], kontakt }      t = Ankunftszeit in ms seit 1970; rr in 1/1024 s, ältester zuerst
 *   'ekg'          → { t, werte:Int32Array, schrittMs, luecke }   t = Zeit des ersten Werts; Mikrovolt
 *   'lage'         → { t, werte:Int32Array, schrittMs, luecke }   x,y,z hintereinander in Tausendstel g
 *   'akku'         → Prozent
 *   'faehigkeiten' → { rr, ekg, lage }   rr: true | false | null (noch unbekannt); ekg/lage: 'nein' | 'moeglich' | 'laeuft' | 'gesperrt'
 *   'hinweis'      → { art, text? }      technische Meldung, nie eine Deutung (AGENTS.md)
 */
export class Quelle extends Ereignisse {
    zustand = 'getrennt';
    faehigkeiten = { rr: null, ekg: 'nein', lage: 'nein' };
    geraet = { name: '', hersteller: '', modell: '', firmware: '' };
    akku = null;

    setzeZustand(zustand) {
        if (zustand === this.zustand) return;
        this.zustand = zustand;
        this.melde('zustand', zustand);
    }

    setzeFaehigkeiten(teil) {
        const neu = { ...this.faehigkeiten, ...teil };
        if (JSON.stringify(neu) === JSON.stringify(this.faehigkeiten)) return;
        this.faehigkeiten = neu;
        this.melde('faehigkeiten', neu);
    }
}
