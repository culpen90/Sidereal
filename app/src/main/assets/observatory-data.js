import { AU_KM, SCENARIOS } from './sim.js';
import { icon } from './icons.js';
export const $ = (id) => document.getElementById(id);
export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
export const classifications = {
  star: 'Star',
  rocky: 'Terrestrial planet',
  gas: 'Gas giant',
  ice: 'Ice giant',
  moon: 'Natural satellite',
  comet: 'Comet',
  asteroid: 'Asteroid',
  planet: 'Planet',
};
export const catalogNumbers = {
  mercury: 'I',
  venus: 'II',
  earth: 'III',
  mars: 'IV',
  jupiter: 'V',
  saturn: 'VI',
  uranus: 'VII',
  neptune: 'VIII',
};
export const scenarioName = (id) => SCENARIOS.find((s) => s.id === id)?.name || 'Generated system';
export const typeName = (body) => classifications[body.type] || 'Celestial body';
export const rates = [
  [1 / 86400, 'Real time'],
  [1 / 24, '1 hr/s'],
  [0.25, '6 hr/s'],
  [1, '1 day/s'],
  [7, '1 wk/s'],
  [30, '30 d/s'],
  [100, '100 d/s'],
];
export const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('sidereal.' + key)) ?? fallback;
  } catch {
    return fallback;
  }
};
export function write(key, value) {
  localStorage.setItem('sidereal.' + key, JSON.stringify(value));
}
export function format(value, digits = 2) {
  if (!Number.isFinite(value)) return '—';
  if (value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e7)) return value.toExponential(2);
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}
export function distance(au) {
  return au < 0.02 ? format(au * AU_KM, 0) + ' km' : format(au, 3) + ' AU';
}
export function period(days) {
  if (days === null || days === undefined) return 'Unbound';
  return days > 750
    ? format(days / 365.25, 2) + ' yr'
    : days < 1
      ? format(days * 24, 2) + ' hr'
      : format(days, 2) + ' d';
}
export function stamp(sim, time = sim.time) {
  if (sim.scenarioId !== 'solar') return 'Day ' + format(time, 2);
  const date = new Date(Date.UTC(2000, 0, 1, 12) + time * 86400000);
  if (!Number.isFinite(date.getTime())) return 'Day ' + format(time, 2);
  return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}
export const reading = (label, value) =>
  '<div class="reading"><span>' + escape(label) + '</span><b>' + escape(value) + '</b></div>';
export function physical(body) {
  const { mass, radiusKm } = body;
  return [
    ['mass', 'Mass', mass, 'Earth masses', 3],
    ['radius', 'Radius', radiusKm, 'km', 0],
    ['gravity', 'Gravity', (398600.435507 * 1000 * mass) / radiusKm ** 2, 'm/s²', 2],
    [
      'density',
      'Density',
      (mass * 5.97217e27) / (((4 * Math.PI) / 3) * (radiusKm * 1e5) ** 3),
      'g/cm³',
      3,
    ],
  ];
}
export function metrics(body) {
  return physical(body)
    .map(
      ([glyph, name, v, unit, digits]) =>
        '<div class="metric"><label>' +
        icon(glyph) +
        name +
        '</label><strong>' +
        format(v, digits) +
        '</strong><small>' +
        unit +
        '</small></div>',
    )
    .join('');
}
export const options = (bodies, id) =>
  bodies
    .map(
      (b) =>
        '<option value="' +
        escape(b.id) +
        '" ' +
        (b.id === id ? 'selected' : '') +
        '>' +
        escape(b.name) +
        '</option>',
    )
    .join('');
export function makeCanvas(canvas) {
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(box.width * dpr),
    h = Math.round(box.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, box.width, box.height);
  return { c, w: box.width, h: box.height };
}
export function drawProfile(canvas, sim, body, orbit) {
  const surface = makeCanvas(canvas);
  if (!surface) return;
  const { c, w, h } = surface;
  c.lineWidth = 0.7;
  c.strokeStyle = '#222d35';
  c.beginPath();
  for (let x = (w / 2) % 24; x < w; x += 24) {
    c.moveTo(x, 1);
    c.lineTo(x, h - 1);
  }
  for (let y = (h / 2) % 18; y < h; y += 18) {
    c.moveTo(0, y);
    c.lineTo(w, y);
  }
  c.stroke();
  const dot = (x, y, r, color) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  };
  if (!orbit) {
    const children = sim.bodies.filter((b) => b.parentId === body.id).slice(0, 8);
    for (let i = 0; i < children.length; i++) {
      c.beginPath();
      c.ellipse(w / 2, h / 2, 14 + i * 10, 5 + i * 3, -0.15, 0, Math.PI * 2);
      c.strokeStyle = '#4e5655';
      c.stroke();
    }
    dot(w / 2, h / 2, 4, body.color);
    return;
  }
  const traj = sim.orbitPath(body.id, 100),
    center = sim.getBody(orbit.primaryId).position;
  const project = (p) => {
    const x = p[0] - center[0],
      y = p[1] - center[1],
      z = p[2] - center[2];
    return [x * 0.87 + y * 0.5, (-x * 0.5 + y * 0.87) * 0.37 - z * 0.82];
  };
  const points = traj.map(project);
  if (points.length < 2) return;
  const xs = points.map((p) => p[0]).concat(0),
    ys = points.map((p) => p[1]).concat(0);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const scale = Math.min(
    (w - 30) / Math.max(1e-10, right - left),
    (h - 17) / Math.max(1e-10, bottom - top),
  );
  const xy = ([x, y]) => [
    w / 2 + (x - (left + right) / 2) * scale,
    h / 2 + (y - (bottom + top) / 2) * scale,
  ];
  c.strokeStyle = '#8e816d';
  c.lineWidth = 1;
  c.beginPath();
  points.forEach((p, i) => {
    const [x, y] = xy(p);
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  });
  c.stroke();
  const [sx, sy] = xy([0, 0]),
    [px, py] = xy(project(body.position));
  c.beginPath();
  c.setLineDash([2, 3]);
  c.moveTo(sx, sy);
  c.lineTo(px, py);
  c.strokeStyle = '#5a554d';
  c.stroke();
  c.setLineDash([]);
  dot(sx, sy, 2.8, '#dbac70');
  dot(px, py, 6, '#edbf8330');
  dot(px, py, 3.2, '#f5dfc2');
}
let snapshotDatabase;
function database() {
  if (!snapshotDatabase)
    snapshotDatabase = new Promise((resolve, reject) => {
      const req = indexedDB.open('sidereal-logbook', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('snapshots', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return snapshotDatabase;
}
export async function snapshots(method, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      'snapshots',
      method === 'getAll' || method === 'get' ? 'readonly' : 'readwrite',
    );
    const store = tx.objectStore('snapshots');
    const req = value === undefined ? store[method]() : store[method](value);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
