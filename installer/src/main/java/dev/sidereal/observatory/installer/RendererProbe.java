package dev.sidereal.observatory.installer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.util.Collections;
import java.util.function.Consumer;

/** A one-shot check. Start and close on the UI thread with a visible, attached host. */
final class RendererProbe implements AutoCloseable {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String TAG = "SiderealRendererProbe";
    private static final long TIMEOUT_MS = 20_000;
    private final Activity activity;
    private final ViewGroup host;
    private final Consumer<Boolean> result;
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean closed;

    RendererProbe(Activity activity, ViewGroup host, Consumer<Boolean> result) {
        this.activity = activity;
        this.host = host;
        this.result = result;
    }

    @SuppressLint("SetJavaScriptEnabled")
    void start() {
        if (closed || web != null) return;
        main.postDelayed(() -> finish(false, "Timed out waiting for the renderer"), TIMEOUT_MS);
        try {
            web = new WebView(activity);
            web.setBackgroundColor(0xff0b1016);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            web.setWebViewClient(new ProbeClient(activity.getApplicationContext()));
            web.addJavascriptInterface(new ProbeResult(), "SiderealProbe");
            host.addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            web.loadUrl("https://" + HOST + "/probe/index.html");
        } catch (RuntimeException | LinkageError unavailable) {
            finish(false, "WebView could not start");
        }
    }

    private final class ProbeResult {
        @JavascriptInterface public void complete(boolean passed, boolean usedGpu) {
            main.post(() -> {
                if (closed) return;
                if (!passed) {
                    finish(false, "The simulation or rendered pixels failed the check");
                    return;
                }
                // Wait for WebView to submit a frame containing the tested canvas.
                web.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long requestId) {
                        finish(true, "Rendered Saturn with the " + (usedGpu ? "WebGL" : "software") + " renderer");
                    }
                });
            });
        }
    }

    private final class ProbeClient extends WebViewClient {
        private final Context context;

        ProbeClient(Context context) { this.context = context; }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path != null) {
                String type;
                switch (path) {
                    case "/probe/index.html": type = "text/html"; break;
                    case "/probe/probe.js":
                    case "/sim.js":
                    case "/scene.js":
                    case "/planet-art.js": type = "text/javascript"; break;
                    case "/surfaces/saturn.jpg": type = "image/jpeg"; break;
                    case "/surfaces/rings.png": type = "image/png"; break;
                    default: return missing();
                }
                try {
                    return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            200, "OK", Collections.singletonMap("Cache-Control", "no-store"),
                            context.getAssets().open(path.substring(1)));
                } catch (IOException missing) {
                    main.post(() -> finish(false, "Missing renderer asset"));
                }
            }
            return missing();
        }

        private WebResourceResponse missing() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                    Collections.emptyMap(), null);
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) finish(false, "Could not load the renderer check");
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            finish(false, "WebView renderer exited");
            return true;
        }
    }

    private void finish(boolean passed, String detail) {
        if (closed) return;
        Log.i(TAG, detail);
        close();
        result.accept(passed);
    }

    @Override public void close() {
        if (closed) return;
        closed = true;
        main.removeCallbacksAndMessages(null);
        if (web != null) {
            host.removeView(web);
            web.destroy();
            web = null;
        }
    }
}
