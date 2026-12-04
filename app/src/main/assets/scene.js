import { artVersion, hasGpu, paintThumbnail, rasterize, styleFor } from './planet-art.js';
export { paintThumbnail } from './planet-art.js';

const TAU = Math.PI * 2;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const surfaceDay = {
  mercury: 58.65,
  venus: -243,
  earth: 0.9973,
  mars: 1.026,
  jupiter: 0.414,
  saturn: 0.444,
  uranus: -0.718,
  neptune: 0.671,
  sun: 25.38,
  moon: 27.322,
};
function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}
const random = randomSequence(1984192);
const stars = Array.from({ length: 900 }, () => ({
  u: random(),
  v: random(),
  r: 0.28 + Math.pow(random(), 4) * 0.93,
  alpha: 0.2 + Math.pow(random(), 2) * 0.6,
  rgb: random() > 0.85 ? '216,190,151' : random() > 0.66 ? '169,195,218' : '208,220,225',
}));

function backdrop(w, h, dpr, visible) {
  const layer = document.createElement('canvas');
  layer.width = Math.round(w * dpr);
  layer.height = Math.round(h * dpr);
  const ctx = layer.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#080d12';
  ctx.fillRect(0, 0, w, h);
  const atmosphere = ctx.createRadialGradient(
    w * 0.42,
    h * 0.65,
    0,
    w * 0.42,
    h * 0.65,
    Math.max(w, h) * 0.8,
  );
  atmosphere.addColorStop(0, 'rgba(18,29,34,.4)');
  atmosphere.addColorStop(1, 'rgba(5,9,14,0)');
  ctx.fillStyle = atmosphere;
  ctx.fillRect(0, 0, w, h);
  if (!visible) return layer;
  const total = clamp(Math.round((w * h) / 940), 60, stars.length);
  for (let i = 0; i < total; i++) {
    const s = stars[i],
      x = s.u * w,
      y = s.v * h;
    ctx.fillStyle = 'rgba(' + s.rgb + ',' + s.alpha + ')';
    ctx.beginPath();
    ctx.arc(x, y, s.r, 0, TAU);
    ctx.fill();
    if (s.r > 1.13 && s.alpha > 0.45) {
      const halo = ctx.createRadialGradient(x, y, 0, x, y, 3.5);
      halo.addColorStop(0, 'rgba(' + s.rgb + ',.28)');
      halo.addColorStop(1, 'rgba(' + s.rgb + ',0)');
      ctx.fillStyle = halo;
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
    }
  }
  return layer;
}

function neighborhood(sim, id) {
  const target = sim.getBody(id);
  if (!target) return null;
  const children = sim.bodies.filter((body) => body.parentId === id);
  const parent = sim.getBody(target.parentId);
  const primary = children.length || !parent ? target : parent;
  const bodies = children.length ? [target, ...children] : parent ? [parent, target] : sim.bodies;
  // Independent bodies have no orbital hierarchy. Keep their full system in view.
  if (!children.length && !parent && bodies.length > 1) return null;
  let range = 1e-12;
  let nearest = Infinity;
  const tracks = new Map();
  let referenceOrbit = null;
  for (const body of bodies) {
    if (body === primary) continue;
    const orbit = sim.orbit(body.id);
    if (!referenceOrbit && orbit) referenceOrbit = orbit;
    const distance = separation(body.position, primary.position);
    if (distance > 0) {
      const inner = Math.max(orbit?.periapsis ?? distance, distance / 64);
      nearest = Math.min(nearest, distance, inner);
    }
    // Fit ordinary ellipses in full. Very eccentric and open encounters stay legible.
    const outer = Math.min(orbit?.apoapsis ?? distance, 64 * distance);
    range = Math.max(range, distance, outer);
    tracks.set(body.id, { points: [], time: null, period: orbit?.period });
  }
  const span = range / nearest;
  const compression = span > 3 ? clamp(span ** 1.5, 8, 1e12) : 0;
  // A tilted or polar orbit should open at a readable angle instead of edge-on.
  const normalElevation = ((90 - (referenceOrbit?.inclination ?? 0)) * Math.PI) / 180;
  const azimuth =
    ((referenceOrbit?.ascendingNode ?? 0) * Math.PI) / 180 + (normalElevation < 0 ? Math.PI : 0);
  const elevation = Math.abs(normalElevation) - 0.6;
  return { bodies, primary, range, compression, tracks, azimuth, elevation };
}

function separation(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function relativeTo(p, origin) {
  return [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
}

function mapProjector(sim, scene, w, h, local) {
  const bodies = local?.bodies ?? sim.bodies;
  const barycentric = !local && (sim.scenarioId === 'binary' || sim.scenarioId === 'eight');
  const primary = local?.primary ?? bodies.reduce((a, b) => (a.mass > b.mass ? a : b));
  const origin = barycentric ? [0, 0, 0] : primary.position;
  const maxRange = bodies.reduce(
    (range, body) => Math.max(range, separation(body.position, origin)),
    local?.range ?? 1e-8,
  );
  const angle = scene.mapAz,
    ca = Math.cos(angle),
    sa = Math.sin(angle);
  const inclination = scene.mapEl,
    ce = Math.cos(inclination),
    se = Math.sin(inclination);
  const heightFit = local ? h * 0.42 : (h * 0.425) / Math.max(0.63, se);
  const fit = Math.min(w * 0.41, heightFit) * scene.mapZoom;
  const centerX = w * 0.5 + scene.mapPanX,
    centerY = h * 0.53 + scene.mapPanY;
  const compression = local ? local.compression : sim.scenarioId === 'solar' ? 40 : 0;
  function projectOffset(x, y, z) {
    const radius = Math.hypot(x, y, z);
    let scale = fit / maxRange;
    if (compression && radius > 0)
      scale = (fit * Math.asinh((compression * radius) / maxRange)) / (radius * Math.asinh(compression));
    return {
      x: centerX + scale * (ca * x + sa * y),
      y: centerY - scale * ((-sa * x + ca * y) * se + z * ce),
      depth: (sa * x - ca * y) * ce + z * se,
    };
  }
  function project(position) {
    return projectOffset(position[0] - origin[0], position[1] - origin[1], position[2] - origin[2]);
  }
  return { project, projectLocal: (p) => projectOffset(p[0], p[1], p[2]), maxRange, origin, fit };
}
function linePath(ctx, points, project) {
  if (points.length < 2) return;
  ctx.beginPath();
  points.forEach((world, i) => {
    const p = project(world);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();
}

function orbitGrid(ctx, projector) {
  const { origin, maxRange, project } = projector;
  const samples = 72,
    radii = [0.12, 0.25, 0.45, 0.7, 1];
  ctx.lineWidth = 0.65;
  ctx.strokeStyle = 'rgba(117,150,166,.20)';
  for (const scale of radii) {
    const points = Array.from({ length: samples + 1 }, (_, i) => [
      origin[0] + Math.cos((TAU * i) / samples) * maxRange * scale,
      origin[1] + Math.sin((TAU * i) / samples) * maxRange * scale,
      origin[2],
    ]);
    linePath(ctx, points, project);
  }
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12;
    linePath(
      ctx,
      [origin, [origin[0] + Math.cos(a) * maxRange, origin[1] + Math.sin(a) * maxRange, origin[2]]],
      project,
    );
  }
}

function mapBody(ctx, item, selected, portrait = null) {
  const { body, x, y, r } = item;
  if (body.type === 'star' || selected || portrait) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r * (body.type === 'star' ? 3.0 : 2.2));
    glow.addColorStop(0, body.color + (portrait && body.type !== 'star' ? '32' : '70'));
    glow.addColorStop(1, body.color + '00');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, TAU);
    ctx.fill();
  }
  if (portrait) {
    // Body portraits include a transparent margin around the limb.
    const size = r / 0.445;
    ctx.drawImage(portrait, x - size / 2, y - size / 2, size, size);
  } else {
    simpleDisc(ctx, item);
  }
  if (selected) {
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = '#e5b77d';
    for (const a of [0.12, 1.69, 3.26, 4.83]) {
      ctx.beginPath();
      ctx.arc(x, y, r + 6, a, a + 1.05);
      ctx.stroke();
    }
  }
}

function simpleDisc(ctx, { body, x, y, r }) {
  const disc = ctx.createRadialGradient(
    x - r * 0.34,
    y - r * 0.4,
    r * 0.07,
    x + r * 0.07,
    y + r * 0.08,
    r * 1.08,
  );
  disc.addColorStop(0, body.type === 'star' ? '#fff0b9' : '#e5e3db');
  disc.addColorStop(0.36, body.color);
  disc.addColorStop(1, body.type === 'star' ? '#d2995b' : '#151c24');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = disc;
  ctx.fill();
  if (body.id === 'saturn') {
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.83, r * 0.42, -0.32, 0, TAU);
    ctx.lineWidth = Math.max(1, r * 0.24);
    ctx.strokeStyle = '#b9ab8d';
    ctx.stroke();
  }
}

function mapRadius(body, local, fit) {
  if (local) {
    return body === local.primary ? clamp(fit * 0.23, 10, 54) : clamp(fit * 0.075, 6, 16);
  }
  if (body.type === 'star') return 8;
  return clamp(2.8 + Math.log10(Math.max(1, body.radiusKm) / 1800) * 2.2, 2.3, 6.8);
}

function labels(ctx, nodes, selected, w, h, local) {
  ctx.font = local ? '600 13px sans-serif' : '500 10px monospace';
  ctx.textBaseline = 'middle';
  const used = [];
  const ranked = [...nodes].sort(
    (a, b) =>
      Number(b.body.id === selected) - Number(a.body.id === selected) || b.body.mass - a.body.mass,
  );
  for (const { body, x, y, r } of ranked) {
    if (x < 0 || x > w || y < 0 || y > h) continue;
    const name = body.name;
    const width = ctx.measureText(name).width;
    const offsets = [
      [r + 8, 0],
      [-width / 2, -r - 11],
      [-r - 8 - width, 0],
      [-width / 2, r + 11],
    ];
    for (const [dx, dy] of offsets) {
      const left = x + dx,
        top = y + dy - 7,
        right = left + width + 2,
        bottom = top + 14;
      if (left < 4 || right > w - 4 || top < 2 || bottom > h - 2) continue;
      if (used.some((b) => b[0] < right && b[2] > left && b[1] < bottom && b[3] > top)) continue;
      if (
        nodes.some(
          (n) =>
            n.body !== body &&
            n.x + n.r > left &&
            n.x - n.r < right &&
            n.y + n.r > top &&
            n.y - n.r < bottom,
        )
      )
        continue;
      used.push([left - 3, top, right + 3, bottom]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#090f15';
      ctx.strokeText(name, left, y + dy);
      ctx.fillStyle = body.id === selected ? '#f4c993' : '#bac7cd';
      ctx.fillText(name, left, y + dy);
      break;
    }
  }
}

export class PlanetScene {
  constructor(canvas, { onSelect, onInteract } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onSelect = onSelect;
    this.onInteract = onInteract;
    this.pointers = new Map();
    this.sprite = document.createElement('canvas');
    this.lastMode = 'focus';
    this.lastSim = null;
    this.nodes = [];
    this.sizeKey = '';
    this.spriteKey = '';
    this.arcCache = new Map();
    this.mapPortraits = new WeakMap();
    this.lastMapTime = -Infinity;
    this.lastDraw = -Infinity;
    this.dirty = true;
    this.resetCamera();
    this.listeners = [];
    this.listen('pointerdown', (event) => this.down(event));
    this.listen('pointermove', (event) => this.move(event));
    this.listen('pointerup', (event) => this.up(event));
    this.listen('pointercancel', (event) => {
      this.pointers.delete(event.pointerId);
    });
    this.listen('lostpointercapture', (event) => {
      this.pointers.delete(event.pointerId);
    });
    this.listen(
      'wheel',
      (event) => {
        event.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        this.zoom(
          Math.exp(-clamp(event.deltaY, -200, 200) * 0.0025),
          event.clientX - rect.left,
          event.clientY - rect.top,
        );
        this.onInteract?.();
      },
      { passive: false },
    );
    this.canvas.style.touchAction = 'none';
  }
  listen(type, fn, options) {
    this.canvas.addEventListener(type, fn, options);
    this.listeners.push([type, fn, options]);
  }
  destroy() {
    for (const args of this.listeners) this.canvas.removeEventListener(...args);
    this.pointers.clear();
  }
  resetCamera() {
    this.lon = 0;
    this.lat = 0;
    this.tiltRoll = 0;
    this.focusZoom = 1;
    this.mapAz = this.local?.azimuth ?? -0.58;
    this.mapEl = this.local?.elevation ?? 0.64;
    this.mapZoom = 1;
    this.mapPanX = 0;
    this.mapPanY = 0;
    this.dirty = true;
  }
  zoom(factor, anchorX, anchorY) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (this.lastMode === 'system') {
      const prior = this.mapZoom;
      this.mapZoom = clamp(prior * factor, 0.32, 64);
      const ratio = this.mapZoom / prior;
      const x = anchorX ?? this.canvas.clientWidth * 0.5,
        y = anchorY ?? this.canvas.clientHeight * 0.53;
      this.mapPanX += (1 - ratio) * (x - this.canvas.clientWidth * 0.5 - this.mapPanX);
      this.mapPanY += (1 - ratio) * (y - this.canvas.clientHeight * 0.53 - this.mapPanY);
    } else this.focusZoom = clamp(this.focusZoom * factor, 0.32, 4);
    this.dirty = true;
  }
  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  down(event) {
    if (event.button !== 0) return;
    const p = this.point(event);
    this.pointers.set(event.pointerId, { ...p, startX: p.x, startY: p.y, moved: false });
    if (this.pointers.size > 1) for (const item of this.pointers.values()) item.moved = true;
    this.canvas.setPointerCapture?.(event.pointerId);
    this.onInteract?.();
  }
  move(event) {
    const state = this.pointers.get(event.pointerId);
    if (!state) return;
    const point = this.point(event),
      dx = point.x - state.x,
      dy = point.y - state.y;
    if (this.pointers.size > 1) {
      const other = [...this.pointers.entries()].find(([id]) => id !== event.pointerId)[1];
      const initial = Math.hypot(other.x - state.x, other.y - state.y);
      const current = Math.hypot(other.x - point.x, other.y - point.y);
      if (initial > 3 && current > 3)
        this.zoom(current / initial, (other.x + state.x) * 0.5, (other.y + state.y) * 0.5);
      if (this.lastMode === 'system') {
        this.mapPanX += dx * 0.5;
        this.mapPanY += dy * 0.5;
      }
    } else if (this.lastMode === 'system') {
      this.mapAz -= dx * 0.008;
      this.mapEl = clamp(this.mapEl + dy * 0.007, -1.5, 1.5);
    } else {
      this.lon -= dx * 0.01;
      this.lat = clamp(this.lat + dy * 0.007, -1.59, 1.59);
      this.tiltRoll = clamp(this.tiltRoll - dx * 0.00085, -0.95, 0.95);
    }
    state.moved ||= Math.hypot(point.x - state.startX, point.y - state.startY) > 5;
    Object.assign(state, point);
    this.dirty = true;
  }
  up(event) {
    const state = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (!state || state.moved || this.lastMode !== 'system') return;
    const point = this.point(event);
    let nearest = null,
      distance = Infinity;
    for (const item of this.nodes) {
      const d = Math.hypot(point.x - item.x, point.y - item.y);
      if (d < Math.max(15, item.r + 8) && d < distance) {
        distance = d;
        nearest = item;
      }
    }
    if (nearest) this.onSelect?.(nearest.body.id);
  }

  render(
    sim,
    {
      selectedId = 'saturn',
      mode = 'focus',
      stars: showStars = true,
      orbits = true,
      labels: showLabels = true,
      grid = false,
      trails = false,
      neighborhoodId = null,
    } = {},
  ) {
    const canvas = this.canvas,
      ctx = this.ctx;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h || !sim?.bodies?.length) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const bgKey = [w, h, dpr, showStars].join(',');
    if (this.sizeKey !== bgKey) {
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      this.background = backdrop(w, h, dpr, showStars);
      this.sizeKey = bgKey;
      this.dirty = true;
    }
    const sceneChanged = this.lastSim !== sim;
    const localId = mode === 'system' ? neighborhoodId : null;
    const lastEvent = sim.events[sim.events.length - 1];
    if (localId !== this.localId || (localId && (sceneChanged || lastEvent !== this.localEvent))) {
      const previous = this.local;
      this.local = localId ? neighborhood(sim, localId) : null;
      if (previous || this.local) this.resetCamera();
      this.localId = localId;
      this.localEvent = lastEvent;
      this.lastMapTime = -Infinity;
    }
    if (sceneChanged) {
      this.arcCache.clear();
      this.lastMapTime = -Infinity;

      this.lastSim = sim;
    }
    const now = performance.now();
    const body = sim.getBody(selectedId) || sim.bodies[0];
    const key = [
      mode,
      body.id,
      body.color,
      body.type,
      sim.bodies.length,
      body.mass,
      body.radiusKm,
      orbits,
      showLabels,
      grid,
      trails,
      localId,
      artVersion,
    ].join(',');
    const changed = key !== this.drawKey || sceneChanged;
    const elapsedChanged = sim.time !== this.drawSimTime;
    if (!changed && !this.dirty && !elapsedChanged) return;
    if (!changed && !this.dirty && now - this.lastDraw < (mode === 'system' ? 32 : hasGpu() ? 60 : 110))
      return;
    this.lastMode = mode;
    this.drawKey = key;
    this.drawSimTime = sim.time;
    this.dirty = false;
    this.lastDraw = now;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (mode === 'system') {
      this.drawSystem(ctx, sim, body.id, w, h, now, { orbits, showLabels, grid, trails });
    } else {
      this.drawFocus(ctx, sim, body, w, h, dpr);
    }
  }
  drawFocus(ctx, sim, body, w, h, dpr) {
    const style = styleFor(body);
    const radius =
      Math.min(w * (style.rings ? 0.216 : 0.33), h * (style.rings ? 0.445 : 0.415)) * this.focusZoom;
    const spin =
      this.lon + ((sim.time % (surfaceDay[body.id] || 1.23)) / (surfaceDay[body.id] || 1.23)) * TAU;
    const tilt = clamp(style.tilt + this.lat, -1.56, 1.56),
      roll = style.roll + this.tiltRoll;
    const width = Math.min(w, Math.ceil(radius * (style.rings ? 4.72 : 2.13)));
    const height = Math.min(h, Math.ceil(radius * (style.rings ? 4.72 : 2.13)));
    const density = Math.min(dpr, (hasGpu() ? 1400 : 530) / Math.max(width, height));
    const key = [
      body.id,
      body.type,
      body.color,
      Math.round(width * density),
      Math.round(height * density),
      radius.toFixed(2),
      tilt.toFixed(4),
      roll.toFixed(4),
      spin.toFixed(3),
      artVersion,
    ].join(',');
    if (key !== this.spriteKey) {
      const pixelWidth = Math.max(1, Math.round(width * density));
      const pixelHeight = Math.max(1, Math.round(height * density));
      if (this.sprite.width !== pixelWidth) this.sprite.width = pixelWidth;
      if (this.sprite.height !== pixelHeight) this.sprite.height = pixelHeight;
      rasterize(this.sprite, style, { radius: radius * density, tilt, roll, spin });
      this.spriteKey = key;
    }
    if (style.star) {
      const glow = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        radius * 0.82,
        w * 0.5,
        h * 0.5,
        radius * 1.37,
      );
      glow.addColorStop(0, 'rgba(255,183,84,.36)');
      glow.addColorStop(0.47, 'rgba(249,135,47,.095)');
      glow.addColorStop(1, 'rgba(247,132,32,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(w * 0.5 - radius * 1.4, h * 0.5 - radius * 1.4, radius * 2.8, radius * 2.8);
    }
    ctx.drawImage(this.sprite, (w - width) * 0.5, (h - height) * 0.5, width, height);
  }
  mapPortrait(body) {
    let entry = this.mapPortraits.get(body);
    if (!entry || entry.type !== body.type || entry.color !== body.color) {
      entry = {
        canvas: document.createElement('canvas'),
        type: body.type,
        color: body.color,
        ready: false,
      };
      this.mapPortraits.set(body, entry);
      paintThumbnail(entry.canvas, body, {
        pixelSize: 112,
        onPaint: () => {
          entry.ready = true;
          this.dirty = true;
        },
      });
    }
    return entry.ready ? entry.canvas : null;
  }
  drawSystem(ctx, sim, selected, w, h, now, { orbits, showLabels, grid, trails }) {
    const local = this.local;
    const bodies = local?.bodies ?? sim.bodies;
    const camera = mapProjector(sim, this, w, h, local);
    if (grid) orbitGrid(ctx, camera);
    if (orbits) {
      if (
        now - this.lastMapTime > 240 ||
        !this.arcCache.has(selected) ||
        this.mapCount !== sim.bodies.length
      ) {
        this.arcCache.clear();
        for (const b of bodies) {
          const path = b === local?.primary ? [] : sim.orbitPath(b.id, 96);
          const points = local ? path.map((p) => relativeTo(p, local.primary.position)) : path;
          this.arcCache.set(b.id, points);
        }
        this.lastMapTime = now;
        this.mapCount = sim.bodies.length;
      }
      for (const body of bodies) {
        const active = body.id === selected;
        ctx.lineWidth = local ? 1.35 : active ? 1.12 : 0.75;
        ctx.strokeStyle = local ? body.color + '77' : active ? '#c59e69' : 'rgba(133,160,172,.36)';
        linePath(ctx, this.arcCache.get(body.id) || [], local ? camera.projectLocal : camera.project);
      }
    }
    if (local && trails) {
      // Stored simulation trails are inertial. Sample the orbit relative to its moving parent.
      for (const b of bodies) {
        if (b === local.primary) continue;
        const track = local.tracks.get(b.id);
        const elapsed = sim.time - track.time;
        if (track.time === null || (elapsed > 0 && elapsed >= (track.period ?? 0) / 180)) {
          // A jump across a sizable part of an orbit cannot be drawn as a straight trail.
          if (track.period && elapsed > track.period / 8) track.points.length = 0;
          track.points.push(relativeTo(b.position, local.primary.position));
          if (track.points.length > 180) track.points.shift();
          track.time = sim.time;
        }
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = b.color;
        linePath(ctx, track.points, camera.projectLocal);
      }
    } else if (!local && (trails || (orbits && sim.scenarioId === 'eight'))) {
      ctx.lineWidth = 1.25;
      for (const b of bodies) {
        ctx.strokeStyle = b.color + 'aa';
        linePath(ctx, b.trail, camera.project);
      }
    }
    this.nodes = bodies
      .map((body) => ({
        body,
        ...camera.project(body.position),
        r: mapRadius(body, local, camera.fit),
      }))
      .sort((a, b) => a.depth - b.depth);
    for (const item of this.nodes) {
      const portrait = local ? this.mapPortrait(item.body) : null;
      mapBody(ctx, item, item.body.id === selected, portrait);
    }
    if (showLabels) labels(ctx, this.nodes, selected, w, h, local);
  }
}
