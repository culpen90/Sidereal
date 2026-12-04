package dev.sidereal.observatory.standalone;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowInsets;
import android.widget.FrameLayout;

import dev.sidereal.observatory.SnapshotDocuments;

import org.json.JSONException;
import org.json.JSONObject;
import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.WebExtension;

public final class StandaloneActivity extends Activity {
    private static final String TAG = "SiderealStandalone";
    private static final String EXTENSION_ID = "sidereal@observatory.local";
    private static GeckoRuntime runtime;
    private GeckoSession session;
    private SnapshotDocuments documents;
    private GeckoView gecko;
    private String origin;
    private WebExtension.Port bridge;
    private boolean resumed;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (runtime == null) {
            GeckoRuntimeSettings settings = new GeckoRuntimeSettings.Builder()
                    .consoleOutput(debug).remoteDebuggingEnabled(false).build();
            runtime = GeckoRuntime.create(getApplicationContext(), settings);
        }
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
        gecko = new GeckoView(this);
        gecko.coverUntilFirstPaint(Color.rgb(11, 16, 22));
        root.addView(gecko);
        setContentView(root);
        documents = new SnapshotDocuments(this, this::reportDocument);
        session = new GeckoSession();
        session.setPromptDelegate(new SimulatorPrompts(this));
        session.setNavigationDelegate(new GeckoSession.NavigationDelegate() {
            private GeckoResult<AllowOrDeny> allowPage(String uri) {
                boolean local = origin != null && uri.startsWith(origin);
                return GeckoResult.fromValue(local ? AllowOrDeny.ALLOW : AllowOrDeny.DENY);
            }
            @Override public GeckoResult<AllowOrDeny> onLoadRequest(GeckoSession s, LoadRequest request) {
                return allowPage(request.uri);
            }
            @Override public GeckoResult<AllowOrDeny> onSubframeLoadRequest(GeckoSession s, LoadRequest request) {
                return allowPage(request.uri);
            }
        });
        session.open(runtime);
        gecko.setSession(session);
        runtime.getWebExtensionController().ensureBuiltIn("resource://android/assets/simulator/", EXTENSION_ID)
                .accept(this::openSimulator, error -> {
                    if (isFinishing() || isDestroyed()) return;
                    Log.e(TAG, "Could not open packaged simulator", error);
                    new AlertDialog.Builder(this).setTitle("Simulator could not start")
                            .setMessage("The bundled engine could not load the simulator assets.")
                            .setPositiveButton("Close", (dialog, which) -> finish()).show();
                });
    }

    private void openSimulator(WebExtension extension) {
        if (isFinishing() || isDestroyed()) return;
        origin = extension.metaData.baseUrl;
        if (!origin.endsWith("/")) origin += "/";
        session.getWebExtensionController().setMessageDelegate(extension, new WebExtension.MessageDelegate() {
            @Override public void onConnect(WebExtension.Port port) {
                bridge = port;
                port.setDelegate(new WebExtension.PortDelegate() {
                    @Override public void onPortMessage(Object value, WebExtension.Port from) {
                        if (from != bridge || !(value instanceof JSONObject)) return;
                        JSONObject message = (JSONObject) value;
                        switch (message.optString("action")) {
                            case "backResult":
                                if (!message.optBoolean("handled")) finish();
                                break;
                            case "exportFile":
                                documents.exportSession(message.optString("value"));
                                break;
                            case "importFile":
                                documents.importSession();
                                break;
                        }
                    }
                    @Override public void onDisconnect(WebExtension.Port disconnected) {
                        if (bridge == disconnected) bridge = null;
                    }
                });
                send(resumed ? "resume" : "suspend");
            }
        }, "sidereal");
        session.loadUri(origin + "shell.html");
    }

    private void send(String action) {
        if (bridge == null) return;
        try {
            bridge.postMessage(new JSONObject().put("action", action));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void reportDocument(String kind, String value) {
        if (bridge == null) return;
        try {
            bridge.postMessage(new JSONObject().put("action", "document")
                    .put("kind", kind).put("value", value));
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (documents != null) documents.result(request, result, data);
    }

    @SuppressLint("GestureBackNavigation") // Legacy dispatcher for Android 8–12L.
    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        if (bridge != null) send("back");
        else finish();
    }
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (session != null) session.setActive(true);
        send("resume");
    }
    @Override protected void onPause() {
        resumed = false;
        send("suspend");
        if (session != null) session.setActive(false);
        super.onPause();
    }
    @Override protected void onDestroy() {
        bridge = null;
        if (documents != null) documents.close();
        if (gecko != null) gecko.releaseSession();
        if (session != null && session.isOpen()) session.close();
        super.onDestroy();
    }
}
