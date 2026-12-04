import { CRITICAL_B, stationaryObserver, tracePhoton, skyDirection } from './relativity-model.js';
import { icon } from './icons.js';

const PI = Math.PI,
  TAU = 2 * PI;
const degrees = (x) => (x * 180) / PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fmt = (n) =>
  n >= 1e9
    ? (n / 1e9).toFixed(2) + ' B'
    : n >= 1e6
      ? (n / 1e6).toFixed(2) + ' M'
      : n >= 10000
        ? Math.round(n).toLocaleString('en-US')
        : n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const range = (id, title, min, max, step) =>
  `<label class="rl-range"><span>${title}<b data-rel="${id}Value"></b></span><input aria-label="${title}" type="range" data-rel="${id}" min="${min}" max="${max}" step="${step}"></label>`;
const fact = (title, id) => `<div><dt>${title}</dt><dd data-rel="${id}"></dd></div>`;

function syntheticSky() {
  const w = 1024,
    h = 512,
    pixels = new Uint8ClampedArray(w * h * 3);
  let seed = 19276;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const lon = (TAU * x) / w,
        lat = (0.5 - y / h) * PI;
      const band = lat - 0.44 * Math.sin(lon + 0.4) + 0.1;
      const granule =
        0.7 +
        0.19 * Math.sin(lon * 23 + lat * 30) +
        0.1 * Math.cos(lon * 43 - lat * 58) +
        0.23 * rand();
      const nebula = Math.exp((-band * band) / 0.033) * granule;
      const core = Math.exp((-band * band) / 0.006) * granule * granule;
      const k = (y * w + x) * 3;
      pixels[k] = 5 + 22 * nebula + 30 * core;
      pixels[k + 1] = 10 + 23 * nebula + 21 * core;
      pixels[k + 2] = 17 + 34 * nebula + 18 * core;
    }
  for (let i = 0; i < 16000; i++) {
    const x = Math.floor(rand() * w),
      y = Math.floor((0.5 - Math.asin(2 * rand() - 1) / PI) * h);
    const bright = rand() ** 3,
      warmth = rand();
    const color = [100 + 145 * warmth, 159 + 64 * warmth, 234 - 49 * warmth];
    const rad = bright > 0.91 ? 2 : 1;
    for (let j = -rad; j <= rad; j++)
      for (let k = -rad; k <= rad; k++) {
        if (y + j < 0 || y + j >= h) continue;
        const f = Math.exp(-(j * j + k * k) / (rad === 2 ? 1.2 : 0.28)) * (0.13 + bright * 0.9);
        let ix = ((y + j) * w + ((x + k + w) % w)) * 3;
        for (const ch of color) pixels[ix++] += ch * f;
      }
  }
  return { pixels, w, h };
}
let sky;

function lensImage(width, height, r, shadow) {
  sky ||= syntheticSky();
  const w = Math.min(640, Math.ceil(width * 1.15)),
    h = Math.max(1, Math.round((w * height) / width));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d'),
    img = ctx.createImageData(w, h),
    d = img.data;
  // Azimuthal equidistant local sky chart. Trace once per polar angle and
  // interpolate its continuous escaped phase for all sharing that angle.
  const halfField = Math.min(PI * 1.18, Math.max(0.25, shadow * 2.4));
  const scale = (2 * halfField) / h,
    maxAlpha = scale * Math.hypot(w / 2, h / 2),
    bins = Math.max(480, Math.ceil(w * 1.3));
  const maxA = Math.min(maxAlpha, PI),
    directions = new Float64Array(bins + 1);
  for (let i = 0; i <= bins; i++) {
    const phase = skyDirection(r, (maxA * i) / bins);
    directions[i] = phase === null ? NaN : phase;
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2,
        py = h / 2 - y - 0.5,
        rad = Math.hypot(px, py),
        a = rad * scale,
        k = (y * w + x) * 4;
      d[k + 3] = 255;
      if (a <= shadow || a > PI) {
        d[k] = 3;
        d[k + 1] = 5;
        d[k + 2] = 8;
        continue;
      }
      const pos = (a / maxA) * bins,
        i = Math.min(bins - 1, Math.floor(pos)),
        f = pos - i;
      let p0 = directions[i],
        p1 = directions[i + 1];
      if (!Number.isFinite(p0)) p0 = p1;
      if (!Number.isFinite(p1)) {
        d[k] = 3;
        d[k + 1] = 5;
        d[k + 2] = 8;
        continue;
      }
      const phase = p0 + (p1 - p0) * f,
        sp = Math.sin(phase);
      const lon = Math.atan2((sp * px) / rad, Math.cos(phase)),
        lat = Math.asin(clamp((sp * py) / rad, -1, 1));
      const tx = (lon / TAU + 0.5) * sky.w,
        ty = (0.5 - lat / PI) * sky.h;
      const x0 = Math.floor(tx),
        y0 = clamp(Math.floor(ty), 0, sky.h - 1),
        xf = tx - x0,
        yf = ty - Math.floor(ty);
      for (let c = 0; c < 3; c++) {
        const at = (xx, yy) => sky.pixels[(yy * sky.w + ((xx + sky.w) % sky.w)) * 3 + c];
        const aa = at(x0, y0) * (1 - xf) + at(x0 + 1, y0) * xf;
        const bb =
          at(x0, Math.min(y0 + 1, sky.h - 1)) * (1 - xf) + at(x0 + 1, Math.min(y0 + 1, sky.h - 1)) * xf;
        d[k + c] = aa * (1 - yf) + bb * yf;
      }
    }
  ctx.putImageData(img, 0, 0);
  return { canvas, halfField };
}

function rayChart(ctx, w, h, selected, family) {
  const cx = w * 0.52,
    cy = h * 0.52,
    unit = Math.min(w / 24, h / 19);
  const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(w, h) * 0.7);
  bg.addColorStop(0, '#21222a');
  bg.addColorStop(0.4, '#111a23');
  bg.addColorStop(1, '#090f15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = '#33414a';
  ctx.setLineDash([1, 6]);
  ctx.beginPath();
  for (let i = -24; i < 26; i += 2) {
    const tx = cx + unit * i,
      ty = cy + unit * i;
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, h);
    ctx.moveTo(0, ty);
    ctx.lineTo(w, ty);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  function circle(r, color, dash, fill) {
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, r * unit, 0, TAU);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  circle(6, '#779b99', [2, 6]);
  circle(3, '#ab987b', [3, 4]);
  function path(ray, color, lineWidth) {
    if (!ray.points.length) return;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ray.points.forEach(([x, y], i) =>
      i ? ctx.lineTo(cx + x * unit, cy - y * unit) : ctx.moveTo(cx + x * unit, cy - y * unit),
    );
    ctx.stroke();
  }
  family.forEach((r) => path(r, '#5e839458', 1.2));
  path(selected, '#f4bd7b', 2.15);
  const close = selected.points.filter(([x, y]) => x > -7 && x < 9 && Math.abs(y) < 5);
  if (close.length > 6) {
    const i = Math.floor(close.length * 0.42),
      [x, y] = close[i],
      [nx, ny] = close[i + 1];
    const a = Math.atan2(y - ny, nx - x),
      tx = cx + x * unit,
      ty = cy - y * unit;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(a);
    ctx.fillStyle = '#f9d4a6';
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-3, 3);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-3, -3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  circle(2, '#58575a', [], '#030608');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '9px monospace';
  ctx.fillStyle = '#8e9598';
  if (unit > 13) ctx.fillText('HORIZON', cx, cy);
  ctx.textAlign = 'left';
  ctx.strokeStyle = '#779b99';
  ctx.fillStyle = '#94aeac';
  ctx.font = '10px monospace';
  ctx.beginPath();
  ctx.moveTo(cx + 5.5 * unit, cy + 2.4 * unit);
  ctx.lineTo(cx + 6.5 * unit, cy + 3.5 * unit);
  ctx.stroke();
  ctx.fillText('ISCO', cx + 6.65 * unit, cy + 3.65 * unit);
  const sx = 16,
    sy = h - 17;
  ctx.strokeStyle = '#8c989e';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 4);
  ctx.lineTo(sx, sy);
  ctx.lineTo(sx + 2 * unit, sy);
  ctx.lineTo(sx + 2 * unit, sy - 4);
  ctx.stroke();
  ctx.fillStyle = '#a1adb4';
  ctx.fillText('2 Rg', sx, sy - 12);
}

export function mountRelativity(host) {
  if (!document.querySelector('[data-relativity-css]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./relativity.css', import.meta.url).href;
    css.dataset.relativityCss = '';
    document.head.appendChild(css);
  }
  host.innerHTML = `<div class="rl"><header class="rl-title"><div class="eyebrow"><span class="signal-line"></span> STRONG GRAVITY</div><h1>Relativity lab</h1></header>
  <div class="rl-wrap"><div class="rl-left"><section class="rl-plot">
    <div class="rl-plot-head"><div><div class="eyebrow amber">SCHWARZSCHILD GEOMETRY</div><h2 data-rel="name"></h2></div>
      <div class="rl-switch"><button data-rel="paths">Ray paths</button><button data-rel="sky">Lensed sky</button></div></div>
    <canvas data-rel="canvas" aria-label="Schwarzschild black hole diagram"></canvas>
    <div class="rl-chart-foot" data-rel="caption"></div></section>
    <section class="rl-panel"><h3>${icon('sliders')}Experiment controls</h3>
      <div class="rl-presets"><span>Photon preset</span><div>${['Capture', 'Critical', 'Skim', 'Scatter'].map((a) => '<button data-preset="' + a + '">' + a + '</button>').join('')}</div></div>
      ${range('impact', 'Photon impact parameter', 0.22, 2.5, 0.001)}${range('observer', 'Static observer radius', 2.02, 40, 0.01)}${range('mass', 'Black hole mass', 0, 10, 0.01)}
    </section></div>
  <div class="rl-side"><section class="rl-panel"><h3>${icon('activity')}Photon trajectory</h3>
    <dl>${fact('Outcome', 'outcome')}${fact('Closest approach', 'closest')}${fact('Total deflection', 'deflect')}${fact('Critical impact parameter', 'critical')}</dl></section>
    <section class="rl-panel"><h3>${icon('clock')}Static observer</h3>
    <dl>${fact('Proper time per distant second', 'clock')}${fact('Redshift to infinity', 'redshift')}${fact('Shadow angular radius', 'angle')}${fact('Horizon radius', 'horizon')}${fact('Photon sphere radius', 'sphere')}${fact('Innermost stable orbit', 'isco')}</dl></section>
    <details class="rl-panel"><summary>Model and units</summary><p>Each ray follows a null geodesic around an isolated, spherical black hole with zero spin and charge. The ray chart uses areal radius and azimuth. The observer hovers at fixed radius. The lensed sky traces directions on a synthetic distant star field through vacuum.</p><p>One gravitational radius, Rg, equals GM/c². The horizon lies at 2 Rg, the photon sphere at 3 Rg, and the innermost stable circular orbit for a massive particle at 6 Rg. The critical photon impact parameter, bcrit, is √27 Rg.</p></details>
  </div></div></div>`;
  const refs = Object.fromEntries(
    Array.from(host.querySelectorAll('[data-rel]'), (el) => [el.dataset.rel, el]),
  );
  const defaultState = { ratio: 1.04, r: 12, logMass: 1, view: 'paths' };
  let state = { ...defaultState };
  try {
    const s = JSON.parse(localStorage.getItem('sidereal.relativity.v1'));
    if (s && [s.ratio, s.r, s.logMass].every(Number.isFinite)) {
      state = {
        ratio: clamp(s.ratio, 0.22, 2.5),
        r: clamp(s.r, 2.02, 40),
        logMass: clamp(s.logMass, 0, 10),
        view: s.view === 'sky' ? 'sky' : 'paths',
      };
    }
  } catch (_) {}
  const levels = { Capture: 0.91, Critical: 1, Skim: 1.01, Scatter: 1.6 };
  refs.impact.value = state.ratio;
  refs.observer.value = state.r;
  refs.mass.value = state.logMass;
  let frame = 0,
    lastB = -1,
    lastLens = '',
    family,
    ray,
    lens,
    dead = false;
  const render = () => {
    frame = 0;
    if (dead) return;
    const b = state.ratio * CRITICAL_B,
      m = 10 ** state.logMass,
      o = stationaryObserver(state.r, m);
    if (lastB !== b) {
      lastB = b;
      ray = tracePhoton(b);
      family = [-2.25, -1.5, -0.72, 0.72, 1.5, 2.25]
        .filter((d) => b + d > 0.08)
        .map((d) => tracePhoton(b + d));
    }
    const asSky = state.view === 'sky',
      canvas = refs.canvas;
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      ratio = Math.min(2, window.devicePixelRatio || 1);
    if (w && h) {
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (asSky) {
        const k = [w, h, state.r].join('/');
        if (k !== lastLens) {
          lens = lensImage(w, h, state.r, o.shadow);
          lastLens = k;
        }
        ctx.drawImage(lens.canvas, 0, 0, w, h);
      } else rayChart(ctx, w, h, ray, family);
    }
    refs.paths.setAttribute('aria-pressed', String(!asSky));
    refs.sky.setAttribute('aria-pressed', String(asSky));
    refs.name.textContent = asSky ? 'Observer sky' : 'Photon trajectories';
    refs.caption.textContent = asSky
      ? 'Synthetic sky · Local angular projection · Camera faces the horizon'
      : 'Gold  ·  Selected photon     /     Dashed  ·  Photon sphere     /     Dotted  ·  Stable orbit limit';
    refs.impactValue.textContent = state.ratio.toFixed(3) + ' bcrit  ·  ' + b.toFixed(3) + ' Rg';
    refs.observerValue.textContent = state.r.toFixed(2) + ' Rg';
    refs.massValue.textContent = fmt(m) + ' M☉';
    refs.outcome.textContent = {
      capture: 'Captured',
      escape: 'Scattered',
      asymptotic: 'Critical orbit',
    }[ray.result];
    refs.closest.textContent = ray.closest.toFixed(3) + ' Rg';
    refs.deflect.textContent =
      ray.deflection === null ? 'No outgoing ray' : degrees(ray.deflection).toFixed(2) + '°';
    refs.critical.textContent = fmt(CRITICAL_B * o.rg) + ' km';
    refs.clock.textContent = o.clock.toFixed(4) + ' s';
    refs.redshift.textContent = 'z = ' + o.redshift.toFixed(4);
    refs.angle.textContent = degrees(o.shadow).toFixed(2) + '°';
    refs.horizon.textContent = fmt(o.horizonKm) + ' km';
    refs.sphere.textContent = fmt(o.photonKm) + ' km';
    refs.isco.textContent = fmt(o.iscoKm) + ' km';
    for (const el of host.querySelectorAll('[data-preset]'))
      el.setAttribute('aria-pressed', String(Math.abs(levels[el.dataset.preset] - state.ratio) < 1e-6));
    try {
      localStorage.setItem('sidereal.relativity.v1', JSON.stringify(state));
    } catch (_) {}
  };
  const draw = () => {
    if (!frame && !dead) frame = requestAnimationFrame(render);
  };
  refs.paths.onclick = () => {
    state.view = 'paths';
    draw();
  };
  refs.sky.onclick = () => {
    state.view = 'sky';
    draw();
  };
  refs.impact.oninput = () => {
    state.ratio = Number(refs.impact.value);
    state.view = 'paths';
    draw();
  };
  refs.observer.oninput = () => {
    state.r = Number(refs.observer.value);
    draw();
  };
  refs.mass.oninput = () => {
    state.logMass = Number(refs.mass.value);
    draw();
  };
  for (const el of host.querySelectorAll('[data-preset]'))
    el.onclick = () => {
      state.ratio = levels[el.dataset.preset];
      refs.impact.value = state.ratio;
      state.view = 'paths';
      draw();
    };
  const resize = new ResizeObserver(draw);
  resize.observe(refs.canvas);
  render();
  return {
    destroy() {
      dead = true;
      resize.disconnect();
      cancelAnimationFrame(frame);
      host.innerHTML = '';
    },
  };
}
