import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../app/src/main/assets/sim.js';
import {
  solveLambert,
  futureState,
  sourcesFor,
  solveTransfer,
  windowGrid,
} from '../app/src/main/assets/transfer-model.js';
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
test('Curtis three-dimensional Lambert benchmark velocities', () => {
  // Orbital Mechanics for Engineering Students, Lambert worked example.
  const s = solveLambert([5000, 10000, 2100], [-14600, 2500, 7000], 3600, 398600);
  assert.ok(dist(s.v1, [-5.9925, 1.9254, 3.2456]) < 0.00009);
  assert.ok(dist(s.v2, [-3.3125, -4.1966, -0.38529]) < 0.00008);
});
test('circular short and long prograde coasts recover both endpoint velocities', () => {
  for (const t of [0.02, Math.PI / 2, Math.PI, 1.75 * Math.PI]) {
    const end = [Math.cos(t), Math.sin(t), 0];
    const v = solveLambert([1, 0, 0], end, t, 1);
    assert.ok(dist(v.v1, [0, 1, 0]) < 1e-10);
    assert.ok(dist(v.v2, [-Math.sin(t), Math.cos(t), 0]) < 1e-10);
  }
});
test('antipodal Hohmann and open hyperbolic transfers match independent Kepler states', () => {
  const h = solveLambert([1, 0, 0], [-2, 0, 0], Math.PI * Math.sqrt(1.5 ** 3), 1);
  assert.ok(dist(h.v1, [0, Math.sqrt(4 / 3), 0]) < 1e-10);
  assert.ok(dist(h.v2, [0, -Math.sqrt(1 / 3), 0]) < 1e-10);
  for (const speed of [Math.sqrt(2), 2.3]) {
    const s = { r: [1, 0, 0], v: [0, speed, 0] };
    const target = futureState(s, 1, 1.1);
    const answer = solveLambert(s.r, target.r, 1.1, 1);
    assert.ok(dist(answer.v1, s.v) < 1e-9);
  }
});
test('window map returns two valid departure and arrival states without modifying the sandbox', () => {
  const sim = new Simulation('solar'),
    saved = JSON.stringify(sim.serialize()),
    star = sourcesFor(sim)[0];
  const earth = star.planets.find((p) => p.id === 'earth'),
    mars = star.planets.find((p) => p.id === 'mars');
  const grid = windowGrid(star, earth, mars);
  assert.ok(grid.best.total > 4 && grid.best.total < 10);
  const p = solveTransfer(star, earth, mars, grid.best.depart, grid.best.travel);
  assert.ok(dist(futureState(p.craft, star.mu, p.travel).r, p.arrival.r) < 1e-8);
  assert.equal(JSON.stringify(sim.serialize()), saved);
  assert.equal(sourcesFor(new Simulation('moons'))[0].reference, true);
});
test('parking burn budget matches escape energy and two-body periapsis conditions', async () => {
  const { parkingBurn } = await import('../app/src/main/assets/transfer-model.js');
  const mu = 398600.4355,
    radius = 6371,
    alt = 200,
    circular = Math.sqrt(mu / (radius + alt));
  assert.ok(Math.abs(parkingBurn(0, mu, radius, alt) - (Math.SQRT2 - 1) * circular) < 1e-12);
  const d = parkingBurn(3.1, mu, radius, alt);
  assert.ok(Math.abs((d + circular) ** 2 - 2 * circular ** 2 - 3.1 ** 2) < 1e-12);
  assert.throws(() => parkingBurn(3, mu, radius, -1), RangeError);
});
