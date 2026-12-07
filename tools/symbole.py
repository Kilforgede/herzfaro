#!/usr/bin/env python3
"""Erzeugt die App-Symbole (app/bild/symbol-*.png): ein Stück Schreiberpapier mit der violetten Spur.
Einmal ausführen, wenn sich die Gestaltung ändert; die PNGs liegen im Repo.   python3 tools/symbole.py"""
import math, os
from PIL import Image, ImageDraw

PAPIER, RASTER, RASTER_FEIN, SPUR = (238, 243, 238), (195, 211, 199), (218, 229, 220), (87, 67, 201)
ZIEL = os.path.join(os.path.dirname(__file__), '..', 'app', 'bild')

def symbol(groesse, rand):
    """rand = Anteil je Seite, der frei bleibt (maskierbare Symbole brauchen einen sicheren Innenbereich)."""
    f = 4                                              # vierfach zeichnen, dann verkleinern: glatte Kanten
    n = groesse * f
    bild = Image.new('RGB', (n, n), PAPIER)
    z = ImageDraw.Draw(bild)
    kaestchen = n / 8
    for i in range(1, 16):                             # feines und kräftiges Raster
        p = round(i * kaestchen / 2)
        farbe = RASTER if i % 2 == 0 else RASTER_FEIN
        z.line([(p, 0), (p, n)], fill=farbe, width=max(1, n // 256))
        z.line([(0, p), (n, p)], fill=farbe, width=max(1, n // 256))
    # Die Spur: ruhige Linie mit einem Ausschlag, wie ein Herzschlag auf dem Schreiber.
    innen = n * (1 - 2 * rand)
    x0, mitte = n * rand, n * 0.56
    form = [(0.00, 0), (0.24, 0), (0.31, -0.07), (0.37, 0), (0.43, 0), (0.48, 0.10), (0.55, -0.42), (0.62, 0.22), (0.67, 0), (0.76, 0), (0.83, -0.11), (0.91, 0), (1.00, 0)]
    punkte = [(x0 + a * innen, mitte + b * innen) for a, b in form]
    breite = round(n * 0.055)
    z.line(punkte, fill=SPUR, width=breite, joint='curve')
    for x, y in punkte:                                # runde Ecken und Enden
        z.ellipse([x - breite / 2, y - breite / 2, x + breite / 2, y + breite / 2], fill=SPUR)
    return bild.resize((groesse, groesse), Image.LANCZOS)

os.makedirs(ZIEL, exist_ok=True)
symbol(192, 0.14).save(os.path.join(ZIEL, 'symbol-192.png'), optimize=True)
symbol(512, 0.14).save(os.path.join(ZIEL, 'symbol-512.png'), optimize=True)
symbol(512, 0.24).save(os.path.join(ZIEL, 'symbol-maskierbar-512.png'), optimize=True)
symbol(180, 0.14).save(os.path.join(ZIEL, 'symbol-180.png'), optimize=True)
print('Symbole geschrieben nach', os.path.normpath(ZIEL))
