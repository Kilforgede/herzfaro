"""Robustheit des Schlafphasen-Modells gegen Eigenheiten eines Brustgurts statt Labor-EKG (Prüfung, kein Training).
  python robust.py <hmc.npz> <modell.json>
Verglichen wird dieselbe Nacht sauber und gestört: Schlagzeiten auf 1/1024 s gerundet (Auflösung der Bluetooth-Abstände),
1 % zufällig fehlende Schläge (Fehlerkennung), Funklücken (alle 30 min 20 s ohne Schläge), Zittern ±4 ms. Bericht: Übereinstimmung
der Stufen gestört gegen sauber (wie oft dieselbe Stufe) und Kappa gegen das Labor für beide – an den Trainingsnächten des
endgültigen Modells, also nur als Vergleich (nicht als Genauigkeit) zu lesen."""
import sys, os, json, numpy as np, torch, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reihe
d = np.load(sys.argv[1]); m = json.load(open(sys.argv[2]))
g = {k: torch.tensor(v['werte'], dtype=torch.float32).reshape(v['form']) for k, v in m['gewichte'].items()}
drei = np.array([0, 1, 1, 2])


def sage(x):
    h = torch.tensor(x[None])
    for i, p in enumerate(m['pools']): h = F.max_pool1d(F.relu(F.conv1d(h, g[f'kod.{i}.weight'], g[f'kod.{i}.bias'], padding=2)), p)
    for i, dd in enumerate(m['dehnungen']): h = h + F.relu(F.conv1d(h, g[f'dehn.{i}.weight'], g[f'dehn.{i}.bias'], padding=dd, dilation=dd))
    return F.conv1d(h, g['aus.weight'], g['aus.bias'])[0].argmax(0).numpy()


def kappa(w, v, k=3):
    mm = np.zeros((k, k)); np.add.at(mm, (w, v), 1); n = mm.sum(); po = np.trace(mm) / n; pe = (mm.sum(0) * mm.sum(1)).sum() / n / n
    return (po - pe) / (1 - pe)


ART = sys.argv[3] if len(sys.argv) > 3 else 'alle'      # alle | runden | zittern | fehlend | luecken
rng = np.random.default_rng(1)
W, S, G, gleich = [], [], [], []
for k in sorted({k[:-2] for k in d.files if k.endswith('_s')}):
    y = d[k + '_y']; s = d[k + '_s'].astype(np.float64); dauer = len(y) * 30
    sauber = sage(reihe.hf_reihe(s, dauer, mit_schwankung=m.get('kanaele', 2) == 3))[:len(y)]
    st = s.copy()
    if ART in ('alle', 'zittern'): st = st + rng.uniform(-0.004, 0.004, len(st))
    if ART in ('alle', 'runden'): st = np.round(st * 1024) / 1024
    if ART in ('alle', 'fehlend'): st = st[rng.random(len(st)) > 0.01]
    if ART in ('alle', 'luecken'): st = st[~((st % 1800) < 20)]
    gestoert = sage(reihe.hf_reihe(np.sort(st), dauer, mit_schwankung=m.get('kanaele', 2) == 3))[:len(y)]
    ok = y >= 0
    W.append(drei[y[ok]]); S.append(drei[sauber[ok]]); G.append(drei[gestoert[ok]]); gleich.append(np.mean(drei[sauber[ok]] == drei[gestoert[ok]]))
w, s_, g_ = map(np.concatenate, (W, S, G))
print(json.dumps({'kappa_sauber': round(kappa(w, s_), 3), 'kappa_gestoert': round(kappa(w, g_), 3), 'gleiche_stufe': round(float(np.mean(s_ == g_)), 3),
                  'gleiche_stufe_naechte_p10_p50': [round(float(x), 3) for x in np.percentile(gleich, [10, 50])]}))
