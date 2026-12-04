package dev.sidereal.observatory.installer;

import android.content.pm.PackageInfo;
import android.webkit.WebView;

import java.util.Arrays;

final class VariantSelector {
    enum Edition { STANDARD, STANDALONE, UNSUPPORTED }

    private VariantSelector() {}

    static String currentWebViewVersion() {
        try {
            PackageInfo provider = WebView.getCurrentWebViewPackage();
            return provider == null ? null : provider.versionName;
        } catch (RuntimeException | LinkageError unavailable) {
            return null;
        }
    }

    static Edition select(boolean standardWorks, String[] supportedAbis,
                          boolean standardInstalled, boolean standaloneInstalled) {
        boolean supportsStandalone = Arrays.asList(supportedAbis).contains("arm64-v8a");
        // The editions store their saves separately. Keep a compatible existing installation.
        if (standaloneInstalled && !standardInstalled && supportsStandalone) return Edition.STANDALONE;
        if (standardWorks) return Edition.STANDARD;
        return supportsStandalone ? Edition.STANDALONE : Edition.UNSUPPORTED;
    }

    static boolean meetsWebViewMinimum(String version) {
        if (version == null) return false;
        int dot = version.indexOf('.');
        String major = dot < 0 ? version : version.substring(0, dot);
        try {
            return Integer.parseInt(major) >= 90;
        } catch (NumberFormatException unknownVersion) {
            return false;
        }
    }
}
