package de.kilforge.herzfaro;

import java.util.ArrayDeque;
import java.util.List;

/**
 * Ereignisse für die Seite (Werte, Abriss, Kopplung), bis sie sie abholt – ohne Android-Teile, mit JUnit-Tests (WarteschlangeTest).
 *
 * Bei ausgeschaltetem Bildschirm friert Android die Seite ein (Gerätetest 07./08.12.2026); die Ereignisse warten dann bis zum Einschalten.
 * Jedes steht zugleich in der WarteDatei (übersteht App-Ende und leeren Akku). Im Arbeitsspeicher liegen höchstens grenzeSpeicher – mehr
 * hätte bei einer Nacht mit EKG (gut 12 000 Ereignisse je Stunde) die 128 MB gesprengt, die Android 8 der App gibt. Was darüber
 * hinausgeht, steht nur in der Datei und wird beim Abholen von dort gelesen, in derselben Reihenfolge.
 *
 * Abgeholt ist nicht gesichert: Die Seite meldet mit bestaetige(), bis zu welchem Zählerstand (gezaehlt()) alles in ihrer Ablage steht.
 * Erst danach gilt es in der Datei als erledigt (Stand, Kürzen) – stürzt die Seite nach dem Abholen ab, kommt es beim Neustart noch einmal.
 *
 * Kann die Datei nicht mehr geschrieben werden, bleibt es beim Arbeitsspeicher (Obergrenze hoechstens, die ältesten fallen weg); was dann
 * kommt, während noch Ereignisse nur in der Datei warten, wartet hinter ihnen (Reihenfolge bleibt).
 */
final class Warteschlange {
    private static final class Eintrag {
        final String json; final boolean inDatei;
        Eintrag(String json, boolean inDatei) { this.json = json; this.inDatei = inDatei; }
    }

    private final ArrayDeque<Eintrag> imSpeicher = new ArrayDeque<>();
    private final ArrayDeque<String> danach = new ArrayDeque<>();   // nicht in der Datei, kam während des Überlaufs – nach ihm dran
    private final WarteDatei datei;
    private final int grenzeSpeicher, hoechstens;
    private boolean ueberlauf;            // es warten Ereignisse nur in der Datei (hinter denen im Arbeitsspeicher)
    private int verworfen, zuletztGeholt, unbrauchbar;
    private long gezaehlt, gezaehltBeiDateiAnfang;   // abgeholte Ereignisse, die in der Datei stehen; Stand beim Anfang der Datei

    Warteschlange(WarteDatei datei, int grenzeSpeicher, int hoechstens) { this.datei = datei; this.grenzeSpeicher = grenzeSpeicher; this.hoechstens = hoechstens; }

    synchronized void legeAb(String ereignis, long jetzt) {
        boolean inDatei = datei != null && datei.schreibe(ereignis, jetzt);
        if (inDatei && (ueberlauf || imSpeicher.size() >= grenzeSpeicher)) { ueberlauf = true; return; }        // nur in der Datei
        if (!inDatei && ueberlauf) { if (danach.size() >= hoechstens) { danach.poll(); verworfen++; } danach.add(ereignis); return; }
        if (imSpeicher.size() >= hoechstens) { imSpeicher.poll(); verworfen++; }
        imSpeicher.add(new Eintrag(ereignis, inDatei));
    }

    /** Die nächsten höchstens anzahl Ereignisse als JSON-Liste – erst aus dem Arbeitsspeicher, dann was nur in der Datei steht. */
    synchronized String hole(int anzahl, long jetzt) {
        StringBuilder b = new StringBuilder("[");
        int n = 0, dateiZeilen = 0; long bytes = 0;
        while (!imSpeicher.isEmpty() && n < anzahl) {
            Eintrag e = imSpeicher.poll();
            if (e.inDatei) { bytes += WarteDatei.laenge(e.json); dateiZeilen++; }
            if (n > 0) b.append(','); b.append(e.json); n++;
        }
        if (imSpeicher.isEmpty() && ueberlauf && n < anzahl && datei != null) {
            int gewollt = anzahl - n;
            List<String> weiter = datei.liesWeiter(gewollt, bytes);
            for (String e : weiter) {
                bytes += WarteDatei.laenge(e); dateiZeilen++;
                if (!WarteDatei.brauchbar(e)) { unbrauchbar++; continue; }       // eine kaputte Zeile verdürbe der Seite die ganze Liste
                if (n > 0) b.append(','); b.append(e); n++;
            }
            if (weiter.size() < gewollt) {                               // bis zum Ende der Datei gelesen
                ueberlauf = false;
                while (!danach.isEmpty()) imSpeicher.add(new Eintrag(danach.poll(), false));
            }
        }
        zuletztGeholt = n;
        gezaehlt += dateiZeilen;
        if (dateiZeilen > 0 && datei != null) datei.abgeholt(dateiZeilen, bytes, jetzt);
        return b.append(']').toString();
    }

    /** Zählerstand der abgeholten Ereignisse (die in der Datei stehen) – die Seite merkt ihn sich vor dem Sichern. */
    synchronized long gezaehlt() { return gezaehlt; }

    /** Die Seite hat alles bis zu diesem Zählerstand gesichert. */
    synchronized void bestaetige(long stand, long jetzt) {
        if (datei == null || stand <= gezaehltBeiDateiAnfang) return;
        gezaehltBeiDateiAnfang += datei.gesichert(Math.min(stand, gezaehlt) - gezaehltBeiDateiAnfang, jetzt);   // vorne abgeschnitten: beginnt weiter hinten
    }

    /** Wie viele der letzte hole()-Aufruf herausgab. */
    synchronized int zuletztGeholt() { return zuletztGeholt; }

    /** Für das Protokoll: wartend im Arbeitsspeicher (+1, wenn noch etwas nur in der Datei steht). */
    synchronized int wartend() { return imSpeicher.size() + danach.size() + (ueberlauf ? 1 : 0); }

    /** Seit dem letzten Aufruf verworfene (nur ohne Datei möglich) und unbrauchbare Zeilen – setzt die Zähler zurück. */
    synchronized int verworfen() { int v = verworfen + unbrauchbar; verworfen = 0; unbrauchbar = 0; return v; }
}
