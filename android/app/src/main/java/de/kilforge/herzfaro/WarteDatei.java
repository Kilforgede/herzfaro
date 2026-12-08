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

    static final String GERETTET = "gerettet.jsonl";

    /**
     * Wie rette(), aber ohne alles in den Arbeitsspeicher zu laden (nach einer Nacht mit EKG gut 100 000 Zeilen): Die brauchbaren Zeilen
     * kommen in eine eigene Datei (GERETTET, angehängt – ein abgebrochenes früheres Nachtragen bleibt davor stehen, die Seite nimmt
     * nichts doppelt), die Gerettet Stück für Stück liest und am Ende löscht. Danach beginnt eine leere Warte-Datei.
     */
    synchronized Gerettet retteInDatei(int hoechstens, int rueckblick) {
        File ziel = new File(datei.getParentFile(), GERETTET);
        long uebersprungen = Math.max(0, liesStand() - rueckblick);
        if (datei.exists()) {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(datei), StandardCharsets.UTF_8));
                 Writer w = new OutputStreamWriter(new FileOutputStream(ziel, true), StandardCharsets.UTF_8)) {
                String zeile;
                long nr = 0;
                while ((zeile = r.readLine()) != null) {
                    if (nr++ < uebersprungen) continue;
                    // Eine halb geschriebene letzte Zeile (Strom weg mitten im Schreiben) ist kein vollständiges JSON – weglassen.
                    if (!(zeile.contains(PULS) || zeile.contains(ZUSATZ)) || !zeile.startsWith("{") || !zeile.endsWith("}")) continue;
                    w.write(zeile); w.write('\n');
                }
            } catch (IOException e) { /* was sich lesen ließ, bleibt */ }
        }
        beginneLeer();
        return new Gerettet(ziel, hoechstens);
    }

    /** Liest die gerettete Datei zeilenweise (höchstens die letzten hoechstens) und löscht sie, wenn alles gelesen ist. */
    static final class Gerettet {
        private final File datei;
        private BufferedReader leser;
        private boolean fertig;

        Gerettet(File datei, int hoechstens) {
            this.datei = datei;
            if (!datei.exists()) { fertig = true; return; }
            try {
                long zeilen = 0;
                try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(datei), StandardCharsets.UTF_8))) { while (r.readLine() != null) zeilen++; }
                leser = new BufferedReader(new InputStreamReader(new FileInputStream(datei), StandardCharsets.UTF_8));
                for (long k = zeilen - hoechstens; k > 0; k--) leser.readLine();
            } catch (IOException e) { schliesse(); }
        }

        /** Die nächste Zeile – null, wenn nichts mehr da ist (dann ist die Datei gelöscht). */
        synchronized String naechste() {
            if (fertig) return null;
            try {
                String z;
                while ((z = leser.readLine()) != null) if (z.startsWith("{") && z.endsWith("}")) return z;
            } catch (IOException e) { /* Rest unlesbar */ }
            schliesse();
            return null;
        }

        /** Alles verwerfen (die Seite braucht es nicht – es lief keine Aufzeichnung): Datei löschen, ohne sie zu lesen. */
        synchronized void verwirf() { schliesse(); }

        /** Die nächste Portion als JSON-Liste (höchstens anzahl Einträge), „[]“ am Ende. */
        synchronized String portion(int anzahl) {
            StringBuilder b = new StringBuilder("[");
            String z;
            for (int i = 0; i < anzahl && (z = naechste()) != null; i++) { if (i > 0) b.append(','); b.append(z); }
            return b.append(']').toString();
        }

        private void schliesse() {
            fertig = true;
            try { if (leser != null) leser.close(); } catch (IOException e) { }
            leser = null;
            //noinspection ResultOfMethodCallIgnored
            datei.delete();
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
