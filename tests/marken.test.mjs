import test from 'node:test';
import assert from 'node:assert/strict';
import { pulsUmMarken } from '../app/js/kern/marken.js';

const T0 = 1_750_000_000_000;
const n = Array.from({ length: 1200 }, (_, i) => ({ t: T0 + (i + 1) * 1000, puls: i < 600 ? 60 : 90 }));

test('Puls um eine Marke: 5 min davor, ±1 min, 5 min danach, höchster danach; Haltung vom nächsten Lage-Eintrag', () => {
    const lage = [{ t: T0 + 599_000, x: 0, y: 0, z: 1000 }];
    const [m] = pulsUmMarken(n, lage, [{ t: T0 + 600_000, text: 'Schwindel' }]);
    assert.equal(m.nr, 1);
    assert.equal(m.davor, 60);
    assert.equal(m.um, 75);
    assert.equal(m.danach, 90);
    assert.equal(m.hoechsterDanach, 90);
    assert.equal(m.haltung, 'liegend');
});

test('Puls um eine Marke: zu wenig Werte → null statt einer Zahl; ohne Lage keine Haltung', () => {
    const [m] = pulsUmMarken(n, [], [{ t: T0 + 60_000, text: 'früh' }]);
    assert.equal(m.davor, null);
    assert.equal(m.haltung, null);
    assert.equal(m.danach, 60);
});
