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
