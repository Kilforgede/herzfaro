# Herzfaro – Regeln für Mitwirkende (Menschen und KI-Helfer)

Herzfaro ist ein Herz-Tagebuch als Web-App für Herzfrequenz-Sensoren mit Bluetooth. Es misst und dokumentiert; es deutet nicht.
Wer etwas beiträgt, hält sich an die folgenden Regeln – der Code verweist an vielen Stellen auf sie („AGENTS.md“).
Übersicht, Start und Ordner: [`README.md`](README.md). Verfahren mit Quellen: [`tools/notes/wissenschaft.md`](tools/notes/wissenschaft.md).

## Feste Regeln des Produkts

- **Reines HTML, CSS und JavaScript, ohne Server-Logik.** Der Server liefert nur Dateien aus. Kein Konto, keine Anmeldung, keine
  Analyse-Dienste, keine Schriften oder Skripte von fremden Adressen (alles liegt im Projekt). Nach dem ersten Laden muss die App
  ohne Internet laufen.
- **Möglichst alle Sensoren, möglichst alle Geräte.** Daraus folgt für den Aufbau:
  - Grundlage ist der **genormte Bluetooth-Herzfrequenz-Dienst**, den fast jeder Gurt spricht. Alles, was nur einzelne Geräte können
    (EKG und Lage beim Polar H10), ist eine **Zusatzfähigkeit**, die die App beim Verbinden erkennt – nie eine Voraussetzung. Nichts im
    Kern darf einen Hersteller voraussetzen; gerätespezifischer Code liegt in eigenen Dateien je Gerätefamilie (`app/js/geraet/`).
  - Jede Auswertung sagt, was sie braucht (Puls, Schlagabstände, EKG, Lage), und wird nur angeboten, wenn der Sensor es liefert –
    mit einem Satz, warum etwas fehlt. Liefert ein Sensor keine Schlagabstände, gehen Puls-Auswertungen trotzdem.
  - Was auf welchem Browser geht, steht ehrlich in der App; wo Bluetooth im Browser fehlt, bleiben Ansehen, Bericht, Sichern und der
    Import von Dateien anderer Apps nutzbar. Keine Funktion darf abstürzen, nur weil Bluetooth fehlt.
- **Daten bleiben im Browser.** Aufzeichnungen, Notizen und Einstellungen liegen ausschließlich auf dem Gerät (Browser-Speicher).
  Es gibt **keinen** Aufruf, der Messdaten, Kennungen des Sensors oder Nutzungsdaten irgendwohin sendet – auch nicht für
  Fehlerberichte.
- **Sichern und Einlesen gehören zum Kern**, weil der Browser-Speicher verloren gehen kann: als Text-Code und als Datei. Hin und
  zurück ergibt dieselben Daten; ältere Fassungen bleiben lesbar (Formatnummer im Code).
- **Alles aufzeichnen können, nicht nur „Aktivitäten“.** Eine Aufzeichnung hat eine frei benennbare Art, freie Schlagworte und
  Marken mit Zeitpunkt. Die App gibt Vorschläge, schreibt aber keine feste Liste vor.
- **Messen und beschreiben, nie urteilen.** Die App nennt die Beobachtung als Messwert mit Verfahren („Puls im Liegen 68, nach
  5 Minuten Stehen 110; gemittelt über 30 Sekunden; 2 % der Schläge als Fehlmessung verworfen“) – ohne Schwelle, ohne Einordnung.
  Jeder technische Hinweis nennt, was man selbst prüfen kann (Gurt sitzt? Elektroden feucht?). Für Beschwerden, die ein Notfall sein
  können, steht ein für alle gleicher Hinweis auf den Notruf in der App – nie ausgelöst durch einen Messwert.
- **Die App deutet nicht** (Hintergrund: `wissenschaft.md` Abschnitt 7 – solche Funktionen können eine App zum Medizinprodukt
  machen). **Nicht gebaut werden:**
  - der Abgleich eigener Werte mit Krankheitskriterien (keine Schwelle neben dem Pulsanstieg, kein „Kriterium erfüllt“),
  - Hinweise oder Warnungen auf Rhythmus-Auffälligkeiten (unregelmäßiger Rhythmus, Extraschläge, Pausen als Befund),
  - Alarme, die ein Messwert auslöst und die zu ärztlichem Handeln auffordern; Ampelfarben; Bewertungen wie „auffällig“/„unauffällig“.

  **Gebaut wird** alles, was misst und dokumentiert: Puls, Schlagabstände, Kennzahlen als Zahl mit Verfahren, Lage, Pulsänderung
  nach einem Lagewechsel als Messwert, Marken und Umstände, Kurven, eigener Verlauf über Tage, Messprotokolle geführter Messungen,
  Export.

  **Eine Ausnahme fürs Wohlbefinden:** die Anzeige „Anspannung“ in drei Stufen aus der Herzschlag-Variabilität **im Vergleich zum
  eigenen üblichen Bereich** der Person (entspannter als üblich / wie üblich / angespannter als üblich), nur in Ruhe, erst wenn genug
  eigene Aufzeichnungen da sind. Kein Vergleich mit Bevölkerungswerten, kein Krankheitsbezug, keine Warnung, nicht im Bericht; die
  Formel steht mit Quelle in `wissenschaft.md`. **Technische Hinweise** sind keine Deutung und erwünscht: Gurt verloren, Signal
  schlecht, Schlagabstände fehlen, Abschnitt nicht auswertbar, Speicher voll. Keine Krankheitsnamen in Oberfläche, Namen der
  Messungen, Bericht und Dateinamen.
- **Kein Verfahren ohne Quelle.** Jedes Rechen- und Erkennungsverfahren steht mit Fundstelle in `tools/notes/wissenschaft.md` und ist
  im Bericht nachlesbar (Verfahren, Parameter, Quelle, Grenzen der Messung). Nichts aus dem Gedächtnis übernehmen; wo die
  Fachliteratur uneins ist, steht das dabei.
- **Rohdaten vor Deutung.** Gespeichert werden die Messwerte des Sensors, wie sie ankommen (mit Zeitstempel und Lücken). Bereinigte
  Werte und Kennzahlen werden daraus berechnet. Der Bericht zeigt, wie viel verworfen wurde.
- **Rechnen als reine Funktionen mit Tests.** Alles, was rechnet, liegt ohne Browser-Abhängigkeit in `app/js/kern/` und hat Tests
  (`npm run pruef`).
- **Schön und ruhig.** Zuerst fürs Handy, bedienbar mit einer Hand und auch dann, wenn es einem schlecht geht: große Ziele (mindestens
  56 px), wenig Text, eine Hauptaktion je Bildschirm. Während einer Aufzeichnung keine Animation, die Akku frisst; dunkle Ansicht.
  Kurve in Violett auf Rasterpapier, bewusst kein Rot und keine Ampelfarben (Einzelheiten am Anfang von `app/css/app.css`).
- **Der Bericht ist für Ärzte.** Sachlich, auf Papier lesbar (Druck/PDF aus dem Browser), mit Zeitraum, Gerät, Verfahren, Kurven,
  Tabellen und Marken – ohne Werbung und ohne Wertung.
- **Gesundheitsdaten nie ins Repo.** Als Testdaten nur künstliche Reihen.
- **Deutsch und Englisch.** Jeder Text der Oberfläche und des Berichts liegt in beiden Sprachen in `app/js/texte/`, nie fest im Code;
  die Tests stellen sicher, dass in keiner Sprache ein Text fehlt. Alltagssprache; Fachwörter nur mit Erklärung.
- **Gespeicherte Schlüssel heißen „herzspur“** (Ablage, Einstellungen, Kennung der Sicherung, Cache-Name) – der frühere Arbeitsname.
  Nie umbenennen, sonst sind vorhandene Daten weg.
