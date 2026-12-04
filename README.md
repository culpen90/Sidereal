# Sidereal

Sidereal is an offline Android space sandbox. Start at Saturn, give it a moon, and watch that moon orbit. Every world you add becomes part of the running gravitational simulation.

<p><img src="docs/observatory.png" alt="Saturn in the observatory on Android" width="220"> <img src="docs/galaxy-encounter.png" alt="Two simulated galaxies approaching one another on Android" width="220"></p>

## Install

On Android 8 or newer, download [Sidereal-Installer.apk](https://github.com/culpen90/Sidereal/releases/latest/download/Sidereal-Installer.apk). The installer contains both simulator editions and works offline.

1. Install the downloaded APK, then open **Sidereal Installer**.
2. The installer tests your phone and selects an edition. If Android asks, enable **Allow from this source** for Sidereal Installer and return to the app.
3. Confirm **Install** in Android’s prompt, then open the simulator.

On a fresh install, the installer checks the active WebView version and tests whether it can render a Saturn scene with the simulator’s own code. Phones that pass with WebView 90 or newer get the standard edition. ARM64 phones with an older, missing or failing WebView get **Sidereal Standalone**, which includes GeckoView. The installer keeps a compatible edition you already use, so you can keep its saves. If neither edition can run, enable or update your phone’s WebView and try again.

### Updates and APK cleanup

With Sidereal Installer 1.0.2 or newer, open the installer to check for simulator updates. It can apply a newer bundled edition offline. When the installed edition is current with the bundle, the installer checks the latest stable GitHub release and shows the download size. Tap **Update** and confirm in Android’s install prompt. Updates install over the same edition and preserve its local saves. **Check for updates** retries a check, and **Open** launches the simulator even when the phone is offline.

The installer removes its temporary APKs after installation or cancellation and clears abandoned copies on later launches. To remove APKs you downloaded yourself, tap **Delete downloaded APKs…**, select the files in Android’s picker and confirm their names. Deleting a downloaded APK leaves the installed app and its saves in place.

## Fly and experiment

Use the arrows or **Choose a world** to pick a body. Give a planet a moon, give a star a planet, toss a comet, or change a world's gravity. **Nearby** frames local orbits and **Map** shows the whole system. You can pause while you build, change the speed, and use **Undo** to rewind your latest sandbox edit. **Change system** opens the presets and a generator for new planetary systems.

**Advanced tools** opens five stations on the same saved system. **Back to sandbox** returns to the simple controls.

| Station | What you can do |
| --- | --- |
| **Observe** | Drag or pinch the selected planet, switch to the system map, inspect orbital elements, compare bodies, or open **Observe signal** for simulated transit photometry and radial velocity. Pause to advance by a single hour. |
| **Systems** | Open one of six gravitational experiments or generate a repeatable planetary system. Add satellites on inclined or eccentric orbits, change mass or radius, and edit position and velocity vectors. The monitor reports conservation drift. |
| **Flight deck** | Start in **Free flight** and use **Speed up** or **Slow down** to change your orbit and spend propellant. You can also plan precise burns or choose a relay, rendezvous, survey or landing setup. The **Transfer planner** searches departure windows between planets, compares arrival and departure excess speeds, and replays the coast. |
| **Universe** | Adjust a galaxy encounter, trace a light ray near a black hole, evolve a star cluster on a Hertzsprung–Russell diagram, or change cosmological parameters and follow a photon through cosmic history. |
| **Logbook** | Save named system snapshots, restore experiments, transfer a planetary system as JSON and review system events and flight maneuvers. Both Android editions use the system document picker. |

Planetary experiments autosave locally. Switching presets keeps the last system in **Logbook → Previous system**. Spacecraft progress is saved per primary and mission. A system snapshot contains the gravitational experiment, its clock and the selected target. Each Universe instrument has its own controls and time scale.

## Physical models

- **Planetary dynamics.** A three-dimensional velocity Verlet integrator advances all pairwise gravitational interactions for up to 64 gravitating bodies. Encounter-aware substeps, swept finite-radius collision detection, and momentum-conserving mergers cover close passages. Extreme warp is limited by the integrator. The Solar System starts from approximate J2000 elements. Rotate the system map for perspective. Its Solar System distances are radially compressed for visibility.
- **Orbital flight.** Coast under a primary's gravity, spend finite propellant on maneuvers, and use continuous thrust for powered descent. The transfer planner uses single-revolution, prograde Lambert arcs and Kepler propagation from the current system state. It shows ideal heliocentric transfers and excess velocity relative to each planet. The spacecraft flight frame omits atmospheric aerodynamics and third-body perturbations.
- **Galaxy encounters.** Tracer stars orbit two moving cores in softened stellar and dark-matter potentials. This shows tidal distortion and how encounter geometry changes the disks. Gas hydrodynamics and individual stellar self-gravity are outside this model.
- **Stellar populations.** A seeded initial mass distribution, approximate lifetimes, luminosities, evolutionary branches and remnant prescriptions produce an interactive population. These are simplified single-star tracks.
- **Relativity and cosmology.** The black-hole instrument integrates null geodesics in Schwarzschild spacetime. The cosmology instrument integrates the Friedmann expansion history with matter, radiation, curvature and a cosmological constant.
- **Observational signals.** A projected two-body ellipse, uniform emitting disk and dark companion produce an idealized transit and the primary's radial-velocity curve. Viewing inclination and body properties affect the signal.

The planetary parameters and orbital seeds use [JPL physical parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [JPL's approximate planetary positions](https://ssd.jpl.nasa.gov/planets/approx_pos.html). Earth's procedural surface uses the public-domain [Natural Earth land outlines](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/). Planet imagery, ring profiles and the other surface maps are generated locally and included in the APK.

## Build and check

The project uses the Gradle wrapper and the Android SDK. The standard app uses the framework WebView. The standalone build uses Android SDK 37.2 and a pinned ARM64 Mozilla GeckoView. Node.js 22 or newer runs the physics regression suite.

```sh
./gradlew :installer:assembleDebug :installer:testDebugUnitTest
npm test
```

The installer build packages both simulator APKs automatically. To try the debug build, run `adb install -r installer/build/outputs/apk/debug/installer-debug.apk` and open Sidereal Installer. For a signed release, set `SIDEREAL_KEYSTORE` and `SIDEREAL_STORE_PASSWORD` for the `sidereal` key alias and run `./gradlew :installer:assembleRelease`. The signed installer is written to `installer/build/outputs/apk/release/installer-release.apk`.

The debug installer uses its bundled editions. For production updates, use a stable numeric release tag such as `v1.2.0`, set the installer version name to match, and increase the Android version code of each updated package. Publish the signed `Sidereal-Installer.apk` as before. To give users a smaller download, the release can also include `Sidereal-<version>.apk` or `Sidereal-Standalone-ARM64-<version>.apk`. The updater prefers the matching individual APK and verifies the download digest, package identity and signing certificates before opening Android’s installer.

The standalone renderer is Mozilla GeckoView 161.0.20261130185826. Mozilla publishes its license notices in the bundled engine and provides the [Java source archive for this GeckoView build](https://maven.mozilla.org/maven2/org/mozilla/geckoview/geckoview-arm64-v8a/161.0.20261130185826/geckoview-arm64-v8a-161.0.20261130185826-sources.jar).

The simulator's plain JavaScript modules and assets live in `app/src/main/assets`. They also run in a modern desktop browser when served over localhost. Rebuilding the Android packages does not require regenerating the surface textures.
