package de.kilforge.herzfaro;

import static org.junit.Assert.*;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Before;
import org.junit.Test;

/** Die wartenden Ereignisse in der Datei: was nicht abgeholt wurde, gibt der nächste Start heraus – und nur das. */
public class WarteDateiTest {
    private File ordner;

    private static String puls(int i) { return "{\"art\":\"wert\",\"dienst\":\"0000180d-0000-1000-8000-00805f9b34fb\",\"merkmal\":\"00002a37-0000-1000-8000-00805f9b34fb\",\"wert\":\"EEY=\",\"t\":" + (1000 + i) + "}"; }

    private static String text(java.util.ArrayDeque<String> liste) { return WarteDatei.portion(liste, 1_000_000); }

    private static String zusatz(int i) { return "{\"art\":\"wert\",\"dienst\":\"fb005c80-02e7-f387-1cad-8acd2d8df0c8\",\"merkmal\":\"fb005c82-02e7-f387-1cad-8acd2d8df0c8\",\"wert\":\"AA==\",\"t\":" + (2000 + i) + "}"; }

    @Test
    public void ekgUndLageKommenMitInReihenfolgeUndPortionsweise() {
        WarteDatei d = new WarteDatei(ordner);
        text(d.rette(100, 0));
        d.schreibe(puls(0), 0);
        d.schreibe(zusatz(1), 1);
        d.schreibe("{\"art\":\"wert\",\"merkmal\":\"00002a19-0000-1000-8000-00805f9b34fb\",\"wert\":\"Vw==\",\"t\":3}", 2);   // Akku: nicht gebraucht
        d.schreibe(puls(2), 3);
        java.util.ArrayDeque<String> liste = new WarteDatei(ordner).rette(100, 0);
        assertEquals("[" + puls(0) + "," + zusatz(1) + "]", WarteDatei.portion(liste, 2));
        assertEquals("[" + puls(2) + "]", WarteDatei.portion(liste, 2));
        assertEquals("[]", WarteDatei.portion(liste, 2));
    }

    @Test
    public void kurzVorherAbgeholtesKommtImRueckblickNochEinmal() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        for (int i = 0; i < 6; i++) d.schreibe(puls(i), i);
        d.abgeholt(4, false, 10_000);
        String gerettet = text(new WarteDatei(ordner).rette(100, 2));
        assertEquals("[" + puls(2) + "," + puls(3) + "," + puls(4) + "," + puls(5) + "]", gerettet);
    }

    @Test
    public void langeDateiWirdGekuerztUndBehaeltDenRueckblick() {
        int n = WarteDatei.KUERZEN_AB + 50;
        for (int runde = 0; runde < 2; runde++) {     // rette() ist einmalig – zweimal dieselbe Lage herstellen
            WarteDatei d = new WarteDatei(ordner);
            d.rette(100_000, 0);
            for (int i = 0; i < n; i++) d.schreibe(puls(i), i);
            d.abgeholt(n, true, 10_000);              // alles abgeholt, Datei lang → gekürzt
            if (runde == 0) assertEquals("ohne Rückblick nichts", "[]", text(new WarteDatei(ordner).rette(100_000, 0)));
        }
        java.util.ArrayDeque<String> mit = new WarteDatei(ordner).rette(100_000, WarteDatei.RUECKBLICK);
        assertEquals(WarteDatei.RUECKBLICK, mit.size());
        assertEquals(puls(n - 1), mit.peekLast());
    }

    @Test
    public void geretteteKommenPortionsweiseAusDerDateiUndSieWirdDanachGeloescht() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(10, 0);
        for (int i = 0; i < 25; i++) d.schreibe(i % 5 == 0 ? zusatz(i) : puls(i), i);
        WarteDatei.Gerettet g = new WarteDatei(ordner).retteInDatei(20, 0);
        assertEquals(1, gerettetDateien());
        String erste = g.portion(8), zweite = g.portion(8), dritte = g.portion(8), vierte = g.portion(8);
        assertTrue(erste.startsWith("[" + zusatz(5) + ","));           // nur die letzten 20
        String alle = erste + zweite + dritte;
        assertEquals(20, alle.split("\"t\":", -1).length - 1);
        assertTrue(dritte.endsWith(puls(24) + "]"));
        assertEquals("[]", vierte);
        assertEquals(0, gerettetDateien());
    }

    private int gerettetDateien() {
        File[] f = ordner.listFiles((o, n) -> n.startsWith("gerettet"));
        return f == null ? 0 : f.length;
    }

    @Test
    public void ohneMesswertFaelltWegUndDieAlteGerettetDateiWirdZuerstGelesen() throws IOException {
        // Rest einer älteren Fassung (schon gefiltert) liegt noch da
        try (FileOutputStream aus = new FileOutputStream(new File(ordner, WarteDatei.GERETTET))) { aus.write((puls(0) + "\n").getBytes(StandardCharsets.UTF_8)); }
        WarteDatei d = new WarteDatei(ordner);
        d.schreibe("{\"art\":\"getrennt\"}", 1);
        d.schreibe(puls(1), 2);
        WarteDatei.Gerettet g = new WarteDatei(ordner).retteInDatei(100, 0);
        assertEquals("[" + puls(0) + "," + puls(1) + "]", g.portion(10));
        assertEquals("[]", g.portion(10));
        assertEquals(0, gerettetDateien());
    }

    @Test
    public void verwerfenLoeschtOhneZuLesen() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(10, 0);
        d.schreibe(puls(1), 1);
        WarteDatei.Gerettet g = new WarteDatei(ordner).retteInDatei(100, 0);
        g.verwirf();
        assertEquals(0, gerettetDateien());
        assertEquals("[]", g.portion(10));
    }

    @Test
    public void einAbgebrochenesNachtragenBleibtVorDemNeuenStehen() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(10, 0);
        d.schreibe(puls(1), 1);
        d.retteInDatei(100, 0);                                         // App endet, bevor die Seite abholt
        d.schreibe(puls(2), 2);
        WarteDatei.Gerettet neu = new WarteDatei(ordner).retteInDatei(100, 0);
        assertEquals("[" + puls(1) + "," + puls(2) + "]", neu.portion(10));
        assertEquals("[]", neu.portion(10));
    }

    @Test
    public void weiterlesenAusDerDateiInDerRichtigenReihenfolge() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        for (int i = 0; i < 10; i++) d.schreibe(puls(i), i);
        // 4 aus dem Arbeitsspeicher abgeholt (deren Bytes), dann der Rest aus der Datei – in zwei Portionen
        long bytes = 0;
        for (int i = 0; i < 4; i++) bytes += WarteDatei.laenge(puls(i));
        d.abgeholt(4, bytes, false, 10_000);
        java.util.List<String> erste = d.liesWeiter(3);
        assertEquals(java.util.Arrays.asList(puls(4), puls(5), puls(6)), erste);
        long b2 = 0; for (String z : erste) b2 += WarteDatei.laenge(z);
        d.abgeholt(3, b2, false, 10_000);
        d.schreibe(puls(10), 11);                     // kommt währenddessen dazu
        java.util.List<String> rest = d.liesWeiter(100);
        assertEquals(java.util.Arrays.asList(puls(7), puls(8), puls(9), puls(10)), rest);
        long b3 = 0; for (String z : rest) b3 += WarteDatei.laenge(z);
        d.abgeholt(4, b3, true, 10_000);
        assertEquals(0, d.liesWeiter(100).size());
    }

    @Test
    public void nachDemKuerzenStimmtDasWeiterlesen() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100_000, 0);
        int n = WarteDatei.KUERZEN_AB + 10;
        long bytes = 0;
        for (int i = 0; i < n; i++) { d.schreibe(puls(i), i); bytes += WarteDatei.laenge(puls(i)); }
        d.abgeholt(n, bytes, true, 10_000);           // gekürzt, behält den Rückblick als abgeholt
        assertEquals(0, d.liesWeiter(10).size());
        d.schreibe(puls(n), n);
        assertEquals(java.util.Arrays.asList(puls(n)), d.liesWeiter(10));
    }

    @Before
    public void ordner() throws IOException { ordner = Files.createTempDirectory("wartedatei").toFile(); }

    @Test
    public void ohneDateiIstNichtsZuRetten() {
        assertEquals("[]", text(new WarteDatei(ordner).rette(100, 0)));
    }

    @Test
    public void unabgeholtesKommtBeimNaechstenStartHeraus() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        for (int i = 0; i < 5; i++) d.schreibe(puls(i), i);
        d.abgeholt(2, false, 10_000);              // die Seite hat die ersten zwei genommen, dann fror sie ein
        d.schreibe(puls(5), 6);
        // App beendet (ohne schliesse – wie beim Abbruch durch Android)
        String gerettet = text(new WarteDatei(ordner).rette(100, 0));
        assertFalse(gerettet.contains("\"t\":1000}"));
        assertFalse(gerettet.contains("\"t\":1001}"));
        for (int i = 2; i <= 5; i++) assertTrue(gerettet.contains("\"t\":" + (1000 + i) + "}"));
        assertEquals("danach ist die Datei leer", "[]", text(new WarteDatei(ordner).rette(100, 0)));
    }

    @Test
    public void allesAbgeholtLeertDieDatei() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        for (int i = 0; i < 3; i++) d.schreibe(puls(i), i);
        d.abgeholt(3, true, 10_000);
        d.schreibe(puls(3), 4);
        String gerettet = text(new WarteDatei(ordner).rette(100, 0));
        assertEquals("[" + puls(3) + "]", gerettet);
    }

    @Test
    public void nurPulsUndNurVollstaendigeZeilen() throws IOException {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        d.schreibe("{\"art\":\"getrennt\",\"id\":\"AA\"}", 0);
        d.schreibe(puls(1), 1);
        d.schliesse();
        // Strom weg mitten im Schreiben: halbe letzte Zeile
        try (FileOutputStream f = new FileOutputStream(new File(ordner, WarteDatei.NAME), true)) {
            f.write("{\"art\":\"wert\",\"merkmal\":\"00002a37-0000".getBytes(StandardCharsets.UTF_8));
        }
        assertEquals("[" + puls(1) + "]", text(new WarteDatei(ordner).rette(100, 0)));
    }

    @Test
    public void hoechstensDieJuengsten() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100, 0);
        for (int i = 0; i < 10; i++) d.schreibe(puls(i), i);
        String gerettet = text(new WarteDatei(ordner).rette(3, 0));
        assertEquals("[" + puls(7) + "," + puls(8) + "," + puls(9) + "]", gerettet);
    }
}
