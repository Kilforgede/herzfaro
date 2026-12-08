"""Schlafphasen-Modell trainieren und ehrlich prüfen.
  python trainiere.py <daten.npz> <ziel-ordner> [--falten 5] [--runden 60]
Prüfung: k-fache Kreuzvalidierung nach Nächten (jede Nacht wird genau einmal von einem Modell bewertet, das sie nie gesehen hat);
berichtet Kappa und Genauigkeit für 4 Stufen (wach/leicht/tief/REM) und 3 Stufen (wach/REM/Nicht-REM). Danach ein Modell auf allen
Nächten mit derselben Rundenzahl; Gewichte als JSON für die App (modell.json).
Aufbau (eigene Wahl, angelehnt an Sridhar 2020, doi:10.1038/s41746-020-0291-x: Herzfrequenz 2 Hz über die ganze Nacht, je Nacht
genormt, Faltungsnetz): Kodierer je 30 s (Faltungen mit Verkleinerung 2·2·3·5 = 60), danach gedehnte Faltungen über die Epochen
(Dehnung 1…32, beidseitig – die ganze Nacht ist bekannt), 1×1-Faltung zu 4 Stufen."""
import sys, os, json, argparse, numpy as np, torch, torch.nn as nn, torch.nn.functional as F

ap = argparse.ArgumentParser(); ap.add_argument('daten'); ap.add_argument('ziel')
ap.add_argument('--falten', type=int, default=5); ap.add_argument('--runden', type=int, default=60); ap.add_argument('--seed', type=int, default=1)
ap.add_argument('--gewicht', default='wurzel', choices=['voll', 'wurzel', 'keins']); ap.add_argument('--kanal', type=int, default=32); ap.add_argument('--lr', type=float, default=2e-3)
ap.add_argument('--luecken', type=float, default=0.0, help='mittlere Zahl künstlicher Funklücken je Stunde (0 = aus)')
a = ap.parse_args()
torch.manual_seed(a.seed); np.random.seed(a.seed)
geraet = 'cuda' if torch.cuda.is_available() else 'cpu'
d = np.load(a.daten)
namen = sorted({k[:-2] for k in d.files if k.endswith('_x')})
X = {n: d[n + '_x'] for n in namen}; Y = {n: d[n + '_y'].astype(np.int64) for n in namen}
K = 4
EIN = next(iter(X.values())).shape[0]
KANAL, DEHNUNGEN = a.kanal, [1, 2, 4, 8, 16, 32]


class Modell(nn.Module):
    def __init__(self):
        super().__init__()
        self.kod = nn.ModuleList([nn.Conv1d(EIN, 16, 5, padding=2), nn.Conv1d(16, 16, 5, padding=2), nn.Conv1d(16, 32, 5, padding=2), nn.Conv1d(32, KANAL, 5, padding=2)])
        self.pools = [2, 2, 3, 5]
        self.dehn = nn.ModuleList([nn.Conv1d(KANAL, KANAL, 3, padding=dd, dilation=dd) for dd in DEHNUNGEN])
        self.aus = nn.Conv1d(KANAL, K, 1)

    def forward(self, x):                      # x [B, 2, 60·E]
        for c, p in zip(self.kod, self.pools): x = F.max_pool1d(F.relu(c(x)), p)
        for c in self.dehn: x = x + F.relu(c(x))
        return self.aus(x)                     # [B, K, E]


def kappa(w, v, k):
    m = np.zeros((k, k)); np.add.at(m, (w, v), 1); n = m.sum()
    po = np.trace(m) / n; pe = (m.sum(0) * m.sum(1)).sum() / n / n
    return (po - pe) / (1 - pe), po, m


drei = np.array([0, 1, 1, 2])          # wach, Nicht-REM, REM


def trainiere(liste):
    m = Modell().to(geraet); opt = torch.optim.Adam(m.parameters(), a.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.runden)
    alle = np.concatenate([Y[n][Y[n] >= 0] for n in liste]); roh = len(alle) / (K * np.bincount(alle, minlength=K))
    gew = torch.tensor({'voll': roh, 'wurzel': np.sqrt(roh), 'keins': np.ones(K)}[a.gewicht], dtype=torch.float32, device=geraet)
    for r in range(a.runden):
        m.train()
        for n in np.random.permutation(liste):
            x, y = X[n], Y[n]
            # Zufallsausschnitt (mind. 4 h) und leichtes Rauschen – gegen Auswendiglernen
            E = len(y); lang = min(E, max(480, int(E * np.random.uniform(0.6, 1.0)))); s = np.random.randint(0, E - lang + 1)
            xx = torch.tensor(x[:, s * 60:(s + lang) * 60][None], device=geraet); yy = torch.tensor(y[s:s + lang][None], device=geraet)
            xx = xx.clone(); xx[:, 0] = xx[:, 0] * float(np.random.uniform(0.8, 1.2)) + 0.05 * torch.randn_like(xx[:, 0]) * xx[:, -1]
            if a.luecken:          # Funklücken wie am Brustgurt: kurze (10–60 s) und einzelne lange (2–5 min) Stellen ohne Schläge
                n = xx.shape[-1]
                for _ in range(np.random.poisson(lang / 120 * a.luecken)):
                    laenge = int(np.random.uniform(20, 120)) if np.random.random() < 0.85 else int(np.random.uniform(240, 600))
                    b = np.random.randint(0, max(1, n - laenge)); xx[:, :, b:b + laenge] = 0
            aus = m(xx)
            verlust = F.cross_entropy(aus, yy, weight=gew, ignore_index=-1)
            opt.zero_grad(); verlust.backward(); opt.step()
        sched.step()
    return m


def sage(m, n):
    m.eval()
    with torch.no_grad(): return m(torch.tensor(X[n][None], device=geraet))[0].argmax(0).cpu().numpy()


falten = np.array_split(np.random.permutation(namen), a.falten)
wahr, vorh, je_nacht = [], [], []
for i, test in enumerate(falten):
    m = trainiere([n for n in namen if n not in set(test)])
    for n in test:
        v = sage(m, n)[:len(Y[n])]; ok = Y[n] >= 0
        wahr.append(Y[n][ok]); vorh.append(v[ok]); je_nacht.append(kappa(drei[Y[n][ok]], drei[v[ok]], 3)[0])
    print(f'Falte {i + 1}/{a.falten} fertig', flush=True)
w, v = np.concatenate(wahr), np.concatenate(vorh)
k4, g4, m4 = kappa(w, v, 4); k3, g3, m3 = kappa(drei[w], drei[v], 3)
ergebnis = {'naechte': len(namen), 'epochen': int(len(w)), 'kappa4': round(k4, 3), 'genau4': round(g4, 3), 'kappa3': round(k3, 3), 'genau3': round(g3, 3),
            'kappa3_naechte_p25_p50_p75': [round(float(x), 3) for x in np.percentile(je_nacht, [25, 50, 75])],
            'matrix4': m4.astype(int).tolist(), 'matrix3': m3.astype(int).tolist(), 'runden': a.runden, 'falten': a.falten, 'seed': a.seed, 'gewicht': a.gewicht, 'kanal': a.kanal, 'lr': a.lr, 'luecken': a.luecken}
print(json.dumps(ergebnis, indent=1))
os.makedirs(a.ziel, exist_ok=True)
json.dump(ergebnis, open(os.path.join(a.ziel, 'pruefung.json'), 'w'), indent=1)
m = trainiere(namen)
gewichte = {k: {'form': list(t.shape), 'werte': [round(float(x), 6) for x in t.detach().cpu().numpy().reshape(-1)]} for k, t in m.state_dict().items()}
json.dump({'fassung': 1, 'kanaele': EIN, 'stufen': ['wach', 'leicht', 'tief', 'rem'], 'pools': [2, 2, 3, 5], 'dehnungen': DEHNUNGEN, 'gewichte': gewichte, 'pruefung': ergebnis},
          open(os.path.join(a.ziel, 'modell.json'), 'w'))
torch.save(m.state_dict(), os.path.join(a.ziel, 'modell.pt'))
print('Parameter', sum(p.numel() for p in m.parameters()))
