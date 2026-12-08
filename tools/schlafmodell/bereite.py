"""HMC-Schlafdaten (PhysioNet, CC BY 4.0) für das Training vorbereiten: je Nacht Schlagzeitpunkte aus dem EKG, Phasen je 30 s, HF-Reihe.
  python bereite.py <ordner mit SNxxx.edf und SNxxx_sleepscoring.txt> <ziel.npz>
Phasen: 0 wach, 1 leicht (N1, N2), 2 tief (N3), 3 REM; -1 = nicht bewertet."""
import sys, os, glob, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import edf, schlaege, reihe

PHASE = {'Sleep stage W': 0, 'Sleep stage N1': 1, 'Sleep stage N2': 1, 'Sleep stage N3': 2, 'Sleep stage R': 3}


def phasen(pfad, dauer_s):
    n = int(dauer_s // reihe.EPOCHE)
    y = np.full(n, -1, dtype=np.int8)
    for zeile in open(pfad, encoding='latin-1').read().splitlines()[1:]:
        teile = [s.strip() for s in zeile.split(',')]
        if len(teile) < 5 or teile[4] not in PHASE: continue
        beginn, dauer = float(teile[2]), float(teile[3])
        for k in range(int(round(dauer / reihe.EPOCHE))):
            i = int(round(beginn / reihe.EPOCHE)) + k
            if 0 <= i < n: y[i] = PHASE[teile[4]]
    return y


ordner, ziel = sys.argv[1], sys.argv[2]
nachte = {}
for p in sorted(glob.glob(os.path.join(ordner, '**', 'SN*.edf'), recursive=True)):
    if 'sleepscoring' in p: continue
    name = os.path.basename(p)[:-4]
    txt = p[:-4] + '_sleepscoring.txt'
    if not os.path.exists(txt): continue
    ekg, fs, _ = edf.lies_kanal(p, 'ECG')
    dauer = len(ekg) / fs
    s = schlaege.r_zacken(ekg, fs)
    y = phasen(txt, dauer)
    x = reihe.hf_reihe(s, len(y) * reihe.EPOCHE)
    nachte[name] = (x, y, s.astype(np.float32))
    print(name, f'{dauer / 3600:.1f} h', len(s), 'Schläge', f'gültig {x[1].mean():.2f}', np.bincount(y[y >= 0], minlength=4), flush=True)
np.savez_compressed(ziel, **{f'{k}_x': v[0] for k, v in nachte.items()}, **{f'{k}_y': v[1] for k, v in nachte.items()}, **{f'{k}_s': v[2] for k, v in nachte.items()})
print(len(nachte), 'Nächte →', ziel)
