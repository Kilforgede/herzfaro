package de.kilforge.herzfaro;

import java.util.ArrayDeque;
import java.util.List;

/**
 * Ereignisse für die Seite (Werte, Abriss, Kopplung), bis sie sie abholt – ohne Android-Teile, mit JUnit-Tests (WarteschlangeTest).
 *
 * Bei ausgeschaltetem Bildschirm friert Android die Seite ein (Gerätetest 07./08.12.2026); die Ereignisse warten dann bis zum Einschalten.
 * Jedes steht zugleich in der WarteDatei (übersteht App-Ende und leeren Akku). Im Arbeitsspeicher liegen höchstens imSpeicher – mehr
 * hätte bei einer Nacht mit EKG (gut 12 000 Ereignisse je Stunde) die 128 MB gesprengt, die Android 8 der App gibt. Was darüber
 * hinausgeht, steht nur in der Datei und wird beim Abholen von dort gelesen, in derselben Reihenfolge. Ohne Datei (Schreibfehler) bleibt
 * es beim Arbeitsspeicher mit der Obergrenze hoechstens (älteste fallen weg).
 */
final class Warteschlange {
    private final ArrayDeque<String> imSpeicher = new ArrayDeque<>();
    private final WarteDatei datei;
    private final int grenzeSpeicher, hoechstens;
    private boolean ueberlauf;            // es warten Ereignisse nur in der Datei (hinter denen im Arbeitsspeicher)
    private int verworfen, zuletztGeholt;

    Warteschlange(WarteDatei datei, int grenzeSpeicher, int hoechstens) { this.datei = datei; this.grenzeSpeicher = grenzeSpeicher; this.hoechstens = hoechstens; }

    synchronized void legeAb(String ereignis, long jetzt) {
        boolean inDatei = datei != null && datei.schreibe(ereignis, jetzt);
        if (inDatei && (ueberlauf || imSpeicher.size() >= grenzeSpeicher)) { ueberlauf = true; return; }        // nur in der Datei
        if (imSpeicher.size() >= hoechstens) { imSpeicher.poll(); verworfen++; if (datei != null) datei.abgeholt(1, false, jetzt); }
        imSpeicher.add(ereignis);
    }

    /** Die nächsten höchstens anzahl Ereignisse als JSON-Liste – erst aus dem Arbeitsspeicher, dann was nur in der Datei steht. */
    synchronized String hole(int anzahl, long jetzt) {
        StringBuilder b = new StringBuilder("[");
        int n = 0; long bytes = 0;
        while (!imSpeicher.isEmpty() && n < anzahl) { String e = imSpeicher.poll(); bytes += WarteDatei.laenge(e); if (n > 0) b.append(','); b.append(e); n++; }
        if (imSpeicher.isEmpty() && ueberlauf && n < anzahl && datei != null) {
            int gewollt = anzahl - n;
            List<String> weiter = datei.liesWeiter(gewollt, bytes);
            for (String e : weiter) { bytes += WarteDatei.laenge(e); if (n > 0) b.append(','); b.append(e); n++; }
            if (weiter.size() < gewollt) ueberlauf = false;          // bis zum Ende der Datei gelesen
        }
        zuletztGeholt = n;
        if (n > 0 && datei != null) datei.abgeholt(n, bytes, imSpeicher.isEmpty() && !ueberlauf, jetzt);
        return b.append(']').toString();
    }

    /** Wie viele der letzte hole()-Aufruf herausgab. */
    synchronized int zuletztGeholt() { return zuletztGeholt; }

    /** Für das Protokoll: wartend im Arbeitsspeicher (+1, wenn noch etwas nur in der Datei steht). */
    synchronized int wartend() { return imSpeicher.size() + (ueberlauf ? 1 : 0); }

    /** Seit dem letzten Aufruf verworfene (nur ohne Datei möglich) – setzt den Zähler zurück. */
    synchronized int verworfen() { int v = verworfen; verworfen = 0; return v; }
}
