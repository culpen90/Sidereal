package dev.sidereal.observatory.installer;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.nio.file.FileSystemException;
import java.nio.file.Files;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeNoException;

public class StagedApksTest {
    @Rule public TemporaryFolder cache = new TemporaryFolder();

    @Test public void cleansInterruptedCopiesWithoutTouchingConcurrentWork() throws IOException {
        StagedApks first = new StagedApks(cache.getRoot());
        StagedApks second = new StagedApks(cache.getRoot());
        File active = first.create();
        File interrupted = second.create();
        assertNotEquals(active, interrupted);
        second.release(interrupted);
        assertEquals(1, second.clean());
        assertFalse(interrupted.exists());
        assertTrue(active.exists());
        first.discard(active);
        assertEquals(0, active.getParentFile().list().length);
    }

    @Test public void restoredPromptSurvivesCleanupUntilItCompletes() throws IOException {
        StagedApks oldActivity = new StagedApks(cache.getRoot());
        File apk = oldActivity.create();
        oldActivity.handedOff(apk);
        oldActivity.release(apk);
        StagedApks newActivity = new StagedApks(cache.getRoot());
        assertEquals(0, newActivity.clean());
        File restored = newActivity.restore(apk.getName());
        assertEquals(apk, restored);
        makeOld(new File(apk.getPath() + ".pending"));
        assertEquals(0, newActivity.clean());
        newActivity.discard(restored);
        assertEquals(0, apk.getParentFile().list().length);
    }

    @Test public void cleansAbandonedPromptsAndKnownApksFromEarlierInstallers() throws IOException {
        StagedApks store = new StagedApks(cache.getRoot());
        File abandoned = store.create();
        File directory = abandoned.getParentFile();
        store.handedOff(abandoned);
        store.release(abandoned);
        makeOld(new File(abandoned.getPath() + ".pending"));
        for (String legacyName : new String[]{"sidereal-123.apk", "standard.apk", "standalone.apk"}) {
            File legacy = new File(directory, legacyName);
            assertTrue(legacy.createNewFile());
            makeOld(legacy);
        }
        File unrelated = new File(directory, "other.apk");
        assertTrue(unrelated.createNewFile());
        makeOld(unrelated);
        File outside = cache.newFile("standard.apk");
        makeOld(outside);
        assertNull(store.restore("../standard.apk"));
        store.discard(outside);
        assertEquals(4, store.clean());
        assertTrue(outside.exists());
        assertTrue(unrelated.exists());
        assertEquals(1, directory.list().length);
        assertEquals(0, store.clean());
    }

    @Test public void ignoresSharedStorageEvenWhenStagingDirectoryIsASymlink() throws IOException {
        File elsewhere = cache.newFolder("elsewhere");
        File foreign = new File(elsewhere, "standard.apk");
        assertTrue(foreign.createNewFile());
        makeOld(foreign);
        try {
            Files.createSymbolicLink(new File(cache.getRoot(), "editions").toPath(), elsewhere.toPath());
        } catch (UnsupportedOperationException | FileSystemException unavailable) {
            assumeNoException("Symbolic links are unavailable in this test environment", unavailable);
        }
        StagedApks store = new StagedApks(cache.getRoot());
        assertNull(store.restore("standard.apk"));
        assertEquals(0, store.clean());
        assertTrue(foreign.exists());
    }

    private static void makeOld(File file) {
        assertTrue(file.setLastModified(System.currentTimeMillis() - TimeUnit.DAYS.toMillis(2)));
    }
}
