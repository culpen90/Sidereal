import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITICAL_B,
  tracePhoton,
  stationaryObserver,
  skyDirection,
} from '../app/src/main/assets/relativity-model.js';
test('critical impact separates capture from scatter and approaches the photon sphere', () => {
  assert.equal(tracePhoton(CRITICAL_B * 0.99999).result, 'capture');
  const boundary = tracePhoton(CRITICAL_B);
  assert.equal(boundary.result, 'asymptotic');
  assert.ok(Math.abs(Math.hypot(...boundary.points.at(-1)) - 3) < 1e-6);
  const near = tracePhoton(CRITICAL_B * 1.00001);
  assert.equal(near.result, 'escape');
  assert.ok(near.deflection > 2 * Math.PI && near.closest > 3);
});
test('weak-field deflection approaches 4GM/(bc²)', () => {
  const ray = tracePhoton(2000);
  assert.ok(Math.abs((ray.deflection * 2000) / 4 - 1) < 0.006);
});
test('scattering pericentre solves the invariant turning-point equation', () => {
  const ray = tracePhoton(7),
    r = ray.closest;
  assert.ok(Math.abs(1 / 49 - (1 - 2 / r) / r ** 2) < 2e-6);
});
test('proper clock, redshift, horizon scaling and shadow match Schwarzschild limits', () => {
  const o = stationaryObserver(4, 10);
  assert.ok(Math.abs(o.clock - 1 / Math.sqrt(2)) < 1e-12);
  assert.ok(Math.abs(o.redshift - Math.SQRT2 + 1) < 1e-12);
  assert.ok(Math.abs(o.iscoKm / o.horizonKm - 3) < 1e-12);
  assert.ok(stationaryObserver(2.001, 1).shadow > 3);
  assert.ok(Math.abs(stationaryObserver(3, 1).shadow - Math.PI / 2) < 1e-7);
  assert.ok(stationaryObserver(3000, 1).shadow < 0.002);
});
test('observer ray tracing captures central directions and recovers flat distant sky', () => {
  assert.equal(skyDirection(10, 0), null);
  assert.equal(skyDirection(10, Math.PI), 0);
  assert.ok(Math.abs(skyDirection(1e6, 1) - (Math.PI - 1)) < 1e-4);
  const angle = stationaryObserver(12, 1).shadow;
  assert.equal(skyDirection(12, angle * 0.99), null);
  assert.ok(skyDirection(12, angle * 1.01) > Math.PI);
  assert.ok(Number.isFinite(skyDirection(2.1, 3.05)));
});
