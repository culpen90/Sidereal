import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLIGHT_BODIES,
  startFlight,
  elements,
  remainingDV,
  coast,
  impulse,
  queueBurn,
  preview,
  missionProgress,
  guidance,
  advanceFlight,
  validFlight,
  nodeDelay,
} from '../app/src/main/assets/flight-dynamics.js';

const earth = FLIGHT_BODIES.earth;
const magnitude = (v) => Math.hypot(...v);
const error = (a, b) => magnitude(a.map((x, i) => x - b[i]));

test('free flight can fly through a mission target, coast, burn and resume without scoring', () => {
  const flight = startFlight(earth);
  const relay = startFlight(earth, 'relay');
  assert.equal(flight.mission, 'free');
  assert.equal(flight.targetRadius, undefined);
  assert.equal(guidance(flight, earth), null);
  assert.equal(nodeDelay(flight, earth, 'transfer'), Infinity);
  for (let burn = 0; burn < 3 && !relay.complete; burn++) {
    const g = guidance(relay, earth);
    const delay = nodeDelay(relay, earth, g.node);
    for (const ship of [flight, relay]) {
      assert.equal(queueBurn(ship, earth, g.dir, g.amount, g.node), true);
      advanceFlight(ship, earth, delay + 0.01);
    }
  }
  assert.equal(relay.complete, true);
  assert.deepEqual(flight.r, relay.r);
  assert.deepEqual(flight.v, relay.v);
  assert.equal(flight.complete, false);
  assert.equal(missionProgress(flight, earth).achieved, false);
  const restored = JSON.parse(JSON.stringify(flight));
  assert.equal(validFlight(restored, earth), true);
  assert.ok(queueBurn(restored, earth, 'prograde', 100));
  assert.ok(restored.fuel < flight.fuel);
  assert.ok(elements(restored.r, restored.v, earth.mu).apo > elements(flight.r, flight.v, earth.mu).apo);
});

test('coasts for 100 orbits and returns to the original circular state', () => {
  const s = startFlight(earth),
    r = s.r.slice(),
    v = s.v.slice();
  const o = elements(s.r, s.v, earth.mu);
  for (let n = 0; n < 1000; n++) coast(s, earth, o.period / 10);
  assert.ok(error(s.r, r) < 0.0001);
  assert.ok(error(s.v, v) < 1e-8);
  assert.equal(s.fuel, 1320);
});
test('preview preserves ship state and limited burns cannot create propellant', () => {
  const s = startFlight(earth),
    before = JSON.stringify(s),
    budget = remainingDV(s);
  const predicted = preview(s, earth, 'prograde', 1e8, 'apo');
  assert.equal(JSON.stringify(s), before);
  assert.equal(predicted.delta, budget);
  assert.equal(impulse(s, 'prograde', budget + 200), budget);
  assert.ok(s.fuel < 1e-8);
  assert.equal(impulse(s, 'normal', 60), 0);
});
test('impact is found at first surface crossing even across several warped orbits', () => {
  const s = startFlight(earth);
  impulse(s, 'retrograde', 1000);
  const o = elements(s.r, s.v, earth.mu);
  assert.ok(o.peri < earth.radius);
  coast(s, earth, o.period * 3);
  assert.equal(s.status, 'impact');
  assert.ok(Math.abs(magnitude(s.r) - earth.radius) < 1e-6);
  assert.ok(s.time < o.period / 2);
});
test('unbound and parabolic coasts conserve energy and stay finite', () => {
  const b = FLIGHT_BODIES.moon;
  for (const factor of [Math.sqrt(2), 1.415, 1.8]) {
    const s = startFlight(b);
    s.v[1] *= factor;
    const o = elements(s.r, s.v, b.mu);
    coast(s, b, 50000);
    const after = elements(s.r, s.v, b.mu);
    assert.ok(Number.isFinite(after.radius) && after.radius > o.radius);
    assert.ok(Math.abs(o.energy - after.energy) < 1e-8);
    assert.ok(Math.abs(o.h - after.h) < 1e-6);
  }
});
test('rectilinear free fall terminates at the surface', () => {
  const s = startFlight(earth);
  s.v = [0, 0, 0];
  coast(s, earth, 50000);
  assert.equal(s.status, 'impact');
  assert.ok(Math.abs(magnitude(s.r) - earth.radius) < 1e-6);
});
for (const mission of ['relay', 'survey', 'station']) {
  test(mission + ' guidance is achievable within finite fuel on each primary', () => {
    for (const b of Object.values(FLIGHT_BODIES)) {
      const s = startFlight(b, mission);
      // Exercise phase-window computation away from the perfect departure epoch.
      coast(s, b, 96.3);
      for (let i = 0; i < 3 && !s.complete; i++) {
        const g = guidance(s, b);
        assert.ok(g, b.id);
        const wait = nodeDelay(s, b, g.node);
        assert.equal(queueBurn(s, b, g.dir, g.amount, g.node), true, b.id);
        advanceFlight(s, b, wait + 0.01);
      }
      assert.equal(s.complete, true, b.id + ' ' + JSON.stringify(missionProgress(s, b)));
      assert.ok(s.fuel > 0);
      assert.equal(validFlight(JSON.parse(JSON.stringify(s)), b), true);
    }
  });
}
test('queued orbit injection executes identically with real time or warp', () => {
  const a = startFlight(earth);
  queueBurn(a, earth, 'prograde', 350, 'now');
  queueBurn(a, earth, 'prograde', 200, 'apo');
  const b = JSON.parse(JSON.stringify(a));
  const until = a.pending.time - a.time + 100;
  advanceFlight(a, earth, until);
  for (let n = 0; n < 100; n++) advanceFlight(b, earth, until / 100);
  assert.ok(error(a.r, b.r) < 1e-6);
  assert.ok(error(a.v, b.v) < 1e-8);
  assert.equal(a.fuel, b.fuel);
  assert.equal(a.pending, null);
});
test('invalid save and invalid maneuvers are rejected', () => {
  const s = startFlight(earth);
  assert.equal(validFlight({ ...s, v: [null, 0, 0] }, earth), false);
  assert.equal(queueBurn(s, earth, 'typo', 20), false);
  assert.equal(queueBurn(s, earth, 'normal', NaN), false);
});
for (const primary of ['mercury', 'moon', 'pluto']) {
  test('guided powered descent achieves a soft landing on ' + primary, () => {
    const b = FLIGHT_BODIES[primary],
      s = startFlight(b, 'landing');
    s.lander.mode = 'auto';
    advanceFlight(s, b, 20000);
    assert.equal(s.status, 'landed');
    assert.equal(s.complete, true);
    assert.ok(Math.hypot(...s.v) < 0.0025);
    assert.ok(s.fuel < 1320 && s.fuel > 0);
    assert.ok(validFlight(s, b));
  });
}
test('lander coasting into the ground records impact and preserves fuel', () => {
  const b = FLIGHT_BODIES.moon,
    s = startFlight(b, 'landing');
  advanceFlight(s, b, 20000);
  assert.equal(s.status, 'impact');
  assert.equal(s.complete, false);
  assert.equal(s.fuel, 1320);
  assert.ok(validFlight(s, b));
});
test('manual throttle controls propellant flow and acceleration', () => {
  const b = FLIGHT_BODIES.moon,
    s = startFlight(b, 'landing'),
    v = s.v[0];
  s.lander.mode = 'manual';
  s.lander.power = 80;
  advanceFlight(s, b, 5);
  assert.ok(s.fuel < 1320);
  assert.ok(s.v[0] > v);
  s.lander.mode = 'off';
  const fuel = s.fuel;
  advanceFlight(s, b, 0.2);
  assert.equal(s.fuel, fuel);
});
