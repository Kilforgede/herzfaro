#!/usr/bin/env python3
"""Erzeugt app/ton/stille.wav: 10 Sekunden praktisch unhörbares Rauschen (16 Bit, 8000 Werte je Sekunde, ±1 Stufe).
Die App spielt es in Schleife ab, wenn „Weitermessen bei ausgeschaltetem Bildschirm“ an ist – ein Browser, der Ton abspielt,
wird vom Handy nicht eingefroren (ui/hintergrund.js). Nicht ganz null, damit die Tonausgabe nicht als stumm gilt.
   python3 tools/stille.py"""
import os, random, struct, wave
ziel = os.path.join(os.path.dirname(__file__), '..', 'app', 'ton', 'stille.wav')
os.makedirs(os.path.dirname(ziel), exist_ok=True)
random.seed(7)
with wave.open(ziel, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
    w.writeframes(b''.join(struct.pack('<h', random.choice((-1, 0, 1))) for _ in range(8000 * 10)))
print('geschrieben:', os.path.normpath(ziel), os.path.getsize(ziel), 'Bytes')
