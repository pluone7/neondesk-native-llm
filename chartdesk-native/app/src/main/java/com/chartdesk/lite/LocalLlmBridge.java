package com.chartdesk.lite;

import android.content.Context;
import android.content.SharedPreferences;
import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.os.Environment;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LocalLlmBridge {
    private static final String PREFS = "chartdesk_llm";
    private static final String KEY_LAST_MODEL = "last_model_path";
    private static volatile LocalLlmBridge INSTANCE;
    private static boolean libLoaded = false;
    private static String libError = "";

    static {
        try {
            System.loadLibrary("chartdesk_llama");
            libLoaded = true;
        } catch (Throwable t) {
            libLoaded = false;
            libError = t.getMessage() != null ? t.getMessage() : t.toString();
        }
    }

    private static native boolean nativeLoad(String path);
    private static native void nativeUnload();
    private static native boolean nativeIsLoaded();
    private static native String nativeComplete(String systemPrompt, String userPrompt, int maxTokens, int nThreads);

    private final Context appCtx;
    private final ExecutorService llmExec = Executors.newSingleThreadExecutor();
    private final ExecutorService ioExec = Executors.newSingleThreadExecutor();
    private volatile WebView webView;
    private volatile Activity activity;
    private volatile boolean loading = false;
    private volatile boolean busy = false;
    private volatile String currentPath = "";
    private volatile String currentName = "";
    private volatile long currentSizeMb = 0;
    private volatile String lastError = "";

    private LocalLlmBridge(Context ctx) {
        this.appCtx = ctx.getApplicationContext();
    }

    public static LocalLlmBridge get(Context ctx) {
        if (INSTANCE == null) {
            synchronized (LocalLlmBridge.class) {
                if (INSTANCE == null) {
                    INSTANCE = new LocalLlmBridge(ctx);
                }
            }
        }
        return INSTANCE;
    }

    /* The one call the app shell makes (from MainActivity.onCreate): never throws, so a missing model or library cannot stop ChartDesk from starting. */
    public static void install(Activity act, WebView wv) {
        try {
            LocalLlmBridge b = get(act);
            wv.addJavascriptInterface(b, "ChartLLM");
            b.activity = act;
            b.attach(wv);
        } catch (Throwable ignored) { /* ChartDesk runs without the in-app model */ }
    }

    public void attach(WebView wv) {
        this.webView = wv;
        // Auto-reload last used GGUF model on startup if not yet resident
        if (libLoaded && !nativeIsLoaded() && !loading) {
            SharedPreferences sp = appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String saved = sp.getString(KEY_LAST_MODEL, "");
            if (saved != null && !saved.isEmpty() && new File(saved).exists()) {
                loadModel(saved);
            }
        }
    }

    private File modelsDir() {
        File d = new File(appCtx.getFilesDir(), "models");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private void evalJs(final String js) {
        final WebView wv = this.webView;
        if (wv == null) return;
        wv.post(new Runnable() {
            @Override public void run() {
                try { wv.evaluateJavascript(js, null); } catch (Throwable ignored) {}
            }
        });
    }

    private void postProgress(int pct, String msg) {
        evalJs("window.onChartLlmProgress&&onChartLlmProgress(" + pct + "," + JSONObject.quote(msg) + ")");
    }

    @JavascriptInterface
    public boolean isNative() {
        return libLoaded;
    }

    @JavascriptInterface
    public String status() {
        try {
            JSONObject o = new JSONObject();
            o.put("ready", libLoaded && nativeIsLoaded());
            o.put("loading", loading);
            o.put("busy", busy);
            o.put("modelName", currentName);
            o.put("modelSizeMb", currentSizeMb);
            o.put("path", currentPath);
            o.put("error", !libLoaded ? ("Native lib error: " + libError) : lastError);
            return o.toString();
        } catch (Throwable t) {
            return "{\"ready\":false,\"error\":\"status error\"}";
        }
    }

    @JavascriptInterface
    public String listModels() {
        JSONArray arr = new JSONArray();
        List<File> dirs = new ArrayList<>();
        dirs.add(modelsDir());
        try {
            File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (dl != null && dl.exists() && dl.canRead()) dirs.add(dl);
        } catch (Throwable ignored) {}
        for (File d : dirs) {
            File[] fs = d.listFiles();
            if (fs == null) continue;
            for (File f : fs) {
                if (f.isFile() && f.getName().toLowerCase().endsWith(".gguf") && f.length() > 10_000_000L) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("name", f.getName());
                        o.put("path", f.getAbsolutePath());
                        o.put("sizeMb", Math.round(f.length() / (1024.0 * 1024.0)));
                        arr.put(o);
                    } catch (Throwable ignored) {}
                }
            }
        }
        return arr.toString();
    }

    /* Pick any .gguf from the phone's storage: a headless fragment hosts the system file picker, so the hand-built shell needs no result hook. */
    @JavascriptInterface
    public void pickModel() {
        final Activity act = this.activity;
        if (act == null) { postProgress(-1, "No window to open the file picker from"); return; }
        act.runOnUiThread(new Runnable() {
            @Override public void run() {
                try { act.getFragmentManager().beginTransaction().add(new PickFrag(), "cdgguf").commitAllowingStateLoss(); }
                catch (Throwable t) { postProgress(-1, "Could not open the file picker: " + t.getMessage()); }
            }
        });
    }

    public static class PickFrag extends android.app.Fragment {
        @Override public void onCreate(Bundle b) {
            super.onCreate(b);
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            try { startActivityForResult(i, 7391); } catch (Throwable t) { done(); }
        }
        private void done() { try { getFragmentManager().beginTransaction().remove(this).commitAllowingStateLoss(); } catch (Throwable ignored) {} }
        @Override public void onActivityResult(int rq, int rs, Intent d) {
            done();
            if (rq != 7391 || rs != Activity.RESULT_OK || d == null || d.getData() == null || INSTANCE == null) return;
            Uri u = d.getData(); String name = null;
            try (Cursor c = getActivity().getContentResolver().query(u, null, null, null, null)) {
                if (c != null && c.moveToFirst()) { int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ix >= 0) name = c.getString(ix); }
            } catch (Throwable ignored) {}
            INSTANCE.importFromUri(u, name);
        }
    }

    public void importFromUri(final Uri uri, final String displayName) {
        ioExec.execute(new Runnable() {
            @Override public void run() {
                String safeName = (displayName != null && displayName.toLowerCase().endsWith(".gguf"))
                        ? displayName.replaceAll("[^A-Za-z0-9._-]", "_")
                        : ("model_" + System.currentTimeMillis() + ".gguf");
                File out = new File(modelsDir(), safeName);
                postProgress(5, "Copying " + safeName + " into ChartDesk storage…");
                try (InputStream is = appCtx.getContentResolver().openInputStream(uri);
                     FileOutputStream fos = new FileOutputStream(out)) {
                    if (is == null) throw new Exception("Cannot open file");
                    byte[] buf = new byte[262144];
                    long total = 0;
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                        total += n;
                        if ((total % (32L * 1024 * 1024)) < 262144) {
                            postProgress(-1, "Copied " + Math.round(total / (1024.0 * 1024.0)) + " MB…");
                        }
                    }
                    fos.flush();
                    postProgress(100, "Imported " + safeName + " (" + Math.round(total / (1024.0 * 1024.0)) + " MB). Loading…");
                    loadModel(out.getAbsolutePath());
                } catch (Throwable t) {
                    lastError = "Import failed: " + t.getMessage();
                    postProgress(-1, lastError);
                }
            }
        });
    }

    @JavascriptInterface
    public void downloadModel(final String urlStr, final String fileName) {
        ioExec.execute(new Runnable() {
            @Override public void run() {
                String safe = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                File tmp = new File(modelsDir(), safe + ".part");
                File dest = new File(modelsDir(), safe);
                postProgress(0, "Connecting…");
                HttpURLConnection conn = null;
                try {
                    String cur = urlStr;
                    for (int redir = 0; redir < 6; redir++) {
                        conn = (HttpURLConnection) new URL(cur).openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(60000);
                        int code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            cur = new URL(new URL(cur), loc).toString();
                            continue;
                        }
                        if (code != 200) throw new Exception("HTTP " + code);
                        break;
                    }
                    long total = conn.getContentLengthLong();
                    long got = 0;
                    int lastPct = -1;
                    try (InputStream is = conn.getInputStream();
                         FileOutputStream fos = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[262144];
                        int n;
                        while ((n = is.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            got += n;
                            int pct = total > 0 ? (int) ((got * 100L) / total) : -1;
                            if (pct != lastPct && (pct < 0 || pct % 2 == 0)) {
                                lastPct = pct;
                                postProgress(pct, "Downloading " + safe + " (" + Math.round(got / (1024.0 * 1024.0)) + " MB)…");
                            }
                        }
                        fos.flush();
                    }
                    if (dest.exists()) dest.delete();
                    if (!tmp.renameTo(dest)) throw new Exception("Rename failed");
                    postProgress(100, "Downloaded " + safe + ". Loading into RAM…");
                    loadModel(dest.getAbsolutePath());
                } catch (Throwable t) {
                    if (tmp.exists()) tmp.delete();
                    lastError = "Download failed: " + t.getMessage();
                    postProgress(-1, lastError);
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        });
    }

    @JavascriptInterface
    public void loadModel(final String path) {
        if (!libLoaded) {
            lastError = "Native library failed to load: " + libError;
            postProgress(-1, lastError);
            return;
        }
        llmExec.execute(new Runnable() {
            @Override public void run() {
                File f = new File(path);
                if (!f.exists()) {
                    lastError = "File not found: " + path;
                    postProgress(-1, lastError);
                    return;
                }
                loading = true;
                lastError = "";
                postProgress(-1, "Loading " + f.getName() + " into native RAM…");
                boolean ok = nativeLoad(f.getAbsolutePath());
                loading = false;
                if (ok) {
                    currentPath = f.getAbsolutePath();
                    currentName = f.getName();
                    currentSizeMb = Math.round(f.length() / (1024.0 * 1024.0));
                    appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                            .edit().putString(KEY_LAST_MODEL, currentPath).apply();
                    postProgress(100, "READY · " + currentName + " (" + currentSizeMb + " MB)");
                } else {
                    currentPath = "";
                    currentName = "";
                    currentSizeMb = 0;
                    lastError = "llama.cpp failed to load " + f.getName() + " (check RAM / GGUF format)";
                    postProgress(-1, lastError);
                }
            }
        });
    }

    @JavascriptInterface
    public void unloadModel() {
        llmExec.execute(new Runnable() {
            @Override public void run() {
                if (libLoaded) nativeUnload();
                currentPath = "";
                currentName = "";
                currentSizeMb = 0;
                appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_LAST_MODEL).apply();
                postProgress(-1, "Model unloaded");
            }
        });
    }

    /* Delete a downloaded or copied .gguf. Returns "ok" or a short reason. Only .gguf files in the models folder or Downloads are touched. */
    @JavascriptInterface
    public String deleteModel(final String path) {
        try {
            if (path == null) return "no file";
            File f = new File(path).getCanonicalFile();
            if (!f.getName().toLowerCase().endsWith(".gguf")) return "not a .gguf file";
            boolean allowed = false;
            File md = modelsDir().getCanonicalFile();
            if (f.getParentFile() != null && f.getParentFile().equals(md)) allowed = true;
            try {
                File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dl != null && f.getParentFile() != null && f.getParentFile().equals(dl.getCanonicalFile())) allowed = true;
            } catch (Throwable ignored) {}
            if (!allowed) return "outside the model folders";
            if (f.getAbsolutePath().equals(currentPath)) {
                if (libLoaded) nativeUnload();
                currentPath = "";
                currentName = "";
                currentSizeMb = 0;
            }
            SharedPreferences sp = appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (f.getAbsolutePath().equals(sp.getString(KEY_LAST_MODEL, ""))) sp.edit().remove(KEY_LAST_MODEL).apply();
            if (!f.exists()) return "already gone";
            if (f.delete()) return "ok";
            return "the phone would not delete it (delete it from Files)";
        } catch (Throwable t) {
            return "failed: " + t.getMessage();
        }
    }

    @JavascriptInterface
    public void completeAsync(final String reqId, final String sysPrompt, final String userPrompt, final int maxTokens) {
        llmExec.execute(new Runnable() {
            @Override public void run() {
                long t0 = System.currentTimeMillis();
                if (!libLoaded || !nativeIsLoaded()) {
                    evalJs("window.onChartLlmDone&&onChartLlmDone(" + JSONObject.quote(reqId) + ",false,'no model loaded',0)");
                    return;
                }
                busy = true;
                try {
                    int cores = Runtime.getRuntime().availableProcessors();
                    int threads = Math.max(2, Math.min(6, cores / 2));
                    String out = nativeComplete(sysPrompt, userPrompt, maxTokens > 0 ? maxTokens : 140, threads);
                    long elapsed = System.currentTimeMillis() - t0;
                    if (out != null && out.startsWith("ERR:")) {
                        evalJs("window.onChartLlmDone&&onChartLlmDone(" + JSONObject.quote(reqId) + ",false," + JSONObject.quote(out.substring(4)) + "," + elapsed + ")");
                    } else {
                        evalJs("window.onChartLlmDone&&onChartLlmDone(" + JSONObject.quote(reqId) + ",true," + JSONObject.quote(out != null ? out : "") + "," + elapsed + ")");
                    }
                } catch (Throwable t) {
                    long elapsed = System.currentTimeMillis() - t0;
                    evalJs("window.onChartLlmDone&&onChartLlmDone(" + JSONObject.quote(reqId) + ",false," + JSONObject.quote(String.valueOf(t.getMessage())) + "," + elapsed + ")");
                } finally {
                    busy = false;
                }
            }
        });
    }
}
