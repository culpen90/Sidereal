package dev.sidereal.observatory.installer;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import javax.net.ssl.HttpsURLConnection;

import dev.sidereal.observatory.installer.VariantSelector.Edition;

final class ReleaseUpdates {
    private static final String LATEST = "https://api.github.com/repos/culpen90/Sidereal/releases/latest";
    private static final String DOWNLOAD = "https://github.com/culpen90/Sidereal/releases/download/";
    private static final String BUNDLE_NAME = "Sidereal-Installer.apk";
    private static final Pattern VERSION = Pattern.compile("[0-9]{1,9}(?:\\.[0-9]{1,9}){0,3}");
    private static final int MAX_METADATA = 1024 * 1024;
    private static final long MAX_APK = 512L * 1024 * 1024;

    static final class Asset {
        final String name;
        final String versionName;
        final long size;
        final String key;
        final URL url;

        Asset(String name, String versionName, long size, String digest, URL url) {
            this.name = name;
            this.versionName = versionName;
            this.size = size;
            this.key = digest;
            this.url = url;
        }
    }

    private ReleaseUpdates() {}

    static Asset find(Edition edition, String installedVersionName) throws IOException {
        HttpsURLConnection connection = open(new URL(LATEST));
        try (InputStream body = connection.getInputStream()) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            copy(body, buffer, MAX_METADATA);
            JSONObject release = new JSONObject(buffer.toString(StandardCharsets.UTF_8.name()));
            if (release.getBoolean("draft") || release.getBoolean("prerelease")) return null;
            String tag = release.getString("tag_name");
            String releaseVersion = tag.startsWith("v") ? tag.substring(1) : tag;
            if (!isVersion(releaseVersion)) throw new IOException("Unrecognized Sidereal release tag");
            JSONArray entries = release.getJSONArray("assets");
            List<Asset> assets = new ArrayList<>();
            for (int index = 0; index < entries.length(); index++) {
                JSONObject entry = entries.getJSONObject(index);
                if (!"uploaded".equals(entry.getString("state"))) continue;
                String name = entry.getString("name");
                String version = editionVersion(edition, name);
                if (BUNDLE_NAME.equals(name)) version = releaseVersion;
                if (version == null) continue;
                assets.add(new Asset(name, version, entry.getLong("size"),
                        entry.optString("digest"), new URL(DOWNLOAD + tag + "/" + name)));
            }
            return choose(assets, installedVersionName, releaseVersion, BuildConfig.VERSION_NAME);
        } catch (JSONException malformed) {
            throw new IOException("Unreadable GitHub release", malformed);
        } finally {
            connection.disconnect();
        }
    }

    static String editionVersion(Edition edition, String name) {
        String prefix = edition == Edition.STANDARD ? "Sidereal-" : "Sidereal-Standalone-ARM64-";
        if (edition == Edition.UNSUPPORTED || !name.startsWith(prefix) || !name.endsWith(".apk")) return null;
        String version = name.substring(prefix.length(), name.length() - 4);
        return isVersion(version) ? version : null;
    }

    private static boolean isVersion(String version) {
        return version != null && VERSION.matcher(version).matches();
    }

    private static int compareVersions(String first, String second) {
        String[] a = first.split("\\.");
        String[] b = second.split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int left = i < a.length ? Integer.parseInt(a[i]) : 0;
            int right = i < b.length ? Integer.parseInt(b[i]) : 0;
            if (left != right) return Integer.compare(left, right);
        }
        return 0;
    }

    // A release can publish just the installer. Only fetch its 100+ MB bundle
    // when that installer is newer than the one supplying our offline APKs.
    static Asset choose(List<Asset> assets, String installed, String release, String installer) throws IOException {
        boolean newerBundle = compareVersions(release, installer) > 0;
        Asset direct = null;
        Asset bundle = null;
        for (Asset asset : assets) {
            if (BUNDLE_NAME.equals(asset.name)) bundle = asset;
            else if (direct == null || compareVersions(asset.versionName, direct.versionName) > 0) direct = asset;
        }
        Asset selected = direct;
        if (direct == null) {
            if (!newerBundle) return null;
            selected = bundle;
        } else if (isVersion(installed)) {
            int comparison = compareVersions(direct.versionName, installed);
            if (comparison < 0 || (comparison == 0 && !newerBundle)) return null;
        }
        if (selected == null) {
            if (newerBundle) throw new IOException("The release has no compatible APK");
            return null;
        }
        if (selected.size <= 0 || selected.size > MAX_APK || !selected.key.matches("sha256:[0-9a-f]{64}")) {
            throw new IOException("Missing or invalid APK size or digest");
        }
        return selected;
    }

    static long download(Context context, Edition edition, Asset asset, File target) throws IOException {
        boolean bundled = BUNDLE_NAME.equals(asset.name);
        StagedApks files = new StagedApks(context.getCacheDir());
        File incoming = bundled ? files.create() : target;
        try {
            HttpsURLConnection connection = open(asset.url);
            try (InputStream in = connection.getInputStream()) {
                writeVerified(in, incoming, asset);
            } finally {
                connection.disconnect();
            }
            if (bundled) extract(incoming, edition, target);
            return ReleaseArchive.version(context, edition, target);
        } finally {
            if (bundled) files.discard(incoming);
        }
    }

    private static HttpsURLConnection open(URL url) throws IOException {
        for (int redirects = 0; redirects <= 5; redirects++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                    !("api.github.com".equals(host) || "github.com".equals(host) || host.endsWith(".githubusercontent.com"))) {
                throw new IOException("Unexpected release host");
            }
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("User-Agent", "Sidereal-Installer/" + BuildConfig.VERSION_NAME);
            try {
                int status = connection.getResponseCode();
                if (status == 200) return connection;
                String location = connection.getHeaderField("Location");
                if (status < 300 || status >= 400 || location == null) {
                    throw new IOException("GitHub returned HTTP " + status);
                }
                url = new URL(url, location);
            } catch (IOException failure) {
                connection.disconnect();
                throw failure;
            }
            connection.disconnect();
        }
        throw new IOException("Too many release redirects");
    }

    static void writeVerified(InputStream input, File target, Asset asset) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
        try (FileOutputStream file = new FileOutputStream(target)) {
            long written = copy(new java.security.DigestInputStream(input, digest), file, asset.size);
            if (written != asset.size || !asset.key.equals("sha256:" + hex(digest.digest()))) {
                throw new IOException("Release APK failed verification");
            }
        }
    }

    static void extract(File bundle, Edition edition, File target) throws IOException {
        String path = edition == Edition.STANDARD ? "assets/standard.apk" : "assets/standalone.apk";
        try (ZipFile archive = new ZipFile(bundle)) {
            ZipEntry apk = archive.getEntry(path);
            if (apk == null || apk.getSize() <= 0 || apk.getSize() > MAX_APK) throw new IOException("Missing edition APK");
            try (InputStream in = archive.getInputStream(apk); FileOutputStream file = new FileOutputStream(target)) {
                if (copy(in, file, apk.getSize()) != apk.getSize()) throw new IOException("Incomplete edition APK");
            }
        }
    }

    private static long copy(InputStream input, java.io.OutputStream output, long limit) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
            total += count;
            if (total > limit) throw new IOException("Release exceeds expected size");
            output.write(buffer, 0, count);
        }
        return total;
    }

    private static String hex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            result.append(Character.forDigit((value & 0xff) >> 4, 16));
            result.append(Character.forDigit(value & 0xf, 16));
        }
        return result.toString();
    }
}
