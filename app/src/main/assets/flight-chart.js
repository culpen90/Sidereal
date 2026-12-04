import { conicPoint, stationAt, descentTelemetry } from './flight-dynamics.js';

const TAU = Math.PI * 2;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const textureCache = new Map();

function loadSurface(id) {
  const names = [
    'earth',
    'jupiter',
    'mars',
    'mercury',
    'moon',
    'neptune',
    'saturn',
    'uranus',
    'venus',
    'star',
  ];
  const surface = names.includes(id) ? id : 'stone';
  if (!textureCache.has(surface)) {
    textureCache.set(surface, null);
    const img = new Image();
    img.onload = () => {
      const sheet = document.createElement('canvas');
      sheet.width = 512;
      sheet.height = 256;
      const ctx = sheet.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 512, 256);
      try {
        textureCache.set(surface, ctx.getImageData(0, 0, 512, 256).data);
      } catch (_) {}
    };
    img.src = new URL('./surfaces/' + surface + '.jpg', import.meta.url).href;
  }
  return textureCache.get(surface);
}

function rasterGlobe(tex, right, up, view) {
  const size = 256,
    globe = document.createElement('canvas');
  globe.width = globe.height = size;
  const ctx = globe.getContext('2d'),
    data = ctx.createImageData(size, size);
  const d = data.data;
  for (let y = 0; y < size; y++) {
    const dy = 1 - (2 * (y + 0.5)) / size;
    for (let x = 0; x < size; x++) {
      const dx = (2 * (x + 0.5)) / size - 1,
        z2 = 1 - dx * dx - dy * dy;
      if (z2 <= 0) continue;
      const dz = Math.sqrt(z2),
        worldX = dx * right[0] + dy * up[0] + dz * view[0];
      const worldY = dx * right[1] + dy * up[1] + dz * view[1];
      const worldZ = dy * up[2] + dz * view[2];
      const lon = (Math.atan2(worldY, worldX) / TAU + 0.5) * 512;
      const lat = (0.5 - Math.asin(clamp(worldZ, -1, 1)) / Math.PI) * 256;
      const pixel = (clamp(Math.floor(lat), 0, 255) * 512 + (Math.floor(lon) & 511)) * 4;
      const light = 0.11 + 0.81 * Math.max(0, -dx * 0.74 + dy * 0.47 + dz * 0.48);
      const edge = 0.18 * (1 - dz) ** 4;
      const idx = (y * size + x) * 4;
      for (let i = 0; i < 3; i++) d[idx + i] = tex[pixel + i] * light + edge * (i === 2 ? 185 : 115);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return globe;
}

export function flightChart(canvas) {
  let yaw = -0.56,
    tilt = 0.52,
    zoom = 1,
    key = '',
    sphere = null,
    lastTexture = null,
    pan = null;
  const ctx = canvas.getContext('2d');
  const onDown = (e) => {
    if (e.button !== 0) return;
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e) => {
    if (!pan || pan.id !== e.pointerId) return;
    yaw += (e.clientX - pan.x) * 0.009;
    tilt = clamp(tilt + (e.clientY - pan.y) * 0.008, -1.48, 1.48);
    pan.x = e.clientX;
    pan.y = e.clientY;
  };
  const onUp = () => {
    pan = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  const stars = Array.from({ length: 115 }, (_, i) => {
    const n = Math.sin(i * 647.33) * 71736.632,
      m = Math.cos(i * 15.37) * 362.34;
    return [n - Math.floor(n), m - Math.floor(m), i % 7 === 1 ? 1.3 : 0.75];
  });

  function drawDescent(s, b, w, h) {
    const t = descentTelemetry(s, b);
    const scale = t.height > 900 ? 10000 : t.height > 90 ? 1000 : t.height > 9 ? 100 : 10;
    const horizon = h * 0.82,
      band = h * 0.6,
      x = w * 0.5;
    const y = horizon - 14 - band * Math.min(1, t.height / scale);
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#091019');
    bg.addColorStop(0.85, '#16212b');
    bg.addColorStop(1, '#26313b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    for (const [sx, sy, r] of stars) {
      ctx.fillStyle = r > 1 ? '#8f9da6' : '#4b5a66';
      ctx.fillRect(sx * w, sy * h, r, r);
    }
    function ridge(base, height, color, phase) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= w + 3; i += 3) {
        const v = i * 0.017 + phase;
        const terrain =
          (Math.sin(v) +
            0.4 * Math.sin(v * 2.9) +
            0.24 * Math.sin(v * 5.3) +
            0.13 * Math.sin(v * 9.2)) /
          1.8;
        ctx.lineTo(i, base + height * terrain);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    ridge(horizon - 7, 14, '#39454c', 1.8);
    ridge(horizon + 7, 14, '#536066', 4.3);
    ridge(horizon + 18, 12, '#798080', 0.6);
    // Local horizontal reference and radar altitude tape.
    ctx.strokeStyle = '#b8bfa090';
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.moveTo(x - 16, horizon);
    ctx.lineTo(w - 23, horizon);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 5; i++) {
      const value = (scale * i) / 5,
        ty = horizon - (band * i) / 5;
      ctx.fillStyle = '#a7b6bd';
      ctx.fillText(value >= 1000 ? (value / 1000).toFixed(1) + ' km' : value + ' m', w - 28, ty);
      ctx.strokeStyle = '#6b7b85';
      ctx.beginPath();
      ctx.moveTo(w - 20, ty);
      ctx.lineTo(w - 14, ty);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#b8c4ca';
    ctx.fillText('RADAR ALT', 16, 21);
    ctx.font = '500 18px ui-monospace, monospace';
    ctx.fillStyle = '#efe4cf';
    ctx.fillText(Math.round(t.height).toLocaleString('en-US') + ' m', 16, 43);
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#c2cace';
    ctx.fillText('V/S  ' + (t.vertical > 0 ? '+' : '') + t.vertical.toFixed(1) + ' m/s', 16, 64);
    ctx.save();
    ctx.translate(x, y);
    function shape(points, color, outline) {
      ctx.beginPath();
      points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      if (outline) {
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    const throttle = s.lander.throttle;
    if (throttle > 0.005) {
      const length = (12 + 28 * throttle) * (1 + 0.07 * Math.sin(s.time * 24));
      const flame = ctx.createLinearGradient(0, 8, 0, 8 + length);
      flame.addColorStop(0, '#fff1cb');
      flame.addColorStop(0.3, '#edaa66dd');
      flame.addColorStop(1, '#d8773800');
      shape(
        [
          [-4, 7],
          [0, 8 + length],
          [4, 7],
        ],
        flame,
      );
    }
    shape(
      [
        [-7, -8],
        [-5, -17],
        [3, -19],
        [8, -14],
        [8, -7],
      ],
      '#bcc5c4',
      '#e4e6dc',
    );
    shape(
      [
        [-5, -15],
        [1, -17],
        [3, -12],
        [-4, -12],
      ],
      '#436579',
    );
    shape(
      [
        [-12, -7],
        [-5, -10],
        [10, -9],
        [13, -5],
        [10, 3],
        [-10, 3],
      ],
      '#bd955f',
      '#dfbb88',
    );
    shape(
      [
        [-5, 3],
        [4, 3],
        [6, 8],
        [-6, 8],
      ],
      '#48565e',
      '#97a5ab',
    );
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c5c5b4';
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(side * 9, 0);
      ctx.lineTo(side * 17, 12);
      ctx.lineTo(side * 21, 12);
      ctx.moveTo(side * 15, 12);
      ctx.lineTo(side * 21, 12);
      ctx.moveTo(side * 7, -5);
      ctx.lineTo(side * 16, 10);
    }
    ctx.moveTo(1, -19);
    ctx.lineTo(1, -25);
    ctx.stroke();
    ctx.restore();
  }

  function draw(s, b, o, plan) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (s.mission === 'landing') {
      drawDescent(s, b, w, h);
      return;
    }
    const cx = w * 0.5,
      cy = h * 0.5;
    const right = [Math.cos(yaw), Math.sin(yaw), 0];
    const up = [Math.sin(yaw) * Math.sin(tilt), -Math.cos(yaw) * Math.sin(tilt), Math.cos(tilt)];
    const view = [-Math.sin(yaw) * Math.cos(tilt), Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt)];
    const referenceRadius = s.targetRadius ?? s.startRadius;
    const extent = Math.max(referenceRadius, Math.min(o.apo, referenceRadius * 5), o.radius);
    const scale = (Math.min(w * 0.386, h * 0.44) / extent) * zoom;
    const project = (r) => [cx + scale * dot(r, right), cy - scale * dot(r, up), dot(r, view)];
    const radius = Math.max(0.7, b.radius * scale);
    const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(w, h) * 0.65);
    bg.addColorStop(0, '#141e26');
    bg.addColorStop(1, '#0a1017');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    for (const [x, y, r] of stars) {
      ctx.fillStyle = r > 1 ? '#687781' : '#394753';
      ctx.fillRect(x * w, y * h, r, r);
    }
    const paths = [];
    function path(points, color, dash, width) {
      paths.push({
        points: points.map((r) =>
          Math.hypot(...r) >= b.radius * 0.99999 ? project(r) : [Infinity, Infinity, 0],
        ),
        color,
        dash,
        width,
      });
    }
    if (s.mission === 'relay' || s.mission === 'station') {
      const target = Array.from({ length: 181 }, (_, i) => {
        const a = (TAU * i) / 180;
        return [Math.cos(a) * s.targetRadius, Math.sin(a) * s.targetRadius, 0];
      });
      path(target, '#627b7a', [2, 5], 1.1);
    }
    function orbitPath(orb, c, dash, width) {
      if (orb.p < b.radius * 1e-9) return;
      const max = orb.bound ? Math.PI : Math.acos(-1 / Math.max(1, orb.e)) - 0.002;
      const points = Array.from({ length: 181 }, (_, i) => conicPoint(orb, -max + (2 * max * i) / 180));
      path(points, c, dash, width);
    }
    orbitPath(o, '#8fabb7', [], 1.5);
    if (plan && s.status === 'flying') orbitPath(plan.orbit, '#d9a66d', [6, 4], 1.6);
    function drawPaths(front) {
      for (const line of paths) {
        ctx.strokeStyle = line.color;
        ctx.setLineDash(line.dash);
        ctx.lineWidth = line.width;
        ctx.beginPath();
        let started = false;
        for (const [x, y, z] of line.points) {
          if (z >= 0 !== front || Math.abs(x - cx) > w * 5 || Math.abs(y - cy) > h * 5) {
            started = false;
            continue;
          }
          if (started) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          started = true;
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    drawPaths(false);
    const texture = loadSurface(b.id),
      globeKey = [b.id, Math.round(yaw * 14), Math.round(tilt * 14)].join('/');
    if (texture && (key !== globeKey || lastTexture !== texture)) {
      sphere = rasterGlobe(texture, right, up, view);
      key = globeKey;
      lastTexture = texture;
    }
    if (texture && sphere) ctx.drawImage(sphere, cx - radius, cy - radius, 2 * radius, 2 * radius);
    else {
      const grad = ctx.createRadialGradient(cx - radius * 0.4, cy - radius * 0.4, 0, cx, cy, radius);
      grad.addColorStop(0, b.color);
      grad.addColorStop(1, '#111820');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(175,198,207,.28)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.stroke();
    drawPaths(true);
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    function marker(r, color, label, style) {
      const [x, y, z] = project(r);
      const occluded = z < 0 && Math.hypot(x - cx, y - cy) < radius;
      ctx.save();
      ctx.globalAlpha = occluded ? 0.65 : 1;
      ctx.strokeStyle = color;
      ctx.fillStyle = '#101820';
      ctx.lineWidth = 1.5;
      if (style === 'ship') {
        ctx.translate(x, y);
        const v2 = [dot(s.v, right), -dot(s.v, up)];
        ctx.rotate(Math.atan2(v2[1], v2[0]));
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-5, -4);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, 4);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.stroke();
      } else if (style === 'station') {
        ctx.strokeRect(x - 3, y - 3, 6, 6);
        ctx.strokeRect(x - 11, y - 2, 5, 4);
        ctx.strokeRect(x + 6, y - 2, 5, 4);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      if (label) {
        const rightSide = x < cx,
          tx = clamp(rightSide ? x - 13 : x + 13, 20, w - 20),
          ty = clamp(y - 11, 16, h - 16);
        ctx.textAlign = rightSide ? 'right' : 'left';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#10151c';
        ctx.strokeText(label, tx, ty);
        ctx.fillStyle = color;
        ctx.fillText(label, tx, ty);
      }
    }
    if (s.mission === 'station') marker(stationAt(s, b).r, '#9dcabc', 'STN', 'station');
    if (o.bound && o.e > 0.006) marker(conicPoint(o, Math.PI), '#9db3bb', 'AP', 'point');
    if (plan && plan.delay > 1) marker(plan.point, '#dda96d', 'NODE', 'point');
    marker(s.r, s.status === 'impact' ? '#e19d89' : '#f0dab6', '', 'ship');
    ctx.fillStyle = '#73838d';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    const ruler = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(1, 62 / scale))));
    const rulerWidth = ruler * scale;
    if (rulerWidth <= w / 2) {
      ctx.strokeStyle = '#56656e';
      ctx.beginPath();
      ctx.moveTo(16, h - 18);
      ctx.lineTo(16, h - 15);
      ctx.lineTo(16 + rulerWidth, h - 15);
      ctx.lineTo(16 + rulerWidth, h - 18);
      ctx.stroke();
      ctx.fillText(ruler.toLocaleString('en-US') + ' km', 16, h - 26);
    }
  }
  return {
    draw,
    reset() {
      yaw = -0.56;
      tilt = 0.52;
      zoom = 1;
    },
    zoom(factor) {
      zoom = clamp(zoom * factor, 0.4, 3);
    },
    destroy() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    },
  };
}
