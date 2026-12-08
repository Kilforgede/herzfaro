// Stundenübersicht einer langen Aufzeichnung (Langzeit-Aufzeichnung): je Uhrstunde niedrigster, mittlerer und höchster Puls aus den
// Pulswerten des Gurts, die Messzeit und – wenn der Lagesensor lief – wie lange die Person lag und wie lange sie aufrecht war.
// Dazu dieselben Werte für Tag (6–22 Uhr) und Nacht (22–6 Uhr). Reine Beschreibung, keine Schwelle, keine Einordnung.
// Grundlage: Berichte von Langzeit-EKGs nennen den Puls über den Tag; die Empfehlung ISHNE-HRS 2017 (wissenschaft.md) stellt
// den Abgleich mit den Beschwerden des Patienten in den Mittelpunkt – der steht im Bericht bei den Marken.
import { haltungAus, RUHE_BIS_MG, ANTEIL_RUHIG, VERWEIL_MS } from './lage.js';

export const STUNDEN_AB_MS = 2 * 3600_000;      // ab dieser Dauer steht die Stundenübersicht im Bericht
const STUNDE = 3600_000, LAGE_HOECHSTENS_MS = 5000, PULS_HOECHSTENS_MS = 3000, PULS_ERSTER_MS = 1000;
// Beginn der Uhrstunde – aus den Minuten gerechnet, damit die doppelte Stunde der Zeitumstellung im Herbst zwei Zeilen bekommt.
// Erst auf ganze Millisekunden abrunden: Zeitpunkte des Lagesensors haben Bruchteile (Mitte eines Blocks) – der Bruchteil blieb sonst
// stehen, und jeder Lage-Eintrag bekam seine eigene „Stunde“ (Bericht mit Hunderten Zeilen). Abziehen statt setMinutes(0): so bleiben
// die beiden gleich benannten Stunden bei der Zeitumstellung im Herbst getrennt.
// Gemerkt je Minute (UTC): innerhalb einer Minute sind Ortsstunde und Minute überall gleich (Zeitzonen weichen um Vielfache von
// 15 Minuten ab) – ein Date je Wert kostete am Zweithandy bei 20 Stunden über eine halbe Sekunde.
let merkMinute = NaN, merkStunde = 0, merkUhr = 0;
const minuteMerken = (t) => {
    const minute = Math.floor(t / 60_000);
    if (minute !== merkMinute) { const d = new Date(minute * 60_000); merkMinute = minute; merkStunde = minute * 60_000 - d.getMinutes() * 60_000; merkUhr = d.getHours(); }
};
const stundeVon = (t) => { minuteMerken(t); return merkStunde; };
const uhrStunde = (t) => { minuteMerken(t); return merkUhr; };
const leer = () => ({ summe: 0, anzahl: 0, messMs: 0, min: Infinity, max: -Infinity, liegendMs: 0, aufrechtMs: 0 });
const fertig = (von, e, mitLage) => ({ von, pulsMin: e.anzahl ? e.min : null, pulsMittel: e.anzahl ? e.summe / e.anzahl : null, pulsMax: e.anzahl ? e.max : null,
    messzeitS: Math.round(e.messMs / 1000), liegendS: mitLage ? Math.round(e.liegendMs / 1000) : null, aufrechtS: mitLage ? Math.round(e.aufrechtMs / 1000) : null });

/**
 * @param {Array<{t:number, puls:number}>} nachrichten  Messzeit = Zeit zwischen aufeinanderfolgenden Nachrichten mit Pulswert (höchstens 3 s je
 *        Nachricht – darüber ist es eine Lücke); so stimmt sie auch für Geräte, die nicht jede Sekunde senden
 * @param {Array<{t:number, x:number, y:number, z:number}>} [lage]  Einträge des Lagesensors
 * @returns {{stunden:Array, tag:object, nacht:object}}  stunden nach Zeit geordnet; tag = 6–22 Uhr, nacht = 22–6 Uhr (Ortszeit)
 */
export function stundenUebersicht(nachrichten, lage = []) {
    const stunden = new Map(), tag = leer(), nacht = leer(), mitLage = lage.length > 0;
    const fuer = (t) => { const von = stundeVon(t); if (!stunden.has(von)) stunden.set(von, leer()); return stunden.get(von); };
    const halb = (t) => { const h = uhrStunde(t); return h >= 6 && h < 22 ? tag : nacht; };
    let vorige = null;
    for (const n of nachrichten) {
        if (!(n.puls > 0)) { vorige = null; continue; }
        const abstand = vorige === null ? PULS_ERSTER_MS : n.t - vorige, mess = abstand > 0 && abstand <= PULS_HOECHSTENS_MS ? abstand : PULS_ERSTER_MS;
        vorige = n.t;
        for (const e of [fuer(n.t), halb(n.t)]) { e.summe += n.puls; e.anzahl++; e.messMs += mess; e.min = Math.min(e.min, n.puls); e.max = Math.max(e.max, n.puls); }
    }
    for (let i = 1; i < lage.length; i++) {
        const dauer = Math.min(LAGE_HOECHSTENS_MS, lage[i].t - lage[i - 1].t), h = haltungAus(lage[i].x, lage[i].y, lage[i].z).haltung;
        if (!h || !(dauer > 0)) continue;
        for (const e of [fuer(lage[i].t), halb(lage[i].t)]) e[h === 'aufrecht' ? 'aufrechtMs' : 'liegendMs'] += dauer;
    }
    return { stunden: [...stunden.entries()].sort(([a], [b]) => a - b).map(([von, e]) => ({ ...fertig(von, e, mitLage), bis: von + STUNDE })), tag: fertig(null, tag, mitLage), nacht: fertig(null, nacht, mitLage) };
}

/** Der längste Schlagabstand, den der Gurt gemeldet hat – nicht über eine Funklücke hinweg. null, wenn es keine Abstände gibt. */
export function laengsterAbstand(reihe, von = -Infinity, bis = Infinity) {
    let bester = null;
    for (let i = 0; i < reihe.t.length; i++) {
        if (reihe.nachLuecke?.[i] || reihe.t[i] < von || reihe.t[i] > bis) continue;
        if (!bester || reihe.rrMs[i] > bester.rrMs) bester = { rrMs: reihe.rrMs[i], t: reihe.t[i] };
    }
    return bester;
}

// Minuten über und unter festen Pulsgrenzen, getrennt nach Lage und Bewegung (wissenschaft.md, Abschnitt 7, Tabelle „Arztbericht“,
// Zeile Tages-/Nachtseite; Grenzen aus Abschnitt 5: schneller Puls in Ruhe über 100 – Sheldon 2015; langsamer Puls wach unter 50 –
// ACC/AHA/HRS-Leitlinie 2018). Gezählt wird nur, nichts gedeutet: im Schlaf ist unter 50 häufig, nach Anstrengung bleibt der Puls
// minutenlang hoch, Extraschläge und Messfehler täuschen beides vor – das steht im Bericht dabei.
// Einteilung je Pulswert (eigene Festlegung aus den Regeln von lage.js, keine veröffentlichte Angabe):
//   – „bewegt“: in den 30 Sekunden davor (VERWEIL_MS) waren weniger als 90 % der Blöcke ruhig (Bewegungsmaß unter 20 Tausendstel g);
//   – sonst die Haltung des nächstgelegenen Blocks: „liegend“ oder „aufrecht-ruhig“;
//   – „ohne Lagesensor“: kein Block näher als 5 Sekunden.
export const PULS_UEBER = 100, PULS_UNTER = 50;
export const GRENZ_ARTEN = ['liegend', 'aufrecht', 'bewegt', 'ohneLage'];

/**
 * Geht die Pulswerte durch und meldet je Wert die Messzeit (ms, wie in stundenUebersicht) und die Art (GRENZ_ARTEN).
 * @param {Array<{t:number, puls:number}>} nachrichten  zeitlich geordnet
 * @param {Array<{t:number, x:number, y:number, z:number, bewegung?:number}>} lage  zeitlich geordnet
 * @param {(n:{t:number,puls:number}, messMs:number, art:string) => void} fn
 */
function jePulswert(nachrichten, lage, fn) {
    let vorige = null, naechster = 0, fensterAnfang = 0, imFenster = 0, ruhigImFenster = 0;
    const ruhig = (e) => !(e.bewegung >= RUHE_BIS_MG);                  // ohne Bewegungsmaß (ältere Einträge) gilt der Block als ruhig
    for (const n of nachrichten) {
        if (!(n.puls > 0)) { vorige = null; continue; }
        const abstand = vorige === null ? PULS_ERSTER_MS : n.t - vorige, mess = abstand > 0 && abstand <= PULS_HOECHSTENS_MS ? abstand : PULS_ERSTER_MS;
        vorige = n.t;
        // Fenster der Lage-Einträge (n.t − 30 s, n.t] nachführen
        while (naechster < lage.length && lage[naechster].t <= n.t) { imFenster++; if (ruhig(lage[naechster])) ruhigImFenster++; naechster++; }
        while (fensterAnfang < naechster && lage[fensterAnfang].t <= n.t - VERWEIL_MS) { imFenster--; if (ruhig(lage[fensterAnfang])) ruhigImFenster--; fensterAnfang++; }
        const davor = lage[naechster - 1], danach = lage[naechster];
        // Haltung vom nächstgelegenen Block, der eine hat (ein Block ohne Schwerkraft-Signal sagt nichts – dann zählt der andere Nachbar).
        const haltung = [davor, danach].filter((e) => e && Math.abs(e.t - n.t) <= LAGE_HOECHSTENS_MS).sort((a, b) => Math.abs(a.t - n.t) - Math.abs(b.t - n.t))
            .map((e) => haltungAus(e.x, e.y, e.z).haltung).find(Boolean) ?? null;
        fn(n, mess, !haltung ? 'ohneLage' : imFenster && ruhigImFenster / imFenster < ANTEIL_RUHIG ? 'bewegt' : haltung);
    }
}

/**
 * @param {Array<{t:number, puls:number}>} nachrichten  zeitlich geordnet; Messzeit je Wert wie in stundenUebersicht
 * @param {Array<{t:number, x:number, y:number, z:number, bewegung?:number}>} [lage]  zeitlich geordnet
 * @returns {{gesamt:{messzeitS:number, ueberS:number, unterS:number}, je:Object<string,{messzeitS:number, ueberS:number, unterS:number}>, mitLage:boolean}}
 */
export function pulsGrenzen(nachrichten, lage = [], { ueber = PULS_UEBER, unter = PULS_UNTER } = {}) {
    const neu = () => ({ messMs: 0, ueberMs: 0, unterMs: 0 }), je = Object.fromEntries(GRENZ_ARTEN.map((a) => [a, neu()])), gesamt = neu();
    jePulswert(nachrichten, lage, (n, mess, art) => {
        for (const e of [je[art], gesamt]) { e.messMs += mess; if (n.puls > ueber) e.ueberMs += mess; if (n.puls < unter) e.unterMs += mess; }
    });
    const fertig = (e) => ({ messzeitS: Math.round(e.messMs / 1000), ueberS: Math.round(e.ueberMs / 1000), unterS: Math.round(e.unterMs / 1000) });
    return { gesamt: fertig(gesamt), je: Object.fromEntries(GRENZ_ARTEN.map((a) => [a, fertig(je[a])])), mitLage: lage.length > 0 };
}

// ── Pulsverteilung je Kalendertag: abgeleitet, im Kopf jeder Aufzeichnung (wie die Ruhe-Fenster) ──
// Für den Bericht über einen Zeitraum: Zeit über/unter einer Grenze je Tag, ohne alle Rohdaten zu laden – und für jede Grenze,
// auch eine später geänderte eigene. Je Tag (Ortszeit) und Art die Sekunden je ganzem Puls (Schläge je Minute).
export const VERTEILUNG_V = 1;
// Die Tage sind Kalendertage der Zeitzone, in der gerechnet wurde – sie steht dabei (tz). Wird eine Sicherung in einer anderen Zeitzone
// eingelesen (oder das Gerät reist), rechnet speicher/rekorder.js ergaenzeRuhe neu (Prüfung 08.12.2026). Ältere ohne tz bleiben.
export const zeitzone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
// Neu gerechnet wird nur, wenn sich die Tage wirklich verschieben: Abstand zur Weltzeit am Anfang und am Ende der Aufzeichnung (om)
// – gleiche Abstände unter anderem Namen (Asia/Calcutta/Asia/Kolkata, Nachbarland gleicher Zeit) kosten nichts (Prüfung 08.12.2026).
export const abstaende = (von, bis) => [new Date(von).getTimezoneOffset(), new Date(bis).getTimezoneOffset()];
/** Muss die Verteilung neu gerechnet werden, weil sie in einer anderen Zeitzone entstand? Ältere ohne Angabe: nein. */
export function andereZone(verteilung, von, bis, hier = zeitzone()) {
    if (!verteilung?.tz || verteilung.tz === hier) return false;
    if (!Array.isArray(verteilung.om)) return true;
    const jetzt = abstaende(von, bis);
    return jetzt[0] !== verteilung.om[0] || jetzt[1] !== verteilung.om[1];
}
const tagDer = (t) => { const d = new Date(t), zwei = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`; };

/** @returns {{v:number, tage:Object<string, Object<string, Array<[number, number]>>>}}  [Puls, Sekunden], aufsteigend nach Puls */
export function pulsVerteilung(nachrichten, lage = []) {
    const von = nachrichten.length ? nachrichten[0].t : 0, bis = nachrichten.length ? nachrichten[nachrichten.length - 1].t : 0;
    const tage = new Map();
    jePulswert(nachrichten, lage, (n, mess, art) => {
        const tag = tagDer(n.t);
        if (!tage.has(tag)) tage.set(tag, new Map());
        const arten = tage.get(tag);
        if (!arten.has(art)) arten.set(art, new Map());
        const puls = Math.round(n.puls), eimer = arten.get(art);
        eimer.set(puls, (eimer.get(puls) ?? 0) + mess);
    });
    const aus = {};
    for (const [tag, arten] of tage) {
        aus[tag] = {};
        for (const [art, eimer] of arten) aus[tag][art] = [...eimer.entries()].sort(([a], [b]) => a - b).map(([puls, ms]) => [puls, Math.round(ms / 1000)]).filter(([, sek]) => sek > 0);
    }
    return { v: VERTEILUNG_V, tz: zeitzone(), om: abstaende(von, bis), tage: aus };
}

/**
 * Zeit über/unter Grenzen je Tag aus den Verteilungen mehrerer Aufzeichnungen.
 * @param {Array<{v:number, tage:object}>} verteilungen
 * @returns {Map<string, {messS:number, ueberS:number, unterS:number, eigenS:number|null}>}  je Tag „JJJJ-MM-TT“
 */
export function grenzenJeTag(verteilungen, { ueber = PULS_UEBER, unter = PULS_UNTER, eigene = null } = {}) {
    const aus = new Map();
    for (const v of verteilungen) {
        if (v?.v !== VERTEILUNG_V) continue;
        for (const [tag, arten] of Object.entries(v.tage)) {
            const e = aus.get(tag) ?? { messS: 0, ueberS: 0, unterS: 0, eigenS: eigene ? 0 : null };
            for (const paare of Object.values(arten)) for (const [puls, sek] of paare) {
                e.messS += sek;
                if (puls > ueber) e.ueberS += sek;
                if (puls < unter) e.unterS += sek;
                if (eigene && puls > eigene) e.eigenS += sek;
            }
            aus.set(tag, e);
        }
    }
    return aus;
}

/** Pulsverteilung aus einer Sicherung prüfen: nur bekannte Arten, Tage „JJJJ-MM-TT“, ganze Zahlen; sonst null (wird neu berechnet). */
export function saeubereVerteilung(roh) {
    if (roh?.v !== VERTEILUNG_V || !roh.tage || typeof roh.tage !== 'object') return null;
    const tage = {}, eintraege = Object.entries(roh.tage);
    if (eintraege.length > 400) return null;
    for (const [tag, arten] of eintraege) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tag) || !arten || typeof arten !== 'object') return null;
        tage[tag] = {};
        for (const [art, paare] of Object.entries(arten)) {
            if (!GRENZ_ARTEN.includes(art) || !Array.isArray(paare) || paare.length > 300) return null;
            if (!paare.every((p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && p[0] > 0 && p[0] <= 65_535 && Number.isInteger(p[1]) && p[1] >= 0 && p[1] <= 86_400)) return null;
            tage[tag][art] = paare.map(([puls, sek]) => [puls, sek]);
        }
    }
    const om = Array.isArray(roh.om) && roh.om.length === 2 && roh.om.every((m) => Number.isInteger(m) && Math.abs(m) <= 1440) ? { om: [roh.om[0], roh.om[1]] } : {};
    return { v: VERTEILUNG_V, ...(typeof roh.tz === 'string' && roh.tz.length <= 64 ? { tz: roh.tz } : {}), ...om, tage };
}
