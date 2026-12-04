import test from 'node:test';
import assert from 'node:assert/strict';
import { GalaxyEncounter } from '../app/src/main/assets/galaxies-model.js';

test('an inbound pass reaches its intended turning point and conserves core energy and momentum', () => {
  const model = new GalaxyEncounter({ passage: 7 }, 128);
  const initial = model.metrics().energy;
  model.advance(310);
  assert.ok(Math.abs(model.minimumSeparation - 7) < 0.012);
  assert.ok(Math.abs(model.metrics().energy - initial) < 0.000025);
  const [a, b] = model.cores;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(a.mass * a.vel[i] + b.mass * b.vel[i]) < 1e-11);
  assert.ok(model.position.every(Number.isFinite));
});

test('a direct encounter stays finite and halo mass changes orbital speed', () => {
  const bare = new GalaxyEncounter({ passage: 0, halo: 0 }, 64);
  const massive = new GalaxyEncounter({ passage: 0, halo: 2 }, 64);
  assert.ok(massive.metrics().speed > bare.metrics().speed * 1.45);
  massive.advance(250);
  assert.ok(massive.minimumSeparation < 0.2);
  assert.ok(massive.position.every(Number.isFinite));
  assert.throws(() => massive.advance(-1));
});

test('independent initial conditions reproduce both stellar disks deterministically', () => {
  const a = new GalaxyEncounter({}, 64),
    b = new GalaxyEncounter({}, 64),
    polar = new GalaxyEncounter({ geometry: 'polar' }, 64);
  assert.deepEqual(a.position, b.position);
  assert.notDeepEqual(a.position, polar.position);
  a.advance(3);
  b.advance(3);
  assert.deepEqual(a.position, b.position);
  assert.throws(() => new GalaxyEncounter({ massRatio: 0 }));
});
