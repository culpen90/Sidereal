import test from 'node:test';
import assert from 'node:assert/strict';
import { Cosmology, COSMOLOGIES, C_KM_S } from '../app/src/main/assets/cosmology-math.js';

function close(actual, expected, tolerance) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    'Expected ' + actual + ' to be within ' + tolerance + ' of ' + expected,
  );
}

test('rounded standard cosmology reproduces cosmic age, recombination age and distances', () => {
  const model = new Cosmology(),
    o = model.at(2);
  assert.equal(model.curvature, 0);
  close(model.ageGyr, 13.79, 0.02);
  close(model.at(1090).emissionAgeGyr, 0.000371, 0.000003);
  close(o.comovingMpc, 5311, 2);
  close(o.emissionAgeGyr, 3.27, 0.01);
  close(o.hubble, 204.4, 0.1);
});

test('Einstein–de Sitter and pure radiation distances and ages match analytic solutions', () => {
  const dust = new Cosmology(COSMOLOGIES[1]),
    rad = new Cosmology(COSMOLOGIES[3]);
  for (const z of [0, 0.002, 1, 7, 1090, 10000]) {
    const a = 1 / (1 + z),
      d = dust.at(z),
      r = rad.at(z);
    close(d.emissionAgeGyr, (2 / 3) * dust.hubbleTimeGyr * a ** 1.5, 1e-10);
    close(d.comovingMpc, 2 * dust.hubbleDistanceMpc * (1 - Math.sqrt(a)), 1e-8);
    close(r.emissionAgeGyr, 0.5 * rad.hubbleTimeGyr * a ** 2, 1e-10);
    close(r.comovingMpc, rad.hubbleDistanceMpc * (1 - a), 1e-8);
  }
});

test('open and closed curvature maps, Etherington reciprocity, Hubble law and age closure', () => {
  for (const parameters of [...COSMOLOGIES, { H0: 71, matter: 2, radiation: 0.01, lambda: 0 }]) {
    const model = new Cosmology(parameters);
    close(model.at(1e-6).comovingMpc, (C_KM_S / model.H0) * 1e-6, 1e-8);
    for (const z of [0.1, 2, 50, 1000]) {
      const result = model.at(z);
      close(result.luminosityMpc / result.angularDiameterMpc, (1 + z) ** 2, 1e-7);
      close(result.emissionAgeGyr + result.lookbackGyr, model.ageGyr, 1e-8);
      close(result.properAtEmissionMpc, result.comovingMpc / (1 + z), 1e-9);
      if (model.curvature > 0) assert.ok(result.transverseMpc > result.comovingMpc);
      if (model.curvature < 0) assert.ok(result.transverseMpc < result.comovingMpc);
    }
  }
});

test('Milne universe has analytic log-distance, coasting age and finite chart history', () => {
  const model = new Cosmology({ H0: 70, matter: 0, radiation: 0, lambda: 0 });
  const z = 250,
    result = model.at(z);
  close(result.comovingMpc, Math.log1p(z) * model.hubbleDistanceMpc, 1e-7);
  close(result.emissionAgeGyr, model.hubbleTimeGyr / (1 + z), 1e-12);
  assert.equal(result.deceleration, 0);
  for (const p of model.history(30)) assert.ok(Number.isFinite(p.photonMpc));
});

test('chart points follow the calculated FLRW photon path and expansion history', () => {
  const model = new Cosmology(),
    points = model.history();
  const peak = points.reduce((best, p) => (p.photonMpc > best.photonMpc ? p : best));
  assert.ok(peak.redshift > 1 && peak.redshift < 2.5);
  for (const p of points.filter((_, i) => i % 9 === 0)) {
    const event = model.at(Math.min(10000, p.redshift));
    close(event.properAtEmissionMpc, p.photonMpc, 1e-6);
    close(event.emissionAgeGyr, p.ageGyr, 1e-9);
  }
  assert.equal(points.at(-1).photonMpc, 0);
  close(points.at(-1).ageGyr, model.ageGyr, 1e-9);
});

test('invalid densities, past bounces, infinite ages and unsupported redshifts are rejected', () => {
  for (const parameters of [
    { H0: NaN, matter: 1, radiation: 0, lambda: 0 },
    { H0: 70, matter: -0.5, radiation: 0, lambda: 0 },
    { H0: 70, matter: 0, radiation: 0, lambda: 1 },
    { H0: 70, matter: 0.05, radiation: 0.00001, lambda: 2.1 },
    { H0: 70, matter: 0.05, radiation: -1, lambda: 0 },
  ])
    assert.throws(() => new Cosmology(parameters), RangeError);
  const model = new Cosmology();
  for (const z of [-1, 10001, NaN, Infinity]) assert.throws(() => model.at(z), RangeError);
  assert.throws(() => model.history(1));
});
