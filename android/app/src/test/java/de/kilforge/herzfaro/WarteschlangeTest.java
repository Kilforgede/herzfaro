package de.kilforge.herzfaro;

import static org.junit.Assert.*;

import java.io.File;
import java.nio.file.Files;
import org.junit.Before;
import org.junit.Test;

/** Warteschlange: über der Grenze im Arbeitsspeicher kommt der Rest aus der Datei – vollständig, in der Reihenfolge, nichts doppelt. */
public class WarteschlangeTest {
    private File ordner;

    @Before
    public void ordner() throws Exception { ordner = Files.createTempDirectory("warteschlange").toFile(); }

    private static String e(int i) { return "{\"art\":\"wert\",\"merkmal\":\"00002a37-0000-1000-8000-00805f9b34fb\",\"wert\":\"EEY=\",\"t\":" + i + "}"; }

    /** Was ein Neustart jetzt anböte – an einer Kopie der Dateien, damit der laufende Stand unberührt bleibt. */
    private java.util.ArrayDeque<String> neustart() throws Exception {
        File kopie = Files.createTempDirectory("neustart").toFile();
        for (String name : new String[] { WarteDatei.NAME, WarteDatei.STAND }) {
            File f = new File(ordner, name);
            if (f.exists()) Files.copy(f.toPath(), new File(kopie, name).toPath());
        }
        return new WarteDatei(kopie).rette(100_000, 0);
    }

    private static java.util.List<Integer> zeiten(String liste) {
        java.util.List<Integer> aus = new java.util.ArrayList<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"t\":(\\d+)").matcher(liste);
        while (m.find()) aus.add(Integer.parseInt(m.group(1)));
        return aus;
    }

    @Test
    public void langePauseKommtVollstaendigUndGeordnetZurueck() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(10, 0);
        Warteschlange w = new Warteschlange(d, 100, 1000);
        int n = 0;
        for (; n < 1050; n++) w.legeAb(e(n), n);          // mehr als die Grenze im Arbeitsspeicher und als „hoechstens“
        assertEquals(101, w.wartend());                    // 100 im Speicher, der Rest nur in der Datei
        java.util.List<Integer> geholt = new java.util.ArrayList<>();
        for (int runde = 0; runde < 100; runde++) {
            String p = w.hole(70, 10_000L * (runde + 1));
            if (runde == 3) for (int k = 0; k < 5; k++) w.legeAb(e(n++), n);   // währenddessen kommt Neues an
            if (p.equals("[]")) break;
            geholt.addAll(zeiten(p));
        }
        assertEquals(n, geholt.size());
        for (int i = 0; i < n; i++) assertEquals(i, (int) geholt.get(i));
        assertEquals(0, w.verworfen());
        assertEquals(0, w.wartend());
        // danach wieder normal über den Arbeitsspeicher
        w.legeAb(e(n), n);
        assertEquals("[" + e(n) + "]", w.hole(70, 10_000_000));
        // ein Neustart bietet nichts Unabgeholtes mehr an (der Stand wird höchstens alle 5 s geschrieben – hier liegen die Abholungen weiter auseinander)
        assertEquals("abgeholt, aber nicht gesichert: kommt wieder", n + 1, new WarteDatei(ordner).rette(100_000, 0).size());
    }

    @Test
    public void gesichertGemeldetKommtNichtWieder() throws Exception {
        WarteDatei d = new WarteDatei(ordner);
        d.verschiebe(0);
        Warteschlange w = new Warteschlange(d, 100, 100_000);
        int n = WarteDatei.KUERZEN_AB + 1400;
        for (int i = 0; i < n; i++) w.legeAb(e(i), i);
        long halb = 0;
        for (int runde = 0; runde < 1000 && !w.hole(500, 10_000L * (runde + 1)).equals("[]"); runde++) if (runde == 2) halb = w.gezaehlt();
        assertEquals(n, w.gezaehlt());
        w.bestaetige(halb, 100_000_000L);
        assertEquals(n - halb, neustart().size());
        // alles gesichert → gekürzt auf den Rückblick; danach stimmen Zählung und Bestätigung weiter
        w.bestaetige(w.gezaehlt(), 200_000_000L);
        for (int i = n; i < n + 10; i++) w.legeAb(e(i), i);
        assertEquals(10, zeiten(w.hole(500, 300_000_000L)).size());
        w.bestaetige(w.gezaehlt() - 4, 400_000_000L);
        int zeilen = java.nio.file.Files.readAllLines(new File(ordner, WarteDatei.NAME).toPath()).size();
        assertTrue("vorne abgeschnitten: " + zeilen, zeilen < n && zeilen >= WarteDatei.RUECKBLICK + 10);
        java.util.ArrayDeque<String> rest = neustart();
        assertEquals(4, rest.size());
        assertEquals(n + 6, (int) zeiten(rest.peekFirst()).get(0));
    }

    @Test
    public void imDauerbetriebBleibtDieDateiKurzUndNichtsGehtVerloren() throws Exception {
        // Puls kommt laufend, die Seite holt jede Sekunde ab und meldet alle 20 s den Stand vom vorigen Sichern – nie ist alles gesichert.
        WarteDatei d = new WarteDatei(ordner);
        d.verschiebe(0);
        Warteschlange w = new Warteschlange(d, 20_000, 200_000);
        long gemerkt = 0; int n = 0;
        for (int sekunde = 1; sekunde <= 4 * 3600; sekunde++) {
            for (int k = 0; k < 3; k++) { w.legeAb(e(n), sekunde * 1000L); n++; }
            w.hole(2000, sekunde * 1000L);
            if (sekunde % 20 == 0) { w.bestaetige(gemerkt, sekunde * 1000L); gemerkt = w.gezaehlt(); }
        }
        int zeilen = java.nio.file.Files.readAllLines(new File(ordner, WarteDatei.NAME).toPath()).size();
        assertTrue("Datei bleibt kurz: " + zeilen, zeilen < WarteDatei.KUERZEN_AB + WarteDatei.RUECKBLICK + 200);
        // Neustart jetzt: alles nach dem zuletzt Gesicherten kommt wieder, lückenlos bis zum letzten
        java.util.List<Integer> wieder = new java.util.ArrayList<>();
        for (String z : neustart()) wieder.add(zeiten(z).get(0));
        assertEquals(n - 1, (int) wieder.get(wieder.size() - 1));
        assertTrue("ab dem Gesicherten: " + wieder.get(0) + " ≤ " + gemerkt, wieder.get(0) <= gemerkt);
        for (int i = 1; i < wieder.size(); i++) assertEquals(wieder.get(i - 1) + 1, (int) wieder.get(i));
    }

    @Test
    public void scheitertDieDateiImUeberlaufBleibtDieReihenfolge() {
        final boolean[] kaputt = { false };
        WarteDatei d = new WarteDatei(ordner) {
            @Override synchronized boolean schreibe(String zeile, long jetzt) { return !kaputt[0] && super.schreibe(zeile, jetzt); }
        };
        d.verschiebe(0);
        Warteschlange w = new Warteschlange(d, 10, 1000);
        int n = 0;
        for (; n < 30; n++) w.legeAb(e(n), n);          // 10 im Speicher, 20 nur in der Datei
        kaputt[0] = true;                                 // z. B. Speicher voll
        for (; n < 40; n++) w.legeAb(e(n), n);
        java.util.List<Integer> geholt = new java.util.ArrayList<>();
        for (int runde = 0; runde < 50; runde++) { String p = w.hole(7, runde); if (p.equals("[]")) break; geholt.addAll(zeiten(p)); }
        assertEquals(40, geholt.size());
        for (int i = 0; i < 40; i++) assertEquals(i, (int) geholt.get(i));
    }

    @Test
    public void eineKaputteZeileInDerDateiVerdirbtDiePortionNicht() throws Exception {
        WarteDatei d = new WarteDatei(ordner);
        d.verschiebe(0);
        Warteschlange w = new Warteschlange(d, 2, 1000);
        w.legeAb(e(0), 0); w.legeAb(e(1), 1);
        w.legeAb("{\"art\":\"wert\",\"t\":2{\"x\":1}", 2);         // nur in der Datei, unbrauchbar
        w.legeAb(e(3), 3);
        String p = w.hole(10, 0);
        assertEquals(java.util.Arrays.asList(0, 1, 3), zeiten(p));
        assertEquals(1, w.verworfen());
    }

    @Test
    public void ohneDateiBleibtEsBeimArbeitsspeicherMitObergrenze() {
        Warteschlange w = new Warteschlange(null, 10, 50);
        for (int i = 0; i < 60; i++) w.legeAb(e(i), i);
        assertEquals(50, w.wartend());
        assertEquals(10, w.verworfen());
        assertEquals(10, (int) zeiten(w.hole(1, 0)).get(0));     // die ältesten fielen weg
    }
}
