package com.neondesk.lite;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.WebSettings;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final int REQ_SAVE = 101;
    private static final int REQ_OPEN_BACKUP = 102;
    private static final int REQ_PICK_GGUF = 103;

    private WebView web;
    private Chrome chrome;
    private LocalLlmBridge llmBridge;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Start foreground LiveService immediately so NeonDesk + In-App LLM stay alive in background
        Intent svc = new Intent(this, LiveService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(svc);
        else startService(svc);

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        if (Build.VERSION.SDK_INT >= 26) {
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        chrome = new Chrome(this);
        web.setWebChromeClient(chrome);

        llmBridge = LocalLlmBridge.get(this);
        llmBridge.attach(this, web);
        web.addJavascriptInterface(llmBridge, "NeonLLM");

        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);   // keep running in background instead of destroying activity
    }

    public void openSavePicker(String fileName) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        String mime = fileName.endsWith(".json") ? "application/json"
                : fileName.endsWith(".zip") ? "application/zip" : "text/csv";
        i.setType(mime);
        i.putExtra(Intent.EXTRA_TITLE, fileName);
        startActivityForResult(i, REQ_SAVE);
    }

    public void openBackupPicker() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        startActivityForResult(i, REQ_OPEN_BACKUP);
    }

    public void openGgufPicker() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        startActivityForResult(i, REQ_PICK_GGUF);
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Throwable ignored) {}
        return null;
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_SAVE) {
            boolean ok = false;
            File tmp = chrome.getTmpExport();
            if (res == RESULT_OK && data != null && data.getData() != null && tmp != null && tmp.exists()) {
                try (InputStream is = new FileInputStream(tmp);
                     OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = is.read(buf)) != -1) os.write(buf, 0, n);
                    os.flush();
                    ok = true;
                } catch (Throwable ignored) {}
            }
            if (tmp != null && tmp.exists()) tmp.delete();
            final String js = ok ? "window.cdSaved&&cdSaved(true)" : "window.cdSaved&&cdSaved(false)";
            web.post(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
        } else if (req == REQ_OPEN_BACKUP) {
            if (res == RESULT_OK && data != null && data.getData() != null) {
                try (InputStream is = getContentResolver().openInputStream(data.getData())) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = is.read(buf)) != -1) baos.write(buf, 0, n);
                    final String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                    web.post(new Runnable() { @Override public void run() { web.evaluateJavascript("window.cdOpened&&cdOpened('" + b64 + "')", null); } });
                    return;
                } catch (Throwable ignored) {}
            }
            web.post(new Runnable() { @Override public void run() { web.evaluateJavascript("window.cdOpened&&cdOpened(null)", null); } });
        } else if (req == REQ_PICK_GGUF) {
            if (res == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                llmBridge.importFromUri(uri, queryDisplayName(uri));
            }
        }
    }
}
