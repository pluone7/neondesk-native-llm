package com.neondesk.lite;

import android.util.Base64;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

public class ProxyCall implements Runnable {
    private final WebView web;
    private final String payload;

    public ProxyCall(WebView web, String payload) {
        this.web = web;
        this.payload = payload;
    }

    private void reply(final String id, final int status, final byte[] data) {
        final String b64 = Base64.encodeToString(data != null ? data : new byte[0], Base64.NO_WRAP);
        web.post(new Runnable() {
            @Override public void run() {
                try {
                    web.evaluateJavascript("window.cdProxyDone&&cdProxyDone('" + id + "'," + status + ",'" + b64 + "')", null);
                } catch (Throwable ignored) {}
            }
        });
    }

    @Override
    public void run() {
        String[] p = payload.split("\u0001", -1);
        if (p.length < 6) return;
        String id = p[0], proxyHost = p[1], connReq = p[3], targetHost = p[4], rawReq = p[5];
        int proxyPort = 8080;
        try { proxyPort = Integer.parseInt(p[2]); } catch (Throwable ignored) {}

        Socket sock = null;
        SSLSocket ssl = null;
        try {
            sock = new Socket();
            sock.connect(new InetSocketAddress(proxyHost, proxyPort), 15000);
            sock.setSoTimeout(60000);
            OutputStream os = sock.getOutputStream();
            os.write(connReq.getBytes(StandardCharsets.UTF_8));
            os.flush();

            // Read CONNECT response headers up to \r\n\r\n
            InputStream is = sock.getInputStream();
            ByteArrayOutputStream hb = new ByteArrayOutputStream();
            int b, state = 0;
            while ((b = is.read()) != -1) {
                hb.write(b);
                if (state == 0 && b == '\r') state = 1;
                else if (state == 1 && b == '\n') state = 2;
                else if (state == 2 && b == '\r') state = 3;
                else if (state == 3 && b == '\n') break;
                else state = 0;
                if (hb.size() > 16384) break;
            }
            String connResp = new String(hb.toByteArray(), StandardCharsets.ISO_8859_1);
            if (!connResp.matches("(?s)HTTP/1\\.[01] 200.*")) {
                reply(id, -2, connResp.getBytes(StandardCharsets.UTF_8));
                return;
            }

            SSLSocketFactory sf = (SSLSocketFactory) SSLSocketFactory.getDefault();
            ssl = (SSLSocket) sf.createSocket(sock, targetHost, 443, true);
            ssl.setSoTimeout(60000);
            ssl.startHandshake();
            HostnameVerifier hv = HttpsURLConnection.getDefaultHostnameVerifier();
            SSLSession sess = ssl.getSession();
            if (!hv.verify(targetHost, sess)) {
                reply(id, -3, targetHost.getBytes(StandardCharsets.UTF_8));
                return;
            }

            OutputStream sos = ssl.getOutputStream();
            sos.write(rawReq.getBytes(StandardCharsets.UTF_8));
            sos.flush();

            InputStream sis = ssl.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = sis.read(buf)) != -1) out.write(buf, 0, n);
            reply(id, 0, out.toByteArray());
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : t.toString();
            reply(id, -1, msg.getBytes(StandardCharsets.UTF_8));
        } finally {
            try { if (ssl != null) ssl.close(); } catch (Throwable ignored) {}
            try { if (sock != null) sock.close(); } catch (Throwable ignored) {}
        }
    }
}
