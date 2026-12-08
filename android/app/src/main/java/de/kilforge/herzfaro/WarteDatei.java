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
 * Aufbau: eine Zeile je Ereignis (JSON), angehängt. Was die Seite abgeholt hat, zählt „stand“ (eigene kleine Datei); ist nichts mehr
 * übrig, wird die Datei geleert. So muss beim Abholen nichts umgeschrieben werden.
 */
final class WarteDatei {
    static final String NAME = "wartend.jsonl", STAND = "wartend.stand";
    /** So oft wird fest auf den Speicher geschrieben (fsync) – ein leerer Akku verliert höchstens so viel. */
    static final long FEST_ALLE_MS = 20_000;
    /** Nur diese Ereignisse braucht die Seite beim Nachtragen: genormter Puls (0x2A37) und Datenblöcke des Polar-Zusatzes (EKG, Lage). */
    static final String PULS = "\"merkmal\":\"00002a37-", ZUSATZ = "\"merkmal\":\"fb005c82-";

    private final File datei, stand;
    private FileOutputStream aus;
    private Writer schreiber;
    private long zeilen, abgeholt, festUm, standUm;
    // Bytes der Datei und wo die erste noch nicht abgeholte Zeile beginnt – zum Weiterlesen aus der Datei (liesWeiter), wenn die
    // Warteschlange im Arbeitsspeicher voll war (MainActivity: nach langer Bildschirm-Pause mit EKG).
    private long geschriebenBytes, leseAb;
    private boolean kaputt;               // einmal nicht schreiben können: ab dann nur noch Arbeitsspeicher (Zählung der Bytes stimmte nicht mehr)
    private final ArrayDeque<String> zuletzt = new ArrayDeque<>();   // die zuletzt geschriebenen Zeilen (für den Rückblick beim Kürzen)
    /** Ab so vielen Zeilen wird gekürzt, sobald nichts mehr wartet; so oft höchstens der Stand geschrieben. */
    static final int KUERZEN_AB = 3000;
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
    synchronized Gerettet retteInDatei(int hoechstens, int rueckblick) {
        long sprung = Math.max(0, liesStand() - rueckblick);
        schliesse();
        if (datei.exists() && datei.length() > 0) {
            long zeit = System.currentTimeMillis();
            File ziel;
            while ((ziel = new File(datei.getParentFile(), ROH_VOR + zeit + "-" + sprung + ROH_NACH)).exists()) zeit++;   // nie überschreiben
            if (!datei.renameTo(ziel)) { /* dann bleibt sie, wo sie ist, und beginneLeer leert sie – wie ohne Datei */ }
        }
        beginneLeer();
        return new Gerettet(datei.getParentFile(), hoechstens);
    }

    /**
     * Liest die geretteten Dateien der Reihe nach (nur Puls und Zusatz) und löscht jede danach. hoechstens ist eine Sicherheitsgrenze:
     * gezählt werden alle Zeilen (auch die wenigen ohne Messwert, z. B. Abriss) – es kommen also höchstens so viele, nie mehr.
     */
    static final class Gerettet {
        private final ArrayDeque<File> dateien = new ArrayDeque<>();
        private final ArrayDeque<Long> spruenge = new ArrayDeque<>();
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

        /** Die nächste brauchbare Zeile – null, wenn nichts mehr da ist (dann sind die Dateien gelöscht). */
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
                        if (!(z.contains(PULS) || z.contains(ZUSATZ)) || !z.startsWith("{") || !z.endsWith("}")) continue;
                        if (ueberspringenNoch > 0) { ueberspringenNoch--; continue; }
                        return z;
                    }
                } catch (IOException e) { /* Rest dieser Datei unlesbar */ }
                schliesseOffene();
            }
        }

        private void schliesseOffene() {
            try { if (leser != null) leser.close(); } catch (IOException e) { }
            leser = null;
            //noinspection ResultOfMethodCallIgnored
            if (offen != null) offen.delete();
            offen = null;
        }

        /** Alles verwerfen (die Seite braucht es nicht – es lief keine Aufzeichnung): Dateien löschen, ohne sie zu lesen. */
        synchronized void verwirf() {
            schliesseOffene();
            //noinspection ResultOfMethodCallIgnored
            for (File f : dateien) f.delete();
            dateien.clear(); spruenge.clear();
        }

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
            zeilen++;
            geschriebenBytes += laenge(zeile);
            zuletzt.add(zeile);
            if (zuletzt.size() > RUECKBLICK) zuletzt.poll();
            if (jetzt - festUm >= FEST_ALLE_MS) { aus.getFD().sync(); festUm = jetzt; }
            return true;
        } catch (IOException e) { kaputt = true; return false; /* ohne Datei geht es wie bisher nur im Arbeitsspeicher weiter */ }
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
                aus.add(zeile); rest -= l;
            }
        } catch (IOException e) { /* was sich lesen ließ */ }
        return aus;
    }

    /**
     * Die Seite hat anzahl Ereignisse abgeholt (die ältesten); leer = jetzt wartet nichts mehr. Die Datei wird erst gekürzt, wenn sie
     * lang ist und nichts wartet – und behält dann die letzten RUECKBLICK Zeilen (als abgeholt), damit rette() sie noch anbieten kann.
     * Der Stand wird höchstens alle STAND_ALLE_MS geschrieben; ein älterer Stand bietet beim Retten nur mehr Abgeholtes an.
     */
    synchronized void abgeholt(int anzahl, boolean leer, long jetzt) { abgeholt(anzahl, -1, leer, jetzt); }

    /** bytes = Länge der abgeholten Zeilen in der Datei (laenge() je Zeile); -1 = unbekannt (ohne Weiterlesen aus der Datei). */
    synchronized void abgeholt(int anzahl, long bytes, boolean leer, long jetzt) {
        abgeholt += anzahl;
        if (bytes >= 0) leseAb = Math.min(geschriebenBytes, leseAb + bytes);
        if (leer && zeilen >= KUERZEN_AB) {
            ArrayDeque<String> behalten = new ArrayDeque<>(zuletzt);
            beginneLeer();
            for (String z : behalten) schreibe(z, jetzt);
            abgeholt = zeilen;
            leseAb = geschriebenBytes;
            schreibeStand(jetzt);
            return;
        }
        if (jetzt - standUm >= STAND_ALLE_MS) schreibeStand(jetzt);
    }

    private void schreibeStand(long jetzt) {
        standUm = jetzt;
        try (Writer w = new OutputStreamWriter(new FileOutputStream(stand, false), StandardCharsets.UTF_8)) { w.write(Long.toString(abgeholt)); }
        catch (IOException e) { /* dann wird beim Retten höchstens schon Abgeholtes noch einmal angeboten – die Seite nimmt nichts doppelt */ }
    }

    synchronized void schliesse() {
        try { if (schreiber != null) { schreiber.flush(); aus.getFD().sync(); schreiber.close(); } } catch (IOException e) { }
        schreiber = null; aus = null;
    }

    private void beginneLeer() {
        schliesse();
        zeilen = 0; abgeholt = 0; standUm = 0; geschriebenBytes = 0; leseAb = 0;
        zuletzt.clear();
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
