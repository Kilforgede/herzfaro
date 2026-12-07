#!/usr/bin/env python3
"""Spricht Texte mit Qwen3-TTS – lokal auf der Grafikkarte dieses Rechners, nichts geht ins Netz außer einer kurzen Nachfrage
beim Laden des Modells. Die Stimme wird aus einer Referenzprobe geklont, damit sie in allen Sätzen gleich klingt:
tools/stimme/sprecherin-ruhig-de.ogg – eine ruhige, warme Frauenstimme, mit Qwen3-TTS-VoiceDesign aus einer Beschreibung entworfen
(kein echter Sprecher; aus Hörproben gewählt). Modell: Apache 2.0.

Eingabe: eine JSON-Liste [{"datei": "de/aufstehen", "sprache": "German", "text": "…"}]. Jeder Satz wird einzeln gesprochen und
mit kurzer Pause aneinandergehängt (lange Texte am Stück werden unsauber). Ausgabe: <aus>/<datei>.wav. Fertiges bleibt (--neu).

  HF_HOME=<Ordner mit den Qwen-Modellen> <python mit qwen-tts> tools/stimme/sprich.py --liste <liste.json> --aus <ordner>
Umgebung: eine Python-Umgebung mit dem Paket qwen-tts und den Qwen3-TTS-Modellen. Braucht rund 5 GB freien Grafikspeicher.
Nicht neben anderen schweren Läufen auf der Grafikkarte starten.
"""
import argparse, json, os, re, time
import numpy as np
import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

HIER = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--liste', required=True); ap.add_argument('--aus', required=True)
ap.add_argument('--ref', default=os.path.join(HIER, 'sprecherin-ruhig-de.ogg'))
ap.add_argument('--ref-text', default='Lichtschwingen ist ein Gespräch mit den Botschaften. Du stellst deine Frage, so wie du einen Menschen fragen würdest, und bekommst eine ruhige, klare Antwort aus den Texten.')
ap.add_argument('--modell', default='Qwen/Qwen3-TTS-12Hz-1.7B-Base')
ap.add_argument('--satzpause', type=float, default=0.45)
ap.add_argument('--neu', action='store_true'); ap.add_argument('--seed', type=int, default=7)
a = ap.parse_args()

offen = [e for e in json.load(open(a.liste, encoding='utf8')) if a.neu or not os.path.exists(os.path.join(a.aus, e['datei'] + '.wav'))]
if not offen: print('alles schon gesprochen (--neu spricht noch einmal)'); raise SystemExit(0)
m = Qwen3TTSModel.from_pretrained(a.modell, device_map='cuda:0', dtype=torch.bfloat16)
prompt = m.create_voice_clone_prompt(ref_audio=a.ref, ref_text=a.ref_text)
for e in offen:
    saetze = [s.strip() for s in re.split(r'(?<=[.!?…])\s+', e['text'].strip()) if s.strip()]
    teile, rate, t0 = [], None, time.time()
    for satz in saetze:
        torch.manual_seed(a.seed)
        wavs, rate = m.generate_voice_clone(text=satz, language=e['sprache'], voice_clone_prompt=prompt)
        teile.append(np.asarray(wavs[0], dtype=np.float32))
        teile.append(np.zeros(int(rate * a.satzpause), dtype=np.float32))
    ton = np.concatenate(teile[:-1])
    ziel = os.path.join(a.aus, e['datei'] + '.wav')
    os.makedirs(os.path.dirname(ziel), exist_ok=True)
    sf.write(ziel, ton, rate)
    print(f"{e['datei']}: {len(ton) / rate:.1f} s Ton in {time.time() - t0:.1f} s – {len(saetze)} Sätze", flush=True)
