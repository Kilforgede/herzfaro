// Liegezeit nach Hayano & Yuda 2022 (kern/schlaf.js): liegend und ruhig (< 10 Tausendstel g) über mehr als 3 h, Unterbrechungen
// unter 3 min überbrückt – und die Messwerte darin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { liegezeiten, nachtwerte, MINDEST_MS } from '../app/js/kern/schlaf.js';

const MIN = 60_000, STD = 3600_000;
const T0 = Date.UTC(2026, 11, 7, 21, 0);
// Lage-Blöcke je Sekunde: liegend = Längsachse waagerecht (x klein), aufrecht = x groß
function lage(abschnitte) {
    const aus = [];
    let t = T0;
    for (const { dauer, haltung = 'liegend', bewegung = 3, ohne = false } of abschnitte) {
        for (const ende = t + dauer; t < ende; t += 1000) {
            if (ohne) continue;
            aus.push(haltung === 'liegend' ? { t, x: 50, y: 0, z: 990, bewegung } : { t, x: 980, y: 0, z: 150, bewegung });
        }
    }
    return aus;
}

test('Schlaf: eine ruhige Nacht ist eine Liegezeit', () => {
    const z = liegezeiten(lage([{ dauer: 30 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 7 * STD }, { dauer: 20 * MIN, haltung: 'aufrecht', bewegung: 30 }]));
    assert.equal(z.length, 1);
    assert.equal(z[0].von, T0 + 30 * MIN);
    assert.equal(z[0].bis, T0 + 30 * MIN + 7 * STD);
    assert.deepEqual(z[0].unterbrechungen, []);
});

test('Schlaf: kurz aufstehen (unter 3 min) wird überbrückt, länger trennt; kurze Liegezeiten zählen nicht', () => {
    const kurz = liegezeiten(lage([{ dauer: 3 * STD }, { dauer: 2 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 3 * STD }]));
    assert.equal(kurz.length, 1);
    assert.equal(kurz[0].unterbrechungen.length, 1);
    assert.equal(kurz[0].unterbrechungen[0].aufrecht, true);
    assert.equal(kurz[0].unterbrechungen[0].bis - kurz[0].unterbrechungen[0].von, 2 * MIN);
    const lang = liegezeiten(lage([{ dauer: 4 * STD }, { dauer: 10 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 2 * STD }]));
    assert.equal(lang.length, 1, 'die zweite Liegezeit ist kürzer als 3 h');
    assert.equal(lang[0].bis - lang[0].von, 4 * STD);
    assert.equal(liegezeiten(lage([{ dauer: MINDEST_MS }])).length, 0, 'genau 3 h ist nicht mehr als 3 h');
});

test('Schlaf: unruhiges Liegen unterbricht – kurz überbrückt und gezählt; Lücken ohne Werte unter 3 min überbrückt', () => {
    const z = liegezeiten(lage([{ dauer: 2 * STD }, { dauer: 2 * MIN, bewegung: 40 }, { dauer: 2 * STD }, { dauer: 2 * MIN, ohne: true }, { dauer: STD }]));
    assert.equal(z.length, 1);
    assert.equal(z[0].unruhigMin, 2);
    assert.equal(z[0].unterbrechungen.length, 2);
    assert.ok(z[0].unterbrechungen.every((u) => !u.aufrecht));
    assert.equal(z[0].bis - z[0].von, 5 * STD + 4 * MIN);
    assert.equal(liegezeiten(lage([{ dauer: 2 * STD }, { dauer: 5 * MIN, ohne: true }, { dauer: 2 * STD }])).length, 0, 'längere Lücke trennt');
    assert.deepEqual(liegezeiten([]), []);
});

test('Schlaf: Messwerte in der Liegezeit – Mittel, niedrigstes Ein-Minuten-Mittel, RMSSD aus guten 5-min-Abschnitten', () => {
    const von = T0, bis = T0 + 4 * STD, nachrichten = [];
    for (let t = von - 10 * MIN; t < bis + 10 * MIN; t += 1000) {
        const inNacht = t >= von && t < bis;
        nachrichten.push({ t, puls: !inNacht ? 90 : t >= von + 2 * STD && t < von + 2 * STD + MIN ? 48 : 60 });
    }
    const abschnitte5 = [
        { von, bis: von + 5 * MIN, rmssd: 40, guete: 'gut' },
        { von: von + 5 * MIN, bis: von + 10 * MIN, rmssd: 90, guete: 'nicht-auswertbar' },
        { von: von + 10 * MIN, bis: von + 15 * MIN, rmssd: 50, guete: 'gut' },
        { von: bis - 2 * MIN, bis: bis + 3 * MIN, rmssd: 10, guete: 'gut' },       // ragt hinaus: zählt nicht
    ];
    const w = nachtwerte(nachrichten, abschnitte5, von, bis);
    assert.equal(w.pulsTiefstMinute, 48);
    assert.equal(w.tiefstUm, von + 2 * STD);
    assert.ok(Math.abs(w.pulsMittel - (60 * (4 * 60 - 1) + 48) / (4 * 60)) < 0.01);
    assert.equal(w.rmssdMittel, 45);
    assert.equal(w.rmssdAbschnitte, 2);
    assert.deepEqual(nachtwerte([], [], von, bis), { pulsMittel: null, pulsTiefstMinute: null, tiefstUm: null, rmssdMittel: null, rmssdAbschnitte: 0 });
});

test('Schlaf: Abschnitt im Bericht – automatisch über 3 h, ohne Lagesensor ein Satz warum, sonst Liegezeit mit Messwerten', async () => {
    const { schlafProtokoll } = await import('../app/js/bericht.js');
    const nachrichten = [];
    for (let t = T0; t < T0 + 8 * STD; t += 1000) nachrichten.push({ t, puls: 60, rr: [1000] });
    const kopf = { beginn: T0, ende: T0 + 8 * STD, marken: [] };
    assert.equal(schlafProtokoll({ ...kopf, ende: T0 + 2 * STD }, nachrichten.slice(0, 7200), []), null, 'kurze Aufzeichnung: kein Abschnitt');
    const ohne = schlafProtokoll(kopf, nachrichten, []);
    assert.equal(ohne.zeilen.length, 1);
    assert.match(ohne.zeilen[0][1], /Lagesensor|position sensor/);
    const mit = schlafProtokoll(kopf, nachrichten, lage([{ dauer: 30 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 6 * STD }, { dauer: 90 * MIN, haltung: 'aufrecht', bewegung: 30 }]));
    assert.equal(mit.zeilen.length, 5);
    assert.ok(mit.text.length === 2 && mit.text[0].includes('Hayano'));
    assert.ok(mit.zeilen.every(([was, wert]) => was && wert && !/undefined|NaN|\{/.test(wert)), JSON.stringify(mit.zeilen));
});

test('Schlaf: mit Schlafphasen-Modell je Liegezeit eine Zeile „Schlafphasen (Schätzung)“, ein Bild und die Prüfwerte im Verfahren', async () => {
    const { schlafProtokoll } = await import('../app/js/bericht.js');
    const { ladeModell } = await import('../app/js/kern/schlafphasen.js');
    const { readFileSync } = await import('node:fs');
    const modell = ladeModell(JSON.parse(readFileSync(new URL('../app/daten/schlafmodell.json', import.meta.url))));
    const nachrichten = [];
    let schlag = T0;
    for (let s = 1; s <= 8 * 3600; s++) {
        const t = T0 + s * 1000, rr = [];
        while (schlag + 950 + 60 * Math.sin(schlag / 7000) <= t) { const ab = Math.round(950 + 60 * Math.sin(schlag / 7000)); schlag += ab; rr.push(Math.round(ab * 1.024)); }
        nachrichten.push({ t, puls: 63, rr });
    }
    const kopf = { beginn: T0, ende: T0 + 8 * STD, marken: [] };
    const p = schlafProtokoll(kopf, nachrichten, lage([{ dauer: 30 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 7 * STD }]), undefined, modell);
    const zeile = p.zeilen.find(([was]) => /Schlafphasen|Sleep stages/.test(was));
    assert.ok(zeile, JSON.stringify(p.zeilen));
    assert.equal(p.bilder.length, 1);
    assert.ok(p.text.some((x) => x.includes('Haaglanden') && x.includes('Kappa') || x.includes('kappa')));
    assert.ok(!/undefined|NaN|\{/.test(zeile[1]), zeile[1]);
    const ohne = schlafProtokoll(kopf, nachrichten, lage([{ dauer: 30 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 7 * STD }]));
    assert.equal(ohne.bilder.length, 0, 'ohne Modell keine Phasen');
});

test('Schlaf: Kurzfassung im Kopf – packen, säubern (Sicherung), entpacken; Rekorder legt sie ab; Zeitraum-Bericht zeigt je Nacht eine Zeile', async () => {
    const { schlafUebersicht, packeSchlaf, saeubereSchlaf, entpackeSchlaf, SCHLAF_V } = await import('../app/js/kern/schlaf.js');
    const nachrichten = [];
    for (let t = T0; t < T0 + 8 * STD; t += 1000) nachrichten.push({ t, puls: 60, rr: [] });
    const l = lage([{ dauer: 30 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 3 * STD }, { dauer: 2 * MIN, haltung: 'aufrecht', bewegung: 30 }, { dauer: 3 * STD }, { dauer: 60 * MIN, haltung: 'aufrecht', bewegung: 30 }]);
    const u = schlafUebersicht(nachrichten, l);
    assert.equal(u.length, 1);
    assert.equal(u[0].aufgestanden.length, 1);
    const gepackt = packeSchlaf(u);
    assert.deepEqual(saeubereSchlaf(JSON.parse(JSON.stringify(gepackt))), gepackt);
    assert.equal(saeubereSchlaf({ v: SCHLAF_V, liste: [[1, 0, 0, null, null, null, null, 0, []]] }), null, 'Ende vor Beginn');
    assert.equal(saeubereSchlaf({ v: SCHLAF_V, liste: [[0, 1, 'x', null, null, null, null, 0, []]] }), null);
    assert.equal(saeubereSchlaf({ v: 99, liste: [] }), null);
    const e = entpackeSchlaf(gepackt)[0];
    assert.equal(e.von, u[0].von); assert.equal(e.pulsMittel, 60); assert.deepEqual(e.aufgestanden, u[0].aufgestanden);

    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const kopf = { id: 'a', beginn: T0, ende: T0 + 8 * STD, status: 'fertig', marken: [], art: '', schlagworte: [], hat: { lage: true }, zusammenfassung: { dauerS: 8 * 3600 }, schlaf: gepackt };
    const b = baueZeitraumBericht([kopf], { von: T0 - STD, bis: T0 + 24 * STD });
    const teil = (b.abschnitte ?? b.teile).find((x) => x.titel === 'Schlaf (geschätzt aus Liegen und Ruhe)' || x.titel === 'Sleep (estimated from lying still)');
    assert.ok(teil, 'Abschnitt Schlaf fehlt');
    assert.equal(teil.tabelle.zeilen.length, 1);
    assert.ok(teil.tabelle.zeilen[0].every((z) => !/undefined|NaN/.test(z)), JSON.stringify(teil.tabelle.zeilen[0]));
});

test('Schlaf aufzeichnen: Kennzeichen „nacht“ übersteht die Sicherung, der Bericht nennt die Art', async () => {
    const { SpeicherLager } = await import('../app/js/speicher/lager.js');
    const { sichere, liesEin } = await import('../app/js/speicher/sicherung.js');
    const { baueBericht } = await import('../app/js/bericht.js');
    const a = await new SpeicherLager().oeffne();
    const kopf = await a.neueAufzeichnung({ beginn: T0, ende: T0 + 8 * STD, status: 'fertig', unterbrochen: false, marken: [], art: 'Schlaf', hat: {}, langzeit: { zielMs: 12 * STD, nacht: true } });
    const { bytes } = await sichere(a);
    const b = await new SpeicherLager().oeffne();
    await liesEin(b, bytes);
    const zurueck = (await b.listeAufzeichnungen())[0];
    assert.deepEqual(zurueck.langzeit, { zielMs: 12 * STD, nacht: true });
    const bericht = baueBericht(zurueck, [{ t: T0 + 1000, puls: 60, rr: [] }]);
    const text = JSON.stringify(bericht.abschnitte ?? bericht);
    assert.ok(/Schlaf-Aufzeichnung|Sleep recording/.test(text), 'Art im Bericht');
    assert.ok(kopf.id);
});

test('Schlaf aufzeichnen ohne Lagesensor: ganze Aufzeichnung als Zeit im Bett, ohne Aufstehen und Unruhe; übersteht Packen und Säubern', async () => {
    const { schlafProtokoll } = await import('../app/js/bericht.js');
    const { schlafUebersicht, packeSchlaf, saeubereSchlaf, entpackeSchlaf } = await import('../app/js/kern/schlaf.js');
    const nachrichten = [];
    for (let t = T0; t < T0 + 7 * STD; t += 1000) nachrichten.push({ t, puls: 58, rr: [] });
    const kopf = { beginn: T0, ende: T0 + 7 * STD, marken: [], langzeit: { zielMs: 12 * STD, nacht: true } };
    const p = schlafProtokoll(kopf, nachrichten, []);
    assert.match(p.zeilen[0][0], /Zeit im Bett|Time in bed/);
    assert.ok(!p.zeilen.some(([was]) => /aufgestanden|Unruhig|Got up|Restless/.test(was)));
    assert.equal(p.zeilen.find(([was]) => /Puls|Heart rate/.test(was))[1].startsWith('Mittel 58') || p.zeilen.find(([was]) => /Puls|Heart rate/.test(was))[1].startsWith('mean 58'), true);
    assert.equal(schlafProtokoll({ ...kopf, langzeit: null }, nachrichten, []).zeilen.length, 1, 'ohne Schlaf-Aufzeichnung: nur der Satz, warum');
    const g = packeSchlaf(schlafUebersicht(nachrichten, [], [], { von: T0, bis: T0 + 7 * STD }));
    const s = saeubereSchlaf(JSON.parse(JSON.stringify(g)));
    assert.deepEqual(s, g);
    const e = entpackeSchlaf(s)[0];
    assert.equal(e.imBett, true); assert.equal(e.aufgestanden, null); assert.equal(e.unruhigMin, null);
    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const k = { id: 'b', beginn: T0, ende: T0 + 7 * STD, status: 'fertig', marken: [], art: 'Schlaf', schlagworte: [], hat: {}, zusammenfassung: { dauerS: 7 * 3600 }, schlaf: g };
    const b = baueZeitraumBericht([k], { von: T0 - STD, bis: T0 + 24 * STD });
    const teil = (b.abschnitte ?? b.teile).find((x) => /^Schlaf|^Sleep/.test(x.titel));
    assert.ok(teil.tabelle.zeilen[0].every((z) => !/undefined|NaN/.test(z)), JSON.stringify(teil.tabelle.zeilen[0]));
});

test('Schlaf: vorberechnete Phasen (Oberfläche, Hintergrund-Faden) ergeben dasselbe Protokoll; schlafZeiten nennt dieselben Liegezeiten', async () => {
    const { schlafZeiten, schlafProtokoll } = await import('../app/js/bericht.js');
    const { ladeModell, phasenImZeitraum } = await import('../app/js/kern/schlafphasen.js');
    const { readFileSync } = await import('node:fs');
    const modell = ladeModell(JSON.parse(readFileSync(new URL('../app/daten/schlafmodell.json', import.meta.url))));
    const beginn = new Date(2026, 11, 7, 22, 0).getTime(), bis = beginn + 5 * 3600_000;
    const kopf = { beginn, ende: bis, langzeit: { nacht: true }, hat: { abstaende: true } };
    const nachrichten = [];
    for (let t = beginn, k = 0; t < bis; k++) { const rr = Math.round(950 + 60 * Math.sin(k / 9)); nachrichten.push({ t, puls: Math.round(60000 / rr), rr: [rr] }); t += rr; }
    const { bildeSchlaege } = await import('../app/js/kern/schlagreihe.js');
    const reihe = bildeSchlaege(nachrichten);
    const zeiten = schlafZeiten(kopf, nachrichten, []);
    assert.equal(zeiten.length, 1);
    const vorher = new Map(zeiten.map((z) => [`${z.von}|${z.bis}`, phasenImZeitraum(modell, reihe, z.von, z.bis)]));
    const direkt = schlafProtokoll(kopf, nachrichten, [], reihe, modell);
    const mit = schlafProtokoll(kopf, nachrichten, [], reihe, modell, vorher);
    assert.deepEqual(mit.zeilen, direkt.zeilen);
    assert.equal(mit.bilder.length, 1);
    assert.equal(mit.bilder[0].phasen, vorher.get(`${zeiten[0].von}|${zeiten[0].bis}`), 'die vorberechneten werden genommen');
});

test('Zeitraum-Bericht: gespeicherte Schlafphasen je Nacht als Spalte, fehlende Nacht mit Strich und Hinweis', async () => {
    const { baueZeitraumBericht } = await import('../app/js/bericht-zeitraum.js');
    const { ladeModell, modellKennung, packePhasen } = await import('../app/js/kern/schlafphasen.js');
    const { packeSchlaf } = await import('../app/js/kern/schlaf.js');
    const { readFileSync } = await import('node:fs');
    const modell = ladeModell(JSON.parse(readFileSync(new URL('../app/daten/schlafmodell.json', import.meta.url))));
    const nacht = (tag) => { const von = new Date(2026, 11, tag, 23, 0).getTime(); return { von, bis: von + 7 * 3600_000 }; };
    const kopfMit = (tag, mitPhasen) => {
        const { von, bis } = nacht(tag);
        const epochen = new Uint8Array(840); epochen.fill(1, 0, 600); epochen.fill(3, 600, 780); epochen.fill(0, 780);   // 5 h leicht, 1,5 h REM, 30 min wach
        return { id: 'n' + tag, status: 'fertig', beginn: von - 600_000, ende: bis + 600_000, marken: [], zusammenfassung: { dauerS: 8 * 3600 },
            schlaf: packeSchlaf([{ von, bis, aufgestanden: [], unruhigMin: 0, pulsMittel: 55, pulsTiefstMinute: 48, tiefstUm: von + 3600_000, rmssdMittel: 40, rmssdAbschnitte: 80 }]),
            ...(mitPhasen ? { schlafphasen: { v: modellKennung(modell), n: 1, liste: [packePhasen(von, bis, { anteilGueltig: 0.97, epochen })] } } : {}) };
    };
    const koepfe = [kopfMit(5, true), kopfMit(6, false)];
    const b = baueZeitraumBericht(koepfe, { von: new Date(2026, 11, 5).getTime(), bis: new Date(2026, 11, 8).getTime(), jetzt: new Date(2026, 11, 8).getTime(), schlafmodell: modell });
    const teil = b.abschnitte.find((x) => /Schlaf/.test(x.titel));
    const spalte = teil.tabelle.kopf.indexOf('Schlafphasen (Schätzung)');
    assert.ok(spalte > 0, 'Spalte da');
    assert.equal(teil.tabelle.zeilen[0][spalte], 'wach 30 min · REM 1 h 30 min · Nicht-REM 5 h 00 min');
    assert.equal(teil.tabelle.zeilen[1][spalte], '–');
    assert.ok(teil.erklaerung.some((x) => x.includes('noch nicht geöffnet')));
    // Ohne Modell (oder anderes Modell): keine Spalte, der alte Hinweis
    const ohne = baueZeitraumBericht(koepfe, { von: new Date(2026, 11, 5).getTime(), bis: new Date(2026, 11, 8).getTime(), jetzt: new Date(2026, 11, 8).getTime() });
    assert.equal(ohne.abschnitte.find((x) => /Schlaf/.test(x.titel)).tabelle.kopf.indexOf('Schlafphasen (Schätzung)'), -1);
});
