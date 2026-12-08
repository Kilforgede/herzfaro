// Ablage der Aufzeichnungen. Zwei Fassungen mit derselben Gestalt:
//   BrowserLager  – IndexedDB im Browser dieses Geräts (der Normalfall). Nichts verlässt das Gerät.
//   SpeicherLager – nur im Arbeitsspeicher: für Tests und als Notbehelf, wenn der Browser keinen Speicher erlaubt
//                   (z. B. privates Fenster). Die Oberfläche sagt dann, dass nichts dauerhaft gesichert wird.
//
// Eine Aufzeichnung besteht aus einem Kopf (Name, Zeiten, Marken, Zusammenfassung) und Stücken mit Rohdaten
// je Art ('puls', 'lage', 'ekg'), fortlaufend nummeriert – so geht bei einem Absturz höchstens das letzte Stück verloren.

export const FORMAT = 1;
const DB_NAME = 'herzspur', DB_VERSION = 1;

const neueKennung = () => (globalThis.crypto?.randomUUID?.() ?? 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

export class SpeicherLager {
    dauerhaft = false;
    #koepfe = new Map(); #stuecke = new Map();

    async oeffne() { return this; }

    async neueAufzeichnung(kopf) {
        const voll = { ...structuredClone(kopf), id: kopf.id ?? neueKennung(), format: FORMAT };
        this.#koepfe.set(voll.id, voll);
        return structuredClone(voll);
    }

    async aendereAufzeichnung(id, teil) {
        const kopf = this.#koepfe.get(id);
        if (!kopf) throw new Error('unbekannte-aufzeichnung');
        Object.assign(kopf, structuredClone(teil));
        return structuredClone(kopf);
    }

    async liesAufzeichnung(id) { const k = this.#koepfe.get(id); return k ? structuredClone(k) : null; }

    async listeAufzeichnungen() { return [...this.#koepfe.values()].sort((a, b) => b.beginn - a.beginn).map((k) => structuredClone(k)); }

    async loescheAufzeichnung(id) {
        this.#koepfe.delete(id);
        for (const schluessel of [...this.#stuecke.keys()]) if (schluessel.startsWith(id + '|')) this.#stuecke.delete(schluessel);
    }

    async loescheStuecke(id, art) { for (const k of [...this.#stuecke.keys()]) if (k.startsWith(`${id}|${art}|`)) this.#stuecke.delete(k); }

    async schreibeStueck(id, art, nr, daten) { this.#stuecke.set(`${id}|${art}|${String(nr).padStart(9, '0')}`, daten); }

    async naechsteNummer(id, art) {
        const anfang = `${id}|${art}|`;
        const nummern = [...this.#stuecke.keys()].filter((k) => k.startsWith(anfang)).map((k) => Number(k.slice(anfang.length)));
        return nummern.length ? Math.max(...nummern) + 1 : 0;
    }

    async liesStuecke(id, art) {
        const anfang = `${id}|${art}|`;
        return [...this.#stuecke.entries()].filter(([k]) => k.startsWith(anfang)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, d]) => d);
    }

    async liesLetztesStueck(id, art) { return (await this.liesStuecke(id, art)).at(-1) ?? null; }
}

const fertig = (anfrage) => new Promise((ok, nein) => { anfrage.onsuccess = () => ok(anfrage.result); anfrage.onerror = () => nein(anfrage.error); });
const abgeschlossen = (vorgang) => new Promise((ok, nein) => { vorgang.oncomplete = () => ok(); vorgang.onerror = () => nein(vorgang.error); vorgang.onabort = () => nein(vorgang.error); });

export class BrowserLager {
    dauerhaft = true;
    neuAngelegt = false;       // true, wenn der Browser die Ablage bei diesem Start erst angelegt hat (erster Start – oder sie war weg)
    #db = null;

    async oeffne(indexedDB = globalThis.indexedDB) {
        if (!indexedDB) throw new Error('kein-speicher');
        const anfrage = indexedDB.open(DB_NAME, DB_VERSION);
        anfrage.onupgradeneeded = (ereignis) => {
            const db = anfrage.result;
            if (ereignis.oldVersion === 0) this.neuAngelegt = true;
            if (!db.objectStoreNames.contains('aufzeichnungen')) db.createObjectStore('aufzeichnungen', { keyPath: 'id' }).createIndex('beginn', 'beginn');
            if (!db.objectStoreNames.contains('stuecke')) db.createObjectStore('stuecke', { keyPath: ['id', 'art', 'nr'] });
        };
        this.#db = await fertig(anfrage);
        this.#db.onversionchange = () => this.#db.close();          // ein anderer Tab bringt eine neuere Fassung mit
        // Den Browser bitten, die Daten nicht von sich aus zu löschen, wenn der Platz knapp wird. Nicht abwarten: Firefox fragt dafür
        // die Person, und bis sie antwortet (oder wenn sie die Frage übersieht), bliebe die Ablage sonst zu – kopflose Browser antworten nie.
        try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch {}
        return this;
    }

    _ablage(namen, schreibend = false) { return this.#db.transaction(namen, schreibend ? 'readwrite' : 'readonly'); }

    async neueAufzeichnung(kopf) {
        const voll = { ...kopf, id: kopf.id ?? neueKennung(), format: FORMAT };
        const v = this._ablage('aufzeichnungen', true);
        v.objectStore('aufzeichnungen').add(voll);
        await abgeschlossen(v);
        return voll;
    }

    async aendereAufzeichnung(id, teil) {
        const v = this._ablage('aufzeichnungen', true), ablage = v.objectStore('aufzeichnungen');
        const kopf = await fertig(ablage.get(id));
        if (!kopf) throw new Error('unbekannte-aufzeichnung');
        Object.assign(kopf, teil);
        ablage.put(kopf);
        await abgeschlossen(v);
        return kopf;
    }

    async liesAufzeichnung(id) { return (await fertig(this._ablage('aufzeichnungen').objectStore('aufzeichnungen').get(id))) ?? null; }

    async listeAufzeichnungen() {
        const alle = await fertig(this._ablage('aufzeichnungen').objectStore('aufzeichnungen').getAll());
        return alle.sort((a, b) => b.beginn - a.beginn);
    }

    async loescheAufzeichnung(id) {
        const v = this._ablage(['aufzeichnungen', 'stuecke'], true);
        v.objectStore('aufzeichnungen').delete(id);
        v.objectStore('stuecke').delete(IDBKeyRange.bound([id], [id, []]));
        await abgeschlossen(v);
    }

    /** Alle Stücke einer Art einer Aufzeichnung (der Kopf bleibt). */
    async loescheStuecke(id, art) {
        const v = this._ablage('stuecke', true);
        v.objectStore('stuecke').delete(IDBKeyRange.bound([id, art, 0], [id, art, Number.MAX_SAFE_INTEGER]));
        await abgeschlossen(v);
    }

    async schreibeStueck(id, art, nr, daten) {
        const v = this._ablage('stuecke', true);
        v.objectStore('stuecke').put({ id, art, nr, daten });
        await abgeschlossen(v);
    }

    /** Nummer für das nächste Stück einer Art: höchste vorhandene + 1 (nur die Schlüssel lesen, nicht die Daten). */
    async naechsteNummer(id, art) {
        const zeiger = await fertig(this._ablage('stuecke').objectStore('stuecke').openKeyCursor(IDBKeyRange.bound([id, art, 0], [id, art, Number.MAX_SAFE_INTEGER]), 'prev'));
        return zeiger ? zeiger.primaryKey[2] + 1 : 0;
    }

    async liesStuecke(id, art) {
        const alle = await fertig(this._ablage('stuecke').objectStore('stuecke').getAll(IDBKeyRange.bound([id, art, 0], [id, art, Number.MAX_SAFE_INTEGER])));
        return alle.map((eintrag) => eintrag.daten);
    }

    /** Nur das jüngste Stück einer Art (oder null) – ohne eine ganze Nacht EKG zu lesen. */
    async liesLetztesStueck(id, art) {
        const zeiger = await fertig(this._ablage('stuecke').objectStore('stuecke').openCursor(IDBKeyRange.bound([id, art, 0], [id, art, Number.MAX_SAFE_INTEGER]), 'prev'));
        return zeiger ? zeiger.value.daten : null;
    }
}

/** Öffnet die Ablage im Browser; geht das nicht, eine flüchtige im Arbeitsspeicher. */
export async function oeffneLager() {
    try { return await new BrowserLager().oeffne(); }
    catch { return new SpeicherLager().oeffne(); }
}
