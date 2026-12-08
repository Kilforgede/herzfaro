// Brücke zur Android-App (Ordner android/): Dort zeigt eine WebView diese Seite, und die kennt kein Web Bluetooth.
// Die App reicht natives Bluetooth über „HerzfaroAndroid“ herein; hier wird daraus navigator.bluetooth nachgebildet – genau so weit,
// wie geraet/bluetooth.js es braucht (requestDevice, gatt.connect/disconnect, getPrimaryService, getCharacteristic, readValue,
// startNotifications, writeValueWithResponse, die Ereignisse characteristicvaluechanged und gattserverdisconnected).
// Dazu, was eine WebView sonst nicht kann: drucken, Datei speichern, Bildschirm anlassen.
// Im Browser tut diese Datei nichts. Sie muss vor allem anderen geladen werden (erste Zeile in main.js).

const nativ = globalThis.HerzfaroAndroid;
export const inAndroidApp = !!nativ;

// Namen der genormten Dienste und Merkmale (Bluetooth SIG, „Assigned Numbers“), soweit die App sie benutzt.
const KURZ = {
    heart_rate: 0x180d, heart_rate_measurement: 0x2a37, battery_service: 0x180f, battery_level: 0x2a19,
    device_information: 0x180a, manufacturer_name_string: 0x2a29, model_number_string: 0x2a24, firmware_revision_string: 0x2a26,
};

/** Dienst- oder Merkmalsangabe (Name, Kurznummer oder volle UUID) als volle UUID in Kleinbuchstaben. */
export function volleUuid(angabe) {
    const kurz = typeof angabe === 'number' ? angabe : KURZ[angabe];
    if (kurz !== undefined) return `0000${kurz.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
    const text = String(angabe).toLowerCase();
    return /^[0-9a-f]{4}$/.test(text) ? `0000${text}-0000-1000-8000-00805f9b34fb` : text;
}

export function zuBase64(bytes) {
    let roh = '';
    for (let i = 0; i < bytes.length; i += 0x8000) roh += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(roh);
}

export function ausBase64(text) {
    const roh = atob(text ?? '');
    const bytes = new Uint8Array(roh.length);
    for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
    return bytes;
}

const fehler = (name) => (typeof DOMException === 'function' ? new DOMException(name, name) : Object.assign(new Error(name), { name }));

/**
 * Baut navigator.bluetooth über eine Brücke nach. In Tests wird eine Attrappe der Brücke übergeben.
 * @param {{aufruf:(json:string)=>void, verfuegbar?:()=>boolean}} bruecke
 * @returns {{bluetooth:object, empfang:{antwort:Function, ereignis:Function}}}
 */
export function baueBluetooth(bruecke) {
    let naechste = 1;
    const offen = new Map();
    let geraet = null;                         // das eine verbundene Gerät
    let merkmale = new Map();                  // "dienst|merkmal" → Merkmal der laufenden Verbindung
    let alteMerkmale = new Map();              // die Merkmale der vorigen Verbindung (siehe connect)

    const rufe = (art, daten = {}) => new Promise((ok, nein) => {
        const id = naechste++;
        offen.set(id, { ok, nein });
        bruecke.aufruf(JSON.stringify({ id, art, ...daten }));
    });

    class Merkmal extends EventTarget {
        value = null;
        constructor(dienst, uuid) { super(); this.service = dienst; this.uuid = uuid; }
        async readValue() {
            const b64 = await rufe('lies', { dienst: this.service.uuid, merkmal: this.uuid });
            this.value = new DataView(ausBase64(b64).buffer);
            return this.value;
        }
        async startNotifications() { await rufe('melde', { dienst: this.service.uuid, merkmal: this.uuid, an: true }); return this; }
        async stopNotifications() { await rufe('melde', { dienst: this.service.uuid, merkmal: this.uuid, an: false }); return this; }
        async writeValueWithResponse(wert) {
            const bytes = wert instanceof ArrayBuffer ? new Uint8Array(wert) : new Uint8Array(wert.buffer, wert.byteOffset, wert.byteLength);
            await rufe('schreibe', { dienst: this.service.uuid, merkmal: this.uuid, wert: zuBase64(bytes) });
        }
        writeValue(wert) { return this.writeValueWithResponse(wert); }
    }

    class Dienst {
        constructor(device, uuid) { this.device = device; this.uuid = uuid; this.isPrimary = true; }
        async getCharacteristic(angabe) {
            const uuid = volleUuid(angabe), schluessel = this.uuid + '|' + uuid;
            await rufe('hat', { dienst: this.uuid, merkmal: uuid });
            if (!merkmale.has(schluessel)) merkmale.set(schluessel, new Merkmal(this, uuid));
            return merkmale.get(schluessel);
        }
    }

    class Server {
        connected = false;
        constructor(device) { this.device = device; }
        async connect() {
            // Was noch in der App wartet, gehört zur alten Verbindung: Werte weitergeben, eine späte Abriss-Meldung aber verwerfen –
            // sie würde sonst die Merkmale der neuen Verbindung löschen, und deren Werte gingen ins Leere.
            holeAb(bruecke, { ereignis: (e) => { if (e?.art !== 'getrennt') empfang.ereignis(e); } });
            // still: Verbinden von selbst beim Öffnen – ist Bluetooth aus oder fehlt eine Erlaubnis, nicht danach fragen, nur scheitern.
            await rufe('verbinde', { geraet: this.device.id, ...(this.device.still ? { still: true } : {}) });
            // Erst nach gelungenem Verbinden neue Merkmale, wie im Browser. Scheitert es, bleiben die alten: Verbindet die App danach selbst
            // neu, kommen ihre Werte so weiter an. Bis die Seite ihre Merkmale neu angefordert hat, gehen Werte an die bisherigen.
            alteMerkmale = merkmale;
            merkmale = new Map();
            this.connected = true;
            return this;
        }
        disconnect() { rufe('trenne').catch(() => {}); }
        /** Nur die Verbindung trennen, der Mess-Dienst der App bleibt (Stille-Prüfung in geraet/bluetooth.js verbindet gleich neu). */
        trenneNurVerbindung() { rufe('trenne', { dienstBleibt: true }).catch(() => {}); }
        async getPrimaryService(angabe) {
            const uuid = volleUuid(angabe);
            await rufe('hat', { dienst: uuid, merkmal: null });
            return new Dienst(this.device, uuid);
        }
    }

    class Geraet extends EventTarget {
        constructor(id, name) { super(); this.id = id; this.name = name; this.gatt = new Server(this); }
    }

    const bluetooth = {
        async getAvailability() { return bruecke.verfuegbar ? bruecke.verfuegbar() : true; },
        async requestDevice(optionen = {}) {
            const dienste = (optionen.filters ?? []).flatMap((f) => f.services ?? []).map(volleUuid);
            const gewaehlt = await rufe('waehle', { alle: !!optionen.acceptAllDevices, dienste });
            geraet = new Geraet(gewaehlt.id, gewaehlt.name);
            return geraet;
        },
        /** Wie im Browser: schon einmal gewählte Geräte (hier das zuletzt gewählte) – zum Wiederverbinden ohne Liste. */
        async getDevices() {
            const liste = (await rufe('bekannte')) ?? [];
            // Dasselbe Gerät nicht neu anlegen: Sonst gingen Abriss-Meldungen an ein Objekt, an dem niemand mehr horcht.
            return liste.map((g) => (geraet = geraet && geraet.id === g.id ? geraet : new Geraet(g.id, g.name)));
        },
    };

    const empfang = {
        antwort(id, name, ergebnis) {
            const warte = offen.get(id);
            if (!warte) return;
            offen.delete(id);
            if (name) warte.nein(fehler(name)); else warte.ok(ergebnis);
        },
        ereignis(e) {
            if (e?.art === 'wert') {
                const schluessel = e.dienst + '|' + e.merkmal;
                const m = merkmale.get(schluessel) ?? alteMerkmale.get(schluessel);
                if (!m) return;
                m.value = new DataView(ausBase64(e.wert).buffer);
                // ankunft = Uhrzeit am Handy, als die Nachricht ankam (nativ gemessen, auch wenn die Seite gerade eingefroren war)
                m.dispatchEvent(Object.assign(new Event('characteristicvaluechanged'), { ankunft: e.t }));
            } else if (e?.art === 'kopplung' && geraet) {
                geraet.dispatchEvent(Object.assign(new Event('kopplung'), { zustand: e.zustand }));
            } else if (e?.art === 'getrennt' && geraet && (!e.id || e.id === geraet.id)) {
                geraet.gatt.connected = false;
                // Die Merkmale bleiben bis zum nächsten connect(): Die App verbindet bei eingefrorener Seite selbst neu (Funk.java), und
                // was sie danach empfängt, steht in derselben Warteschlange hinter dieser Meldung – es soll nicht verloren gehen.
                geraet.dispatchEvent(new Event('gattserverdisconnected'));
            }
        },
    };
    return { bluetooth, empfang };
}

/**
 * Nur in der App, beim Start: die nächste Portion der Ereignisse, die ein früherer Lauf der App nicht mehr an die Seite geben konnte
 * (App beendet oder Akku leer, während die Seite eingefroren war – MainActivity/WarteDatei). [] = nichts (mehr) da; im Browser immer [].
 */
export function holeGerettete() {
    try { const liste = JSON.parse(nativ?.gerettete?.() ?? '[]'); return Array.isArray(liste) ? liste : []; } catch { return []; }
}

/** Gerettetes ungelesen verwerfen (es lief keine Aufzeichnung) – ältere App-Fassungen ohne diese Funktion: false, dann wird abgeholt. */
export function verwirfGerettete() {
    if (!nativ?.verwirfGerettete) return false;
    try { nativ.verwirfGerettete(); return true; } catch { return false; }
}

/** Alles Gerettete steht in der Ablage – die App darf ihre Dateien löschen (ältere App-Fassungen löschten schon beim Lesen). */
export function geretteteGesichert() {
    try { nativ?.geretteteGesichert?.(); } catch { /* nichts */ }
}

/**
 * Abgeholt ist nicht gesichert: Die App zählt, was die Seite abgeholt hat (gezaehltNativ), und hält es in ihrer Datei bereit, bis die Seite
 * meldet, dass es in der Ablage steht (meldeGesichert) – stürzt die Seite vorher ab, trägt der nächste Start es nach. null = nicht in der App.
 */
export function gezaehltNativ() {
    try { const n = Number(nativ?.gezaehlt?.()); return Number.isFinite(n) ? n : null; } catch { return null; }
}
export function meldeGesichert(stand) {
    if (stand === null || !Number.isFinite(stand)) return;
    try { nativ?.gesichert?.(String(stand)); } catch { /* nichts */ }
}

/** Nur in der App: ist sie von der Akku-Optimierung ausgenommen (null = unbekannt/Browser), und die Systemliste dazu öffnen. */
export const akkuFrei = () => (nativ?.akkuFrei ? nativ.akkuFrei() : null);
export const oeffneAkku = () => nativ?.oeffneAkku?.();
// APK von kilforge.de: ihre Fassung – dann gibt es in „Mehr“ den Knopf „Nach Update suchen“ (ein Verweis auf die Download-Seite,
// den die App im Browser öffnet). F-Droid-Fassung und Browser: leer.
export const updateFassung = () => { try { return nativ?.updateFassung ? String(nativ.updateFassung() || '') : ''; } catch { return ''; } };

/** Speichert eine Datei über die App (die WebView kann keine Downloads). @returns {boolean} true, wenn die App es übernommen hat */
/**
 * Datei über den Speichern-Dialog der Android-App. false = nicht in der App (der Browser lädt herunter); sonst ein Promise: true =
 * geschrieben, false = abgebrochen; scheitert das Schreiben, wird es abgelehnt. Ältere App-Fassungen ohne Rückmeldung: true.
 */
export function speichereNativ(bytes, name, art = 'application/octet-stream') {
    if (nativ?.speichereTeil && nativ.speichereFertig) {
        // In Stücken von 1 MB in eine eigene Zwischendatei (MainActivity.speichereTeil): eine große Sicherung als ein Text sprengte den
        // Arbeitsspeicher der App. Je Speichern eine Nummer – die Rückmeldung kommt über __herzfaroGespeichert.
        const nr = ++speicherNr;
        for (let i = 0; i < bytes.length || i === 0; i += STUECK_BYTES) {
            if (!nativ.speichereTeil(nr, zuBase64(bytes.subarray(i, i + STUECK_BYTES)), i === 0)) return Promise.reject(new Error('speichern'));
        }
        return new Promise((ok, nein) => { wartetGespeichert.set(nr, { ok, nein }); nativ.speichereFertig(nr, name, art); });
    }
    if (!nativ?.speichere) return false;
    nativ.speichere(name, art, zuBase64(bytes));
    return Promise.resolve(true);
}
const STUECK_BYTES = 1 << 20, wartetGespeichert = new Map();
// Nicht bei 0 beginnen: Nach einem Neuaufbau der Seite liefe sonst eine neue Nummer in die Zwischendatei eines noch kopierenden Speicherns.
let speicherNr = Date.now() % 1_000_000_000;
globalThis.__herzfaroGespeichert = (nr, fehler, gespeichert) => {
    const w = wartetGespeichert.get(nr);
    if (!w) return false;                     // niemand wartet (Seite neu aufgebaut) – dann meldet die App selbst
    wartetGespeichert.delete(nr);
    if (fehler) w.nein(new Error(fehler)); else w.ok(gespeichert === true);
    return true;
};

/**
 * Laufen Ereignis-Hörer (addEventListener) gerade? Gerätetest 08.12.2026 (Android 8, WebView 83): Etwa 4–5 Minuten nach dem Ausschalten
 * des Bildschirms friert Android die Seite ein. Code, den die App über evaluateJavascript anstößt, läuft dann zwar weiter – Hörer aber
 * nicht mehr: dispatchEvent kehrt zurück, ohne einen aufzurufen. Holte die Seite in diesem Zustand ab, wäre die Warteschlange der App
 * leer und die Werte gingen ins Leere (am Gerät fehlten so bis zum Einschalten alle Werte). Geprüft wird mit einem eigenen Ereignis.
 */
export function hoererLaufen() {
    if (typeof EventTarget !== 'function' || typeof Event !== 'function') return true;
    const probe = new EventTarget();
    let lief = false;
    probe.addEventListener('probe', () => { lief = true; });
    probe.dispatchEvent(new Event('probe'));
    return lief;
}

/**
 * Holt die Ereignisse ab, die in der App warten (MainActivity.hole: JSON-Liste, danach leer), und gibt sie der Reihe nach weiter.
 * Ist die Seite eingefroren (hoererLaufen), bleibt alles in der App, bis sie wieder läuft – dann kommt es mit Ankunftszeiten nach.
 * runden/danach: höchstens so viele Portionen am Stück; wartet dann noch etwas, kommt der Rest über danach(weiter) – z. B. im nächsten
 * Durchlauf der Seite. Nach einer Nacht mit EKG warten gut 100 000 Ereignisse; am Stück hätte das ältere Handys sekundenlang blockiert.
 * @returns {number} wie viele es waren (in diesem Aufruf)
 */
export function holeAb(bruecke, empfang, { laufen = hoererLaufen, runden = 1000, danach = null, leer = null } = {}) {
    if (!laufen()) return 0;
    let zusammen = 0;
    // Die App gibt höchstens eine Portion je Aufruf heraus (MainActivity.hole) – so lange holen, bis nichts mehr wartet.
    for (let runde = 0; runde < runden; runde++) {
        let liste;
        try { liste = JSON.parse(bruecke.hole?.() ?? '[]'); } catch { return zusammen; }
        if (!Array.isArray(liste) || !liste.length) { leer?.(); return zusammen; }   // nichts wartet mehr
        for (const e of liste) { try { empfang.ereignis(e); } catch { /* ein kaputtes Ereignis hält die übrigen nicht auf */ } }
        zusammen += liste.length;
    }
    if (danach) danach(() => holeAb(bruecke, empfang, { laufen, runden, danach, leer }));
    return zusammen;
}

/**
 * Nach einer Pause der Seite (Bildschirm aus, eingefroren) zuerst sagen, dass nachgeholt wird – Ereignis „herzfaro-aufgewacht“ –
 * und erst nach dem nächsten Bild abholen: Sonst ist die Seite mit dem Stoß beschäftigt, bevor die Ladeansicht zu sehen ist, und
 * wirkt eine Weile wie hängengeblieben (Gerätetest 08.12.2026, Nutzer: „so hängt die app einfach und man weiß nicht was los ist“).
 * Pause = seit dem letzten Aufruf, bei dem die Hörer der Seite liefen: Eingefroren ruft die App die Seite weiter jede Sekunde auf,
 * nur Ereignisse kommen nicht an (hoererLaufen) – am Gerät gemessen 08.12.2026.
 * Nur wenn die Seite beim letzten Lauf versteckt war und jetzt zu sehen ist (sonst war sie nur beschäftigt). Ist sie versteckt, wird
 * gleich abgeholt; das nächste Bild wartet höchstens bildMs (requestAnimationFrame kommt bei versteckter Seite nie). abholen bekommt
 * fertig() mit: ist nichts mehr da, meldet es „herzfaro-nachgeholt“ – die Ladeansicht steht so lange wie das Nachholen (Prüfung 08.12.).
 */
export function aufwachen(abholen, { pauseMs = 15_000, bildMs = 400, jetzt = () => Date.now(), laufen = hoererLaufen,
    sichtbar = () => globalThis.document?.visibilityState !== 'hidden',
    melde = (art) => globalThis.dispatchEvent?.(new Event(art)),
    naechstesBild = (fn) => { let lief = false; const einmal = () => { if (!lief) { lief = true; fn(); } };
        globalThis.requestAnimationFrame?.(() => setTimeout(einmal, 0)); setTimeout(einmal, bildMs); } } = {}) {
    let letzter = jetzt(), warVersteckt = !sichtbar(), wartet = false, holtNach = false;
    const fertig = () => { if (holtNach) { holtNach = false; melde('herzfaro-nachgeholt'); } };
    return () => {
        if (wartet || !laufen()) return 0;
        const t = jetzt(), pause = t - letzter, jetztSichtbar = sichtbar(), vorher = warVersteckt;
        letzter = t; warVersteckt = !jetztSichtbar;
        if (pause < pauseMs || !vorher || !jetztSichtbar) return abholen(fertig);
        wartet = true; holtNach = true;
        melde('herzfaro-aufgewacht');
        naechstesBild(() => { wartet = false; letzter = jetzt(); abholen(fertig); });
        return 0;
    };
}

if (nativ) {
    // Immer ersetzen, auch wenn es schon eins gibt: Ältere WebViews (z. B. 83 auf Android 8) bringen ein eigenes navigator.bluetooth
    // mit, das in einer App nicht funktioniert (requestDevice scheitert mit SecurityError).
    if (nativ.verfuegbar?.()) {
        const { bluetooth, empfang } = baueBluetooth(nativ);
        Object.defineProperty(globalThis.navigator, 'bluetooth', { value: bluetooth, configurable: true });
        // Ereignisse holt die Seite selbst bei der App ab (MainActivity.sende/hole): angestoßen von der App und zur Sicherheit
        // jede Sekunde – nach einer Bildschirm-Pause kommt so alles Gesammelte mit seinen Ankunftszeiten auf einmal.
        // Je Durchlauf höchstens 2 Portionen (4000 Ereignisse, am Zweithandy mit EKG etwa 0,4 s), dann kommt die Anzeige dazwischen.
        const abholen = aufwachen((fertig) => holeAb(nativ, empfang, { runden: 2, danach: (weiter) => setTimeout(weiter, 0), leer: fertig }));
        globalThis.__herzfaroNativ = { ...empfang, abholen };
        if (nativ.hole) setInterval(abholen, 1000);
    }
    globalThis.print = () => nativ.drucke?.(document.title);
    if (!('wakeLock' in globalThis.navigator)) {
        Object.defineProperty(globalThis.navigator, 'wakeLock', { configurable: true, value: {
            async request() {
                nativ.wach(true);
                const sperre = new EventTarget();
                sperre.released = false;
                sperre.release = async () => { if (sperre.released) return; sperre.released = true; nativ.wach(false); sperre.dispatchEvent(new Event('release')); };
                return sperre;
            },
        } });
    }
}
