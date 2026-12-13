package com.sharia.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Actualizaciones de la app Android.
 *
 * Consulta un manifiesto pequeño publicado con la web del proyecto. Si hay una
 * versión nueva, la descarga sola y comprueba su SHA-256; después abre el
 * instalador de Android. El único toque que queda es el botón «Instalar» del
 * sistema: Android no permite saltárselo.
 *
 * El APK que se descarga va firmado con la misma clave que el instalado, así
 * que Android solo acepta la actualización si es auténtica.
 */
final class Updater {

    static final String MANIFEST_URL =
            "https://angelmoonblosson-max.github.io/sharia/apk/latest.json";

    private static final long CHECK_EVERY_MS = 6 * 60 * 60 * 1000L;
    private static final long SKIP_MS = 24 * 60 * 60 * 1000L;

    private static final String K_LAST = "upd_last_check";
    private static final String K_SKIP_CODE = "upd_skip_code";
    private static final String K_SKIP_AT = "upd_skip_at";
    private static final String K_DL_ID = "upd_dl_id";
    private static final String K_DL_HASH = "upd_dl_hash";
    private static final String K_DL_CODE = "upd_dl_code";
    private static final String K_READY_ID = "upd_ready_id";

    private final Activity activity;
    private final SharedPreferences prefs;
    private final BroadcastReceiver receiver;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean closed = false;
    private boolean finishing = false;

    Updater(Activity activity) {
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("sharia", Context.MODE_PRIVATE);

        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, 0);
                if (id != 0 && id == prefs.getLong(K_DL_ID, -1)) {
                    finishDownload(id);
                }
            }
        };

        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            // El aviso lo manda el gestor de descargas del sistema, otro proceso:
            // con RECEIVER_NOT_EXPORTED no llegaria nunca.
            activity.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            activity.registerReceiver(receiver, filter);
        }
    }

    private final Runnable pollDownload = new Runnable() {
        @Override
        public void run() {
            if (closed) return;
            long id = prefs.getLong(K_DL_ID, -1);
            if (id == -1) return;
            int status = downloadStatus(id);
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                finishDownload(id);
            } else if (status == DownloadManager.STATUS_FAILED || status == -1) {
                clearDownload();
            } else {
                handler.postDelayed(this, 3_000);
            }
        }
    };

    /** Cada 6 horas como mucho, sin molestar. */
    void check() {
        if (closed) return;
        long last = prefs.getLong(K_LAST, 0);
        if (System.currentTimeMillis() - last < CHECK_EVERY_MS) return;

        new Thread(() -> {
            try {
                JSONObject json = fetchJson(MANIFEST_URL);
                prefs.edit().putLong(K_LAST, System.currentTimeMillis()).apply();
                handleManifest(json);
            } catch (Exception ignored) {
                /* Sin internet o sin manifiesto: se reintenta en la proxima. */
            }
        }, "sharia-update").start();
    }

    /** Al volver de los ajustes de «instalar apps desconocidas». */
    void onResume() {
        if (closed) return;
        long ready = prefs.getLong(K_READY_ID, 0);
        if (ready != 0 && allowedToInstall()) {
            installReady(ready);
            return;
        }
        // Si el aviso del sistema no llego (pasa en algunos Android), se mira
        // el estado de la descarga directamente.
        if (prefs.getLong(K_DL_ID, -1) != -1) watchDownload();
    }

    void close() {
        closed = true;
        handler.removeCallbacks(pollDownload);
        try {
            activity.unregisterReceiver(receiver);
        } catch (Exception ignored) { }
    }

    /* ----------------------------- Comprobación ---------------------------- */

    private void handleManifest(JSONObject json) {
        if (closed) return;
        final long code = json.optLong("versionCode", 0);
        final String name = json.optString("versionName", "");
        final String apk = json.optString("apk", "");
        final String hash = json.optString("sha256", "").toLowerCase();

        if (code <= 0 || name.isEmpty() || hash.length() != 64) return;
        if (!apk.startsWith("https://")) return;
        if (code <= currentVersionCode()) return;

        long skipCode = prefs.getLong(K_SKIP_CODE, 0);
        long skipAt = prefs.getLong(K_SKIP_AT, 0);
        if (skipCode == code && System.currentTimeMillis() - skipAt < SKIP_MS) return;

        if (prefs.getLong(K_READY_ID, 0) != 0) return;
        long pending = prefs.getLong(K_DL_ID, -1);
        if (pending != -1) {
            int status = downloadStatus(pending);
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                activity.runOnUiThread(() -> finishDownload(pending));
                return;
            }
            if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING) {
                watchDownload();
                return;
            }
            // Fallo o descarga perdida: se borra y se vuelve a intentar.
            clearDownload();
        }

        download(apk, name, hash, code);
    }

    private void watchDownload() {
        handler.removeCallbacks(pollDownload);
        handler.post(pollDownload);
    }

    private int downloadStatus(long id) {
        DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) return -1;
        Cursor cursor = null;
        try {
            cursor = dm.query(new DownloadManager.Query().setFilterById(id));
            if (cursor != null && cursor.moveToFirst()) {
                return cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        return -1;
    }

    private void clearDownload() {
        handler.removeCallbacks(pollDownload);
        prefs.edit()
                .remove(K_DL_ID)
                .remove(K_DL_HASH)
                .remove(K_DL_CODE)
                .remove(K_READY_ID)
                .apply();
    }

    private void download(String url, String versionName, String hash, long code) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle("SharIA " + versionName);
            request.setDescription("Descargando la actualización…");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS, "SharIA-" + versionName + ".apk");
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);

            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            long id = dm.enqueue(request);
            prefs.edit()
                    .putLong(K_DL_ID, id)
                    .putString(K_DL_HASH, hash)
                    .putLong(K_DL_CODE, code)
                    .apply();
            watchDownload();
        } catch (Exception error) {
            /* Se reintenta en la próxima comprobación. */
        }
    }

    private void finishDownload(long id) {
        if (closed || finishing) return;
        if (prefs.getLong(K_READY_ID, 0) != 0) return;
        finishing = true;
        try {
            String expected = prefs.getString(K_DL_HASH, "");
            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                clearDownload();
                return;
            }

            Uri uri;
            try {
                uri = dm.getUriForDownloadedFile(id);
            } catch (Exception error) {
                uri = null;
            }
            if (uri == null) {
                clearDownload();
                return;
            }

            // Sin hash no se instala nada: el manifiesto siempre lo trae.
            if (expected.length() != 64 || !expected.equals(sha256(uri))) {
                toast("La descarga no coincide con la firma esperada. Se canceló.");
                try { dm.remove(id); } catch (Exception ignored) { }
                clearDownload();
                return;
            }

            handler.removeCallbacks(pollDownload);
            prefs.edit().putLong(K_READY_ID, id).apply();
            if (!allowedToInstall()) {
                askForPermission(prefs.getLong(K_DL_CODE, 0));
                return;
            }
            installReady(id);
        } finally {
            finishing = false;
        }
    }

    private void installReady(long id) {
        try {
            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            Uri uri = dm.getUriForDownloadedFile(id);
            if (uri == null) {
                prefs.edit().remove(K_READY_ID).apply();
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            prefs.edit()
                    .remove(K_READY_ID)
                    .remove(K_DL_ID)
                    .remove(K_DL_HASH)
                    .remove(K_DL_CODE)
                    .apply();
        } catch (Exception error) {
            toast("No pude abrir el instalador. Revisa el permiso de instalar apps.");
        }
    }

    /* ------------------------------- Permisos ------------------------------ */

    private boolean allowedToInstall() {
        if (Build.VERSION.SDK_INT < 26) return true;
        try {
            return activity.getPackageManager().canRequestPackageInstalls();
        } catch (Exception error) {
            return true;
        }
    }

    private void askForPermission(final long code) {
        new AlertDialog.Builder(activity)
                .setTitle("Permiso para actualizar")
                .setMessage("Android necesita que permitas instalar apps desde SharIA. " +
                        "Actívalo en Ajustes y la actualización continuará sola.")
                .setPositiveButton("Abrir Ajustes", (dialog, which) -> {
                    try {
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + activity.getPackageName()));
                        activity.startActivity(intent);
                    } catch (Exception error) {
                        toast("Busca «Instalar apps desconocidas» en los Ajustes de Android.");
                    }
                })
                .setNegativeButton("Ahora no", (dialog, which) -> {
                    prefs.edit()
                            .putLong(K_SKIP_CODE, code)
                            .putLong(K_SKIP_AT, System.currentTimeMillis())
                            .apply();
                    clearDownload();
                })
                .show();
    }

    /* ------------------------------- Utilidades ---------------------------- */

    private long currentVersionCode() {
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                return activity.getPackageManager()
                        .getPackageInfo(activity.getPackageName(), 0).getLongVersionCode();
            }
            return activity.getPackageManager()
                    .getPackageInfo(activity.getPackageName(), 0).versionCode;
        } catch (Exception error) {
            return 0;
        }
    }

    private String sha256(Uri uri) {
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
            if (in == null) return "";
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) digest.update(buffer, 0, read);
            StringBuilder hex = new StringBuilder();
            for (byte value : digest.digest()) hex.append(String.format("%02x", value));
            return hex.toString();
        } catch (Exception error) {
            return "";
        }
    }

    private static JSONObject fetchJson(String address) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(
                address + "?t=" + System.currentTimeMillis()).openConnection();
        connection.setConnectTimeout(8_000);
        connection.setReadTimeout(8_000);
        connection.setRequestProperty("Cache-Control", "no-cache");
        connection.setRequestProperty("User-Agent", "SharIA-Android");
        try {
            if (connection.getResponseCode() != 200) throw new Exception("HTTP " + connection.getResponseCode());
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                int read;
                int total = 0;
                while ((read = in.read(buffer)) > 0) {
                    total += read;
                    if (total > 64 * 1024) throw new Exception("Manifiesto demasiado grande");
                    out.write(buffer, 0, read);
                }
                return new JSONObject(out.toString("UTF-8"));
            }
        } finally {
            connection.disconnect();
        }
    }

    private void toast(String message) {
        activity.runOnUiThread(() ->
                Toast.makeText(activity, message, Toast.LENGTH_LONG).show());
    }
}
