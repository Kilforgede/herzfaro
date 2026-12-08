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
    /** Nur diese Ereignisse braucht die Seite beim Nachtragen (genormter Puls, Merkmal 0x2A37). */
    static final String PULS = "\"merkmal\":\"00002a37-";

    private final File datei, stand;
    private FileOutputStream aus;
    private Writer schreiber;
    private long zeilen, abgeholt, festUm;

    WarteDatei(File ordner) {
        datei = new File(ordner, NAME);
        stand = new File(ordner, STAND);
    }

    /**
     * Liest, was von einem früheren Lauf noch nicht abgeholt war, als JSON-Liste (nur Puls-Nachrichten, höchstens die letzten
     * hoechstens), und beginnt eine leere Datei. Gibt „[]“ zurück, wenn nichts da war.
     */
    synchronized String rette(int hoechstens) {
        long uebersprungen = liesStand();
        ArrayDeque<String> uebrig = new ArrayDeque<>();
        if (datei.exists()) {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(datei), StandardCharsets.UTF_8))) {
                String zeile;
                long nr = 0;
                while ((zeile = r.readLine()) != null) {
                    if (nr++ < uebersprungen) continue;
                    // Eine halb geschriebene letzte Zeile (Strom weg mitten im Schreiben) ist kein vollständiges JSON – weglassen.
                    if (!zeile.contains(PULS) || !zeile.startsWith("{") || !zeile.endsWith("}")) continue;
                    uebrig.add(zeile);
                    if (uebrig.size() > hoechstens) uebrig.poll();
                }
            } catch (IOException e) { /* was sich lesen ließ, bleibt */ }
        }
        beginneLeer();
        if (uebrig.isEmpty()) return "[]";
        StringBuilder b = new StringBuilder("[");
        boolean erstes = true;
        for (String z : uebrig) { if (!erstes) b.append(','); b.append(z); erstes = false; }
        return b.append(']').toString();
    }

    /** Ein neues wartendes Ereignis. jetzt = Uhrzeit in ms (für das feste Schreiben). */
    synchronized void schreibe(String zeile, long jetzt) {
        try {
            if (schreiber == null) oeffne(true);
            schreiber.write(zeile);
            schreiber.write('\n');
            schreiber.flush();
            zeilen++;
            if (jetzt - festUm >= FEST_ALLE_MS) { aus.getFD().sync(); festUm = jetzt; }
        } catch (IOException e) { /* ohne Datei geht es wie bisher nur im Arbeitsspeicher weiter */ }
    }

    /** Die Seite hat anzahl Ereignisse abgeholt (die ältesten); leer = jetzt wartet nichts mehr. */
    synchronized void abgeholt(int anzahl, boolean leer) {
        abgeholt += anzahl;
        if (leer || abgeholt >= zeilen) { beginneLeer(); return; }
        try (Writer w = new OutputStreamWriter(new FileOutputStream(stand, false), StandardCharsets.UTF_8)) { w.write(Long.toString(abgeholt)); }
        catch (IOException e) { /* dann wird beim Retten höchstens schon Abgeholtes noch einmal angeboten – die Seite nimmt nichts doppelt */ }
    }

    synchronized void schliesse() {
        try { if (schreiber != null) { schreiber.flush(); aus.getFD().sync(); schreiber.close(); } } catch (IOException e) { }
        schreiber = null; aus = null;
    }

    private void beginneLeer() {
        schliesse();
        zeilen = 0; abgeholt = 0;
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
