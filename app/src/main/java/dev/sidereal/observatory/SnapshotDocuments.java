package dev.sidereal.observatory;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Uses the Android document picker for a single user-selected experiment file. */
public final class SnapshotDocuments {
    public interface Listener {
        void report(String kind, String value);
    }

    private static final int SAVE = 48;
    private static final int OPEN = 49;
    private static final int LIMIT = 3 * 1024 * 1024;
    private final Activity activity;
    private final Listener listener;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String pendingExport;
    private boolean picking;

    public SnapshotDocuments(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    @JavascriptInterface public void exportSession(String payload) {
        if (payload == null || payload.length() > LIMIT) return;
        activity.runOnUiThread(() -> {
            if (picking || activity.isFinishing()) return;
            pendingExport = payload;
            choose(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json")
                    .putExtra(Intent.EXTRA_TITLE, "Sidereal-system.json"), SAVE);
        });
    }

    @JavascriptInterface public void importSession() {
        activity.runOnUiThread(() -> {
            if (!picking && !activity.isFinishing())
                choose(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*"), OPEN);
        });
    }

    private void choose(Intent intent, int code) {
        try {
            picking = true;
            activity.startActivityForResult(intent.addCategory(Intent.CATEGORY_OPENABLE), code);
        } catch (RuntimeException e) {
            picking = false;
            pendingExport = null;
            report("error", "Android could not open a document picker.");
        }
    }

    public void result(int request, int result, Intent data) {
        if (request != SAVE && request != OPEN) return;
        String payload = pendingExport;
        pendingExport = null;
        picking = false;
        if (result != Activity.RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        worker.execute(() -> {
            try {
                if (request == SAVE) {
                    if (payload == null) throw new IOException("The export expired. Export the current system again.");
                    try (OutputStream stream = activity.getContentResolver().openOutputStream(uri, "wt")) {
                        if (stream == null) throw new IOException("The file could not be opened.");
                        stream.write(payload.getBytes(StandardCharsets.UTF_8));
                    }
                    report("saved", "System file exported");
                } else {
                    try (InputStream stream = activity.getContentResolver().openInputStream(uri)) {
                        if (stream == null) throw new IOException("The file could not be opened.");
                        byte[] buffer = new byte[8192];
                        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                        for (int count; (count = stream.read(buffer)) != -1;) {
                            if (bytes.size() + count > LIMIT) throw new IOException("Choose a system file under 3 MB.");
                            bytes.write(buffer, 0, count);
                        }
                        report("import", bytes.toString("UTF-8"));
                    }
                }
            } catch (IOException | SecurityException e) {
                report("error", e.getMessage() == null ? "Unable to access the selected file." : e.getMessage());
            }
        });
    }

    private void report(String kind, String value) {
        activity.runOnUiThread(() -> {
            if (activity.isDestroyed() || activity.isFinishing()) return;
            listener.report(kind, value);
        });
    }

    public void close() {
        worker.shutdown();
    }
}
