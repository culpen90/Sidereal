package dev.sidereal.observatory.installer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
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
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import dev.sidereal.observatory.installer.VariantSelector.Edition;

public final class InstallerActivity extends Activity {
    private static final int ALLOW_SOURCE = 1;
    private static final int INSTALL = 2;
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private TextView title;
    private TextView details;
    private Button action;
    private Edition selected;
    private RendererProbe probe;
    private String testedVersion;
    private Boolean rendered;
    private boolean resumed;
    private boolean preparing;
    private boolean autoInstall = true;
    private boolean autoRequestSource = true;
    private boolean inSystemInstaller;
    private Edition prepared;
    private File stagedApk;
    private int message;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.installer);
        title = findViewById(R.id.title);
        details = findViewById(R.id.details);
        action = findViewById(R.id.action);
        if (state != null) {
            autoInstall = state.getBoolean("autoInstall");
            autoRequestSource = state.getBoolean("autoRequestSource");
            inSystemInstaller = state.getBoolean("inSystemInstaller");
            String stagedName = state.getString("stagedName");
            if (stagedName != null) stagedApk = new File(stagingDirectory(this), stagedName);
            message = state.getInt("message");
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("autoInstall", autoInstall || preparing || prepared != null);
        state.putBoolean("autoRequestSource", autoRequestSource);
        state.putBoolean("inSystemInstaller", inSystemInstaller);
        if (inSystemInstaller && stagedApk != null) state.putString("stagedName", stagedApk.getName());
        state.putInt("message", message);
    }

    @Override protected void onDestroy() {
        if (!inSystemInstaller) discardStagedApk();
        super.onDestroy();
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        refresh();
    }

    @Override protected void onPause() {
        resumed = false;
        if (probe != null) {
            probe.close();
            probe = null;
        }
        super.onPause();
    }

    @SuppressWarnings("deprecation")
    private long installedVersion(String packageName) {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(packageName, 0);
            return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
        } catch (PackageManager.NameNotFoundException absent) {
            return -1;
        }
    }

    private void refresh() {
        String version = VariantSelector.currentWebViewVersion();
        boolean eligible = VariantSelector.meetsWebViewMinimum(version);
        if (eligible && (rendered == null || !Objects.equals(testedVersion, version))) {
            if (probe == null) testRenderer(version);
            return;
        }
        long standard = installedVersion(BuildConfig.STANDARD_PACKAGE);
        long standalone = installedVersion(BuildConfig.STANDALONE_PACKAGE);
        selected = VariantSelector.select(eligible && Boolean.TRUE.equals(rendered), Build.SUPPORTED_ABIS,
                standard >= 0, standalone >= 0);
        if (selected == Edition.UNSUPPORTED) {
            title.setText(R.string.unsupported_title);
            details.setText(R.string.unsupported_detail);
            showAction(getString(R.string.check_again), () -> {
                rendered = null;
                refresh();
            });
            return;
        }
        boolean usesWebView = selected == Edition.STANDARD;
        String name = getString(usesWebView ? R.string.standard_title : R.string.standalone_title);
        title.setText(name);
        boolean current = usesWebView ? standard >= BuildConfig.STANDARD_VERSION_CODE
                : standalone >= BuildConfig.STANDALONE_VERSION_CODE;
        if (current) {
            details.setText(message == R.string.unavailable_app ? getString(message) : getString(R.string.ready, name));
            showAction(getString(R.string.open_button, name), this::openSimulator);
            return;
        }
        if (preparing || inSystemInstaller) {
            details.setText(preparing ? getString(R.string.preparing, name) : getString(R.string.review));
            action.setVisibility(View.GONE);
            return;
        }
        String reason = getString(usesWebView ? R.string.standard_reason : R.string.standalone_reason);
        if (!getPackageManager().canRequestPackageInstalls()) {
            details.setText(message == R.string.unavailable_settings
                    ? getString(message) : getString(R.string.allow_source, reason));
            showAction(getString(R.string.allow_button), this::openSettings);
            if (autoRequestSource) openSettings();
        } else if (prepared == selected) {
            launchInstaller();
        } else if (autoInstall) {
            prepare();
        } else {
            details.setText(message == 0 ? reason : getString(message));
            showAction(getString(R.string.install_button, name), this::prepare);
        }
    }

    private void testRenderer(String version) {
        title.setText(R.string.testing_title);
        details.setText(R.string.testing_detail);
        action.setVisibility(View.GONE);
        probe = new RendererProbe(this, findViewById(R.id.probe_host), passed -> {
            probe = null;
            testedVersion = version;
            rendered = passed;
            if (resumed) refresh();
        });
        probe.start();
    }

    private void showAction(String label, Runnable handler) {
        action.setVisibility(View.VISIBLE);
        action.setText(label);
        action.setOnClickListener(view -> handler.run());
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

    private String packageNameForSelection() {
        return selected == Edition.STANDARD ? BuildConfig.STANDARD_PACKAGE : BuildConfig.STANDALONE_PACKAGE;
    }

    private void openSimulator() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(packageNameForSelection());
        if (launch != null) {
            try {
                startActivity(launch);
                return;
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                // An edition can be disabled or uninstalled while this screen is open.
            }
        }
        message = R.string.unavailable_app;
        refresh();
    }

    private static String filename(Edition edition) {
        return edition == Edition.STANDARD ? "standard.apk" : "standalone.apk";
    }

    private static File stagingDirectory(Context context) {
        return new File(context.getCacheDir(), "editions");
    }

    private void discardStagedApk() {
        if (stagedApk != null) stagedApk.delete();
        stagedApk = null;
        prepared = null;
    }

    private void prepare() {
        if (preparing || inSystemInstaller) return;
        Edition edition = selected;
        discardStagedApk();
        preparing = true;
        autoInstall = false;
        message = 0;
        refresh();
        Context context = getApplicationContext();
        IO.execute(() -> {
            File target = null;
            try {
                File directory = stagingDirectory(context);
                Files.createDirectories(directory.toPath());
                target = File.createTempFile("sidereal-", ".apk", directory);
                try (InputStream source = context.getAssets().open(filename(edition))) {
                    Files.copy(source, target.toPath(), StandardCopyOption.REPLACE_EXISTING);
                }
            } catch (IOException failure) {
                if (target != null) target.delete();
                target = null;
            }
            File result = target;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) {
                    if (result != null) result.delete();
                    return;
                }
                preparing = false;
                stagedApk = result;
                if (result != null) prepared = edition;
                else message = R.string.no_space;
                if (resumed) refresh();
            });
        });
    }

    // The framework installer accepts a read-only APK URI and returns its result to
    // this activity, including across process recreation while Android shows the prompt.
    @SuppressWarnings("deprecation")
    private void launchInstaller() {
        Uri apk = FileProvider.getUriForFile(this, getPackageName() + ".apks", stagedApk);
        Intent install = new Intent(Intent.ACTION_INSTALL_PACKAGE, apk)
                .putExtra(Intent.EXTRA_RETURN_RESULT, true)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        prepared = null;
        autoInstall = false;
        inSystemInstaller = true;
        details.setText(R.string.review);
        action.setVisibility(View.GONE);
        try {
            startActivityForResult(install, INSTALL);
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            discardStagedApk();
            message = R.string.unavailable_installer;
            inSystemInstaller = false;
            refresh();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == INSTALL) {
            inSystemInstaller = false;
            autoInstall = false;
            message = result == RESULT_OK ? 0 : R.string.incomplete;
            discardStagedApk();
        }
        // onResume rechecks both the source permission and installed package version.
    }
}
