package dev.sidereal.observatory.installer;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;
import java.io.IOException;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import dev.sidereal.observatory.installer.VariantSelector.Edition;

final class ReleaseArchive {
    private ReleaseArchive() {}

    @SuppressWarnings("deprecation")
    static long version(Context context, Edition edition, File apk) throws IOException {
        String expected = edition == Edition.STANDARD ? BuildConfig.STANDARD_PACKAGE : BuildConfig.STANDALONE_PACKAGE;
        PackageManager packages = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = packages.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null || !expected.equals(archive.packageName) || archive.applicationInfo == null
                || archive.applicationInfo.minSdkVersion > Build.VERSION.SDK_INT) {
            throw new IOException("Incompatible release APK");
        }
        try {
            PackageInfo installer = packages.getPackageInfo(context.getPackageName(), flags);
            PackageInfo installed = packages.getPackageInfo(expected, flags);
            if (!acceptsSigner(archive, installer) || !acceptsSigner(archive, installed)) {
                throw new IOException("Release APK has an unexpected signer");
            }
        } catch (PackageManager.NameNotFoundException removed) {
            throw new IOException("The installed package changed during the update", removed);
        }
        if (!supportsAbi(apk, Arrays.asList(Build.SUPPORTED_ABIS))) throw new IOException("Unsupported release ABI");
        return Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static boolean acceptsSigner(PackageInfo candidate, PackageInfo trusted) {
        Signature[] current;
        Signature[] allowed;
        if (Build.VERSION.SDK_INT >= 28) {
            if (candidate.signingInfo == null || trusted.signingInfo == null) return false;
            current = trusted.signingInfo.getApkContentsSigners();
            if (candidate.signingInfo.hasMultipleSigners() || trusted.signingInfo.hasMultipleSigners()) {
                return equalSigners(current, candidate.signingInfo.getApkContentsSigners());
            }
            // A single-signer update may prove a rotation from the trusted key.
            allowed = candidate.signingInfo.getSigningCertificateHistory();
            return current != null && current.length == 1 && allowed != null && Arrays.asList(allowed).contains(current[0]);
        }
        return equalSigners(candidate.signatures, trusted.signatures);
    }

    private static boolean equalSigners(Signature[] left, Signature[] right) {
        return left != null && right != null && left.length > 0 && left.length == right.length
                && new HashSet<>(Arrays.asList(left)).equals(new HashSet<>(Arrays.asList(right)));
    }

    static boolean supportsAbi(File apk, List<String> supported) throws IOException {
        try (ZipFile zip = new ZipFile(apk)) {
            boolean hasLibraries = false;
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                String path = entries.nextElement().getName();
                if (!path.startsWith("lib/") || !path.endsWith(".so")) continue;
                int end = path.indexOf('/', 4);
                if (end <= 4) continue;
                hasLibraries = true;
                if (supported.contains(path.substring(4, end))) return true;
            }
            return !hasLibraries;
        }
    }
}
