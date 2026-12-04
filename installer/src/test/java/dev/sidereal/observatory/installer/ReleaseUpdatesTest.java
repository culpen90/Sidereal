package dev.sidereal.observatory.installer;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import dev.sidereal.observatory.installer.ReleaseUpdates.Asset;

import static dev.sidereal.observatory.installer.VariantSelector.Edition.STANDALONE;
import static dev.sidereal.observatory.installer.VariantSelector.Edition.STANDARD;
import static org.junit.Assert.*;

public final class ReleaseUpdatesTest {
    private static final String DIGEST = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    @Rule public TemporaryFolder temp = new TemporaryFolder();

    @Test public void matchesExactEditionAndNumericVersion() {
        assertEquals("1.0.0", ReleaseUpdates.editionVersion(STANDARD, "Sidereal-1.0.0.apk"));
        assertEquals("2.3", ReleaseUpdates.editionVersion(STANDALONE, "Sidereal-Standalone-ARM64-2.3.apk"));
        assertNull(ReleaseUpdates.editionVersion(STANDARD, "Sidereal-Standalone-ARM64-2.3.apk"));
        assertNull(ReleaseUpdates.editionVersion(STANDALONE, "Sidereal-Standalone-X86-2.3.apk"));
        assertNull(ReleaseUpdates.editionVersion(STANDARD, "Sidereal-Installer.apk"));
        assertNull(ReleaseUpdates.editionVersion(STANDARD, "Sidereal-../1.2.apk"));
    }

    @Test public void prefersNewerEditionApkAndSkipsOlderEdition() throws Exception {
        Asset direct = new Asset("Sidereal-1.10.apk", "1.10", 3, DIGEST, null);
        Asset bundle = new Asset("Sidereal-Installer.apk", "1.10", 100, DIGEST, null);
        assertSame(direct, ReleaseUpdates.choose(Arrays.asList(bundle, direct), "1.9.0", "1.10", "1.0"));
        assertNull(ReleaseUpdates.choose(Arrays.asList(bundle, direct), "1.11", "1.10", "1.0"));
        assertNull(ReleaseUpdates.choose(Arrays.asList(bundle, direct), "1.10.0", "1.10", "1.10.0"));
        // The display version can stay the same in a newer release with a higher Android code.
        assertSame(direct, ReleaseUpdates.choose(Arrays.asList(bundle, direct), "1.10.0", "1.10", "1.9"));
    }

    @Test public void installerOnlyReleaseIsApplicableOnceItAdvances() throws Exception {
        Asset bundle = new Asset("Sidereal-Installer.apk", "1.0.1", 100, DIGEST, null);
        assertNull(ReleaseUpdates.choose(Collections.singletonList(bundle), "1", "1.0.1", "1.0.1"));
        assertSame(bundle, ReleaseUpdates.choose(Collections.singletonList(bundle), "1", "1.0.1", "1.0.0"));
        Asset noDigest = new Asset(bundle.name, bundle.versionName, bundle.size, "", null);
        assertThrows(IOException.class, () -> ReleaseUpdates.choose(Collections.singletonList(noDigest), "1", "1.0.1", "1"));
    }

    @Test public void requiresExactLengthAndSha256() throws Exception {
        File target = temp.newFile();
        Asset asset = new Asset("Sidereal-1.2.apk", "1.2", 3, DIGEST, null);
        ReleaseUpdates.writeVerified(stream("abc"), target, asset);
        assertEquals("abc", new String(Files.readAllBytes(target.toPath()), StandardCharsets.UTF_8));
        assertThrows(IOException.class, () -> ReleaseUpdates.writeVerified(stream("abd"), target, asset));
        assertThrows(IOException.class, () -> ReleaseUpdates.writeVerified(stream("ab"), target, asset));
        assertThrows(IOException.class, () -> ReleaseUpdates.writeVerified(stream("abcd"), target, asset));
    }

    @Test public void extractsOnlyTheChosenEditionAndRejectsMissingEntry() throws Exception {
        File zip = temp.newFile();
        File target = temp.newFile();
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(zip))) {
            entry(out, "assets/standalone.apk", "standalone");
            entry(out, "assets/standard.apk", "standard");
        }
        ReleaseUpdates.extract(zip, STANDALONE, target);
        assertArrayEquals("standalone".getBytes(StandardCharsets.UTF_8), Files.readAllBytes(target.toPath()));
        ReleaseUpdates.extract(zip, STANDARD, target);
        assertArrayEquals("standard".getBytes(StandardCharsets.UTF_8), Files.readAllBytes(target.toPath()));
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(zip))) {
            entry(out, "unrelated/standalone.apk", "other");
        }
        assertThrows(IOException.class, () -> ReleaseUpdates.extract(zip, STANDALONE, target));
    }

    @Test public void permitsPortableOrMatchingNativeCodeOnly() throws Exception {
        File apk = temp.newFile();
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(apk))) {
            entry(out, "assets/sim.js", "app");
        }
        assertTrue(ReleaseArchive.supportsAbi(apk, Collections.singletonList("x86_64")));
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(apk))) {
            entry(out, "lib/arm64-v8a/libengine.so", "engine");
        }
        assertTrue(ReleaseArchive.supportsAbi(apk, Arrays.asList("arm64-v8a", "armeabi-v7a")));
        assertFalse(ReleaseArchive.supportsAbi(apk, Collections.singletonList("x86_64")));
    }

    private static ByteArrayInputStream stream(String text) {
        return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
    }

    private static void entry(ZipOutputStream zip, String path, String text) throws IOException {
        zip.putNextEntry(new ZipEntry(path));
        zip.write(text.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }
}
