package dev.sidereal.observatory.installer;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/** Owns temporary APKs in the installer's private cache/editions directory. */
final class StagedApks {
    private static final String PREFIX = "staged-";
    private static final String PENDING = ".pending";
    private static final long PROMPT_GRACE_MS = TimeUnit.DAYS.toMillis(1);
    private static final Set<File> IN_USE = new HashSet<>();

    private final File directory;

    StagedApks(File cacheDir) {
        directory = new File(cacheDir, "editions").getAbsoluteFile();
    }

    File create() throws IOException {
        synchronized (IN_USE) {
            Files.createDirectories(directory.toPath());
            if (!isStagingDirectory()) throw new IOException("Invalid APK staging directory");
            File file = File.createTempFile(PREFIX, ".apk", directory);
            IN_USE.add(file);
            return file;
        }
    }

    File restore(String name) {
        if (name == null || !name.equals(new File(name).getName()) || !isApkName(name)) return null;
        synchronized (IN_USE) {
            File file = new File(directory, name);
            if (!isStagingDirectory() || !isRegularFile(file)) return null;
            IN_USE.add(file);
            return file;
        }
    }

    // Android can still be reading the content URI after our process goes away.
    void handedOff(File file) throws IOException {
        synchronized (IN_USE) {
            if (!owns(file) || !IN_USE.contains(file) || !isRegularFile(file)) {
                throw new IOException("Staged APK is unavailable");
            }
            Files.createFile(markerFor(file).toPath());
        }
    }

    // The activity was destroyed while Android owned the prompt. Its saved state
    // reacquires the file when restored. The marker covers the interval between.
    void release(File file) {
        synchronized (IN_USE) {
            IN_USE.remove(file);
        }
    }

    void discard(File file) {
        synchronized (IN_USE) {
            IN_USE.remove(file);
            if (owns(file) && isStagingDirectory()) {
                markerFor(file).delete();
                file.delete();
            }
        }
    }

    int clean() {
        synchronized (IN_USE) {
            File[] files = isStagingDirectory() ? directory.listFiles() : null;
            if (files == null) return 0;
            long cutoff = System.currentTimeMillis() - PROMPT_GRACE_MS;
            int removed = 0;
            for (File file : files) {
                String name = file.getName();
                if (name.endsWith(PENDING)) {
                    String apkName = name.substring(0, name.length() - PENDING.length());
                    if (isApkName(apkName) && !isRegularFile(new File(directory, apkName))) file.delete();
                    continue;
                }
                if (!isApkName(name) || !isRegularFile(file) || IN_USE.contains(file)) continue;
                File marker = markerFor(file);
                if (isRegularFile(marker) && marker.lastModified() >= cutoff) continue;
                // Previous installer versions had no handoff marker.
                if (!name.startsWith(PREFIX) && file.lastModified() >= cutoff) continue;
                if (file.delete()) {
                    marker.delete();
                    removed++;
                }
            }
            return removed;
        }
    }

    private static boolean isApkName(String name) {
        return (name.startsWith(PREFIX) || name.startsWith("sidereal-")) && name.endsWith(".apk")
                || name.equals("standard.apk") || name.equals("standalone.apk");
    }

    private boolean owns(File file) {
        return file != null && directory.equals(file.getParentFile()) && isApkName(file.getName());
    }

    private boolean isStagingDirectory() {
        return Files.isDirectory(directory.toPath(), LinkOption.NOFOLLOW_LINKS);
    }

    private static boolean isRegularFile(File file) {
        return Files.isRegularFile(file.toPath(), LinkOption.NOFOLLOW_LINKS);
    }

    private static File markerFor(File file) {
        return new File(file.getParentFile(), file.getName() + PENDING);
    }
}
