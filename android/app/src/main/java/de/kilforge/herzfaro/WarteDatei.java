package de.kilforge.herzfaro;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

/**
 * Die Ereignisse, die auf die Seite warten (MainActivity.wartend), zusätzlich in einer Datei auf dem Gerät – ohne Android-Teile,
 * damit es JUnit-Tests hat (WarteDateiTest).
 *
 * Grund (Gerätetest 08.12.2026): Bei ausgeschaltetem Bildschirm friert Android die Seite nach etwa 5 Minuten ein; die Werte warten
 * dann bis zum Einschalten in der App. Beendet Android die App vorher oder ist der Akku leer, wären sie nur im Arbeitsspeicher gewesen.
 * Die Datei hält sie fest; beim nächsten Start gibt rette() die Puls-Nachrichten heraus, und die Seite trägt sie in die Aufzeichnung
 * nach (app/js/speicher/gerettet.js). Sie verlässt das Gerät nie.
 *
 * Aufbau: eine Zeile je Ereignis (JSON), angehängt. Was die Seite abgeholt UND gesichert gemeldet hat, zählt „stand“ (eigene kleine
 * Datei); ist alles gesichert, wird die Datei gekürzt. So muss beim Abholen nichts umgeschrieben werden.
 */
class WarteDatei {
    static final String NAME = "wartend.jsonl", STAND = "wartend.stand";
    /** So oft wird fest auf den Speicher geschrieben (fsync) – ein leerer Akku verliert höchstens so viel. */
    static final long FEST_ALLE_MS = 20_000;
    /** Nur diese Ereignisse braucht die Seite beim Nachtragen: genormter Puls (0x2A37) und Datenblöcke des Polar-Zusatzes (EKG, Lage). */
    static final String PULS = "\"merkmal\":\"00002a37-", ZUSATZ = "\"merkmal\":\"fb005c82-";

    private final File datei, stand;
    private FileOutputStream aus;
    private Writer schreiber;
    private long zeilen, abgeholt, gesichert, festUm, standUm;
    // abgeholt = die Seite hat sie bekommen; gesichert = die Seite hat gemeldet, dass sie in ihrer Ablage stehen (Bruecke.gesichert).
    // Nur gesichert zählt für den Stand und fürs Kürzen – Abgeholtes, das die Seite noch im Arbeitsspeicher hielt, war bei einem
    // Absturz kurz nach dem Aufwachen sonst verloren (Prüfung 08.12.2026: nach Stunden Bildschirm aus bis zu Stunden an Werten).
    // Bytes der Datei und wo die erste noch nicht abgeholte Zeile beginnt – zum Weiterlesen aus der Datei (liesWeiter), wenn die
    // Warteschlange im Arbeitsspeicher voll war (MainActivity: nach langer Bildschirm-Pause mit EKG).
    private long geschriebenBytes, leseAb;
    private boolean kaputt;               // einmal nicht schreiben können: ab dann nur noch Arbeitsspeicher (Zählung der Bytes stimmte nicht mehr)
    // Nach jedem Abholen: so viele Zeilen waren abgeholt, an dieser Stelle (Bytes) beginnt die nächste – zum Abschneiden vorne.
    private final ArrayDeque<long[]> marken = new ArrayDeque<>();
    /** Ab so vielen gesicherten Zeilen wird vorne abgeschnitten (was dahinter steht, bleibt – höchstens HINTEN_HOECHSTENS Bytes werden umkopiert). */
    static final int KUERZEN_AB = 3000;
    static final long HINTEN_HOECHSTENS = 1_000_000;
    static final long STAND_ALLE_MS = 5_000;

    WarteDatei(File ordner) {
        datei = new File(ordner, NAME);
        stand = new File(ordner, STAND);
    }

    /**
     * Liest, was von einem früheren Lauf noch nicht abgeholt war (nur Puls und Zusatz-Datenblöcke, höchstens die letzten hoechstens,
     * je Eintrag eine JSON-Zeile in Ankunftsreihenfolge), und beginnt eine leere Datei.
     */
    synchronized ArrayDeque<String> rette(int hoechstens) { return rette(hoechstens, RUECKBLICK); }

    /**
     * Auch so viele schon abgeholte Zeilen werden noch einmal angeboten: Was die Seite kurz vor dem Einfrieren abholte, lag bis zu
     * 20 s nur in ihrem Arbeitsspeicher (sie sichert alle 20 s) und war mit ihr weg. Die Seite nimmt nur, was nach ihrem zuletzt
     * gesicherten Puls liegt (gerettet.js) – doppelt wird nichts. 600 Zeilen sind bei Puls, EKG und Lage gut zwei Minuten.
     */
    static final int RUECKBLICK = 600;

    synchronized ArrayDeque<String> rette(int hoechstens, int rueckblick) {
        Gerettet g = retteInDatei(hoechstens, rueckblick);
        ArrayDeque<String> uebrig = new ArrayDeque<>();
        String z;
        while ((z = g.naechste()) != null) uebrig.add(z);
        g.fertig();
        return uebrig;
    }

    static final String GERETTET = "gerettet.jsonl";       // ältere Fassung (schon gefiltert), wird wie eine Roh-Datei ohne Sprung gelesen
    static final String ROH_VOR = "gerettet-", ROH_NACH = ".jsonl";

    /**
     * Wie rette(), aber ohne zu kopieren oder alles in den Arbeitsspeicher zu laden (nach einer Nacht mit EKG zig MB – am Zweithandy kostete
     * schon das zeilenweise Kopieren von 30 000 Zeilen 2,4 s): Die Datei wird nur umbenannt in „gerettet-<Zeit>-<Sprung>.jsonl“
     * (Sprung = so viele Zeilen am Anfang sind schon abgeholt); Gerettet filtert beim Lesen und löscht jede Datei, wenn sie gelesen ist.
     * Ein abgebrochenes früheres Nachtragen bleibt davor stehen (Reihenfolge nach Zeit im Namen) – die Seite nimmt nichts doppelt.
     */
    Gerettet retteInDatei(int hoechstens, int rueckblick) {
        verschiebe(rueckblick);
        return gerettete(hoechstens);
    }

    /** Was verschiebe() beiseitegelegt hat (auch aus früheren Läufen), zum Lesen. Langsam bei vielen MB – nicht auf dem Haupt-Faden. */
    Gerettet gerettete(int hoechstens) { return new Gerettet(datei.getParentFile(), hoechstens); }

    /**
     * Legt die Datei des vorigen Laufs beiseite (nur Umbenennen – schnell) und beginnt eine leere. Vor der ersten Zeile dieses Laufs
     * aufrufen (MainActivity: vor dem Anlegen der Warteschlange), sonst zählte die Warteschlange Zeilen, die schon beiseite liegen.
     */
    synchronized void verschiebe(int rueckblick) {
        long sprung = Math.max(0, liesStand() - rueckblick);
        schliesse();
        if (datei.exists() && datei.length() > 0) {
            long zeit = System.currentTimeMillis();
            File ziel;
            while ((ziel = new File(datei.getParentFile(), ROH_VOR + zeit + "-" + sprung + ROH_NACH)).exists()) zeit++;   // nie überschreiben
            if (!datei.renameTo(ziel)) { /* dann bleibt sie, wo sie ist, und beginneLeer leert sie – wie ohne Datei */ }
        }
        beginneLeer();
    }

    /** Eine Zeile, die die Seite lesen kann: vollständiges JSON-Objekt ohne Steuerzeichen (nach Stromausfall stehen am Ende oft Nullbytes). */
    static boolean brauchbar(String z) {
        if (!z.startsWith("{") || !z.endsWith("}")) return false;
        // Klammern außerhalb von Zeichenketten zählen: genau ein Objekt, das erst am Ende schließt (zwei halbe Zeilen nach einem
        // Abbruch ergäben sonst etwas, das wie eine Zeile aussieht – die Seite verwürfe die ganze Portion).
        int tiefe = 0; boolean text = false, maskiert = false;
        for (int i = 0; i < z.length(); i++) {
            char c = z.charAt(i);
            if (c < 0x20) return false;
            if (text) { if (maskiert) maskiert = false; else if (c == '\\') maskiert = true; else if (c == '"') text = false; continue; }
            if (c == '"') text = true;
            else if (c == '{' || c == '[') tiefe++;
            else if (c == '}' || c == ']') { if (--tiefe < 0 || (tiefe == 0 && i != z.length() - 1)) return false; }
        }
        return tiefe == 0 && !text;
    }

    /**
     * Liest die geretteten Dateien der Reihe nach (nur Puls und Zusatz) und löscht jede danach. hoechstens ist eine Sicherheitsgrenze:
     * gezählt werden alle Zeilen (auch die wenigen ohne Messwert, z. B. Abriss) – es kommen also höchstens so viele, nie mehr.
     */
    static final class Gerettet {
        private final ArrayDeque<File> dateien = new ArrayDeque<>();
        private final ArrayDeque<Long> spruenge = new ArrayDeque<>();
        private final java.util.List<File> gelesen = new java.util.ArrayList<>();
        private BufferedReader leser;
        private File offen;
        private long ueberspringenNoch;     // Zeilen am Anfang aller Dateien zusammen, die wegen hoechstens wegfallen

        Gerettet(File ordner, int hoechstens) {
            File[] alle = ordner.listFiles();
            java.util.List<File> roh = new java.util.ArrayList<>();
            if (alle != null) for (File f : alle) if (f.getName().equals(GERETTET) || (f.getName().startsWith(ROH_VOR) && f.getName().endsWith(ROH_NACH))) roh.add(f);
            java.util.Collections.sort(roh, (a, b) -> Long.compare(zeitAus(a), zeitAus(b)));
            long zeilen = 0;
            for (File f : roh) {
                long sp = sprungAus(f);
                dateien.add(f); spruenge.add(sp);
                zeilen += Math.max(0, zeilenZahl(f) - sp);
            }
            ueberspringenNoch = Math.max(0, zeilen - hoechstens);
        }

        private static long zeitAus(File f) {
            if (f.getName().equals(GERETTET)) return 0;
            try { return Long.parseLong(f.getName().substring(ROH_VOR.length()).split("-")[0]); } catch (RuntimeException e) { return 0; }
        }

        private static long sprungAus(File f) {
            if (f.getName().equals(GERETTET)) return 0;
            try { String rest = f.getName().substring(ROH_VOR.length(), f.getName().length() - ROH_NACH.length()); return Long.parseLong(rest.split("-")[1]); }
            catch (RuntimeException e) { return 0; }
        }

        /** Zeilen einer Datei, gezählt an den Bytes (ohne Text zu bilden – schnell auch bei vielen MB). */
        private static long zeilenZahl(File f) {
            long n = 0;
            byte[] puffer = new byte[64 * 1024];
            try (FileInputStream ein = new FileInputStream(f)) {
                int gelesen;
                while ((gelesen = ein.read(puffer)) > 0) for (int i = 0; i < gelesen; i++) if (puffer[i] == '\n') n++;
            } catch (IOException e) { /* dann eben weniger */ }
            return n;
        }

        /** Die nächste brauchbare Zeile – null, wenn nichts mehr da ist. Gelöscht wird erst mit fertig() (die Seite hat alles gesichert). */
        synchronized String naechste() {
            while (true) {
                try {
                    if (leser == null) {
                        if (dateien.isEmpty()) return null;
                        offen = dateien.poll();
                        long sp = spruenge.poll();
                        leser = new BufferedReader(new InputStreamReader(new FileInputStream(offen), StandardCharsets.UTF_8));
                        for (long k = 0; k < sp && leser.readLine() != null; k++) { }
                    }
                    String z;
                    while ((z = leser.readLine()) != null) {
                        if (ueberspringenNoch > 0) { ueberspringenNoch--; continue; }      // gezählt wurden alle Zeilen – so auch hier
                        if (!(z.contains(PULS) || z.contains(ZUSATZ)) || !brauchbar(z)) continue;
                        return z;
                    }
                } catch (IOException e) { /* Rest dieser Datei unlesbar */ }
                schliesseOffene();
            }
        }

        private void schliesseOffene() {
            try { if (leser != null) leser.close(); } catch (IOException e) { }
            leser = null;
            if (offen != null) gelesen.add(offen);
            offen = null;
        }

        /** Die Seite hat alles Gerettete gesichert (oder braucht es nicht): alle Dateien löschen, gelesene wie ungelesene. */
        synchronized void fertig() {
            schliesseOffene();
            //noinspection ResultOfMethodCallIgnored
            for (File f : gelesen) f.delete();
            //noinspection ResultOfMethodCallIgnored
            for (File f : dateien) f.delete();
            gelesen.clear(); dateien.clear(); spruenge.clear();
        }

        /** Alles verwerfen (es lief keine Aufzeichnung): wie fertig(), ohne zu lesen. */
        synchronized void verwirf() { fertig(); }

        /** Die nächste Portion als JSON-Liste (höchstens anzahl Einträge), „[]“ am Ende. */
        synchronized String portion(int anzahl) {
            StringBuilder b = new StringBuilder("[");
            String z;
            for (int i = 0; i < anzahl && (z = naechste()) != null; i++) { if (i > 0) b.append(','); b.append(z); }
            return b.append(']').toString();
        }
    }

    /** Die nächste Portion als JSON-Liste (höchstens anzahl Einträge) – nach langer Nacht nicht alles in einem riesigen Text. */
    static String portion(ArrayDeque<String> liste, int anzahl) {
        StringBuilder b = new StringBuilder("[");
        synchronized (liste) {
            for (int i = 0; i < anzahl && !liste.isEmpty(); i++) { if (i > 0) b.append(','); b.append(liste.poll()); }
        }
        return b.append(']').toString();
    }

    /** Bytes einer Zeile in der Datei (mit Zeilenende). */
    static long laenge(String zeile) { return zeile.getBytes(StandardCharsets.UTF_8).length + 1; }

    /** Ein neues wartendes Ereignis. jetzt = Uhrzeit in ms (für das feste Schreiben). false = nicht in der Datei (Fehler). */
    synchronized boolean schreibe(String zeile, long jetzt) {
        if (kaputt) return false;
        try {
            if (schreiber == null) oeffne(true);
            schreiber.write(zeile);
            schreiber.write('\n');
            schreiber.flush();
        } catch (IOException e) { kaputt = true; return false; /* ohne Datei geht es wie bisher nur im Arbeitsspeicher weiter */ }
        zeilen++;
        geschriebenBytes += laenge(zeile);
        // Die Zeile steht in der Datei – scheitert nur das feste Schreiben, zählt sie trotzdem (sonst stünde sie doppelt: Datei und Speicher).
        if (jetzt - festUm >= FEST_ALLE_MS) { festUm = jetzt; try { aus.getFD().sync(); } catch (IOException e) { /* beim nächsten Mal */ } }
        return true;
    }

    /**
     * Die nächsten noch nicht abgeholten Zeilen aus der Datei (höchstens anzahl, nur vollständige), ab der ersten nicht abgeholten.
     * Zählt nichts weiter – das tut abgeholt() mit den Bytes, die die Seite tatsächlich bekam. schonBytes = was im selben Abholen schon
     * aus dem Arbeitsspeicher kam (steht ebenfalls in der Datei, ist aber noch nicht als abgeholt gezählt) – wird übersprungen.
     */
    synchronized java.util.List<String> liesWeiter(int anzahl) { return liesWeiter(anzahl, 0); }

    synchronized java.util.List<String> liesWeiter(int anzahl, long schonBytes) {
        java.util.List<String> aus = new java.util.ArrayList<>();
        long leseAb = this.leseAb + schonBytes;
        if (!datei.exists() || leseAb >= geschriebenBytes) return aus;
        try (FileInputStream ein = new FileInputStream(datei)) {
            long uebersprungen = 0;
            while (uebersprungen < leseAb) { long s = ein.skip(leseAb - uebersprungen); if (s <= 0) return aus; uebersprungen += s; }
            BufferedReader r = new BufferedReader(new InputStreamReader(ein, StandardCharsets.UTF_8));
            long rest = geschriebenBytes - leseAb;
            String zeile;
            while (aus.size() < anzahl && rest > 0 && (zeile = r.readLine()) != null) {
                long l = laenge(zeile);
                if (l > rest) break;                    // noch nicht ganz geschrieben
                aus.add(zeile); rest -= l;              // auch unbrauchbare Zeilen zählen (Bytes); die Warteschlange prüft sie
            }
        } catch (IOException e) { /* was sich lesen ließ */ }
        return aus;
    }

    /**
     * Die Seite hat anzahl Ereignisse abgeholt (die ältesten); leer = jetzt wartet nichts mehr. Die Datei wird erst gekürzt, wenn sie
     * lang ist und nichts wartet – und behält dann die letzten RUECKBLICK Zeilen (als abgeholt), damit rette() sie noch anbieten kann.
     * Der Stand wird höchstens alle STAND_ALLE_MS geschrieben; ein älterer Stand bietet beim Retten nur mehr Abgeholtes an.
     */
    /** Die Seite hat anzahl Ereignisse (die ältesten noch nicht abgeholten) bekommen; bytes = ihre Länge in der Datei (laenge() je Zeile). */
    synchronized void abgeholt(int anzahl, long bytes, long jetzt) {
        abgeholt += anzahl;
        if (bytes >= 0) { leseAb = Math.min(geschriebenBytes, leseAb + bytes); marken.add(new long[] { abgeholt, leseAb }); }
        while (marken.size() > 10_000) marken.poll();
    }

    /**
     * Die Seite meldet: die ersten bisZeile Zeilen dieser Datei stehen in ihrer Ablage. Danach richtet sich der Stand (was beim Retten
     * übersprungen wird). Sind es viele, wird vorne abgeschnitten – bis auf RUECKBLICK Zeilen vor dem Gesicherten; alles danach
     * (gesichert oder nicht, abgeholt oder nicht) bleibt in derselben Reihenfolge stehen.
     * @return wie viele Zeilen vorne abgeschnitten wurden (0 = keine)
     */
    synchronized long gesichert(long bisZeile, long jetzt) {
        gesichert = Math.max(gesichert, Math.min(abgeholt, bisZeile));
        long[] schnitt = null;
        for (long[] m : marken) if (m[0] <= gesichert - RUECKBLICK) schnitt = m; else break;
        if (schnitt != null && schnitt[0] >= KUERZEN_AB && geschriebenBytes - schnitt[1] <= HINTEN_HOECHSTENS && schneideVorne(schnitt[0], schnitt[1], jetzt)) return schnitt[0];
        if (jetzt - standUm >= STAND_ALLE_MS) schreibeStand(jetzt);
        return 0;
    }

    /** Kopiert alles ab Byte ab in eine neue Datei und setzt sie an die Stelle der alten. Der Stand passt vorher schon zur neuen (sicher bei Abbruch). */
    private boolean schneideVorne(long zeilenWeg, long ab, long jetzt) {
        if (schreiber == null || kaputt) return false;
        File neu = new File(datei.getParentFile(), NAME + ".neu");
        schliesse();
        boolean ok = false;
        try (FileInputStream ein = new FileInputStream(datei); FileOutputStream raus = new FileOutputStream(neu, false)) {
            long gesprungen = 0;
            while (gesprungen < ab) { long n = ein.skip(ab - gesprungen); if (n <= 0) throw new IOException("zu kurz"); gesprungen += n; }
            byte[] puffer = new byte[64 * 1024];
            int n;
            while ((n = ein.read(puffer)) > 0) raus.write(puffer, 0, n);
            raus.getFD().sync();
            ok = true;
        } catch (IOException e) { /* dann bleibt die Datei, wie sie ist */ }
        if (ok) {
            // Erst der neue Stand, dann der Tausch: bricht es dazwischen ab, bietet der Neustart höchstens Gesichertes noch einmal an.
            long alt = gesichert;
            gesichert -= zeilenWeg;
            schreibeStand(jetzt);
            if (neu.renameTo(datei)) {
                zeilen -= zeilenWeg; abgeholt -= zeilenWeg; geschriebenBytes -= ab; leseAb -= ab;
                ArrayDeque<long[]> rest = new ArrayDeque<>();
                for (long[] m : marken) if (m[0] > zeilenWeg) rest.add(new long[] { m[0] - zeilenWeg, m[1] - ab });
                marken.clear(); marken.addAll(rest);
            } else { gesichert = alt; schreibeStand(jetzt); ok = false; }
        }
        //noinspection ResultOfMethodCallIgnored
        neu.delete();
        try { oeffne(true); } catch (IOException e) { kaputt = true; }
        return ok;
    }

    private void schreibeStand(long jetzt) {
        standUm = jetzt;
        try (Writer w = new OutputStreamWriter(new FileOutputStream(stand, false), StandardCharsets.UTF_8)) { w.write(Long.toString(gesichert)); }
        catch (IOException e) { /* dann wird beim Retten höchstens schon Abgeholtes noch einmal angeboten – die Seite nimmt nichts doppelt */ }
    }

    synchronized void schliesse() {
        try { if (schreiber != null) { schreiber.flush(); aus.getFD().sync(); schreiber.close(); } } catch (IOException e) { }
        schreiber = null; aus = null;
    }

    private void beginneLeer() {
        schliesse();
        zeilen = 0; abgeholt = 0; gesichert = 0; standUm = 0; geschriebenBytes = 0; leseAb = 0;
        marken.clear();
        //noinspection ResultOfMethodCallIgnored
        stand.delete();
        try { oeffne(false); } catch (IOException e) { schreiber = null; aus = null; }
    }

    private void oeffne(boolean anhaengen) throws IOException {
        aus = new FileOutputStream(datei, anhaengen);
        schreiber = new OutputStreamWriter(aus, StandardCharsets.UTF_8);
    }

    private long liesStand() {
        if (!stand.exists()) return 0;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(stand), StandardCharsets.UTF_8))) {
            String z = r.readLine();
            return z == null ? 0 : Math.max(0, Long.parseLong(z.trim()));
        } catch (IOException | NumberFormatException e) { return 0; }
    }
}
