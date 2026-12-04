import { AU_KM, G, Simulation } from './sim.js';
import { elements, coast } from './flight-dynamics.js';

const PI = Math.PI,
  TAU = 2 * PI;
export const TO_KMS = AU_KM / 86400;
const norm = (a) => Math.hypot(...a);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a, k) => a.map((x) => x * k);
const unit = (a) => scale(a, 1 / norm(a));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// D. Izzo, Revisiting Lambert’s Problem, https://arxiv.org/abs/1403.2705
// Single-revolution Lambert time in Lancaster–Blanchard variables. Evaluate
// the parabolic neighbourhood by a convergent hypergeometric series to avoid
// cancellation of its two vanishing terms.
function lambertTime(x, lambda) {
  const d = 1 - x * x;
  const y = Math.sqrt(Math.max(0, 1 - lambda * lambda * d));
  if (Math.abs(x - 1) < 0.1) {
    const eta = y - lambda * x;
    const z = 0.5 * (1 - lambda - x * eta);
    let sum = 1,
      term = 1;
    for (let n = 1; n < 120; n++) {
      term *= ((n + 2) / (n + 1.5)) * z;
      sum += term;
      if (Math.abs(term) < 1e-15 * Math.max(1, Math.abs(sum))) break;
    }
    return 0.5 * (eta ** 3 * (4 / 3) * sum + 4 * lambda * eta);
  }
  const arg = x * y + lambda * d;
  const psi = d > 0 ? Math.acos(clamp(arg, -1, 1)) : Math.acosh(Math.max(1, arg));
  return (psi / Math.sqrt(Math.abs(d)) - x + lambda * y) / d;
}

export function solveLambert(r1, r2, dt, mu, refNormal = [0, 0, 1]) {
  if (!(mu > 0 && dt > 0 && Number.isFinite(mu * dt)))
    throw new RangeError('Enter a positive coast time.');
  const R = norm(r1),
    S = norm(r2),
    c = norm(sub(r2, r1)),
    s = (R + S + c) / 2;
  if (!(Math.min(R, S) > 0 && Number.isFinite(s)) || c < s * 1e-11)
    throw new RangeError('Coincident endpoints do not define a transfer.');
  const e1 = unit(r1),
    e2 = unit(r2),
    angular = cross(e1, e2);
  let normal,
    lambda = Math.sqrt(Math.max(0, 1 - c / s));
  if (norm(angular) < 1e-10) {
    if (dot(e1, e2) > 0) throw new RangeError('Aligned endpoints do not define an orbital plane.');
    const projected = sub(refNormal, scale(e1, dot(refNormal, e1)));
    if (norm(projected) < 1e-10) throw new RangeError('The orbital plane is undefined.');
    normal = unit(projected);
    lambda = 0;
  } else {
    normal = unit(angular);
    if (dot(normal, refNormal) < 0) {
      normal = scale(normal, -1);
      lambda = -lambda;
    }
  }
  const T = Math.sqrt((2 * mu) / s ** 3) * dt;
  let lo = -1 + 1e-11,
    hi = 2;
  while (lambertTime(hi, lambda) > T && hi < 1e8) hi *= 2;
  if (lambertTime(lo, lambda) < T || lambertTime(hi, lambda) > T)
    throw new RangeError('Time of flight is outside the solver range.');
  for (let i = 0; i < 58; i++) {
    const m = (lo + hi) / 2;
    if (lambertTime(m, lambda) > T) lo = m;
    else hi = m;
  }
  const x = (lo + hi) / 2,
    y = Math.sqrt(1 - lambda ** 2 * (1 - x * x)),
    gamma = Math.sqrt((mu * s) / 2);
  const rho = (R - S) / c,
    sigma = Math.sqrt(Math.max(0, 1 - rho * rho));
  const p = lambda * y - x,
    q = lambda * y + x;
  const vr1 = (gamma * (p - rho * q)) / R,
    vr2 = (-gamma * (p + rho * q)) / S,
    vt = gamma * sigma * (y + lambda * x);
  const t1 = cross(normal, e1),
    t2 = cross(normal, e2);
  return {
    v1: e1.map((n, i) => n * vr1 + (t1[i] * vt) / R),
    v2: e2.map((n, i) => n * vr2 + (t2[i] * vt) / S),
  };
}

export function futureState(state, mu, time, radius = 0) {
  const s = { r: state.r.slice(), v: state.v.slice(), status: 'flying', time: 0 };
  if (time > 0) coast(s, { mu, radius }, time);
  return s;
}

// Tangential patched-conic escape or capture from/to a circular parking orbit.
// Use (v_h² - v_c²)/(v_h + v_c) to keep the subtraction stable.
export function parkingBurn(excess, bodyMuKm, bodyRadius, altitude) {
  if (
    !(
      excess >= 0 &&
      bodyMuKm > 0 &&
      bodyRadius > 0 &&
      altitude >= 0 &&
      Number.isFinite(excess + bodyMuKm + bodyRadius + altitude)
    )
  ) {
    throw new RangeError('Parking altitude must be a finite nonnegative distance.');
  }
  const vc = Math.sqrt(bodyMuKm / (bodyRadius + altitude));
  const vh = Math.hypot(excess, Math.SQRT2 * vc);
  return (excess * excess + vc * vc) / (vh + vc);
}

export function sourcesFor(sim) {
  function groups(source) {
    const groups = [];
    for (const star of source.bodies.filter((b) => b.type === 'star')) {
      const mu = G * star.mass,
        planets = [];
      for (const body of source.bodies) {
        if (body.parentId !== star.id || !['rocky', 'gas', 'ice', 'planet'].includes(body.type))
          continue;
        const r = sub(body.position, star.position),
          v = sub(body.velocity, star.velocity),
          planetMu = mu + G * body.mass;
        const orbit = elements(r, v, planetMu);
        if (orbit.bound && orbit.normal[2] > 0 && orbit.peri > star.radiusKm / AU_KM) {
          planets.push({
            id: body.id,
            name: body.name,
            color: body.color,
            r,
            v,
            mu: planetMu,
            orbit,
            radiusKm: body.radiusKm,
            bodyMuKm: (G * body.mass * AU_KM ** 3) / 86400 ** 2,
          });
        }
      }
      if (planets.length >= 2)
        groups.push({
          name: star.name,
          id: star.id,
          mu,
          radius: star.radiusKm / AU_KM,
          planets,
          epoch: source.time,
          scenario: source.scenarioId,
          reference: false,
        });
    }
    return groups;
  }
  const available = sim ? groups(sim) : [];
  if (available.length) return available;
  const fallback = groups(new Simulation('solar'));
  fallback[0].reference = true;
  return fallback;
}

export function solveTransfer(star, from, to, depart, travel) {
  if (!(depart >= 0 && travel > 0 && Number.isFinite(depart + travel)))
    throw new RangeError('Enter a nonnegative departure and a positive duration.');
  const launch = futureState(from, from.mu, depart),
    arrival = futureState(to, to.mu, depart + travel);
  const solution = solveLambert(launch.r, arrival.r, travel, star.mu);
  const departureExcess = norm(sub(solution.v1, launch.v)) * TO_KMS;
  const arrivalExcess = norm(sub(solution.v2, arrival.v)) * TO_KMS;
  const craft = { r: launch.r, v: solution.v1 };
  const end = futureState(craft, star.mu, travel, star.radius);
  if (end.status === 'impact') throw new RangeError('The transfer intersects the primary.');
  // A sensitive near-radial solution must still propagate to its endpoint.
  if (
    !Number.isFinite(norm(end.r)) ||
    norm(sub(end.r, arrival.r)) > Math.max(1e-7, 1e-5 * norm(arrival.r))
  ) {
    throw new RangeError('This geometry is too sensitive to resolve. Choose a nearby window.');
  }
  return {
    depart,
    travel,
    launch,
    arrival,
    craft,
    departureExcess,
    arrivalExcess,
    total: departureExcess + arrivalExcess,
    departureSpeed: norm(solution.v1) * TO_KMS,
    arrivalSpeed: norm(solution.v2) * TO_KMS,
    c3: departureExcess ** 2,
    orbit: elements(craft.r, craft.v, star.mu),
  };
}

export function windowGrid(star, from, to, nx = 24, ny = 14) {
  const hohmann = PI * Math.sqrt(((from.orbit.a + to.orbit.a) / 2) ** 3 / star.mu);
  const difference = Math.abs(1 / from.orbit.period - 1 / to.orbit.period);
  const span = Math.min(
    difference > 0 ? 1 / difference : Infinity,
    8 * Math.max(from.orbit.period, to.orbit.period),
  );
  const days = Array.from({ length: nx }, (_, i) => (span * i) / (nx - 1));
  const flights = Array.from({ length: ny }, (_, i) => hohmann * (0.47 + (1.08 * i) / (ny - 1)));
  const cells = [];
  let best = null;
  for (const travel of flights) {
    const row = [];
    for (const depart of days) {
      try {
        const p = solveTransfer(star, from, to, depart, travel);
        row.push(p.total);
        if (!best || best.total > p.total) best = p;
      } catch (_) {
        row.push(null);
      }
    }
    cells.push(row);
  }
  return { days, flights, cells, best };
}

export function orbitPoints(orbit, count = 140) {
  return Array.from({ length: count + 1 }, (_, i) => {
    const f = (TAU * i) / count,
      r = orbit.p / (1 + orbit.e * Math.cos(f));
    return orbit.major.map((q, j) => r * (q * Math.cos(f) + orbit.minor[j] * Math.sin(f)));
  });
}
