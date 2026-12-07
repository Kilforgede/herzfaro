package de.kilforge.herzfaro;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.util.ArrayDeque;
import java.util.UUID;

/**
 * Die eine Bluetooth-Verbindung der App (natives GATT). Bildet genau das nach, was die Web-App über Web Bluetooth braucht:
 * verbinden, Dienst und Merkmal finden, lesen, schreiben, Benachrichtigungen. Android verträgt nur einen Zugriff zugleich –
 * deshalb laufen alle Zugriffe streng nacheinander durch eine Warteschlange. Lebt im Prozess, solange der MessDienst läuft;
 * die Oberfläche hängt sich als Hörer an und wieder ab.
 */
@SuppressLint("MissingPermission")    // Berechtigungen fragt MainActivity vor dem ersten Zugriff ab
public final class Funk {

    /** Was die Verbindung meldet. Wird auf dem Hauptfaden aufgerufen. */
    public interface Hoerer {
        /** ankunft = Uhrzeit (ms seit 1970), als die Nachricht im Gerät ankam – auch wenn die Seite gerade schläft. */
        void wert(String dienst, String merkmal, byte[] wert, long ankunft);
        void getrennt(String geraet);
        /** Android koppelt mit dem Gerät: laeuft, fertig oder gescheitert. */
        void kopplung(String zustand);
    }

    /** Ergebnis eines Zugriffs: fehler = null bei Erfolg, sonst der Name des Fehlers wie in Web Bluetooth (NetworkError, SecurityError …). */
    public interface Antwort {
        void fertig(String fehler, byte[] wert);
    }

    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final long FRIST_MS = 10_000;
    private static final int MTU = 517;

    private static Funk einzig;

    public static synchronized Funk von(Context ctx) {
        if (einzig == null) einzig = new Funk(ctx.getApplicationContext());
        return einzig;
    }

    private final Context ctx;
    private final Handler haupt = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Zugriff> reihe = new ArrayDeque<>();
    private Zugriff laufend;
    private BluetoothGatt gatt;
    private Hoerer hoerer;

    // Puls wieder anmelden, wenn die App selbst neu verbunden hat (Regeln in Verbindung.java).
    private static final UUID HR_DIENST = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb");
    private static final UUID HR_MESSUNG = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb");
    private final Verbindung v = new Verbindung(new Verbindung.Werkzeug() {
        @Override public boolean oeffne(String adresse, boolean wartend) {
            BluetoothAdapter a = adapter();
            if (a == null || !a.isEnabled()) return false;
            gatt = a.getRemoteDevice(adresse).connectGatt(ctx, wartend, rueckruf, BluetoothDevice.TRANSPORT_LE);
            if (wartend) Log.i("HerzfaroFunk", "verbinde selbst wieder");
            return gatt != null;
        }
        @Override public void schliesse() { Funk.this.schliesse(); }
        @Override public void trenne() { if (gatt != null) gatt.disconnect(); }
        @Override public void spaeter(Runnable r, long ms) { haupt.postDelayed(r, ms); }
        @Override public void meldePulsAn() {
            Log.i("HerzfaroFunk", "selbst wieder verbunden");
            melde(HR_DIENST.toString(), HR_MESSUNG.toString(), true, (f, w) -> { });
        }
        @Override public void getrennt(String adresse) { if (hoerer != null) hoerer.getrennt(adresse); }
    });
    private int nachrichten;        // je Minute gezählt, nur für das Protokoll (Anzahl, keine Werte)

    /** Android koppelt gerade mit dem Gerät (ausgelöst von einem geschützten Zugriff, z. B. EKG beim H10). */
    private boolean koppelt;

    private Funk(Context ctx) {
        this.ctx = ctx;
        // Ein geschützter Zugriff auf ein nicht gekoppeltes Gerät startet bei Android die Kopplung und wartet bis zu 30 s auf die
        // Bestätigung des Nutzers. Scheitert sie (niemand bestätigt, Bildschirm aus), soll der Zugriff wie in Web Bluetooth mit
        // SecurityError enden – dann lässt die Seite den Zusatz weg, statt es nach jedem Neuverbinden wieder zu versuchen.
        BroadcastReceiver kopplung = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                int neu = i.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_NONE);
                String adresse = v.adresse();
                if (d == null || adresse == null || !adresse.equalsIgnoreCase(d.getAddress())) return;
                Log.i("HerzfaroFunk", "Kopplung " + neu + (laufend != null ? " bei " + laufend.art + " " + laufend.merkmal : " ohne laufenden Zugriff"));
                if (neu == BluetoothDevice.BOND_BONDING) { koppelt = true; if (hoerer != null) hoerer.kopplung("laeuft"); return; }
                boolean war = koppelt;
                koppelt = false;
                if (war && hoerer != null) hoerer.kopplung(neu == BluetoothDevice.BOND_BONDED ? "fertig" : "gescheitert");
                Zugriff z = laufend;
                if (war && neu == BluetoothDevice.BOND_NONE && z != null) fertig(z, "SecurityError", null);
            }
        };
        IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(kopplung, f, null, haupt, Context.RECEIVER_EXPORTED);
        else ctx.registerReceiver(kopplung, f, null, haupt);
    }

    public void setzeHoerer(Hoerer h) { hoerer = h; }

    public BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    public boolean verbunden() { return v.verbunden(); }

    public String adresse() { return v.adresse(); }

    // ───────────────────────── Verbinden ─────────────────────────

    public void verbinde(String neueAdresse, Antwort antwort) {
        haupt.post(() -> {
            BluetoothAdapter a = adapter();
            if (a == null || !a.isEnabled()) { antwort.fertig("NetworkError", null); return; }
            v.verbinde(neueAdresse, (fehler) -> antwort.fertig(fehler, null));
        });
    }

    public void trenne() { trenne(false); }

    /** behalten = nur diese Verbindung trennen (Stille-Prüfung der Seite): danach darf die App selbst neu verbinden. */
    public void trenne(boolean behalten) { haupt.post(() -> v.trenne(behalten)); }

    /** Für das Protokoll: wie viele Nachrichten kamen seit dem letzten Aufruf (keine Werte). */
    public int zaehleNachrichten() { int n = nachrichten; nachrichten = 0; return n; }

    private void schliesse() {
        koppelt = false;
        if (gatt != null) { try { gatt.close(); } catch (Exception ignoriert) { } }
        gatt = null;
        Zugriff z = laufend; laufend = null;
        if (z != null) z.antwort.fertig("NetworkError", null);
        while (!reihe.isEmpty()) reihe.poll().antwort.fertig("NetworkError", null);
    }

    /** Gibt es gerade eine Verbindung (oder einen Versuch)? */
    public boolean offen() { return gatt != null; }

    /** Gibt es den Dienst (und, wenn merkmal != null, das Merkmal darin)? */
    public boolean hat(String dienst, String merkmal) {
        if (gatt == null) return false;
        BluetoothGattService s = gatt.getService(UUID.fromString(dienst));
        if (s == null) return false;
        return merkmal == null || s.getCharacteristic(UUID.fromString(merkmal)) != null;
    }

    // ───────────────────────── Zugriffe ─────────────────────────

    private static final int LESEN = 1, SCHREIBEN = 2, MELDEN = 3, NICHT_MELDEN = 4;

    private static final class Zugriff {
        final int art; final String dienst, merkmal; final byte[] wert; final Antwort antwort;
        Zugriff(int art, String dienst, String merkmal, byte[] wert, Antwort antwort) {
            this.art = art; this.dienst = dienst; this.merkmal = merkmal; this.wert = wert; this.antwort = antwort;
        }
    }

    public void lies(String dienst, String merkmal, Antwort a) { stelleAn(new Zugriff(LESEN, dienst, merkmal, null, a)); }
    public void schreibe(String dienst, String merkmal, byte[] wert, Antwort a) { stelleAn(new Zugriff(SCHREIBEN, dienst, merkmal, wert, a)); }
    public void melde(String dienst, String merkmal, boolean an, Antwort a) { stelleAn(new Zugriff(an ? MELDEN : NICHT_MELDEN, dienst, merkmal, null, a)); }

    private void stelleAn(Zugriff z) {
        haupt.post(() -> {
            if (gatt == null) { z.antwort.fertig("NetworkError", null); return; }
            reihe.add(z);
            naechster();
        });
    }

    private void naechster() {
        if (laufend != null || reihe.isEmpty() || gatt == null) return;
        Zugriff z = reihe.poll();
        laufend = z;
        Log.i("HerzfaroFunk", "Zugriff " + z.art + " " + z.merkmal);   // nur Art und Kennung des Merkmals, keine Messwerte
        BluetoothGattService s = gatt.getService(UUID.fromString(z.dienst));
        BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(UUID.fromString(z.merkmal));
        if (c == null) { fertig(z, "NotFoundError", null); return; }
        boolean begonnen;
        switch (z.art) {
            case LESEN:
                begonnen = gatt.readCharacteristic(c);
                break;
            case SCHREIBEN:
                if (Build.VERSION.SDK_INT >= 33) {
                    begonnen = gatt.writeCharacteristic(c, z.wert, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothGatt.GATT_SUCCESS;
                } else {
                    c.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
                    c.setValue(z.wert);
                    begonnen = gatt.writeCharacteristic(c);
                }
                break;
            default: {
                boolean an = z.art == MELDEN;
                gatt.setCharacteristicNotification(c, an);
                BluetoothGattDescriptor d = c.getDescriptor(CCCD);
                if (d == null) { fertig(z, an ? "NotSupportedError" : null, null); return; }
                byte[] wert = !an ? BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                        : (c.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                        : BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;
                if (Build.VERSION.SDK_INT >= 33) {
                    begonnen = gatt.writeDescriptor(d, wert) == BluetoothGatt.GATT_SUCCESS;
                } else {
                    d.setValue(wert);
                    begonnen = gatt.writeDescriptor(d);
                }
            }
        }
        if (!begonnen) { fertig(z, "NetworkError", null); return; }
        frist(z, 0);
    }

    // Frist für einen Zugriff. Solange Android koppelt, wird gewartet (höchstens 45 s) – der Ausgang kommt über die Kopplung.
    private void frist(Zugriff z, long schonGewartet) {
        haupt.postDelayed(() -> {
            if (laufend != z) return;
            if (koppelt && schonGewartet + FRIST_MS < 45_000) { frist(z, schonGewartet + FRIST_MS); return; }
            fertig(z, koppelt ? "SecurityError" : "NetworkError", null);
        }, FRIST_MS);
    }

    private void fertig(Zugriff z, String fehler, byte[] wert) {
        if (laufend != z) return;
        laufend = null;
        z.antwort.fertig(fehler, wert);
        naechster();
    }

    private static String fehlerName(int status) {
        // 5 = unzureichende Anmeldung, 15 = unzureichende Verschlüsselung, 8 = unzureichende Berechtigung: der Gurt lässt nicht zu
        if (status == 5 || status == 8 || status == 15 || status == BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION
                || status == BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION) return "SecurityError";
        if (status == BluetoothGatt.GATT_READ_NOT_PERMITTED || status == BluetoothGatt.GATT_WRITE_NOT_PERMITTED) return "NotAllowedError";
        return "NetworkError";
    }

    // ───────────────────────── Rückrufe (Binder-Faden → Hauptfaden) ─────────────────────────

    private final BluetoothGattCallback rueckruf = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int neu) {
            Log.i("HerzfaroFunk", "Verbindung " + neu + " Status " + status + (g == gatt ? "" : " (alte Verbindung)"));
            haupt.post(() -> {
                if (g != gatt) { if (neu == BluetoothProfile.STATE_DISCONNECTED) { try { g.close(); } catch (Exception ignoriert) { } } return; }
                if (neu == BluetoothProfile.STATE_CONNECTED) {
                    if (!g.requestMtu(MTU)) g.discoverServices();
                } else if (neu == BluetoothProfile.STATE_DISCONNECTED) {
                    v.beiGetrennt();
                }
            });
        }

        @Override
        public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            haupt.post(() -> { if (g == gatt) g.discoverServices(); });
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            haupt.post(() -> {
                if (g != gatt) return;
                v.beiDiensten(status == BluetoothGatt.GATT_SUCCESS);
            });
        }

        @Override
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] wert, int status) {
            haupt.post(() -> { Zugriff z = laufend; if (z != null && z.art == LESEN) fertig(z, status == BluetoothGatt.GATT_SUCCESS ? null : fehlerName(status), wert); });
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            if (Build.VERSION.SDK_INT >= 33) return;           // dort kommt die Fassung mit Wert
            byte[] wert = c.getValue();
            haupt.post(() -> { Zugriff z = laufend; if (z != null && z.art == LESEN) fertig(z, status == BluetoothGatt.GATT_SUCCESS ? null : fehlerName(status), wert); });
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            haupt.post(() -> { Zugriff z = laufend; if (z != null && z.art == SCHREIBEN) fertig(z, status == BluetoothGatt.GATT_SUCCESS ? null : fehlerName(status), null); });
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            haupt.post(() -> { Zugriff z = laufend; if (z != null && (z.art == MELDEN || z.art == NICHT_MELDEN)) fertig(z, status == BluetoothGatt.GATT_SUCCESS ? null : fehlerName(status), null); });
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] wert) {
            long ankunft = System.currentTimeMillis();
            String dienst = c.getService().getUuid().toString(), merkmal = c.getUuid().toString();
            haupt.post(() -> { nachrichten++; if (hoerer != null) hoerer.wert(dienst, merkmal, wert, ankunft); });
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (Build.VERSION.SDK_INT >= 33) return;
            byte[] wert = c.getValue() == null ? new byte[0] : c.getValue().clone();
            long ankunft = System.currentTimeMillis();
            String dienst = c.getService().getUuid().toString(), merkmal = c.getUuid().toString();
            haupt.post(() -> { nachrichten++; if (hoerer != null) hoerer.wert(dienst, merkmal, wert, ankunft); });
        }
    };
}
