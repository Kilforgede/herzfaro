# Herzfaro

Ein Herz-Tagebuch als Web-App und Android-App für Herzfrequenz-Sensoren mit Bluetooth – Brustgurte wie der Polar H10 und alle Geräte,
die den genormten Bluetooth-Herzfrequenz-Dienst sprechen. Herzfaro zeichnet Puls und Schlag-zu-Schlag-Abstände auf (beim H10 auch EKG
und Lage), führt durch Messungen wie „Liegen und Stehen“, zeichnet auf Wunsch 24 oder 48 Stunden oder eine Nacht auf (mit geschätzter
Liegezeit und geschätzten Schlafphasen), zeigt Messwerte und Messgüte und erstellt einen sachlichen Messbericht zum Ausdrucken.

**Ausprobieren:** <https://herzfaro.kilforge.de/> – auch ohne Gurt mit dem Übungs-Sensor.

*English below.*

## Grundsätze

- **Misst und dokumentiert, deutet nicht.** Herzfaro nennt Messwerte mit Verfahren („Puls im Liegen 68, nach 5 Minuten Stehen
  110; gemittelt über 30 Sekunden“) – ohne Schwellen, ohne Einordnung, ohne Krankheitsnamen, ohne Alarme. Herzfaro ist **kein
  Medizinprodukt** und ersetzt keine ärztliche Untersuchung.
- **Daten bleiben auf dem Gerät.** Aufzeichnungen liegen nur im Browser (IndexedDB). Kein Konto, keine Anmeldung, keine Analyse,
  keine fremden Schriften oder Skripte; nach dem ersten Laden läuft die App ohne Internet. Sichern und Umziehen geht über eine Datei
  oder einen Text-Code.
- **Kein Verfahren ohne Quelle.** Jedes Rechenverfahren (Artefakte, Kennzahlen, Lage, Auswertung der Messungen) steht mit Fundstelle
  in [`tools/notes/wissenschaft.md`](tools/notes/wissenschaft.md); die ausführlichen Recherche-Notizen liegen in
  [`research_notes/`](research_notes/). Der Bericht nennt Verfahren, Parameter und Grenzen der Messung.
- **Rohdaten zuerst.** Gespeichert wird, was der Sensor schickt, mit Zeitstempeln und ehrlichen Lücken; alles Berechnete entsteht
  daraus neu.
- **Möglichst viele Sensoren und Geräte.** Grundlage ist der genormte Dienst; Zusätze einzelner Geräte (EKG und Lage des H10) erkennt
  die App beim Verbinden. Ohne Bluetooth im Browser (iPhone, Firefox, Safari) lassen sich Schlagabstände aus Dateien anderer Apps
  einlesen (Textdateien wie Elite HRV oder Kubios, FIT-Dateien von Garmin und anderen Uhren).

## Browser

Bluetooth aus dem Browser gibt es in Chrome, Edge und Samsung Internet auf Android, Windows, macOS und ChromeOS. Auf dem iPhone, in
Firefox und in Safari fehlt es; Ansehen, Bericht, Sichern und der Datei-Import gehen dort trotzdem.

## Entwickeln

Reines HTML, CSS und JavaScript ohne Bauschritt und ohne Abhängigkeiten. Gebraucht wird nur Node.js (für den lokalen Server und die
Tests).

```sh
# Android-App (JDK 17, Android-SDK): cd android && ./gradlew :app:assembleDebug
npm start          # http://localhost:8140 – ohne Gurt über „Ohne Gerät ausprobieren“
npm run pruef      # Prüfung: Syntax, keine fremden Adressen, alle Tests
npm test           # nur die Tests (node --test)
```

| Pfad | Inhalt |
| :--- | :--- |
| `app/` | die App – genau dieser Ordner wird ausgeliefert |
| `app/js/kern/` | alles, was rechnet, ohne Browser-Abhängigkeit und mit Tests |
| `app/js/geraet/` | Datenquellen (Web Bluetooth, Übungs-Sensor); gerätespezifischer Code nur hier |
| `app/js/speicher/` | Ablage im Browser, Rekorder, Sicherung |
| `app/js/ui/` | Oberfläche |
| `app/js/texte/` | alle Texte, Deutsch und Englisch |
| `android/` | Android-App: WebView um `app/`, natives Bluetooth über eine Brücke (`app/js/geraet/android-bruecke.js`), Dienst für Messungen bei ausgeschaltetem Bildschirm; ohne Internet-Berechtigung |
| `tests/` | Tests für `node --test` – Gerät und Browser sind Attrappen |
| `tools/` | lokaler Server, Prüfung, Erzeugen von Farbsätzen, Symbolen und gesprochenen Ansagen; `tools/schlafmodell/`: Training und Prüfung des Schlafphasen-Modells |

**So entsteht der Code:** Herzfaro wird mit KI-Hilfe geschrieben (Claude von Anthropic, als mehrere zusammenarbeitende Agenten),
angeleitet und am eigenen Gerät geprüft vom Entwickler. Abgesichert wird es durch automatische Tests (`npm run pruef`, JUnit für den
Android-Teil), durch eine unabhängige Prüfung durch einen zweiten Agenten vor jeder riskanten Änderung (Speichern, Android, Sicherung,
Rechenverfahren, Bericht) und durch Gerätetests mit echtem Brustgurt.

Beiträge sind willkommen. Bitte die Grundsätze oben beachten – insbesondere: keine Deutung von Messwerten, keine Netzaufrufe mit
Messdaten, jedes neue Verfahren mit Quelle in `wissenschaft.md` und mit Tests, jeder Text in beiden Sprachen.

## Lizenz

Herzfaro steht unter der **GNU General Public License, Version 3 oder (nach deiner Wahl) jeder späteren Version** (GPL-3.0-or-later,
[`LICENSE`](LICENSE)).

- Schrift **Atkinson Hyperlegible**: © 2020 Braille Institute of America, Inc., SIL Open Font License 1.1
  ([`app/schrift/OFL.txt`](app/schrift/OFL.txt)).
- Gesprochene Ansagen und Meditationen: lokal erzeugt mit Qwen3-TTS (Apache 2.0) aus einer synthetisch entworfenen Stimme (keine
  echte Person); Texte und Skripte in `tools/stimme/`.
- Schlafphasen-Modell (`app/daten/schlafmodell.json`): eigenes Modell, trainiert an der
  [HMC Sleep Staging Database 1.1](https://doi.org/10.13026/t79q-fr32) (Alvarez-Estevez & Rijsman 2022, PhysioNet, CC BY 4.0);
  Werkzeuge in `tools/schlafmodell/`, Verfahren und Genauigkeit in `tools/notes/wissenschaft.md`.

---

## English

Herzfaro is a heart diary as a web app and Android app for Bluetooth heart rate sensors – chest straps such as the Polar H10 and any
device speaking the standard Bluetooth Heart Rate Service. It records heart rate and beat-to-beat intervals (with the H10 also ECG and
posture), guides through measurements such as “lying and standing”, can record for 24 or 48 hours or overnight (with estimated time
lying still and estimated sleep stages), shows values and signal quality and produces a factual report for printing.

- **Measures and documents, never interprets** – values with their method, no thresholds, no disease names, no alarms. **Not a
  medical device.**
- **Data stays on the device** – browser storage only; no account, no analytics, no third-party resources; works offline after the
  first load.
- **Every method has a source** – see `tools/notes/wissenschaft.md` (German) and `research_notes/` (English).
- Web Bluetooth works in Chromium browsers on Android, Windows, macOS and ChromeOS. Without it (iPhone, Firefox, Safari), viewing,
  reports, backup and importing interval files from other apps (text files such as Elite HRV or Kubios, FIT files from Garmin and other watches) still work.

Run `npm start` (http://localhost:8140) and `npm run pruef`. The user interface is available in German and English.

**How the code is written:** Herzfaro is written with AI assistance (Claude by Anthropic, as several cooperating agents), directed and
tested on real devices by the developer. It is safeguarded by automated tests (`npm run pruef`, JUnit for the Android part), an
independent review by a second agent before every risky change (storage, Android, backup, calculation methods, report) and device
tests with a real chest strap.

Licensed under the **GNU GPL v3 or later** (GPL-3.0-or-later). Font: Atkinson Hyperlegible, SIL OFL 1.1. Sleep stage model trained on the
[HMC Sleep Staging Database 1.1](https://doi.org/10.13026/t79q-fr32) (Alvarez-Estevez & Rijsman 2022, PhysioNet, CC BY 4.0).
