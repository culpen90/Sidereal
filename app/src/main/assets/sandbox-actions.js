import { AU_KM, G, MAX_BODIES } from './sim.js';
import { rates } from './observatory-data.js';

const presets = {
  moon: {
    names: ['Pip', 'Dot', 'Pebble', 'Echo'],
    massFraction: 0.0004,
    maxMass: 0.02,
    color: '#e5ca98',
  },
  rocky: {
    names: ['Clover', 'Fable', 'Lark', 'Kite'],
    massFraction: 0.000003,
    maxMass: 8,
    color: '#91ccaf',
  },
  comet: {
    names: ['Spark', 'Frost', 'Ribbon', 'Flicker'],
    massFraction: 1e-6,
    maxMass: 3e-11,
    color: '#9de3eb',
  },
};

function nextName(sim, pool) {
  const taken = new Set(sim.bodies.map((body) => body.name.toLowerCase()));
  for (let i = 0; ; i++) {
    const suffix = Math.floor(i / pool.length);
    const name = pool[i % pool.length] + (suffix ? ' ' + (suffix + 1) : '');
    if (!taken.has(name.toLowerCase())) return name;
  }
}

function separation(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// Stay well inside the primary's approximate Hill sphere. For an eccentric
// parent orbit, size the companion's orbit for the closest approach.
function availableRadius(sim, primary) {
  let limit = 1e7;
  for (const other of sim.bodies) {
    if (other === primary || other.mass < primary.mass * 0.1) continue;
    let distance = separation(primary.position, other.position);
    if (other.id === primary.parentId) {
      const orbit = sim.orbit(primary.id);
      if (orbit) distance = Math.min(distance, orbit.periapsis);
    }
    const hill = distance * Math.cbrt(primary.mass / (3 * other.mass));
    limit = Math.min(limit, 0.35 * hill);
  }
  return limit;
}

function chooseOrbit(sim, primary, type, mass, radiusKm) {
  const comet = type === 'comet';
  const eccentricity = comet ? 0.72 : 0.012;
  const apseRatio = (1 + eccentricity) / (1 - eccentricity);
  const inner = Math.max(1e-12, 1.35 * (primary.radiusKm + radiusKm) / AU_KM);
  const outer = availableRadius(sim, primary) / apseRatio;
  const nominal = primary.type === 'star'
    ? (comet ? 0.36 : 0.9) * Math.cbrt(primary.mass / 332946)
    : (comet ? 5 : 10) * primary.radiusKm / AU_KM;
  const base = Math.max(inner, Math.min(outer, nominal));
  // Give new moons and planets their own lane between existing companion orbits.
  // A tossed comet can cross other paths as it flies through the system.
  const occupied = comet
    ? []
    : sim.bodies
        .filter((body) => body.parentId === primary.id && body.mass >= mass * 0.01)
        .map((body) => sim.orbit(body.id))
        .filter((orbit) => orbit && orbit.eccentricity < 0.3);
  for (let i = 0; i < 33; i++) {
    // Try wider and tighter orbits in turn, starting at the preferred radius.
    const exponent = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    const distance = base * 1.28 ** exponent;
    if (distance < inner || distance > outer) continue;
    const apoapsis = distance * apseRatio;
    if (occupied.some((o) => distance <= o.apoapsis * 1.06 && apoapsis >= o.periapsis * 0.94)) continue;
    for (let attempt = 0; attempt < 8; attempt++) {
      const phase = ((sim.bodies.length + attempt) * 137.508) % 360;
      const angle = phase * Math.PI / 180;
      const start = [
        primary.position[0] + distance * Math.cos(angle),
        primary.position[1] + distance * Math.sin(angle),
        primary.position[2],
      ];
      if (sim.bodies.some((b) => separation(start, b.position) <= (radiusKm + b.radiusKm) / AU_KM))
        continue;
      return { distance, phase, eccentricity };
    }
  }
  throw Error('There is no clear orbit around ' + primary.name + '. Try another body.');
}

function add(sim, primary, type) {
  if (sim.bodies.length >= MAX_BODIES)
    throw Error('This system is full. Remove a body in the system editor to make room.');
  const preset = presets[type];
  const mass = Math.min(preset.maxMass, primary.mass * preset.massFraction);
  if (mass < 1e-18) throw Error(primary.name + ' is too small. Try a larger body.');
  const radiusKm = Math.max(0.001, (type === 'comet' ? 10500 : 6371) * Math.cbrt(mass));
  const orbit = chooseOrbit(sim, primary, type, mass, radiusKm);
  const body = sim.addOrbiter({
    ...orbit,
    name: nextName(sim, preset.names),
    type,
    parentId: primary.id,
    mass,
    radiusKm,
    inclination: type === 'comet' ? 28 : 2,
    color: preset.color,
  });
  // Pick a displayed time rate that makes motion visible at the insertion radius.
  const localPeriod = 2 * Math.PI * Math.sqrt(orbit.distance ** 3 / (G * (primary.mass + mass)));
  const target = localPeriod / 16;
  const [rate] = rates.reduce((best, candidate) =>
    Math.abs(Math.log(candidate[0] / target)) < Math.abs(Math.log(best[0] / target)) ? candidate : best,
  );
  return { body, targetId: body.id, parentId: primary.id, rate };
}

export function addCompanion(sim, selectedId) {
  const primary = sim.getBody(selectedId);
  if (!primary) throw Error('Choose a body to orbit.');
  return add(sim, primary, primary.type === 'star' ? 'rocky' : 'moon');
}

export function tossComet(sim, selectedId) {
  let primary = sim.getBody(selectedId);
  while (primary && primary.type !== 'star' && primary.parentId)
    primary = sim.getBody(primary.parentId);
  if (!primary || primary.type !== 'star') {
    primary = sim.bodies.reduce((a, b) => (a.mass > b.mass ? a : b));
  }
  return add(sim, primary, 'comet');
}
