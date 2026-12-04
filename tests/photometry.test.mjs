import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../app/src/main/assets/sim.js';
import { overlapArea, projectedSignal } from '../app/src/main/assets/photometry.js';
test('contact, full occultation and equal-radius partial overlap have the geometric disk area', () => {
  assert.equal(overlapArea(1, 0.5, 1.5), 0);
  assert.equal(overlapArea(1, 0.5, 0.5), Math.PI * 0.25);
  assert.ok(Math.abs(overlapArea(1, 1, 1) - ((2 * Math.PI) / 3 - Math.sqrt(3) / 2)) < 1e-12);
});
test('an edge-on Earth analog dims the Sun by 84 ppm and the velocity vanishes face-on', () => {
  const sim = new Simulation('solar'),
    b = sim.getBody('earth'),
    p = sim.getBody('sun'),
    o = sim.orbit('earth');
  const front = projectedSignal(b, p, o, 90, 0),
    back = projectedSignal(b, p, o, 90, 0.5);
  assert.ok(Math.abs((1 - front.flux) * 1e6 - 84) < 1);
  assert.equal(back.flux, 1);
  assert.ok(Math.abs(projectedSignal(b, p, o, 90, 0.25).velocity) > 0.08);
  assert.equal(projectedSignal(b, p, o, 0, 0.15).flux, 1);
  assert.ok(Math.abs(projectedSignal(b, p, o, 0, 0.15).velocity) < 1e-12);
});
