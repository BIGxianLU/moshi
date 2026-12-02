package com.gaoshu.cards;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * WebView 宿主：承载 www 资源，提供文件选择（onShowFileChooser）
 * 与备份保存（ACTION_CREATE_DOCUMENT + GaoshuHost.saveText）。
 * 不新申请存储权限。保留 shouldInterceptRequest / __androidBack / WebSettings。
 */
public class MainActivity extends Activity {
    private static final String BASE = "https://gaoshu.local/";
    private static final String HOST = "gaoshu.local";
    private static final Map<String, String> MIME = new HashMap<String, String>();
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int CREATE_FILE_REQUEST = 1002;

    private WebView web;
    private ValueCallback<Uri[]> filePathCallback;
    private String pendingSaveText;

    static {
        MIME.put("html", "text/html");
        MIME.put("css", "text/css");
        MIME.put("js", "application/javascript");
        MIME.put("png", "image/png");
        MIME.put("svg", "image/svg+xml");
        MIME.put("json", "application/json");
        MIME.put("webmanifest", "application/manifest+json");
        MIME.put("woff2", "font/woff2");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        Window window = getWindow();
        int paper = Color.parseColor("#f2eee5");
        window.addFlags(0x80000000);
        window.clearFlags(0x0c000000);
        window.setBackgroundDrawable(new ColorDrawable(paper));
        if (Build.VERSION.SDK_INT >= 23) {
            window.setStatusBarColor(paper);
            if (Build.VERSION.SDK_INT >= 26) {
                window.setNavigationBarColor(paper);
                window.getDecorView().setSystemUiVisibility(0x2010);
            } else {
                window.getDecorView().setSystemUiVisibility(0x2000);
            }
        } else {
            window.setStatusBarColor(Color.parseColor("#1a1916"));
        }

        web = new WebView(this);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(true);

        web.setBackgroundColor(paper);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (HOST.equals(request.getUrl().getHost())) {
                    return asset(request.getUrl().getPath());
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            @SuppressWarnings("deprecation")
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url != null && url.startsWith(BASE)) {
                    return asset(url.substring(BASE.length() - 1));
                }
                return super.shouldInterceptRequest(view, url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    if (callback != null) callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new HostBridge(), "GaoshuHost");
        web.loadUrl("https://gaoshu.local/index.html");
    }

    private class HostBridge {
        @JavascriptInterface
        public void saveText(final String name, final String mime, final String content) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startCreateDocument(name, mime, content);
                }
            });
        }
    }

    private void startCreateDocument(String name, String mime, String content) {
        pendingSaveText = content;
        String type = (mime != null && mime.length() > 0) ? mime : "application/json";
        String title = (name != null && name.length() > 0) ? name : "backup.json";
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(type);
        intent.putExtra(Intent.EXTRA_TITLE, title);
        try {
            startActivityForResult(intent, CREATE_FILE_REQUEST);
        } catch (Exception e) {
            pendingSaveText = null;
            notifySave(false, "无法打开保存对话框");
        }
    }

    private void writeSavedFile(Uri uri) {
        String text = pendingSaveText;
        pendingSaveText = null;
        if (uri == null || text == null) {
            notifySave(false, "没有保存");
            return;
        }
        OutputStream out = null;
        try {
            out = getContentResolver().openOutputStream(uri);
            if (out == null) {
                notifySave(false, "无法写入该位置");
                return;
            }
            out.write(text.getBytes("UTF-8"));
            out.flush();
            notifySave(true, "备份已保存");
        } catch (Exception e) {
            notifySave(false, "保存失败");
        } finally {
            if (out != null) {
                try { out.close(); } catch (IOException ignored) {}
            }
        }
    }

    private static String jsString(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' || c == '"') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else sb.append(c);
        }
        sb.append('"');
        return sb.toString();
    }

    private void notifySave(boolean ok, String msg) {
        if (web == null) return;
        String js = "window.__onBackupSaved&&window.__onBackupSaved("
            + (ok ? "true" : "false") + "," + jsString(msg) + ")";
        web.evaluateJavascript(js, null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CREATE_FILE_REQUEST) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                writeSavedFile(data.getData());
            } else {
                pendingSaveText = null;
                notifySave(false, "已取消保存");
            }
            return;
        }
        if (requestCode != FILE_CHOOSER_REQUEST) return;
        ValueCallback<Uri[]> callback = filePathCallback;
        filePathCallback = null;
        if (callback == null) return;
        Uri[] uris = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                uris = new Uri[n];
                for (int i = 0; i < n; i++) {
                    uris[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                uris = new Uri[] { data.getData() };
            }
        }
        callback.onReceiveValue(uris);
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript(
            "(function(){try{return window.__androidBack?String(window.__androidBack()):'false'}catch(e){return 'false'}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    boolean handled = value != null && value.contains("true");
                    if (!handled) finish();
                }
            });
    }

    private WebResourceResponse asset(String path) {
        if (path == null) return null;
        if (path.startsWith("/")) path = path.substring(1);
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);
        if (path.isEmpty()) path = "index.html";
        int dot = path.lastIndexOf('.');
        String ext = dot >= 0 ? path.substring(dot + 1).toLowerCase() : "";
        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
        try {
            InputStream in = getAssets().open("www/" + path);
            WebResourceResponse resp = new WebResourceResponse(mime, "UTF-8", in);
            Map<String, String> headers = new HashMap<String, String>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-cache");
            resp.setResponseHeaders(headers);
            return resp;
        } catch (IOException e) {
            return null;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }
}
