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

/**
 * Vordergrund-Dienst „Herzfaro ist verbunden“. Er tut selbst nichts außer da zu sein: Solange er läuft, gilt die App für Android
 * als aktiv, und die Bluetooth-Verbindung (Funk) samt Seite bleibt auch bei ausgeschaltetem Bildschirm am Leben.
 * Läuft vom Verbinden bis zum Trennen durch den Nutzer.
 */
public final class MessDienst extends Service {

    private static final String KANAL = "messen";
    private static final int NUMMER = 1;

    private static volatile boolean laeuft;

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
        laeuft = true;
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        laeuft = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
