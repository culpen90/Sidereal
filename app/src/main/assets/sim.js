// All inertial vectors use AU, Earth masses and days. The reference plane is XY.
// G uses Earth's measured gravitational parameter: https://ssd.jpl.nasa.gov/astro_par.html
export const AU_KM = 149597870.7;
export const G = (398600.435507 * 86400 ** 2) / AU_KM ** 3;
export const MAX_BODIES = 64;
const SUN_MASS = 132712440041.27942 / 398600.435507;
const TAU = 2 * Math.PI;
const DEG = Math.PI / 180;
const TRAIL_LIMIT = 192;
const EVENT_LIMIT = 64;

export const SCENARIOS = Object.freeze([
  { id: 'solar', name: 'Solar System', description: 'The Sun, eight planets and Earth’s Moon.' },
  {
    id: 'binary',
    name: 'Binary stars',
    description: 'Two stars and their planetary systems orbit a common center of mass.',
  },
  {
    id: 'moons',
    name: 'Galilean moons',
    description: 'Track Io, Europa, Ganymede and Callisto around Jupiter.',
  },
  {
    id: 'encounter',
    name: 'Comet passage',
    description: 'A tilted comet sweeps across a rocky inner system.',
  },
  {
    id: 'eight',
    name: 'Three-body figure eight',
    description: 'Three equal stars chase each other along a shared figure-eight path.',
  },
  {
    id: 'trojans',
    name: 'Trojan companions',
    description: 'Asteroids librate ahead of and behind a giant planet in a 1:1 resonance.',
  },
]);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function number(value, low, high, label) {
  if (!Number.isFinite(value) || value < low || value > high) throw new RangeError('Invalid ' + label);
  return value;
}

function vector(value, label, max) {
  if (!Array.isArray(value) || value.length !== 3) throw new RangeError('Invalid ' + label);
  return value.map((x) => number(x, -max, max, label));
}

function bodyFrom(data) {
  if (!data || typeof data.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(data.id)) {
    throw new RangeError('Invalid body ID');
  }
  if (typeof data.name !== 'string' || !data.name.trim()) throw new RangeError('Give the body a name');
  if (!/^#[0-9a-f]{6}$/i.test(data.color)) throw new RangeError('Use a six-digit color');
  const types = ['star', 'rocky', 'gas', 'ice', 'moon', 'comet', 'asteroid', 'planet'];
  if (!types.includes(data.type)) throw new RangeError('Unknown body type');
  return {
    id: data.id,
    name: data.name.trim().slice(0, 64),
    type: data.type,
    color: data.color,
    mass: number(data.mass, 1e-18, 1e12, 'mass in Earth masses'),
    radiusKm: number(data.radiusKm, 0.001, 1e10, 'radius in km'),
    position: vector(data.position, 'position', 1e14),
    velocity: vector(data.velocity, 'velocity', 1e9),
    parentId: data.parentId ?? null,
    trail: [],
    nextTrailAt: 0,
  };
}

function fixed(id, name, type, mass, radiusKm, color) {
  return bodyFrom({ id, name, type, mass, radiusKm, color, position: [0, 0, 0], velocity: [0, 0, 0] });
}

// Solve the elliptic Kepler equation, then rotate the perifocal basis into the ecliptic.
function keplerState(a, eccentricity, incDeg, nodeDeg, periDeg, meanDeg, totalMass) {
  const mean = (meanDeg * DEG) % TAU;
  let eccentric = mean;
  for (let i = 0; i < 16; i++) {
    const correction =
      (eccentric - eccentricity * Math.sin(eccentric) - mean) /
      (1 - eccentricity * Math.cos(eccentric));
    eccentric -= correction;
    if (Math.abs(correction) < 1e-14) break;
  }
  const node = nodeDeg * DEG,
    peri = periDeg * DEG,
    inc = incDeg * DEG;
  const ascending = [Math.cos(node), Math.sin(node), 0];
  const north = [-Math.sin(node) * Math.cos(inc), Math.cos(node) * Math.cos(inc), Math.sin(inc)];
  const p = add(scale(ascending, Math.cos(peri)), scale(north, Math.sin(peri)));
  const q = add(scale(ascending, -Math.sin(peri)), scale(north, Math.cos(peri)));
  const sin = Math.sin(eccentric),
    cos = Math.cos(eccentric);
  const b = Math.sqrt(1 - eccentricity ** 2);
  const speed = Math.sqrt((G * totalMass) / a) / (1 - eccentricity * cos);
  return {
    position: add(scale(p, a * (cos - eccentricity)), scale(q, a * b * sin)),
    velocity: add(scale(p, -speed * sin), scale(q, speed * b * cos)),
  };
}

function place(body, primary, elements, totalMass = body.mass + primary.mass) {
  const state = keplerState(...elements, totalMass);
  body.position = add(primary.position, state.position);
  body.velocity = add(primary.velocity, state.velocity);
  body.parentId = primary.id;
  return body;
}

function recenter(bodies) {
  let position = [0, 0, 0],
    velocity = [0, 0, 0],
    mass = 0;
  for (const b of bodies) {
    position = add(position, scale(b.position, b.mass));
    velocity = add(velocity, scale(b.velocity, b.mass));
    mass += b.mass;
  }
  for (const b of bodies) {
    b.position = sub(b.position, scale(position, 1 / mass));
    b.velocity = sub(b.velocity, scale(velocity, 1 / mass));
  }
}

// Rounded J2000 starting elements (a, e, I, L, longitude of perihelion, ascending node).
// https://ssd.jpl.nasa.gov/planets/approx_pos.html
// Approximate physical data: https://ssd.jpl.nasa.gov/planets/phys_par.html
const PLANETS = [
  [
    'mercury',
    'Mercury',
    'rocky',
    0.055275,
    2439.4,
    '#aca79e',
    0.38709927,
    0.20563593,
    7.00498,
    252.2503,
    77.4578,
    48.3308,
  ],
  [
    'venus',
    'Venus',
    'rocky',
    0.815,
    6051.8,
    '#deb67a',
    0.72333566,
    0.00677672,
    3.39468,
    181.9791,
    131.6025,
    76.6798,
  ],
  [
    'earth',
    'Earth',
    'rocky',
    1,
    6371.0,
    '#78b4f8',
    1.00000261,
    0.01671123,
    -0.000015,
    100.4646,
    102.9377,
    0,
  ],
  [
    'mars',
    'Mars',
    'rocky',
    0.107446,
    3389.5,
    '#dc8b64',
    1.52371034,
    0.0933941,
    1.84969,
    -4.5534,
    -23.9436,
    49.5595,
  ],
  [
    'jupiter',
    'Jupiter',
    'gas',
    317.83,
    69911,
    '#dca67d',
    5.202887,
    0.04838624,
    1.3044,
    34.3964,
    14.7285,
    100.4739,
  ],
  [
    'saturn',
    'Saturn',
    'gas',
    95.16,
    58232,
    '#dfc794',
    9.53667594,
    0.05386179,
    2.48599,
    49.9542,
    92.5989,
    113.6624,
  ],
  [
    'uranus',
    'Uranus',
    'ice',
    14.536,
    25362,
    '#83d3d0',
    19.18916464,
    0.04725744,
    0.77264,
    313.2381,
    170.9543,
    74.0169,
  ],
  [
    'neptune',
    'Neptune',
    'ice',
    17.148,
    24622,
    '#6f97ed',
    30.06992276,
    0.00859048,
    1.77004,
    -55.12,
    44.9648,
    131.7842,
  ],
];

function solar() {
  const sun = fixed('sun', 'Sun', 'star', SUN_MASS, 695700, '#ffd896');
  const moon = fixed('moon', 'Moon', 'moon', 0.01230004, 1737.4, '#d4d9df');
  const bodies = [sun];
  for (const row of PLANETS) {
    const b = fixed(...row.slice(0, 6));
    const [a, e, i, longitude, peri, node] = row.slice(6);
    const subsystemMass = b.id === 'earth' ? b.mass + moon.mass : b.mass;
    place(b, sun, [a, e, i, node, peri - node, longitude - peri], sun.mass + subsystemMass);
    if (b.id === 'earth') {
      // Split Earth and the Moon around the tabulated Earth–Moon barycenter.
      const rel = keplerState(384400 / AU_KM, 0.0549, 5.145, 125.08, 318.15, 134.96, subsystemMass);
      b.position = sub(b.position, scale(rel.position, moon.mass / subsystemMass));
      b.velocity = sub(b.velocity, scale(rel.velocity, moon.mass / subsystemMass));
      moon.position = add(b.position, rel.position);
      moon.velocity = add(b.velocity, rel.velocity);
      moon.parentId = b.id;
    }
    bodies.push(b);
  }
  bodies.push(moon);
  return bodies;
}

function binary() {
  const first = fixed('vesper', 'Vesper A', 'star', 0.94 * SUN_MASS, 651000, '#ffdb9a');
  const second = place(
    fixed('ember', 'Vesper B', 'star', 0.52 * SUN_MASS, 392000, '#ffa37f'),
    first,
    [8.4, 0.24, 12, 46, 35, 18],
  );
  return [
    first,
    second,
    place(fixed('brass', 'Brass', 'rocky', 0.67, 5280, '#d09367'), first, [0.49, 0.1, 4, 5, 78, 80]),
    place(
      fixed('estuary', 'Estuary', 'rocky', 1.34, 7090, '#6abec2'),
      first,
      [1.13, 0.03, 2, 63, 10, 200],
    ),
    place(fixed('rime', 'Rime', 'ice', 8.2, 19200, '#a4c5e9'), second, [0.66, 0.06, 9, 80, 24, 70]),
  ];
}

function moons() {
  const jupiter = fixed('jupiter', 'Jupiter', 'gas', 317.83, 69911, '#dca67d');
  const specs = [
    ['io', 'Io', 0.01495, 1821.6, '#d8bc66', 421700, 0.0041, 0.04, 36],
    ['europa', 'Europa', 0.008035, 1560.8, '#bb9b85', 671100, 0.009, 0.47, -72],
    ['ganymede', 'Ganymede', 0.02481, 2634.1, '#c2b6a7', 1070400, 0.0013, 0.2, -35],
    ['callisto', 'Callisto', 0.01802, 2410.3, '#8f857c', 1882700, 0.0074, 0.28, 134],
  ];
  return [
    jupiter,
    ...specs.map(([id, name, mass, radius, color, distance, e, i, angle]) =>
      place(fixed(id, name, 'moon', mass, radius, color), jupiter, [
        distance / AU_KM,
        e,
        i,
        0,
        0,
        angle,
      ]),
    ),
  ];
}

function encounter() {
  const star = fixed('sable', 'Sable', 'star', 0.79 * SUN_MASS, 546000, '#ffc98d');
  const giant = place(
    fixed('gale', 'Gale', 'gas', 124, 53400, '#9cb6cc'),
    star,
    [2.8, 0.04, 1, 29, 14, 44],
  );
  const comet = place(
    fixed('quill', 'Quill', 'comet', 3e-11, 3.4, '#a0e2e3'),
    star,
    [3.1, 0.93, 57, 22, -40, -14],
  );
  const bodies = [
    star,
    giant,
    comet,
    place(fixed('basin', 'Basin', 'rocky', 0.37, 4150, '#d49b78'), star, [0.62, 0.04, 2, 28, -15, 106]),
    place(fixed('fen', 'Fen', 'rocky', 1.95, 7900, '#89c4ba'), star, [1.19, 0.13, 3, 7, -44, 12]),
  ];
  for (let i = 0; i < 12; i++) {
    const angle = i * 137.507;
    const distance = 1.72 + 0.14 * Math.sin(angle * DEG);
    const stone = fixed('fragment-' + i, 'Fragment ' + (i + 1), 'asteroid', 7e-7, 74, '#acb0bc');
    bodies.push(place(stone, star, [distance, 0.08, (i % 4) * 2, angle, 20, angle * 0.42]));
  }
  return bodies;
}

const EIGHT_SCALE = 0.34;
const EIGHT_MASS = 0.42 * SUN_MASS;
const EIGHT_PERIOD = 6.32591398 * Math.sqrt(EIGHT_SCALE ** 3 / (G * EIGHT_MASS));

// Simó's initial conditions for the Chenciner–Montgomery choreography.
// https://people.ucsc.edu/~rmont/talks/Heidelberg2Problems.pdf
function figureEight() {
  const speed = Math.sqrt((G * EIGHT_MASS) / EIGHT_SCALE);
  const specs = [
    ['weft', 'Weft', '#ffcc8b', 1, 1],
    ['lumen', 'Lumen', '#f4b8a3', -1, 1],
    ['arco', 'Arco', '#c8d9fa', 0, -2],
  ];
  return specs.map(([id, name, color, positionSign, velocityScale]) => {
    const body = fixed(id, name, 'star', EIGHT_MASS, 322000, color);
    body.position = [
      0.97000436 * EIGHT_SCALE * positionSign || 0,
      -0.24308753 * EIGHT_SCALE * positionSign || 0,
      0,
    ];
    body.velocity = [0.466203685 * speed * velocityScale, 0.43236573 * speed * velocityScale, 0];
    return body;
  });
}

function trojans() {
  const star = fixed('cairn', 'Cairn', 'star', 0.91 * SUN_MASS, 642000, '#ffdc9a');
  const giant = place(
    fixed('ochre', 'Ochre', 'gas', 247, 64600, '#dbad82'),
    star,
    [2.2, 0, 0, 0, 0, 0],
  );
  const bodies = [star, giant];
  const specs = [
    ['reed', 'Reed', 51, 1.001],
    ['flint', 'Flint', 64, 0.997],
    ['marl', 'Marl', -53, 1.002],
    ['mica', 'Mica', -66, 0.999],
  ];
  // Near the triangular equilibria, the angular speed follows the combined star–planet mass.
  for (const [id, name, longitude, radialOffset] of specs) {
    const rock = fixed(id, name, 'asteroid', 4e-7, 68, '#a5b9bb');
    bodies.push(place(rock, star, [2.2 * radialOffset, 0, 0, 0, 0, longitude], star.mass + giant.mass));
  }
  return bodies;
}

function generationParameters(input = {}) {
  const seed = number(input.seed ?? 1, 0, 0xffffffff, 'seed (0–4294967295)');
  const count = number(input.count ?? 7, 1, 18, 'planet count (1–18)');
  if (!Number.isInteger(seed) || !Number.isInteger(count))
    throw new RangeError('Use whole numbers for seed and planet count');
  return {
    seed,
    count,
    starMass: number(input.starMass ?? 1, 0.1, 3, 'star mass (0.1–3 solar masses)'),
  };
}

function randomStream(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = Math.imul(state ^ (state >>> 15), state | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

function generatedSystem({ seed, count, starMass }) {
  const random = randomStream(seed);
  const pick = (options) => options[Math.floor(random() * options.length)];
  const name =
    pick(['An', 'Cal', 'Del', 'In', 'Lor', 'Or', 'Sar', 'Var', 'Vel', 'Zen']) +
    pick(['adia', 'ara', 'axis', 'den', 'elis', 'essa', 'ion', 'ora', 'oris', 'una']);
  const starColor = starMass < 0.55 ? '#ffab82' : starMass < 1.2 ? '#ffda99' : '#d9e6ff';
  const star = fixed(
    'primary',
    name,
    'star',
    starMass * SUN_MASS,
    695700 * starMass ** 0.82,
    starColor,
  );
  const bodies = [star];
  let a = (0.075 + 0.11 * random()) * Math.sqrt(starMass),
    previousE = 0;
  for (let i = 0; i < count; i++) {
    const e = 0.004 + 0.043 * random();
    const giantRegion = a > 1.25 * starMass ** 1.4;
    const draw = random();
    let mass, radiusKm, type, color;
    if (giantRegion && draw < 0.28) {
      type = 'gas';
      mass = Math.min(star.mass * 0.0008, 22 + 215 * random() ** 1.5);
      radiusKm = 6371 * (6.25 + 3.9 * Math.log10(1 + mass / 18));
      color = pick(['#dfbd96', '#b7c8e2', '#df9a76']);
    } else if (giantRegion && draw < 0.83) {
      type = 'ice';
      mass = 3 + 20 * random();
      radiusKm = 6371 * mass ** 0.42;
      color = pick(['#9bd9dc', '#83b8d8', '#9eacd4']);
    } else {
      type = 'rocky';
      mass = 0.07 + 6.7 * random() ** 1.9;
      radiusKm = 6371 * mass ** 0.29;
      color = pick(['#b38c72', '#d5b790', '#86bcb3', '#a0b3c9']);
    }
    if (i > 0) {
      // Keep adjacent periapsis and apoapsis apart by at least six mutual Hill radii.
      const hillHalfGap = 3 * Math.cbrt((mass + bodies[i].mass) / (3 * star.mass));
      const ratio = (1 + previousE + hillHalfGap) / (1 - e - hillHalfGap);
      a *= Math.max(1.33 + 0.29 * random(), ratio * (1 + 0.09 * random()));
    }
    const world = fixed(
      'world-' + (i + 1),
      name + ' ' + String.fromCharCode(98 + i),
      type,
      mass,
      radiusKm,
      color,
    );
    const elements = [a, e, 7 * random() ** 2, 360 * random(), 360 * random(), 360 * random()];
    bodies.push(place(world, star, elements));
    previousE = e;
  }
  return bodies;
}

function seeds(id) {
  switch (id) {
    case 'solar':
      return solar();
    case 'binary':
      return binary();
    case 'moons':
      return moons();
    case 'encounter':
      return encounter();
    case 'eight':
      return figureEight();
    case 'trojans':
      return trojans();
    default:
      throw new RangeError('Unknown system preset');
  }
}

function orbitGeometry(body, primary) {
  const r = sub(body.position, primary.position),
    v = sub(body.velocity, primary.velocity);
  const distance = norm(r),
    speed = norm(v),
    mu = G * (primary.mass + body.mass);
  if (!distance) return null;
  const h = cross(r, v),
    angularMomentum = norm(h);
  const eVector = sub(scale(cross(v, h), 1 / mu), scale(r, 1 / distance));
  const ecc = norm(eVector),
    energy = speed ** 2 / 2 - mu / distance;
  const semilatus = angularMomentum ** 2 / mu;
  const semimajor = Math.abs(energy) > (1e-13 * mu) / distance ? -mu / (2 * energy) : null;
  const bounded = semimajor !== null && semimajor > 0;
  const normal = angularMomentum > 0 ? scale(h, 1 / angularMomentum) : [0, 0, 0];
  const periDirection = ecc > 1e-10 ? scale(eVector, 1 / ecc) : scale(r, 1 / distance);
  const ascendingNode = [-normal[1], normal[0], 0];
  const inPlane = cross(normal, periDirection);
  const bearing = (y, x) => (Math.atan2(y, x) / DEG + 360) % 360;
  const metrics = {
    primaryId: primary.id,
    distance,
    speed,
    energy,
    radialSpeed: dot(r, v) / distance,
    eccentricity: ecc,
    semiMajorAxis: semimajor,
    periapsis: semilatus / (1 + ecc),
    apoapsis: bounded ? semimajor * (1 + ecc) : null,
    period: bounded ? TAU * Math.sqrt(semimajor ** 3 / mu) : null,
    inclination: angularMomentum > 0 ? Math.acos(Math.max(-1, Math.min(1, normal[2]))) / DEG : null,
    ascendingNode: norm(ascendingNode) > 1e-10 ? bearing(ascendingNode[1], ascendingNode[0]) : null,
    trueAnomaly:
      ecc > 1e-10 && angularMomentum > 0 ? bearing(dot(r, inPlane), dot(r, periDirection)) : null,
  };
  return { metrics, semilatus, periDirection, inPlane };
}

// Check the entire drift segment, including a grazing contact between two sampled instants.
function sweptContact(dx, dy, dz, old, i, j, radius2) {
  const x = old[3 * j] - old[3 * i],
    y = old[3 * j + 1] - old[3 * i + 1];
  const z = old[3 * j + 2] - old[3 * i + 2];
  const vx = dx - x,
    vy = dy - y,
    vz = dz - z;
  const length2 = vx * vx + vy * vy + vz * vz;
  const closest = -(x * vx + y * vy + z * vz);
  if (closest <= 0 || closest >= length2) return false;
  const fraction = closest / length2;
  return (x + fraction * vx) ** 2 + (y + fraction * vy) ** 2 + (z + fraction * vz) ** 2 <= radius2;
}

export class Simulation {
  constructor(scenarioId = 'solar', generation = {}) {
    this.scenarioId = scenarioId;
    this.generation = scenarioId === 'generated' ? generationParameters(generation) : null;
    this.bodies = this.generation ? generatedSystem(this.generation) : seeds(scenarioId);
    this.time = 0;
    this.events = [];
    recenter(this.bodies);
    this._recordTrails();
    this._resetReference();
    if (scenarioId === 'eight') this._seedFigureEightTrails();
  }

  _seedFigureEightTrails() {
    // Integrate backward from the known initial state so the original shared track is visible
    // immediately. This history uses the same forces as the live, editable system.
    const past = Simulation.restore(this.serialize());
    const tracks = past.bodies.map((b) => [b.position.slice()]);
    for (const b of past.bodies) b.velocity = scale(b.velocity, -1);
    for (let frame = 0; frame < 178; frame++) {
      past.step(EIGHT_PERIOD / 178);
      for (let i = 0; i < tracks.length; i++) tracks[i].push(past.bodies[i].position.slice());
    }
    for (let i = 0; i < tracks.length; i++) this.bodies[i].trail = tracks[i].reverse();
  }

  static generate(parameters = {}) {
    return new Simulation('generated', parameters);
  }

  getBody(id) {
    return this.bodies.find((b) => b.id === id) || null;
  }

  orbit(id) {
    const body = this.getBody(id);
    const primary = body && this.getBody(body.parentId);
    return primary ? (orbitGeometry(body, primary)?.metrics ?? null) : null;
  }

  orbitPath(id, segments = 96) {
    const body = this.getBody(id);
    const primary = body && this.getBody(body.parentId);
    if (!primary) return [];
    const orbit = orbitGeometry(body, primary);
    if (!orbit || orbit.semilatus < 1e-20) return [];
    const { eccentricity: e, distance, period } = orbit.metrics;
    let limit = Math.PI;
    if (period === null) {
      const horizon = Math.max(orbit.metrics.periapsis * 12, distance * 2);
      limit = Math.acos(Math.max(-1, Math.min(1, (orbit.semilatus / horizon - 1) / e)));
    }
    const count = Math.max(8, Math.min(256, Math.round(segments) || 96));
    const points = [];
    for (let i = 0; i <= count; i++) {
      const f = limit * ((2 * i) / count - 1);
      const c = Math.cos(f),
        s = Math.sin(f);
      const radius = orbit.semilatus / Math.max(1e-15, 1 + e * c);
      points.push(
        add(
          primary.position,
          add(scale(orbit.periDirection, radius * c), scale(orbit.inPlane, radius * s)),
        ),
      );
    }
    return points;
  }

  _event(text) {
    this.events.push({ time: this.time, text });
    if (this.events.length > EVENT_LIMIT) this.events.shift();
  }

  addBody(data) {
    if (this.bodies.length >= MAX_BODIES) throw new RangeError('This system has reached 64 bodies');
    let id = data.id;
    if (id === undefined) {
      const prefix =
        String(data.name || 'body')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 48) || 'body';
      id = prefix;
      let suffix = 2;
      while (this.getBody(id)) id = prefix + '-' + suffix++;
    }
    if (this.getBody(id)) throw new RangeError('Body ID already exists');
    const b = bodyFrom({ ...data, id });
    if (b.parentId !== null && !this.getBody(b.parentId))
      throw new RangeError('Primary body does not exist');
    b.trail.push(b.position.slice());
    this.bodies.push(b);
    this._resetReference();
    this._event(b.name + ' added');
    return b;
  }

  addOrbiter(data) {
    const primary = this.getBody(data.parentId);
    if (!primary) throw new RangeError('Select a primary body');
    const mass = number(data.mass ?? 1, 1e-18, 1e12, 'mass in Earth masses');
    const radiusKm = number(data.radiusKm ?? 6371 * Math.cbrt(mass), 0.001, 1e10, 'radius in km');
    const distance = number(data.distance, 1e-12, 1e7, 'orbital distance');
    if (distance <= (primary.radiusKm + radiusKm) / AU_KM)
      throw new RangeError('Orbit starts inside the primary');
    const e = number(data.eccentricity ?? 0, 0, 10, 'eccentricity');
    const inc = number(data.inclination ?? 0, -180, 180, 'inclination') * DEG;
    const angle = number(data.phase ?? 0, -1e6, 1e6, 'phase') * DEG;
    const radial = [Math.cos(angle), Math.sin(angle), 0];
    const tangent = [-Math.sin(angle) * Math.cos(inc), Math.cos(angle) * Math.cos(inc), Math.sin(inc)];
    const speed = Math.sqrt((G * (primary.mass + mass) * (1 + e)) / distance);
    return this.addBody({
      ...data,
      name: data.name ?? 'New world',
      type: data.type ?? 'rocky',
      color: data.color ?? '#86c9ba',
      mass,
      radiusKm,
      position: add(primary.position, scale(radial, distance)),
      velocity: add(primary.velocity, scale(tangent, speed)),
    });
  }

  editBody(id, patch) {
    const b = this.getBody(id);
    if (!b) throw new RangeError('Body does not exist');
    const next = bodyFrom({ ...b, ...patch, id, parentId: b.parentId });
    const changedPosition = patch.position !== undefined;
    next.trail = changedPosition ? [next.position.slice()] : b.trail;
    next.nextTrailAt = changedPosition ? this.time : b.nextTrailAt;
    Object.assign(b, next);
    this._resetReference();
    this._event(b.name + ' edited');
    return b;
  }

  removeBody(id) {
    const b = this.getBody(id);
    if (!b) return false;
    if (this.bodies.length <= 1) throw new RangeError('Keep one body in the system');
    for (const child of this.bodies) if (child.parentId === id) child.parentId = b.parentId;
    this.bodies.splice(this.bodies.indexOf(b), 1);
    this._resetReference();
    this._event(b.name + ' removed');
    return true;
  }

  _merge(a, b) {
    const survivor = a.mass >= b.mass ? a : b;
    const absorbed = survivor === a ? b : a;
    const mass = a.mass + b.mass;
    const fraction = absorbed.mass / mass;
    survivor.position = add(
      survivor.position,
      scale(sub(absorbed.position, survivor.position), fraction),
    );
    survivor.velocity = add(
      survivor.velocity,
      scale(sub(absorbed.velocity, survivor.velocity), fraction),
    );
    survivor.mass = mass;
    survivor.radiusKm = Math.cbrt(a.radiusKm ** 3 + b.radiusKm ** 3);
    // A moon can overtake its own primary in an edited system. Preserve the old hierarchy.
    if (survivor.parentId === absorbed.id) survivor.parentId = absorbed.parentId;
    let ancestorId = survivor.parentId;
    while (ancestorId) {
      const ancestor = this.getBody(ancestorId);
      if (!ancestor || ancestor.id === absorbed.id) {
        survivor.parentId = absorbed.parentId;
        break;
      }
      ancestorId = ancestor.parentId;
    }
    for (const child of this.bodies) if (child.parentId === absorbed.id) child.parentId = survivor.id;
    this.bodies.splice(this.bodies.indexOf(absorbed), 1);
    this._reference = null;
    this._event(absorbed.name + ' collided with ' + survivor.name);
  }

  // Symmetric pair forces and a local step limit from free-fall and crossing times.
  _gravity(old = null) {
    const bodies = this.bodies,
      n = bodies.length;
    if (!this._a || this._a.length !== n * 3) this._a = new Float64Array(n * 3);
    const accelerations = this._a;
    accelerations.fill(0);
    let allowedSquared = 64 ** 2;
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j];
        const x = b.position[0] - a.position[0],
          y = b.position[1] - a.position[1],
          z = b.position[2] - a.position[2];
        const r2 = x * x + y * y + z * z;
        const radius2 = ((a.radiusKm + b.radiusKm) / AU_KM) ** 2;
        if (r2 <= radius2 || (old && sweptContact(x, y, z, old, i, j, radius2))) {
          // Track simultaneous swept contacts after removing the absorbed body's previous position.
          const absorbed = a.mass >= b.mass ? j : i;
          const survivor = a.mass >= b.mass ? i : j;
          if (old) {
            const weight = bodies[absorbed].mass / (a.mass + b.mass);
            for (let k = 0; k < 3; k++)
              old[3 * survivor + k] += weight * (old[3 * absorbed + k] - old[3 * survivor + k]);
            old.copyWithin(3 * absorbed, 3 * (absorbed + 1), 3 * n);
          }
          this._merge(a, b);
          return this._gravity(old);
        }
        const d3 = r2 * Math.sqrt(r2),
          factor = G / d3;
        const ga = b.mass * factor,
          gb = a.mass * factor;
        accelerations[3 * i] += ga * x;
        accelerations[3 * i + 1] += ga * y;
        accelerations[3 * i + 2] += ga * z;
        accelerations[3 * j] -= gb * x;
        accelerations[3 * j + 1] -= gb * y;
        accelerations[3 * j + 2] -= gb * z;
        const vx = b.velocity[0] - a.velocity[0],
          vy = b.velocity[1] - a.velocity[1],
          vz = b.velocity[2] - a.velocity[2];
        const speed2 = vx * vx + vy * vy + vz * vz;
        allowedSquared = Math.min(allowedSquared, (0.048 ** 2 * d3) / (G * (a.mass + b.mass)));
        if (speed2 > 0) allowedSquared = Math.min(allowedSquared, (0.12 ** 2 * r2) / speed2);
      }
    }
    return Math.sqrt(allowedSquared);
  }

  _recordTrails() {
    for (const body of this.bodies) {
      if (this.time < body.nextTrailAt) continue;
      body.trail.push(body.position.slice());
      if (body.trail.length > TRAIL_LIMIT) body.trail.shift();
      const primary = this.getBody(body.parentId);
      let interval = this.scenarioId === 'eight' ? EIGHT_PERIOD / 180 : 0.6;
      if (primary) {
        const distance = norm(sub(body.position, primary.position));
        interval = (TAU / 180) * Math.sqrt(distance ** 3 / (G * (primary.mass + body.mass)));
      }
      body.nextTrailAt = this.time + Math.max(1e-8, interval);
    }
  }

  // A frame budget bounds the quadratic work. At extreme warp the clock advances only by the
  // safely integrated interval. Callers use the returned value instead of assuming all days elapsed.
  step(days) {
    if (!Number.isFinite(days) || days <= 0) return 0;
    let allowed = this._gravity(),
      advanced = 0;
    if (!this._reference) this._resetReference();
    const budget = Math.min(192, Math.max(8, Math.floor(34000 / this.bodies.length ** 2)));
    for (let steps = 0; steps < budget && advanced < days; steps++) {
      const dt = Math.min(allowed, days - advanced);
      if (dt <= 0 || this.time + dt === this.time || advanced + dt === advanced) break;
      const half = dt * 0.5;
      const n = this.bodies.length;
      if (!this._old || this._old.length < 3 * n) this._old = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) {
        const b = this.bodies[i];
        for (let k = 0; k < 3; k++) {
          this._old[3 * i + k] = b.position[k];
          b.velocity[k] += this._a[3 * i + k] * half;
          b.position[k] += b.velocity[k] * dt;
        }
      }
      this.time += dt;
      advanced += dt;
      allowed = this._gravity(this._old);
      for (let i = 0; i < this.bodies.length; i++) {
        for (let k = 0; k < 3; k++) this.bodies[i].velocity[k] += this._a[3 * i + k] * half;
      }
      if (!this._reference) this._resetReference();
      this._recordTrails();
    }
    return advanced;
  }

  _totals() {
    let kinetic = 0,
      potential = 0,
      mass = 0;
    let momentum = [0, 0, 0],
      angularMomentum = [0, 0, 0],
      center = [0, 0, 0];
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      mass += b.mass;
      kinetic += (b.mass * dot(b.velocity, b.velocity)) / 2;
      momentum = add(momentum, scale(b.velocity, b.mass));
      angularMomentum = add(angularMomentum, scale(cross(b.position, b.velocity), b.mass));
      center = add(center, scale(b.position, b.mass));
      for (let j = i + 1; j < this.bodies.length; j++) {
        const other = this.bodies[j];
        const r = norm(sub(b.position, other.position));
        potential -= (G * b.mass * other.mass) / Math.max(r, (b.radiusKm + other.radiusKm) / AU_KM);
      }
    }
    return {
      kinetic,
      potential,
      energy: kinetic + potential,
      mass,
      momentum,
      angularMomentum,
      barycenter: scale(center, 1 / mass),
    };
  }

  _resetReference() {
    const { energy, angularMomentum } = this._totals();
    this._reference = { energy, angularMomentum };
  }

  diagnostics() {
    const totals = this._totals();
    const base = this._reference;
    const angularMomentumMagnitude = norm(totals.angularMomentum);
    const baselineL = norm(base.angularMomentum);
    return {
      ...totals,
      angularMomentumMagnitude,
      relativeEnergyDrift:
        base.energy !== 0 ? (totals.energy - base.energy) / Math.abs(base.energy) : null,
      relativeAngularMomentumDrift:
        baselineL > 0 ? norm(sub(totals.angularMomentum, base.angularMomentum)) / baselineL : null,
    };
  }

  serialize() {
    return {
      version: 1,
      scenarioId: this.scenarioId,
      generation: this.generation && { ...this.generation },
      time: this.time,
      reference: {
        energy: this._reference.energy,
        angularMomentum: this._reference.angularMomentum.slice(),
      },
      events: this.events.map((e) => ({ ...e })),
      bodies: this.bodies.map((b) => ({
        ...b,
        position: b.position.slice(),
        velocity: b.velocity.slice(),
        trail: b.trail.map((p) => p.slice()),
      })),
    };
  }

  static restore(data) {
    if (
      !data ||
      data.version !== 1 ||
      !(data.scenarioId === 'generated' || SCENARIOS.some((s) => s.id === data.scenarioId)) ||
      !Array.isArray(data.bodies) ||
      !data.bodies.length ||
      data.bodies.length > MAX_BODIES
    ) {
      throw new RangeError('Invalid simulation save');
    }
    const sim = Object.create(Simulation.prototype);
    sim.scenarioId = data.scenarioId;
    sim.generation = data.scenarioId === 'generated' ? generationParameters(data.generation) : null;
    sim.time = number(data.time, 0, 1e12, 'saved time');
    sim.bodies = data.bodies.map((raw) => {
      const b = bodyFrom(raw);
      if (raw.trail !== undefined && !Array.isArray(raw.trail))
        throw new RangeError('Invalid saved trail');
      b.trail = (raw.trail || []).slice(-TRAIL_LIMIT).map((p) => vector(p, 'trail sample', 1e14));
      b.nextTrailAt = number(raw.nextTrailAt ?? sim.time, 0, 1e20, 'trace time');
      return b;
    });
    const ids = new Set(sim.bodies.map((b) => b.id));
    if (ids.size !== sim.bodies.length) throw new RangeError('Duplicate body in save');
    for (const b of sim.bodies) {
      let ancestor = b;
      const visited = new Set();
      while (ancestor.parentId !== null) {
        if (visited.has(ancestor.id)) throw new RangeError('Circular primary in save');
        visited.add(ancestor.id);
        ancestor = sim.getBody(ancestor.parentId);
        if (!ancestor) throw new RangeError('Missing primary in save');
      }
    }
    sim.events = (Array.isArray(data.events) ? data.events : [])
      .slice(-EVENT_LIMIT)
      .filter((e) => e && Number.isFinite(e.time) && typeof e.text === 'string')
      .map((e) => ({ time: e.time, text: e.text.slice(0, 180) }));
    if (data.reference) {
      sim._reference = {
        energy: number(data.reference.energy, -1e100, 1e100, 'reference energy'),
        angularMomentum: vector(data.reference.angularMomentum, 'reference angular momentum', 1e100),
      };
    } else {
      sim._resetReference();
    }
    return sim;
  }
}
