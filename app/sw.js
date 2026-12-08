// Herzspur – Hintergrund-Helfer des Browsers (Service Worker). Einziger Zweck: Die App soll nach dem ersten Laden auch ohne
// Internet starten (AGENTS.md). Er speichert nur die Dateien der App selbst – nie Messwerte, die liegen in der Ablage des Browsers.
//
// Regel „Netz zuerst“: Ist Internet da, kommt immer die frische Datei vom Server (und wird für später gemerkt). Nur wenn das
// Netz fehlt oder länger als 4 Sekunden nicht antwortet, kommt die gemerkte Fassung. So bleibt nie eine alte Fassung hängen,
// und es gibt kein Neuladen von selbst mitten in einer Aufzeichnung.
const VORRAT = 'herzspur-dateien-1';
const WARTE_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ereignis) => ereignis.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('herzspur-dateien-') && name !== VORRAT) await caches.delete(name);
    await self.clients.claim();
})()));

const holtGanz = new Set();

// Die gemerkte Fassung ausliefern. Fragt der Browser nur ein Stück an (Tondateien), bekommt er genau dieses Stück.
async function ausVorrat(anfrage, gemerkt) {
    const bereich = /^bytes=(\d+)-(\d*)$/.exec(anfrage.headers.get('range') ?? '');
    if (!bereich) return gemerkt;
    const daten = await gemerkt.blob(), von = Number(bereich[1]), bis = bereich[2] ? Math.min(Number(bereich[2]), daten.size - 1) : daten.size - 1;
    if (von >= daten.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${daten.size}` } });
    return new Response(daten.slice(von, bis + 1), { status: 206, statusText: 'Partial Content', headers: {
        'Content-Type': gemerkt.headers.get('Content-Type') ?? 'application/octet-stream', 'Content-Range': `bytes ${von}-${bis}/${daten.size}`,
        'Content-Length': String(bis - von + 1), 'Accept-Ranges': 'bytes' } });
}

const fassung = (antwort) => antwort.headers.get('etag') || antwort.headers.get('last-modified') || '';

self.addEventListener('fetch', (ereignis) => {
    const anfrage = ereignis.request;
    // Nur eigene Dateien, nur Abrufe. Alles andere geht unberührt durch.
    if (anfrage.method !== 'GET' || new URL(anfrage.url).origin !== self.location.origin || !anfrage.url.startsWith(self.registration.scope)) return;
    // Die Android-App zum Herunterladen (download/, ~20 MB) nie in den Vorrat – sie gehört nicht zur Seite.
    if (new URL(anfrage.url).pathname.startsWith(new URL(self.registration.scope).pathname + 'download/')) return;
    ereignis.respondWith((async () => {
        const vorrat = await caches.open(VORRAT);
        const gemerkt = await vorrat.match(anfrage, { ignoreSearch: true });
        const vomNetz = fetch(anfrage, { cache: 'no-store' }).then((antwort) => {
            if (antwort.status === 200) vorrat.put(anfrage.url, antwort.clone()).catch(() => {});
            // Tondateien fragt der Browser stückweise ab (Antwort 206) – ein Stück lässt sich nicht merken. Dann die ganze Datei
            // einmal eigens holen, damit Ansagen und Meditationen später auch ohne Internet da sind.
            // Ist schon eine gemerkt, wird sie erneuert, sobald der Server eine andere Fassung meldet (ETag oder Änderungsdatum).
            else if (antwort.status === 206 && (!gemerkt || fassung(antwort) !== fassung(gemerkt)) && !holtGanz.has(anfrage.url)) {
                holtGanz.add(anfrage.url);
                fetch(anfrage.url, { cache: 'no-store' }).then((ganz) => (ganz.status === 200 ? vorrat.put(anfrage.url, ganz) : null)).catch(() => {}).finally(() => holtGanz.delete(anfrage.url));
            }
            return antwort;
        });
        if (!gemerkt) return vomNetz;
        vomNetz.catch(() => {});                       // falls die gemerkte Fassung gewinnt, bleibt der Netz-Fehler ohne Folgen
        const zuSpaet = new Promise((fertig) => setTimeout(() => fertig(null), WARTE_MS));
        try { return (await Promise.race([vomNetz, zuSpaet])) ?? ausVorrat(anfrage, gemerkt); }
        catch { return ausVorrat(anfrage, gemerkt); }
    })());
});
