// Zustand und Handlungen der App – ohne Oberfläche. Die Ansichten lesen hier und rufen die Handlungen auf.
// Ereignisse:  'neu'   → Ansicht neu bauen (Zustand hat sich grundlegend geändert)
//              'werte' → nur Zahlen und Kurven nachführen (jede Sekunde und bei jeder Nachricht des Gurts)
//              'hinweise' → Liste der technischen Hinweise hat sich geändert
import { Ereignisse } from './geraet/ereignisse.js';
import { BluetoothGurt } from './geraet/bluetooth.js';
import { rrZuMs } from './kern/hr-messung.js';
import { bildeSchlaege } from './kern/schlagreihe.js';
import { letztesFenster, LIVE_FENSTER_MS } from './kern/kennzahlen.js';
import { STEHEN_MS, BLUTDRUCK_NACH_MIN } from './kern/stehtest.js';
import { RUHE_GESAMT_MS, ATMEN_RUHIG_MS, ATMEN_GESAMT_MS, ZYKLEN, EIN_MS, HALTUNGEN } from './kern/kurztest.js';
import { EINSCHWING_MS } from './kern/anspannung.js';
import { saeubereSchritte, schrittMs } from './kern/ablauf.js';
import { packeLage, entpackeLage } from './kern/stuecke.js';
import { kontaktStand, KONTAKT_FENSTER_MS } from './kern/ekg.js';
import { lageImZeitraum } from './kern/lage.js';
import { saeubereSchlagworte } from './kern/schlagworte.js';
import { ueblicheBereiche, standJetzt, entpackeRuhe } from './kern/anspannung.js';
import { t, zeitpunkt, sprache, uhrzeit, zahl } from './texte/index.js';
import { Stimme } from './stimme.js';
import { oeffneLager } from './speicher/lager.js';
import { Rekorder, schliesseOffeneAb, ergaenzeRuhe, liesNachrichten } from './speicher/rekorder.js';
import { trageGeretteteNach } from './speicher/gerettet.js';
import { holeGerettete, verwirfGerettete, geretteteGesichert, gezaehltNativ, meldeGesichert, inAndroidApp } from './geraet/android-bruecke.js';
import { ladeEinstellungen, speichereEinstellungen } from './ui/einstellungen.js';

export const PULS_FENSTER_MS = 120_000;
export const EKG_FENSTER_MS = 4_000;
const BESTAND = 'herzspur.bestand', VERLUST = 'herzspur.verlust';
function liesBestand() {
    try { const b = JSON.parse(localStorage.getItem(BESTAND) ?? 'null'); return { anzahl: Number(b?.anzahl) || 0, zuletzt: Number(b?.zuletzt) || 0 }; }
    catch { return { anzahl: 0, zuletzt: 0 }; }
}
const JUENGSTE_MS = 300_000;        // so lange bleiben Nachrichten und Lagewerte für die laufenden Anzeigen im Arbeitsspeicher
const ANSAGEN = ['probe', 'test-beginn', 'aufstehen', 'aufstehen-nochmal', 'stehen', 'blutdruck', 'halbzeit', 'fertig', 'abgebrochen'];
const SIGNAL_ABSTAND_MS = 12_000, SIGNAL_WIEDERHOLUNGEN = 6;       // Aufsteh-Signal: bis zu sechsmal nachgeholt, alle 12 Sekunden (die Ansage dauert 7)
const STILLE_LUECKE_MS = 60_000;      // so lange ohne Nachricht bei stehender Verbindung → Hinweis, sobald wieder etwas kommt
const FORTSETZEN_MS = 60 * 60_000;            // so lange nach einer Unterbrechung bietet die Startseite an, dieselbe Aufzeichnung fortzusetzen
export const PULS_FRISCH_MS = 5_000;          // älter als das gilt der letzte Puls nicht mehr als „jetzt“

// Zwei Fenster derselben Seite teilen sich die Ablage. Wer aufzeichnet, hält diese Sperre des Browsers; ein zweites Fenster hält
// eine laufende Aufzeichnung dann nicht für abgebrochen und beginnt keine eigene. Fehlt die Sperre im Browser, gilt „frei“.
const OHNE_TIPP_MS = 10 * 60_000;        // „Liegen und Stehen“: so lange nach dem Signal zum Aufstehen ohne Tipp „Ich stehe“ → abgebrochen (eigene Festlegung)
const SPERRE = 'herzspur-aufzeichnung';
// Frei geben und sofort neu nehmen gelingt nicht (Chromium gibt die Sperre erst einen Takt später frei – am Browser geprüft
// 08.12.2026): z. B. beim Start einer geführten Messung während einer Aufzeichnung. Darum ein paar kurze Versuche, bevor
// „anderes Fenster“ gilt; hält wirklich ein anderes Fenster die Sperre, bleibt es bei null.
async function nimmSperre() {
    for (const warte of [0, 20, 100]) {
        const frei = await nimmSperreEinmal();
        if (frei) return frei;
        await new Promise((ok) => setTimeout(ok, warte));
    }
    return nimmSperreEinmal();
}
function nimmSperreEinmal() {
    if (!globalThis.navigator?.locks) return Promise.resolve(() => {});
    return new Promise((fertig) => {
        navigator.locks.request(SPERRE, { ifAvailable: true }, (sperre) => {
            if (!sperre) { fertig(null); return undefined; }
            return new Promise((gibFrei) => fertig(gibFrei));          // gehalten, bis gibFrei() gerufen wird oder das Fenster schließt
        }).catch(() => fertig(() => {}));
    });
}

const SCHLAF_ZIEL_MS = 12 * 3600_000;      // Schlaf aufzeichnen: Ziel einer Nacht (beendet wird mit „Aufgewacht“)

class App extends Ereignisse {
    einstellungen = ladeEinstellungen();
    ansicht = 'messen';        // 'messen' | 'test' | 'verlauf' | 'detail' | 'mehr'
    test = null;               // laufende geführte Messung: Angaben wie in kern/stehtest.js, dazu phase: 'liegen' | 'aufstehen' | 'stehen'
    testWahl = 'stehen';       // welche geführte Messung die Ansicht „test“ vorbereitet: 'stehen' | 'ruhe' | 'atmen' | 'ablauf'
    meditation = null;         // laufende geführte Meditation: { welche, titel, beginn, dauerS, teile, ton, aufgezeichnet }
    #stimme = new Stimme(); #halbzeitGesagt = false;
    #letzteMessungT = null;
    #kontaktWeggetippt = false;    // Zeit der letzten Nachricht bei stehender Verbindung – für den Hinweis auf stille Lücken
    #still = null;             // Quelle des stillen Verbindens beim Öffnen, solange es noch nicht steht
    #abgebrochen = new WeakSet();   // schon getrennte stille Versuche – nicht noch einmal trennen (die App hat nur eine Verbindung)
    #atemToene = [];           // vorausgeplante Töne des Atemtakts – beim Abbrechen anhalten
    #ton = null; #signalUm = 0; #signalRest = 0; #anspannung = null;
    detailId = null;
    quelle = null;
    lager = null;
    rekorder = null;
    pulsPunkte = [];           // { t, w } je Nachricht des Gurts
    letzterPuls = null;
    letzterAbstandMs = null;
    juengste = [];             // { t, rr } der letzten Minuten – für die laufende Kennzahl der Schwankung
    ekgPunkte = [];
    lage = null;               // [x, y, z] Mittel des letzten Blocks
    lageJuengste = [];         // { t, x, y, z, bewegung } der letzten Minuten – für Haltung und Ruhe
    bereiche = { echt: new Map(), uebung: new Map() };      // eigener üblicher Bereich der Schwankung (kern/anspannung.js)
    hinweise = [];             // { art, grund }
    nachholen = null;          // der Bildschirm war aus, Messwerte laufen nach: { fertig:false, anzahl } → { fertig:true, dauerS } → null
    #nachholenUhr = null;
    startet = { ekg: false, lage: false };
    protokoll = [];            // technisches Protokoll dieser Sitzung: { t, was, mehr }
    #takt = null;
    #gibSperreFrei = null;
    #sperreKommt = false;      // die Sperre wird gerade genommen (_nimmSperre)
    #endet = null;             // beendeAufzeichnung läuft (Abschließen dauert) – ein zweiter Aufruf wartet darauf
    #startet = false;          // eine Meditation oder geführte Messung wird gerade begonnen
    bekannt = null;            // Android-App: das zuletzt benutzte Gerät (getDevices) für „Mit … verbinden“
    fortsetzbar = null;        // Kopf einer eben unterbrochenen Aufzeichnung, die weiterlaufen kann (Seite neu geladen)
    #bereicheLauf = null; #bereicheNochmal = false;

    async starte() {
        this.lager = await oeffneLager();
        // Nur aufräumen, wenn kein anderes Fenster gerade aufzeichnet – sonst gälte dessen laufende Aufzeichnung als abgebrochen.
        const frei = await nimmSperre();
        // Android-App: Werte, die die App bei eingefrorener Seite gesammelt und vor ihrem Ende in eine Datei gerettet hat, kommen in die
        // Aufzeichnung, die dabei lief – vor dem Abschließen, damit deren Ende stimmt (speicher/gerettet.js).
        // Dauert nach einer langen Nacht einige Sekunden – die Zeile „nachholen“ sagt, was die App gerade tut.
        // Android-App: die Seite war eingefroren und läuft wieder – sofort die Ladeansicht, bis klar ist, ob ein Stoß einläuft.
        // Weg ist sie, wenn die App nichts mehr bereithält (herzfaro-nachgeholt) – frühestens nach 0,8 s (kein Aufblitzen), spätestens nach
        // 3 min (Sicherung: sie deckt alles ab und darf nie stehen bleiben).
        const weg = () => { if (this.nachholen?.frueh) { this.nachholen = null; this.melde('nachholen'); } };
        addEventListener('herzfaro-aufgewacht', () => {
            if (!this.quelle || this.nachholen) return;
            this.nachholen = { fertig: false, anzahl: 0, frueh: true, seit: Date.now() }; this.melde('nachholen');
            clearTimeout(this.#nachholenUhr);
            this.#nachholenUhr = setTimeout(weg, 180_000);
        });
        addEventListener('herzfaro-nachgeholt', () => {
            if (!this.nachholen?.frueh) return;
            clearTimeout(this.#nachholenUhr);
            this.#nachholenUhr = setTimeout(weg, Math.max(0, 800 - (Date.now() - this.nachholen.seit)));
        });
        const zeigeNachtragen = (e) => { if (e.von === null) return; this.nachholen = { fertig: false, anzahl: Math.round((e.bis - e.von) / 1000), gerettet: true }; this.melde('nachholen'); };
        const nachtragenAb = Date.now();
        const gerettet = frei ? await trageGeretteteNach(this.lager, holeGerettete, { fortschritt: zeigeNachtragen, verwerfen: verwirfGerettete, gesichert: geretteteGesichert }).catch(() => null) : null;
        if (this.nachholen?.gerettet) { this.nachholen = null; this.melde('nachholen'); }
        const nachtragenMs = Date.now() - nachtragenAb;          // fürs technische Protokoll (nur die Dauer), wenn es merklich dauerte
        const unterbrochene = frei ? await schliesseOffeneAb(this.lager).catch(() => 0) : 0;
        frei?.();
        // Android-App: Abgeholt ist nicht gesichert. Die App hält alles in ihrer Datei bereit, bis die Seite meldet, bis wohin es in der
        // Ablage steht – dafür nimmt der Rekorder beim Sichern den Zählerstand mit, aber nur, wenn die Quelle nichts zurückhält (sonst
        // wären abgeholte Nachrichten weder im Puffer noch gesichert). Ohne Aufzeichnung wird nichts gesichert: dann gilt alle 20 s das
        // Abgeholte als erledigt.
        const inApp = gezaehltNativ() !== null;
        this.rekorder = new Rekorder({ lager: this.lager, zaehler: inApp ? () => (this.quelle?.haeltZurueck ? null : gezaehltNativ()) : null });
        if (inApp) {
            this.rekorder.bei('gesichert', (stand) => meldeGesichert(stand));
            setInterval(() => { if (!this.zeichnetAuf) meldeGesichert(gezaehltNativ()); }, 20_000);
        }
        this.rekorder.bei('stand', () => this.melde('werte'));
        this.rekorder.bei('speicherfehler', () => this.hinweis('speicher-voll'));
        if (!this.lager.dauerhaft) this.hinweis('speicher-fluechtig');
        // Hat der Browser die Ablage neu angelegt, obwohl hier schon Aufzeichnungen lagen, dann hat er sie entfernt
        // (Website-Daten gelöscht, Speicher knapp, Browser-Profil zurückgesetzt). Das soll niemand erst beim Suchen merken.
        // Der Hinweis bleibt über Neustarts hinweg stehen, bis ihn jemand schließt – sonst wäre er nach dem nächsten Neuladen weg.
        const bestand = liesBestand();
        try {
            if (this.lager.neuAngelegt && bestand.anzahl > 0) localStorage.setItem(VERLUST, JSON.stringify(bestand));
            const verlust = JSON.parse(localStorage.getItem(VERLUST) ?? 'null');
            if (verlust?.anzahl > 0) this.hinweis('ablage-verloren', t('hinweis.ablage-verloren.grund', { n: String(verlust.anzahl), zeit: zeitpunkt(verlust.zuletzt) }));
        } catch {}
        await this.merkeBestand();
        if (nachtragenMs >= 300) this._notiere('nachtragen-dauer', `${nachtragenMs} ms`);
        if (gerettet?.anzahl > 0) {
            this._notiere('nachgetragen', `${gerettet.anzahl} Nachrichten, ${gerettet.ekg} EKG- und ${gerettet.lage} Lage-Blöcke ${uhrzeit(gerettet.von)}–${uhrzeit(gerettet.bis)}`);
            this.hinweis('werte-nachgetragen', t('hinweis.werte-nachgetragen.zahl', { n: zahl(gerettet.anzahl), von: uhrzeit(gerettet.von), bis: uhrzeit(gerettet.bis) }));
        }
        if (unterbrochene) {
            this.fortsetzbar = await this._suchFortsetzbar().catch(() => null);
            if (!this.fortsetzbar) this.hinweis('unterbrochen-abgeschlossen');   // sonst sagt es die Startseite mit dem Knopf zum Weitermachen
        }
        // Neuladen oder Schließen, während aufgezeichnet wird: Der Browser fragt erst nach (er zeigt seinen eigenen Text).
        addEventListener('beforeunload', (e) => { if (this.zeichnetAuf) { e.preventDefault(); e.returnValue = ''; } });
        this.aktualisiereBereiche();              // im Hintergrund: ältere Aufzeichnungen bekommen ihre Ruhe-Fenster nachgetragen
        // Seite wird verdeckt oder geschlossen: sofort sichern, was da ist, und Zusatz-Ströme des Gurts stoppen.
        addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.rekorder.sichere(); });
        addEventListener('pagehide', () => { this.rekorder.sichere(); this.quelle?.stoppeStroemeSofort?.(); });
        this.melde('neu');
        this._verbindeVonSelbst();
    }

    // Eben unterbrochen und das Gerät ist schon bekannt (Android-App; im Browser nur, wo getDevices freigeschaltet ist):
    // ohne Auswahlliste mit demselben Gerät verbinden und weiter aufzeichnen. Klappt es nicht (Gurt nicht in Reichweite),
    // bleibt still das Angebot auf der Startseite – kein Fehlerhinweis für etwas, worum niemand gebeten hat.
    // Sonst in der Android-App (Nutzer 08.12.2026, #26): beim Öffnen mit dem zuletzt benutzten Gerät verbinden, wenn es in Reichweite
    // ist – abschaltbar in „Mehr“; aufgezeichnet wird erst auf Tipp. Im Browser verlangt Chrome für jede neue Verbindung einen Tipp.
    // Das zuletzt benutzte Gerät merkt sich die App auch für die Startseite (this.bekannt): „Mit … verbinden“ ohne Auswahlliste.
    async _verbindeVonSelbst() {
        const kopf = this.fortsetzbarJetzt;
        const immer = inAndroidApp && this.einstellungen.autoVerbinden;
        if ((!kopf && !inAndroidApp) || this.quelle || !globalThis.navigator?.bluetooth?.getDevices) return;
        let geraete = [];
        try { geraete = await navigator.bluetooth.getDevices(); } catch { return; }
        if (inAndroidApp && geraete[0]?.name && !this.quelle) { this.bekannt = geraete[0]; this.melde('neu'); }
        if (!kopf && !immer) return;
        const bekannt = kopf ? geraete.find((g) => g.name && g.name === kopf.geraet?.name) : geraete[0];
        if (!bekannt || this.quelle) return;
        if (!kopf) bekannt.still = true;           // nur beim Öffnen: nicht nach Bluetooth-Einschalten fragen
        await this.verbinde(new BluetoothGurt({ bekannt }), kopf ? { fortsetzen: kopf.id, leise: true } : { still: true });
    }

    // Die Mess-Ansicht wird neu gebaut; andere Ansichten (Verlauf, Formulare) bleiben stehen und bekommen nur neue Werte.
    // Die jüngste unterbrochene Aufzeichnung vom Gurt, wenn sie vor kurzem endete – keine Übung, keine geführte Messung
    // (deren Ablauf lässt sich nicht fortsetzen) und keine eingelesene Datei.
    async _suchFortsetzbar() {
        const kopf = (await this.lager.listeAufzeichnungen())[0];
        if (!kopf || kopf.status !== 'fertig' || !kopf.unterbrochen || kopf.uebung || kopf.quelleArt !== 'bluetooth' || kopf.test || kopf.meditation) return null;
        return Date.now() - (kopf.ende ?? kopf.beginn) < FORTSETZEN_MS ? kopf : null;
    }

    /** Das Angebot zum Fortsetzen, solange es gilt (die Startseite kann lange offen stehen). */
    get fortsetzbarJetzt() {
        const k = this.fortsetzbar;
        return k && Date.now() - (k.ende ?? k.beginn) < FORTSETZEN_MS ? k : null;
    }

    /** Verbindet und setzt die unterbrochene Aufzeichnung fort, statt eine neue zu beginnen. */
    async verbindeUndSetzeFort(quelle) {
        const kopf = this.fortsetzbarJetzt;
        await this.verbinde(quelle, { fortsetzen: kopf?.id ?? null });
    }

    _neuBeimMessen() { this.melde(this.ansicht === 'messen' ? 'neu' : 'werte'); }

    /** Haltung und Ruhe über die letzte Minute (kern/lage.js); anzahl = 0, wenn der Lagesensor nicht läuft. */
    lageJetzt(jetzt = Date.now()) { return lageImZeitraum(this.lageJuengste, jetzt - LIVE_FENSTER_MS, jetzt); }

    /**
     * Stand der Anzeige „Anspannung“ (kern/anspannung.js) – höchstens einmal je Sekunde neu gerechnet. null = abgeschaltet.
     * Übungs-Sensor und echter Gurt haben getrennte Bereiche: Übungswerte dürfen den eigenen Bereich nicht verfälschen.
     */
    anspannungJetzt(jetzt = Date.now()) {
        if (!this.einstellungen.anspannung || !this.quelle) return null;
        if (this.#anspannung && jetzt - this.#anspannung.um < 1000) return this.#anspannung.stand;
        const stand = standJetzt(this.juengste, this.lageJuengste, this.bereiche[this.quelle.art === 'uebung' ? 'uebung' : 'echt'], jetzt);
        this.#anspannung = { um: jetzt, stand };
        return stand;
    }

    /** Merkt außerhalb der Ablage, wie viele Aufzeichnungen da sind – damit ein Verlust der Ablage beim nächsten Start auffällt. */
    async merkeBestand() {
        try {
            const koepfe = (await this.lager.listeAufzeichnungen()).filter((k) => k.status === 'fertig');
            localStorage.setItem(BESTAND, JSON.stringify({ anzahl: koepfe.length, zuletzt: koepfe.reduce((m, k) => Math.max(m, k.beginn), 0) }));
        } catch {}
    }

    /** Nach jeder Änderung am Bestand (beendet, gelöscht, eingelesen). */
    nachAenderung() { this.merkeBestand(); this.aktualisiereBereiche(); }

    /** Liest die Ruhe-Fenster aller Aufzeichnungen (und trägt fehlende nach) und bildet daraus die üblichen Bereiche. */
    // Läuft schon eine Runde, wird danach genau eine weitere angehängt – nie zwei gleichzeitig (sonst rechnete jede alles doppelt nach).
    aktualisiereBereiche() {
        if (this.#bereicheLauf) { this.#bereicheNochmal = true; return this.#bereicheLauf; }
        this.#bereicheLauf = this._bereicheRunde().finally(() => {
            this.#bereicheLauf = null;
            if (this.#bereicheNochmal) { this.#bereicheNochmal = false; this.aktualisiereBereiche(); }
        });
        return this.#bereicheLauf;
    }

    async _bereicheRunde() {
        try {
            const fenster = { echt: [], uebung: [] };
            for (const kopf of await ergaenzeRuhe(this.lager)) if (kopf.status === 'fertig') fenster[kopf.uebung ? 'uebung' : 'echt'].push(...entpackeRuhe(kopf.ruhe));
            const jetzt = Date.now();
            this.bereiche = { echt: ueblicheBereiche(fenster.echt, jetzt), uebung: ueblicheBereiche(fenster.uebung, jetzt) };
            this.ruheFenster = fenster;                       // für den Verlauf über Tage („Mehr“)
            this.#anspannung = null;
        } catch { /* die Anzeige bleibt dann bei „noch nicht“ */ }
    }

    /** Schwankung von Schlag zu Schlag über die letzte Minute (kern/kennzahlen.js): Kennzahlen samt Güte. */
    schwankungJetzt(jetzt = Date.now()) { return letztesFenster(bildeSchlaege(this.juengste), jetzt); }

    get verbunden() { return !!this.quelle && this.quelle.zustand !== 'getrennt' && this.quelle !== this.#still; }

    zeige(ansicht, detailId = null) { this.ansicht = ansicht; this.detailId = detailId; this.melde('neu'); }

    aendereEinstellung(teil) {
        Object.assign(this.einstellungen, teil);
        speichereEinstellungen(this.einstellungen);
    }

    /** Merkt sich zuletzt benutzte eigene Wörter (Marken, Namen von Aufzeichnungen) als Vorschläge – nur auf diesem Gerät. */
    merkeWort(liste, wort) {
        const sauber = String(wort ?? '').trim();
        if (!sauber) return;
        const bisher = this.einstellungen[liste] ?? [];
        this.aendereEinstellung({ [liste]: [sauber, ...bisher.filter((w) => w.toLowerCase() !== sauber.toLowerCase())].slice(0, 12) });
    }

    /** Mehrere Wörter auf einmal merken – das erste Wort der Liste steht danach vorn. */
    merkeWoerter(liste, woerter) {
        for (const wort of [...(Array.isArray(woerter) ? woerter : [])].reverse()) this.merkeWort(liste, wort);
    }

    _notiere(was, mehr = '') {
        this.protokoll.push({ t: Date.now(), was, mehr: String(mehr).slice(0, 200) });
        if (this.protokoll.length > 2000) this.protokoll.splice(0, 500);
    }

    hinweis(art, grund = '') {
        this._notiere('hinweis', art + (grund ? ': ' + grund : ''));
        this.hinweise = this.hinweise.filter((h) => h.art !== art);
        // „Verloren“ und „wieder da“ schließen einander aus – sonst standen nach mehreren Abrissen beide da (Gerätetest 08.12.2026).
        if (art === 'verbindung-wieder-da') this.hinweise = this.hinweise.filter((h) => h.art !== 'verbindung-verloren');
        if (art === 'verbindung-verloren') this.hinweise = this.hinweise.filter((h) => h.art !== 'verbindung-wieder-da');
        if (art.startsWith('kopplung-')) {
            this.hinweise = this.hinweise.filter((h) => !h.art.startsWith('kopplung-'));
            if (art === 'kopplung-gescheitert') { this.melde('hinweise'); return; }   // „gesperrt“ sagt dann, wie es weitergeht
        }
        this.hinweise.push({ art, grund });
        this.melde('hinweise');
    }

    // Technischer Hinweis aus dem EKG (Entscheidung des Nutzers 07.12.2026): steht das Signal am Rand des Messbereichs, misst das Gerät
    // gerade nichts – Puls und Abstände sind dann Störsignale. Verschwindet von selbst, sobald das EKG wieder im Bereich ist.
    _pruefeKontakt(ende) {
        const werte = [];
        for (let i = this.ekgPunkte.length - 1; i >= 0 && this.ekgPunkte[i].t >= ende - KONTAKT_FENSTER_MS; i--) werte.push(this.ekgPunkte[i].w);
        const stand = kontaktStand(werte), da = this.hinweise.some((h) => h.art === 'ekg-ohne-kontakt');
        if (stand === 'mit') this.#kontaktWeggetippt = false;
        if (stand === 'ohne' && !da && !this.#kontaktWeggetippt) this.hinweis('ekg-ohne-kontakt');
        else if (stand === 'mit' && da) { this.hinweise = this.hinweise.filter((h) => h.art !== 'ekg-ohne-kontakt'); this._notiere('hinweis', 'ekg-kontakt-wieder'); this.melde('hinweise'); }
    }

    schliesseHinweis(h) {
        this.hinweise = this.hinweise.filter((x) => x !== h);
        if (h.art === 'ekg-ohne-kontakt') this.#kontaktWeggetippt = true;      // erst nach wieder bestehendem Kontakt neu zeigen
        if (h.art === 'ablage-verloren') try { localStorage.removeItem(VERLUST); } catch {}
        this.melde('hinweise');
    }

    // ───────────────────────── Datenquelle ─────────────────────────

    _haengeAn(quelle, { hinweiseBehalten = false } = {}) {
        this.quelle = quelle;
        this.pulsPunkte = []; this.letzterPuls = null; this.letzterAbstandMs = null; this.juengste = []; this.ekgPunkte = []; this.lage = null; this.lageJuengste = [];
        if (!hinweiseBehalten) this.hinweise = this.hinweise.filter((h) => h.art.startsWith('speicher'));
        // Nachholen gehört zur alten Quelle: ihr Ende käme nicht mehr an (meine), die Ladeansicht bliebe sonst über allem stehen.
        if (this.nachholen && !this.nachholen.gerettet) { clearTimeout(this.#nachholenUhr); this.nachholen = null; this.melde('nachholen'); }
        // Ereignisse einer Quelle, die nicht mehr die aktuelle ist (gescheitertes Verbinden, getrennt), zählen nicht – sonst kämen
        // Werte doppelt in Anzeige und Aufzeichnung, wenn eine alte Quelle von sich aus wieder verbindet.
        const meine = (fn) => (x) => { if (quelle === this.quelle) fn(x); };
        quelle.bei('zustand', () => {
            this._notiere('zustand', quelle.zustand);
            if (quelle.zustand !== 'verbunden') this.#letzteMessungT = null;      // Abriss hat seinen eigenen Hinweis
            this._regleTakt();
            // Hört die Quelle von sich aus auf, wird die Aufzeichnung mit dem Vorhandenen abgeschlossen.
            if (quelle === this.quelle && quelle.zustand === 'getrennt') { if (this.test) this.beendeTest({ abgebrochen: true }); else if (this.zeichnetAuf) this.beendeAufzeichnung(); }
            this._neuBeimMessen();
        });
        quelle.bei('faehigkeiten', meine(() => {
            // Läuft kein EKG mehr, kann es auch nichts über den Kontakt sagen – den Hinweis nicht stehen lassen.
            if (quelle.faehigkeiten.ekg !== 'laeuft' && this.hinweise.some((h) => h.art === 'ekg-ohne-kontakt')) {
                this.hinweise = this.hinweise.filter((h) => h.art !== 'ekg-ohne-kontakt'); this.melde('hinweise');
            }
            this._notiere('faehigkeiten', JSON.stringify(quelle.faehigkeiten));
            this.melde('werte');
        }));
        quelle.bei('geraet', meine(() => { this._notiere('geraet', [quelle.geraet.hersteller, quelle.geraet.modell, quelle.geraet.firmware].join(' ')); this.melde('werte'); }));
        quelle.bei('akku', meine(() => this.melde('werte')));
        quelle.bei('messung', meine((m) => {
            // Lange nichts angekommen, obwohl die Verbindung stand: meist hat das Handy die Seite oder App bei ausgeschaltetem Bildschirm
            // angehalten (am Gerät beobachtet 07.12.2026). Technischer Hinweis danach, damit „verbunden“ nicht über eine Lücke täuscht.
            const vor = this.#letzteMessungT;
            if (quelle === this.quelle) this.#letzteMessungT = Math.max(vor ?? 0, m.t);
            if (quelle === this.quelle && vor !== null && m.t - vor >= STILLE_LUECKE_MS && quelle.art !== 'uebung') {
                this.hinweis('stille-luecke', t('hinweis.stille-luecke.zeit', { von: uhrzeit(vor), bis: uhrzeit(m.t) }));
            }
            if (m.puls > 0) {
                this.letzterPuls = { t: m.t, w: m.puls };
                this.pulsPunkte.push(this.letzterPuls);
                while (this.pulsPunkte.length && this.pulsPunkte[0].t < m.t - PULS_FENSTER_MS - 10_000) this.pulsPunkte.shift();
            }
            if (m.rr.length) this.letzterAbstandMs = rrZuMs(m.rr.at(-1));
            this.juengste.push({ t: m.t, rr: m.rr });
            while (this.juengste.length && this.juengste[0].t < m.t - JUENGSTE_MS) this.juengste.shift();
            this.melde('werte');
        }));
        quelle.bei('ekg', meine((block) => {
            for (let i = 0; i < block.werte.length; i++) this.ekgPunkte.push({ t: block.t + i * block.schrittMs, w: block.werte[i], bruch: i === 0 && block.luecke });
            const ende = this.ekgPunkte.at(-1).t;
            while (this.ekgPunkte.length && this.ekgPunkte[0].t < ende - EKG_FENSTER_MS - 1000) this.ekgPunkte.shift();
            this._pruefeKontakt(ende);
            this.melde('ekg');
        }));
        quelle.bei('lage', meine((block) => {
            const n = block.werte.length / 3, summe = [0, 0, 0];
            for (let i = 0; i < block.werte.length; i++) summe[i % 3] += block.werte[i];
            this.lage = summe.map((s) => Math.round(s / n));
            this.lageJuengste.push(...entpackeLage(packeLage([block])));          // dieselbe Verdichtung wie beim Speichern
            while (this.lageJuengste.length && this.lageJuengste[0].t < block.t - JUENGSTE_MS) this.lageJuengste.shift();
            this.melde('werte');
        }));
        // Solange das stille Verbinden nicht steht, keine Hinweise der Quelle („Verbindung verloren“ beim Aufbau) – es scheitert still.
        quelle.bei('hinweis', meine((h) => { if (quelle !== this.#still) this.hinweis(h.art, h.text); }));
        quelle.bei('technik', meine((x) => this._notiere('zeit', x.text)));
        quelle.bei('nachgeliefert', meine((n) => {
            this._notiere('nachgeliefert', `${n.anzahl} Nachrichten über ${Math.round((n.bis - n.von) / 1000)} s`);
            // Kurz stehen lassen, was eingeordnet wurde – dann verschwindet die Zeile.
            if (n.anzahl >= 5) { this.nachholen = { fertig: true, dauerS: Math.round((n.bis - n.von) / 1000) }; this.melde('nachholen'); clearTimeout(this.#nachholenUhr); this.#nachholenUhr = setTimeout(() => { this.nachholen = null; this.melde('nachholen'); }, 6000); }
        }));
        quelle.bei('nachholen', meine((n) => { if (n) { clearTimeout(this.#nachholenUhr); this.nachholen = { fertig: false, anzahl: n.anzahl }; this.melde('nachholen'); } else if (this.nachholen && !this.nachholen.fertig) { this.nachholen = null; this.melde('nachholen'); } }));
    }

    // still = Verbinden von selbst beim Öffnen (Nutzer 08.12.2026, #26): Bis es steht, bleibt die Startseite (verbunden ist falsch),
    // die Hinweise des Starts bleiben, und aufgezeichnet wird nicht von selbst – das startet der Nutzer. Tippt er solange auf
    // Verbinden oder Übung, wird der stille Versuch abgebrochen (Prüfung 08.12.2026).
    async verbinde(quelle, { fortsetzen = null, leise = false, still = false } = {}) {
        if (this.#still && this.quelle === this.#still) {
            const alt = this.quelle;
            this.#still = null; this.quelle = null;
            this.#abgebrochen.add(alt);
            await alt.trennen?.()?.catch?.(() => {});
        }
        this.#still = still ? quelle : null;
        this._haengeAn(quelle, { hinweiseBehalten: still });
        try {
            await quelle.verbinden();
        } catch (fehler) {
            // Die Quelle selbst ausdrücklich beenden: Sonst verbindet sie nach einem Abriss mitten im Aufbau von sich aus wieder.
            // Ist sie nicht mehr die aktuelle (abgebrochen, inzwischen eine andere), nichts an der neuen ändern.
            const aktuell = this.quelle === quelle;
            if (aktuell) {
                // Während des Aufbaus gestartet (die Messansicht zeigt schon die Knöpfe): Test wie bei Trennen abbrechen – sonst
                // blieb er hängen und sperrte den nächsten bis zum Neuladen (Prüfung 08.12.2026); eine Meditation läuft ohne Aufnahme weiter.
                if (this.test) await this.beendeTest({ abgebrochen: true });
                if (this.meditation) this.meditation.aufgezeichnet = false;
                if (this.zeichnetAuf) await this.beendeAufzeichnung();
                this.quelle = null;
            }
            if (this.#still === quelle) this.#still = null;
            if (!this.#abgebrochen.has(quelle)) await quelle.trennen?.()?.catch?.(() => {});
            if (!aktuell) return;
            this._regleTakt();
            this.melde('neu');
            if (leise || still) return;
            if (fehler?.name === 'KeinPuls') this.hinweis('kein-puls');                   // das gewählte Gerät sendet keinen Puls
            else if (fehler?.name !== 'NotFoundError') this.hinweis('verbinden-fehler');   // NotFoundError = Liste ohne Auswahl geschlossen
            return;
        }
        if (this.quelle !== quelle) { if (!this.#abgebrochen.has(quelle)) await quelle.trennen?.()?.catch?.(() => {}); return; }   // inzwischen abgebrochen
        // Jetzt erst zählt es als verbunden: Takt (Uhr, geführte Messungen) und Ansicht nachziehen – der Zustandswechsel kam davor.
        if (this.#still === quelle) { this.#still = null; this._regleTakt(); this.melde('neu'); }
        // Android-App: das eben verbundene Gerät ist jetzt das zuletzt benutzte – für „Mit … verbinden“ auf der Startseite.
        if (inAndroidApp && quelle.art === 'bluetooth') navigator.bluetooth.getDevices().then((g) => { if (g[0]?.name) this.bekannt = g[0]; }).catch(() => {});
        if (fortsetzen) await this._setzeFort(fortsetzen);
        else if (!still) {
            if (quelle.art === 'bluetooth') this.fortsetzbar = null;   // mit dem Gurt neu begonnen: das Angebot verfällt
            if (this.einstellungen.sofort) await this.starteAufzeichnung();
        }
        // Lagesensor von selbst dazuschalten, wenn der Gurt einen hat: Liegen/Aufrecht und Ruhe/Bewegung gehören zu jeder Aufzeichnung.
        // Lässt der Gurt es nicht zu (gesperrt), wird es nicht bei jedem Verbinden neu versucht – das kostete jedes Mal die Verbindung.
        // Dasselbe gilt für das EKG (EKG soll von selbst starten und mit aufgezeichnet werden). Nacheinander, nie zugleich.
        (async () => {
            if (this.einstellungen.lageAuto && quelle.faehigkeiten.lage === 'moeglich') {
                const laeuft = await quelle.starteLage(25);
                if (!laeuft && quelle.faehigkeiten.lage === 'gesperrt') this.aendereEinstellung({ lageAuto: false });
            }
            if (this.einstellungen.ekgAuto && this.quelle === quelle && quelle.faehigkeiten.ekg === 'moeglich') {
                const laeuft = await quelle.starteEkg();
                if (!laeuft && quelle.faehigkeiten.ekg === 'gesperrt') this.aendereEinstellung({ ekgAuto: false });
            }
            this._neuBeimMessen();
        })().catch(() => {});
    }

    async trenne() {
        if (this.test) await this.beendeTest({ abgebrochen: true });
        if (this.meditation) await this.beendeMeditation();
        if (this.zeichnetAuf) await this.beendeAufzeichnung();
        const quelle = this.quelle;
        this.quelle = null;
        await quelle?.trennen().catch(() => {});
        this._regleTakt();
        this.melde('neu');
    }

    async schalteZusatz(name) {
        const q = this.quelle;
        if (!q || this.startet[name]) return;
        const laeuft = q.faehigkeiten[name] === 'laeuft';
        if (q.faehigkeiten[name] === 'gesperrt') q.gibZusatzFrei?.();       // der Nutzer will es noch einmal versuchen
        this.hinweise = this.hinweise.filter((h) => !h.art.startsWith('zusatz-'));
        this.startet[name] = true; this.melde('hinweise'); this.melde('werte');
        try {
            if (name === 'ekg') await (laeuft ? q.stoppeEkg() : q.starteEkg());
            else await (laeuft ? q.stoppeLage() : q.starteLage(25));
        } finally {
            this.startet[name] = false;
            if (name === 'ekg') this.ekgPunkte = [];
            if (name === 'lage') { this.lage = null; this.lageJuengste = []; }
            this._neuBeimMessen();
        }
    }

    // Solange eine Quelle hängt, läuft das Papier jede Sekunde weiter – auch wenn gerade nichts ankommt: Lücken sollen sichtbar sein.
    _regleTakt() {
        if (this.verbunden && !this.#takt) this.#takt = setInterval(() => { this._testTakt(); this.melde('werte'); }, 1000);
        if (!this.verbunden && this.#takt) { clearInterval(this.#takt); this.#takt = null; }
    }

    // ───────────────────────── Geführte Messung „Liegen und Stehen“ ─────────────────────────

    // Ton und Vibrieren: Wer liegt oder steht, schaut nicht aufs Handy.
    // Was der Browser dazu meldet, steht im technischen Protokoll – am Handy lässt sich sonst nicht sehen, warum nichts kommt.
    // ansage = Name einer gesprochenen Ansage (app/ton/<sprache>/…); läuft sie an, entfällt der Ton.
    async _signal(anzahl = 2, ansage = null) {
        let vibriert = 'fehlt', ton = 'fehlt';
        const gesprochen = ansage && this.einstellungen.stimme ? await this.#stimme.sprich(ansage, sprache()) : false;
        try { if (navigator.vibrate) vibriert = String(navigator.vibrate(Array.from({ length: anzahl * 2 - 1 }, (_, i) => (i % 2 ? 250 : 600)))); } catch { vibriert = 'fehler'; }
        try {
            const k = this.#ton;
            if (gesprochen) ton = 'ansage ' + ansage;
            else if (k) {
                // Der Browser legt die Tonausgabe schlafen, wenn lange nichts kam – erst wecken, dann spielen.
                if (k.state !== 'running') await Promise.race([k.resume(), new Promise((weiter) => setTimeout(weiter, 600))]);
                ton = k.state;
                for (let i = 0; i < anzahl; i++) {
                    const schwinger = k.createOscillator(), laut = k.createGain(), ab = k.currentTime + 0.08 + i * 0.7;
                    schwinger.type = 'triangle'; schwinger.frequency.value = 1047;
                    laut.gain.setValueAtTime(0.0001, ab); laut.gain.exponentialRampToValueAtTime(0.8, ab + 0.03);
                    laut.gain.setValueAtTime(0.8, ab + 0.4); laut.gain.exponentialRampToValueAtTime(0.0001, ab + 0.5);
                    schwinger.connect(laut).connect(k.destination); schwinger.start(ab); schwinger.stop(ab + 0.55);
                }
            }
        } catch { ton = 'fehler'; }
        this._notiere('signal', `ton ${ton}, vibrieren ${vibriert}`);
    }

    // Die Tonausgabe darf der Browser nur nach einem Tipp öffnen – deshalb hier, im Tipp auf „Starten“ oder „Signal probieren“.
    _oeffneTon() {
        this.#stimme.oeffne();
        if (this.einstellungen.stimme) this.#stimme.ladeVor(ANSAGEN, sprache());
        try { if (!this.#ton) this.#ton = new (globalThis.AudioContext ?? globalThis.webkitAudioContext)(); this.#ton.resume?.(); } catch { this.#ton = null; }
    }

    /** Spielt das Signal einmal vor – damit man vor dem Hinlegen weiß, ob Ton und Vibrieren ankommen. */
    probiereSignal() { this._oeffneTon(); return this._signal(2, 'probe'); }

    /** Spielt das Wechsel-Signal des eigenen Ablaufs vor (drei Töne, ohne Ansage). */
    probiereTon() { this._oeffneTon(); return this._signal(3); }

    // ───────────────────────── Geführte Meditation ─────────────────────────

    /**
     * Beginnt eine geführte Meditation: eine durchgehende Tondatei (app/ton/<sprache>/meditation-<welche>.mp3) mit Zeitleiste.
     * Mit Gurt wird sie als eigene Aufzeichnung festgehalten; ohne Gurt hört man nur zu. Braucht einen Tipp (Ton).
     */
    async starteMeditation(welche) {
        if (this.meditation || this.test || this.#startet) return;
        this.#startet = true;                                        // ein zweiter Tipp, bevor die erste läuft, startet keine zweite
        try { await this._starteMeditation(welche); } finally { this.#startet = false; }
    }

    async _starteMeditation(welche) {
        const spr = sprache(), ton = new Audio(`ton/${spr}/meditation-${welche}.mp3`);
        const spielt = ton.play();                                   // noch im Tipp – sonst lässt der Browser den Ton nicht zu
        let leiste = { titel: t('meditation.' + welche), dauerS: 0, teile: [] };
        try { leiste = await (await fetch(`ton/${spr}/meditation-${welche}.json`)).json(); } catch { /* dann ohne mitlaufenden Text */ }
        try { await spielt; } catch { this.hinweis('ton-fehlt'); return; }
        const beginn = Date.now();
        let aufgezeichnet = false;
        if (this.verbunden && this.rekorder.kopf?.langzeit) {
            // Eine Langzeit-Aufzeichnung läuft weiter: Die Meditation steht darin als Marke, ein eigenes Protokoll gibt es dann nicht.
            await this.rekorder.setzeMarke(leiste.titel, beginn).catch(() => {});
        } else if (this.verbunden) {
            if (this.zeichnetAuf) await this.beendeAufzeichnung();    // die laufende Aufzeichnung wird gesichert, die Meditation bekommt eine eigene
            const quelle = this.quelle;
            if (await this._nimmSperre(quelle)) {
                try { await this.rekorder.beginne(quelle, { art: leiste.titel, meditation: { art: welche, beginn, ende: null, vollstaendig: false } }); aufgezeichnet = await this._nochDa(quelle); }
                catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); }
            }
        }
        this.meditation = { welche, titel: leiste.titel, beginn, dauerS: leiste.dauerS, teile: leiste.teile, ton, aufgezeichnet };
        ton.addEventListener('ended', () => this.beendeMeditation({ vollstaendig: true }));
        this._notiere('meditation', `${welche}, aufgezeichnet ${aufgezeichnet}`);
        this.zeige('meditation');
    }

    /** Beendet die Meditation – von selbst am Ende der Tondatei oder vorzeitig. Mit Aufzeichnung steht danach das Protokoll da. */
    async beendeMeditation({ vollstaendig = false } = {}) {
        const m = this.meditation;
        if (!m) return;
        this.meditation = null;
        try { m.ton.pause(); } catch {}
        if (m.aufgezeichnet && this.zeichnetAuf) {
            await this.rekorder.setzeMeditation({ art: m.welche, beginn: m.beginn, ende: Date.now(), vollstaendig }).catch(() => {});
            const kopf = await this.beendeAufzeichnung({ art: m.titel });
            if (kopf) { this.zeige('detail', kopf.id); return; }
        }
        this.zeige('messen');
    }

    /** Beginnt die geführte Messung (braucht einen Tipp des Nutzers – erst dann darf der Browser Töne abspielen). */
    async starteTest({ variante = 'frei', liegenSollMs = 5 * 60_000, umstaende = [] } = {}) {
        // Während einer Langzeit-Aufzeichnung gibt es keine geführte Messung – sie würde die Langzeit-Aufzeichnung beenden.
        if (!this.verbunden || this.test || this.#startet || this.rekorder.kopf?.langzeit) return;
        this.#startet = true;
        try { await this._starteTest({ variante, liegenSollMs, umstaende }); } finally { this.#startet = false; }
    }

    async _starteTest({ variante, liegenSollMs, umstaende }) {
        this._oeffneTon();
        if (this.zeichnetAuf) await this.beendeAufzeichnung();              // die laufende Aufzeichnung wird gesichert, die Messung bekommt eine eigene
        const test = { art: 'stehen', variante, liegenSollMs, umstaende, liegenAb: Date.now(), stehenAb: null, aufstehenAb: null, ende: null, abgebrochen: false, abbruchGrund: '', blutdruck: [] };
        const quelle = this.quelle;
        if (!(await this._nimmSperre(quelle))) return;
        try { await this.rekorder.beginne(quelle, { art: t('test.name'), test }); }
        catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); return; }
        if (!(await this._nochDa(quelle))) return;
        this.test = { ...test, phase: 'liegen', blutdruckGemeldet: [] };
        this.#halbzeitGesagt = false;
        if (this.einstellungen.stimme) this.#stimme.sprich('test-beginn', sprache());
        this.melde('neu');
    }

    _testAngaben() { const { phase: _p, blutdruckGemeldet: _b, taktGeplant: _g, taktFuer: _f, ...angaben } = this.test; return angaben; }

    /** Öffnet die Vorbereitung einer geführten Messung: 'stehen' (Liegen und Stehen), 'ruhe' (Ruhemessung), 'atmen' (Tiefes Atmen). */
    waehleTest(art) { this.testWahl = ['stehen', 'ruhe', 'atmen', 'ablauf'].includes(art) ? art : 'stehen'; this.zeige('test'); }

    /**
     * Beginnt einen eigenen Ablauf (kern/ablauf.js): die Schritte der Reihe nach, bei jedem Wechsel ein Signal und eine Marke.
     * Die Zusammenstellung wird für das nächste Mal gemerkt. Braucht einen Tipp des Nutzers (Töne).
     */
    async starteAblauf(schritte) {
        const liste = saeubereSchritte(schritte);
        if (!liste.length || !this.verbunden || this.test || this.meditation || this.#startet || this.rekorder.kopf?.langzeit) return;
        this.#startet = true;
        try {
            this._oeffneTon();
            this.aendereEinstellung({ ablauf: liste });
            if (this.zeichnetAuf) await this.beendeAufzeichnung();
            const beginn = Date.now(), test = { art: 'ablauf', schritte: liste, beginn, wechsel: [beginn], ende: null, abgebrochen: false };
            const quelle = this.quelle;
            if (!(await this._nimmSperre(quelle))) return;
            try { await this.rekorder.beginne(quelle, { art: t('ablauf.name'), test }); }
            catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); return; }
            if (!(await this._nochDa(quelle))) return;
            // Schritt 1 beginnt erst jetzt – Sperre und Schreiben dauern (bis zu einer Sekunde), sonst liefen Atemtöne und Auswertung versetzt.
            const start = Date.now();
            this.test = { ...test, beginn: start, wechsel: [start], phase: 0 };
            this.rekorder.setzeTest(this._testAngaben()).catch(() => {});
            this.rekorder.setzeMarke(t('ablauf.schritt.' + liste[0].art), start).catch(() => {});
            if (liste[0].art === 'atmen') { this.test.taktFuer = 0; this._atemTakt(ZYKLEN, EIN_MS, 0); }
            this.melde('neu');
        } finally { this.#startet = false; }
    }

    // Eigener Ablauf, jede Sekunde: den nächsten Schritt beginnen, wenn die Zeit des laufenden um ist. Der Wechsel zählt zur geplanten
    // Zeit (der Takt kommt bis zu einer Sekunde später) – so passen Atemtöne, Marke und Protokoll genau zusammen. Kam der Takt viel zu
    // spät (Seite eingefroren, Bildschirm aus), zählt der Wechsel ab jetzt, wo das Signal wirklich kommt; vorgeplante Atemtöne lagen
    // dann in der Vergangenheit und werden ab jetzt neu gesetzt.
    _ablaufTakt(test, jetzt) {
        const i = test.phase, ende = test.wechsel[i] + schrittMs(test.schritte[i]), naechster = test.schritte[i + 1];
        if (naechster?.art === 'atmen' && test.taktFuer !== i + 1 && jetzt >= ende - 10_000) { test.taktFuer = i + 1; this._atemTakt(ZYKLEN, EIN_MS, ende - jetzt); }
        if (jetzt < ende) return;
        if (!naechster) { this.beendeTest(); return; }
        const verspaetet = jetzt - ende > 2000, ab = verspaetet ? jetzt : ende;
        test.wechsel.push(ab); test.phase = i + 1;
        if (naechster.art === 'atmen') {
            if (verspaetet || !this.#ton) { this._stoppeAtemToene(); this._atemTakt(ZYKLEN, EIN_MS, 0); }
            // Beim Atmen ist der erste helle Ton das Zeichen – dazu Vibrieren; ohne Tonausgabe das übliche Signal.
            if (!this.#ton) this._signal(3);
            else try { navigator.vibrate?.([600, 250, 600, 250, 600]); } catch { /* ohne Vibrieren */ }
        } else this._signal(3);                               // drei Töne und Vibrieren wie bei „Liegen und Stehen“
        this.rekorder.setzeMarke(t('ablauf.schritt.' + naechster.art), ab).catch(() => {});
        this.rekorder.setzeTest(this._testAngaben()).catch(() => {});
        this.melde('neu');
    }

    /**
     * Beginnt eine kurze geführte Messung (kern/kurztest.js): 'ruhe' – 90 s einschwingen, 2 min messen; 'atmen' – 1 min ruhig,
     * dann 6 Atemzüge nach Takt (5 s ein, 5 s aus). Braucht einen Tipp des Nutzers (Töne).
     */
    async starteKurztest({ art, haltung = 'sitzend' } = {}) {
        if (!this.verbunden || this.test || this.meditation || this.#startet || this.rekorder.kopf?.langzeit || (art !== 'ruhe' && art !== 'atmen')) return;
        this.#startet = true;
        try {
            this._oeffneTon();
            if (this.zeichnetAuf) await this.beendeAufzeichnung();
            const test = { art, haltung: HALTUNGEN.includes(haltung) ? haltung : 'sitzend', beginn: Date.now(), ende: null, abgebrochen: false };
            const quelle = this.quelle;
            if (!(await this._nimmSperre(quelle))) return;
            try { await this.rekorder.beginne(quelle, { art: t('kurz.' + art + '.name'), test }); }
            catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); return; }
            if (!(await this._nochDa(quelle))) return;
            this.test = { ...test, phase: art === 'ruhe' ? 'einschwingen' : 'ruhig' };
            this.melde('neu');
        } finally { this.#startet = false; }
    }

    _stoppeAtemToene() { for (const schwinger of this.#atemToene) try { schwinger.stop(); } catch { /* schon verklungen */ } this.#atemToene = []; }

    /** Spielt einmal „ein“ (heller Ton) und „aus“ (tiefer Ton) vor. */
    probiereAtemton() { this._oeffneTon(); this._atemTakt(1, 1500); }

    // Takt fürs Atmen: alle zwölf Töne gleich zu Beginn vorausplanen – die Tonausgabe hält die Zeit genauer als ein Sekundentakt.
    // Einatmen: heller Ton, Ausatmen: tiefer Ton.
    _atemTakt(zyklen = ZYKLEN, einMs = EIN_MS, verzugMs = 0) {
        const k = this.#ton;
        if (!k) return;
        try {
            if (k.state !== 'running') k.resume?.();
            const jetzt = k.currentTime + Math.max(0.05, verzugMs / 1000);       // erster Ton genau zum Beginn des Atmens
            for (let z = 0; z < zyklen; z++) for (const [ab, hz] of [[0, 784], [einMs / 1000, 523]]) {
                const start = jetzt + (z * 2 * einMs) / 1000 + ab, schwinger = k.createOscillator(), laut = k.createGain();
                schwinger.type = 'sine'; schwinger.frequency.value = hz;
                laut.gain.setValueAtTime(0.0001, start); laut.gain.exponentialRampToValueAtTime(0.6, start + 0.04);
                laut.gain.setValueAtTime(0.6, start + 0.3); laut.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
                schwinger.connect(laut).connect(k.destination); schwinger.start(start); schwinger.stop(start + 0.5);
                this.#atemToene.push(schwinger);
            }
            this._notiere('signal', 'atemtakt geplant');
        } catch { this._notiere('signal', 'atemtakt fehler'); }
    }

    // Jede Sekunde: Phasen weiterschalten, wenn ihre Zeit um ist.
    _testTakt() {
        const test = this.test, jetzt = Date.now();
        if (!test) return;
        if (test.art === 'ablauf') { this._ablaufTakt(test, jetzt); return; }
        if (test.art === 'ruhe') {
            if (test.phase === 'einschwingen' && jetzt - test.beginn >= EINSCHWING_MS) { test.phase = 'messen'; this.melde('neu'); }
            else if (jetzt - test.beginn >= RUHE_GESAMT_MS) this.beendeTest();
            return;
        }
        if (test.art === 'atmen') {
            if (test.phase === 'ruhig' && jetzt - test.beginn >= ATMEN_RUHIG_MS - 10_000 && !test.taktGeplant) { test.taktGeplant = true; this._atemTakt(ZYKLEN, EIN_MS, test.beginn + ATMEN_RUHIG_MS - jetzt); }
            if (test.phase === 'ruhig' && jetzt - test.beginn >= ATMEN_RUHIG_MS) { test.phase = 'atmen'; if (!this.#ton) this._signal(3); this.melde('neu'); }      // ohne Ton: wenigstens Vibration/Signal
            else if (jetzt - test.beginn >= ATMEN_GESAMT_MS) this.beendeTest();
            return;
        }
        if (test.phase === 'liegen' && jetzt - test.liegenAb >= test.liegenSollMs) { test.phase = 'aufstehen'; test.aufstehenAb = jetzt; this.rekorder.setzeTest(this._testAngaben()).catch(() => {}); this.#signalUm = jetzt; this.#signalRest = SIGNAL_WIEDERHOLUNGEN; this._signal(3, 'aufstehen'); this.melde('neu'); }
        // Wer liegt, überhört ein einzelnes Signal leicht: bis zum Tipp „Ich stehe“ wird es einige Male wiederholt.
        // Kommt lange kein Tipp „Ich stehe“ (eingeschlafen, es geht einem schlecht), endet die Messung als abgebrochen statt endlos zu laufen.
        else if (test.phase === 'aufstehen' && test.aufstehenAb && jetzt - test.aufstehenAb >= OHNE_TIPP_MS) { test.abbruchGrund = 'ohne-tipp'; this.beendeTest({ abgebrochen: true }); }
        else if (test.phase === 'aufstehen' && this.#signalRest > 0 && jetzt - this.#signalUm >= SIGNAL_ABSTAND_MS) { this.#signalUm = jetzt; this.#signalRest--; this._signal(3, 'aufstehen-nochmal'); }
        else if (test.phase === 'stehen') {
            const minute = (jetzt - test.stehenAb) / 60_000;
            // Höchstens eine Ansage je Takt – nach einer Bildschirm-Pause würde sonst eine die andere abschneiden.
            let gesagt = false;
            for (const m of BLUTDRUCK_NACH_MIN) if (minute >= m && !test.blutdruckGemeldet.includes(m)) { test.blutdruckGemeldet.push(m); if (!gesagt) this._signal(1, 'blutdruck'); gesagt = true; }
            if (!gesagt && minute >= 5 && !this.#halbzeitGesagt) { this.#halbzeitGesagt = true; if (this.einstellungen.stimme) this.#stimme.sprich('halbzeit', sprache()); }
            if (jetzt - test.stehenAb >= STEHEN_MS) this.beendeTest();
        }
    }

    async testIchStehe() {
        if (!this.test || this.test.stehenAb) return;
        this.test.stehenAb = Date.now(); this.test.phase = 'stehen';
        await this.rekorder.setzeTest(this._testAngaben()).catch(() => {});
        await this.rekorder.setzeMarke(t('marke.vorschlaege').split(',')[0]).catch(() => {});       // „aufgestanden“
        if (this.einstellungen.stimme) this.#stimme.sprich('stehen', sprache());
        this.melde('neu');
    }

    async testBlutdruck(sys, dia) {
        const test = this.test;
        if (!test || !(sys > 0) || !(dia > 0)) return;
        test.blutdruck.push({ t: Date.now(), sys: Math.round(sys), dia: Math.round(dia), wann: test.stehenAb ? 'stehen' : 'liegen' });
        await this.rekorder.setzeTest(this._testAngaben()).catch(() => {});
        this.melde('werte');
    }

    /** Beendet die geführte Messung – regulär nach 10 Minuten oder vorzeitig. Danach steht das Protokoll in der Einzelansicht. */
    async beendeTest({ abgebrochen = false } = {}) {
        const test = this.test;
        if (!test) return;
        this.test = null;
        test.ende = Date.now(); test.abgebrochen = abgebrochen;
        const { phase: _p, blutdruckGemeldet: _b, taktGeplant: _g, taktFuer: _f, ...angaben } = test;
        await this.rekorder.setzeTest(angaben).catch(() => {});
        // Die gesprochenen Ansagen „fertig“/„abgebrochen“ sind für „Liegen und Stehen“ geschrieben (hinsetzen, liegen bleiben) –
        // bei den kurzen Messungen nur der Signalton.
        if (test.art !== 'stehen') { if (!abgebrochen) this._signal(3); }
        else if (!abgebrochen) this._signal(3, 'fertig');
        else if (this.einstellungen.stimme) this.#stimme.sprich('abgebrochen', sprache());
        this._stoppeAtemToene();
        const kopf = await this.beendeAufzeichnung({ art: test.art === 'stehen' ? t('test.name') : test.art === 'ablauf' ? t('ablauf.name') : t('kurz.' + test.art + '.name') });
        this.hinweis(test.art !== 'stehen' ? (abgebrochen ? 'kurz-abgebrochen' : 'kurz-fertig') : abgebrochen ? 'test-abgebrochen' : 'test-fertig');
        if (kopf) this.zeige('detail', kopf.id); else this.zeige('messen');
    }

    // ───────────────────────── Aufzeichnen ─────────────────────────

    get zeichnetAuf() { return !!this.rekorder?.laeuft; }

    /** Langzeit-Aufzeichnung: führt die laufende Aufzeichnung als solche weiter (Ziel ab ihrem Beginn) oder beginnt eine neue. */
    async starteLangzeit(zielMs) {
        if (!this.quelle || this.test || this.meditation) return;
        if (!this.zeichnetAuf) { await this.starteAufzeichnung({ art: t('langzeit.name'), langzeit: { zielMs } }); return; }
        await this.rekorder.setzeLangzeit({ zielMs });
        if (!this.rekorder.kopf.art) await this.rekorder.benenne({ art: t('langzeit.name') });
        this._notiere('langzeit', `Ziel ${Math.round(zielMs / 3600_000)} h`);
    }

    /**
     * Schlaf aufzeichnen (Nutzer 08.12.2026: „eine Möglichkeit zum Starten von Schlaf aufzeichnen, bevor man schlafen geht“): eine
     * Langzeit-Aufzeichnung mit Kennzeichen `nacht` (Ziel 12 h, schützt wie die Langzeit-Aufzeichnung vor Tests), Bezeichnung „Schlaf“,
     * Lagesensor an – ohne ihn gibt es keine Liegezeit und keine Schlafphasen. EKG bleibt, wie es ist (kostet Akku und Speicher).
     */
    async starteSchlaf() {
        if (!this.quelle || this.test || this.meditation) return;
        if (this.quelle.faehigkeiten?.lage === 'moeglich') await this.schalteZusatz('lage').catch(() => {});
        const langzeit = { zielMs: SCHLAF_ZIEL_MS, nacht: true };
        if (!this.zeichnetAuf) { await this.starteAufzeichnung({ art: t('schlaf.name'), langzeit }); return; }
        await this.rekorder.setzeLangzeit(langzeit);
        if (!this.rekorder.kopf.art) await this.rekorder.benenne({ art: t('schlaf.name') });
        this._notiere('langzeit', 'Schlaf');
    }

    async _setzeFort(id) {
        if (!this.quelle || this.zeichnetAuf) return;
        // Nur mit demselben Gerät: Wer einen anderen Gurt wählt (z. B. den eines anderen), beginnt eine neue Aufzeichnung.
        // (Vor dem Nehmen der Sperre prüfen – frei geben und gleich neu nehmen gelingt nicht sofort.)
        const vorher = this.fortsetzbar?.geraet?.name, jetzt = this.quelle.geraet?.name;
        if (vorher && jetzt && vorher !== jetzt) { this.fortsetzbar = null; await this.starteAufzeichnung(); return; }
        const quelle = this.quelle;
        if (!(await this._nimmSperre(quelle))) return;
        try { await this.rekorder.setzeFort(quelle, id); this.fortsetzbar = null; await this._holeJuengsteZurueck(id); }
        catch {
            // Geht es nicht, beginnt eine neue – mit der schon gehaltenen Sperre (frei geben und neu nehmen gelingt nicht sofort).
            try { await this.rekorder.beginne(quelle, {}); }
            catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); }
        }
        if (this.zeichnetAuf) await this._nochDa(quelle, { verwerfen: false });   // die fortgesetzte bleibt – sie wird nur abgeschlossen
        this._neuBeimMessen();
    }

    // Nach dem Neuladen ist die laufende Anzeige leer: die letzten Minuten aus der fortgesetzten Aufzeichnung zurückholen, damit die
    // Herzlinie den alten Stand und die Lücke zeigt (Nutzer 07.12.2026) – und die laufende Schwankung nicht von vorn beginnt.
    async _holeJuengsteZurueck(id) {
        const jetzt = Date.now();
        const alt = (await liesNachrichten(this.lager, id).catch(() => [])).filter((m) => m.t >= jetzt - JUENGSTE_MS && m.t < jetzt);
        if (!alt.length) return;
        const ab = (this.juengste[0]?.t ?? Infinity);
        const frueher = alt.filter((m) => m.t < ab);
        this.juengste = [...frueher.map((m) => ({ t: m.t, rr: m.rr })), ...this.juengste];
        this.pulsPunkte = [...frueher.filter((m) => m.puls > 0 && m.t >= jetzt - PULS_FENSTER_MS - 10_000).map((m) => ({ t: m.t, w: m.puls })), ...this.pulsPunkte];
        this.melde('werte');
    }

    /** Beginnt eine Aufzeichnung. art = Bezeichnung von vornherein; langzeit = { zielMs } für eine Langzeit-Aufzeichnung. */
    /**
     * Nimmt die Sperre für eine neue Aufzeichnung mit dieser Quelle (true = gehalten, in #gibSperreFrei). Das Nehmen dauert (bis gut
     * 100 ms); riss in der Zeit die Verbindung ab, kam eine andere Quelle oder begann schon eine Aufzeichnung (zweiter Tipp), wird sie
     * gleich wieder frei gegeben – sonst begänne eine Messung mit einem getrennten Gurt oder die gehaltene Sperre ginge verloren.
     */
    async _nimmSperre(quelle) {
        if (this.#gibSperreFrei || this.#sperreKommt) return false;     // eine Aufzeichnung läuft oder beginnt gerade
        this.#sperreKommt = true;
        let frei;
        try { frei = await nimmSperre(); } finally { this.#sperreKommt = false; }
        if (!frei) { this.hinweis('anderes-fenster'); return false; }
        if (this.#gibSperreFrei || this.quelle !== quelle || !quelle || quelle.zustand === 'getrennt' || this.zeichnetAuf) { frei(); return false; }
        this.#gibSperreFrei = frei;
        return true;
    }

    /**
     * Nach dem Beginnen (das Schreiben dauert): Riss in der Zeit die Verbindung ab oder kam eine andere Quelle, hat niemand die eben
     * begonnene Aufzeichnung beendet (sie lief ja noch nicht) – das geschieht hier; eine eben erst begonnene wird verworfen.
     */
    async _nochDa(quelle, { verwerfen = true } = {}) {
        if (this.quelle === quelle && quelle && quelle.zustand !== 'getrennt') return true;
        await this.beendeAufzeichnung({ verwerfen });
        return false;
    }

    async starteAufzeichnung({ art = '', langzeit = null } = {}) {
        if (!this.quelle || this.zeichnetAuf) return;
        const quelle = this.quelle;
        if (!(await this._nimmSperre(quelle))) return;
        try { await this.rekorder.beginne(quelle, { art, langzeit }); await this._nochDa(quelle); }
        catch { this.#gibSperreFrei(); this.#gibSperreFrei = null; this.hinweis('speicher-voll'); }
        this._neuBeimMessen();
    }

    async setzeMarke(text, vorMinuten = 0) {
        if (!this.zeichnetAuf || !String(text).trim()) return;
        await this.rekorder.setzeMarke(text, Date.now() - vorMinuten * 60_000);
        this.merkeWort('marken', text);
    }

    /** Beendet die laufende Aufzeichnung. verwerfen = true löscht sie gleich wieder. Gibt den Kopf zurück (oder null). */
    beendeAufzeichnung(angaben = {}) {
        // Zwei Aufrufe zugleich (Tipp auf Beenden, dann Trennen; Abriss und gescheitertes Verbinden): der zweite wartet auf den ersten.
        // Wollte der zweite verwerfen (eben begonnen, Quelle schon weg – _nochDa), wird das Ergebnis des ersten danach gelöscht.
        if (this.#endet) return this.#endet.then(async (kopf) => { if (angaben.verwerfen && kopf) { await this.lager.loescheAufzeichnung(kopf.id).catch(() => {}); this._neuBeimMessen(); } return null; });
        if (!this.zeichnetAuf) return Promise.resolve(null);
        const endet = this._beendeAufzeichnung(angaben);
        this.#endet = endet;
        const weg = () => { if (this.#endet === endet) this.#endet = null; };
        endet.then(weg, weg);
        return endet;
    }

    // Wirft nie: Scheitert das Abschließen (Speicher voll), wird die Sperre trotzdem frei – sonst ginge bis zum Neuladen keine Aufzeichnung
    // mehr. Was schon gesichert ist, bleibt; das Abschließen holt der nächste Start nach (rekorder: „schließt nach Absturz ab“).
    async _beendeAufzeichnung({ art = '', notiz = '', schlagworte, verwerfen = false } = {}) {
        if (art || notiz || schlagworte !== undefined) await this.rekorder.benenne({ art, notiz, ...(schlagworte !== undefined && { schlagworte: saeubereSchlagworte(schlagworte) }) }).catch(() => {});
        this.quelle?.gibNachgeholtesFrei?.();          // was nach einer Bildschirm-Pause noch zurückgehalten ist, gehört in die Aufzeichnung
        let kopf;
        const id = this.rekorder.kopf?.id;
        try { kopf = await this.rekorder.beende(); }
        catch {
            kopf = null; this.hinweis('speicher-voll');
            // Sollte sie ohnehin weg, dann jetzt – sonst schließt der nächste Start sie ab (als beendet, nicht als unterbrochen).
            if (verwerfen && id) await this.lager.loescheAufzeichnung(id).catch(() => {});
        }
        finally { this.#gibSperreFrei?.(); this.#gibSperreFrei = null; }
        // Verworfen wird auf Wunsch – und von selbst, was leer ist: unter 10 Sekunden, ohne Namen, Notiz, Marken und ohne geführte Messung.
        const leer = kopf && (kopf.zusammenfassung?.dauerS ?? 0) < 10 && !kopf.art && !kopf.notiz && !kopf.schlagworte?.length && !kopf.marken.length && !kopf.test && !kopf.meditation;
        if (kopf && (verwerfen || leer)) { await this.lager.loescheAufzeichnung(kopf.id).catch(() => {}); this._neuBeimMessen(); return null; }
        this.merkeWort('arten', art);
        this.merkeWoerter('schlagworte', kopf?.schlagworte);
        this._neuBeimMessen();
        this.nachAenderung();
        return kopf;
    }
}

export const app = new App();
