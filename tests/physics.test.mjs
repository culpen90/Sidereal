import test from 'node:test';
import assert from 'node:assert/strict';
import { AU_KM, G, MAX_BODIES, SCENARIOS, Simulation } from '../app/src/main/assets/sim.js';

const distance = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));
function near(actual, expected, tolerance) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} differs from ${expected} by over ${tolerance}`,
  );
}

function evolve(sim, days) {
  const end = sim.time + days;
  let frames = 0;
  while (sim.time < end - 1e-10) {
    assert.ok(++frames < 200000, 'clock advanced within the simulation budget');
    assert.ok(sim.step(Math.min(5, end - sim.time)) > 0);
  }
}

function unitWorld() {
  return Simulation.restore({
    version: 1,
    scenarioId: 'solar',
    time: 0,
    bodies: [
      {
        id: 'primary',
        name: 'Primary',
        type: 'rocky',
        color: '#ffffff',
        parentId: null,
        mass: 1,
        radiusKm: 6371,
        position: [0, 0, 0],
        velocity: [0, 0, 0],
      },
    ],
  });
}

test('Solar seed reproduces basic Earth, Mercury and Moon orbital elements in 3D', () => {
  const sim = new Simulation('solar');
  assert.equal(sim.bodies.length, 10);
  assert.equal(sim.getBody('moon').parentId, 'earth');
  const earth = sim.orbit('earth'),
    moon = sim.orbit('moon');
  near(earth.period, 365.25, 1);
  near((earth.speed * AU_KM) / 86400, 30.3, 0.2);
  near(moon.period, 27.32, 0.15);
  near(moon.eccentricity, 0.0549, 1e-10);
  near(sim.orbit('mercury').inclination, 7.005, 0.005);
  near(moon.inclination, 5.145, 0.001);
  assert.equal(sim.orbit('sun'), null);
  assert.ok(Math.hypot(...sim.diagnostics().barycenter) < 1e-15);
});

test('century-scale interaction keeps the Moon bound and barycentric momentum conserved', () => {
  const sim = new Simulation('solar');
  evolve(sim, 365.25 * 100);
  assert.equal(sim.events.length, 0);
  assert.ok(sim.orbit('moon').period > 25 && sim.orbit('moon').period < 30);
  assert.ok(sim.orbit('earth').eccentricity < 0.03);
  const diagnostics = sim.diagnostics();
  assert.ok(Math.abs(diagnostics.relativeEnergyDrift) < 5e-5);
  assert.ok(diagnostics.relativeAngularMomentumDrift < 1e-10);
  assert.ok(Math.hypot(...diagnostics.momentum) < 1e-10);
  for (const b of sim.bodies) assert.ok(b.trail.length <= 192);
});

test('large warp requests respect the step budget for the fast Galilean moons', () => {
  const sim = new Simulation('moons');
  const actual = sim.step(10000);
  assert.ok(actual > 0 && actual < 3);
  near(actual, sim.time, 1e-12);
  evolve(sim, 180);
  near(sim.orbit('io').period, 1.77, 0.04);
  near(sim.orbit('callisto').period, 16.69, 0.3);
  assert.equal(sim.events.length, 0);
});

test('all scenarios resume from an independent JSON snapshot', () => {
  for (const { id } of SCENARIOS) {
    const sim = new Simulation(id);
    sim.step(0.3);
    const snap = sim.serialize();
    const restored = Simulation.restore(JSON.parse(JSON.stringify(snap)));
    assert.deepEqual(sim.serialize(), restored.serialize());
    restored.step(1.37);
    assert.equal(sim.time, 0.3);
    sim.step(1.37);
    assert.deepEqual(sim.serialize(), restored.serialize());
    snap.bodies[0].velocity[2] = 100;
    assert.notEqual(sim.bodies[0].velocity[2], 100);
    assert.equal(sim.orbitPath('missing').length, 0);
  }
});

test('an inclined eccentric insertion has the requested periapsis, plane and conic', () => {
  const sim = unitWorld();
  const orb = sim.addOrbiter({
    parentId: 'primary',
    name: 'Nereid',
    distance: 0.002,
    eccentricity: 0.3,
    inclination: 72,
    phase: 53,
    mass: 0.01,
    radiusKm: 1700,
  });
  const metrics = sim.orbit(orb.id);
  near(metrics.inclination, 72, 1e-10);
  near(metrics.periapsis, 0.002, 1e-12);
  near(metrics.eccentricity, 0.3, 1e-10);
  near(metrics.apoapsis, (0.002 / 0.7) * 1.3, 1e-12);
  const points = sim.orbitPath(orb.id, 48);
  assert.equal(points.length, 49);
  assert.ok(distance(points[0], points[48]) < 1e-12);
  assert.ok(distance(points[24], orb.position) < 1e-12);
  const primary = sim.getBody('primary');
  evolve(sim, metrics.period);
  assert.ok(
    distance(
      orb.position.map((x, i) => x - primary.position[i]),
      points[24],
    ) < 0.00004,
  );
});

test('parabolic and hyperbolic trajectories have finite open paths and no period', () => {
  for (const eccentricity of [1, 1.45]) {
    const sim = unitWorld();
    const body = sim.addOrbiter({
      parentId: 'primary',
      name: 'Visitor',
      distance: 0.004,
      eccentricity,
      mass: 0.001,
    });
    const orbit = sim.orbit(body.id);
    assert.equal(orbit.period, null);
    assert.equal(orbit.apoapsis, null);
    assert.ok(Math.abs(orbit.eccentricity - eccentricity) < 1e-12);
    const path = sim.orbitPath(body.id, 48);
    assert.ok(path.flat().every(Number.isFinite));
    assert.ok(distance(path[0], path.at(-1)) > 0.004);
  }
});

test('collision merges preserve momentum and volume, repair parents and reset conservation diagnostics', () => {
  const sim = unitWorld();
  const b = sim.addBody({
    id: 'globe',
    name: 'Globe',
    type: 'rocky',
    mass: 2,
    radiusKm: 6400,
    color: '#44ccaa',
    position: [0, 0, 0],
    velocity: [0, 0, 0.0001],
    parentId: 'primary',
  });
  const c = sim.addOrbiter({ parentId: 'primary', name: 'Moon', distance: 0.03, mass: 1e-6 });
  const before = sim.diagnostics();
  sim.step(0.01);
  assert.equal(sim.getBody('primary'), null);
  assert.equal(b.parentId, null);
  assert.equal(c.parentId, b.id);
  near(b.mass, 3, 1e-12);
  near(b.radiusKm, Math.cbrt(6371 ** 3 + 6400 ** 3), 1e-9);
  assert.equal(sim.events.at(-1).text, 'Primary collided with Globe');
  const after = sim.diagnostics();
  assert.ok(distance(before.momentum, after.momentum) < 1e-15);
  assert.ok(Math.abs(after.relativeEnergyDrift) < 1e-10);
  assert.deepEqual(sim.serialize(), Simulation.restore(sim.serialize()).serialize());
});

test('finite-radius grazing impact is detected between two endpoints outside contact', () => {
  const sim = unitWorld();
  sim.editBody('primary', { mass: 1e-12, radiusKm: 100 });
  const radius = 200 / AU_KM;
  const fast = sim.addBody({
    id: 'fast',
    name: 'Skimmer',
    type: 'asteroid',
    mass: 1e-14,
    radiusKm: 100,
    position: [-0.059 * radius, 0.999 * radius, 0],
    velocity: [radius, 0, 0],
    color: '#aaaaaa',
  });
  // At t=0 and t=.118 the two sphere centers are just outside the contact radius.
  assert.ok(Math.hypot(...fast.position) > radius);
  assert.ok(Math.hypot(fast.position[0] + fast.velocity[0] * 0.118, fast.position[1]) > radius);
  sim.step(0.118);
  assert.equal(sim.bodies.length, 1);
  assert.match(sim.events.at(-1).text, /collided/);
});

test('invalid edits are atomic, saves reject duplicate IDs, cycles and nonfinite coordinates', () => {
  const sim = new Simulation();
  const before = sim.serialize();
  assert.throws(() => sim.editBody('earth', { name: 'Renamed', mass: -1 }), /mass/);
  assert.deepEqual(sim.serialize(), before);
  assert.throws(() => sim.addOrbiter({ name: 'Inside', parentId: 'earth', distance: 1e-9 }), /inside/);
  for (const mutate of [
    (s) => {
      s.bodies[1].id = s.bodies[0].id;
    },
    (s) => {
      s.bodies[0].parentId = 'earth';
    },
    (s) => {
      s.bodies[1].velocity[1] = NaN;
    },
    (s) => {
      s.bodies[1].parentId = 'absent';
    },
  ]) {
    const save = sim.serialize();
    mutate(save);
    assert.throws(() => Simulation.restore(save));
  }
  assert.equal(sim.step(-1), 0);
  assert.equal(sim.step(Infinity), 0);
  assert.equal(sim.removeBody('missing'), false);
  assert.equal(sim.removeBody('earth'), true);
  assert.equal(sim.getBody('moon').parentId, 'sun');
  assert.equal(sim.diagnostics().relativeEnergyDrift, 0);
});

test('64-body limit, body lookup, unique generated names and zero-speed radial degeneracy', () => {
  const sim = unitWorld();
  for (let i = 1; i < MAX_BODIES; i++) {
    sim.addOrbiter({ parentId: 'primary', distance: i, name: 'Duplicate', mass: 1e-10, phase: i * 7 });
  }
  assert.ok(sim.getBody('duplicate-63'));
  assert.throws(() => sim.addOrbiter({ parentId: 'primary', distance: 1, name: 'Too many' }), /64/);
  sim.editBody('duplicate', { velocity: [0, 0, 0] });
  assert.deepEqual(sim.orbitPath('duplicate'), []);
  near(sim.orbit('duplicate').energy, -G * (1 + 1e-10), 1e-19);
});

test('figure-eight stars exchange tracks every third-period and return after a complete period', () => {
  const sim = new Simulation('eight');
  const start = sim.bodies.map((b) => b.position.slice());
  const period = 6.32591398 * Math.sqrt(0.34 ** 3 / (G * sim.bodies[0].mass));
  assert.ok(sim.bodies.every((b) => b.trail.length >= 175));
  evolve(sim, period / 3);
  for (let i = 0; i < 3; i++) assert.ok(distance(sim.bodies[i].position, start[(i + 2) % 3]) < 0.001);
  evolve(sim, (2 * period) / 3);
  for (let i = 0; i < 3; i++) assert.ok(distance(sim.bodies[i].position, start[i]) < 0.001);
  assert.equal(sim.events.length, 0);
});

test('Trojan bodies librate about the leading and trailing triangular regions over 20 giant orbits', () => {
  const sim = new Simulation('trojans');
  const period = sim.orbit('ochre').period;
  const angle = (id) => {
    const a = sim.getBody('cairn').position,
      b = sim.getBody(id).position;
    return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  };
  const observed = sim.bodies.slice(2).map(() => []);
  for (let i = 0; i < 500; i++) {
    evolve(sim, period / 25);
    const planet = angle('ochre');
    sim.bodies.slice(2).forEach((b, j) => observed[j].push(((angle(b.id) - planet + 540) % 360) - 180));
  }
  for (let j = 0; j < observed.length; j++) {
    const longitudes = observed[j].map((x) => (j < 2 ? x : -x));
    assert.ok(Math.min(...longitudes) > 35 && Math.max(...longitudes) < 85);
    assert.ok(Math.max(...longitudes) - Math.min(...longitudes) > 5);
  }
});

test('seeded planetary generation reproduces exact states and spaces adjacent orbits by mutual Hill radii', () => {
  for (const seed of [0, 93, 17324036, 0xffffffff]) {
    for (const starMass of [0.1, 1, 3]) {
      const parameters = { seed, starMass, count: 18 };
      const sim = Simulation.generate(parameters);
      assert.equal(sim.bodies.length, 19);
      assert.deepEqual(sim.serialize(), Simulation.generate(parameters).serialize());
      assert.deepEqual(
        sim.serialize(),
        Simulation.restore(JSON.parse(JSON.stringify(sim.serialize()))).serialize(),
      );
      assert.deepEqual(sim.generation, parameters);
      const star = sim.bodies[0];
      const planets = sim.bodies.slice(1);
      for (let i = 1; i < planets.length; i++) {
        const inner = sim.orbit(planets[i - 1].id),
          outer = sim.orbit(planets[i].id);
        const hill =
          ((inner.semiMajorAxis + outer.semiMajorAxis) / 2) *
          Math.cbrt((planets[i - 1].mass + planets[i].mass) / (3 * star.mass));
        assert.ok(outer.periapsis - inner.apoapsis >= 6 * hill - 1e-11);
      }
      evolve(sim, 365.25 * 3);
      assert.equal(sim.events.length, 0);
      assert.ok(Math.abs(sim.diagnostics().relativeEnergyDrift) < 0.001);
    }
  }
  const first = Simulation.generate({ seed: 1, count: 1 });
  const second = Simulation.generate({ seed: 2, count: 1 });
  assert.notDeepEqual(first.bodies[1].position, second.bodies[1].position);
  assert.throws(() => Simulation.generate({ count: 18.5 }));
  assert.throws(() => Simulation.generate({ seed: -1 }));
  assert.throws(() => Simulation.generate({ starMass: 0.01 }));
});
