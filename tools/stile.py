#!/usr/bin/env python3
"""Erzeugt app/css/stile.css: die wählbaren Stile der Oberfläche (Farben, Rundungen, Flächen) – jeder mit heller und dunkler
Fassung. Der Standard „Papier“ steht in app.css und braucht hier nichts. Vor dem Schreiben wird jede Fassung auf Lesbarkeit
nachgerechnet (Kontrast nach WCAG 2): Schrift auf Papier, Schrift auf Knöpfen, Spur auf Papier.
  python3 tools/stile.py            schreibt die Datei und nennt die Kontraste
"""
import os, sys

def lin(c): c /= 255; return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hell(h): h = h.lstrip('#'); r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4)); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
def kontrast(a, b): x, y = sorted((hell(a), hell(b)), reverse=True); return (x + 0.05) / (y + 0.05)

# Namen der Farben: papier, tief (Fläche), raster, fein, tinte, tinte2, tinte3, spur, spur2, spur3, aktion, aktionTinte
FARBEN = ('papier', 'tief', 'raster', 'fein', 'tinte', 'tinte2', 'tinte3', 'spur', 'spur2', 'spur3', 'aktion', 'aktionTinte')
STILE = {
    'koralle': dict(   # warm und weich: rosiges Papier, himbeerrote Spur, runde Flächen und Knöpfe
        hell='#FFF3EF #FBE1DA #EDC4B8 #F8DAD2 #2A1418 #5E3D42 #765257 #D0244A #8F5400 #007266 #B81E3D #FFFFFF',
        dunkel='#170B0E #26141A #4A2830 #2C171C #F6DEDD #CFA9AC #B08A8E #FF6B81 #E0A040 #3FC2AE #FF7A8C #2A0A10',
        zuege=dict(rund='20px', knopfRund='999px', karten=True, zahl='aktion', betont='aktion')),
    'meer': dict(      # kühl und klar: Blau, farbiger Kopf
        hell='#EFF5FB #DCE9F5 #B7CDE2 #D5E3F0 #0D2233 #3A5266 #526A7D #0A6FB8 #A85200 #007A69 #0A5A9C #FFFFFF',
        dunkel='#06101A #0E1D2C #21405A #122436 #DCEAF6 #A5BCD0 #879FB4 #55B4F5 #E0963C #35C0A6 #55B4F5 #04121E',
        zuege=dict(rund='12px', knopfRund='12px', karten=True, zahl='aktion', betont='aktion', kopf=('#0A5A9C', '#FFFFFF', '#9FD6FF'), kopfDunkel=('#0E1D2C', '#DCEAF6', '#55B4F5'))),
    'flieder': dict(   # sanft: Lavendel, pinke Spur, sehr rund
        hell='#F5F0FB #E9DFF6 #CDBDE5 #E2D7F1 #21163A #4D4169 #675B83 #A8248F #9A5200 #00786A #7429AE #FFFFFF',
        dunkel='#100A1C #1B1332 #3D2E60 #21173C #EAE2F8 #BDB0D6 #9E91B9 #E77BD6 #E0A040 #42C4AE #C08BF5 #1A0B2E',
        zuege=dict(rund='24px', knopfRund='999px', karten=True, zahl='spur', betont='aktion')),
    'zitrone': dict(   # kräftig: Gelb mit blauer Spur, kantig
        hell='#FFF8D6 #FBECA8 #DFC96E #F4E5A0 #1E1A05 #4F4718 #655C28 #0B50CF #A83600 #006B5A #0B46B5 #FFFFFF',
        dunkel='#141103 #231E07 #4A4014 #2A2409 #FBF1C2 #D1C58A #B0A46C #FFD23F #FF9A5C #5AD1B8 #FFD23F #1A1500',
        zuege=dict(rund='6px', knopfRund='6px', karten=False, zahl='tinte', betont='aktion')),
    'monitor': dict(   # wie der Monitor am Klinikbett: schwarz, grüne Spur – in beiden Ansichten dunkel
        hell='#000000 #0B130E #1E3827 #0F1C14 #D7F5DF #8FBF9C #76A383 #39FF6A #FFC247 #4FD8FF #39FF6A #00210A',
        dunkel='#000000 #0B130E #1E3827 #0F1C14 #D7F5DF #8FBF9C #76A383 #39FF6A #FFC247 #4FD8FF #39FF6A #00210A',
        zuege=dict(rund='4px', knopfRund='4px', karten=False, zahl='spur', betont='aktion', immerDunkel=True)),
}
CSSNAME = dict(papier='--papier', tief='--papier-tief', raster='--raster', fein='--raster-fein', tinte='--tinte', tinte2='--tinte-2', tinte3='--tinte-3',
               spur='--spur', spur2='--spur-2', spur3='--spur-3', aktion='--aktion', aktionTinte='--aktion-tinte')

def pruefe(name, fassung, f):
    werte = [('Schrift', kontrast(f['tinte'], f['papier']), 7), ('Nebenschrift', kontrast(f['tinte2'], f['papier']), 4.5), ('kleine Schrift', kontrast(f['tinte3'], f['papier']), 4.5),
             ('Nebenschrift auf Fläche', kontrast(f['tinte2'], f['tief']), 4.5), ('Knopf', kontrast(f['aktionTinte'], f['aktion']), 4.5), ('Knopffarbe als Schrift', kontrast(f['aktion'], f['papier']), 4.5),
             ('Spur', kontrast(f['spur'], f['papier']), 3), ('Spur 2', kontrast(f['spur2'], f['papier']), 3), ('Spur 3', kontrast(f['spur3'], f['papier']), 3)]
    schlecht = [f'{was} {k:.1f} < {soll}' for was, k, soll in werte if k < soll]
    print(f'{name:8} {fassung:6} ' + ', '.join(f'{was} {k:.1f}' for was, k, _ in werte[:1] + werte[4:7]) + ('' if not schlecht else '   ZU SCHWACH: ' + '; '.join(schlecht)))
    return not schlecht

def block(farben, zuege, dunkel):
    z = [f'{CSSNAME[n]}: {farben[n]};' for n in FARBEN]
    z += [f'--rund: {zuege["rund"]};', f'--knopf-rund: {zuege["knopfRund"]};', f'--zahl: var({CSSNAME[zuege["zahl"]]});',
          f'--betont: var({CSSNAME[zuege["betont"]]});', '--betont-tinte: var(--aktion-tinte);']
    if zuege.get('karten'): z += ['--liste-rand: var(--rand);', '--liste-grund: var(--papier-tief);', '--liste-rund: var(--rund);', '--liste-linie: transparent;']
    kopf = zuege.get('kopfDunkel' if dunkel else 'kopf')
    if kopf: z += [f'--kopf-grund: {kopf[0]};', f'--kopf-tinte: {kopf[1]};', f'--kopf-spur: {kopf[2]};']
    z += [f'color-scheme: {"dark" if dunkel or zuege.get("immerDunkel") else "light"};']
    return ' '.join(z)

def main():
    gut, aus = True, ['/* Wählbare Stile der Oberfläche – ERZEUGT von tools/stile.py, nicht von Hand ändern. Der Standard „Papier“ steht in app.css. */',
                      '/* Nur am Bildschirm: der Druck bleibt schwarz auf weiß (app.css). */', '@media screen {']
    for name, s in STILE.items():
        hell_, dunkel_ = (dict(zip(FARBEN, s[k].split())) for k in ('hell', 'dunkel'))
        gut &= pruefe(name, 'hell', hell_); gut &= pruefe(name, 'dunkel', dunkel_)
        aus += [f'  :root[data-stil="{name}"] {{ {block(hell_, s["zuege"], False)} }}',
                f'  @media (prefers-color-scheme: dark) {{ :root[data-stil="{name}"]:not([data-thema="hell"]) {{ {block(dunkel_, s["zuege"], True)} }} }}',
                f'  :root[data-stil="{name}"][data-thema="dunkel"] {{ {block(dunkel_, s["zuege"], True)} }}']
    aus += ['}', '']
    if not gut: sys.exit('Abbruch: mindestens eine Fassung ist nicht gut genug lesbar.')
    ziel = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'css', 'stile.css')
    open(ziel, 'w', encoding='utf8').write('\n'.join(aus))
    print('geschrieben:', os.path.normpath(ziel))

if __name__ == '__main__': main()
