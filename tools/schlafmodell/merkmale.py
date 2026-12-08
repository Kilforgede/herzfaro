"""Merkmale aus den gespeicherten Schlägen neu berechnen (ohne erneut die EKGs zu lesen).
  python merkmale.py <hmc.npz> <ziel.npz> [--fassung 2]"""
import sys, os, argparse, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import reihe
ap = argparse.ArgumentParser(); ap.add_argument('quelle'); ap.add_argument('ziel'); ap.add_argument('--fassung', type=int, default=2)
a = ap.parse_args()
d = np.load(a.quelle); aus = {}
for k in sorted({k[:-2] for k in d.files if k.endswith('_s')}):
    y = d[k + '_y']; s = d[k + '_s'].astype(np.float64)
    aus[k + '_x'] = reihe.hf_reihe(s, len(y) * reihe.EPOCHE, mit_schwankung=a.fassung >= 2); aus[k + '_y'] = y; aus[k + '_s'] = d[k + '_s']
np.savez_compressed(a.ziel, **aus); print(len(aus) // 3, 'Nächte →', a.ziel)
