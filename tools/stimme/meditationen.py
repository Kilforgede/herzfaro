#!/usr/bin/env python3
"""Baut die geführten Meditationen: je Sprache eine durchgehende Tondatei (gesprochene Teile mit Pausen dazwischen) und dazu
eine Zeitleiste, damit die App den gerade gesprochenen Text zeigen kann. Texte: tools/stimme/meditationen.json.
Eine einzige Datei statt vieler Stücke, weil das Handy eine Seite, die durchgehend Ton abspielt, nicht einfriert.

  1. Liste zum Sprechen schreiben:   python3 tools/stimme/meditationen.py --liste <arbeit>/med-liste.json
  2. Sprechen (Grafikkarte, Lastregel beachten):
     HF_HOME=… ~/.local/share/aive-tts/venv/bin/python tools/stimme/sprich.py --liste <arbeit>/med-liste.json --aus <arbeit>/wav --satzpause 0.8
  3. Zusammensetzen (braucht numpy, soundfile, ffmpeg):
     ~/.local/share/aive-tts/venv/bin/python tools/stimme/meditationen.py --baue <arbeit>/wav [--ziel app/ton]
"""
import argparse, json, os, subprocess, sys

HIER = os.path.dirname(os.path.abspath(__file__))
SPRACHEN = {'de': 'German', 'en': 'English'}
VORWEG_S = 1.0
ap = argparse.ArgumentParser()
ap.add_argument('--liste'); ap.add_argument('--baue'); ap.add_argument('--ziel', default=os.path.join(HIER, '..', '..', 'app', 'ton'))
a = ap.parse_args()
alle = json.load(open(os.path.join(HIER, 'meditationen.json'), encoding='utf8'))
name = lambda spr, welche, nr: f'{spr}/med-{welche}-{nr:02d}'

if a.liste:
    liste = [{'datei': name(spr, welche, nr), 'sprache': SPRACHEN[spr], 'text': text}
             for welche, je in alle.items() for spr, m in je.items() for nr, (text, _pause) in enumerate(m['teile'], 1)]
    json.dump(liste, open(a.liste, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(len(liste), 'Teile zu sprechen')
elif a.baue:
    import numpy as np, soundfile as sf
    for welche, je in alle.items():
        for spr, m in je.items():
            fehlend = [nr for nr in range(1, len(m['teile']) + 1) if not os.path.exists(os.path.join(a.baue, name(spr, welche, nr) + '.wav'))]
            if fehlend: print(f'{spr}/meditation-{welche}: noch nicht gesprochen (Teile {fehlend[0]}–{fehlend[-1]}) – ausgelassen'); continue
            stuecke, zeitleiste, t, rate = [], [], VORWEG_S, None
            for nr, (text, pause) in enumerate(m['teile'], 1):
                ton, rate = sf.read(os.path.join(a.baue, name(spr, welche, nr) + '.wav'), dtype='float32')
                if not stuecke: stuecke.append(np.zeros(int(rate * VORWEG_S), dtype=np.float32))
                zeitleiste.append({'ab': round(t, 1), 'bis': round(t + len(ton) / rate, 1), 'text': text})
                stuecke += [ton, np.zeros(int(rate * pause), dtype=np.float32)]
                t += len(ton) / rate + pause
            roh = os.path.join(a.baue, f'{spr}-meditation-{welche}.wav')
            # Aussteuerung über die ganze Datei mit einem einzigen Faktor (die Stille bleibt still): laute Stellen auf etwa 60 % des Vollausschlags.
            alles = np.concatenate(stuecke)
            laut = np.abs(alles[np.abs(alles) > 0.01])
            alles = np.clip(alles * (0.6 / np.percentile(laut, 99.5)), -0.89, 0.89)
            sf.write(roh, alles, rate)
            ordner = os.path.join(a.ziel, spr); os.makedirs(ordner, exist_ok=True)
            mp3 = os.path.join(ordner, f'meditation-{welche}.mp3')
            subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-i', roh, '-af', 'aresample=24000',
                            '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', '-map_metadata', '-1', mp3], check=True)
            json.dump({'titel': m['titel'], 'dauerS': round(t), 'teile': zeitleiste}, open(os.path.join(ordner, f'meditation-{welche}.json'), 'w', encoding='utf8'), ensure_ascii=False)
            print(f'{spr}/meditation-{welche}: {t / 60:.1f} min, {os.path.getsize(mp3) // 1024} kB')
else:
    ap.print_help(); sys.exit(2)
