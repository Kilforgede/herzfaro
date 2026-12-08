// Der Rekorder nimmt auf, was eine Datenquelle meldet, und legt es stückweise in der Ablage ab.
// Rohdaten zuerst: gespeichert werden die Nachrichten des Gurts, wie sie ankamen. Alles Berechnete (Schlagreihe, Kennzahlen)
// entsteht beim Ansehen neu und kann mit besseren Verfahren neu berechnet werden (AGENTS.md).
// Geht der Browser unerwartet zu, fehlt höchstens das letzte Stück (20 Sekunden); die Aufzeichnung wird beim nächsten Start
// der App als „unterbrochen“ abgeschlossen (schliesseOffeneAb).
import { Ereignisse } from '../geraet/ereignisse.js';
import { packePuls, entpackePuls, packeLage, entpackeLage, packeEkg, entpackeEkg } from '../kern/stuecke.js';
import { fasseZusammen, bildeSchlaege } from '../kern/schlagreihe.js';
import { abschnitte } from '../kern/kennzahlen.js';
import { schlafUebersicht, packeSchlaf, SCHLAF_V } from '../kern/schlaf.js';
import { ruheFenster, packeRuhe, VERFAHREN_NR } from '../kern/anspannung.js';
import { pulsVerteilung, VERTEILUNG_V, zeitzone, andereZone } from '../kern/stunden.js';
import { aufrichtenAusLage, packeAufrichten, AUFRICHTEN_V } from '../kern/aufrichten.js';
import { lageDerAufzeichnung } from '../kern/lage.js';
import { RAND_AUFZEICHNUNG_MS } from '../kern/ekg.js';

const STUECK_MS = 20_000;

export class Rekorder extends Ereignisse {
    #lager; #jetzt; #kopf = null; #abmelden = []; #takt = null; #sichert = Promise.resolve();
    #puffer = { puls: [], lage: [], ekg: [] }; #nr = { puls: 0, lage: 0, ekg: 0 };

    /**
     * @param {{lager:object, jetzt?:()=>number, stueckMs?:number, zaehler?:()=>(number|null)}} o  stueckMs = 0 schaltet den eigenen Takt
     *   ab (Tests rufen sichere() selbst). zaehler: Zählerstand der Quelle, wenn der Puffer genommen wird (null = gerade nicht gültig) –
     *   nach gelungenem Sichern kommt er mit dem Ereignis „gesichert“ zurück (Android-App: was abgeholt UND gesichert ist, app.js).
     */
    constructor({ lager, jetzt = () => Date.now(), stueckMs = STUECK_MS, zaehler = null }) {
        super();
        this.#lager = lager; this.#jetzt = jetzt; this.stueckMs = stueckMs; this.zaehler = zaehler;
    }

    get laeuft() { return this.#kopf !== null; }
    get kopf() { return this.#kopf; }
    get dauerMs() { return this.#kopf ? this.#jetzt() - this.#kopf.beginn : 0; }

    /** Beginnt eine Aufzeichnung an der Quelle. art = freie Bezeichnung („Schlaf“, „Stehen“, …), darf leer sein. */
    async beginne(quelle, { art = '', schlagworte = [], test = null, meditation = null, langzeit = null } = {}) {
        if (this.#kopf) throw new Error('laeuft-schon');
        this.#puffer = { puls: [], lage: [], ekg: [] }; this.#nr = { puls: 0, lage: 0, ekg: 0 };
        this.#kopf = await this.#lager.neueAufzeichnung({
            beginn: this.#jetzt(), ende: null, status: 'laeuft', unterbrochen: false,
            art, schlagworte, notiz: '', marken: [],
            geraet: { ...quelle.geraet }, quelleArt: quelle.art, uebung: quelle.art === 'uebung',
            hat: { abstaende: false, lage: false, ekg: false },
            nachgeliefert: [],    // Zeiträume, deren Nachrichten nachträglich ankamen und eingeordnet wurden (kern/nachordnen.js)
            zusammenfassung: null,
            test,                 // Angaben zu einer geführten Messung (kern/stehtest.js) oder null
            meditation,           // Angaben zu einer geführten Meditation (kern/meditation.js) oder null
            langzeit,             // Langzeit-Aufzeichnung: { zielMs } oder null
        });
        this._haengeAn(quelle);
        this.melde('stand', this.#kopf);
        return this.#kopf;
    }

    _haengeAn(quelle) {
        this.#abmelden = [
            // Werte von vor dem Beginn (etwa ein nach einer Bildschirm-Pause noch zurückgehaltener Stoß) gehören nicht hierher.
            quelle.bei('messung', (m) => { if (m.t < this.#kopf.beginn) return; this.#puffer.puls.push({ t: m.t, puls: m.puls, rr: m.rr }); if (m.rr.length && !this.#kopf.hat.abstaende) this._merke({ abstaende: true }); }),
            quelle.bei('lage', (b) => { this.#puffer.lage.push(b); if (!this.#kopf.hat.lage) this._merke({ lage: true }); }),
            quelle.bei('ekg', (b) => { this.#puffer.ekg.push(b); if (!this.#kopf.hat.ekg) this._merke({ ekg: true }); }),
            quelle.bei('nachgeliefert', (n) => {
                this.#kopf.nachgeliefert = [...(this.#kopf.nachgeliefert ?? []), { von: n.von, bis: n.bis, anzahl: n.anzahl }].slice(-2000);
                this.#lager.aendereAufzeichnung(this.#kopf.id, { nachgeliefert: this.#kopf.nachgeliefert }).catch(() => {});
            }),
            quelle.bei('geraet', (g) => { this.#kopf.geraet = { ...g }; this.#lager.aendereAufzeichnung(this.#kopf.id, { geraet: this.#kopf.geraet }).catch(() => {}); }),
        ];
        if (this.stueckMs > 0) this.#takt = setInterval(() => this.sichere(), this.stueckMs);
    }

    /**
     * Setzt eine unterbrochene Aufzeichnung fort (Seite neu geladen, Browser geschlossen): Die neuen Stücke kommen hinten an, die
     * Zeit dazwischen bleibt eine Lücke ohne Messwerte. Im Kopf steht unter „fortgesetzt“, wann es weiterging (Bericht).
     */
    async setzeFort(quelle, id) {
        if (this.#kopf) throw new Error('laeuft-schon');
        const alt = await this.#lager.liesAufzeichnung(id);
        if (!alt || alt.status === 'laeuft') throw new Error('nicht-fortsetzbar');
        this.#puffer = { puls: [], lage: [], ekg: [] };
        // Höchste vorhandene Nummer + 1 – nicht die Anzahl: Nach einem gescheiterten Sichern können Nummern fehlen, und ein
        // Stück mit schon vergebener Nummer würde Gesichertes überschreiben. Nur Schlüssel lesen, nicht das ganze EKG.
        this.#nr = {
            puls: await this.#lager.naechsteNummer(id, 'puls'),
            lage: await this.#lager.naechsteNummer(id, 'lage'),
            ekg: await this.#lager.naechsteNummer(id, 'ekg'),
        };
        this.#kopf = await this.#lager.aendereAufzeichnung(id, {
            status: 'laeuft', ende: null, unterbrochen: false, zusammenfassung: null,
            fortgesetzt: [...(alt.fortgesetzt ?? []), { um: this.#jetzt(), vorher: alt.ende ?? null }].slice(-200),
        });
        this._haengeAn(quelle);
        this.melde('stand', this.#kopf);
        return this.#kopf;
    }

    _merke(teil) {
        this.#kopf.hat = { ...this.#kopf.hat, ...teil };
        this.#lager.aendereAufzeichnung(this.#kopf.id, { hat: this.#kopf.hat }).catch(() => {});
    }

    /** Schreibt, was sich angesammelt hat, als nächstes Stück in die Ablage. Aufrufe laufen nacheinander. */
    sichere() {
        const kopf = this.#kopf;
        if (!kopf) return this.#sichert;
        this.#sichert = this.#sichert.then(async () => {
            // Den Puffer erst hier nehmen, wenn der vorige Schreibvorgang fertig ist: Was ein gescheiterter zurückgelegt hat,
            // steht so vor dem Neueren und wird in der richtigen Reihenfolge geschrieben.
            const voll = this.#puffer;
            this.#puffer = { puls: [], lage: [], ekg: [] };
            let marke = null;
            try { marke = this.zaehler?.() ?? null; } catch { /* ohne Zählerstand */ }
            // Die Nummer zählt erst nach gelungenem Schreiben weiter, und Geschriebenes wird aus dem Rest genommen: Scheitert eine Art,
            // kommt nur sie (und was danach kam) zurück in den Puffer – nichts wird doppelt gesichert, keine Nummer geht verloren.
            const schreibe = async (art, packe) => {
                if (!voll[art].length) return;
                await this.#lager.schreibeStueck(kopf.id, art, this.#nr[art], packe(voll[art]));
                this.#nr[art]++;
                voll[art] = [];
            };
            try {
                await schreibe('puls', packePuls);
                await schreibe('lage', packeLage);
                await schreibe('ekg', packeEkg);
                this.melde('gesichert', marke);
            } catch (fehler) {
                // Ablage voll oder gesperrt: das Stück zurücklegen und melden – weiter aufnehmen, damit beim nächsten Versuch nichts fehlt.
                this.#puffer = { puls: [...voll.puls, ...this.#puffer.puls], lage: [...voll.lage, ...this.#puffer.lage], ekg: [...voll.ekg, ...this.#puffer.ekg] };
                this.melde('speicherfehler', fehler);
            }
        });
        return this.#sichert;
    }

    /** Setzt eine Marke. t darf in der Vergangenheit liegen („das war vor 5 Minuten“), aber nicht vor dem Beginn. */
    async setzeMarke(text, t = this.#jetzt()) {
        if (!this.#kopf) throw new Error('keine-aufzeichnung');
        const marke = { id: 'm' + this.#jetzt().toString(36) + Math.random().toString(36).slice(2, 6), t: Math.max(this.#kopf.beginn, Math.min(t, this.#jetzt())), text: String(text).trim().slice(0, 200), gesetzt: this.#jetzt() };
        this.#kopf.marken = [...this.#kopf.marken, marke].sort((a, b) => a.t - b.t);
        await this.#lager.aendereAufzeichnung(this.#kopf.id, { marken: this.#kopf.marken });
        this.melde('stand', this.#kopf);
        return marke;
    }

    async benenne({ art, schlagworte, notiz }) {
        if (!this.#kopf) throw new Error('keine-aufzeichnung');
        const teil = {};
        if (art !== undefined) teil.art = String(art).trim().slice(0, 80);
        if (schlagworte !== undefined) teil.schlagworte = schlagworte;
        if (notiz !== undefined) teil.notiz = String(notiz).slice(0, 4000);
        Object.assign(this.#kopf, teil);
        await this.#lager.aendereAufzeichnung(this.#kopf.id, teil);
        this.melde('stand', this.#kopf);
    }

    /** Schreibt die Angaben zur geführten Messung fort (Zeitpunkte, Blutdruck, Abbruch). */
    async setzeTest(test) {
        if (!this.#kopf) throw new Error('keine-aufzeichnung');
        this.#kopf.test = test;
        await this.#lager.aendereAufzeichnung(this.#kopf.id, { test });
    }

    /** Macht die laufende Aufzeichnung zur Langzeit-Aufzeichnung ({ zielMs }, gerechnet ab ihrem Beginn). */
    async setzeLangzeit(langzeit) {
        if (!this.#kopf) throw new Error('keine-aufzeichnung');
        this.#kopf.langzeit = langzeit;
        await this.#lager.aendereAufzeichnung(this.#kopf.id, { langzeit });
        this.melde('stand', this.#kopf);
    }

    /** Schreibt die Angaben zur geführten Meditation fort (Ende, vollständig gehört). */
    async setzeMeditation(meditation) {
        if (!this.#kopf) throw new Error('keine-aufzeichnung');
        this.#kopf.meditation = meditation;
        await this.#lager.aendereAufzeichnung(this.#kopf.id, { meditation });
    }

    /** Beendet die Aufzeichnung, schreibt den Rest und die Zusammenfassung. */
    async beende() {
        const kopf = this.#kopf;
        if (!kopf) return null;
        clearInterval(this.#takt); this.#takt = null;
        for (const ab of this.#abmelden) ab();
        this.#abmelden = [];
        await this.sichere();
        // Scheiterte das letzte Sichern, liegt der Rest wieder im Puffer – noch zweimal versuchen, bevor abgeschlossen wird.
        for (let versuch = 0; versuch < 2 && (this.#puffer.puls.length || this.#puffer.lage.length || this.#puffer.ekg.length); versuch++) await this.sichere();
        this.#kopf = null;
        const ende = this.#jetzt();
        let fertig;
        try { fertig = await schliesseAb(this.#lager, kopf.id, { ende, unterbrochen: false }); }
        catch (fehler) {
            // Abschließen gescheitert (z. B. Speicher voll): wenigstens vermerken, dass der Nutzer beendet hat – sonst gälte sie beim
            // nächsten Start als unterbrochen und würde zum Weitermachen angeboten (Android: von selbst fortgesetzt).
            await this.#lager.aendereAufzeichnung(kopf.id, { beendet: true, ende }).catch(() => {});
            this.melde('stand', null);
            throw fehler;
        }
        this.melde('stand', null);
        return fertig;
    }
}

/**
 * Legt eine fertige Aufzeichnung aus einer Datei einer anderen App an (kern/fremddatei.js). Die Nachrichten sind nachgebildet;
 * im Kopf steht unter „datei“, woher sie kommen und wie die Datei gelesen wurde.
 * @param {object} lager
 * @param {{nachrichten:Array<{t:number,puls:number,rr:number[]}>, beginn:number, art?:string, datei:{name:string, einheit:string, einheitAus:string, spalte:string|null, ausgelassen:number, beginnAus:string}}} o
 * @returns {Promise<object>} der fertige Kopf
 */
export async function legeAusDateiAn(lager, { nachrichten, beginn, art = '', datei }) {
    const kopf = await lager.neueAufzeichnung({
        beginn, ende: nachrichten.at(-1)?.t ?? beginn, status: 'laeuft', unterbrochen: false,       // Ende gleich setzen: liesNachrichten prüft daran
        art: String(art).trim().slice(0, 80), schlagworte: [], notiz: '', marken: [],
        geraet: { name: String(datei.name ?? '').slice(0, 80), hersteller: '', modell: '', firmware: '' },
        quelleArt: 'datei', uebung: false,
        hat: { abstaende: true, lage: false, ekg: false },
        nachgeliefert: [], zusammenfassung: null, test: null, meditation: null, langzeit: null,
        datei: { ...datei, name: String(datei.name ?? '').slice(0, 80) },
    });
    for (let i = 0, nr = 0; i < nachrichten.length; i += 1000, nr++) await lager.schreibeStueck(kopf.id, 'puls', nr, packePuls(nachrichten.slice(i, i + 1000)));
    return schliesseAb(lager, kopf.id, { ende: nachrichten.at(-1)?.t ?? beginn, unterbrochen: false });
}

/** Alle Nachrichten einer Aufzeichnung aus der Ablage. */
export async function liesNachrichten(lager, id) {
    const alle = nachZeit((await lager.liesStuecke(id, 'puls')).flatMap(entpackePuls));        // zur Sicherheit nach Zeit (ältere Stücke)
    // Nachrichten mit einer Zeit weit außerhalb der Aufzeichnung (Uhr des Geräts gesprungen, verfälschte Sicherung) weglassen – wie
    // beim EKG und der Lage (kern/ekg.js). Eine einzige Nachricht aus 1970 ließe sonst Kurven, Stunden und Bericht über Jahrzehnte
    // laufen (am 08.12.2026 so gefunden: der Speicher lief über). Die Rohdaten in der Ablage bleiben, wie sie sind.
    const kopf = await lager.liesAufzeichnung?.(id);
    if (!kopf || !Number.isFinite(kopf.beginn)) return alle;
    // Läuft die Aufzeichnung noch (ende null), keine obere Grenze: sonst fiele nach einer zurückgestellten Uhr alles weg – und eine
    // nach Absturz scheinbar leere Aufzeichnung würde beim Abschließen gelöscht (schliesseOffeneAb).
    const von = kopf.beginn - NACHRICHT_RAND_MS, bis = Number.isFinite(kopf.ende) ? kopf.ende + NACHRICHT_RAND_MS : Infinity;
    return alle[0]?.t >= von && alle.at(-1)?.t <= bis ? alle : alle.filter((n) => n.t >= von && n.t <= bis);
}
const NACHRICHT_RAND_MS = 5 * 60_000;      // großzügig: nachgeholte Nachrichten nach einer Bildschirm-Pause liegen knapp am Rand

/** Alle Einträge des Lagesensors einer Aufzeichnung (Blockmittel mit Bewegungsmaß); leer, wenn keiner lief. */
export async function liesLage(lager, id) {
    return nachZeit((await lager.liesStuecke(id, 'lage')).flatMap(entpackeLage));
}

/**
 * Ordnet Blöcke nach ihrer Zeit, falls sie nicht schon geordnet sind. Gespeichert wird in Ankunftsfolge; nach einer eingefrorenen Seite
 * (Android) oder einem Fortsetzen können Blöcke außer der Reihe stehen – die Auswertung (Ausschnitte, Haltungsverlauf) setzt aber
 * zeitlich geordnete Blöcke voraus. Die Rohdaten in der Ablage bleiben, wie sie ankamen.
 */
export function nachZeit(bloecke) {
    for (let i = 1; i < bloecke.length; i++) if (bloecke[i].t < bloecke[i - 1].t) return bloecke.slice().sort((a, b) => a.t - b.t);
    return bloecke;
}

/** Alle EKG-Blöcke einer Aufzeichnung (Rohsignal in Mikrovolt); leer, wenn kein EKG lief. */
export async function liesEkg(lager, id) {
    return nachZeit((await lager.liesStuecke(id, 'ekg')).flatMap(entpackeEkg));
}

// Längste Aufzeichnung (wie beim Einlesen einer Sicherung, sicherung.js): Springt die Uhr des Geräts während einer Aufzeichnung um
// Monate oder Jahre, endet sie sonst Jahre nach ihrem Beginn – und Ansicht und Bericht liefen über diese ganze Spanne.
const LAENGSTENS_MS = 31 * 86_400_000;
async function schliesseAb(lager, id, { ende, unterbrochen }) {
    const nachrichten = await liesNachrichten(lager, id);
    const beginn = (await lager.liesAufzeichnung?.(id))?.beginn;
    if (Number.isFinite(beginn) && Number.isFinite(ende) && (ende - beginn > LAENGSTENS_MS || ende < beginn)) {
        const letzte = nachrichten.filter((n) => n.t >= beginn && n.t - beginn <= LAENGSTENS_MS).at(-1)?.t;
        ende = letzte ?? beginn;
    }
    const zusammenfassung = fasseZusammen(nachrichten);
    // Scheitert das Lesen der Lage, bleiben Ruhe-Fenster und Verteilung leer und werden beim nächsten Start nachgetragen (ergaenzeRuhe) –
    // nicht mit leerer Lage berechnen und als aktuell speichern.
    const lage = await liesLage(lager, id).catch(() => null);
    const ruhe = lage ? await berechneRuhe(lager, id, nachrichten, lage).catch(() => null) : null;
    const verteilung = lage ? await berechneVerteilung(lager, id, nachrichten, lage).catch(() => null) : null;
    const aufrichten = lage ? await berechneAufrichten(lager, id, nachrichten, lage).catch(() => null) : null;
    const schlaf = lage ? await berechneSchlaf(lager, id, nachrichten, lage, { ...(await lager.liesAufzeichnung?.(id)), beginn, ende: ende ?? zusammenfassung.ende }).catch(() => null) : null;
    return lager.aendereAufzeichnung(id, { status: 'fertig', unterbrochen, ende: ende ?? zusammenfassung.ende ?? null, zusammenfassung, ...(ruhe ? { ruhe } : {}), ...(verteilung ? { verteilung } : {}), ...(aufrichten ? { aufrichten } : {}), ...(schlaf ? { schlaf } : {}) });
}

/** Ruhe-Fenster einer Aufzeichnung für den eigenen üblichen Bereich (kern/anspannung.js) – abgeleitet, jederzeit neu berechenbar. */
export async function berechneRuhe(lager, id, nachrichten = null, lage = null) {
    const test = (await lager.liesAufzeichnung(id))?.test ?? null;          // geführte Ruhemessung ohne Lagesensor (kern/kurztest.js)
    return packeRuhe(ruheFenster(nachrichten ?? await liesNachrichten(lager, id), lage ?? await liesLage(lager, id), test));
}

/** Pulsverteilung je Tag (kern/stunden.js) – abgeleitet, für den Bericht über einen Zeitraum. */
export async function berechneVerteilung(lager, id, nachrichten = null, lage = null) {
    return pulsVerteilung(nachrichten ?? await liesNachrichten(lager, id), lage ?? await liesLage(lager, id));
}

/** Puls nach dem Aufrichten (kern/aufrichten.js) – abgeleitet, für den Bericht über einen Zeitraum; nicht bei „Liegen und Stehen“. */
export async function berechneAufrichten(lager, id, nachrichten = null, lage = null) {
    const kopf = await lager.liesAufzeichnung(id);
    if (kopf?.test?.art === 'stehen' || kopf?.test?.art === 'ablauf') return packeAufrichten([]);
    const n = nachrichten ?? await liesNachrichten(lager, id);
    // Wie Einzelbericht und Einzelansicht: Lage mit falscher Zeit außerhalb der Aufzeichnung zählt nicht.
    const l = lageDerAufzeichnung(lage ?? await liesLage(lager, id), kopf?.beginn ?? -Infinity, kopf?.ende ?? n.at(-1)?.t ?? Infinity, RAND_AUFZEICHNUNG_MS);
    return packeAufrichten(aufrichtenAusLage(n, l));
}

/** Liegezeiten in Ruhe mit Puls und Schwankung (kern/schlaf.js) – abgeleitet, für den Bericht über einen Zeitraum. */
export async function berechneSchlaf(lager, id, nachrichten = null, lage = null, kopf = null) {
    kopf = kopf ?? await lager.liesAufzeichnung(id);
    const n = nachrichten ?? await liesNachrichten(lager, id);
    const l = lageDerAufzeichnung(lage ?? await liesLage(lager, id), kopf?.beginn ?? -Infinity, kopf?.ende ?? n.at(-1)?.t ?? Infinity, RAND_AUFZEICHNUNG_MS);
    const reihe = bildeSchlaege(n);
    const ende = kopf?.ende ?? n.at(-1)?.t;
    const bett = kopf?.langzeit?.nacht && Number.isFinite(kopf.beginn) && Number.isFinite(ende) && ende - kopf.beginn > 3 * 3600_000 ? { von: kopf.beginn, bis: ende } : null;
    return packeSchlaf(schlafUebersicht(n, l, reihe.t.length ? abschnitte(reihe) : [], bett));
}

/**
 * Trägt Ruhe-Fenster und Pulsverteilung bei allen fertigen Aufzeichnungen nach, denen sie fehlen (ältere, eingelesene, anderes Verfahren).
 * @returns {Promise<Array>} alle Köpfe, auf dem neuesten Stand
 */
export async function ergaenzeRuhe(lager) {
    const koepfe = await lager.listeAufzeichnungen(), hierZone = zeitzone();
    for (let i = 0; i < koepfe.length; i++) {
        const kopf = koepfe[i];
        const ohneRuhe = kopf.ruhe?.v !== VERFAHREN_NR, ohneVerteilung = kopf.verteilung?.v !== VERTEILUNG_V || andereZone(kopf.verteilung, kopf.beginn, kopf.ende ?? kopf.beginn, hierZone), ohneAufrichten = kopf.aufrichten?.v !== AUFRICHTEN_V, ohneSchlaf = kopf.schlaf?.v !== SCHLAF_V;
        if (kopf.status !== 'fertig' || (!ohneRuhe && !ohneVerteilung && !ohneAufrichten && !ohneSchlaf)) continue;
        try {
            const nachrichten = await liesNachrichten(lager, kopf.id), lage = await liesLage(lager, kopf.id);
            koepfe[i] = await lager.aendereAufzeichnung(kopf.id, {
                ...(ohneRuhe ? { ruhe: await berechneRuhe(lager, kopf.id, nachrichten, lage) } : {}),
                ...(ohneVerteilung ? { verteilung: await berechneVerteilung(lager, kopf.id, nachrichten, lage) } : {}),
                ...(ohneAufrichten ? { aufrichten: await berechneAufrichten(lager, kopf.id, nachrichten, lage) } : {}),
                ...(ohneSchlaf ? { schlaf: await berechneSchlaf(lager, kopf.id, nachrichten, lage, kopf) } : {}),
            }) ?? kopf;
        } catch { /* beim nächsten Start noch einmal */ }
    }
    return koepfe;
}

/**
 * Beim Start der App: Aufzeichnungen, die noch als laufend dastehen, wurden unterbrochen (Browser geschlossen, Absturz, Akku).
 * Sie werden mit dem abgeschlossen, was gesichert ist. Ganz leere werden entfernt.
 * @returns {Promise<number>} Anzahl abgeschlossener Aufzeichnungen
 */
export async function schliesseOffeneAb(lager) {
    let anzahl = 0;
    for (const kopf of await lager.listeAufzeichnungen()) {
        if (kopf.status !== 'laeuft') continue;
        const nachrichten = await liesNachrichten(lager, kopf.id);
        if (!nachrichten.length && !kopf.marken.length) { await lager.loescheAufzeichnung(kopf.id); continue; }
        // beendet: der Nutzer hatte beendet, nur das Abschließen war gescheitert (Rekorder.beende) – das ist keine Unterbrechung.
        await schliesseAb(lager, kopf.id, { ende: kopf.beendet ? (Number.isFinite(kopf.ende) ? kopf.ende : nachrichten.at(-1)?.t ?? kopf.beginn) : nachrichten.at(-1)?.t ?? kopf.beginn, unterbrochen: !kopf.beendet });
        anzahl++;
    }
    return anzahl;
}
