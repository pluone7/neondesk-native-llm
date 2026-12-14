package com.neondesk.lite;

import android.util.Base64;
import android.webkit.JsPromptResult;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

public class Chrome extends WebChromeClient {
    private final MainActivity act;
    private File tmpExport;

    public Chrome(MainActivity act) {
        this.act = act;
    }

    public File getTmpExport() {
        return tmpExport;
    }

    @Override
    public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
        if (message == null) {
            result.confirm("");
            return true;
        }
        try {
            if ("cdstart".equals(message)) {
                if (tmpExport != null && tmpExport.exists()) tmpExport.delete();
                tmpExport = File.createTempFile("nd_exp_", ".tmp", act.getCacheDir());
                result.confirm("ok");
                return true;
            }
            if ("cdchunk".equals(message)) {
                if (tmpExport != null && defaultValue != null) {
                    try (FileOutputStream fos = new FileOutputStream(tmpExport, true)) {
                        fos.write(defaultValue.getBytes(StandardCharsets.UTF_8));
                    }
                }
                result.confirm("ok");
                return true;
            }
            if ("cdchunkb".equals(message)) {
                if (tmpExport != null && defaultValue != null) {
                    byte[] raw = Base64.decode(defaultValue, Base64.DEFAULT);
                    try (FileOutputStream fos = new FileOutputStream(tmpExport, true)) {
                        fos.write(raw);
                    }
                }
                result.confirm("ok");
                return true;
            }
            if (message.startsWith("cdsave:")) {
                String name = message.substring(7);
                if (name.isEmpty()) name = "export.csv";
                act.openSavePicker(name);
                result.confirm("ok");
                return true;
            }
            if ("cdopen".equals(message)) {
                act.openBackupPicker();
                result.confirm("ok");
                return true;
            }
            if ("cdproxy".equals(message)) {
                new Thread(new ProxyCall(view, defaultValue != null ? defaultValue : "")).start();
                result.confirm("ok");
                return true;
            }
            if (message.startsWith("cdlive:")) {
                LiveService.updateNotification(act, message.substring(7), defaultValue != null ? defaultValue : "");
                result.confirm("ok");
                return true;
            }
            // Standard alert / mood change notification
            LiveService.postAlert(act, message, defaultValue != null ? defaultValue : "");
            result.confirm("ok");
            return true;
        } catch (Throwable t) {
            result.confirm("");
            return true;
        }
    }
}
