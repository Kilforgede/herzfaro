package de.kilforge.herzfaro;

import static org.junit.Assert.*;

import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;

/** Zustandslogik der Verbindung (Verbindung.java) – die Fälle aus zwei Durchsichten vom 07.12.2026, ohne Gerät. */
public class VerbindungTest {

    /** Nachbildung von Funk: zeichnet auf, was die Logik tut; „später“ läuft erst, wenn der Test die Uhr vorstellt. */
    static final class Attrappe implements Verbindung.Werkzeug {
        final List<String> schritte = new ArrayList<>();
        final List<long[]> faellig = new ArrayList<>();
        final List<Runnable> aufgaben = new ArrayList<>();
        long jetzt = 0;
        boolean geht = true;
        @Override public boolean oeffne(String adresse, boolean wartend) { schritte.add((wartend ? "wartend " : "oeffne ") + adresse); return geht; }
        @Override public void schliesse() { schritte.add("schliesse"); }
        @Override public void trenne() { schritte.add("trenne"); }
        @Override public void spaeter(Runnable r, long ms) { faellig.add(new long[] { jetzt + ms }); aufgaben.add(r); }
        @Override public void meldePulsAn() { schritte.add("puls an"); }
        @Override public void getrennt(String adresse) { schritte.add("getrennt " + adresse); }
        void vor(long ms) {
            long ziel = jetzt + ms;
            for (boolean lief = true; lief; ) {
                lief = false;
                for (int i = 0; i < aufgaben.size(); i++) {
                    if (faellig.get(i)[0] <= ziel) {
                        jetzt = Math.max(jetzt, faellig.get(i)[0]);
                        Runnable r = aufgaben.remove(i); faellig.remove(i);
                        r.run(); lief = true; break;
                    }
                }
            }
            jetzt = ziel;
        }
        boolean hat(String s) { return schritte.contains(s); }
        int zahl(String s) { int n = 0; for (String x : schritte) if (x.equals(s)) n++; return n; }
    }

    static final class Ergebnis implements Verbindung.Antwort {
        String fehler = "offen"; int aufrufe = 0;
        @Override public void fertig(String f) { fehler = f; aufrufe++; }
    }

    Attrappe w; Verbindung v;
    static final String A = "AA:BB", B = "CC:DD";

    @Before public void neu() { w = new Attrappe(); v = new Verbindung(w); }

    /** Seite verbindet, Dienste gefunden. */
    Ergebnis verbunden() { Ergebnis e = new Ergebnis(); v.verbinde(A, e); v.beiDiensten(true); assertNull(e.fehler); return e; }

    @Test public void ungewollterAbriss_wirdGemeldet_undDieAppVerbindetSelbst() {
        verbunden();
        v.beiGetrennt();
        assertTrue(w.hat("getrennt " + A));
        w.vor(Verbindung.SELBST_NACH_MS);
        assertTrue(w.hat("wartend " + A));
        assertTrue(v.selbstVerbunden());
        v.beiDiensten(true);
        assertTrue("Puls wieder angemeldet", w.hat("puls an"));
    }

    @Test public void seiteUebernimmt_danachWerdenAbrisseWiederGemeldet() {
        verbunden();
        v.beiGetrennt(); w.vor(Verbindung.SELBST_NACH_MS); v.beiDiensten(true);
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);
        assertNull("sofort übernommen", e.fehler);
        assertFalse(v.selbstVerbunden());
        v.beiGetrennt();
        assertEquals("zweiter Abriss erreicht die Seite", 2, w.zahl("getrennt " + A));
    }

    @Test public void abrissDerSelbstVerbindung_nichtDoppeltGemeldet() {
        verbunden();
        v.beiGetrennt(); w.vor(Verbindung.SELBST_NACH_MS); v.beiDiensten(true);
        v.beiGetrennt();
        assertEquals(1, w.zahl("getrennt " + A));
        w.vor(Verbindung.SELBST_NACH_MS);
        assertEquals("versucht es weiter", 2, w.zahl("wartend " + A));
    }

    @Test public void uebernahmeWaehrendDerGurtNochFehlt_fristOhneSchliessen_spaeterKlappt() {
        verbunden();
        v.beiGetrennt(); w.vor(Verbindung.SELBST_NACH_MS);
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);
        assertEquals("offen", e.fehler);
        w.vor(Verbindung.FRIST_MS);
        assertEquals("NetworkError", e.fehler);
        assertEquals("das Warten läuft weiter", 1, w.zahl("schliesse") - 0 /* vom Abriss */);
        assertTrue(v.offen());
        Ergebnis zweiter = new Ergebnis();
        v.verbinde(A, zweiter);
        v.beiDiensten(true);
        assertNull(zweiter.fehler);
        assertEquals(1, zweiter.aufrufe);
        assertFalse(w.hat("puls an"));        // die Seite meldet selbst an
    }

    @Test public void trennenWaehrendSeiteAufSelbstVerbindungWartet_antwortetUndSchliesst() {
        verbunden();
        v.beiGetrennt(); w.vor(Verbindung.SELBST_NACH_MS);
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);
        v.trenne(false);
        assertEquals("NetworkError", e.fehler);
        assertFalse(v.offen());
        w.vor(60_000);
        assertEquals("kein neuer Versuch nach gewolltem Trennen", 1, w.zahl("wartend " + A));
    }

    @Test public void ersterVersuchScheitert_keinHeimlichesVerbindenImHintergrund() {
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);
        w.vor(Verbindung.FRIST_MS);
        assertEquals("NetworkError", e.fehler);
        w.vor(60_000);
        assertFalse(w.hat("wartend " + A));
    }

    @Test public void versuchDerSeiteNachAbrissScheitert_dieAppVersuchtEsWeiter() {
        verbunden();
        v.beiGetrennt();
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);                      // die Seite ist schneller als die App
        w.vor(Verbindung.FRIST_MS);
        assertEquals("NetworkError", e.fehler);
        w.vor(Verbindung.SELBST_NACH_MS);
        assertTrue(w.hat("wartend " + A));
    }

    @Test public void stillePruefung_trenntNurDieVerbindung_dieAppVerbindetSelbst() {
        verbunden();
        v.trenne(true);
        assertTrue(w.hat("trenne"));
        v.beiGetrennt();
        w.vor(Verbindung.SELBST_NACH_MS);
        assertTrue(w.hat("wartend " + A));
    }

    @Test public void anderesGeraet_keinSelbstVerbindenBisEsEinmalVerbundenWar() {
        verbunden();
        Ergebnis e = new Ergebnis();
        v.verbinde(B, e);
        w.vor(Verbindung.FRIST_MS);
        assertEquals("NetworkError", e.fehler);
        w.vor(60_000);
        assertFalse(w.hat("wartend " + B));
        assertFalse(w.hat("wartend " + A));
    }

    @Test public void dienstsucheDerSelbstVerbindungScheitert_nichtHalbVerbundenStehenBleiben() {
        verbunden();
        v.beiGetrennt(); w.vor(Verbindung.SELBST_NACH_MS);
        v.beiDiensten(false);
        assertFalse(v.offen());
        w.vor(Verbindung.SELBST_NACH_MS);
        assertEquals(2, w.zahl("wartend " + A));
    }

    @Test public void gewolltesTrennen_meldetKeinenAbrissUndVerbindetNichtNeu() {
        verbunden();
        v.trenne(false);
        assertTrue(w.hat("trenne"));
        v.beiGetrennt();
        w.vor(60_000);
        assertTrue(w.hat("getrennt " + A));   // die Seite ignoriert die späte Meldung nach eigenem Trennen
        assertFalse(w.hat("wartend " + A));
    }

    @Test public void ohneBluetooth_scheitertSofort() {
        w.geht = false;
        Ergebnis e = new Ergebnis();
        v.verbinde(A, e);
        assertEquals("NetworkError", e.fehler);
        assertFalse(v.offen());
    }
}
