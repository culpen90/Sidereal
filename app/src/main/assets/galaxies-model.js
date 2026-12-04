// kpc, Myr and 10^10 solar masses. Disk and halo potentials move with each core.
// The halo uses Hernquist (1990), equation 5, with a small central softening length.
// https://articles.adsabs.harvard.edu/pdf/1990ApJ...356..359H
export const GALACTIC_G = 0.04498502;
export const KM_S_PER_KPC_MYR = 977.79222;
export const DEFAULT_ENCOUNTER = Object.freeze({
  massRatio: 0.57,
  passage: 7,
  halo: 1,
  geometry: 'prograde',
});
const TAU = 2 * Math.PI;
const haloSoft2 = 0.1 ** 2;

function randomSequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
}
function limit(value, low, high) {
  if (!Number.isFinite(value) || value < low || value > high)
    throw new RangeError('Encounter parameter out of range');
  return value;
}
function modelParameters(options) {
  const raw = { ...DEFAULT_ENCOUNTER, ...options };
  if (!['prograde', 'retrograde', 'polar'].includes(raw.geometry))
    throw new RangeError('Unknown encounter geometry');
  return {
    massRatio: limit(raw.massRatio, 0.2, 1.5),
    passage: limit(raw.passage, 0, 24),
    halo: limit(raw.halo, 0, 2),
    geometry: raw.geometry,
  };
}
function core(stellarMass, haloLevel) {
  const size = (stellarMass / 5.3) ** 0.36;
  return {
    mass: stellarMass,
    haloMass: stellarMass * 7 * haloLevel,
    discScale: 2.12 * size,
    haloScale: 13.6 * size,
    stellarMu: GALACTIC_G * stellarMass,
    haloMu: GALACTIC_G * stellarMass * 7 * haloLevel,
    pos: [0, 0, 0],
    vel: [0, 0, 0],
  };
}
function potential(r, mu, soft, haloMu, haloScale) {
  return -mu / Math.sqrt(r * r + soft * soft) - haloMu / (Math.sqrt(r * r + haloSoft2) + haloScale);
}
function coefficient(r2, mu, soft2, haloMu, haloScale) {
  const disc = r2 + soft2,
    haloRadius = Math.sqrt(r2 + haloSoft2),
    halo = haloRadius + haloScale;
  return mu / (disc * Math.sqrt(disc)) + haloMu / (haloRadius * halo * halo);
}
function oriented(x, y, z, tilt, turn) {
  const c = Math.cos(tilt),
    s = Math.sin(tilt),
    ct = Math.cos(turn),
    st = Math.sin(turn);
  const py = y * c - z * s;
  return [x * ct - py * st, x * st + py * ct, y * s + z * c];
}

export class GalaxyEncounter {
  constructor(options = {}, count = 12000, seed = 39847) {
    this.parameters = modelParameters(options);
    this.count = Math.round(limit(count, 32, 50000));
    this.time = 0;
    const { massRatio, passage, halo, geometry } = this.parameters;
    this.cores = [core(5.3, halo), core(5.3 * massRatio, halo)];
    const [a, b] = this.cores;
    // The mutual force is symmetric. Its softened potential also determines the inbound state.
    this.pair = {
      mu: a.stellarMu + b.stellarMu,
      soft: Math.hypot(a.discScale, b.discScale),
      haloMu: a.haloMu + b.haloMu,
      haloScale: (a.haloScale + b.haloScale) * 0.5,
    };
    const p = this.pair,
      start = 43,
      energy = 0.005;
    const phi = (r) => potential(r, p.mu, p.soft, p.haloMu, p.haloScale);
    const angularMomentum = passage * Math.sqrt(2 * (energy - phi(passage)));
    const tangent = angularMomentum / start;
    const radial = -Math.sqrt(Math.max(0, 2 * (energy - phi(start)) - tangent * tangent));
    const share = b.mass / (a.mass + b.mass);
    a.pos[0] = -start * share;
    b.pos[0] = start * (1 - share);
    a.vel = [-radial * share, -tangent * share, 0];
    b.vel = [radial * (1 - share), tangent * (1 - share), 0];
    this.position = new Float64Array(this.count * 3);
    this.velocity = new Float64Array(this.count * 3);
    this.acceleration = new Float64Array(this.count * 3);
    this.photometry = new Float32Array(this.count * 5);
    this.minimumSeparation = start;
    const random = randomSequence(seed);
    const boundary = Math.round(this.count / (1 + massRatio ** 0.75));
    this.seedDisk(0, boundary, a, random, 0.26, 0.5, false);
    const secondaryTilt = { prograde: -0.35, retrograde: 2.55, polar: Math.PI * 0.5 }[geometry];
    this.seedDisk(boundary, this.count, b, random, secondaryTilt, -0.76, true);
    this.coreAcceleration = new Float64Array(6);
    this.forces();
  }
  seedDisk(start, end, center, random, tilt, turn, companion) {
    const size = center.discScale / 2.12;
    for (let i = start; i < end; i++) {
      const bulge = random() < 0.21;
      const arm = !bulge && random() < 0.63;
      const typical = bulge ? 0.94 : 3.18;
      const scale = typical * size;
      let radius;
      do radius = Math.max(0.11, -scale * Math.log(random() * random()));
      while (radius > scale * 5.45);
      const spread = random() + random() + random() - 1.5;
      let angle = random() * TAU;
      if (arm) {
        const r = radius / size;
        const branch = random() < 0.5 ? 0 : 1;
        const fork = random() < 0.21 ? Math.tanh((r - 6) * 0.44) * 0.49 : 0;
        const ridge =
          (companion ? 2.32 : 2.8) * Math.log(0.65 + r) +
          0.14 * Math.sin(r * 0.78 + branch * 2.1) +
          0.14 * Math.cos(r * 0.33);
        angle =
          branch * (Math.PI + 0.14) + ridge + fork + spread * (0.45 + 0.25 * Math.sin(r * 0.45) ** 2);
      }
      let x = radius * Math.cos(angle),
        y = radius * Math.sin(angle);
      let z = (random() + random() + random() - 1.5) * (0.16 * size + 0.038 * radius);
      let tx = -Math.sin(angle),
        ty = Math.cos(angle),
        tz = 0;
      if (bulge) {
        const sinLat = 2 * random() - 1,
          cosLat = Math.sqrt(1 - sinLat * sinLat);
        x *= cosLat;
        y *= cosLat;
        z = radius * sinLat;
        const roll = random() * TAU;
        tx = -Math.sin(angle) * Math.cos(roll) - Math.cos(angle) * sinLat * Math.sin(roll);
        ty = Math.cos(angle) * Math.cos(roll) - Math.sin(angle) * sinLat * Math.sin(roll);
        tz = cosLat * Math.sin(roll);
      }
      const magnitude = Math.hypot(x, y, z);
      const velocity =
        magnitude *
        Math.sqrt(
          coefficient(
            magnitude * magnitude,
            center.stellarMu,
            center.discScale ** 2,
            center.haloMu,
            center.haloScale,
          ),
        ) *
        (0.97 + 0.06 * random());
      const offset = oriented(x, y, z, tilt, turn),
        tangent = oriented(tx, ty, tz, tilt, turn);
      for (let k = 0; k < 3; k++) {
        this.position[i * 3 + k] = center.pos[k] + offset[k];
        this.velocity[i * 3 + k] = center.vel[k] + tangent[k] * velocity;
      }
      const warm = bulge || radius < 2.55 * size || random() < (companion ? 0.28 : 0.16);
      const cloud = arm && random() < 0.06;
      const rgb = warm
        ? [1, 0.75 + 0.19 * random(), 0.48 + 0.22 * random()]
        : cloud
          ? [0.95, 0.55, 0.68]
          : [0.57 + 0.22 * random(), 0.73 + 0.15 * random(), 1];
      const brighter = random() ** 5;
      this.photometry.set(
        [
          ...rgb,
          0.88 + random() * 1.48 + brighter * 0.94,
          (0.38 + 0.54 * brighter) * (bulge ? 1.04 : 1),
        ],
        i * 5,
      );
    }
  }
  forces() {
    const [a, b] = this.cores,
      p = this.pair;
    const x = b.pos[0] - a.pos[0],
      y = b.pos[1] - a.pos[1],
      z = b.pos[2] - a.pos[2];
    const distance2 = x * x + y * y + z * z;
    this.minimumSeparation = Math.min(this.minimumSeparation, Math.sqrt(distance2));
    const pairPull = coefficient(distance2, p.mu, p.soft * p.soft, p.haloMu, p.haloScale);
    const share = b.mass / (a.mass + b.mass);
    for (let axis = 0; axis < 3; axis++) {
      const component = (b.pos[axis] - a.pos[axis]) * pairPull;
      this.coreAcceleration[axis] = component * share;
      this.coreAcceleration[3 + axis] = -component * (1 - share);
    }
    const positions = this.position,
      force = this.acceleration;
    const as = a.discScale * a.discScale,
      bs = b.discScale * b.discScale;
    for (let i = 0; i < positions.length; i += 3) {
      const ax = a.pos[0] - positions[i],
        ay = a.pos[1] - positions[i + 1],
        az = a.pos[2] - positions[i + 2];
      const bx = b.pos[0] - positions[i],
        by = b.pos[1] - positions[i + 1],
        bz = b.pos[2] - positions[i + 2];
      const ac = coefficient(ax * ax + ay * ay + az * az, a.stellarMu, as, a.haloMu, a.haloScale);
      const bc = coefficient(bx * bx + by * by + bz * bz, b.stellarMu, bs, b.haloMu, b.haloScale);
      force[i] = ax * ac + bx * bc;
      force[i + 1] = ay * ac + by * bc;
      force[i + 2] = az * ac + bz * bc;
    }
  }
  advance(duration) {
    if (!Number.isFinite(duration) || duration < 0 || duration > 5000)
      throw new RangeError('Invalid encounter duration');
    if (!duration) return;
    const steps = Math.ceil(duration / 0.45),
      dt = duration / steps,
      half = dt * 0.5;
    const position = this.position,
      velocity = this.velocity,
      force = this.acceleration;
    for (let step = 0; step < steps; step++) {
      for (let k = 0; k < position.length; k++) {
        velocity[k] += force[k] * half;
        position[k] += velocity[k] * dt;
      }
      for (let i = 0; i < 2; i++)
        for (let k = 0; k < 3; k++) {
          this.cores[i].vel[k] += this.coreAcceleration[i * 3 + k] * half;
          this.cores[i].pos[k] += this.cores[i].vel[k] * dt;
        }
      this.forces();
      for (let k = 0; k < position.length; k++) velocity[k] += force[k] * half;
      for (let i = 0; i < 2; i++)
        for (let k = 0; k < 3; k++) this.cores[i].vel[k] += this.coreAcceleration[i * 3 + k] * half;
    }
    this.time += duration;
  }
  metrics() {
    const [a, b] = this.cores;
    const distance = Math.hypot(...a.pos.map((n, i) => n - b.pos[i]));
    const speed = Math.hypot(...a.vel.map((n, i) => n - b.vel[i]));
    return {
      distance,
      speed: speed * KM_S_PER_KPC_MYR,
      minimum: this.minimumSeparation,
      energy:
        0.5 * speed * speed +
        potential(distance, this.pair.mu, this.pair.soft, this.pair.haloMu, this.pair.haloScale),
    };
  }
}
