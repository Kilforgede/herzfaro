"""Herzfrequenz-Reihe für das Schlafphasen-Modell – genau so auch in der App (app/js/kern/schlafphasen.js; Test vergleicht beide).
Aus Schlagzeitpunkten (s): Abstände; unplausible (unter 0,3 s, über 2 s, oder mehr als 30 % vom Median der 9 umgebenden Abstände
entfernt) gelten als ungültig. Herzfrequenz (60/Abstand) am Ende jedes Abstands, linear auf ein 2-Hz-Raster gelegt; Rasterpunkte,
deren nächster gültiger Schlag weiter als 3 s entfernt ist, gelten als ungültig. Je Nacht robust genormt: (HF − Median) / (Q75 − Q25)
über die gültigen Punkte; ungültige Punkte = 0. Zwei Kanäle: genormte HF, gültig (0/1).
Fassung 2 (mit_schwankung=True) dazu als dritter Kanal die Schwankung von Schlag zu Schlag: Betrag der Differenz aufeinanderfolgender
gültiger Abstände (ms), geteilt durch ihren Median über die Nacht, am Ende des zweiten Abstands, linear auf das Raster, begrenzt auf 0…5
(ungültig = 0). Reihenfolge der Kanäle: HF, Schwankung, gültig."""
import numpy as np

RATE = 2.0           # Hz
EPOCHE = 30          # s
MIN_RR, MAX_RR, ABWEICHUNG, NACHBARN, LUECKE_S = 0.3, 2.0, 0.3, 9, 3.0


def gueltige_abstaende(schlaege):
    t = np.asarray(schlaege, dtype=np.float64)
    rr = np.diff(t)
    ok = (rr >= MIN_RR) & (rr <= MAX_RR)
    h = NACHBARN // 2
    p = np.pad(rr, h, mode='edge')
    fenster = np.lib.stride_tricks.sliding_window_view(p, NACHBARN)
    med = np.median(fenster, axis=1)
    ok &= np.abs(rr - med) <= ABWEICHUNG * med
    return t[1:], rr, ok


def hf_reihe(schlaege, dauer_s, mit_schwankung=False):
    """→ x [2 oder 3, n] float32, n = Anzahl 2-Hz-Punkte für dauer_s."""
    n = int(round(dauer_s * RATE))
    raster = np.arange(n) / RATE
    x = np.zeros((3 if mit_schwankung else 2, n), dtype=np.float32)
    if len(schlaege) < 3: return x
    t, rr, ok = gueltige_abstaende(schlaege)
    folgt = ok[1:] & ok[:-1]                          # zwei gültige Abstände hintereinander
    t_d, d = t[1:][folgt], np.abs(np.diff(rr))[folgt] * 1000
    t, hf = t[ok], 60.0 / rr[ok]
    if len(t) < 10: return x
    werte = np.interp(raster, t, hf)
    # Abstand zum nächsten gültigen Schlag
    j = np.clip(np.searchsorted(t, raster), 1, len(t) - 1)
    naechst = np.minimum(np.abs(raster - t[j - 1]), np.abs(t[j] - raster))
    gueltig = naechst <= LUECKE_S
    if gueltig.sum() < 10: return x
    med = np.median(werte[gueltig]); q25, q75 = np.percentile(werte[gueltig], [25, 75])
    spanne = max(q75 - q25, 1.0)
    x[0] = np.where(gueltig, (werte - med) / spanne, 0).astype(np.float32)
    x[-1] = gueltig.astype(np.float32)
    if mit_schwankung and len(d) >= 10:
        dm = max(np.median(d), 1.0)
        x[1] = np.where(gueltig, np.clip(np.interp(raster, t_d, d) / dm, 0, 5), 0).astype(np.float32)
    return x
