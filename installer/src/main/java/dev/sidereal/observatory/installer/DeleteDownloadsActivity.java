package dev.sidereal.observatory.installer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.text.TextUtils;
import android.view.Gravity;
import android.widget.TextView;

import java.io.FileNotFoundException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Uses temporary document grants for the APKs the user picks. */
public final class DeleteDownloadsActivity extends Activity {
    private static final int PICK = 1;
    private static final String APK = "application/vnd.android.package-archive";
    private enum Phase { PICKING, INSPECTING, CONFIRMING, DELETING, FINISHED }

    private Selection selection;
    private AlertDialog dialog;
    private TextView status;

    @SuppressWarnings("deprecation")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        setContentView(status);
        selection = (Selection) getLastNonConfigurationInstance();
        if (selection != null) {
            selection.changed = this::render;
            render();
            return;
        }
        selection = new Selection(getApplicationContext());
        selection.changed = this::render;
        if (state == null) {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(APK)
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            try {
                startActivityForResult(intent, PICK);
            } catch (android.content.ActivityNotFoundException | SecurityException unavailable) {
                selection.finishWith(getString(R.string.apk_picker_unavailable));
            }
        } else if (state.getString("result") != null) {
            selection.finishWith(state.getString("result"));
        } else if (state.getBoolean("deleting")) {
            // The process died during a confirmed batch. Never repeat a destructive operation.
            selection.finishWith(getString(R.string.apk_deletion_interrupted));
        } else {
            ArrayList<Uri> picked = state.getParcelableArrayList("picked");
            if (picked != null) selection.inspect(picked);
            // With no selections yet Android restores the open picker and its result.
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK) return;
        if (result != RESULT_OK || data == null) {
            finish();
            return;
        }
        LinkedHashSet<Uri> picked = new LinkedHashSet<>();
        if (data.getData() != null) picked.add(data.getData());
        ClipData clips = data.getClipData();
        if (clips != null) {
            for (int i = 0; i < clips.getItemCount(); i++) {
                Uri uri = clips.getItemAt(i).getUri();
                if (uri != null) picked.add(uri);
            }
        }
        selection.inspect(new ArrayList<>(picked));
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("result", selection.result);
        state.putBoolean("deleting", selection.phase == Phase.DELETING);
        if (selection.phase == Phase.INSPECTING || selection.phase == Phase.CONFIRMING) {
            state.putParcelableArrayList("picked", selection.picked);
        }
    }

    @Override public Object onRetainNonConfigurationInstance() {
        return selection;
    }

    @Override protected void onDestroy() {
        selection.changed = null;
        if (dialog != null) dialog.dismiss();
        super.onDestroy();
    }

    private void render() {
        if (isFinishing() || isDestroyed()) return;
        switch (selection.phase) {
            case INSPECTING:
                status.setText(R.string.apk_reading);
                break;
            case CONFIRMING:
                String names = TextUtils.join("\n", selection.eligible.values());
                int skipped = selection.picked.size() - selection.eligible.size();
                if (skipped > 0) {
                    names += "\n\n" + getResources().getQuantityString(R.plurals.apk_skipped, skipped, skipped);
                }
                status.setText("");
                dialog = new AlertDialog.Builder(this)
                        .setTitle(R.string.apk_confirm_title)
                        .setMessage(names)
                        .setNegativeButton(android.R.string.cancel, (d, w) -> finish())
                        .setPositiveButton(R.string.apk_delete, (d, w) -> selection.delete())
                        .setOnCancelListener(d -> finish()).show();
                break;
            case DELETING:
                status.setText(R.string.apk_deleting);
                break;
            case FINISHED:
                status.setText("");
                dialog = new AlertDialog.Builder(this)
                        .setTitle(R.string.delete_downloads)
                        .setMessage(selection.result)
                        .setPositiveButton(android.R.string.ok, (d, w) -> finish())
                        .setOnCancelListener(d -> finish()).show();
                break;
            default:
                break;
        }
    }

    private static final class Selection {
        private static final ExecutorService IO = Executors.newSingleThreadExecutor();
        private final Handler main = new Handler(Looper.getMainLooper());
        private final Context context;
        Phase phase = Phase.PICKING;
        ArrayList<Uri> picked;
        Map<Uri, String> eligible;
        String result;
        Runnable changed;

        Selection(Context context) {
            this.context = context;
        }

        void inspect(ArrayList<Uri> uris) {
            picked = uris;
            phase = Phase.INSPECTING;
            notifyChanged();
            IO.execute(() -> {
                Map<Uri, String> accepted = new LinkedHashMap<>();
                for (Uri uri : uris) {
                    String name = deletableApk(uri);
                    if (name != null) accepted.put(uri, name);
                }
                main.post(() -> {
                    if (accepted.isEmpty()) {
                        finishWith(context.getString(R.string.apk_none_deletable));
                    } else {
                        eligible = accepted;
                        phase = Phase.CONFIRMING;
                        notifyChanged();
                    }
                });
            });
        }

        void delete() {
            if (phase != Phase.CONFIRMING) return;
            phase = Phase.DELETING;
            notifyChanged();
            IO.execute(() -> {
                int deleted = 0;
                for (Map.Entry<Uri, String> file : eligible.entrySet()) {
                    Uri uri = file.getKey();
                    if (!file.getValue().equals(deletableApk(uri))) continue;
                    try {
                        if (DocumentsContract.deleteDocument(context.getContentResolver(), uri)) deleted++;
                    } catch (FileNotFoundException | RuntimeException unavailable) {
                        // Continue with the remaining confirmed files.
                    }
                }
                int left = picked.size() - deleted;
                String summary = context.getResources().getQuantityString(R.plurals.apk_deleted, deleted, deleted);
                if (left > 0) {
                    summary += "\n" + context.getResources().getQuantityString(R.plurals.apk_skipped, left, left);
                }
                String message = summary;
                main.post(() -> finishWith(message));
            });
        }

        private String deletableApk(Uri uri) {
            String[] columns = {Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS};
            try {
                if (!DocumentsContract.isDocumentUri(context, uri)) return null;
                try (Cursor info = context.getContentResolver().query(uri, columns, null, null, null)) {
                    if (info == null || !info.moveToFirst()) return null;
                    String name = info.getString(info.getColumnIndexOrThrow(Document.COLUMN_DISPLAY_NAME));
                    String type = info.getString(info.getColumnIndexOrThrow(Document.COLUMN_MIME_TYPE));
                    int flags = info.getInt(info.getColumnIndexOrThrow(Document.COLUMN_FLAGS));
                    if (name != null && name.toLowerCase(Locale.ROOT).endsWith(".apk") && APK.equals(type)
                            && (flags & Document.FLAG_SUPPORTS_DELETE) != 0) return name;
                }
            } catch (RuntimeException unavailable) {
                // Missing documents, expired grants and unsupported providers are skipped.
            }
            return null;
        }

        void finishWith(String message) {
            result = message;
            phase = Phase.FINISHED;
            notifyChanged();
        }

        private void notifyChanged() {
            if (changed != null) changed.run();
        }
    }
}
