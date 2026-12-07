package de.kilforge.herzfaro;

/**
 * Zustand der Bluetooth-Verbindung, ohne Android-Typen – damit er Tests hat (src/test/…/VerbindungTest.java).
 * Funk führt die Schritte aus (Werkzeug) und meldet, was Android zurückruft; alle Aufrufe auf demselben Faden (Hauptfaden).
 *
 * Regeln:
 * - Die Seite verbindet (verbinde) und trennt (trenne). Ein Versuch, der nach 20 s nicht steht, endet mit NetworkError.
 * - Reißt eine Verbindung ungewollt ab, verbindet die App selbst neu (stromsparend wartend, ohne Frist) – denn bei ausgeschaltetem
 *   Bildschirm friert Android die Seite ein, und deren Wiederverbinden liefe erst, wenn jemand die App öffnet (am Gerät beobachtet
 *   07.12.2026). Nur wenn seit dem letzten gewollten Trennen schon eine Verbindung bestand: kein heimliches Verbinden nach einem
 *   ersten Fehlschlag oder mit einem eben gewählten anderen Gerät.
 * - Verbindet die Seite danach mit derselben Adresse, übernimmt sie die Selbst-Verbindung; ab dann meldet die App Abrisse wieder an sie.
 * - Ein Abriss der Selbst-Verbindung wird der Seite nicht noch einmal gemeldet (der erste Abriss ist schon gemeldet).
 */
final class Verbindung {

    /** Was Funk für die Verbindung tut. */
    interface Werkzeug {
        /** Verbindung zu adresse öffnen; wartend = stromsparend ohne Frist (autoConnect). false, wenn es gar nicht geht. */
        boolean oeffne(String adresse, boolean wartend);
        /** Verbindung schließen und laufende Zugriffe abbrechen. */
        void schliesse();
        /** Verbindung trennen; Android meldet danach den Abriss (beiGetrennt). */
        void trenne();
        void spaeter(Runnable r, long ms);
        /** Nach dem Selbst-Verbinden den Puls wieder anmelden (EKG/Lage startet die Seite, wenn sie aufwacht). */
        void meldePulsAn();
        /** Der Seite einen Abriss melden. */
        void getrennt(String adresse);
    }

    interface Antwort { void fertig(String fehler); }

    static final long FRIST_MS = 20_000, SELBST_NACH_MS = 2_000;

    private final Werkzeug w;
    private boolean offen, gewollt, selbst, bereit, hatteVerbindung;
    private String adresse;
    private Antwort beimVerbinden;

    Verbindung(Werkzeug w) { this.w = w; }

    boolean offen() { return offen; }
    boolean verbunden() { return offen && beimVerbinden == null; }
    boolean selbstVerbunden() { return selbst; }
    String adresse() { return adresse; }

    void verbinde(String neue, Antwort a) {
        gewollt = true;
        // Hat die App selbst schon wieder verbunden (oder wartet darauf), übernimmt die Seite diese Verbindung.
        if (selbst && offen && neue.equalsIgnoreCase(adresse)) {
            if (bereit) { selbst = false; a.fertig(null); return; }       // ab jetzt gehört sie der Seite
            // Noch nicht erreichbar: nach der Frist Bescheid geben (die Seite versucht es später wieder), das Warten läuft weiter.
            beimVerbinden = a;
            w.spaeter(() -> { if (beimVerbinden == a) { beimVerbinden = null; a.fertig("NetworkError"); } }, FRIST_MS);
            return;
        }
        if (offen) zu();
        if (!neue.equalsIgnoreCase(adresse)) hatteVerbindung = false;
        adresse = neue;
        offen = w.oeffne(neue, false);
        if (!offen) { a.fertig("NetworkError"); return; }
        beimVerbinden = a;
        w.spaeter(() -> {
            if (beimVerbinden != a) return;
            zu(); beimVerbinden = null; a.fertig("NetworkError");
            spaeterSelbst();                                      // friert die Seite gleich ein, versucht es die App weiter
        }, FRIST_MS);
    }

    /** behalten = nur diese Verbindung trennen (Stille-Prüfung der Seite): danach darf die App selbst neu verbinden. */
    void trenne(boolean behalten) {
        if (!behalten) { gewollt = false; hatteVerbindung = false; }
        Antwort warte = beimVerbinden; beimVerbinden = null;
        if (warte != null) {                                      // ein laufender Versuch: ganz schließen, sonst bliebe er offen
            zu();
            warte.fertig("NetworkError");                         // sonst wartete die Seite ewig auf ihr connect()
            if (behalten) spaeterSelbst();
            return;
        }
        if (!offen) return;
        if (selbst && !bereit) { zu(); if (behalten) spaeterSelbst(); }   // ein wartendes Selbst-Verbinden abbrechen
        else w.trenne();
    }

    /** Android meldet: Verbindung weg (auch ein gescheiterter Versuch). */
    void beiGetrennt() {
        boolean warSelbst = selbst;
        Antwort warte = beimVerbinden; beimVerbinden = null;
        zu();
        if (warte != null) warte.fertig("NetworkError");
        else if (!warSelbst) w.getrennt(adresse);
        spaeterSelbst();
    }

    /** Android meldet: Dienste gefunden (ok) oder die Suche ist gescheitert. */
    void beiDiensten(boolean ok) {
        if (ok) { bereit = true; hatteVerbindung = true; }
        if (selbst && beimVerbinden == null) {
            if (ok) w.meldePulsAn();
            else { zu(); spaeterSelbst(); }                       // nicht halb verbunden stehen bleiben
            return;
        }
        if (beimVerbinden == null) return;
        Antwort a = beimVerbinden; beimVerbinden = null;
        selbst = false;                                           // die Seite hat die Verbindung: Abrisse wieder an sie melden
        if (ok) a.fertig(null);
        else { zu(); a.fertig("NetworkError"); }
    }

    private void zu() { w.schliesse(); offen = false; selbst = false; bereit = false; }

    private void spaeterSelbst() { w.spaeter(() -> { if (!offen) verbindeSelbst(); }, SELBST_NACH_MS); }

    private void verbindeSelbst() {
        if (!gewollt || !hatteVerbindung || adresse == null) return;
        selbst = true; bereit = false;
        offen = w.oeffne(adresse, true);
        if (!offen) selbst = false;
    }
}
