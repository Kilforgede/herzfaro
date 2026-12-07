#!/usr/bin/env node
// Prüfung vor jedem Merge nach main (wenige Sekunden, ohne Gurt und ohne Browser):
// Projektgerüst, Leitstand-Anbindung, Syntax der Hilfsskripte, keine Aufzeichnungen im Repo,
// dann – sobald es sie gibt – die Tests der App (tests/*.test.mjs, node --test).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fehler = 0;
const ok = (bedingung, text) => { console.log((bedingung ? 'OK   ' : 'FEHL ') + text); if (!bedingung) fehler++; };
const lies = (rel) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return ''; } };

// Im Team-Repo gehören Board, Notizen und Haken dazu; im öffentlichen Repo (tools/oeffentlich.sh) fehlen sie absichtlich.
const TEAM = fs.existsSync(path.join(ROOT, 'tools', 'agent-board.js'));
for (const rel of ['app/index.html', 'tools/notes/wissenschaft.md', ...(TEAM ? ['AGENTS.md', 'tools/notes/anforderungen.md', 'tools/notes/plan-herzspur.md',
    'tools/_leitstand.js', 'tools/agent-worktree.sh', 'tools/terminal-wartet.js', 'tools/claude-statusline.js', '.claude/settings.json', 'changelog.d'] : ['LICENSE', 'README.md'])]) {
    ok(fs.existsSync(path.join(ROOT, rel)), 'vorhanden: ' + rel);
}

for (const rel of fs.readdirSync(path.join(ROOT, 'tools')).filter((f) => /\.(js|mjs)$/.test(f))) {
    let gut = true;
    try { execFileSync(process.execPath, ['--check', path.join(ROOT, 'tools', rel)], { stdio: 'pipe' }); } catch { gut = false; }
    ok(gut, 'Syntax: tools/' + rel);
}

if (TEAM) {
    let haken = null;
    try { haken = JSON.parse(lies('.claude/settings.json')); } catch {}
    ok(!!haken?.hooks?.PreToolUse && !!haken?.hooks?.Stop, '.claude/settings.json: Board-Haken eingetragen');
}

// Gesundheitsdaten gehören nie ins Git (AGENTS.md, Abschnitt 2): keine versionierten Aufzeichnungen
let versioniert = [];
try { versioniert = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean); } catch {}
const verdacht = versioniert.filter((f) => /(^|\/)aufzeichnungen\//.test(f) || /\.herzspur(\.txt)?$/.test(f));
ok(verdacht.length === 0, 'keine Aufzeichnungen im Repo' + (verdacht.length ? ' – gefunden: ' + verdacht.slice(0, 5).join(', ') : ''));

// Die App lädt nichts von fremden Adressen (AGENTS.md, Abschnitt 2): in ausgelieferten Dateien keine eingebundenen fremden Quellen
const ausgeliefert = versioniert.filter((f) => /\.(html|css|js|mjs|webmanifest)$/.test(f) && !/^(tools|tests)\//.test(f));
const fremd = [];
for (const rel of ausgeliefert) {
    const text = lies(rel);
    for (const m of text.matchAll(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+["']|@import\s+(?:url\()?["']?https?:\/\/|\bimport\s*\(?\s*["']https?:\/\//g)) {
        if (/<a\s[^>]*$/i.test(text.slice(Math.max(0, m.index - 200), m.index))) continue; // gewöhnliche Verweise (<a href>) sind erlaubt
        fremd.push(rel + ': ' + m[0].slice(0, 80));
    }
}
ok(fremd.length === 0, 'nichts von fremden Adressen eingebunden (' + ausgeliefert.length + ' Dateien geprüft)' + (fremd.length ? ' – ' + fremd.slice(0, 5).join(' | ') : ''));

// Ältere Browser (WebView 83, Android 8 ohne Aktualisierung) brechen beim Lesen der ganzen Datei ab, wenn sie eine neuere
// Schreibweise sehen – die App bliebe leer. Fehlende Funktionen ergänzt app/js/ergaenzungen.js; Schreibweisen lassen sich nicht ergänzen.
const zuNeu = [];
const NEUERE_FUNKTIONEN = [
    [/\.replaceAll\(/, '.replaceAll (erst ab Chrome 85)'],
    [/\bPromise\.any\b|\bAggregateError\b/, 'Promise.any / AggregateError (erst ab Chrome 85)'],
    [/\bWeakRef\b|\bFinalizationRegistry\b/, 'WeakRef (erst ab Chrome 84)'],
    [/\bIntl\.Segmenter\b/, 'Intl.Segmenter (erst ab Chrome 87)'],
    [/\bObject\.hasOwn\b/, 'Object.hasOwn (erst ab Chrome 93)'],
    [/\.findLastIndex\(/, '.findLastIndex (erst ab Chrome 97)'],
    [/\bObject\.groupBy\b|\bMap\.groupBy\b/, 'groupBy (erst ab Chrome 117)'],
    [/\.(toSorted|toReversed|toSpliced)\(/, '.toSorted / .toReversed / .toSpliced (erst ab Chrome 110)'],
    [/\bArray\.fromAsync\b/, 'Array.fromAsync (erst ab Chrome 121)'],
    [/\bPromise\.withResolvers\b/, 'Promise.withResolvers (erst ab Chrome 119)'],
    [/\bURL\.canParse\b/, 'URL.canParse (erst ab Chrome 120)'],
    [/\.(union|intersection|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, 'Mengen-Methoden von Set (erst ab Chrome 122)'],
];
for (const rel of ausgeliefert.filter((f) => f.endsWith('.js'))) {
    lies(rel).split('\n').forEach((zeile, i) => {
        const code = zeile.replace(/(^|\s)\/\/.*$/, '$1');      // Kommentar nur nach Leerraum – „https://“ in Text bleibt Code
        if (/^\s*(static\s+)?(async\s+)?(get\s+|set\s+)?#\w+\s*\(/.test(code)) zuNeu.push(`${rel}:${i + 1} private Methode (#name() erst ab Chrome 84) – _name() nehmen`);
        if (/(\?\?|\|\||&&)=/.test(code)) zuNeu.push(`${rel}:${i + 1} ??= / ||= / &&= (erst ab Chrome 85)`);
        if (/^await\s/.test(code)) zuNeu.push(`${rel}:${i + 1} await auf oberster Ebene (erst ab Chrome 89)`);
        if (/#\w+\s+in\s/.test(code)) zuNeu.push(`${rel}:${i + 1} #feld in objekt (erst ab Chrome 91)`);
        // Funktionen, die Chrome 83 fehlen und die ergaenzungen.js NICHT nachrüstet (dort ergänzen oder anders schreiben).
        if (rel.endsWith('ergaenzungen.js')) return;
        for (const [muster, was] of NEUERE_FUNKTIONEN) if (muster.test(code)) zuNeu.push(`${rel}:${i + 1} ${was} – in ergaenzungen.js nachrüsten oder anders schreiben`);
    });
}
// CSS: „gap“ im Flex-Kasten kennt Chrome 83 nicht (im Grid schon) – dort kleben die Elemente sonst aneinander. Abstand über Ränder.
for (const rel of ausgeliefert.filter((f) => f.endsWith('.css'))) {
    for (const regel of lies(rel).replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
        if (/display:\s*(inline-)?flex\b/.test(regel) && /(^|[;{\s])(row-|column-)?gap\s*:/.test(regel)) zuNeu.push(`${rel}: gap im Flex-Kasten (erst ab Chrome 84) – ${regel.split('{')[0].trim().slice(0, 60)}`);
    }
}
ok(zuNeu.length === 0, 'Schreibweisen auch für ältere Browser (WebView 83)' + (zuNeu.length ? ' – ' + zuNeu.slice(0, 5).join(' | ') : ''));

// Android-App (F-Droid): Fassung wie in der Web-App, und zu jeder Versionsnummer eine Änderungsnotiz je Sprache (F-Droid zeigt sie an).
const gradle = lies('android/app/build.gradle.kts');
if (gradle) {
    const fassung = /FASSUNG\s*=\s*'([\d.]+)/.exec(lies('app/js/bericht.js'))?.[1];
    const name = /versionName\s*=\s*"([^"]+)"/.exec(gradle)?.[1];
    const code = /versionCode\s*=\s*(\d+)/.exec(gradle)?.[1];
    ok(!!fassung && name === fassung, `Android: versionName ${name} = Fassung der App ${fassung}`);
    const sprachen = fs.readdirSync(path.join(ROOT, 'fastlane/metadata/android'));
    const fehlend = sprachen.filter((s) => { const t = lies(`fastlane/metadata/android/${s}/changelogs/${code}.txt`).trim(); return !t || t.length > 500; });
    ok(fehlend.length === 0, `Android: Änderungsnotiz changelogs/${code}.txt (höchstens 500 Zeichen) in ${sprachen.join(', ')}` + (fehlend.length ? ' – fehlt/zu lang: ' + fehlend.join(', ') : ''));
}

// Das Projekt muss im Leitstand eingetragen sein (liegt daneben; fehlt der Ordner, z. B. auf einem anderen Rechner, wird nur gewarnt)
const eltern = path.dirname(/-worktrees$/.test(path.basename(path.dirname(ROOT))) ? path.dirname(ROOT) : ROOT);
const cfg = path.join(eltern, 'Leitstand', 'tools', 'projects.json');
if (!TEAM) {
    // öffentliches Repo: kein Leitstand
} else if (fs.existsSync(cfg)) {
    const eintrag = (JSON.parse(fs.readFileSync(cfg, 'utf8')).projects || []).find((p) => p.id === 'herzspur');
    ok(eintrag?.dir === 'Herzspur' && eintrag?.worktrees === 'Herzspur-worktrees', 'Leitstand: Projekt „herzspur“ in tools/projects.json');
} else {
    console.log('HINW Leitstand nicht gefunden (' + cfg + ') – Eintrag nicht geprüft');
}

// Tests der App
const testDir = path.join(ROOT, 'tests');
const tests = fs.existsSync(testDir) ? fs.readdirSync(testDir).filter((f) => /\.test\.mjs$/.test(f)).map((f) => path.join('tests', f)) : [];
if (!tests.length) {
    console.log('HINW noch keine Tests der App (tests/*.test.mjs)');
} else {
    let ausgabe = '', gut = true;
    try { ausgabe = execFileSync(process.execPath, ['--test', ...tests], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }); }
    catch (e) { gut = false; ausgabe = String(e.stdout || '') + String(e.stderr || ''); }
    const zahl = (name) => new RegExp('^(?:#|ℹ) ' + name + ' (\\d+)', 'm').exec(ausgabe)?.[1] ?? '?';
    ok(gut, `Tests der App – bestanden ${zahl('pass')}, fehlgeschlagen ${zahl('fail')}`);
    if (!gut) console.log(ausgabe.split('\n').slice(-60).join('\n'));
}

// Tests der Verbindungslogik der Android-App (JUnit, Verbindung.java) – nur, wo ein JDK liegt (Pfad wie in AGENTS.md beim Bauen);
// sonst ehrlich als übersprungen melden. Offline, damit die Prüfung nichts aus dem Netz lädt.
const jdk = process.env.JAVA_HOME || path.join(process.env.HOME || '', 'Android', 'jdk17');
const gradlew = path.join(ROOT, 'android', 'gradlew');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || fs.existsSync(path.join(ROOT, 'android', 'local.properties'));
if (process.env.PRUEF_OHNE_JAVA || !fs.existsSync(gradlew) || !fs.existsSync(path.join(jdk, 'bin', 'java')) || !sdk) {
    console.log('HINW Tests der Android-Verbindungslogik übersprungen (' + (sdk ? 'kein JDK unter ' + jdk : 'kein Android-SDK eingerichtet') + ')');
} else {
    let gut = true, ausgabe = '';
    try { execFileSync(gradlew, ['--offline', '-q', ':app:testDebugUnitTest'], { cwd: path.join(ROOT, 'android'), env: { ...process.env, JAVA_HOME: jdk }, encoding: 'utf8', stdio: 'pipe' }); }
    catch (e) { gut = false; ausgabe = String(e.stdout || '') + String(e.stderr || ''); }
    const ergebnisse = path.join(ROOT, 'android', 'app', 'build', 'test-results', 'testDebugUnitTest');
    let n = 0, f = 0;
    if (fs.existsSync(ergebnisse)) for (const d of fs.readdirSync(ergebnisse).filter((x) => x.endsWith('.xml'))) {
        const kopf = /<testsuite[^>]*>/.exec(fs.readFileSync(path.join(ergebnisse, d), 'utf8'))?.[0] ?? '';
        n += Number(/tests="(\d+)"/.exec(kopf)?.[1] ?? 0); f += Number(/failures="(\d+)"/.exec(kopf)?.[1] ?? 0) + Number(/errors="(\d+)"/.exec(kopf)?.[1] ?? 0);
    }
    ok(gut && f === 0, `Tests der Android-Verbindungslogik – ${n} Tests, fehlgeschlagen ${f}`);
    if (!gut) console.log(ausgabe.split('\n').slice(-40).join('\n'));
}

console.log(fehler ? `\n${fehler} Prüfung(en) fehlgeschlagen.` : '\nAlles in Ordnung.');
process.exit(fehler ? 1 : 0);
