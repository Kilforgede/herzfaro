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
        assertEquals(0, new WarteDatei(ordner).rette(100_000, 0).size());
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
