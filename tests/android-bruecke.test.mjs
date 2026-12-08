// Prüft die Brücke zur Android-App: navigator.bluetooth, nachgebildet über eine Attrappe der nativen Seite – und dass
// geraet/bluetooth.js damit UNVERÄNDERT läuft (Verbinden, Puls mit Schlagabständen, Akku, Abriss).
import test from 'node:test';
import assert from 'node:assert/strict';
import { baueBluetooth, volleUuid, zuBase64, ausBase64, holeAb, hoererLaufen, aufwachen } from '../app/js/geraet/android-bruecke.js';
import { BluetoothGurt } from '../app/js/geraet/bluetooth.js';

const HR = volleUuid('heart_rate'), HRM = volleUuid('heart_rate_measurement');
const AKKU = volleUuid('battery_service'), AKKU_STAND = volleUuid('battery_level');
const warteKurz = () => new Promise((ok) => setTimeout(ok, 0));

// Attrappe der nativen Seite: ein Gurt mit Puls-Dienst und Akku, ohne Geräteangaben und ohne Polar-Zusatz.
function attrappe({ waehleFehler = null, wartend = null, verbindeFehler = null } = {}) {
    const aufrufe = [];
    const dienste = { [HR]: [HRM], [AKKU]: [AKKU_STAND] };
    let empfang;
    const bruecke = {
        verfuegbar: () => true,
        ...(wartend ? { hole: () => JSON.stringify(wartend.splice(0)) } : {}),
        aufruf(json) {
            const a = JSON.parse(json);
            aufrufe.push(a);
            const antworte = (fehler, ergebnis = null) => setTimeout(() => empfang.antwort(a.id, fehler, ergebnis), 0);
            switch (a.art) {
                case 'bekannte': return antworte(null, [{ id: 'AA:BB', name: 'Gurt 1' }]);
                case 'waehle': return waehleFehler ? antworte(waehleFehler) : antworte(null, { id: 'AA:BB', name: 'Gurt 1' });
                case 'verbinde': return antworte(verbindeFehler ? verbindeFehler() : null);
                case 'trenne': return antworte(null);
                case 'hat': return antworte(dienste[a.dienst] && (a.merkmal === null || dienste[a.dienst].includes(a.merkmal)) ? null : 'NotFoundError');
                case 'lies': return antworte(null, zuBase64(Uint8Array.of(87)));
                case 'melde': case 'schreibe': return antworte(null);
                default: return antworte('NotSupportedError');
            }
        },
    };
    const gebaut = baueBluetooth(bruecke);
    empfang = gebaut.empfang;
    return { ...gebaut, aufrufe };
}

test('Android-Brücke: Namen werden zu vollen UUIDs, Base64 hin und zurück', () => {
    assert.equal(volleUuid('heart_rate'), '0000180d-0000-1000-8000-00805f9b34fb');
    assert.equal(volleUuid(0x2a37), '00002a37-0000-1000-8000-00805f9b34fb');
    assert.equal(volleUuid('FB005C80-02E7-F387-1CAD-8ACD2D8DF0C8'), 'fb005c80-02e7-f387-1cad-8acd2d8df0c8');
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    assert.deepEqual(ausBase64(zuBase64(bytes)), bytes);
});

test('Android-Brücke: bluetooth.js verbindet, liest Akku und bekommt Puls mit Schlagabständen', async () => {
    const { bluetooth, empfang, aufrufe } = attrappe();
    const gurt = new BluetoothGurt({ bluetooth });
    const messungen = [], zustaende = [];
    gurt.bei('messung', (m) => messungen.push(m));
    gurt.bei('zustand', (z) => zustaende.push(z));
    await gurt.verbinden();
    assert.equal(zustaende.at(-1), 'verbunden');
    assert.equal(gurt.geraet.name, 'Gurt 1');
    assert.equal(gurt.akku, 87);
    assert.equal(gurt.faehigkeiten.ekg, 'nein');
    assert.deepEqual(aufrufe.find((a) => a.art === 'waehle').dienste, [HR]);
    assert.ok(aufrufe.some((a) => a.art === 'melde' && a.merkmal === HRM && a.an === true));

    // Puls 72, ein Schlagabstand 850/1024 s (Merker 0x10: Schlagabstände folgen)
    for (let i = 0; i < 3; i++) empfang.ereignis({ art: 'wert', dienst: HR, merkmal: HRM, wert: zuBase64(Uint8Array.of(0x10, 72, 850 & 0xff, 850 >> 8)) });
    await new Promise((ok) => setTimeout(ok, 700));      // der Gurt-Empfang hält den Anfang kurz zurück (kern/nachordnen.js)
    assert.ok(messungen.length >= 1);
    assert.equal(messungen[0].puls, 72);
    assert.deepEqual(messungen[0].rr, [850]);
    await gurt.trennen();
});

test('Android-Brücke: Abriss meldet gattserverdisconnected, abgebrochene Wahl NotFoundError', async () => {
    const { bluetooth, empfang } = attrappe();
    const geraet = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] });
    await geraet.gatt.connect();
    let getrennt = 0;
    geraet.addEventListener('gattserverdisconnected', () => getrennt++);
    empfang.ereignis({ art: 'getrennt', id: 'AA:BB' });
    await warteKurz();
    assert.equal(getrennt, 1);
    assert.equal(geraet.gatt.connected, false);

    const abgebrochen = attrappe({ waehleFehler: 'NotFoundError' });
    await assert.rejects(abgebrochen.bluetooth.requestDevice({ acceptAllDevices: true }), (f) => f.name === 'NotFoundError');
});

test('Android-Brücke: Ankunftszeit aus der App gilt – ein Stoß nach Pause behält die echten Zeiten', async () => {
    const { bluetooth, empfang } = attrappe();
    let uhr = 1_700_000_000_000;
    const gurt = new BluetoothGurt({ bluetooth, jetzt: () => uhr });
    const messungen = [];
    gurt.bei('messung', (m) => messungen.push(m));
    await gurt.verbinden();
    // Die Seite war eingefroren: 30 Nachrichten kommen in einem Augenblick an, die App hat sie aber im Sekundentakt empfangen.
    uhr += 31_000;
    const beginn = uhr - 30_000;
    for (let i = 0; i < 30; i++) {
        empfang.ereignis({ art: 'wert', dienst: HR, merkmal: HRM, t: beginn + i * 1000, wert: zuBase64(Uint8Array.of(0x10, 60, 1024 & 0xff, 1024 >> 8)) });
    }
    await new Promise((ok) => setTimeout(ok, 700));
    gurt.gibNachgeholtesFrei();
    assert.equal(messungen.length, 30);
    messungen.forEach((m, i) => assert.equal(m.t, beginn + i * 1000));
    await gurt.trennen();
});

test('Android-Brücke: Warteschlange – nach einer Pause kommen Werte und Abriss in der richtigen Reihenfolge an', async () => {
    const { bluetooth, empfang } = attrappe();
    let uhr = 1_700_000_000_000;
    const gurt = new BluetoothGurt({ bluetooth, jetzt: () => uhr, warte: () => new Promise(() => {}) });   // kein Wiederverbinden im Test
    const messungen = [], zustaende = [];
    gurt.bei('messung', (m) => messungen.push(m));
    gurt.bei('zustand', (z) => zustaende.push(z));
    await gurt.verbinden();
    // In der App gesammelt, während die Seite eingefroren war: 20 Werte, dann der Abriss
    uhr += 25_000;
    const beginn = uhr - 24_000;
    const wartend = [];
    for (let i = 0; i < 20; i++) wartend.push({ art: 'wert', dienst: HR, merkmal: HRM, t: beginn + i * 1000, wert: zuBase64(Uint8Array.of(0x10, 62, 1000 & 0xff, 1000 >> 8)) });
    wartend.push({ art: 'getrennt', id: 'AA:BB' });
    let inhalt = JSON.stringify(wartend);
    const bruecke = { hole: () => { const r = inhalt; inhalt = '[]'; return r; } };
    assert.equal(holeAb(bruecke, empfang), 21);
    assert.equal(holeAb(bruecke, empfang), 0, 'danach ist die Warteschlange leer');
    assert.equal(messungen.length, 20, 'beim Abriss wird alles Zurückgehaltene weitergegeben');
    assert.equal(messungen[0].t, beginn);
    assert.equal(zustaende.at(-1), 'unterbrochen');
    // Kaputte Antwort der App: nichts passiert
    assert.equal(holeAb({ hole: () => 'kein json' }, empfang), 0);
    assert.equal(holeAb({}, empfang), 0);
});

test('Android-Brücke: Warteschlange in Portionen; Neuverbinden verwirft eine späte Abriss-Meldung der alten Verbindung', async () => {
    const { bluetooth, empfang, aufrufe } = attrappe();
    // Portionen: drei Aufrufe mit Inhalt, dann leer
    const portionen = [[{ art: 'x' }, { art: 'x' }], [{ art: 'x' }], []];
    const gesehen = [];
    assert.equal(holeAb({ hole: () => JSON.stringify(portionen.shift() ?? []) }, { ereignis: (e) => gesehen.push(e) }), 3);
    assert.equal(gesehen.length, 3);
    // Neuverbinden: Die App hält noch ein „getrennt“ der alten Verbindung – es darf die neue nicht stören
    const gurt = new BluetoothGurt({ bluetooth });
    const zustaende = [];
    gurt.bei('zustand', (z) => zustaende.push(z));
    await gurt.verbinden();
    assert.equal(gurt.zustand, 'verbunden');
    assert.ok(!aufrufe.some((a) => a.art === 'trenne'));
    gurt._pruefeStille();          // nichts passiert (eben verbunden)
    assert.equal(gurt.zustand, 'verbunden');
    await gurt.trennen();
    assert.ok(aufrufe.some((a) => a.art === 'trenne' && !a.dienstBleibt), 'gewolltes Trennen beendet auch den Dienst');
});

test('Android-Brücke: nach der Stille-Prüfung verbindet die Seite neu – ein verspätetes „getrennt“ löscht die neuen Merkmale nicht', async () => {
    const wartend = [];
    const { bluetooth, empfang, aufrufe } = attrappe({ wartend });
    let uhr = 1_700_000_000_000;
    const gurt = new BluetoothGurt({ bluetooth, jetzt: () => uhr, warte: async () => {} });
    const messungen = [];
    gurt.bei('messung', (m) => messungen.push(m));
    await gurt.verbinden();
    // 30 s Stille, die Prüfung trennt – nur die Verbindung, der Mess-Dienst bleibt
    for (let i = 0; i < 7; i++) { uhr += 5000; gurt._pruefeStille(); }
    assert.ok(aufrufe.some((a) => a.art === 'trenne' && a.dienstBleibt === true));
    // Die App meldet den Abriss der alten Verbindung erst jetzt – er wartet noch, wenn die Seite neu verbindet
    wartend.push({ art: 'getrennt', id: 'AA:BB' });
    for (let i = 0; i < 20 && gurt.zustand !== 'verbunden'; i++) await warteKurz();
    assert.equal(gurt.zustand, 'verbunden');
    assert.equal(wartend.length, 0, 'beim Verbinden abgeholt');
    // Werte der neuen Verbindung kommen an
    empfang.ereignis({ art: 'wert', dienst: HR, merkmal: HRM, t: uhr, wert: zuBase64(Uint8Array.of(0x10, 64, 1000 & 0xff, 1000 >> 8)) });
    await new Promise((ok) => setTimeout(ok, 50));
    gurt.gibNachgeholtesFrei();
    assert.equal(messungen.length, 1);
    assert.equal(gurt.zustand, 'verbunden');
    await gurt.trennen();
});

test('Android-Brücke: getDevices liefert das zuletzt gewählte Gerät – Verbinden damit ohne Auswahlliste', async () => {
    const { bluetooth, aufrufe } = attrappe();
    const [bekannt] = await bluetooth.getDevices();
    assert.equal(bekannt.name, 'Gurt 1');
    const gurt = new BluetoothGurt({ bluetooth, bekannt });
    await gurt.verbinden();
    assert.equal(gurt.zustand, 'verbunden');
    assert.ok(!aufrufe.some((a) => a.art === 'waehle'), 'keine Auswahlliste');
    assert.ok(aufrufe.some((a) => a.art === 'verbinde' && a.geraet === 'AA:BB'));
    await gurt.trennen();
});

test('Android-Brücke: scheitert ein Neuverbinden der Seite, kommen Werte der selbst verbundenen App weiter an', async () => {
    let scheitern = false;
    const { bluetooth, empfang } = attrappe({ verbindeFehler: () => (scheitern ? 'NetworkError' : null) });
    const [geraet] = await bluetooth.getDevices();
    const server = await geraet.gatt.connect();
    const merkmal = await (await server.getPrimaryService('heart_rate')).getCharacteristic('heart_rate_measurement');
    const gesehen = [];
    merkmal.addEventListener('characteristicvaluechanged', () => gesehen.push(merkmal.value.getUint8(1)));
    await merkmal.startNotifications();
    const wert = (puls) => empfang.ereignis({ art: 'wert', dienst: HR, merkmal: HRM, t: 1, wert: zuBase64(Uint8Array.of(0, puls)) });
    wert(60);
    empfang.ereignis({ art: 'getrennt', id: 'AA:BB' });
    scheitern = true;
    await assert.rejects(geraet.gatt.connect());        // die Seite versucht es, der Gurt ist noch weg (20-s-Frist der App)
    wert(61);                                           // die App hat inzwischen selbst neu verbunden
    scheitern = false;
    await geraet.gatt.connect();                        // die Seite übernimmt; bis sie neu anfordert, gehen Werte an die bisherigen Merkmale
    wert(62);
    assert.deepEqual(gesehen, [60, 61, 62]);
    // Dasselbe Gerät aus getDevices bleibt dasselbe Objekt – Abriss-Meldungen erreichen die, die daran horchen
    const [nochmal] = await bluetooth.getDevices();
    assert.equal(nochmal, geraet);
});

test('Android-Brücke: eingefrorene Seite holt nicht ab – die Werte bleiben in der App, bis die Hörer wieder laufen', () => {
    assert.equal(hoererLaufen(), true, 'in Node laufen Hörer');
    const wartend = [{ art: 'x' }, { art: 'x' }];
    let gefragt = 0;
    const bruecke = { hole: () => { gefragt++; return JSON.stringify(wartend.splice(0)); } };
    const gesehen = [];
    const empfang = { ereignis: (e) => gesehen.push(e) };
    // Gerätetest 08.12.2026: eingefroren läuft der Anstoß der App, aber kein Hörer – dann nichts abholen
    assert.equal(holeAb(bruecke, empfang, { laufen: () => false }), 0);
    assert.equal(gefragt, 0, 'die App wird gar nicht erst gefragt');
    assert.equal(wartend.length, 2, 'nichts geht verloren');
    // wieder wach: alles kommt nach
    assert.equal(holeAb(bruecke, empfang, { laufen: () => true }), 2);
    assert.equal(gesehen.length, 2);
});

test('Android-Brücke: großer Rückstau kommt in Etappen, vollständig und in der Reihenfolge', async () => {
    const warteschlange = Array.from({ length: 23 }, (_, i) => ({ art: 'kopplung', zustand: 'x' + i }));
    const gesehen = [];
    const empf = { ereignis: (e) => gesehen.push(e.zustand) };
    const bruecke = { hole: () => JSON.stringify(warteschlange.splice(0, 4)) };
    const spaeter = [];
    const n = holeAb(bruecke, empf, { laufen: () => true, runden: 2, danach: (f) => spaeter.push(f) });
    assert.equal(n, 8, 'erste Etappe: 2 Portionen');
    while (spaeter.length) spaeter.shift()();
    assert.deepEqual(gesehen, Array.from({ length: 23 }, (_, i) => 'x' + i));
    assert.equal(spaeter.length, 0, 'leer – keine weitere Etappe');
});

test('Android-Brücke: Verbinden von selbst beim Öffnen fragt nicht nach Bluetooth (still); per Auswahl gewählt wie bisher', async () => {
    const { bluetooth, aufrufe } = attrappe();
    const [bekannt] = await bluetooth.getDevices();
    bekannt.still = true;
    const gurt = new BluetoothGurt({ bluetooth, bekannt });
    await gurt.verbinden();
    assert.equal(aufrufe.filter((a) => a.art === 'verbinde').at(-1).still, true);
    await gurt.trennen();
    const gewaehlt = new BluetoothGurt({ bluetooth });
    await gewaehlt.verbinden();
    assert.equal(aufrufe.filter((a) => a.art === 'verbinde').at(-1).still, undefined, 'neu gewähltes Gerät: fragen erlaubt');
    await gewaehlt.trennen();
});

test('Android-Brücke: nach einer Pause der Seite erst die Ladeansicht melden, dann abholen – ohne Pause sofort', () => {
    const uhr = { t: 0 }, ablauf = [];
    let bild = null, laeuft = true, sicht = true, leer = false;
    const ab = aufwachen((fertig) => { ablauf.push('hole'); if (leer) fertig(); return 1; },
        { jetzt: () => uhr.t, laufen: () => laeuft, sichtbar: () => sicht, melde: (art) => ablauf.push(art), naechstesBild: (fn) => { bild = fn; } });
    uhr.t = 1000; ab();
    assert.deepEqual(ablauf, ['hole']);
    sicht = false; uhr.t = 2000; ab();              // Bildschirm aus: versteckt, die Hörer laufen noch
    laeuft = false;                                 // dann eingefroren: die App ruft weiter jede Sekunde, die Hörer laufen nicht
    for (let s = 3; s < 400; s++) { uhr.t = s * 1000; ab(); }
    assert.deepEqual(ablauf, ['hole', 'hole']);
    laeuft = true; sicht = true;
    uhr.t = 400_000; ab();                          // Seite läuft wieder und ist zu sehen
    assert.deepEqual(ablauf.slice(2), ['herzfaro-aufgewacht']);
    uhr.t = 400_100; ab();                          // noch vor dem nächsten Bild: nichts doppelt
    assert.equal(ablauf.length, 3);
    bild();
    assert.deepEqual(ablauf.slice(3), ['hole']);
    leer = true; uhr.t = 401_000; ab();             // nichts wartet mehr: einmal „nachgeholt“
    uhr.t = 402_000; ab();
    assert.deepEqual(ablauf.slice(4), ['hole', 'herzfaro-nachgeholt', 'hole']);
});

test('Android-Brücke: lange Pause ohne Verstecken (Seite nur beschäftigt) oder versteckt – keine Ladeansicht, gleich abholen', () => {
    const uhr = { t: 0 }, ablauf = [];
    let sicht = true;
    const ab = aufwachen(() => { ablauf.push('hole'); return 1; }, { jetzt: () => uhr.t, laufen: () => true, sichtbar: () => sicht, melde: (art) => ablauf.push(art), naechstesBild: () => { throw new Error('nicht warten'); } });
    uhr.t = 1000; ab();
    uhr.t = 60_000; ab();                           // sichtbar, aber 59 s nichts (z. B. langer Bericht) – kein „Bildschirm war aus“
    sicht = false; uhr.t = 61_000; ab();
    uhr.t = 200_000; ab();                          // versteckt mit langer Pause: abholen, nicht auf ein Bild warten
    assert.deepEqual(ablauf, ['hole', 'hole', 'hole', 'hole']);
});

test('Android-Brücke: das nächste Bild wartet höchstens kurz – auch wenn requestAnimationFrame nie kommt', async () => {
    const ablauf = [];
    let versteckt = true;
    const ab = aufwachen(() => { ablauf.push('hole'); return 1; }, { pauseMs: 10, bildMs: 30, laufen: () => true, sichtbar: () => !versteckt, melde: (art) => ablauf.push(art) });
    ab();                                           // versteckt
    await new Promise((r) => setTimeout(r, 20));
    versteckt = false; ab();                        // aufgewacht, kein requestAnimationFrame in node
    assert.deepEqual(ablauf, ['hole', 'herzfaro-aufgewacht']);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(ablauf, ['hole', 'herzfaro-aufgewacht', 'hole']);
});

test('Android-Brücke: holeAb meldet „leer“, sobald nichts mehr wartet – nicht, solange noch Portionen kommen', () => {
    const wartend = [[{ art: 'x' }], [{ art: 'y' }], []];
    let leer = 0;
    const bruecke = { hole: () => JSON.stringify(wartend.shift() ?? []) };
    holeAb(bruecke, { ereignis() {} }, { laufen: () => true, runden: 1, danach: (weiter) => weiter(), leer: () => leer++ });
    assert.equal(leer, 1);
});
