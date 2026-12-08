package de.kilforge.herzfaro;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelUuid;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ArrayAdapter;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Zeigt die Web-App (Dateien aus assets/www, unter einer festen https-Adresse, damit der Browser-Speicher dauerhaft derselbe
 * bleibt) und reicht ihr über „HerzfaroAndroid“ natives Bluetooth und ein paar Dinge, die eine WebView nicht selbst kann:
 * Datei speichern, drucken, Bildschirm anlassen, Dateien wählen, Verweise im Browser öffnen.
 * Die Seite bildet daraus navigator.bluetooth nach (app/js/geraet/android-bruecke.js) – die Web-App bleibt unverändert.
 */
public final class MainActivity extends Activity {

    /** Feste Adresse der App-Dateien. NIE ändern: Der Browser-Speicher (alle Aufzeichnungen) hängt an ihr. */
    static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/";

    private static final int REQ_RECHTE = 1, REQ_BT_EIN = 2, REQ_DATEI = 3, REQ_SPEICHERN = 4;
    private static final Map<String, String> ARTEN = new HashMap<>();
    static {
        ARTEN.put("html", "text/html"); ARTEN.put("js", "text/javascript"); ARTEN.put("mjs", "text/javascript");
        ARTEN.put("css", "text/css"); ARTEN.put("json", "application/json"); ARTEN.put("webmanifest", "application/manifest+json");
        ARTEN.put("png", "image/png"); ARTEN.put("jpg", "image/jpeg"); ARTEN.put("svg", "image/svg+xml"); ARTEN.put("ico", "image/x-icon");
        ARTEN.put("woff2", "font/woff2"); ARTEN.put("wav", "audio/wav"); ARTEN.put("mp3", "audio/mpeg"); ARTEN.put("md", "text/plain");
    }

    private WebView web;
    private Funk funk;
    private ValueCallback<Uri[]> dateiWahl;
    private byte[] zuSpeichern;
    // Je Speichern eine eigene Zwischendatei (Nummer von der Seite): zwei Speichervorgänge kurz hintereinander teilten sich sonst eine
    // und verdarben sich gegenseitig (Prüfung 08.12.2026).
    private java.io.File speicherDatei(int nr) { return new java.io.File(getCacheDir(), "speichern-" + nr + ".tmp"); }
    private int zuSpeichernNr = -1;          // speichereTeil/speichereFertig: der Inhalt liegt in speicherDatei(nr), nicht im Arbeitsspeicher
    private Runnable nachRechten, nachBtEin;
    private Runnable ohneRechte;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle zustand) {
        super.onCreate(zustand);
        funk = Funk.von(this);
        // Nur in Entwicklungs-Bauten: Seite über die Entwicklerwerkzeuge am Rechner (USB) ansehbar. Nie in der veröffentlichten App.
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        setContentView(web);
        randFreihalten(web);
        zurueckHaelt();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);      // Ansagen der geführten Messung kommen ohne Tippen
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);                 // target="_blank" landet in shouldOverrideUrlLoading
        web.addJavascriptInterface(new Bruecke(), "HerzfaroAndroid");
        // Der Darstellungsprozess der Seite bleibt auch bei ausgeschaltetem Bildschirm wichtig – sonst darf Android ihn zuerst beenden,
        // und mit ihm die laufende Aufzeichnung.
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return HOST.equals(r.getUrl().getHost()) ? datei(r.getUrl().getPath()) : leer();
            }

            // Beendet Android den Darstellungsprozess (Speicher knapp, lange Nacht), stürzte die App sonst ganz ab.
            // Stattdessen neu aufbauen: Die Aufzeichnung ist bis zum letzten Stück (20 s) gesichert und wird beim Start
            // als „unterbrochen“ abgeschlossen – wie nach einem Absturz im Browser.
            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                funk.setzeHoerer(null);
                funk.trenne();
                MessDienst.stoppe(MainActivity.this);
                if (web == v) web = null;
                v.destroy();
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                oeffneDraussen(r.getUrl());
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> rueckruf, FileChooserParams p) {
                if (dateiWahl != null) dateiWahl.onReceiveValue(null);
                dateiWahl = rueckruf;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, REQ_DATEI); }
                catch (ActivityNotFoundException e) { dateiWahl = null; rueckruf.onReceiveValue(null); return false; }
                return true;
            }
        });

        funk.setzeHoerer(new Funk.Hoerer() {
            @Override public void wert(String dienst, String merkmal, byte[] wert, long ankunft) {
                sende("{\"art\":\"wert\",\"dienst\":\"" + dienst + "\",\"merkmal\":\"" + merkmal + "\",\"wert\":\"" + b64(wert) + "\",\"t\":" + ankunft + "}");
            }
            @Override public void kopplung(String zustand) {
                sende("{\"art\":\"kopplung\",\"zustand\":" + JSONObject.quote(zustand) + "}");
            }
            @Override public void getrennt(String geraet) {
                sende("{\"art\":\"getrennt\",\"id\":" + JSONObject.quote(String.valueOf(geraet)) + "}");
            }
        });

        // Was ein früherer Lauf nicht mehr an die Seite geben konnte (App beendet, Akku leer): die Seite trägt es beim Start nach.
        // Zwischendateien eines Speicherns, das nicht zu Ende kam (App während des Dialogs beendet), wegräumen.
        // Nach recreate() (Seite abgestürzt) bleibt ein offener Speichern-Dialog gültig: seine Nummer kommt aus dem gesicherten Zustand.
        if (zustand != null) zuSpeichernNr = zustand.getInt("speichernNr", -1);
        java.io.File[] reste = getCacheDir().listFiles((o, n) -> n.startsWith("speichern"));
        //noinspection ResultOfMethodCallIgnored
        if (reste != null && zustand == null) for (java.io.File f : reste) f.delete();
        warteDatei = new WarteDatei(getFilesDir());
        // Im Hintergrund: Nach einer Nacht mit EKG sind es zig MB – auf dem Haupt-Faden hielte das den Start so lange auf, dass Android
        // „App reagiert nicht“ meldet. Die Seite wartet in gerettete()/verwirfGerettete(), bis es fertig ist (gemessen am Zweithandy:
        // 30 000 Zeilen kosteten auf dem Haupt-Faden 2–3 s).
        // Erst beiseitelegen (nur Umbenennen), dann die Warteschlange: so zählt sie keine Zeile, die schon beiseite liegt.
        warteDatei.verschiebe(WarteDatei.RUECKBLICK);
        new Thread(() -> {
            try { gerettet = warteDatei.gerettete(HOECHSTENS_GERETTET); }
            finally { gerettetBereit.countDown(); }
        }, "HerzfaroRetten").start();
        wartend = new Warteschlange(warteDatei, IM_SPEICHER, HOECHSTENS_WARTEND);

        // Immer frisch laden: Die App ist eine Seite, alles Wichtige liegt in ihrer Ablage (IndexedDB).
        web.loadUrl(START);
    }

    @Override
    protected void onSaveInstanceState(Bundle aus) {
        super.onSaveInstanceState(aus);
        aus.putInt("speichernNr", zuSpeichernNr);
    }

    // Ab Android 15 zeichnet jede App bis unter Statusleiste und Navigationsleiste – die Seite bekommt deren Höhe als Rand.
    private void randFreihalten(View v) {
        v.setOnApplyWindowInsetsListener((ansicht, rand) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = rand.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                ansicht.setPadding(i.left, i.top, i.right, i.bottom);
            } else {
                ansicht.setPadding(rand.getSystemWindowInsetLeft(), rand.getSystemWindowInsetTop(), rand.getSystemWindowInsetRight(), rand.getSystemWindowInsetBottom());
            }
            return rand;
        });
    }

    @SuppressWarnings("deprecation")
    private void faerbeLeisten(int c) {
        // Ab Android 15 liegen die Leisten über dem Rand der Seite (randFreihalten): dessen Grund ist die Farbe darunter.
        if (web != null) web.setBackgroundColor(c);
        getWindow().getDecorView().setBackgroundColor(c);
        if (Build.VERSION.SDK_INT < 35) { getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c); }
        double hell = (0.299 * android.graphics.Color.red(c) + 0.587 * android.graphics.Color.green(c) + 0.114 * android.graphics.Color.blue(c)) / 255;
        boolean dunkleSymbole = hell > 0.6;
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController k = getWindow().getInsetsController();
            if (k != null) {
                int beide = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                k.setSystemBarsAppearance(dunkleSymbole ? beide : 0, beide);
            }
        } else {
            View d = getWindow().getDecorView();
            int f = d.getSystemUiVisibility() & ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            if (dunkleSymbole) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            d.setSystemUiVisibility(f);
        }
    }

    // Zurück schließt die App nicht, sondern legt sie in den Hintergrund – eine laufende Aufzeichnung geht weiter.
    // Ab Android 13 über den neuen Rückruf: Für Apps mit targetSdk 36 ruft Android 16 onBackPressed gar nicht mehr auf und
    // würde die App sonst beenden (und damit die Messung).
    private void zurueckHaelt() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> moveTaskToBack(true));
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { moveTaskToBack(true); }

    @Override
    protected void onDestroy() {
        // Ohne Seite kann niemand mehr aufzeichnen: Verbindung und Dienst enden mit ihr.
        funk.setzeHoerer(null);
        funk.trenne();
        MessDienst.stoppe(this);
        if (warteDatei != null) warteDatei.schliesse();      // nicht löschen: Unabgeholtes trägt die Seite beim nächsten Start nach
        if (web != null) web.destroy();
        super.onDestroy();
    }

    // ───────────────────────── Dateien der App ─────────────────────────

    private WebResourceResponse datei(String pfad) {
        if (pfad == null || pfad.isEmpty() || pfad.endsWith("/")) pfad = (pfad == null ? "/" : pfad) + "index.html";
        if (pfad.contains("..")) return leer();
        String endung = pfad.substring(pfad.lastIndexOf('.') + 1).toLowerCase();
        String art = ARTEN.containsKey(endung) ? ARTEN.get(endung) : "application/octet-stream";
        try {
            InputStream ein = getAssets().open("www" + pfad);
            WebResourceResponse antwort = new WebResourceResponse(art, art.startsWith("text/") || art.contains("json") ? "utf-8" : null, ein);
            Map<String, String> kopf = new HashMap<>();
            kopf.put("Cache-Control", "no-cache");
            antwort.setResponseHeaders(kopf);
            return antwort;
        } catch (IOException e) {
            WebResourceResponse fehlt = new WebResourceResponse("text/plain", "utf-8", null);
            fehlt.setStatusCodeAndReasonPhrase(404, "Not Found");
            return fehlt;
        }
    }

    // Alles außerhalb der App-Dateien gibt es nicht (die App hat ohnehin keine Internet-Berechtigung).
    private static WebResourceResponse leer() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", null);
        r.setStatusCodeAndReasonPhrase(403, "Forbidden");
        return r;
    }

    private void oeffneDraussen(Uri adresse) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, adresse)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, R.string.keine_app, Toast.LENGTH_SHORT).show(); }
    }

    // ───────────────────────── Antworten an die Seite ─────────────────────────

    // Ereignisse für die Seite (Werte, Abriss, Kopplung) sammeln sich hier, bis die Seite sie abholt (Bruecke.hole).
    // Grund (Gerätetest 07.12.2026, Android 8): Bei ausgeschaltetem Bildschirm friert Android die Seite ein; Aufrufe, die man ihr
    // dann direkt schickt, kamen nie an – 9 Minuten Messwerte fehlten. Die Warteschlange hält alles, bis die Seite wieder läuft;
    // jeder Wert trägt seine Ankunftszeit, die Seite ordnet ihn richtig ein. Obergrenze: rund 2 Tage bei einem Wert je Sekunde.
    private static final int HOECHSTENS_WARTEND = 200_000;
    // Gerettetes wird Stück für Stück aus der Datei gelesen (nicht im Arbeitsspeicher) – die Grenze ist nur eine Sicherung gegen
    // Unsinn: 48 Stunden mit EKG und Lage sind gut 600 000 Zeilen.
    private static final int HOECHSTENS_GERETTET = 1_000_000;
    // Im Arbeitsspeicher höchstens so viele (rund 10 MB) – mehr bleibt nur in der WarteDatei und wird beim Abholen von dort gelesen.
    // Grund: Mit EKG sind es gut 12 000 Ereignisse je Stunde; 200 000 Zeichenketten sprengten die 128 MB, die Android 8 der App gibt.
    private static final int IM_SPEICHER = 20_000;
    private volatile Warteschlange wartend = new Warteschlange(null, IM_SPEICHER, HOECHSTENS_WARTEND);
    private boolean angestossen;
    // Für das Minutenprotokoll des MessDienstes (nur Anzahlen): wie viele Ereignisse gerade auf die Seite warten und wie viele sie seit
    // dem letzten Protokoll abgeholt hat. Zeigt bei Lücken, ob die Seite nicht mehr abholt oder die Werte schon vorher fehlten.
    private static volatile int wartendJetzt, abgeholtSeither;
    // Dieselben wartenden Ereignisse in einer Datei (WarteDatei) – und was ein früherer Lauf darin zurückließ, für die Seite.
    private WarteDatei warteDatei;
    private volatile WarteDatei.Gerettet gerettet;
    private final java.util.concurrent.CountDownLatch gerettetBereit = new java.util.concurrent.CountDownLatch(1);

    /** Das Gerettete, sobald retteInDatei fertig ist (höchstens 2 min warten – danach ohne). Läuft auf dem Faden der Brücke, nicht dem Haupt-Faden. */
    private WarteDatei.Gerettet gerettetFertig() {
        try { gerettetBereit.await(2, java.util.concurrent.TimeUnit.MINUTES); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return gerettet;
    }

    /** Für das Protokoll: „wartend N, abgeholt M“ – und setzt den Zähler der abgeholten zurück. */
    static String uebergabe() { String text = "wartend " + wartendJetzt + ", abgeholt " + abgeholtSeither; abgeholtSeither = 0; return text; }

    private void sende(String ereignisJson) {
        wartend.legeAb(ereignisJson, System.currentTimeMillis());
        wartendJetzt = wartend.wartend();
        // Die Seite anstoßen, damit sie gleich abholt – geht der Anstoß verloren, holt sie beim nächsten Mal alles auf einmal.
        runOnUiThread(() -> {
            if (web == null || angestossen) return;
            angestossen = true;
            web.evaluateJavascript("window.__herzfaroNativ&&window.__herzfaroNativ.abholen()", (x) -> angestossen = false);
        });
    }

    private void gespeichert(int nr, String fehler, boolean ok) {
        String code = "!!(window.__herzfaroGespeichert&&window.__herzfaroGespeichert(" + nr + "," + (fehler == null ? "null" : JSONObject.quote(fehler)) + "," + ok + "))";
        // Wartet auf der Seite niemand (sie wurde während des Dialogs neu aufgebaut), sagt die App selbst, wie es ausging.
        runOnUiThread(() -> {
            if (web == null) return;
            web.evaluateJavascript(code, (r) -> {
                if ("true".equals(r)) return;
                if (fehler != null) Toast.makeText(this, fehler, Toast.LENGTH_LONG).show();
                else if (ok) Toast.makeText(this, R.string.gespeichert, Toast.LENGTH_SHORT).show();
            });
        });
    }

    private void antworte(int id, String fehler, String ergebnisJson) {
        js("window.__herzfaroNativ&&window.__herzfaroNativ.antwort(" + id + "," + (fehler == null ? "null" : JSONObject.quote(fehler)) + "," + (ergebnisJson == null ? "null" : ergebnisJson) + ")");
    }

    private void js(String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    private static String b64(byte[] b) { return b == null ? "" : Base64.encodeToString(b, Base64.NO_WRAP); }

    // ───────────────────────── Brücke ─────────────────────────

    private final class Bruecke {
        /** Nach dem Start: was ein früherer Lauf nicht mehr abgeben konnte, portionsweise als JSON-Liste – „[]“, wenn nichts mehr da ist. */
        @JavascriptInterface
        public String gerettete() { WarteDatei.Gerettet g = gerettetFertig(); return g == null ? "[]" : g.portion(2000); }

        /** Gerettetes ungelesen verwerfen – die Seite ruft das, wenn keine Aufzeichnung lief (spart nach langer Nacht Sekunden beim Start). */
        @JavascriptInterface
        public void verwirfGerettete() { WarteDatei.Gerettet g = gerettetFertig(); if (g != null) g.verwirf(); }

        /** Die Seite hat alles Gerettete in ihrer Ablage – erst jetzt werden die Dateien gelöscht (vorher überstünden sie einen Absturz). */
        @JavascriptInterface
        public void geretteteGesichert() { WarteDatei.Gerettet g = gerettetFertig(); if (g != null) g.fertig(); }

        /** Zählerstand der abgeholten Ereignisse – die Seite merkt ihn sich und meldet ihn nach dem Sichern mit gesichert() zurück. */
        @JavascriptInterface
        public String gezaehlt() { return Long.toString(wartend.gezaehlt()); }

        /** Alles bis zu diesem Zählerstand steht in der Ablage der Seite (oder wird nicht gebraucht): zählt jetzt in der Datei als erledigt. */
        @JavascriptInterface
        public void gesichert(String stand) {
            try { wartend.bestaetige(Long.parseLong(stand), System.currentTimeMillis()); } catch (NumberFormatException e) { /* nichts */ }
        }

        /** Gibt alle wartenden Ereignisse als JSON-Liste zurück und leert die Warteschlange. */
        @JavascriptInterface
        public String hole() {
            // Höchstens 2000 je Aufruf (die Seite holt weiter, bis nichts mehr wartet): nach langer Pause kein riesiger Text auf einmal.
            String liste = wartend.hole(2000, System.currentTimeMillis());
            abgeholtSeither += wartend.zuletztGeholt();
            wartendJetzt = wartend.wartend();
            int v = wartend.verworfen();
            if (v > 0) android.util.Log.w("HerzfaroFunk", "Warteschlange voll, verworfen: " + v);
            return liste;
        }

        @JavascriptInterface
        public boolean verfuegbar() {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) && funk.adapter() != null;
        }

        /** Asynchroner Aufruf: {id, art, …}; die Antwort kommt über __herzfaroNativ.antwort(id, fehler, ergebnis). */
        @JavascriptInterface
        public void aufruf(String json) {
            runOnUiThread(() -> {
                int id = -1;
                try {
                    JSONObject a = new JSONObject(json);
                    id = a.getInt("id");
                    fuehreAus(id, a);
                } catch (Exception e) {
                    if (id >= 0) antworte(id, "NetworkError", null);
                }
            });
        }

        /**
         * Große Dateien (Sicherung mit vielen Nächten EKG) in Stücken: erst in eine Datei im Cache, dann der Speichern-Dialog. Als ein
         * Text über die Brücke plus Bytes im Arbeitsspeicher sprengte das die 128 MB von Android 8 – und mit der App eine laufende Aufzeichnung.
         */
        @JavascriptInterface
        public boolean speichereTeil(int nr, String inhaltB64, boolean erster) {
            try (java.io.FileOutputStream aus = new java.io.FileOutputStream(speicherDatei(nr), !erster)) { aus.write(Base64.decode(inhaltB64, Base64.DEFAULT)); return true; }
            catch (IOException | IllegalArgumentException e) { return false; }
        }

        /** Öffnet den Speichern-Dialog; das Ergebnis kommt über __herzfaroGespeichert(nr, fehler, gespeichert) zurück. */
        @JavascriptInterface
        public void speichereFertig(int nr, String name, String art) {
            runOnUiThread(() -> {
                if (zuSpeichernNr >= 0) { gespeichert(nr, "beschaeftigt", false); speicherDatei(nr).delete(); return; }   // ein Dialog ist schon offen
                zuSpeichern = null; zuSpeichernNr = nr;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(art == null || art.isEmpty() ? "application/octet-stream" : art).putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_SPEICHERN); }
                catch (ActivityNotFoundException e) { zuSpeichernNr = -1; speicherDatei(nr).delete(); gespeichert(nr, "keine-app", false); Toast.makeText(MainActivity.this, R.string.keine_app, Toast.LENGTH_SHORT).show(); }
            });
        }

        @JavascriptInterface
        public void speichere(String name, String art, String inhaltB64) {
            runOnUiThread(() -> {
                zuSpeichernNr = -1;
                zuSpeichern = Base64.decode(inhaltB64, Base64.DEFAULT);
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(art == null || art.isEmpty() ? "application/octet-stream" : art).putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_SPEICHERN); }
                catch (ActivityNotFoundException e) { zuSpeichern = null; Toast.makeText(MainActivity.this, R.string.keine_app, Toast.LENGTH_SHORT).show(); }
            });
        }

        @JavascriptInterface
        public void drucke(String titel) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                String name = titel == null || titel.isEmpty() ? getString(R.string.app_name) : titel;
                if (pm != null) pm.print(name, web.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
            });
        }

        /** APK von kilforge.de: ihre Fassung (die Seite zeigt dann „Nach Update suchen“); F-Droid-Fassung: leer. */
        @JavascriptInterface
        public String updateFassung() { return BuildConfig.UPDATE_SEITE ? BuildConfig.VERSION_NAME : ""; }

        /** Ist Herzfaro von der Akku-Optimierung ausgenommen? Sonst beenden manche Handys auch Dienste mit Benachrichtigung. */
        @JavascriptInterface
        public boolean akkuFrei() {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            return pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
        }

        /** Öffnet die Liste der Akku-Optimierung im System (braucht keine Berechtigung; der Nutzer wählt selbst). */
        @JavascriptInterface
        public void oeffneAkku() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
                catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, R.string.keine_app, Toast.LENGTH_SHORT).show(); }
            });
        }

        /** Status- und Navigationsleiste in der Farbe des Kopfes der Seite (hell/dunkel, Stil); Symbole hell oder dunkel je nach Grund. */
        @JavascriptInterface
        public void leiste(String farbe) {
            final int c;
            try { c = android.graphics.Color.parseColor(farbe.trim()); } catch (Exception e) { return; }
            runOnUiThread(() -> faerbeLeisten(c));
        }

        @JavascriptInterface
        public void wach(boolean an) {
            runOnUiThread(() -> {
                if (an) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    private void fuehreAus(int id, JSONObject a) throws Exception {
        switch (a.getString("art")) {
            case "bekannte": {
                // Wie getDevices() im Browser: die Geräte, die schon einmal gewählt wurden – hier das zuletzt gewählte (waehle merkt es sich).
                android.content.SharedPreferences gemerkt = getSharedPreferences("geraet", MODE_PRIVATE);
                JSONArray liste = new JSONArray();
                String adresse = gemerkt.getString("adresse", null);
                if (adresse != null) liste.put(new JSONObject().put("id", adresse).put("name", gemerkt.getString("name", "")));
                antworte(id, null, liste.toString());
                break;
            }
            case "waehle":
                mitBluetooth(() -> waehle(id, a.optBoolean("alle"), a.optJSONArray("dienste")), () -> antworte(id, "NotFoundError", null));
                break;
            case "verbinde": {
                String geraet = a.getString("geraet");
                Runnable verbinde = () -> funk.verbinde(geraet, (fehler, w) -> {
                    if (fehler == null) MessDienst.starte(this);
                    antworte(id, fehler, null);
                });
                // still = von selbst beim Öffnen: nicht nach Erlaubnis oder Einschalten fragen – darum hat niemand gebeten.
                // Auch nicht über mitBluetooth: das fragte ab Android 13 nach der Erlaubnis für Benachrichtigungen (Prüfung 08.12.2026).
                if (a.optBoolean("still")) { if (bluetoothBereit()) verbinde.run(); else antworte(id, "NetworkError", null); }
                else mitBluetooth(verbinde, () -> antworte(id, "NetworkError", null));
                break;
            }
            case "trenne":
                funk.trenne(a.optBoolean("dienstBleibt"));
                if (!a.optBoolean("dienstBleibt")) MessDienst.stoppe(this);   // die Stille-Prüfung verbindet gleich neu
                antworte(id, null, null);
                break;
            case "hat":
                // Ohne Verbindung ist das ein Netzfehler, kein fehlender Dienst – sonst hielte die Seite das Gerät für „sendet keinen Puls“.
                antworte(id, !funk.offen() ? "NetworkError" : funk.hat(a.getString("dienst"), a.isNull("merkmal") ? null : a.getString("merkmal")) ? null : "NotFoundError", null);
                break;
            case "lies":
                funk.lies(a.getString("dienst"), a.getString("merkmal"), (fehler, w) -> antworte(id, fehler, fehler == null ? JSONObject.quote(b64(w)) : null));
                break;
            case "schreibe":
                funk.schreibe(a.getString("dienst"), a.getString("merkmal"), Base64.decode(a.getString("wert"), Base64.DEFAULT), (fehler, w) -> antworte(id, fehler, null));
                break;
            case "melde":
                funk.melde(a.getString("dienst"), a.getString("merkmal"), a.getBoolean("an"), (fehler, w) -> antworte(id, fehler, null));
                break;
            default:
                antworte(id, "NotSupportedError", null);
        }
    }

    // ───────────────────────── Berechtigungen und Bluetooth einschalten ─────────────────────────

    /** Alle Erlaubnisse da und Bluetooth eingeschaltet – ohne zu fragen. */
    private boolean bluetoothBereit() {
        String[] noetig = Build.VERSION.SDK_INT >= 31
                ? new String[] { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }
                : new String[] { Manifest.permission.ACCESS_FINE_LOCATION };
        for (String r : noetig) if (checkSelfPermission(r) != PackageManager.PERMISSION_GRANTED) return false;
        BluetoothAdapter ad = funk.adapter();
        try { return ad != null && ad.isEnabled(); } catch (SecurityException e) { return false; }
    }

    private void mitBluetooth(Runnable dann, Runnable sonst) {
        List<String> fehlt = new ArrayList<>();
        List<String> noetig = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 31) { noetig.add(Manifest.permission.BLUETOOTH_SCAN); noetig.add(Manifest.permission.BLUETOOTH_CONNECT); }
        else noetig.add(Manifest.permission.ACCESS_FINE_LOCATION);
        if (Build.VERSION.SDK_INT >= 33) noetig.add(Manifest.permission.POST_NOTIFICATIONS);
        for (String r : noetig) if (checkSelfPermission(r) != PackageManager.PERMISSION_GRANTED) fehlt.add(r);
        Runnable eingeschaltet = () -> {
            BluetoothAdapter ad = funk.adapter();
            if (ad == null) { sonst.run(); return; }
            if (ad.isEnabled()) { dann.run(); return; }
            nachBtEin = dann; ohneRechte = sonst;
            try { startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), REQ_BT_EIN); }
            catch (SecurityException | ActivityNotFoundException e) { nachBtEin = null; sonst.run(); }
        };
        if (fehlt.isEmpty()) { eingeschaltet.run(); return; }
        nachRechten = eingeschaltet; ohneRechte = sonst;
        requestPermissions(fehlt.toArray(new String[0]), REQ_RECHTE);
    }

    @Override
    public void onRequestPermissionsResult(int nr, String[] rechte, int[] ergebnis) {
        if (nr != REQ_RECHTE) return;
        boolean bluetoothErlaubt = true;
        for (int i = 0; i < rechte.length; i++) {
            // Benachrichtigungen sind erwünscht, aber kein Muss: ohne sie läuft der Dienst trotzdem.
            if (!Manifest.permission.POST_NOTIFICATIONS.equals(rechte[i]) && ergebnis[i] != PackageManager.PERMISSION_GRANTED) bluetoothErlaubt = false;
        }
        Runnable dann = nachRechten, sonst = ohneRechte;
        nachRechten = null;
        if (bluetoothErlaubt && dann != null) dann.run();
        else if (sonst != null) sonst.run();
    }

    @Override
    protected void onActivityResult(int nr, int ergebnis, Intent daten) {
        if (nr == REQ_BT_EIN) {
            Runnable dann = nachBtEin; nachBtEin = null;
            BluetoothAdapter ad = funk.adapter();
            if (ad != null && ad.isEnabled() && dann != null) dann.run();
            else if (ohneRechte != null) ohneRechte.run();
        } else if (nr == REQ_DATEI) {
            if (dateiWahl != null) dateiWahl.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(ergebnis, daten));
            dateiWahl = null;
        } else if (nr == REQ_SPEICHERN) {
            byte[] inhalt = zuSpeichern; zuSpeichern = null;
            if (zuSpeichernNr >= 0) {
                final int sNr = zuSpeichernNr; zuSpeichernNr = -1;
                final android.net.Uri ziel = ergebnis == RESULT_OK && daten != null ? daten.getData() : null;
                // Umkopieren im Hintergrund (viele MB), danach die Zwischendatei löschen – auch, wenn abgebrochen wurde. Die Seite erfährt,
                // ob die Datei wirklich geschrieben ist (erst dann ein Häkchen).
                new Thread(() -> {
                    String fehler = null;
                    if (ziel != null) {
                        try (InputStream ein = new java.io.FileInputStream(speicherDatei(sNr)); OutputStream aus = getContentResolver().openOutputStream(ziel)) {
                            if (aus == null) throw new IOException("ziel");
                            byte[] puffer = new byte[64 * 1024]; int n;
                            while ((n = ein.read(puffer)) > 0) aus.write(puffer, 0, n);
                        } catch (Exception e) { fehler = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage(); }   // auch Fehler des Anbieters (z. B. SecurityException) – sonst stürzte die App ab
                    }
                    //noinspection ResultOfMethodCallIgnored
                    speicherDatei(sNr).delete();
                    gespeichert(sNr, fehler, ziel != null && fehler == null);
                }, "HerzfaroSpeichern").start();
                return;
            }
            if (ergebnis == RESULT_OK && daten != null && daten.getData() != null && inhalt != null) {
                try (OutputStream aus = getContentResolver().openOutputStream(daten.getData())) {
                    if (aus != null) aus.write(inhalt);
                } catch (IOException e) {
                    Toast.makeText(this, e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        }
    }

    // ───────────────────────── Geräteauswahl ─────────────────────────

    @SuppressWarnings("deprecation")
    private boolean standortAn() {
        if (Build.VERSION.SDK_INT >= 28) {
            android.location.LocationManager lm = (android.location.LocationManager) getSystemService(LOCATION_SERVICE);
            return lm == null || lm.isLocationEnabled();
        }
        try {
            return android.provider.Settings.Secure.getInt(getContentResolver(), android.provider.Settings.Secure.LOCATION_MODE)
                    != android.provider.Settings.Secure.LOCATION_MODE_OFF;
        } catch (android.provider.Settings.SettingNotFoundException e) { return true; }
    }

    @SuppressLint("MissingPermission")
    private void waehle(int id, boolean alle, JSONArray dienste) {
        BluetoothAdapter ad = funk.adapter();
        BluetoothLeScanner sucher = ad == null ? null : ad.getBluetoothLeScanner();
        if (sucher == null) { antworte(id, "NotFoundError", null); return; }
        // Bis Android 11 findet die Suche nichts, solange der Standort aus ist – dann gleich zur Einstellung statt einer leeren Liste.
        if (Build.VERSION.SDK_INT < 31 && !standortAn()) {
            Toast.makeText(this, R.string.standort_aus, Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS)); } catch (ActivityNotFoundException ignoriert) { }
            antworte(id, "NotFoundError", null);
            return;
        }

        List<String> adressen = new ArrayList<>(), namen = new ArrayList<>();
        ArrayAdapter<String> liste = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, new ArrayList<>());
        boolean[] beantwortet = {false};
        // Das zuletzt gewählte Gerät steht sofort oben – ein Tipp, ohne auf die Suche zu warten. Gemerkt wird nur auf diesem Handy
        // (Adresse und Name, keine Messwerte); ist das Gerät nicht in Reichweite, scheitert das Verbinden wie sonst auch.
        android.content.SharedPreferences gemerkt = getSharedPreferences("geraet", MODE_PRIVATE);
        String letzteAdresse = gemerkt.getString("adresse", null), letzterName = gemerkt.getString("name", "");
        if (!alle && letzteAdresse != null) {
            adressen.add(letzteAdresse);
            namen.add(letzterName);
            liste.add(getString(R.string.wahl_zuletzt, letzterName.isEmpty() ? letzteAdresse : letzterName));
        }

        ScanCallback suche = new ScanCallback() {
            @Override
            public void onScanResult(int typ, ScanResult r) {
                String adresse = r.getDevice().getAddress();
                if (adressen.contains(adresse)) return;
                String name = r.getScanRecord() != null && r.getScanRecord().getDeviceName() != null ? r.getScanRecord().getDeviceName() : r.getDevice().getName();
                if (alle && (name == null || name.isEmpty())) return;    // ohne Namen ist bei „alle Geräte“ nichts wiederzuerkennen
                adressen.add(adresse);
                namen.add(name == null ? "" : name);
                liste.add(name == null || name.isEmpty() ? getString(R.string.ohne_name) + "  " + adresse : name);
            }

            // Suche verweigert (z. B. zu oft hintereinander gestartet): sagen statt eine leere Liste stehen zu lassen.
            @Override
            public void onScanFailed(int fehler) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, getString(R.string.suche_fehler, fehler), Toast.LENGTH_LONG).show());
            }
        };

        List<ScanFilter> filter = new ArrayList<>();
        if (!alle && dienste != null) {
            for (int i = 0; i < dienste.length(); i++) {
                filter.add(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(UUID.fromString(dienste.optString(i)))).build());
            }
        }
        ScanSettings einstellung = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        sucher.startScan(filter.isEmpty() ? null : filter, einstellung, suche);

        AlertDialog fenster = new AlertDialog.Builder(this)
                .setTitle(R.string.wahl_titel)
                .setAdapter(liste, (d, welches) -> {
                    beantwortet[0] = true;
                    String adresse = adressen.get(welches);
                    String name = namen.get(welches);
                    if (name.isEmpty()) name = liste.getItem(welches);
                    gemerkt.edit().putString("adresse", adresse).putString("name", name == null ? "" : name).apply();
                    antworte(id, null, "{\"id\":" + JSONObject.quote(adresse) + ",\"name\":" + JSONObject.quote(name == null ? "" : name) + "}");
                })
                .setNegativeButton(R.string.wahl_abbrechen, null)
                .setMessage(null)
                .create();
        fenster.setOnDismissListener((d) -> {
            try { sucher.stopScan(suche); } catch (Exception ignoriert) { }
            if (!beantwortet[0]) antworte(id, "NotFoundError", null);
        });
        fenster.show();
        Toast.makeText(this, R.string.wahl_sucht, Toast.LENGTH_LONG).show();
    }
}
