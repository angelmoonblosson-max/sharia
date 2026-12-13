package com.sharia.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Envoltorio nativo de SharIA para Android.
 *
 * No es un navegador genérico: abre directamente la SharIA de tu PC en pantalla
 * completa, guarda la dirección y la clave local, y permite cambiarlas desde la
 * propia app. La IA sigue corriendo en el PC; esto es la ventana del celular.
 *
 * La app guarda solo la dirección base del PC (por ejemplo
 * http://192.168.1.7:8787). El enlace del QR trae un token de un solo uso: se
 * usa la primera vez para conectar y, a partir de ahí, siempre se abre la raíz,
 * para que la segunda vez (y las siguientes) no caiga en un enlace caducado.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "sharia";
    private static final String PREF_URL = "base_url";
    private static final String PREF_KEY = "api_key";
    private static final int REQ_FILE = 1001;
    private static final int BG = 0xFF070707;

    private WebView web;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> fileCallback;
    private boolean triedKeyInjection = false;
    private boolean pageFailed = false;

    private FrameLayout root;
    private LinearLayout loadingView;
    private LinearLayout errorView;
    private TextView errorDetail;
    private TextView errorAddress;
    private Updater updater;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable loadTimeout = new Runnable() {
        @Override
        public void run() {
            if (loadingView.getVisibility() != View.VISIBLE) return;
            loadingView.setVisibility(View.GONE);
            pageFailed = true;
            showError(WebViewClient.ERROR_TIMEOUT);
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);

        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loadingView = buildLoadingView();
        root.addView(loadingView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        errorView = buildErrorView();
        errorView.setVisibility(View.GONE);
        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " SharIAApp/" + versionName());

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "ShariaApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                pageFailed = false;
                hideError();
                loadingView.setVisibility(View.VISIBLE);
                mainHandler.removeCallbacks(loadTimeout);
                mainHandler.postDelayed(loadTimeout, 20_000);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                mainHandler.removeCallbacks(loadTimeout);
                loadingView.setVisibility(View.GONE);
                if (pageFailed) return;
                injectKeyOnce();
                injectDownloadBridge();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request == null || !request.isForMainFrame()) return;
                pageFailed = true;
                mainHandler.removeCallbacks(loadTimeout);
                loadingView.setVisibility(View.GONE);
                showError(error != null ? error.getErrorCode() : 0);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, REQ_FILE);
                    return true;
                } catch (Exception error) {
                    fileCallback = null;
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean needsAudio = false;
                    boolean needsVideo = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needsAudio = true;
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needsVideo = true;
                    }
                    if (needsAudio && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                            != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 2001);
                    }
                    if (needsVideo && checkSelfPermission(android.Manifest.permission.CAMERA)
                            != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{android.Manifest.permission.CAMERA}, 2002);
                    }
                    request.grant(request.getResources());
                });
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                if (url == null || url.startsWith("blob:")) {
                    Toast.makeText(MainActivity.this,
                            "Esta descarga hay que hacerla desde el navegador.",
                            Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    request.setMimeType(mimeType);
                    request.addRequestHeader("User-Agent", userAgent);
                    String cookie = CookieManager.getInstance().getCookie(url);
                    if (cookie != null) request.addRequestHeader("Cookie", cookie);
                    request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    request.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS, name);
                    DownloadManager manager =
                            (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    manager.enqueue(request);
                    Toast.makeText(MainActivity.this, "Descargando " + name, Toast.LENGTH_SHORT).show();
                } catch (Exception error) {
                    Toast.makeText(MainActivity.this, "No pude descargar el archivo.",
                            Toast.LENGTH_LONG).show();
                }
            }
        });

        String saved = prefs.getString(PREF_URL, "");
        if (saved == null || saved.isEmpty()) {
            loadingView.setVisibility(View.GONE);
            showSetupDialog(true);
        } else {
            load(appUrl(saved));
        }

        // Actualizaciones: comprueba, descarga y abre el instalador solo.
        updater = new Updater(this);
        updater.check();
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception error) {
            return "1.7.1";
        }
    }

    /* ------------------------------ Pantallas ------------------------------- */

    private LinearLayout buildLoadingView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(BG);

        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminate(true);
        box.addView(spinner);

        TextView text = new TextView(this);
        text.setText("Conectando con tu PC…");
        text.setTextColor(0xFFB4B4B4);
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        text.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(14);
        box.addView(text, params);
        return box;
    }

    private LinearLayout buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(BG);
        int pad = dp(26);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("No pude conectar con tu PC");
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        errorDetail = new TextView(this);
        errorDetail.setTextColor(0xFFAAAAAA);
        errorDetail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        errorDetail.setGravity(Gravity.CENTER);
        errorDetail.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        detailParams.topMargin = dp(12);
        box.addView(errorDetail, detailParams);

        errorAddress = new TextView(this);
        errorAddress.setTextColor(0xFF777777);
        errorAddress.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        errorAddress.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams addressParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        addressParams.topMargin = dp(10);
        box.addView(errorAddress, addressParams);

        Button retry = new Button(this);
        retry.setText("Reintentar");
        retry.setOnClickListener(v -> {
            String saved = prefs.getString(PREF_URL, "");
            if (saved == null || saved.isEmpty()) {
                showSetupDialog(true);
                return;
            }
            hideError();
            loadingView.setVisibility(View.VISIBLE);
            load(appUrl(saved));
        });
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.topMargin = dp(22);
        box.addView(retry, retryParams);

        Button change = new Button(this);
        change.setText("Cambiar dirección");
        change.setOnClickListener(v -> showSetupDialog(false));
        box.addView(change);

        return box;
    }

    private void showError(int code) {
        String saved = prefs.getString(PREF_URL, "");
        errorAddress.setText(originOf(saved));

        String detail;
        switch (code) {
            case WebViewClient.ERROR_HOST_LOOKUP:
                detail = "No encuentro ese nombre en la red. Si usaste un enlace con " +
                        "«sslip.io», prueba con la dirección IP (192.168.x.x).";
                break;
            case WebViewClient.ERROR_CONNECT:
            case WebViewClient.ERROR_TIMEOUT:
                detail = "El PC no responde. Comprueba que SharIA siga abierta, que el " +
                        "celular esté en la misma Wi-Fi y que la dirección sea la correcta.";
                break;
            case WebViewClient.ERROR_UNSUPPORTED_SCHEME:
                detail = "Esa dirección no es válida. Empieza por http:// y usa el puerto 8787.";
                break;
            default:
                detail = "Revisa la dirección y la conexión Wi-Fi. También puedes pulsar " +
                        "«Reintentar».";
                break;
        }
        errorDetail.setText(detail);
        errorView.setVisibility(View.VISIBLE);
    }

    private void hideError() {
        if (errorView != null) errorView.setVisibility(View.GONE);
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    /* ------------------------------ Navegación ------------------------------ */

    private boolean handleUrl(String url) {
        if (url == null) return false;
        if (url.startsWith("http://") || url.startsWith("https://")) {
            String saved = prefs.getString(PREF_URL, "");
            if (saved.isEmpty() || sameHost(saved, url)) {
                web.loadUrl(url);
            } else {
                openExternally(url);
            }
            return true;
        }
        if (url.startsWith("intent:")) {
            try {
                startActivity(Intent.parseUri(url, Intent.URI_INTENT_SCHEME));
            } catch (Exception ignored) {
                openExternally(url);
            }
            return true;
        }
        if (url.startsWith("mailto:") || url.startsWith("tel:") || url.startsWith("sms:")) {
            openExternally(url);
            return true;
        }
        return false;
    }

    private void openExternally(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            Toast.makeText(this, "No hay ninguna app para abrir ese enlace.",
                    Toast.LENGTH_SHORT).show();
        }
    }

    private boolean sameHost(String a, String b) {
        try {
            return Uri.parse(a).getHost().equalsIgnoreCase(Uri.parse(b).getHost());
        } catch (Exception error) {
            return false;
        }
    }

    private void load(String url) {
        triedKeyInjection = false;
        pageFailed = false;
        loadingView.setVisibility(View.VISIBLE);
        web.loadUrl(url);
    }

    /** Dirección base del PC, siempre la raíz: evita abrir un enlace ya caducado. */
    private String appUrl(String origin) {
        String value = origin == null ? "" : origin.trim();
        if (value.isEmpty()) return "";
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        return value + "/";
    }

    private String originOf(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) return "";
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        Uri uri = Uri.parse(value);
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || host.isEmpty()) return "";
        int port = uri.getPort();
        return scheme + "://" + host + (port > 0 ? ":" + port : "");
    }

    /* --------------------------- Dirección y clave -------------------------- */

    private void showSetupDialog(boolean firstRun) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);

        TextView hint = new TextView(this);
        hint.setText("Escribe la dirección que muestra SharIA en el PC, por ejemplo:\n" +
                "http://192.168.1.7:8787\n\n" +
                "Puedes pegar el enlace del QR una vez: la app recuerda el PC y las " +
                "próximas veces abre sola. El celular y el PC deben estar en la misma " +
                "Wi-Fi, o conectados por Tailscale.");
        hint.setTextColor(0xFFAAAAAA);
        hint.setTextSize(13);
        box.addView(hint);

        EditText urlField = new EditText(this);
        urlField.setHint("http://192.168.1.7:8787");
        urlField.setText(originOf(prefs.getString(PREF_URL, "")));
        urlField.setSingleLine(true);
        box.addView(urlField);

        EditText keyField = new EditText(this);
        keyField.setHint("Clave local (opcional)");
        keyField.setText(prefs.getString(PREF_KEY, ""));
        keyField.setSingleLine(true);
        box.addView(keyField);

        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle(firstRun ? "Conectar con tu SharIA" : "Cambiar conexión")
                .setView(box)
                .setCancelable(!firstRun)
                .setPositiveButton("Guardar", null)
                .setNegativeButton(firstRun ? "Salir" : "Cancelar", (dialog, which) -> {
                    if (firstRun) finish();
                });
        if (!firstRun) {
            builder.setNeutralButton("Borrar clave", (dialog, which) -> {
                prefs.edit().remove(PREF_KEY).apply();
                Toast.makeText(MainActivity.this, "Clave borrada", Toast.LENGTH_SHORT).show();
            });
        }

        AlertDialog dialog = builder.create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String typed = urlField.getText().toString().trim();
            String origin = originOf(typed);
            if (origin.isEmpty()) {
                Toast.makeText(MainActivity.this, "Escribe la dirección de tu PC.",
                        Toast.LENGTH_LONG).show();
                return;
            }
            String key = keyField.getText().toString().trim();
            prefs.edit().putString(PREF_URL, origin).putString(PREF_KEY, key).apply();
            dialog.dismiss();
            hideError();

            // Si pegaron el enlace del QR, se usa una vez para conectar; si no, la raíz.
            String full = typed.isEmpty() ? appUrl(origin) : typed;
            if (!full.startsWith("http://") && !full.startsWith("https://")) {
                full = "http://" + full;
            }
            load(full);
        });
    }

    private void injectKeyOnce() {
        if (triedKeyInjection) return;
        triedKeyInjection = true;
        final String key = prefs.getString(PREF_KEY, "");
        if (key == null || key.isEmpty()) return;
        String js = "(function(){try{var had=!!localStorage.getItem('mi-api-key');" +
                "localStorage.setItem('mi-api-key'," + quote(key) + ");" +
                "return had?'ok':'set';}catch(e){return 'error';}})()";
        web.evaluateJavascript(js, value -> {
            if (value != null && value.contains("set")) {
                web.reload();
            }
        });
    }

    /** Descargas generadas en el propio navegador (chats en JSON, imágenes...). */
    private void injectDownloadBridge() {
        String js = "(function(){if(window.__shariaBlobHooked)return;" +
                "window.__shariaBlobHooked=true;var blobs={};var origCreate=URL.createObjectURL;" +
                "URL.createObjectURL=function(b){var u=origCreate.call(URL,b);try{if(b instanceof Blob)blobs[u]=b;}catch(e){}return u;};" +
                "var origClick=HTMLAnchorElement.prototype.click;" +
                "HTMLAnchorElement.prototype.click=function(){" +
                "try{var href=this.getAttribute('href')||'';" +
                "if(href.indexOf('blob:')===0&&blobs[href]&&window.ShariaApp){" +
                "var blob=blobs[href];var name=this.getAttribute('download')||'sharia';" +
                "var reader=new FileReader();" +
                "reader.onloadend=function(){var data=String(reader.result||'');" +
                "var comma=data.indexOf(',');" +
                "window.ShariaApp.saveBase64(name,blob.type||'application/octet-stream',data.slice(comma+1));};" +
                "reader.readAsDataURL(blob);return;}}catch(e){}" +
                "return origClick.apply(this,arguments);};})()";
        web.evaluateJavascript(js, null);
    }

    private class Bridge {
        @JavascriptInterface
        public void saveBase64(String name, String mime, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String safe = name == null || name.trim().isEmpty() ? "sharia" :
                        name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = getContentResolver()
                            .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                            if (out != null) out.write(bytes);
                        }
                        values.clear();
                        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                        getContentResolver().update(uri, values, null, null);
                        toast("Guardado en Descargas: " + safe);
                        return;
                    }
                }
                File dir = new File(getExternalFilesDir(null), "descargas");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("sin carpeta");
                File file = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(bytes);
                }
                toast("Guardado en " + file.getAbsolutePath());
            } catch (Exception error) {
                toast("No pude guardar el archivo.");
            }
        }
    }

    private void toast(String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    private static String quote(String value) {
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    /* ------------------------------- Sistema -------------------------------- */

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (errorView.getVisibility() == View.VISIBLE) {
                showSetupDialog(false);
                return true;
            }
            if (web.canGoBack()) {
                web.goBack();
                return true;
            }
            showSetupDialog(false);
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (fileCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                fileCallback.onReceiveValue(results);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onPause() {
        web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (updater != null) updater.onResume();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacks(loadTimeout);
        if (updater != null) {
            updater.close();
        }
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }
}
