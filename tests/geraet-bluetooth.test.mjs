// Prüft die Bluetooth-Anbindung gegen eine Geräte-Attrappe (kein echter Gurt nötig): Verbinden, Messwerte, Erkennen der
// Fähigkeiten, Zusatz EKG/Lage, Verhalten bei gesperrtem Zusatz („sicherer Modus“), Abriss und Wiederverbinden, Trennen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BluetoothGurt } from '../app/js/geraet/bluetooth.js';
import { PMD_DIENST, PMD_STEUERUNG, PMD_DATEN } from '../app/js/kern/pmd.js';

const dv = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);
const tick = () => new Promise((ok) => setImmediate(ok));
const ruhe = async (n = 6) => { for (let i = 0; i < n; i++) await tick(); };

class Merkmal {
    hoerer = []; geschrieben = []; meldet = false;
    constructor(wert = []) { this.wert = wert; }
    addEventListener(_, fn) { this.hoerer.push(fn); }
    async startNotifications() { this.meldet = true; return this; }
    async readValue() { return dv(...this.wert); }
    async writeValueWithResponse(bytes) { this.geschrieben.push([...bytes]); if (this.beimSchreiben) await this.beimSchreiben([...bytes]); }
    sende(...bytes) { for (const fn of this.hoerer) fn({ target: { value: dv(...bytes) } }); }
}

function attrappe({ mitZusatz = true, mitAkku = true } = {}) {
    const puls = new Merkmal();
    const akku = new Merkmal([87]);
    const steuerung = new Merkmal([0x0f, 0x05, 0x00]);
    const daten = new Merkmal();
    const namen = (s) => new TextEncoder().encode(s);
    const dienste = {
        heart_rate: { heart_rate_measurement: puls },
        device_information: {
            manufacturer_name_string: new Merkmal([...namen('Polar Electro Oy')]),
            model_number_string: new Merkmal([...namen('H10')]),
            firmware_revision_string: new Merkmal([...namen('4.3.2')]),
        },
    };
    if (mitAkku) dienste.battery_service = { battery_level: akku };
    if (mitZusatz) dienste[PMD_DIENST] = { [PMD_STEUERUNG]: steuerung, [PMD_DATEN]: daten };

    const abrissHoerer = [], kopplungHoerer = [];
    const geraet = {
        name: 'Polar H10 12345678',
        verbindungen: 0, scheitere: 0,
        addEventListener: (art, fn) => { if (art === 'gattserverdisconnected') abrissHoerer.push(fn); if (art === 'kopplung') kopplungHoerer.push(fn); },
        gatt: {
            async connect() {
                if (geraet.scheitere > 0) { geraet.scheitere--; throw new Error('NetworkError'); }
                geraet.verbindungen++;
                return {
                    async getPrimaryService(name) {
                        if (!dienste[name]) throw new Error('NotFoundError');
                        return { async getCharacteristic(m) { if (!dienste[name][m]) throw new Error('NotFoundError'); return dienste[name][m]; } };
                    },
                };
            },
            disconnect() { geraet.reisseAb(); },
        },
        reisseAb() { for (const fn of abrissHoerer) fn(); },
        koppelt(zustand) { for (const fn of kopplungHoerer) fn({ zustand }); },
    };
    const anfragen = [];
    const bluetooth = { async requestDevice(optionen) { anfragen.push(optionen); return geraet; } };
    return { bluetooth, geraet, puls, akku, steuerung, daten, anfragen };
}

function gurtMit(a, uhr = { t: 1_000_000 }) {
    const gurt = new BluetoothGurt({ bluetooth: a.bluetooth, jetzt: () => uhr.t, warte: async () => { await tick(); } });
    const protokoll = { zustand: [], hinweise: [], messungen: [], ekg: [], lage: [] };
    gurt.bei('zustand', (z) => protokoll.zustand.push(z));
    gurt.bei('hinweis', (h) => protokoll.hinweise.push(h.art));
    gurt.bei('messung', (m) => protokoll.messungen.push(m));
    gurt.bei('ekg', (e) => protokoll.ekg.push(e));
    gurt.bei('lage', (e) => protokoll.lage.push(e));
    return { gurt, protokoll, uhr };
}

test('Verbinden: fragt nur nach dem genormten Herzfrequenz-Dienst und liest Akku, Gerät und Zusatz', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    assert.deepEqual(a.anfragen[0].filters, [{ services: ['heart_rate'] }]);
    assert.ok(a.anfragen[0].optionalServices.includes(PMD_DIENST));
    assert.deepEqual(protokoll.zustand, ['waehle', 'verbinde', 'verbunden']);
    assert.equal(gurt.akku, 87);
    assert.deepEqual(gurt.geraet, { name: 'Polar H10 12345678', hersteller: 'Polar Electro Oy', modell: 'H10', firmware: '4.3.2' });
    assert.equal(gurt.faehigkeiten.ekg, 'moeglich');
    assert.equal(a.steuerung.meldet, false, 'der Zusatz wird beim Verbinden nur gesucht, nicht angefasst');
});

test('Verbinden: ein Gurt ohne Zusatzdienst und ohne Akku-Dienst läuft trotzdem', async () => {
    const a = attrappe({ mitZusatz: false, mitAkku: false });
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    assert.equal(gurt.zustand, 'verbunden');
    assert.equal(gurt.akku, null);
    assert.deepEqual([gurt.faehigkeiten.ekg, gurt.faehigkeiten.lage], ['nein', 'nein']);
    a.puls.sende(0x10, 66, 0x00, 0x04);
    assert.deepEqual(protokoll.messungen[0], { t: 1_000_000, puls: 66, rr: [1024], kontakt: null });
    assert.equal(await gurt.starteEkg(), false);
});

test('Schlagabstände: erkannt, sobald welche kommen – und als fehlend, wenn der Gurt nur Puls schickt', async () => {
    const mit = attrappe(); const g1 = gurtMit(mit);
    await g1.gurt.verbinden();
    assert.equal(g1.gurt.faehigkeiten.rr, null);
    mit.puls.sende(0x10, 70, 0x57, 0x03);
    assert.equal(g1.gurt.faehigkeiten.rr, true);

    const ohne = attrappe(); const g2 = gurtMit(ohne);
    await g2.gurt.verbinden();
    for (let i = 0; i < 11; i++) ohne.puls.sende(0x00, 70);
    assert.equal(g2.gurt.faehigkeiten.rr, null, 'nach wenigen Nachrichten noch keine Aussage');
    ohne.puls.sende(0x00, 70);
    assert.equal(g2.gurt.faehigkeiten.rr, false);
});

test('Zusatz EKG: Startbefehl, Bestätigung, Datenblock mit Zeit des ersten Werts', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { if (b[0] === 0x02) setImmediate(() => a.steuerung.sende(0xf0, 0x02, b[1], 0x00, 0x00)); };
    assert.equal(await gurt.starteEkg(), true);
    assert.deepEqual(a.steuerung.geschrieben[0], [0x02, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0e, 0x00]);
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    assert.equal(gurt.faehigkeiten.lage, 'moeglich');

    uhr.t = 2_000_000;
    // Gurt-Zeit 1 s (in ns: 1e9 = 00 CA 9A 3B), zwei Werte: +500 und −500 Mikrovolt
    a.daten.sende(0x00, 0x00, 0xca, 0x9a, 0x3b, 0, 0, 0, 0, 0x00, 0xf4, 0x01, 0x00, 0x0c, 0xfe, 0xff);
    assert.equal(protokoll.ekg.length, 1);
    assert.deepEqual([...protokoll.ekg[0].werte], [500, -500]);
    // letzter Wert = Ankunft (2 000 000 ms), erster einen Abtastschritt (1000/130 ms) davor
    assert.ok(Math.abs(protokoll.ekg[0].t - (2_000_000 - 1000 / 130)) < 1.5);
    assert.equal(protokoll.ekg[0].luecke, false);
});

test('Zusatz Lage: Startbefehl mit gewählter Rate, Werte kommen als x,y,z', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    assert.equal(await gurt.starteLage(50), true);
    assert.deepEqual(a.steuerung.geschrieben[0].slice(0, 6), [0x02, 0x02, 0x00, 0x01, 50, 0]);
    a.daten.sende(0x02, 1, 0, 0, 0, 0, 0, 0, 0, 0x01, 0x00, 0x00, 0x00, 0x00, 0xe8, 0x03);
    assert.deepEqual([...protokoll.lage[0].werte], [0, 0, 1000]);
});

test('Zusatz abgelehnt: der Gurt antwortet mit einem Fehler – Hinweis, Grundmessung unberührt', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, 0x02, b[1], 0x03, 0x00)); };
    assert.equal(await gurt.starteEkg(), false);
    assert.deepEqual(protokoll.hinweise, ['zusatz-abgelehnt']);
    assert.equal(gurt.zustand, 'verbunden');
});

test('Sicherer Modus: reißt der Gurt beim Zugriff auf den Zusatz ab, geht es mit Puls und Schlagabständen weiter', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async () => { a.geraet.reisseAb(); throw new Error('NetworkError'); };
    assert.equal(await gurt.starteEkg(), false);
    await ruhe();
    assert.equal(gurt.faehigkeiten.ekg, 'gesperrt');
    assert.equal(gurt.faehigkeiten.lage, 'gesperrt');
    assert.equal(protokoll.hinweise.filter((h) => h === 'zusatz-gesperrt').length, 1, 'genau ein Hinweis');
    assert.equal(gurt.zustand, 'verbunden', 'wieder verbunden');
    assert.equal(a.geraet.verbindungen, 2);
    const vorher = a.steuerung.geschrieben.length;
    assert.equal(await gurt.starteEkg(), false);
    assert.equal(a.steuerung.geschrieben.length, vorher, 'ein gesperrter Zusatz wird nicht noch einmal angefasst');
    a.puls.sende(0x10, 71, 0x40, 0x03);
    assert.equal(protokoll.messungen.at(-1).puls, 71);
});

test('Abriss: wird gemeldet, es wird ohne neuen Tipp wieder verbunden – auch wenn der erste Versuch scheitert', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    uhr.t += 60_000;                     // weit weg von jedem Zusatz-Zugriff
    a.geraet.scheitere = 2;
    a.geraet.reisseAb();
    assert.equal(gurt.zustand, 'unterbrochen');
    await ruhe(12);
    assert.equal(gurt.zustand, 'verbunden');
    assert.deepEqual(protokoll.hinweise, ['verbindung-verloren', 'verbindung-wieder-da']);
    assert.deepEqual(protokoll.zustand, ['waehle', 'verbinde', 'verbunden', 'unterbrochen', 'verbunden']);
    assert.equal(gurt.faehigkeiten.ekg, 'moeglich', 'ein gewöhnlicher Abriss sperrt den Zusatz nicht');
});

test('Stille: kommen bei offener Verbindung 30 s keine Werte, gilt sie als abgerissen – eine Pause der Seite zählt nicht', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    const verbindungen = a.geraet.verbindungen;
    // Werte kommen: keine Stille
    for (let i = 0; i < 6; i++) { uhr.t += 4000; a.puls.sende(0x10, 70, 0x00, 0x04); gurt._pruefeStille(); }
    assert.equal(gurt.zustand, 'verbunden');
    // Die Seite war 60 s angehalten (keine Prüfung lief): erst neu messen, nicht sofort abreißen
    uhr.t += 60_000; gurt._pruefeStille();
    assert.equal(gurt.zustand, 'verbunden');
    // Jetzt kommt in regelmäßigen Prüfungen nichts mehr
    for (let i = 0; i < 5; i++) { uhr.t += 5000; gurt._pruefeStille(); }
    assert.equal(gurt.zustand, 'verbunden', 'nach 25 s noch nicht');
    uhr.t += 5000; gurt._pruefeStille();
    assert.equal(gurt.zustand, 'unterbrochen');
    await ruhe(12);
    assert.equal(gurt.zustand, 'verbunden');
    assert.equal(a.geraet.verbindungen, verbindungen + 1);
    assert.deepEqual(protokoll.hinweise, ['verbindung-verloren', 'verbindung-wieder-da'], 'genau ein Abriss, auch wenn der Browser ihn nachmeldet');
    await gurt.trennen();
});

test('Abriss mit laufendem EKG: nach dem Wiederverbinden wird das EKG von selbst wieder angefordert', async () => {
    const a = attrappe();
    const { gurt, uhr } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    uhr.t += 60_000;
    a.geraet.reisseAb();
    await ruhe(12);
    assert.equal(gurt.zustand, 'verbunden');
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    assert.equal(a.steuerung.geschrieben.filter((b) => b[0] === 0x02 && b[1] === 0x00).length, 2);
});

test('Trennen: stoppt laufende Ströme zuerst und verbindet danach nicht wieder', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    await gurt.starteLage(25);
    await gurt.trennen();
    await ruhe();
    assert.deepEqual(a.steuerung.geschrieben.slice(-2), [[0x03, 0x00], [0x03, 0x02]]);
    assert.equal(gurt.zustand, 'getrennt');
    assert.equal(a.geraet.verbindungen, 1);
    assert.ok(!protokoll.hinweise.includes('verbindung-verloren'));
});

test('Geräteliste geschlossen: Zustand geht zurück auf getrennt, der Fehler wird weitergereicht', async () => {
    const gurt = new BluetoothGurt({ bluetooth: { async requestDevice() { const f = new Error('abgebrochen'); f.name = 'NotFoundError'; throw f; } } });
    await assert.rejects(() => gurt.verbinden(), { name: 'NotFoundError' });
    assert.equal(gurt.zustand, 'getrennt');
});

test('Ohne Bluetooth im Browser: klarer Fehler statt Absturz', async () => {
    const gurt = new BluetoothGurt({ bluetooth: null });
    await assert.rejects(() => gurt.verbinden(), /kein-bluetooth/);
});

// Android verträgt nur einen Bluetooth-Zugriff zugleich: diese Attrappe wirft wie Chrome, wenn zwei gleichzeitig laufen.
function nurEinZugriffZugleich(a) {
    let laeuft = 0;
    const alt = a.steuerung.writeValueWithResponse.bind(a.steuerung);
    a.steuerung.writeValueWithResponse = async (bytes) => {
        if (laeuft) { const f = new Error('GATT operation already in progress.'); f.name = 'NetworkError'; throw f; }
        laeuft++;
        try { await tick(); await alt(bytes); } finally { laeuft--; }
    };
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
}

test('Zusatz: EKG und Lage fast gleichzeitig eingeschaltet (zwei schnelle Tipps) – beide starten, nichts gilt als gesperrt', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    nurEinZugriffZugleich(a);
    const [ekg, lage] = await Promise.all([gurt.starteEkg(), gurt.starteLage(25)]);
    assert.deepEqual([ekg, lage], [true, true]);
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    assert.equal(gurt.faehigkeiten.lage, 'laeuft');
    assert.deepEqual(protokoll.hinweise, []);
    assert.equal(a.steuerung.hoerer.length, 1, 'der Zusatz wurde nur einmal geöffnet');
});

test('Zusatz: nach einem Abriss mit laufendem EKG und laufender Lage kommen beide nacheinander wieder', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    nurEinZugriffZugleich(a);
    await gurt.starteEkg(); await gurt.starteLage(25);
    uhr.t += 60_000;
    a.geraet.reisseAb();
    await ruhe(30);
    assert.equal(gurt.zustand, 'verbunden');
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    assert.equal(gurt.faehigkeiten.lage, 'laeuft');
    assert.ok(!protokoll.hinweise.includes('zusatz-gesperrt') && !protokoll.hinweise.includes('zusatz-fehler'));
});

test('Zusatz: klappt das Einschalten einmal nicht, bleibt er wählbar – Hinweis statt Sperre, kein Versuch von selbst', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async () => { const f = new Error('GATT operation failed for unknown reason.'); f.name = 'NetworkError'; throw f; };
    assert.equal(await gurt.starteEkg(), false);
    assert.equal(gurt.faehigkeiten.ekg, 'moeglich');
    assert.deepEqual(protokoll.hinweise, ['zusatz-fehler']);
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    assert.equal(await gurt.starteEkg(), true);
    assert.equal(a.daten.hoerer.length, 1, 'der zweite Anlauf meldet Datenblöcke nicht doppelt an');
});

test('Zusatz: meldet der Browser einen Sicherheitsfehler, gilt er als gesperrt – und lässt sich auf Wunsch noch einmal versuchen', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.startNotifications = async () => { const f = new Error('GATT Error: Not supported.'); f.name = 'SecurityError'; throw f; };
    assert.equal(await gurt.starteLage(25), false);
    assert.equal(gurt.faehigkeiten.lage, 'gesperrt');
    assert.equal(gurt.faehigkeiten.ekg, 'gesperrt');
    assert.deepEqual(protokoll.hinweise, ['zusatz-gesperrt']);
    a.steuerung.startNotifications = async () => {};
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    gurt.gibZusatzFrei();
    assert.equal(gurt.faehigkeiten.lage, 'moeglich');
    assert.equal(await gurt.starteLage(25), true);
});

test('Abriss gleich nach gelungenem Einschalten ist ein gewöhnlicher Abriss, keine Sperre', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    uhr.t += 500;
    a.geraet.reisseAb();
    await ruhe(12);
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft', 'nach dem Wiederverbinden läuft es wieder');
    assert.ok(!protokoll.hinweise.includes('zusatz-gesperrt'));
});

test('Bildschirm war aus: nachgelieferte Nachrichten kommen mit berichtigter Zeit und in der richtigen Reihenfolge an', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    const stoesse = [], nachholen = [];
    gurt.bei('nachgeliefert', (n) => stoesse.push(n));
    gurt.bei('nachholen', (n) => nachholen.push(n?.anzahl ?? null));
    await gurt.verbinden();
    for (let i = 0; i < 5; i++) { a.puls.sende(0x10, 60 + i, 0x00, 0x04); uhr.t += 1000; }          // im Takt
    const vorPause = uhr.t - 1000;
    uhr.t += 60_000;                                                                                // Seite eingefroren
    for (let i = 0; i < 61; i++) { a.puls.sende(0x10, 70 + (i % 9), 0x00, 0x04); uhr.t += 12; }     // alles auf einmal
    assert.equal(protokoll.messungen.length, 5, 'der Stoß wird zurückgehalten, bis klar ist, was er ist');
    await new Promise((weiter) => setTimeout(weiter, 480));                                         // Zeitgeber gibt ihn frei
    assert.equal(protokoll.messungen.length, 66);
    const zeiten = protokoll.messungen.map((m) => m.t);
    assert.ok(zeiten.every((t, i) => i === 0 || t > zeiten[i - 1]), 'aufsteigend');
    const abstaende = zeiten.slice(5).map((t, i) => t - zeiten[4 + i]);
    assert.ok(Math.min(...abstaende) > 900 && Math.max(...abstaende) < 1100, `gleichmäßig über die Pause: ${Math.min(...abstaende)}–${Math.max(...abstaende)} ms`);
    assert.deepEqual(protokoll.messungen.slice(5, 8).map((m) => m.puls), [70, 71, 72]);
    assert.equal(stoesse.length, 1);
    assert.equal(stoesse[0].anzahl, 61);
    assert.deepEqual(nachholen, [5, 20, 40, 60, null], 'die Oberfläche erfährt, dass nachgeholt wird – und wann es vorbei ist');
    assert.ok(Math.abs(stoesse[0].von - (vorPause + 1000)) < 200);
});

test('Alle Geräte: die Auswahl zeigt jedes Bluetooth-Gerät, der Puls-Dienst steht bei den erlaubten Diensten', async () => {
    const a = attrappe();
    const gurt = new BluetoothGurt({ bluetooth: a.bluetooth, alle: true, warte: async () => { await tick(); } });
    await gurt.verbinden();
    assert.equal(a.anfragen[0].acceptAllDevices, true);
    assert.equal(a.anfragen[0].filters, undefined);
    assert.ok(a.anfragen[0].optionalServices.includes('heart_rate') && a.anfragen[0].optionalServices.includes(PMD_DIENST));
    assert.equal(gurt.zustand, 'verbunden');
});

test('Alle Geräte: ein Gerät ohne Puls-Dienst wird als solches gemeldet und wieder getrennt – kein Verbindungsfehler', async () => {
    let getrennt = 0;
    const geraet = { name: 'Lautsprecher', addEventListener() {}, gatt: {
        async connect() { return { async getPrimaryService() { const f = new Error('kein Dienst'); f.name = 'NotFoundError'; throw f; }, disconnect() { getrennt++; } }; },
        disconnect() { getrennt++; } } };
    const gurt = new BluetoothGurt({ bluetooth: { async requestDevice() { return geraet; } }, alle: true });
    await assert.rejects(() => gurt.verbinden(), (fehler) => fehler.name === 'KeinPuls');
    assert.equal(gurt.zustand, 'getrennt');
    assert.equal(getrennt, 1);
});

test('EKG nach einer Bildschirm-Pause: geht ein Stück verloren, behalten die folgenden Blöcke ihre Zeit – sie rutschen nicht zur Ankunft', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { if (b[0] === 0x02) setImmediate(() => a.steuerung.sende(0xf0, 0x02, b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    const block = (sekunden) => { const ns = BigInt(sekunden) * 1_000_000_000n, zeit = []; for (let i = 0n; i < 8n; i++) zeit.push(Number((ns >> (8n * i)) & 0xffn)); a.daten.sende(0x00, ...zeit, 0x00, 0xf4, 0x01, 0x00, 0x0c, 0xfe, 0xff); };
    uhr.t = 2_000_000; block(1);                    // Gurt-Zeit 1 s ↔ Handy-Zeit 2 000 000 ms
    // 100 s eingefroren; die ersten 20 s EKG sind verloren. Beim Aufwachen kommt der Block von Gurt-Zeit 21 s (Lücke) im Stoß an.
    uhr.t = 2_100_000; block(21);
    assert.equal(protokoll.ekg[1].luecke, true);
    assert.ok(Math.abs(protokoll.ekg[1].t - 2_020_000) < 20, `Zeit ${protokoll.ekg[1].t}`);
    // Springt die Uhr des Gurts dagegen zurück (Neustart des Stroms), wird wieder an die Handy-Uhr angeglichen.
    uhr.t = 2_101_000; block(5);
    assert.ok(Math.abs(protokoll.ekg[2].t - 2_101_000) < 20, `Zeit ${protokoll.ekg[2].t}`);
});

test('Abriss in der Pause: was noch zurückgehalten ist, wird beim Abriss weitergegeben – am Anfang der Pause', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    for (let i = 0; i < 5; i++) { uhr.t = 1_000_000 + i * 1000; a.puls.sende(0x00, 60); }
    for (let i = 0; i < 30; i++) { uhr.t = 1_104_000 + i * 15; a.puls.sende(0x00, 61); }        // 100 s eingefroren, nur 30 Nachrichten
    assert.equal(protokoll.messungen.length, 5);
    a.geraet.reisseAb();
    await tick();
    assert.equal(protokoll.messungen.length, 35);
    assert.equal(protokoll.messungen[5].t, 1_005_000);
    assert.equal(protokoll.messungen[34].t, 1_034_000);
});

test('Zusatz „läuft schon“ ohne Daten: gehört einer anderen Verbindung – nicht weiter „läuft“ zeigen, sondern sagen', async () => {
    const a = attrappe();
    let freigabe;
    const gurt = new BluetoothGurt({ bluetooth: a.bluetooth, jetzt: () => 1_000_000, warte: (ms) => (ms === 8_000 ? new Promise((ok) => { freigabe = ok; }) : tick()) });
    const hinweise = [];
    gurt.bei('hinweis', (h) => hinweise.push(h.art));
    await gurt.verbinden();
    // Status 6 = „läuft schon“ (am H10 beobachtet, wenn ein zweites Handy das EKG schon gestartet hat)
    a.steuerung.beimSchreiben = async (b) => { setImmediate(() => a.steuerung.sende(0xf0, b[0], b[1], 0x06, 0x00)); };
    assert.equal(await gurt.starteEkg(), true);
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    freigabe(); await tick(); await tick();
    assert.equal(gurt.faehigkeiten.ekg, 'moeglich');
    assert.deepEqual(hinweise, ['zusatz-anderswo-ekg']);

    // Kommen dagegen Daten (z. B. eigener Strom nach kurzem Abriss), bleibt es bei „läuft“
    assert.equal(await gurt.starteEkg(), true);
    a.daten.sende(0x00, 0x00, 0xca, 0x9a, 0x3b, 0, 0, 0, 0, 0x00, 0xf4, 0x01, 0x00, 0x0c, 0xfe, 0xff);
    freigabe(); await tick(); await tick();
    assert.equal(gurt.faehigkeiten.ekg, 'laeuft');
    assert.equal(hinweise.length, 1);
    await gurt.trennen();
});

test('EKG in der Android-App: angeglichen wird an die native Ankunftszeit, nicht an die Zeit der Verarbeitung nach dem Aufwachen', async () => {
    const a = attrappe();
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    a.steuerung.beimSchreiben = async (b) => { if (b[0] === 0x02) setImmediate(() => a.steuerung.sende(0xf0, 0x02, b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    const block = (sekunden, ankunft) => {
        const ns = BigInt(sekunden) * 1_000_000_000n, zeit = [];
        for (let i = 0n; i < 8n; i++) zeit.push(Number((ns >> (8n * i)) & 0xffn));
        for (const fn of a.daten.hoerer) fn({ target: { value: dv(0x00, ...zeit, 0x00, 0xf4, 0x01, 0x00, 0x0c, 0xfe, 0xff) }, ankunft });
    };
    uhr.t = 2_000_000; block(5, 2_000_000);
    // Die Uhr des Gurts springt zurück (Strom neu gestartet), die Seite war aber eine Stunde eingefroren: Der Block kam um 2 010 000 an
    // und wird erst um 5 600 000 verarbeitet. Er gehört an seine Ankunft.
    uhr.t = 5_600_000; block(2, 2_010_000);
    assert.ok(Math.abs(protokoll.ekg[1].t - 2_010_000) < 20, `Zeit ${protokoll.ekg[1].t}`);
    const technik = [];
    gurt.bei('technik', (x) => technik.push(x.text));
    uhr.t = 5_601_000; block(1, 5_601_000);                // Uhr des Gurts springt wieder zurück
    assert.equal(technik.length, 1);
    assert.match(technik[0], /^ekg Zeit angeglichen, Sprung \d+ s, Ankunft nativ$/);
});

test('Abriss mitten im Wiederverbinden: eine Schleife, je ein Hinweis „verloren“ und „wieder da“, ein Hörer je Merkmal', async () => {
    const a = attrappe();
    // Wie Chrome: dieselbe Funktion wird nur einmal angemeldet.
    for (const m of [a.puls, a.akku]) m.addEventListener = function (_, fn) { if (!this.hoerer.includes(fn)) this.hoerer.push(fn); };
    const { gurt, protokoll, uhr } = gurtMit(a);
    await gurt.verbinden();
    uhr.t += 60_000;
    const echt = a.geraet.gatt.connect;
    let n = 0;
    a.geraet.gatt.connect = async () => {
        const s = await echt(), dienst = s.getPrimaryService;
        s.getPrimaryService = async (x) => { if (x === 'heart_rate' && n++ < 1) { a.geraet.reisseAb(); throw Object.assign(new Error('weg'), { name: 'NetworkError' }); } return dienst(x); };
        return s;
    };
    a.geraet.reisseAb();
    await ruhe(40);
    assert.equal(gurt.zustand, 'verbunden');
    assert.deepEqual(protokoll.hinweise.filter((h) => h.startsWith('verbindung')), ['verbindung-verloren', 'verbindung-wieder-da']);
    assert.equal(a.puls.hoerer.length, 1);
    assert.equal(a.akku.hoerer.length, 1);
    a.puls.sende(0x10, 70, 0x00, 0x04);
    assert.equal(protokoll.messungen.length, 1);
});

test('Kopplung: Hinweise beim ersten Koppeln – nicht beim stillen Neukoppeln, wenn EKG schon lief', async () => {
    const a = attrappe();
    const { gurt, protokoll } = gurtMit(a);
    await gurt.verbinden();
    a.geraet.koppelt('laeuft'); a.geraet.koppelt('fertig');
    assert.deepEqual(protokoll.hinweise.filter((h) => h.startsWith('kopplung')), ['kopplung-laeuft', 'kopplung-fertig']);
    a.steuerung.beimSchreiben = async (b) => { if (b[0] === 0x02) setImmediate(() => a.steuerung.sende(0xf0, 0x02, b[1], 0x00, 0x00)); };
    await gurt.starteEkg();
    a.geraet.koppelt('laeuft'); a.geraet.koppelt('fertig');
    assert.equal(protokoll.hinweise.filter((h) => h.startsWith('kopplung')).length, 2, 'keine neuen');
});
