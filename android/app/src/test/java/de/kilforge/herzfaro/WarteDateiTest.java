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

    @Before
    public void ordner() throws IOException { ordner = Files.createTempDirectory("wartedatei").toFile(); }

    @Test
    public void ohneDateiIstNichtsZuRetten() {
        assertEquals("[]", new WarteDatei(ordner).rette(100));
    }

    @Test
    public void unabgeholtesKommtBeimNaechstenStartHeraus() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100);
        for (int i = 0; i < 5; i++) d.schreibe(puls(i), i);
        d.abgeholt(2, false);              // die Seite hat die ersten zwei genommen, dann fror sie ein
        d.schreibe(puls(5), 6);
        // App beendet (ohne schliesse – wie beim Abbruch durch Android)
        String gerettet = new WarteDatei(ordner).rette(100);
        assertFalse(gerettet.contains("\"t\":1000}"));
        assertFalse(gerettet.contains("\"t\":1001}"));
        for (int i = 2; i <= 5; i++) assertTrue(gerettet.contains("\"t\":" + (1000 + i) + "}"));
        assertEquals("danach ist die Datei leer", "[]", new WarteDatei(ordner).rette(100));
    }

    @Test
    public void allesAbgeholtLeertDieDatei() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100);
        for (int i = 0; i < 3; i++) d.schreibe(puls(i), i);
        d.abgeholt(3, true);
        d.schreibe(puls(3), 4);
        String gerettet = new WarteDatei(ordner).rette(100);
        assertEquals("[" + puls(3) + "]", gerettet);
    }

    @Test
    public void nurPulsUndNurVollstaendigeZeilen() throws IOException {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100);
        d.schreibe("{\"art\":\"getrennt\",\"id\":\"AA\"}", 0);
        d.schreibe(puls(1), 1);
        d.schliesse();
        // Strom weg mitten im Schreiben: halbe letzte Zeile
        try (FileOutputStream f = new FileOutputStream(new File(ordner, WarteDatei.NAME), true)) {
            f.write("{\"art\":\"wert\",\"merkmal\":\"00002a37-0000".getBytes(StandardCharsets.UTF_8));
        }
        assertEquals("[" + puls(1) + "]", new WarteDatei(ordner).rette(100));
    }

    @Test
    public void hoechstensDieJuengsten() {
        WarteDatei d = new WarteDatei(ordner);
        d.rette(100);
        for (int i = 0; i < 10; i++) d.schreibe(puls(i), i);
        String gerettet = new WarteDatei(ordner).rette(3);
        assertEquals("[" + puls(7) + "," + puls(8) + "," + puls(9) + "]", gerettet);
    }
}
