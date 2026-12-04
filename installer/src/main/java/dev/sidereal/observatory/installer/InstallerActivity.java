package dev.sidereal.observatory.installer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.util.Objects;

import dev.sidereal.observatory.installer.VariantSelector.Edition;

public final class InstallerActivity extends Activity {
    private static final int ALLOW_SOURCE = 1;
    private static final int INSTALL = 2;
    private TextView title;
    private TextView details;
    private Button action;
    private Button secondary;
    private InstallerWork work;
    private RendererProbe probe;
    private String testedVersion;
    private Boolean rendered;
    private boolean resumed;
    private boolean autoInstall = true;
    private boolean autoRequestSource = true;
    private String requestedUpdate;
    private boolean inSystemInstaller;
    private File pendingApk;
    private int message;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.installer);
        title = findViewById(R.id.title);
        details = findViewById(R.id.details);
        action = findViewById(R.id.action);
        secondary = findViewById(R.id.secondary);
        findViewById(R.id.cleanup).setOnClickListener(v ->
                startActivity(new Intent(this, DeleteDownloadsActivity.class)));
        work = (InstallerWork) getLastNonConfigurationInstance();
        if (work == null) work = new InstallerWork(getApplicationContext());
        if (state != null) {
            autoInstall = state.getBoolean("autoInstall");
            autoRequestSource = state.getBoolean("autoRequestSource");
            requestedUpdate = state.getString("requestedUpdate");
            inSystemInstaller = state.getBoolean("inSystemInstaller");
            if (inSystemInstaller) pendingApk = work.files.restore(state.getString("stagedName"));
            testedVersion = state.getString("testedVersion");
            if (state.containsKey("rendered")) rendered = state.getBoolean("rendered");
            message = state.getInt("message");
        }
        work.clean();
    }

    @Override public Object onRetainNonConfigurationInstance() {
        return work;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("autoInstall", autoInstall || work.preparing || work.prepared != null);
        state.putBoolean("autoRequestSource", autoRequestSource);
        state.putString("requestedUpdate", requestedUpdate);
        state.putBoolean("inSystemInstaller", inSystemInstaller);
        if (pendingApk != null) state.putString("stagedName", pendingApk.getName());
        state.putString("testedVersion", testedVersion);
        if (rendered != null) state.putBoolean("rendered", rendered);
        state.putInt("message", message);
    }

    @Override protected void onDestroy() {
        if (pendingApk != null) work.files.release(pendingApk);
        if (!isChangingConfigurations()) work.close();
        super.onDestroy();
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        work.changed = this::refresh;
        refresh();
    }

    @Override protected void onPause() {
        resumed = false;
        work.changed = null;
        if (probe != null) {
            probe.close();
            probe = null;
        }
        super.onPause();
    }

    private PackageInfo installed(String packageName) {
        try {
            return getPackageManager().getPackageInfo(packageName, 0);
        } catch (PackageManager.NameNotFoundException absent) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static long code(PackageInfo info) {
        if (info == null) return -1;
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private void refresh() {
        action.setVisibility(View.GONE);
        secondary.setVisibility(View.GONE);
        if (inSystemInstaller) {
            details.setText(R.string.review);
            return;
        }
        String version = VariantSelector.currentWebViewVersion();
        boolean eligible = VariantSelector.meetsWebViewMinimum(version);
        if (eligible && (rendered == null || !Objects.equals(testedVersion, version))) {
            if (probe == null) testRenderer(version);
            return;
        }
        PackageInfo standard = installed(BuildConfig.STANDARD_PACKAGE);
        PackageInfo standalone = installed(BuildConfig.STANDALONE_PACKAGE);
        Edition edition = VariantSelector.select(eligible && Boolean.TRUE.equals(rendered), Build.SUPPORTED_ABIS,
                standard != null, standalone != null);
        if (edition == Edition.UNSUPPORTED) {
            title.setText(R.string.unsupported_title);
            details.setText(R.string.unsupported_detail);
            button(action, getString(R.string.check_again), () -> {
                rendered = null;
                refresh();
            });
            return;
        }
        boolean isStandard = edition == Edition.STANDARD;
        String name = getString(isStandard ? R.string.standard_title : R.string.standalone_title);
        long bundled = isStandard ? BuildConfig.STANDARD_VERSION_CODE : BuildConfig.STANDALONE_VERSION_CODE;
        PackageInfo current = isStandard ? standard : standalone;
        long installedCode = code(current);
        title.setText(name);
        if (work.preparing) {
            details.setText(getString(requestedUpdate != null ? R.string.downloading : R.string.preparing, name));
            return;
        }
        if (work.preparationError != 0) {
            message = work.preparationError;
            work.preparationError = 0;
            requestedUpdate = null;
            autoInstall = false;
        }
        if (work.prepared != null) {
            if (work.preparedEdition != edition || work.preparedCode <= installedCode) {
                if (work.preparedEdition == edition) work.update = null;
                work.files.discard(work.takePrepared());
                requestedUpdate = null;
            } else if (getPackageManager().canRequestPackageInstalls()) {
                launchInstaller(work.takePrepared());
                return;
            }
        }

        if (installedCode < bundled) {
            requestedUpdate = null;
            showBundled(edition, name, current, bundled);
        } else {
            showUpdates(edition, name, current, bundled);
        }
    }

    private void showBundled(Edition edition, String name, PackageInfo current, long bundled) {
        String reason = current == null
                ? getString(edition == Edition.STANDARD ? R.string.standard_reason : R.string.standalone_reason)
                : getString(R.string.bundled_update, name, current.versionName);
        if (current != null) openButton(secondary, name, current);
        if (!getPackageManager().canRequestPackageInstalls()) {
            offerPermission(reason);
        } else if (autoInstall && message == 0) {
            prepare(edition, bundled, null);
        } else {
            details.setText(message == 0 ? reason : getString(message));
            int label = current == null ? R.string.install_button : R.string.update_button;
            button(action, getString(label, name), () -> prepare(edition, bundled, null));
        }
    }

    private void showUpdates(Edition edition, String name, PackageInfo current, long bundled) {
        String status = getString(R.string.installed_version, name, current.versionName);
        if (BuildConfig.DEBUG) {
            details.setText(message == 0 ? getString(R.string.debug_installed, status) : getString(message));
            openButton(action, name, current);
            return;
        }
        long installedCode = code(current);
        work.check(edition, installedCode, current.versionName, false);
        if (work.update != null) {
            ReleaseUpdates.Asset asset = work.update;
            String size = android.text.format.Formatter.formatShortFileSize(this, asset.size);
            String update = getString(R.string.update_available, status, asset.versionName, size);
            openButton(secondary, name, current);
            String selection = edition.name() + "/" + asset.key;
            if (selection.equals(requestedUpdate)) {
                if (getPackageManager().canRequestPackageInstalls()) prepare(edition, bundled, asset);
                else offerPermission(update);
            } else {
                requestedUpdate = null;
                details.setText(message == 0 ? update : getString(message) + "\n\n" + update);
                button(action, getString(R.string.update_button, name), () -> {
                    message = 0;
                    requestedUpdate = selection;
                    autoRequestSource = true;
                    refresh();
                });
            }
        } else {
            if (!work.checking) requestedUpdate = null;
            int statusId = work.checking ? R.string.checking_updates
                    : work.checkFailed ? R.string.check_failed : R.string.up_to_date;
            details.setText(message == 0 ? getString(statusId, status) : getString(message));
            openButton(action, name, current);
            if (!work.checking) button(secondary, getString(R.string.check_updates), () -> {
                message = 0;
                work.check(edition, installedCode, current.versionName, true);
                refresh();
            });
        }
    }

    private void prepare(Edition edition, long bundled, ReleaseUpdates.Asset remote) {
        autoInstall = false;
        message = 0;
        work.prepare(edition, bundled, remote);
        refresh();
    }

    private void offerPermission(String reason) {
        details.setText(message == R.string.unavailable_settings ? getString(message) : getString(R.string.allow_source, reason));
        button(action, getString(R.string.allow_button), this::openSettings);
        if (autoRequestSource) openSettings();
    }

    private void testRenderer(String version) {
        title.setText(R.string.testing_title);
        details.setText(R.string.testing_detail);
        probe = new RendererProbe(this, findViewById(R.id.probe_host), passed -> {
            probe = null;
            testedVersion = version;
            rendered = passed;
            if (resumed) refresh();
        });
        probe.start();
    }

    private static void button(Button button, String label, Runnable handler) {
        button.setVisibility(View.VISIBLE);
        button.setText(label);
        button.setOnClickListener(view -> handler.run());
    }

    private void openSettings() {
        autoInstall = true;
        autoRequestSource = false;
        message = 0;
        Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getPackageName()));
        try {
            startActivityForResult(settings, ALLOW_SOURCE);
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            message = R.string.unavailable_settings;
            refresh();
        }
    }

    private void openButton(Button button, String name, PackageInfo current) {
        button(button, getString(R.string.open_button, name), () -> {
            Intent launch = getPackageManager().getLaunchIntentForPackage(current.packageName);
            if (launch != null) {
                try {
                    startActivity(launch);
                    return;
                } catch (ActivityNotFoundException | SecurityException unavailable) {
                    // The edition can be disabled or removed while this screen is open.
                }
            }
            message = R.string.unavailable_app;
            refresh();
        });
    }

    @SuppressWarnings("deprecation")
    private void launchInstaller(File apk) {
        autoInstall = false;
        requestedUpdate = null;
        try {
            work.files.handedOff(apk);
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".apks", apk);
            Intent install = new Intent(Intent.ACTION_INSTALL_PACKAGE, uri)
                    .putExtra(Intent.EXTRA_RETURN_RESULT, true)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            inSystemInstaller = true;
            pendingApk = apk;
            details.setText(R.string.review);
            action.setVisibility(View.GONE);
            secondary.setVisibility(View.GONE);
            startActivityForResult(install, INSTALL);
        } catch (IOException | ActivityNotFoundException | SecurityException | IllegalArgumentException unavailable) {
            inSystemInstaller = false;
            pendingApk = null;
            work.files.discard(apk);
            message = R.string.unavailable_installer;
            refresh();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == INSTALL) {
            inSystemInstaller = false;
            message = result == RESULT_OK ? 0 : R.string.incomplete;
            if (pendingApk != null) work.files.discard(pendingApk);
            pendingApk = null;
        }
    }
}
