// Project an osculating two-body ellipse toward a distant observer.
// Flux assumes a uniform emitting disk and a dark spherical companion.
import { AU_KM } from './sim.js';
import { makeCanvas, reading, format, distance, period } from './observatory-data.js';
const TAU = 2 * Math.PI;
export function overlapArea(r, s, d) {
  if (d >= r + s) return 0;
  if (d <= Math.abs(r - s)) return Math.PI * Math.min(r, s) ** 2;
  const acos = (x) => Math.acos(Math.max(-1, Math.min(1, x)));
  const a = acos((d * d + r * r - s * s) / (2 * d * r)),
    b = acos((d * d + s * s - r * r) / (2 * d * s));
  const lens = Math.sqrt(Math.max(0, (-d + r + s) * (d + r - s) * (d - r + s) * (d + r + s)));
  return r * r * a + s * s * b - lens / 2;
}
export function projectedSignal(body, primary, orb, inclination, phase) {
  const e = orb.eccentricity,
    mean = TAU * phase;
  let E = e < 0.8 ? mean : Math.PI;
  for (let n = 0; n < 60; n++) {
    const delta = (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
    E -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  const inc = (inclination * Math.PI) / 180,
    minor = Math.sqrt(1 - e * e),
    a = orb.semiMajorAxis * AU_KM;
  // Periapsis is at inferior conjunction for an edge-on observer.
  const x = a * (Math.cos(E) - e),
    y = a * minor * Math.sin(E);
  const skyDistance = Math.hypot(x * Math.cos(inc), y);
  const area = x > 0 ? overlapArea(primary.radiusKm, body.radiusKm, skyDistance) : 0;
  const vx = (-(TAU / orb.period / 86400) * a * Math.sin(E)) / (1 - e * Math.cos(E));
  const rv = vx * (body.mass / (primary.mass + body.mass)) * 1000 * Math.sin(inc);
  return { flux: 1 - area / (Math.PI * primary.radiusKm ** 2), velocity: rv, skyDistance };
}
export function telescope(api) {
  const sim = api.sim;
  const candidates = sim.bodies.filter((b) => sim.orbit(b.id)?.period > 0);
  if (!candidates.length) {
    api.toast('This instrument needs a body in a bound orbit.');
    return;
  }
  let body = candidates.find((b) => b.id === api.selected.id) || candidates[0];
  const host = document.getElementById('dialog-body');
  api.openDialog(
    'Virtual telescope',
    '<div class="stack"><label class="field">Orbiting body<select id="scope-body"></select></label>' +
      '<label class="field">Viewing inclination <b id="scope-angle"></b><input id="scope-inc" type="range" min="0" max="90" step=".01" value="90"></label>' +
      '<div><div class="micro">TRANSIT · RELATIVE FLUX</div><canvas id="scope-flux" class="scope-chart" aria-label="Centered transit light curve"></canvas></div>' +
      '<div><div class="micro">PRIMARY · RADIAL VELOCITY</div><canvas id="scope-rv" class="scope-chart" aria-label="Radial velocity across one orbit"></canvas></div>' +
      '<div id="scope-results"></div><p class="muted-text">A distant observer views the selected orbit with periapsis facing the observer. The light curve zooms in on conjunction. The velocity curve covers one full orbit. The emitting disk has uniform brightness.</p></div>',
  );
  const select = host.querySelector('#scope-body'),
    slider = host.querySelector('#scope-inc');
  candidates.forEach((b) => select.add(new Option(b.name, b.id, false, b.id === body.id)));
  function chart(canvas, values, color, low, high) {
    const surface = makeCanvas(canvas);
    if (!surface) return;
    const { c, w, h } = surface;
    c.strokeStyle = '#2b3640';
    c.lineWidth = 0.8;
    c.beginPath();
    for (let i = 0; i < 5; i++) {
      const x = 2 + ((w - 4) * i) / 4;
      c.moveTo(x, 0);
      c.lineTo(x, h);
    }
    for (let j = 0; j < 3; j++) {
      const y = 5 + ((h - 10) * j) / 2;
      c.moveTo(0, y);
      c.lineTo(w, y);
    }
    c.stroke();
    c.beginPath();
    values.forEach((v, i) => {
      const x = 2 + ((w - 4) * i) / (values.length - 1),
        y = h - 6 - ((v - low) / Math.max(high - low, 1e-12)) * (h - 12);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.strokeStyle = color;
    c.lineWidth = 1.8;
    c.stroke();
  }
  function draw() {
    body = sim.getBody(select.value);
    const orb = sim.orbit(body.id),
      primary = sim.getBody(orb.primaryId),
      inc = Number(slider.value);
    host.querySelector('#scope-angle').textContent = format(inc, 2) + '°';
    const v =
      ((TAU * orb.semiMajorAxis * AU_KM) / orb.period) *
      Math.sqrt((1 + orb.eccentricity) / (1 - orb.eccentricity));
    const width = Math.min(
      0.24,
      Math.max(0.0000001, (2.1 * (primary.radiusKm + body.radiusKm)) / v / orb.period),
    );
    const light = [],
      velocity = [];
    for (let i = 0; i <= 256; i++) {
      const phase = (i / 256 - 0.5) * width * 2;
      light.push(projectedSignal(body, primary, orb, inc, (phase + 1) % 1).flux);
      velocity.push(projectedSignal(body, primary, orb, inc, i / 256).velocity);
    }
    const depth = 1 - Math.min(...light),
      amplitude = (Math.max(...velocity) - Math.min(...velocity)) / 2;
    const span = Math.max(0.000001, 1 - light[128]);
    chart(host.querySelector('#scope-flux'), light, '#e7bf86', 1 - span * 1.05, 1 + span * 0.07);
    chart(
      host.querySelector('#scope-rv'),
      velocity,
      '#95c5bb',
      -Math.max(0.01, amplitude) * 1.05,
      Math.max(0.01, amplitude) * 1.05,
    );
    host.querySelector('#scope-results').innerHTML =
      reading('Transit depth', format(depth * 1e6, 2) + ' ppm') +
      reading('Velocity semi-amplitude', format(amplitude, 3) + ' m/s') +
      reading('Periapsis distance', distance(orb.periapsis)) +
      reading('Full orbital period', period(orb.period));
  }
  slider.addEventListener('input', draw);
  select.addEventListener('change', draw);
  draw();
}
