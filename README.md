# Sidereal

Sidereal is an offline Android space simulator. Start in orbit around Saturn, then use the five stations to explore space from a lunar landing to the expansion of the Universe.

<p><img src="docs/observatory.png" alt="Saturn in the observatory on Android" width="220"> <img src="docs/galaxy-encounter.png" alt="Two simulated galaxies approaching one another on Android" width="220"></p>

## Install

Download either signed APK from the [Sidereal v1.0 release](https://github.com/culpen90/Sidereal/releases/tag/v1.0). The release includes SHA-256 checksums for both downloads.

Choose the standard APK for Android 8 or later with Android System WebView 90 or newer. On an ARM64 device with an older or missing WebView, install **Sidereal Standalone**. The standalone edition includes GeckoView and has its own save storage. Both editions use the same simulation assets.

## Fly and experiment

| Station | What you can do |
| --- | --- |
| **Observe** | Drag or pinch the selected planet, switch to the system map, inspect orbital elements, compare bodies, or open **Observe signal** for simulated transit photometry and radial velocity. Pause to advance by a single hour. |
| **Systems** | Open one of six gravitational experiments or generate a repeatable planetary system. Add satellites on inclined or eccentric orbits, change mass or radius, and edit position and velocity vectors. The monitor reports conservation drift. |
| **Flight deck** | Plan burns, change planes, deploy a relay, rendezvous with a station or land on an airless world. Start with **Load guidance** to see a suggested maneuver. The **Transfer planner** searches departure windows between planets, compares arrival and departure excess speeds, and replays the coast. |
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
./gradlew :app:assembleDebug
./gradlew :standalone:assembleDebug
npm test
```

Open the project in Android Studio or install a built APK with `adb install -r path/to.apk`. For signed release builds, set `SIDEREAL_KEYSTORE` and `SIDEREAL_STORE_PASSWORD` with the `sidereal` key alias, then run `./gradlew :app:assembleRelease :standalone:assembleRelease`. Signing credentials are kept outside the project.

The standalone renderer is Mozilla GeckoView 161.0.20261130185826. Mozilla publishes its license notices in the bundled engine and provides the [Java source archive for this GeckoView build](https://maven.mozilla.org/maven2/org/mozilla/geckoview/geckoview-arm64-v8a/161.0.20261130185826/geckoview-arm64-v8a-161.0.20261130185826-sources.jar).

The simulator's plain JavaScript modules and assets live in `app/src/main/assets`. They also run in a modern desktop browser when served over localhost. Rebuilding the Android packages does not require regenerating the surface textures.
