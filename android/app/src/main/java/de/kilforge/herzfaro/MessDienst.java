package de.kilforge.herzfaro;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Vordergrund-Dienst „Herzfaro ist verbunden“. Er tut selbst nichts außer da zu sein: Solange er läuft, gilt die App für Android
 * als aktiv, und die Bluetooth-Verbindung (Funk) samt Seite bleibt auch bei ausgeschaltetem Bildschirm am Leben.
 * Läuft vom Verbinden bis zum Trennen durch den Nutzer.
 *
 * Dazu hält er eine Teil-Wachsperre (Prozessor an, Bildschirm darf aus): Ohne sie legt Android den Prozessor einige Minuten nach
 * dem Ausschalten des Bildschirms schlafen, wenn das Handy nicht lädt – die Verbindung bleibt dann stehen, aber die Werte des Gurts
 * gehen verloren (am Zweithandy, Android 8.1, beobachtet 07.12.2026: ab 5 Minuten nach „Bildschirm aus“ 37 Minuten ohne Werte).
 */
public final class MessDienst extends Service {

    private static final String KANAL = "messen";
    private static final int NUMMER = 1;

    private static volatile boolean laeuft;
    private static final long SPERRE_HOECHSTENS_MS = 60L * 60 * 60 * 1000;   // Sicherung: auch eine 48-h-Aufzeichnung passt hinein
    private PowerManager.WakeLock sperre;
    private final android.os.Handler uhr = new android.os.Handler(android.os.Looper.getMainLooper());
    // Je Minute ins Systemprotokoll, wie viele Nachrichten des Geräts ankamen – nur die Anzahl, keine Messwerte. Zeigt bei Lücken,
    // ob schon Android nichts mehr lieferte oder erst die Seite (dazu: wie viel auf die Seite wartet und wie viel sie abholte).
    private final Runnable zaehle = new Runnable() {
        @Override public void run() {
            android.util.Log.i("HerzfaroFunk", "Nachrichten in der letzten Minute: " + Funk.von(MessDienst.this).zaehleNachrichten()
                    + "; Seite: " + MainActivity.uebergabe());
            uhr.postDelayed(this, 60_000);
        }
    };

    /**
     * Startet den Dienst, falls er noch nicht läuft. Beim Wiederverbinden nach einem Abriss bei ausgeschaltetem Bildschirm läuft er
     * schon – ein zweiter Start aus dem Hintergrund wäre ab Android 12 verboten (ForegroundServiceStartNotAllowedException).
     */
    public static void starte(Context ctx) {
        if (laeuft) return;
        Intent i = new Intent(ctx, MessDienst.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
        } catch (RuntimeException e) {
            // Hintergrund-Start verweigert: Die Messung läuft trotzdem, solange die Seite offen ist; beim nächsten Öffnen klappt es.
        }
    }

    public static void stoppe(Context ctx) {
        ctx.stopService(new Intent(ctx, MessDienst.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && nm.getNotificationChannel(KANAL) == null) {
            NotificationChannel k = new NotificationChannel(KANAL, getString(R.string.kanal_name), NotificationManager.IMPORTANCE_LOW);
            k.setDescription(getString(R.string.kanal_text));
            k.setShowBadge(false);
            nm.createNotificationChannel(k);
        }
        PendingIntent oeffnen = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, KANAL)
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .setContentTitle(getString(R.string.dienst_titel))
                .setContentText(getString(R.string.dienst_text))
                .setContentIntent(oeffnen)
                .setOngoing(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NUMMER, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        else startForeground(NUMMER, n);
        if (sperre == null) {
            PowerManager pm = getSystemService(PowerManager.class);
            if (pm != null) {
                sperre = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "herzfaro:messen");
                sperre.setReferenceCounted(false);
                sperre.acquire(SPERRE_HOECHSTENS_MS);
            }
        } else if (!sperre.isHeld()) sperre.acquire(SPERRE_HOECHSTENS_MS);   // nach Ablauf der Höchstdauer erneuern
        if (!laeuft) { Funk.von(this).zaehleNachrichten(); uhr.postDelayed(zaehle, 60_000); }
        laeuft = true;
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        laeuft = false;
        uhr.removeCallbacks(zaehle);
        if (sperre != null && sperre.isHeld()) sperre.release();
        sperre = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
