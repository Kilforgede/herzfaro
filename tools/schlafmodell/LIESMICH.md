# Schlafphasen-Modell

Eigenes kleines Faltungsnetz für die Schätzung wach / REM / Nicht-REM aus Schlagabständen (App: `app/js/kern/schlafphasen.js`,
Gewichte `app/daten/schlafmodell.json`). Verfahren, Prüfung und Grenzen: `tools/notes/wissenschaft.md`, Abschnitt 6.

Trainingsdaten: HMC sleep staging database 1.1 (Alvarez-Estevez & Rijsman 2022, PhysioNet, CC BY 4.0, doi:10.13026/t79q-fr32).
Die Daten liegen **nicht** im Repo (rund 13 GB, bei PhysioNet unter der doi oben).

1. `python bereite.py <ordner mit SNxxx.edf> <hmc.npz>` – R-Zacken aus dem EKG (`schlaege.py`), Phasen je 30 s, Reihe (`reihe.py`)
2. `python trainiere.py <hmc.npz> <ziel> --gewicht wurzel --kanal 32 --runden 100 --luecken 3` – 5-fache Kreuzvalidierung nach Nächten, danach
   Modell auf allen Nächten; `pruefung.json` (Kappa, Matrizen), `modell.json`
3. `modell.json` nach `app/daten/schlafmodell.json` (mit `"zeigen": "drei"`, Werte auf 5 Stellen gerundet)
4. `python vergleich.py` – Vergleichswerte für `tests/schlafphasen.test.mjs` neu erzeugen
5. `python robust.py <hmc.npz> app/daten/schlafmodell.json [alle|runden|zittern|fehlend|luecken]` – Robustheit gegen Brustgurt-Eigenheiten

Python 3 mit torch, numpy und scipy. `bereite.py` liest die Nächte aus dem entpackten Download.
