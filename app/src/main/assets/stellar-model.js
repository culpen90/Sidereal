// Illustrative, solar-composition tracks. Each anchor lists initial mass (M☉),
// time on the main sequence (Myr), zero-age luminosity (L☉) and temperature (K).
const anchors = [
  [0.08, 5500000, 0.00032, 2600],
  [0.16, 1600000, 0.0025, 3000],
  [0.32, 330000, 0.012, 3390],
  [0.5, 105000, 0.045, 3770],
  [0.8, 20100, 0.28, 4890],
  [1, 10400, 0.73, 5600],
  [1.5, 2710, 4.1, 7030],
  [2, 1080, 15, 8660],
  [3, 352, 64, 11600],
  [5, 100, 510, 16400],
  [8, 40, 2670, 22100],
  [12, 18, 12600, 27800],
  [20, 8.7, 55000, 34200],
  [40, 4.5, 260000, 41000],
  [80, 3, 820000, 46500],
];
export const MAX_AGE = 13700;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const blend = (a, b, x) => Math.exp(Math.log(a) * (1 - x) + Math.log(b) * x);
const smooth = (x) => x * x * (3 - 2 * x);
export function initialStar(mass, scatter = 0) {
  if (
    !Number.isFinite(mass) ||
    mass < 0.08 ||
    mass > 80 ||
    !Number.isFinite(scatter) ||
    Math.abs(scatter) > 1
  )
    throw new RangeError('Stellar track out of range');
  let i = 1;
  while (i < anchors.length - 1 && mass > anchors[i][0]) i++;
  const a = anchors[i - 1],
    b = anchors[i],
    f = Math.log(mass / a[0]) / Math.log(b[0] / a[0]);
  const life = blend(a[1], b[1], f) * (1 + 0.049 * scatter);
  const luminosity = blend(a[2], b[2], f) * (1 + 0.09 * scatter);
  const temperature = blend(a[3], b[3], f) * (1 + 0.024 * scatter);
  const times =
    mass < 2.2
      ? [0.055, 0.078, 0.016, 0.003]
      : mass < 8
        ? [0.019, 0.024, 0.078, 0.003]
        : [0.014, 0.018, 0.054, 0.004];
  const timescale = times.map((t) => life * t);
  return {
    mass,
    life,
    luminosity,
    temperature,
    timescale,
    end: timescale.reduce((t, d) => t + d, life),
  };
}
export function turnoffMass(age) {
  if (!Number.isFinite(age) || age < 0) throw new RangeError('Invalid cluster age');
  if (age <= anchors[anchors.length - 1][1]) return null;
  for (let i = 1; i < anchors.length; i++)
    if (age >= anchors[i][1]) {
      const a = anchors[i - 1],
        b = anchors[i];
      return blend(a[0], b[0], clamp(Math.log(age / a[1]) / Math.log(b[1] / a[1]), 0, 1));
    }
  return null;
}
export function atAge(star, age) {
  if (!Number.isFinite(age) || age < 0) throw new RangeError('Invalid stellar age');
  const { mass, life, luminosity: L, temperature: T, timescale } = star;
  const f = age / life;
  let stage = 'Main sequence',
    currentMass = mass,
    luminosity,
    temperature,
    family = 'sequence';
  if (f < 1) {
    luminosity = L * (1 + 0.38 * f + 0.43 * f * f);
    temperature = T * (1 + 0.095 * f - 0.07 * f * f);
  } else if (age < star.end) {
    family = 'giant';
    let time = age - life,
      phase = 0;
    while (phase < 3 && time >= timescale[phase]) {
      time -= timescale[phase];
      phase++;
    }
    const t = smooth(clamp(time / timescale[phase], 0, 1));
    const endL = 1.81 * L,
      endT = 1.025 * T;
    const cool = mass < 8 ? Math.min(T, 3850 + 120 * Math.log(mass)) : 3650 + 80 * Math.log(mass);
    const tipL =
      mass < 2.2 ? Math.max(endL * 2.8, 1470 * mass ** 0.25) : Math.max(endL * 1.7, 155 * mass ** 1.65);
    const coreL = mass < 2.2 ? Math.max(34, 44 * mass ** 0.6) : Math.max(endL * 1.4, 31 * mass ** 2.1);
    const clumpT = mass < 2.2 ? 4940 : Math.min(16000, 4440 + 440 * mass);
    const shellL = mass < 8 ? Math.max(tipL * 1.3, 2600 * mass ** 0.58) : tipL * 1.35;
    const values = [
      ['Subgiant', endL, endL * 2.3, endT, Math.min(4900, endT)],
      [mass < 8 ? 'Red giant' : 'Red supergiant', endL * 2.3, tipL, Math.min(4900, endT), cool],
      ['Core helium burning', coreL, coreL * 1.26, clumpT, clumpT * 0.92],
      [
        mass < 8 ? 'Asymptotic giant' : 'Late supergiant',
        coreL * 1.26,
        shellL,
        clumpT * 0.92,
        cool * 0.91,
      ],
    ][phase];
    stage = values[0];
    luminosity = blend(values[1], values[2], t);
    temperature = blend(values[3], values[4], t);
    currentMass = mass * (1 - (mass < 8 ? 0.1 : 0.23) * clamp((age - life) / (star.end - life), 0, 1));
  } else {
    const cooling = age - star.end;
    family = 'remnant';
    if (mass < 8) {
      stage = 'White dwarf';
      currentMass = clamp(0.109 * mass + 0.394, 0.48, 1.32);
      const radius = 0.0125 * (currentMass / 0.6) ** (-1 / 3);
      luminosity = 0.012 * (currentMass / 0.6) * (0.09 + cooling / 1000) ** -1.3;
      temperature = 5772 * (luminosity / (radius * radius)) ** 0.25;
    } else {
      stage = mass < 25 ? 'Neutron star' : 'Black hole';
      currentMass = mass < 25 ? 1.31 + 0.023 * (mass - 8) : mass * 0.255;
      return { stage, family, currentMass, luminosity: null, temperature: null, radius: null };
    }
  }
  return {
    stage,
    family,
    currentMass,
    luminosity,
    temperature,
    radius: Math.sqrt(luminosity) * (5772 / temperature) ** 2,
  };
}

// Continuous Kroupa IMF with dN/dM ∝ M^-1.3 below 0.5 M☉ and M^-2.3 above.
// https://arxiv.org/abs/astro-ph/0009005
function integral(lo, hi, slope) {
  return (hi ** (1 - slope) - lo ** (1 - slope)) / (1 - slope);
}
function quantile(u, lo, hi, slope) {
  return (lo ** (1 - slope) + u * (hi ** (1 - slope) - lo ** (1 - slope))) ** (1 / (1 - slope));
}
export function cluster(seed = 83912, count = 6144) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 100000 || !Number.isSafeInteger(seed))
    throw new RangeError('Invalid stellar population');
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  const low = integral(0.08, 0.5, 1.3),
    high = 0.5 * integral(0.5, 80, 2.3),
    boundary = low / (low + high);
  return Array.from({ length: count }, (_, id) => {
    const u = random();
    const mass =
      u < boundary
        ? quantile(u / boundary, 0.08, 0.5, 1.3)
        : quantile((u - boundary) / (1 - boundary), 0.5, 80, 2.3);
    return { ...initialStar(mass, random() * 2 - 1), id };
  });
}
export function census(population, age) {
  const states = population.map((star) => atAge(star, age));
  const counts = { sequence: 0, giant: 0, remnant: 0, white: 0, neutron: 0, black: 0 };
  for (const s of states) {
    counts[s.family]++;
    if (s.stage === 'White dwarf') counts.white++;
    else if (s.stage === 'Neutron star') counts.neutron++;
    else if (s.stage === 'Black hole') counts.black++;
  }
  return { states, counts };
}
