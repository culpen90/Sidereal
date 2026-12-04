// Geometrized units G=c=M=1. Radius and impact parameter are in GM/c².
export const CRITICAL_B = 3 * Math.sqrt(3);
export const SOLAR_RG_KM = 1.4766250385;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const PI = Math.PI;

// In the symmetry plane u=1/r obeys u'' = 3u² - u with azimuth as
// independent variable. RK4 crosses turning points without a sign switch.
function stepOrbit(u, v, h) {
  const accel = (x) => 3 * x * x - x;
  const k1 = accel(u),
    v2 = v + 0.5 * h * k1,
    k2 = accel(u + 0.5 * h * v);
  const v3 = v + 0.5 * h * k2,
    k3 = accel(u + 0.5 * h * v2);
  const v4 = v + h * k3,
    k4 = accel(u + h * v3);
  return [u + (h * (v + 2 * v2 + 2 * v3 + v4)) / 6, v + (h * (k1 + 2 * k2 + 2 * k3 + k4)) / 6];
}

// Trace from past null infinity with asymptotic direction along +x.
// Screen coordinates use the areal radius, not proper spatial distance.
export function tracePhoton(b) {
  if (!(Number.isFinite(b) && b > 0)) throw new RangeError('Impact parameter must be positive');
  let u = 0,
    v = 1 / b,
    phi = 0,
    maximumU = 0;
  const h = 0.008,
    points = [];
  const critical = Math.abs(b / CRITICAL_B - 1) < 1e-11;
  const limit = critical ? 6 * Math.PI : 20 * Math.PI;
  let result = 'asymptotic';
  while (phi < limit) {
    const last = u,
      oldPhi = phi;
    if (critical) {
      // On the exact separatrix, use the factored first integral to prevent
      // roundoff exciting its exponentially unstable mode after many turns.
      const slope = (x) => (1 / 3 - x) * Math.sqrt(2 * x + 1 / 3);
      const k1 = slope(u),
        k2 = slope(u + 0.5 * h * k1),
        k3 = slope(u + 0.5 * h * k2),
        k4 = slope(u + h * k3);
      u += (h * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
    } else [u, v] = stepOrbit(u, v, h);
    phi += h;
    if (u >= 0.5) {
      phi = oldPhi + (h * (0.5 - last)) / (u - last);
      u = 0.5;
      result = 'capture';
    }
    if (u <= 0) {
      phi = oldPhi + (h * last) / (last - u);
      result = 'escape';
      break;
    }
    maximumU = Math.max(maximumU, u);
    if (u > 1 / 120) points.push([-Math.cos(phi) / u, Math.sin(phi) / u]);
    if (result === 'capture') break;
  }
  return {
    b,
    points,
    result,
    phi,
    closest: critical ? 3 : 1 / maximumU,
    deflection: result === 'escape' ? phi - PI : null,
  };
}

export function stationaryObserver(r, mass) {
  if (!(r > 2 && mass > 0 && Number.isFinite(r * mass)))
    throw new RangeError('Observer must be outside the horizon');
  const clock = Math.sqrt(1 - 2 / r),
    rg = SOLAR_RG_KM * mass;
  const base = Math.asin(clamp((CRITICAL_B * clock) / r, 0, 1));
  return {
    clock,
    redshift: 1 / clock - 1,
    shadow: r < 3 ? PI - base : base,
    rg,
    horizonKm: 2 * rg,
    photonKm: 3 * rg,
    iscoKm: 6 * rg,
  };
}

// Back-trace a photon from a static local tetrad. alpha=0 points toward the
// centre, alpha=π away from it. Return its far-sky polar angle, or null on capture.
export function skyDirection(r, alpha) {
  const obs = stationaryObserver(r, 1);
  if (alpha <= obs.shadow + 1e-8) return null;
  if (alpha >= PI - 1e-7) return 0;
  const b = (r * Math.sin(alpha)) / obs.clock;
  let u = 1 / r,
    v = Math.cos(alpha) / b,
    phi = 0;
  const h = 0.014;
  while (phi < 14 * PI) {
    const previous = u;
    [u, v] = stepOrbit(u, v, h);
    if (u <= 0) return phi + (h * previous) / (previous - u);
    if (u > 0.5) return null;
    phi += h;
  }
  return null;
}
