package dev.sidereal.observatory.installer;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import dev.sidereal.observatory.installer.VariantSelector.Edition;

/** Keeps network and file work alive across configuration changes. State transitions run on the UI thread. */
final class InstallerWork {
    private static final ExecutorService IO = Executors.newFixedThreadPool(2);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context context;
    private final SharedPreferences verified;
    final StagedApks files;
    Runnable changed;
    private boolean closed;
    private int checkGeneration;
    private long lastCheck;
    private Future<?> stagingTask;
    private Edition checkedEdition;
    private long checkedCode;
    boolean checking;
    boolean checkFailed;
    ReleaseUpdates.Asset update;
    boolean preparing;
    int preparationError;
    File prepared;
    Edition preparedEdition;
    long preparedCode;

    InstallerWork(Context context) {
        this.context = context;
        verified = context.getSharedPreferences("verified-updates", Context.MODE_PRIVATE);
        files = new StagedApks(context.getCacheDir());
    }

    void clean() {
        IO.execute(files::clean);
    }

    void check(Edition edition, long installedCode, String versionName, boolean force) {
        long now = SystemClock.elapsedRealtime();
        if (!force && checkedEdition == edition && checkedCode == installedCode
                && (checking || now - lastCheck < TimeUnit.HOURS.toMillis(1))) return;
        int generation = ++checkGeneration;
        lastCheck = now;
        checkedEdition = edition;
        checkedCode = installedCode;
        checking = true;
        checkFailed = false;
        update = null;
        IO.execute(() -> {
            ReleaseUpdates.Asset found = null;
            boolean failed = false;
            try {
                found = ReleaseUpdates.find(edition, versionName);
                if (found != null && found.key.equals(verified.getString(edition + ".asset", ""))
                        && verified.getLong(edition + ".code", -1) <= installedCode) {
                    found = null;
                }
            } catch (IOException | SecurityException unavailable) {
                failed = true;
            }
            ReleaseUpdates.Asset result = found;
            boolean error = failed;
            main.post(() -> {
                if (closed || generation != checkGeneration) return;
                checking = false;
                checkFailed = error;
                update = result;
                notifyChanged();
            });
        });
    }

    void prepare(Edition edition, long bundledCode, ReleaseUpdates.Asset remote) {
        if (preparing) return;
        preparing = true;
        preparationError = 0;
        stagingTask = IO.submit(() -> {
            File target = null;
            long code = bundledCode;
            int error = 0;
            try {
                target = files.create();
                if (remote == null) {
                    String asset = edition == Edition.STANDARD ? "standard.apk" : "standalone.apk";
                    try (InputStream source = context.getAssets().open(asset)) {
                        Files.copy(source, target.toPath(), StandardCopyOption.REPLACE_EXISTING);
                    }
                } else {
                    code = ReleaseUpdates.download(context, edition, remote, target);
                    verified.edit().putString(edition + ".asset", remote.key)
                            .putLong(edition + ".code", code).apply();
                }
            } catch (IOException | SecurityException failure) {
                error = remote == null ? R.string.no_space : R.string.download_failed;
                if (target != null) files.discard(target);
                target = null;
            }
            File result = target;
            long version = code;
            int failure = error;
            main.post(() -> {
                if (closed) {
                    if (result != null) files.discard(result);
                    return;
                }
                preparing = false;
                preparationError = failure;
                prepared = result;
                preparedEdition = edition;
                preparedCode = version;
                notifyChanged();
            });
        });
    }

    File takePrepared() {
        File result = prepared;
        prepared = null;
        return result;
    }

    void close() {
        closed = true;
        changed = null;
        if (stagingTask != null) stagingTask.cancel(true);
        if (prepared != null) files.discard(takePrepared());
    }

    private void notifyChanged() {
        if (changed != null) changed.run();
    }
}
