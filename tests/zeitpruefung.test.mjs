// Prüft das Werkzeug zur Fehlersuche bei Zeitangaben: nur Zeiten, EKG außerhalb der Aufzeichnung und Sprünge werden gemeldet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zeitbericht } from '../tools/zeitpruefung.mjs';
import { SpeicherLager } from '../app/js/speicher/lager.js';
import { sichere } from '../app/js/speicher/sicherung.js';
import { packePuls, packeEkg } from '../app/js/kern/stuecke.js';

test('Zeitprüfung: EKG-Stück 30 h nach der Aufzeichnung wird als außerhalb und als Sprung gemeldet, ohne Messwerte', async () => {
    const lager = await new SpeicherLager().oeffne(), beginn = Date.UTC(2026, 11, 7, 15), ende = beginn + 3.5 * 3600_000;
    await lager.neueAufzeichnung({ id: 'a-000001', beginn, ende, status: 'fertig', art: 'Geheim', marken: [{ id: 'm', t: beginn + 1000, text: 'Schwindel', gesetzt: 0 }], hat: { ekg: true }, geraet: {} });
    await lager.schreibeStueck('a-000001', 'puls', 0, packePuls([{ t: beginn + 1000, puls: 77, rr: [] }, { t: ende, puls: 78, rr: [] }]));
    const b = (t) => ({ t, schrittMs: 1000 / 130, luecke: false, werte: new Int32Array(73) });
    await lager.schreibeStueck('a-000001', 'ekg', 0, packeEkg([b(beginn + 1000), b(beginn + 1562), b(ende + 30 * 3600_000)]));
    const { bytes } = await sichere(lager);
    const z = (await zeitbericht(bytes)).join('\n');
    assert.match(z, /EKG: 3 Blöcke, .*außerhalb der Aufzeichnung 1 Blöcke \(0\.6 s\)/);
    assert.match(z, /Sprung 2026-12-07 15:00:01 → 2026-12-09 00:30:00 \(\+2010\.0 min\)/);
    assert.doesNotMatch(z, /Schwindel|Geheim|77|78/);
});
