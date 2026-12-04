import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atAge,
  initialStar,
  turnoffMass,
  cluster,
  census,
} from '../app/src/main/assets/stellar-model.js';

test('the Sun brightens on the main sequence, becomes a giant, and leaves a cooling white dwarf', () => {
  const sun = initialStar(1);
  assert.equal(atAge(sun, 4600).stage, 'Main sequence');
  assert.ok(atAge(sun, 4600).luminosity > atAge(sun, 0).luminosity);
  assert.equal(atAge(sun, sun.life * 1.09).stage, 'Red giant');
  const early = atAge(sun, sun.end + 100),
    late = atAge(sun, sun.end + 2000);
  assert.equal(early.stage, 'White dwarf');
  assert.ok(early.temperature > late.temperature);
  assert.ok(early.currentMass < sun.mass && early.radius < 0.02);
});
test('massive stars leave optically unresolved compact remnants; turnoff declines with age', () => {
  assert.equal(atAge(initialStar(12), 50).stage, 'Neutron star');
  assert.equal(atAge(initialStar(40), 10).stage, 'Black hole');
  assert.equal(atAge(initialStar(40), 10).temperature, null);
  assert.equal(turnoffMass(1), null);
  assert.ok(turnoffMass(9000) < turnoffMass(1000));
  assert.ok(Math.abs(turnoffMass(initialStar(2.7).life) - 2.7) < 1e-10);
});
test('seeded low-mass dominated IMF and full census track depletion across cluster ages', () => {
  const stars = cluster(19811, 5000),
    repeat = cluster(19811, 5000);
  assert.equal(stars[99].mass, repeat[99].mass);
  assert.ok(stars.filter((s) => s.mass < 0.5).length > 3000);
  const young = census(stars, 10),
    old = census(stars, 11000);
  assert.ok(old.counts.remnant > young.counts.remnant && old.counts.giant > 0);
  assert.equal(old.counts.sequence + old.counts.giant + old.counts.remnant, stars.length);
  assert.equal(old.counts.white + old.counts.black + old.counts.neutron, old.counts.remnant);
  assert.ok(
    old.states.every(
      (s) => s.temperature === null || (Number.isFinite(s.temperature) && s.luminosity > 0),
    ),
  );
});
