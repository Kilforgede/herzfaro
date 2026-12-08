"""Kleiner EDF-Leser (nur, was die Schlafdaten brauchen): Kopf, Kanalnamen, Abtastrate, ein Kanal als physikalische Werte."""
import numpy as np


def lies_kopf(pfad):
    with open(pfad, 'rb') as f:
        h = f.read(256)
        ns = int(h[252:256])
        k = f.read(ns * 256)
    feld = lambda start, breite: [k[start + i * breite: start + (i + 1) * breite].decode('latin-1').strip() for i in range(ns)]
    o = 0
    namen = feld(o, 16); o += ns * 16
    o += ns * 80                                   # Wandler
    einheit = feld(o, 8); o += ns * 8
    pmin = [float(x) for x in feld(o, 8)]; o += ns * 8
    pmax = [float(x) for x in feld(o, 8)]; o += ns * 8
    dmin = [int(x) for x in feld(o, 8)]; o += ns * 8
    dmax = [int(x) for x in feld(o, 8)]; o += ns * 8
    o += ns * 80                                   # Vorfilter
    proben = [int(x) for x in feld(o, 8)]
    return {'kopf_bytes': 256 + ns * 256, 'n_saetze': int(h[236:244]), 'satz_s': float(h[244:252]), 'namen': namen,
            'einheit': einheit, 'pmin': pmin, 'pmax': pmax, 'dmin': dmin, 'dmax': dmax, 'proben': proben,
            'start': h[168:184].decode('latin-1')}


def lies_kanal(pfad, name):
    k = lies_kopf(pfad)
    i = next(j for j, n in enumerate(k['namen']) if n.upper().startswith(name.upper()))
    je_satz = sum(k['proben'])
    roh = np.memmap(pfad, dtype='<i2', mode='r', offset=k['kopf_bytes'])
    n = min(k['n_saetze'], len(roh) // je_satz)
    roh = np.asarray(roh[: n * je_satz]).reshape(n, je_satz)
    vor = sum(k['proben'][:i])
    werte = roh[:, vor: vor + k['proben'][i]].reshape(-1).astype(np.float64)
    m = (k['pmax'][i] - k['pmin'][i]) / (k['dmax'][i] - k['dmin'][i])
    return (werte - k['dmin'][i]) * m + k['pmin'][i], k['proben'][i] / k['satz_s'], k
