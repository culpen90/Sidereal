// Local two-body flight frame. Distances in km, time in s, velocity in km/s.
export const FLIGHT_BODIES = Object.fromEntries(
  [
    ['mercury', 'Mercury', 2439.7, 22031.87, '#a99988'],
    ['venus', 'Venus', 6051.8, 324858.59, '#cfab73'],
    ['earth', 'Earth', 6371.0, 398600.4355, '#749eaf'],
    ['moon', 'Moon', 1737.4, 4902.8001, '#a09b95'],
    ['mars', 'Mars', 3389.5, 42828.38, '#c17d61'],
    ['jupiter', 'Jupiter', 69911, 126686534, '#c99779'],
    ['saturn', 'Saturn', 58232, 37931187, '#c6ac7b'],
    ['uranus', 'Uranus', 25362, 5793939, '#7fb6b4'],
    ['neptune', 'Neptune', 24622, 6836529, '#719bc7'],
    ['pluto', 'Pluto', 1188.3, 869.61, '#b4a498'],
  ].map(([id, name, radius, mu, color]) => [id, { id, name, radius, mu, color }]),
);

export const DIRECTIONS = {
  prograde: 'Prograde',
  retrograde: 'Retrograde',
  outward: 'Radial out',
  inward: 'Radial in',
  normal: 'Normal +',
  antinormal: 'Normal −',
};
export const NODES = {
  now: 'Now',
  apo: 'Apoapsis',
  peri: 'Periapsis',
  equator: 'Ascending node',
  transfer: 'Transfer window',
};
export const MISSIONS = {
  free: 'Free flight',
  relay: 'Relay insertion',
  survey: 'Inclination survey',
  station: 'Station rendezvous',
  landing: 'Surface landing',
};
export const LANDABLE = ['moon', 'mercury', 'pluto'];
export const DRY_MASS = 2400;
export const FUEL_MASS = 1320;
const EXHAUST = 9.80665 * 450; // Effective exhaust velocity, m/s.
const TAU = 2 * Math.PI;
const rad = Math.PI / 180;
const len = (a) => Math.hypot(...a);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scalar = (a, n) => a.map((x) => x * n);
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const unit = (a) => scalar(a, 1 / (len(a) || 1));
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const wrap = (x) => ((x % TAU) + TAU) % TAU;

export function primaryFromBody(b) {
  if (!b || !(b.mass > 0 && b.radiusKm > 0) || !Number.isFinite(b.mass * b.radiusKm)) return null;
  const id = String(b.id).toLowerCase();
  const color = /^#[a-f\d]{3,8}$/i.test(b.color) ? b.color : '#96a5b0';
  return { id, name: String(b.name || b.id), radius: b.radiusKm, mu: b.mass * 398600.4355, color };
}

export function startFlight(body, mission = 'free') {
  const startRadius = body.radius * 1.16;
  const speed = Math.sqrt(body.mu / startRadius);
  const state = {
    version: 1,
    primary: body.id,
    mission,
    r: [startRadius, 0, 0],
    v: [0, speed, 0],
    fuel: FUEL_MASS,
    time: 0,
    startRadius,
    status: 'flying',
    complete: false,
    burns: 0,
    pending: null,
  };
  if (mission === 'free') return state;
  // Select reachable targets even in the deep gravity wells of giant planets.
  state.targetRadius = startRadius * (1 + Math.min(0.43, 2.7 / speed));
  const transferTime = Math.PI * Math.sqrt(((startRadius + state.targetRadius) / 2) ** 3 / body.mu);
  const stationRate = Math.sqrt(body.mu / state.targetRadius ** 3);
  state.targetInclination = Math.min(18, Math.atan(0.74 / speed) / rad);
  state.stationPhase = Math.PI - stationRate * transferTime;
  if (mission === 'landing') {
    const height = clamp(0.0035 * body.radius, 3, 8);
    const g = body.mu / body.radius ** 2;
    state.r = [body.radius + height, 0, 0];
    state.v = [-0.5 * Math.sqrt(2 * g * height), 0.009, 0];
    state.lander = { mode: 'off', power: 35, brake: true, throttle: 0, peakThrust: 32000 };
  }
  return state;
}

export function elements(r, v, mu) {
  const radius = len(r),
    speed = len(v);
  const h = cross(r, v),
    hm = len(h),
    normal = unit(h),
    h2 = hm * hm;
  const eccVector = sub(scalar(cross(v, h), 1 / mu), scalar(r, 1 / radius));
  const e = len(eccVector),
    p = h2 / mu;
  const energy = 0.5 * speed * speed - mu / radius;
  const a = energy === 0 ? Infinity : -mu / (2 * energy);
  const bound = energy < 0;
  const major = e > 1e-11 ? unit(eccVector) : unit(r);
  const minor = cross(normal, major);
  const f = Math.atan2(dot(r, minor), dot(r, major));
  const peri = p / (1 + e),
    apo = bound ? 2 * a - peri : Infinity;
  return {
    radius,
    speed,
    h: hm,
    normal,
    e,
    p,
    energy,
    a,
    bound,
    major,
    minor,
    f,
    peri,
    apo,
    mu,
    period: bound ? TAU * Math.sqrt(a ** 3 / mu) : Infinity,
    inclination: Math.acos(clamp(normal[2], -1, 1)) / rad,
  };
}

export function conicPoint(o, f) {
  const r = o.p / (1 + o.e * Math.cos(f));
  return add(scalar(o.major, r * Math.cos(f)), scalar(o.minor, r * Math.sin(f)));
}

// Signed time since periapsis in the elliptic, hyperbolic and parabolic regimes.
function phaseTime(o, f) {
  const { e, mu, a, p } = o;
  if (Math.abs(e - 1) < 1e-9) {
    const d = Math.tan(f / 2);
    return 0.5 * Math.sqrt(p ** 3 / mu) * (d + d ** 3 / 3);
  }
  if (o.bound) {
    const E = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(f), e + Math.cos(f));
    return (E - e * Math.sin(E)) * Math.sqrt(a ** 3 / mu);
  }
  const H = Math.asinh((Math.sqrt(e * e - 1) * Math.sin(f)) / (1 + e * Math.cos(f)));
  return (e * Math.sinh(H) - H) * Math.sqrt((-a) ** 3 / mu);
}

function timeToAngle(o, f) {
  let t = phaseTime(o, f) - phaseTime(o, o.f);
  if (o.bound && t < -1e-6) t += o.period;
  return t < -1e-6 ? Infinity : Math.max(0, t);
}

function angleAfter(o, dt) {
  const t = phaseTime(o, o.f) + dt,
    { e, p, mu, a } = o;
  if (Math.abs(e - 1) < 1e-9) {
    const B = (2 * t) / Math.sqrt(p ** 3 / mu);
    return 2 * Math.atan(2 * Math.sinh(Math.asinh(1.5 * B) / 3));
  }
  if (o.bound) {
    const M = wrap(t / Math.sqrt(a ** 3 / mu) + Math.PI) - Math.PI;
    let E = e < 0.8 ? M : Math.sign(M) * Math.PI;
    for (let i = 0; i < 32; i++) {
      const delta = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= delta;
      if (Math.abs(delta) < 1e-13) break;
    }
    return Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
  }
  const M = t / Math.sqrt((-a) ** 3 / mu);
  let H = Math.asinh(M / e);
  // Bracket for high-eccentricity near-parabolic passages.
  let lo = -Math.max(2, Math.abs(H) + 2),
    hi = -lo;
  for (let i = 0; i < 40; i++) {
    const value = e * Math.sinh(H) - H - M;
    if (Math.abs(value) < 1e-14) break;
    if (value > 0) hi = H;
    else lo = H;
    const next = H - value / (e * Math.cosh(H) - 1);
    H = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  return Math.atan2(Math.sqrt(e * e - 1) * Math.sinh(H), e - Math.cosh(H));
}

// Rectilinear states lack a defined orbital plane. Use an adaptive Verlet
// integration for this rare limiting case (for example, a total velocity cancel).
function radialCoast(s, b, dt) {
  let remaining = dt;
  while (remaining > 1e-8 && s.status === 'flying') {
    const r = len(s.r);
    const step = Math.min(remaining, 0.012 * Math.sqrt(r ** 3 / b.mu));
    const a = scalar(s.r, -b.mu / r ** 3),
      vHalf = add(s.v, scalar(a, step / 2));
    const next = add(s.r, scalar(vHalf, step)),
      nr = len(next);
    if (nr <= b.radius) {
      const fraction = clamp((r - b.radius) / Math.max(r - nr, 1e-8), 0, 1);
      s.r = scalar(unit(next), b.radius);
      s.time += step * fraction;
      s.status = 'impact';
      s.pending = null;
      return;
    }
    s.v = add(vHalf, scalar(next, ((-b.mu / nr ** 3) * step) / 2));
    s.r = next;
    s.time += step;
    remaining -= step;
  }
}

export function coast(s, b, dt) {
  if (!(dt > 0 && Number.isFinite(dt)) || s.status !== 'flying') return;
  const o = elements(s.r, s.v, b.mu);
  if (o.p < b.radius * 1e-8) {
    radialCoast(s, b, dt);
    return;
  }
  let hit = false;
  if (o.peri <= b.radius && o.e > 1e-12) {
    const inboundAngle = -Math.acos(clamp((o.p / b.radius - 1) / o.e, -1, 1));
    const intercept = timeToAngle(o, inboundAngle);
    if (intercept <= dt) {
      dt = intercept;
      hit = true;
    }
  }
  const f = angleAfter(o, dt);
  s.r = conicPoint(o, f);
  const scale = Math.sqrt(b.mu / o.p);
  s.v = add(scalar(o.major, -scale * Math.sin(f)), scalar(o.minor, scale * (o.e + Math.cos(f))));
  s.time += dt;
  if (hit) {
    s.r = scalar(unit(s.r), b.radius);
    s.status = 'impact';
    s.pending = null;
  }
}

export function remainingDV(s) {
  return EXHAUST * Math.log1p(s.fuel / DRY_MASS);
}

function burnVector(s, dir) {
  const direction = unit(s.v),
    radial = unit(s.r),
    normal = unit(cross(s.r, s.v));
  return {
    prograde: direction,
    retrograde: scalar(direction, -1),
    outward: radial,
    inward: scalar(radial, -1),
    normal,
    antinormal: scalar(normal, -1),
  }[dir];
}

export function impulse(s, dir, amount) {
  if (s.status !== 'flying' || !Number.isFinite(amount) || amount <= 0 || !(dir in DIRECTIONS))
    return 0;
  const axis = burnVector(s, dir);
  const applied = Math.min(remainingDV(s), amount);
  if (applied < 1e-8 || len(axis) < 0.99) return 0;
  s.v = add(s.v, scalar(axis, applied / 1000));
  s.fuel = clamp((DRY_MASS + s.fuel) * Math.exp(-applied / EXHAUST) - DRY_MASS, 0, FUEL_MASS);
  s.burns += 1;
  return applied;
}

export function stationAt(s, b, t = s.time) {
  const R = s.targetRadius,
    rate = Math.sqrt(b.mu / R ** 3),
    f = s.stationPhase + t * rate;
  return {
    r: [R * Math.cos(f), R * Math.sin(f), 0],
    v: [-R * rate * Math.sin(f), R * rate * Math.cos(f), 0],
  };
}

export function nodeDelay(s, b, node) {
  if (node === 'now') return 0;
  if (s.mission === 'free' && node === 'transfer') return Infinity;
  const o = elements(s.r, s.v, b.mu);
  if (node === 'transfer') {
    if (!o.bound || o.e > 0.04 || o.radius >= s.targetRadius * 0.99) return Infinity;
    const R = s.targetRadius,
      nr = Math.sqrt(b.mu / R ** 3),
      nc = Math.sqrt(b.mu / o.a ** 3);
    const required = Math.PI - nr * Math.PI * Math.sqrt(((o.a + R) / 2) ** 3 / b.mu);
    const phase = s.stationPhase + s.time * nr - Math.atan2(s.r[1], s.r[0]);
    let phaseError = wrap(phase - required);
    if (phaseError > TAU - 1e-8) phaseError = 0;
    return phaseError / (nc - nr);
  }
  if (node === 'apo' && !o.bound) return Infinity;
  if (node === 'equator') {
    const n = cross([0, 0, 1], o.normal);
    const ascending = len(n) > 1e-8 ? unit(n) : [1, 0, 0];
    return timeToAngle(o, Math.atan2(dot(ascending, o.minor), dot(ascending, o.major)));
  }
  return timeToAngle(o, node === 'apo' ? Math.PI : 0);
}

export function preview(s, b, dir, amount, node) {
  const delay = nodeDelay(s, b, node);
  if (!Number.isFinite(delay)) return null;
  const copy = { ...s, pending: null };
  coast(copy, b, delay);
  if (copy.status !== 'flying') return null;
  const delta = impulse(copy, dir, amount);
  return { point: copy.r, orbit: elements(copy.r, copy.v, b.mu), delay, delta };
}

export function missionProgress(s, b) {
  if (s.mission === 'free')
    return { nearTarget: false, circular: false, distance: null, relativeSpeed: null, achieved: false };
  const o = elements(s.r, s.v, b.mu);
  const tolerance = Math.min(0.025 * s.targetRadius, 0.12 * (s.targetRadius - s.startRadius));
  const nearTarget = Math.abs(o.apo - s.targetRadius) < tolerance;
  const circular = nearTarget && Math.abs(o.peri - s.targetRadius) < tolerance;
  const station = stationAt(s, b);
  const distance = len(sub(s.r, station.r)),
    relativeSpeed = len(sub(s.v, station.v)) * 1000;
  const rendezvous = distance < Math.max(8, s.targetRadius * 0.012) && relativeSpeed < 20;
  return {
    nearTarget,
    circular,
    distance,
    relativeSpeed,
    achieved:
      s.mission === 'landing'
        ? s.status === 'landed'
        : o.bound &&
          o.peri > b.radius &&
          (s.mission === 'survey'
            ? o.inclination >= s.targetInclination - 0.05
            : s.mission === 'station'
              ? rendezvous && circular
              : circular),
  };
}

export function guidance(s, b) {
  if (s.mission === 'free') return null;
  const o = elements(s.r, s.v, b.mu);
  if (s.status !== 'flying' || !o.bound || s.complete) return null;
  if (s.mission === 'survey') {
    const delay = nodeDelay(s, b, 'equator');
    const at = { ...s };
    coast(at, b, delay);
    const desired = s.targetInclination - o.inclination;
    return {
      node: 'equator',
      dir: desired >= 0 ? 'normal' : 'antinormal',
      amount: Math.ceil(((Math.abs(Math.tan(desired * rad)) * o.h) / len(at.r)) * 1000),
    };
  }
  const R = s.targetRadius,
    nearApo = missionProgress(s, b).nearTarget;
  const node = nearApo
    ? 'apo'
    : s.mission === 'station' && o.e < 0.04 && o.a < R * 0.99
      ? 'transfer'
      : 'peri';
  const delay = nodeDelay(s, b, node);
  if (!Number.isFinite(delay)) return null;
  const at = { ...s };
  coast(at, b, delay);
  if (at.status !== 'flying') return null;
  const r = len(at.r);
  const desired = nearApo ? Math.sqrt(b.mu / r) : Math.sqrt(b.mu * (2 / r - 2 / (r + R)));
  const dv = (desired - len(at.v)) * 1000;
  return {
    node,
    dir: dv >= 0 ? 'prograde' : 'retrograde',
    amount: Math.max(1, Math.round(Math.abs(dv))),
  };
}

export function descentTelemetry(s, b) {
  const up = unit(s.r),
    vertical = dot(s.v, up) * 1000;
  const drift = sub(s.v, scalar(up, vertical / 1000));
  return {
    height: Math.max(0, len(s.r) - b.radius) * 1000,
    vertical,
    drift: len(drift) * 1000,
    driftVector: scalar(drift, 1000),
    up,
    gravity: (1000 * b.mu) / len(s.r) ** 2,
    maxAccel: s.lander.peakThrust / (DRY_MASS + s.fuel),
  };
}

// Powered terminal descent. Resolve forces in the local vertical frame and
// integrate fuel flow at subsecond intervals, including during accelerated time.
function advanceDescent(s, b, dt) {
  const l = s.lander;
  while (dt > 1e-8 && s.status === 'flying') {
    let step = Math.min(dt, 0.16);
    const t = descentTelemetry(s, b);
    let accel = l.mode === 'manual' ? (l.power / 100) * t.maxAccel : 0;
    let lateral = 0,
      vertical = accel;
    if (l.mode === 'auto') {
      const targetSpeed = -Math.min(42, Math.sqrt(0.7 * 0.7 + 1.35 * t.height));
      vertical = clamp(t.gravity + (targetSpeed - t.vertical) * 0.85, 0, t.maxAccel);
      lateral = Math.min(t.drift * 0.45, vertical * 0.65);
      accel = Math.hypot(vertical, lateral);
    } else if (l.mode === 'manual' && l.brake) {
      lateral = Math.min(t.drift * 0.45, accel * 0.55);
      vertical = Math.sqrt(Math.max(0, accel ** 2 - lateral ** 2));
    }
    const usedAccel = Math.min(accel, t.maxAccel, (s.fuel * EXHAUST) / (step * (DRY_MASS + s.fuel)));
    const factor = accel > 0 ? usedAccel / accel : 0;
    const gravity = scalar(t.up, -t.gravity);
    const thrust = add(scalar(t.up, vertical * factor), scalar(unit(t.driftVector), -lateral * factor));
    const a = scalar(add(gravity, thrust), 0.001);
    const trial = add(s.r, add(scalar(s.v, step), scalar(a, 0.5 * step * step)));
    const contact = len(trial) <= b.radius;
    if (contact) {
      let lo = 0,
        hi = step;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        const r = add(s.r, add(scalar(s.v, mid), scalar(a, 0.5 * mid * mid)));
        if (len(r) > b.radius) lo = mid;
        else hi = mid;
      }
      step = hi;
    }
    s.r = add(s.r, add(scalar(s.v, step), scalar(a, 0.5 * step * step)));
    s.v = add(s.v, scalar(a, step));
    const force = usedAccel * (DRY_MASS + s.fuel);
    s.fuel = Math.max(0, s.fuel - (force / EXHAUST) * step);
    l.throttle = force / l.peakThrust;
    s.time += step;
    dt -= step;
    if (contact) {
      s.r = scalar(unit(s.r), b.radius);
      const end = descentTelemetry(s, b);
      s.complete = Math.abs(end.vertical) <= 2.5 && end.drift <= 1;
      s.status = s.complete ? 'landed' : 'impact';
      s.completedAt = s.time;
      l.throttle = 0;
      l.mode = 'off';
    }
  }
}

export function advanceFlight(s, b, dt) {
  if (s.status !== 'flying' || !(dt >= 0 && Number.isFinite(dt))) return;
  if (s.mission === 'landing') {
    advanceDescent(s, b, dt);
    return;
  }
  if (s.pending && s.pending.time <= s.time + dt + 1e-6) {
    const p = s.pending,
      before = Math.max(0, p.time - s.time);
    s.pending = null;
    coast(s, b, before);
    impulse(s, p.dir, p.amount);
    if (s.status === 'flying' && missionProgress(s, b).achieved) s.complete = true;
    dt = Math.max(0, dt - before);
  }
  coast(s, b, dt);
  if (s.status === 'flying' && !s.complete && missionProgress(s, b).achieved) s.complete = true;
}

export function queueBurn(s, b, dir, amount, node = 'now') {
  if (
    s.pending ||
    s.status !== 'flying' ||
    !(amount > 0) ||
    !Number.isFinite(amount) ||
    !Object.prototype.hasOwnProperty.call(DIRECTIONS, dir)
  )
    return false;
  const p = preview(s, b, dir, amount, node);
  if (!p || p.delta < 1e-8) return false;
  s.pending = { dir, node, amount: p.delta, time: s.time + p.delay };
  if (p.delay < 0.001) advanceFlight(s, b, 0.001);
  return true;
}

export function validFlight(s, b) {
  const vector = (x) => Array.isArray(x) && x.length === 3 && x.every(Number.isFinite);
  return (
    !!s &&
    s.version === 1 &&
    s.primary === b.id &&
    Object.prototype.hasOwnProperty.call(MISSIONS, s.mission) &&
    ['flying', 'impact', 'landed'].includes(s.status) &&
    (s.mission !== 'landing' ||
      (s.lander &&
        ['off', 'auto', 'manual'].includes(s.lander.mode) &&
        Number.isFinite(s.lander.power) &&
        s.lander.power >= 0 &&
        s.lander.power <= 100 &&
        s.lander.peakThrust === 32000 &&
        Number.isFinite(s.lander.throttle) &&
        typeof s.lander.brake === 'boolean')) &&
    vector(s.r) &&
    vector(s.v) &&
    [s.time, s.fuel, s.startRadius, s.burns].every(Number.isFinite) &&
    (s.mission === 'free'
      ? !s.complete && s.status !== 'landed'
      : [s.targetRadius, s.stationPhase, s.targetInclination].every(Number.isFinite) &&
        s.targetRadius > s.startRadius) &&
    s.time >= 0 &&
    s.fuel >= 0 &&
    s.fuel <= FUEL_MASS &&
    s.startRadius > b.radius &&
    len(s.r) >= b.radius * 0.99999 &&
    typeof s.complete === 'boolean' &&
    (!s.pending ||
      (Object.prototype.hasOwnProperty.call(DIRECTIONS, s.pending.dir) &&
        Number.isFinite(s.pending.time) &&
        s.pending.time >= s.time - 1e-4 &&
        Number.isFinite(s.pending.amount) &&
        s.pending.amount > 0))
  );
}
