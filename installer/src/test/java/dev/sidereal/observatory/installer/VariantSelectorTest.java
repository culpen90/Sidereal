package dev.sidereal.observatory.installer;

import org.junit.Test;

import static dev.sidereal.observatory.installer.VariantSelector.Edition.STANDALONE;
import static dev.sidereal.observatory.installer.VariantSelector.Edition.STANDARD;
import static dev.sidereal.observatory.installer.VariantSelector.Edition.UNSUPPORTED;
import static dev.sidereal.observatory.installer.VariantSelector.meetsWebViewMinimum;
import static dev.sidereal.observatory.installer.VariantSelector.select;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class VariantSelectorTest {
    private static final String[] ARM64 = {"arm64-v8a", "armeabi-v7a"};
    private static final String[] ARM32 = {"armeabi-v7a"};
    private static final String[] X86 = {"x86_64", "x86"};

    @Test public void onlySupportedWebViewsAreCandidatesForTheRenderTest() {
        assertTrue(meetsWebViewMinimum("90.0.4430.91"));
        assertTrue(meetsWebViewMinimum("161"));
        assertFalse(meetsWebViewMinimum("89.0.4389.0"));
        assertFalse(meetsWebViewMinimum(null));
        assertFalse(meetsWebViewMinimum("preview"));
    }

    @Test public void workingRendererSelectsStandardOnAnyArchitecture() {
        assertEquals(STANDARD, select(true, ARM64, false, false));
        assertEquals(STANDARD, select(true, ARM32, false, false));
        assertEquals(STANDARD, select(true, X86, false, false));
    }

    @Test public void missingOrFailedRendererRequiresAnArm64Fallback() {
        assertEquals(STANDALONE, select(false, ARM64, false, false));
        assertEquals(STANDALONE, select(false, new String[]{"x86_64", "arm64-v8a"}, false, false));
        assertEquals(UNSUPPORTED, select(false, ARM32, false, false));
        assertEquals(UNSUPPORTED, select(false, X86, true, true));
    }

    @Test public void keepCompatibleInstalledEditionAndIgnoreIncompatibleOnes() {
        assertEquals(STANDALONE, select(true, ARM64, false, true));
        assertEquals(STANDARD, select(true, ARM64, true, true));
        assertEquals(STANDARD, select(true, X86, false, true));
        assertEquals(STANDALONE, select(false, ARM64, true, false));
    }
}
