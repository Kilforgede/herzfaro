#!/usr/bin/env python3
"""Hörproben: dieselben Sätze auf mehrere Arten gesprochen, damit der Nutzer nach Gehör wählen kann (lokal, Qwen3-TTS).
  HF_HOME=… ~/.local/share/aive-tts/venv/bin/python tools/stimme/proben.py --aus <ordner>
Schreibt <ordner>/<buchstabe>-<nr>.wav. Nicht neben anderen schweren Läufen auf der Grafikkarte starten."""
import argparse, gc, os
import numpy as np, soundfile as sf, torch
from qwen_tts import Qwen3TTSModel

HIER = os.path.dirname(os.path.abspath(__file__))
SAETZE = ['Die Liegezeit ist um. Steh jetzt bitte in Ruhe auf, und tippe dann auf: Ich stehe.',
          'Richte deine Aufmerksamkeit jetzt auf den Atem. Verändere ihn nicht. Schau nur zu, wie er kommt und geht.']
REF = os.path.join(HIER, 'sprecherin-ruhig-de.ogg')
REF_TEXT = 'Lichtschwingen ist ein Gespräch mit den Botschaften. Du stellst deine Frage, so wie du einen Menschen fragen würdest, und bekommst eine ruhige, klare Antwort aus den Texten.'
ENTWURF = 'A calm, warm female voice in her thirties. She speaks slowly and gently, like a meditation guide, with clear articulation. Clean studio recording, close microphone, full and natural sound, no background noise.'
ap = argparse.ArgumentParser(); ap.add_argument('--aus', required=True); a = ap.parse_args()
os.makedirs(a.aus, exist_ok=True)

def schreibe(name, wavs, rate):
    sf.write(os.path.join(a.aus, name + '.wav'), np.asarray(wavs[0], dtype=np.float32), rate); print(name, f'{len(wavs[0]) / rate:.1f} s', flush=True)

def lade(modell): return Qwen3TTSModel.from_pretrained(modell, device_map='cuda:0', dtype=torch.bfloat16)
def frei(m):
    del m; gc.collect(); torch.cuda.empty_cache()

m = lade('Qwen/Qwen3-TTS-12Hz-1.7B-Base')
for buchstabe, nur_klang in (('A', False), ('B', True)):          # A = wie bisher; B = nur die Klangfarbe der Probe übernehmen
    prompt = m.create_voice_clone_prompt(ref_audio=REF, ref_text=REF_TEXT, x_vector_only_mode=nur_klang)
    for nr, satz in enumerate(SAETZE, 1):
        torch.manual_seed(7); schreibe(f'{buchstabe}-{nr}', *m.generate_voice_clone(text=satz, language='German', voice_clone_prompt=prompt))
frei(m)

m = lade('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign')                   # C = Stimme direkt aus einer Beschreibung
for nr, satz in enumerate(SAETZE, 1):
    torch.manual_seed(7); schreibe(f'C-{nr}', *m.generate_voice_design(text=satz, instruct=ENTWURF, language='German'))
frei(m)

m = lade('Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice')                   # D, E = fertige Stimmen des Modells
sprecher = m.get_supported_speakers() or []
print('fertige Stimmen:', ', '.join(sprecher), flush=True)
for buchstabe, wunsch in (('D', ['serena', 'vivian']), ('E', ['sohee', 'ono_anna', 'vivian'])):
    wahl = next((s for w in wunsch for s in sprecher if s.lower() == w), None)
    if not wahl: continue
    for nr, satz in enumerate(SAETZE, 1):
        torch.manual_seed(7); schreibe(f'{buchstabe}-{nr}', *m.generate_custom_voice(text=satz, speaker=wahl, language='German', instruct='Speak calmly, warmly and slowly, in a gentle voice.'))
    print(f'{buchstabe} = {wahl}', flush=True)
