// Distances and times follow D. Hogg, https://arxiv.org/abs/astro-ph/9905116
// The fiducial flat model uses rounded Planck 2018 H0 and matter parameters.
// https://arxiv.org/abs/1807.06209
export const C_KM_S = 299792.458;
const MPC_KM = 3.085677581491367e19;
const SECONDS_PER_GYR = 365.25 * 86400 * 1e9;
export const MAX_REDSHIFT = 10000;

export const COSMOLOGIES = [
  { id: 'standard', name: 'Flat ΛCDM', H0: 67.4, matter: 0.315, radiation: 0.000092, lambda: 0.684908 },
  { id: 'dust', name: 'Matter dominated', H0: 67.4, matter: 1, radiation: 0, lambda: 0 },
  { id: 'open', name: 'Open matter', H0: 67.4, matter: 0.3, radiation: 0, lambda: 0 },
  { id: 'radiation', name: 'Radiation dominated', H0: 67.4, matter: 0, radiation: 1, lambda: 0 },
];

function bounded(value, low, high, label) {
  if (!Number.isFinite(value) || value < low || value > high) {
    throw new RangeError(label + ' must be between ' + low + ' and ' + high + '.');
  }
  return value;
}

// In an expanding finite-age model E² a³ = Ωr/a + Ωm + Ωk a + ΩΛ a³.
// Its one interior minimum detects parameter combinations with a past bounce.
function validateExpansion(matter, radiation, lambda, curvature) {
  if (matter === 0 && radiation === 0 && curvature <= 0) {
    throw new RangeError('This model has no finite Big Bang age. Add matter or radiation.');
  }
  let minimumSquared = 0;
  if (lambda > 0) {
    const root = Math.sqrt(curvature ** 2 + 12 * lambda * radiation);
    minimumSquared =
      curvature >= 0
        ? root + curvature > 0
          ? (2 * radiation) / (root + curvature)
          : 0
        : (root - curvature) / (6 * lambda);
  } else if (curvature > 0) {
    minimumSquared = radiation / curvature;
  }
  if (minimumSquared > 0 && minimumSquared < 1) {
    const a = Math.sqrt(minimumSquared);
    if (radiation / a + matter + curvature * a + lambda * a ** 3 < 1e-10) {
      throw new RangeError(
        'This parameter combination reaches a bounce. Choose an expanding Big Bang model.',
      );
    }
  }
}

function integrate(fn, left, right) {
  if (left === right) return 0;
  const mid = (left + right) / 2,
    fl = fn(left),
    fm = fn(mid),
    fr = fn(right);
  const estimate = ((right - left) / 6) * (fl + 4 * fm + fr);
  function refine(a, b, f0, f1, f2, coarse, tolerance, depth) {
    const m = (a + b) / 2,
      fLeft = fn((a + m) / 2),
      fRight = fn((m + b) / 2);
    const first = ((m - a) / 6) * (f0 + 4 * fLeft + f1);
    const second = ((b - m) / 6) * (f1 + 4 * fRight + f2);
    const correction = first + second - coarse;
    if (depth === 0 || Math.abs(correction) <= 15 * tolerance) return first + second + correction / 15;
    return (
      refine(a, m, f0, fLeft, f1, first, tolerance / 2, depth - 1) +
      refine(m, b, f1, fRight, f2, second, tolerance / 2, depth - 1)
    );
  }
  return refine(left, right, fl, fm, fr, estimate, 2e-11 * Math.max(1e-4, Math.abs(estimate)), 19);
}

export class Cosmology {
  constructor(parameters = COSMOLOGIES[0]) {
    this.H0 = bounded(parameters.H0, 10, 200, 'H₀ in km/s/Mpc');
    this.matter = bounded(parameters.matter, 0, 3, 'Matter density');
    this.radiation = bounded(parameters.radiation, 0, 3, 'Radiation density');
    this.lambda = bounded(parameters.lambda, 0, 3, 'Dark-energy density');
    const remainder = 1 - this.matter - this.radiation - this.lambda;
    this.curvature = Math.abs(remainder) < 1e-14 ? 0 : remainder;
    validateExpansion(this.matter, this.radiation, this.lambda, this.curvature);
    this.hubbleTimeGyr = MPC_KM / this.H0 / SECONDS_PER_GYR;
    this.hubbleDistanceMpc = C_KM_S / this.H0;
    // u = sqrt(a) removes the matter-dominated endpoint singularity.
    this.timeIntegrand = (u) => (u === 0 ? 0 : (2 * u ** 3) / Math.sqrt(this._polynomial(u * u)));
    this.distanceIntegrand = (u) => (2 * u) / Math.sqrt(this._polynomial(u * u));
    this.ageGyr = integrate(this.timeIntegrand, 0, 1) * this.hubbleTimeGyr;
  }

  _polynomial(a) {
    return this.radiation + a * (this.matter + this.curvature * a + this.lambda * a ** 3);
  }

  at(redshift) {
    bounded(redshift, 0, MAX_REDSHIFT, 'Redshift');
    const a = 1 / (1 + redshift),
      u = Math.sqrt(a);
    const expansion = Math.sqrt(this._polynomial(a)) / a ** 2;
    const chi = integrate(this.distanceIntegrand, u, 1);
    const k = this.curvature,
      rootK = Math.sqrt(Math.abs(k));
    let transverse = chi;
    if (k > 0) transverse = Math.sinh(rootK * chi) / rootK;
    if (k < 0) transverse = Math.abs(Math.sin(rootK * chi)) / rootK;
    const comovingMpc = this.hubbleDistanceMpc * chi;
    const transverseMpc = this.hubbleDistanceMpc * transverse;
    return {
      redshift,
      a,
      hubble: this.H0 * expansion,
      ageNowGyr: this.ageGyr,
      emissionAgeGyr: integrate(this.timeIntegrand, 0, u) * this.hubbleTimeGyr,
      lookbackGyr: integrate(this.timeIntegrand, u, 1) * this.hubbleTimeGyr,
      comovingMpc,
      properAtEmissionMpc: comovingMpc * a,
      transverseMpc,
      angularDiameterMpc: transverseMpc * a,
      luminosityMpc: transverseMpc / a,
      pastAntipode: k < 0 && rootK * chi >= Math.PI,
      deceleration:
        ((0.5 * this.matter) / a ** 3 + this.radiation / a ** 4 - this.lambda) / expansion ** 2,
    };
  }

  // Integrate adjacent intervals only once. A redshift scrub only needs a fresh point,
  // while the sampled history remains valid for the entire lifetime of this model.
  history(count = 180) {
    if (!Number.isInteger(count) || count < 8 || count > 1024)
      throw new RangeError('Use 8–1024 chart samples.');
    const low = 1 / Math.sqrt(1 + MAX_REDSHIFT);
    let previous = low;
    let age = integrate(this.timeIntegrand, 0, low),
      outward = 0;
    const points = [];
    for (let i = 0; i <= count; i++) {
      const u = low + ((1 - low) * i) / count;
      age += integrate(this.timeIntegrand, previous, u);
      outward += integrate(this.distanceIntegrand, previous, u);
      points.push({ ageGyr: age * this.hubbleTimeGyr, a: u ** 2, outward });
      previous = u;
    }
    return points.map((p) => ({
      ageGyr: p.ageGyr,
      a: p.a,
      redshift: Math.max(0, 1 / p.a - 1),
      photonMpc: p.a * (outward - p.outward) * this.hubbleDistanceMpc,
    }));
  }
}
