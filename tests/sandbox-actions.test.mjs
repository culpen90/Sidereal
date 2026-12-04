import test from 'node:test';
import assert from 'node:assert/strict';
import { AU_KM, MAX_BODIES, Simulation } from '../app/src/main/assets/sim.js';
import { rates } from '../app/src/main/assets/observatory-data.js';
import { addCompanion, tossComet } from '../app/src/main/assets/sandbox-actions.js';

test('free-play companions get distinct named orbits in the editable system', () => {
  const sim = new Simulation('solar');
  const first = addCompanion(sim, 'saturn');
  const second = addCompanion(sim, 'saturn');
  assert.equal(first.parentId, 'saturn');
  assert.equal(first.body.type, 'moon');
  assert.equal(first.targetId, first.body.id);
  assert.notEqual(first.body.name, second.body.name);
  assert.ok(sim.orbit(first.targetId).apoapsis < sim.orbit(second.targetId).periapsis);
  const lapSeconds = sim.orbit(first.targetId).period / first.rate;
  assert.ok(lapSeconds > 5 && lapSeconds < 30);
  const planet = addCompanion(sim, 'sun');
  assert.equal(planet.body.type, 'rocky');
  assert.equal(planet.parentId, 'sun');
  assert.ok(rates.some(([rate]) => rate === planet.rate));
  sim.step(1);
  const restored = Simulation.restore(JSON.parse(JSON.stringify(sim.serialize())));
  assert.equal(restored.bodies.length, 13);
  assert.deepEqual(restored.orbit(first.targetId), sim.orbit(first.targetId));
});

test('even a companion of Io fits outside its surface and inside its sphere of influence', () => {
  const sim = new Simulation('moons');
  const io = sim.getBody('io');
  const { body } = addCompanion(sim, 'io');
  const orbit = sim.orbit(body.id);
  const hill = sim.orbit('io').periapsis * Math.cbrt(io.mass / (3 * sim.getBody('jupiter').mass));
  assert.ok(orbit.periapsis * AU_KM > body.radiusKm + io.radiusKm);
  assert.ok(orbit.apoapsis < hill / 2);
  for (let frame = 0; frame < 50; frame++) sim.step(orbit.period / 25);
  assert.ok(sim.orbit(body.id).period > 0);
  assert.equal(sim.bodies.length, 6);
});

test('tossing a comet uses the local star or dominant planet and integrates an eccentric trail', () => {
  for (const [scenario, selected, parent] of [
    ['solar', 'moon', 'sun'],
    ['binary', 'rime', 'ember'],
    ['moons', 'europa', 'jupiter'],
  ]) {
    const sim = new Simulation(scenario);
    const { body, parentId, rate } = tossComet(sim, selected);
    assert.equal(parentId, parent);
    assert.equal(body.type, 'comet');
    const initial = sim.orbit(body.id);
    assert.ok(initial.eccentricity > 0.7 && initial.eccentricity < 1);
    for (let frame = 0; frame < 60; frame++) sim.step(rate / 30);
    assert.ok(sim.orbit(body.id).distance > initial.distance);
    assert.ok(body.trail.length > 2);
    assert.equal(body.trail[0].length, 3);
  }
});

test('capacity, absent targets, and a host with no room reject the tap atomically', () => {
  const sim = new Simulation('moons');
  sim.editBody('io', { radiusKm: 20000 });
  const initial = sim.serialize();
  assert.throws(() => addCompanion(sim, 'io'), /no clear orbit/);
  assert.throws(() => addCompanion(sim, 'gone'), /Choose a body/);
  assert.deepEqual(sim.serialize(), initial);
  while (sim.bodies.length < MAX_BODIES) tossComet(sim, 'jupiter');
  const full = sim.serialize();
  assert.throws(() => tossComet(sim, 'jupiter'), /full/);
  assert.throws(() => addCompanion(sim, 'jupiter'), /full/);
  assert.deepEqual(sim.serialize(), full);
});
