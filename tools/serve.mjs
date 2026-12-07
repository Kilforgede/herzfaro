#!/usr/bin/env node
// Liefert den Ordner app/ auf diesem Rechner aus – nur zum Entwickeln und Ausprobieren.
//   node tools/serve.mjs [--port 8140]
// Bindet an 127.0.0.1: „localhost“ gilt dem Browser als sichere Herkunft, deshalb geht Bluetooth dort ohne Zertifikat.
// Aufs Handy kommt die Seite über USB mit „adb reverse tcp:<port> tcp:<port>“ (dann http://localhost:<port> im Handy-Chrome).
// Keine Protokolle, kein Zwischenspeichern, keine Verbindung nach außen.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const arg = (name, ersatz) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ersatz; };
const PORT = Number(arg('--port', process.env.PORT || 8140));

const ARTEN = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((anfrage, antwort) => {
    let pfad;
    try { pfad = decodeURIComponent(new URL(anfrage.url, 'http://x').pathname); } catch { antwort.writeHead(400).end(); return; }
    let datei = path.join(WURZEL, pfad);
    if (!datei.startsWith(WURZEL)) { antwort.writeHead(403).end(); return; }
    if (pfad.endsWith('/')) datei = path.join(datei, 'index.html');
    fs.readFile(datei, (fehler, inhalt) => {
        if (fehler) { antwort.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nicht gefunden'); return; }
        antwort.writeHead(200, {
            'content-type': ARTEN[path.extname(datei)] ?? 'application/octet-stream',
            'cache-control': 'no-store',
            // Dieselben Schutz-Kopfzeilen, die später auch der richtige Server schicken soll: nichts von fremden Adressen laden.
            'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'",
            'referrer-policy': 'no-referrer',
            'x-content-type-options': 'nosniff',
        }).end(inhalt);
    });
});

server.on('error', (fehler) => {
    console.error(fehler.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt – anderen wählen: --port <nummer>` : fehler.message);
    process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`Herzspur läuft auf http://localhost:${PORT}/  (Ordner ${WURZEL})`));
