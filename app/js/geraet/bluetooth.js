// Bluetooth-Gurt über die Browser-Schnittstelle Web Bluetooth.
// Grundlage ist der genormte Herzfrequenz-Dienst (jeder Gurt). EKG und Lage des Polar H10 sind ein Zusatz, der erst auf Wunsch
// angefasst wird: Seit der H10-Firmware vom November 2026 kann der Zugriff darauf die Verbindung kosten („sicherer Modus“) –
// dann läuft die Aufzeichnung mit Puls und Schlagabständen weiter (wissenschaft.md, Abschnitt 1 und Prüfliste Punkt 2).
import { Quelle } from './ereignisse.js';
import { leseHerzfrequenzMessung } from '../kern/hr-messung.js';
import { Zeitordner } from '../kern/nachordnen.js';

const NACHHOLEN_AB = 5;        // ab so vielen gestauten Nachrichten zeigt die Oberfläche, dass nachgeholt wird
import {
    PMD_DIENST, PMD_STEUERUNG, PMD_DATEN, MESSART, EKG_RATE,
    leseFaehigkeiten, befehlStartEkg, befehlStartLage, befehlStopp, leseSteuerAntwort, leseDatenblock, verteileZeiten,
} from '../kern/pmd.js';

export const bluetoothVorhanden = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

const WARTE_STUFEN_S = [1, 2, 4, 8, 15, 30];   // Abstände der Wiederverbindungs-Versuche; die letzte Stufe wiederholt sich
const OHNE_RR_NACH_NACHRICHTEN = 12;           // so viele Nachrichten mit Puls, aber ohne Schlagabstände → der Gurt liefert keine
const PMD_ANTWORT_FRIST_MS = 5000;
// Stille: Der genormte Puls-Dienst sendet etwa einmal je Sekunde. Kommt so lange nichts, obwohl die Verbindung als offen gilt, ist sie
// in Wahrheit weg (Gerätetest 07.12.2026: Android meldete den Abriss erst nach 2 Minuten, die Seite zeigte weiter „verbunden“).
const STILLE_MS = 30_000;
const ANDERSWO_MS = 8_000;          // so lange auf den ersten Block warten, wenn der Gurt „läuft schon“ antwortet
const STILLE_PRUEFEN_MS = 5_000;
const PMD_ABBRUCH_FENSTER_MS = 3000;           // reißt die Verbindung so kurz nach einem GESCHEITERTEN Zusatz-Zugriff ab, gilt der Zusatz als gesperrt

// Fehler, die „der Gurt lässt mich nicht“ bedeuten (im Unterschied zu „hat gerade nicht geklappt“).
const istSperrFehler = (fehler) => /^(SecurityError|NotAllowedError)$/.test(fehler?.name ?? '') || /authenti|encrypt|insufficient|not permitted|security/i.test(String(fehler?.message ?? ''));

const text = (dv) => new TextDecoder().decode(dv).replace(/\0+$/, '').trim();

export class BluetoothGurt extends Quelle {
    art = 'bluetooth';
    #bt; #jetzt; #warte; #bekannt = null;
    #ordner = new Zeitordner(); #ordnerUhr = null; #holtNach = false; #alle = false;
    #geraet = null; #server = null;
    #gewolltGetrennt = false; #aufbauLauf = null; #wiederLaeuft = false; #versuch = 0;
    #nachrichtenOhneRr = 0;
    #pmd = null;                       // { steuerung, daten, wartende:Map }
    #pmdUnterwegs = 0;                 // Zusatz-Zugriffe, die gerade laufen
    #pmdFehlerUm = -Infinity;          // Zeitpunkt des letzten gescheiterten Zusatz-Zugriffs
    #reihe = Promise.resolve();        // Zusatz-Zugriffe laufen streng nacheinander: Android verträgt nur einen Bluetooth-Zugriff zugleich
    #hoererSteuerung = (e) => this._beiSteuerAntwort(e.target.value);
    #hoererDaten = (e) => this._beiDatenblock(e.target.value, e.ankunft);
    // Feste Hörer: Chrome gibt nach einem neuen Versuch dieselben Merkmal-Objekte zurück – mit festen Funktionen bleibt es bei einem Hörer
    // (addEventListener übergeht dieselbe Funktion), sonst käme jede Nachricht doppelt an.
    #hoererMessung = (e) => this._beiMessung(e.target.value, e.ankunft);
    #hoererAkku = (e) => { this.akku = e.target.value.getUint8(0); this.melde('akku', this.akku); };
    #strom = { [MESSART.EKG]: null, [MESSART.LAGE]: null };   // je Messart: { rate, vorigerNs, versatzNs } solange der Strom läuft
    #gewuenscht = { ekg: false, lage: 0 };                     // was nach einem Wiederverbinden wieder gestartet werden soll
    #letzteNachricht = 0; #geprueftUm = 0; #waechter = null; #abrissSelbst = false;

    /** @param {{bluetooth?:object, jetzt?:()=>number, warte?:(ms:number)=>Promise<void>}} [optionen] zum Einhängen von Attrappen in Tests */
    /** alle = true zeigt in der Auswahl jedes Bluetooth-Gerät in der Nähe – für Geräte, die ihren Puls-Dienst nicht ankündigen. */
    /** bekannt = ein schon erlaubtes Gerät (navigator.bluetooth.getDevices()) – dann ohne Auswahlliste verbinden. */
    constructor({ bluetooth, jetzt = () => Date.now(), warte = (ms) => new Promise((ok) => setTimeout(ok, ms)), alle = false, bekannt = null } = {}) {
        super();
        this.#bekannt = bekannt;
        this.#alle = alle;
        this.#bt = bluetooth ?? (typeof navigator !== 'undefined' ? navigator.bluetooth : undefined);
        this.#jetzt = jetzt;
        this.#warte = warte;
    }

    /** Öffnet die Geräteliste des Browsers (braucht einen Tipp des Nutzers) und verbindet. */
    async verbinden() {
        if (!this.#bt) throw new Error('kein-bluetooth');
        this.#gewolltGetrennt = false;
        this.setzeZustand('waehle');
        try {
            this.#geraet = this.#bekannt ?? await this.#bt.requestDevice(this.#alle
                ? { acceptAllDevices: true, optionalServices: ['heart_rate', 'battery_service', 'device_information', PMD_DIENST] }
                : { filters: [{ services: ['heart_rate'] }], optionalServices: ['battery_service', 'device_information', PMD_DIENST] });
        } catch (fehler) {
            this.setzeZustand('getrennt');
            throw fehler;                // „NotFoundError“ = Nutzer hat die Liste geschlossen
        }
        this.geraet = { name: this.#geraet.name ?? '', hersteller: '', modell: '', firmware: '' };
        this.#geraet.addEventListener('gattserverdisconnected', () => {
            // Hat die Stille-Prüfung den Abriss schon behandelt, ist die späte Meldung des Browsers dazu nur ein Nachzügler.
            if (this.#abrissSelbst) { this.#abrissSelbst = false; return; }
            this._beiAbriss();
        });
        // Nur in der Android-App: Android fragt nach einer Kopplung (der Gurt verlangt sie für EKG und Lage) – sagen, was zu tun ist.
        this.#geraet.addEventListener('kopplung', (e) => this.melde('hinweis', { art: 'kopplung-' + e.zustand }));
        this.#versuch = 0;
        await this._aufbauen();
    }

    async trennen() {
        this.#gewolltGetrennt = true;
        this.#gewuenscht = { ekg: false, lage: 0 };
        this._waechterAus();
        await this._stoppeStroeme();
        try { this.#geraet?.gatt?.disconnect(); } catch {}
        this.#server = null; this.#pmd = null;
        this.setzeZustand('getrennt');
    }

    /** EKG-Rohsignal anfordern (nur Geräte mit Polars Zusatzdienst). Ergebnis steht in faehigkeiten.ekg. */
    async starteEkg() {
        this.#gewuenscht.ekg = true;
        return this._starteStrom(MESSART.EKG, befehlStartEkg(), EKG_RATE, 'ekg');
    }

    async stoppeEkg() {
        this.#gewuenscht.ekg = false;
        return this._stoppeStrom(MESSART.EKG, 'ekg');
    }

    /** Beschleunigung anfordern (für die Lage: 25 Hz genügen). */
    async starteLage(rate = 25) {
        this.#gewuenscht.lage = rate;
        return this._starteStrom(MESSART.LAGE, befehlStartLage(rate, 2), rate, 'lage');
    }

    async stoppeLage() {
        this.#gewuenscht.lage = 0;
        return this._stoppeStrom(MESSART.LAGE, 'lage');
    }

    /** Ein als gesperrt eingestufter Zusatz darf auf Wunsch des Nutzers noch einmal versucht werden. */
    gibZusatzFrei() {
        if (!this.#pmd) return;
        const frei = (wert) => (wert === 'gesperrt' ? 'moeglich' : wert);
        this.setzeFaehigkeiten({ ekg: frei(this.faehigkeiten.ekg), lage: frei(this.faehigkeiten.lage) });
    }

    // Hängt eine Aufgabe hinten an die Reihe der Zusatz-Zugriffe; ein Fehler der einen hält die nächste nicht auf.
    _nacheinander(aufgabe) {
        const lauf = this.#reihe.then(aufgabe, aufgabe);
        this.#reihe = lauf.catch(() => {});
        return lauf;
    }

    // ───────────────────────── Verbindung ─────────────────────────

    // Läuft schon ein Aufbau, warten alle weiteren Aufrufe auf ihn (statt still „geschafft“ zu melden).
    _aufbauen() {
        if (!this.#aufbauLauf) this.#aufbauLauf = this._aufbauenEinmal().finally(() => { this.#aufbauLauf = null; });
        return this.#aufbauLauf;
    }

    async _aufbauenEinmal() {
        this.setzeZustand(this.#versuch ? 'unterbrochen' : 'verbinde');
        {
            const server = await this.#geraet.gatt.connect();
            this.#server = server;

            let dienst;
            try { dienst = await server.getPrimaryService('heart_rate'); }
            catch (fehler) {
                // Das Gerät bietet den genormten Puls-Dienst nicht an (bei „alle Geräte“ möglich): kein Verbindungsfehler, sondern das falsche Gerät.
                if (fehler?.name !== 'NotFoundError') throw fehler;
                this.#gewolltGetrennt = true;
                try { server.disconnect(); } catch {}
                this.setzeZustand('getrennt');
                throw Object.assign(new Error('kein-puls'), { name: 'KeinPuls' });
            }
            const messung = await dienst.getCharacteristic('heart_rate_measurement');
            // Was noch zurückgehalten wird (nachgeliefert vor dem Neuverbinden), erst weitergeben – sonst ginge es beim Zurücksetzen verloren.
            clearTimeout(this.#ordnerUhr);
            this._gibWeiter(this.#ordner.leere());
            this.#ordner.setzeZurueck();                 // nach (Wieder-)Verbinden beginnt die Zählung neu
            // ankunft: Zeitpunkt, zu dem die Nachricht am Gerät ankam, wenn die Umgebung ihn kennt (Android-App, geraet/android-bruecke.js) –
            // dann stimmt die Zeit auch, wenn die Seite kurz eingefroren war. Im Browser fehlt er; dann gilt die eigene Uhr.
            messung.addEventListener('characteristicvaluechanged', this.#hoererMessung);
            await messung.startNotifications();

            // Alles Weitere ist Beiwerk: fehlt es, läuft die Messung trotzdem.
            await this._leseAkku(server).catch(() => {});
            await this._leseGeraeteangaben(server).catch(() => {});
            await this._sucheZusatz(server).catch(() => {});

            this.#versuch = 0;
            this.#nachrichtenOhneRr = 0;
            this.#abrissSelbst = false;
            this.setzeZustand('verbunden');
            this._waechterAn();

            // Was vor einem Abriss lief, wird wieder angefordert – nacheinander (die Reihe sorgt dafür).
            if (this.#gewuenscht.ekg && this.faehigkeiten.ekg === 'moeglich') this.starteEkg().catch(() => {});
            if (this.#gewuenscht.lage && this.faehigkeiten.lage === 'moeglich') this.starteLage(this.#gewuenscht.lage).catch(() => {});
        }
    }

    async _leseAkku(server) {
        const dienst = await server.getPrimaryService('battery_service');
        const stand = await dienst.getCharacteristic('battery_level');
        this.#hoererAkku({ target: { value: await stand.readValue() } });
        stand.addEventListener('characteristicvaluechanged', this.#hoererAkku);
        await stand.startNotifications().catch(() => {});
    }

    async _leseGeraeteangaben(server) {
        const dienst = await server.getPrimaryService('device_information');
        const lies = async (merkmal) => { try { return text(await (await dienst.getCharacteristic(merkmal)).readValue()); } catch { return ''; } };
        this.geraet = {
            ...this.geraet,
            hersteller: await lies('manufacturer_name_string'),
            modell: await lies('model_number_string'),
            firmware: await lies('firmware_revision_string'),
        };
        this.melde('geraet', this.geraet);
    }

    // Nur nachsehen, ob es den Zusatzdienst gibt – noch nichts Geschütztes lesen.
    async _sucheZusatz(server) {
        this.#pmd = null;
        let dienst;
        try { dienst = await server.getPrimaryService(PMD_DIENST); }
        catch { this.setzeFaehigkeiten({ ekg: 'nein', lage: 'nein' }); return; }
        this.#pmd = { dienst, steuerung: null, daten: null, wartende: new Map() };
        const gesperrt = (wert) => (wert === 'gesperrt' ? 'gesperrt' : 'moeglich');
        this.setzeFaehigkeiten({ ekg: gesperrt(this.faehigkeiten.ekg), lage: gesperrt(this.faehigkeiten.lage) });
    }

    _waechterAn() {
        this.#letzteNachricht = this.#geprueftUm = this.#jetzt();
        if (this.#waechter === null) {
            this.#waechter = setInterval(() => this._pruefeStille(), STILLE_PRUEFEN_MS);
            this.#waechter?.unref?.();               // in Node (Tests) hält die Prüfung das Programm nicht am Leben
        }
    }

    _waechterAus() { clearInterval(this.#waechter); this.#waechter = null; }

    /** Kommt bei offener Verbindung zu lange nichts, gilt sie als abgerissen: Hinweis und Wiederverbinden wie bei jedem Abriss. */
    _pruefeStille() {
        const jetzt = this.#jetzt();
        // War die Seite selbst angehalten (Bildschirm aus, Browser im Hintergrund), zählt die Pause nicht: Erst neu messen –
        // gestaute Nachrichten kommen in diesem Fall gleich hinterher.
        if (jetzt - this.#geprueftUm > 3 * STILLE_PRUEFEN_MS) this.#letzteNachricht = jetzt;
        this.#geprueftUm = jetzt;
        if (this.zustand !== 'verbunden' || jetzt - this.#letzteNachricht < STILLE_MS) return;
        this.#abrissSelbst = true;
        // In der Android-App nur die Verbindung trennen – der Mess-Dienst muss bleiben, damit das Neuverbinden bei Bildschirm aus klappt.
        const gatt = this.#geraet?.gatt;
        try { if (gatt?.trenneNurVerbindung) gatt.trenneNurVerbindung(); else gatt?.disconnect(); } catch {}
        this._beiAbriss();
    }

    _beiAbriss() {
        this._waechterAus();
        // Legt der Gurt mitten in einem Zusatz-Zugriff oder gleich nach einem gescheiterten auf, lässt er ihn nicht zu („sicherer Modus“).
        // Ein Abriss nach gelungenen Zugriffen ist ein gewöhnlicher Abriss.
        const zusatzSchuld = this.#pmdUnterwegs > 0 || this.#jetzt() - this.#pmdFehlerUm < PMD_ABBRUCH_FENSTER_MS;
        this.#pmdFehlerUm = -Infinity;
        this.#server = null; this.#pmd = null;
        this.#strom[MESSART.EKG] = null; this.#strom[MESSART.LAGE] = null;
        // Was nach einer Bildschirm-Pause noch zurückgehalten ist, stammt bei einem Abriss vom Anfang der Pause (kern/nachordnen.js).
        clearTimeout(this.#ordnerUhr);
        this._gibWeiter(this.#ordner.leere({ amAnfang: true }));
        if (zusatzSchuld) {
            // Der Gurt hat nach dem Zugriff auf EKG/Lage aufgelegt: Zusatz nicht mehr anfassen, mit Puls und Schlagabständen weiter.
            this.#gewuenscht = { ekg: false, lage: 0 };
            const schonGemeldet = this.faehigkeiten.ekg === 'gesperrt' || this.faehigkeiten.lage === 'gesperrt';
            this.setzeFaehigkeiten({ ekg: 'gesperrt', lage: 'gesperrt' });
            if (!schonGemeldet) this.melde('hinweis', { art: 'zusatz-gesperrt' });
        } else {
            for (const name of ['ekg', 'lage']) if (this.faehigkeiten[name] === 'laeuft') this.setzeFaehigkeiten({ [name]: 'moeglich' });
        }
        if (this.#gewolltGetrennt) { this.setzeZustand('getrennt'); return; }
        const schonWeg = this.zustand === 'unterbrochen';            // Abriss mitten in einem Wiederverbinden: kein zweiter Hinweis
        this.setzeZustand('unterbrochen');
        if (!schonWeg) this.melde('hinweis', { art: 'verbindung-verloren' });
        this._wiederVerbinden();
    }

    // Innerhalb derselben Sitzung darf ohne neuen Tipp wieder verbunden werden; nach einem Neuladen der Seite nicht.
    async _wiederVerbinden() {
        if (this.#wiederLaeuft) return;                 // höchstens eine Schleife – ein Abriss mitten im Versuch startet keine zweite
        this.#wiederLaeuft = true;
        try { await this._wiederSchleife(); } finally { this.#wiederLaeuft = false; }
    }

    async _wiederSchleife() {
        while (!this.#gewolltGetrennt && this.zustand === 'unterbrochen') {
            const stufe = WARTE_STUFEN_S[Math.min(this.#versuch, WARTE_STUFEN_S.length - 1)];
            this.#versuch++;
            await this.#warte(stufe * 1000);
            if (this.#gewolltGetrennt || this.zustand !== 'unterbrochen') return;
            try {
                await this._aufbauen();
                this.melde('hinweis', { art: 'verbindung-wieder-da' });
                return;
            } catch { /* nächster Versuch */ }
        }
    }

    // ───────────────────────── Puls und Schlagabstände ─────────────────────────

    _beiMessung(dv, ankunft) {
        this.#letzteNachricht = this.#jetzt();
        const m = leseHerzfrequenzMessung(dv);
        if (!m) return;
        if (m.rr.length) {
            this.#nachrichtenOhneRr = 0;
            this.setzeFaehigkeiten({ rr: true });
        } else if (m.puls > 0 && this.faehigkeiten.rr !== true && ++this.#nachrichtenOhneRr >= OHNE_RR_NACH_NACHRICHTEN) {
            this.setzeFaehigkeiten({ rr: false });
        }
        // Nachgelieferte Nachrichten (Bildschirm war aus) bekommen ihre richtige Zeit – kern/nachordnen.js.
        this._gibWeiter(this.#ordner.nimm({ puls: m.puls, rr: m.rr, kontakt: m.kontakt }, Number.isFinite(ankunft) ? ankunft : this.#jetzt()));
        clearTimeout(this.#ordnerUhr);
        if (this.#ordner.haelt) this.#ordnerUhr = setTimeout(() => this._gibWeiter(this.#ordner.leere()), this.#ordner.abschlussMs);
        // Solange ein Stoß einläuft, erfährt die Oberfläche, wie viel schon da ist (alle 20 Nachrichten) – sie zeigt „holt Messwerte nach“.
        const n = this.#ordner.haeltAnzahl;
        if (n >= NACHHOLEN_AB && (n === NACHHOLEN_AB || n % 20 === 0)) { this.#holtNach = true; this.melde('nachholen', { anzahl: n }); }
    }

    /** Gibt zurückgehaltene (nachgelieferte) Nachrichten sofort frei – vor dem Beenden einer Aufzeichnung, damit nichts fehlt. */
    gibNachgeholtesFrei() { clearTimeout(this.#ordnerUhr); this._gibWeiter(this.#ordner.leere()); }

    _gibWeiter({ nachrichten, nachgeliefert }) {
        for (const nachricht of nachrichten) this.melde('messung', nachricht);
        if (nachgeliefert) this.melde('nachgeliefert', nachgeliefert);
        if (this.#holtNach && !this.#ordner.haelt) { this.#holtNach = false; this.melde('nachholen', null); }
    }

    // ───────────────────────── Zusatz: EKG und Lage ─────────────────────────

    async _oeffneZusatz() {
        const pmd = this.#pmd;
        if (!pmd) throw new Error('kein-zusatz');
        if (pmd.steuerung) return pmd;
        const steuerung = await pmd.dienst.getCharacteristic(PMD_STEUERUNG);
        const daten = await pmd.dienst.getCharacteristic(PMD_DATEN);
        // Dieselben Hörer bei jedem Versuch: ein zweiter Anlauf darf Datenblöcke nicht doppelt melden.
        steuerung.addEventListener('characteristicvaluechanged', this.#hoererSteuerung);
        await steuerung.startNotifications();
        const kann = leseFaehigkeiten(await steuerung.readValue());
        daten.addEventListener('characteristicvaluechanged', this.#hoererDaten);
        await daten.startNotifications();
        pmd.steuerung = steuerung; pmd.daten = daten;
        this.setzeFaehigkeiten({
            ekg: kann.ekg ? this.faehigkeiten.ekg : 'nein',
            lage: kann.lage ? this.faehigkeiten.lage : 'nein',
        });
        return pmd;
    }

    async _sende(pmd, messart, befehl) {
        const schluessel = befehl[0] + ':' + messart;
        let frist;
        const antwort = new Promise((ok, nein) => {
            frist = setTimeout(() => nein(new Error('keine-antwort')), PMD_ANTWORT_FRIST_MS);
            pmd.wartende.set(schluessel, ok);
        });
        antwort.catch(() => {});       // falls schon das Schreiben scheitert, wartet niemand mehr auf die Antwort
        try {
            await pmd.steuerung.writeValueWithResponse(befehl);
            return await antwort;
        } finally {
            clearTimeout(frist);
            pmd.wartende.delete(schluessel);
        }
    }

    _beiSteuerAntwort(dv) {
        const a = leseSteuerAntwort(dv);
        if (!a) return;
        if (!a.istAntwort) {
            if (a.vomGeraetGestoppt) this.melde('hinweis', { art: 'zusatz-vom-geraet-gestoppt' });
            return;
        }
        const schluessel = a.befehl + ':' + a.messart;
        const fertig = this.#pmd?.wartende.get(schluessel);
        if (fertig) { this.#pmd.wartende.delete(schluessel); fertig(a); }
    }

    _starteStrom(messart, befehl, rate, name) { return this._nacheinander(() => this._starteStromJetzt(messart, befehl, rate, name)); }

    async _starteStromJetzt(messart, befehl, rate, name) {
        if (this.faehigkeiten[name] === 'gesperrt' || this.faehigkeiten[name] === 'nein') return false;
        if (!this.#server || !this.#pmd) return false;          // gerade nicht verbunden: nach dem Wiederverbinden wird neu angefordert
        this.#pmdUnterwegs++;
        try {
            const pmd = await this._oeffneZusatz();
            if (this.faehigkeiten[name] === 'nein') return false;
            const antwort = await this._sende(pmd, messart, befehl);
            // Status 6 = läuft schon (z. B. nach kurzem Abriss): gilt als gestartet.
            if (!antwort.ok && antwort.status !== 6) {
                this.melde('hinweis', { art: 'zusatz-abgelehnt', text: antwort.statusText });
                return false;
            }
            const strom = { rate, vorigerNs: null, versatzNs: null };
            this.#strom[messart] = strom;
            this.setzeFaehigkeiten({ [name]: 'laeuft' });
            // „Läuft schon“ kann auch heißen: Der Strom gehört einer anderen Verbindung (zweites Handy, andere App). Der H10 schickt
            // die Daten dann nur dorthin (am Gerät beobachtet 07.12.2026). Kommt nichts, nicht weiter „läuft“ zeigen, sondern es sagen.
            if (!antwort.ok) this._pruefeAnderswo(messart, name, strom);
            return true;
        } catch (fehler) {
            // Die Grundmessung bleibt in jedem Fall unberührt. Nicht von selbst noch einmal versuchen – sonst droht eine Schleife.
            this.#pmdFehlerUm = this.#jetzt();
            this.#gewuenscht[name] = name === 'ekg' ? false : 0;
            if (!this.#server) return false;                    // Verbindung ist weg: _beiAbriss hat schon eingestuft und gemeldet
            const grund = String(fehler?.name && fehler.name !== 'Error' ? fehler.name : fehler?.message || fehler);
            if (istSperrFehler(fehler)) {
                const schonGemeldet = this.faehigkeiten.ekg === 'gesperrt' || this.faehigkeiten.lage === 'gesperrt';
                this.setzeFaehigkeiten({ ekg: 'gesperrt', lage: 'gesperrt' });
                if (!schonGemeldet) this.melde('hinweis', { art: 'zusatz-gesperrt', text: grund });
            } else {
                // Hat gerade nicht geklappt (keine Antwort, Funkstrecke belegt): der Zusatz bleibt wählbar.
                this.melde('hinweis', { art: 'zusatz-fehler', text: grund });
            }
            return false;
        } finally {
            this.#pmdUnterwegs--;
        }
    }

    async _pruefeAnderswo(messart, name, strom) {
        await this.#warte(ANDERSWO_MS);
        if (this.#strom[messart] !== strom || strom.vorigerNs !== null) return;     // inzwischen gestoppt, oder es kommen Daten
        this.#strom[messart] = null;
        this.#gewuenscht[name] = name === 'ekg' ? false : 0;
        if (this.faehigkeiten[name] === 'laeuft') this.setzeFaehigkeiten({ [name]: 'moeglich' });
        this.melde('hinweis', { art: 'zusatz-anderswo-' + name });
    }

    _stoppeStrom(messart, name) { return this._nacheinander(() => this._stoppeStromJetzt(messart, name)); }

    async _stoppeStromJetzt(messart, name) {
        if (!this.#strom[messart]) return;
        this.#strom[messart] = null;
        try { await this._sende(this.#pmd, messart, befehlStopp(messart)); } catch {}
        if (this.faehigkeiten[name] === 'laeuft') this.setzeFaehigkeiten({ [name]: 'moeglich' });
    }

    // Vor dem Trennen und beim Verlassen der Seite: sonst bleibt der H10 an, bis die Batterie leer ist.
    async _stoppeStroeme() {
        await this._stoppeStrom(MESSART.EKG, 'ekg');
        await this._stoppeStrom(MESSART.LAGE, 'lage');
    }

    /** Für das Verlassen der Seite: Stoppbefehle abschicken, ohne auf Antworten zu warten. */
    stoppeStroemeSofort() {
        for (const messart of [MESSART.EKG, MESSART.LAGE]) {
            if (this.#strom[messart] && this.#pmd?.steuerung) {
                try { this.#pmd.steuerung.writeValueWithResponse(befehlStopp(messart)).catch(() => {}); } catch {}
            }
        }
    }

    // ankunft wie bei _beiMessung: in der Android-App die native Ankunftszeit – sonst gälte nach einer eingefrorenen Seite die Zeit der
    // Verarbeitung, und ein Angleichen an die Handy-Uhr (erster Block, Uhr des Gurts springt zurück) verschöbe das EKG um die Pause.
    _beiDatenblock(dv, ankunft) {
        const block = leseDatenblock(dv);
        if (!block) return;
        const strom = this.#strom[block.messart];
        if (!strom) return;
        if (!block.werte) { this.melde('hinweis', { art: 'zusatz-unlesbar', text: block.grund }); return; }
        const anzahl = block.werte.length / block.kanaele;
        const zeiten = verteileZeiten(strom.vorigerNs, block.zeitNs, anzahl, strom.rate);
        // Die Uhr des Gurts ist nicht lesbar und springt zurück: beim ersten Block (und nach einer Lücke) an die Handy-Uhr angleichen.
        // Nach einer Lücke bleibt der Versatz aber stehen, wenn die Uhr des Gurts vorwärts lief und der Block damit nicht in der Zukunft
        // läge: Nach einer Bildschirm-Pause kommen alte Blöcke im Stoß an – ihre Ankunft sagt dann nichts über ihre Zeit.
        const jetztNs = BigInt(Math.round(Number.isFinite(ankunft) ? ankunft : this.#jetzt())) * 1_000_000n;
        const vorher = strom.versatzNs;
        if (strom.versatzNs === null) strom.versatzNs = jetztNs - block.zeitNs;
        else if (zeiten.luecke && (block.zeitNs <= strom.vorigerNs || block.zeitNs + strom.versatzNs > jetztNs + 1_000_000_000n)) strom.versatzNs = jetztNs - block.zeitNs;
        // Fürs technische Protokoll: wann und um wie viel die Zeit von EKG/Lage an die Handy-Uhr angeglichen wurde (Fehlersuche bei
        // Zeiten außerhalb der Aufzeichnung). Kein Hinweis an die Person.
        if (strom.versatzNs !== vorher) this.melde('technik', { text: `${block.messart === MESSART.EKG ? 'ekg' : 'lage'} Zeit angeglichen`
            + (vorher === null ? '' : `, Sprung ${Math.round(Number(strom.versatzNs - vorher) / 1e9)} s`) + (Number.isFinite(ankunft) ? ', Ankunft nativ' : '') });
        strom.vorigerNs = block.zeitNs;
        this.melde(block.messart === MESSART.EKG ? 'ekg' : 'lage', {
            t: Number((zeiten.ersterNs + strom.versatzNs) / 1_000_000n),
            werte: block.werte,
            schrittMs: zeiten.schrittNs / 1e6,
            luecke: zeiten.luecke,
        });
    }
}
