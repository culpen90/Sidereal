package dev.sidereal.observatory;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.widget.TextView;
import android.view.Gravity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import org.json.JSONObject;

public final class ObservatoryActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private SnapshotDocuments documents;

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(11, 16, 22));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        try {
            PackageInfo provider = WebView.getCurrentWebViewPackage();
            if (provider == null || Integer.parseInt(provider.versionName.split("\\.")[0]) < 90)
                throw new IllegalStateException("Modern WebView unavailable");
            web = new WebView(this);
        } catch (RuntimeException unavailable) {
            TextView message = new TextView(this);
            message.setText(R.string.renderer_unavailable);
            message.setGravity(Gravity.CENTER);
            message.setPadding(40, 40, 40, 40);
            message.setTextSize(18);
            message.setTextColor(Color.WHITE);
            root.addView(message);
            setContentView(root);
            return;
        }
        web.setBackgroundColor(Color.rgb(11, 16, 22));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path != null &&
                        path.startsWith("/") && !path.contains("..") && !path.contains("\\")) {
                    String name = path.substring(1);
                    String type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".html") ?
                            "text/html" : name.endsWith(".css") ? "text/css" : name.endsWith(".webp") ?
                            "image/webp" : name.endsWith(".png") ? "image/png" : name.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream";
                    try {
                        return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                                200, "OK", Collections.singletonMap("Cache-Control","no-cache"), getAssets().open(name));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",Collections.emptyMap(),
                        new ByteArrayInputStream(new byte[0]));
            }
        });
        documents = new SnapshotDocuments(this, (kind, value) -> web.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('sidereal-file',{detail:{kind:" +
                        JSONObject.quote(kind) + ",value:" + JSONObject.quote(value) + "}}))", null));
        web.addJavascriptInterface(documents, "SiderealFiles");
        root.addView(web);
        setContentView(root);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (documents != null) documents.result(request, result, data);
    }
    @SuppressLint("GestureBackNavigation") // API 26–32. Newer devices register the platform callback in onCreate.
    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("window.siderealBack ? window.siderealBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }
    @Override protected void onPause() {
        if (web != null) {
            web.evaluateJavascript("window.dispatchEvent(new Event('sidereal-suspend'))", null);
            web.onPause();
        }
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        web.evaluateJavascript("window.dispatchEvent(new Event('sidereal-resume'))", null);
    }
    @Override protected void onDestroy() {
        if (documents != null) documents.close();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
