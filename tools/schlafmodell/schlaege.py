"""Herzschläge (R-Zacken) aus dem Labor-EKG – nur für das Training des Schlafphasen-Modells.
Verfahren nach Pan & Tompkins 1985 (doi:10.1109/TBME.1985.325532), vereinfacht: Bandpass 5–20 Hz, Ableitung, Quadrat, gleitendes
Fenster 150 ms; Spitzen mit mindestens 0,3 s Abstand über einer gleitenden Schwelle (40 % des 90. Perzentils der letzten 10 s);
Lage der Zacke danach am größten Betrag des gefilterten EKGs ±75 ms. Polarität egal (Betrag)."""
import numpy as np
from scipy.signal import butter, filtfilt, find_peaks
from scipy.ndimage import percentile_filter


def r_zacken(ekg, fs):
    b, a = butter(3, [5 / (fs / 2), 20 / (fs / 2)], btype='band')
    gefiltert = filtfilt(b, a, ekg)
    abl = np.diff(gefiltert, prepend=gefiltert[0])
    huelle = np.convolve(abl * abl, np.ones(int(0.15 * fs)) / int(0.15 * fs), mode='same')
    # gleitende Schwelle auf grobem Raster (schnell): je 1 s ein Wert
    grob = huelle[: len(huelle) // int(fs) * int(fs)].reshape(-1, int(fs)).max(axis=1)
    p90 = percentile_filter(grob, 90, size=10, mode='nearest')
    schwelle = np.repeat(0.4 * p90, int(fs))
    schwelle = np.concatenate([schwelle, np.full(len(huelle) - len(schwelle), schwelle[-1] if len(schwelle) else 0)])
    spitzen, _ = find_peaks(huelle, distance=int(0.3 * fs), height=schwelle)
    w = int(0.075 * fs)
    lage = np.array([s - w + int(np.argmax(np.abs(gefiltert[max(0, s - w): s + w]))) if s >= w else s for s in spitzen])
    lage = np.unique(lage)
    return lage / fs
