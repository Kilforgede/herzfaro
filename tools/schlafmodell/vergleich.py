"""Erzeugt tests/daten/schlafphasen-vergleich.json: Ergebnis der Python-Fassung (reihe.py + PyTorch) mit den Gewichten aus
app/daten/schlafmodell.json für eine künstliche Schlagfolge – der JS-Test rechnet dasselbe nach. Keine echten Daten."""
import sys, os, json, math, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
HIER = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HIER)
import reihe
WURZEL = os.path.join(HIER, '..', '..')
m = json.load(open(os.path.join(WURZEL, 'app/daten/schlafmodell.json')))


def schlaege():
    t, aus = 0.0, []
    for i in range(30000):
        rr = 0.9 + 0.1 * math.sin(i / 7) + 0.05 * math.sin(i / 53) + 0.08 * math.sin(i / 1500)
        if i % 997 == 0: rr *= 1.6            # einzelne Ausreißer
        t += rr
        if 9000 <= i < 9040: continue         # Lücke
        aus.append(round(t, 4))
    return aus


s = schlaege(); dauer = int(s[-1] // 30) * 30
x = reihe.hf_reihe(np.array(s), dauer, mit_schwankung=m.get('kanaele', 2) == 3)
g = {k: torch.tensor(v['werte'], dtype=torch.float32).reshape(v['form']) for k, v in m['gewichte'].items()}
h = torch.tensor(x[None])
for i, p in enumerate(m['pools']): h = F.max_pool1d(F.relu(F.conv1d(h, g[f'kod.{i}.weight'], g[f'kod.{i}.bias'], padding=2)), p)
for i, d in enumerate(m['dehnungen']): h = h + F.relu(F.conv1d(h, g[f'dehn.{i}.weight'], g[f'dehn.{i}.bias'], padding=d, dilation=d))
p = torch.softmax(F.conv1d(h, g['aus.weight'], g['aus.bias']), 1)[0].T.numpy()
json.dump({'dauer': dauer, 'anzahl': len(s), 'gueltig': float(x[-1].sum()), 'hf': [round(float(v), 5) for v in x[0][::97]],
           'p': [[round(float(v), 5) for v in r] for r in p[::7]], 'epochen': len(p), 'stufe': p.argmax(1).tolist()},
          open(os.path.join(WURZEL, 'tests/daten/schlafphasen-vergleich.json'), 'w'))
print(len(p), 'Epochen')
