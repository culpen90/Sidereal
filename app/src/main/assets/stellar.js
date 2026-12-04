import { MAX_AGE, cluster, census, atAge, turnoffMass } from './stellar-model.js';

if (!document.querySelector('link[data-stellar-style]')) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.dataset.stellarStyle = '';
  css.href = new URL('./stellar.css', import.meta.url).href;
  document.head.append(css);
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ageText = (value) =>
  value < 1000 ? value.toFixed(value < 10 ? 1 : 0) + ' Myr' : (value / 1000).toFixed(2) + ' Gyr';
const numberText = (value) =>
  value === null
    ? '—'
    : value > 10000
      ? value.toExponential(2)
      : value < 0.01
        ? value.toPrecision(2)
        : Number(value.toPrecision(3)).toLocaleString('en-US');
const rgbScale = [
  [2500, [231, 129, 85]],
  [3600, [238, 158, 97]],
  [5000, [252, 205, 146]],
  [6200, [255, 238, 196]],
  [8200, [217, 232, 247]],
  [12500, [165, 205, 243]],
  [45000, [130, 168, 235]],
];
const palette = Array.from({ length: 101 }, (_, idx) => {
  const T = 2100 * (58000 / 2100) ** (idx / 100);
  let i = 1;
  while (i < rgbScale.length - 1 && T > rgbScale[i][0]) i++;
  const [lo, a] = rgbScale[i - 1],
    [hi, b] = rgbScale[i];
  const f = clamp(Math.log(T / lo) / Math.log(hi / lo), 0, 1);
  return 'rgb(' + a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',') + ')';
});
const colorIndex = (T) =>
  clamp(Math.round((Math.log(T / 2100) / Math.log(58000 / 2100)) * 100), 0, 100);
const logMaxAge = Math.log10(MAX_AGE);

function markerTrack(star) {
  const times = [0];
  const append = (start, end, n) => {
    for (let i = 1; i <= n; i++) times.push(start + ((end - start) * i) / n);
  };
  append(0, star.life, 24);
  let current = star.life;
  for (const duration of star.timescale) {
    append(current, current + duration, 18);
    current += duration;
  }
  for (let t = 1; t <= MAX_AGE; t *= 1.22) times.push(star.end + t);
  times.push(MAX_AGE);
  return times
    .filter((t) => t <= MAX_AGE)
    .sort((a, b) => a - b)
    .map((t) => atAge(star, t));
}
function nearest(stars, mass) {
  let best = stars[0];
  for (const s of stars) if (Math.abs(s.mass - mass) < Math.abs(best.mass - mass)) best = s;
  return best.id;
}
function plot(canvas, states, selected, track, showTrack) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return [];
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d'),
    left = w < 440 ? 45 : 57,
    right = w - 15,
    top = 22,
    bottom = h - 53;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const px = (t) => right - (Math.log(t / 2100) / Math.log(58000 / 2100)) * (right - left);
  const py = (l) => bottom - ((Math.log10(l) + 5.2) / 11.9) * (bottom - top);
  ctx.fillStyle = '#080e14';
  ctx.fillRect(0, 0, w, h);
  ctx.font = '10px monospace';
  ctx.strokeStyle = '#26323b';
  ctx.lineWidth = 0.65;
  ctx.fillStyle = '#8e9da7';
  for (const [ex, label] of [
    [-4, '10⁻⁴'],
    [-2, '10⁻²'],
    [0, '1'],
    [2, '10²'],
    [4, '10⁴'],
    [6, '10⁶'],
  ]) {
    const y = py(10 ** ex);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(label, left - 7, y + 3);
  }
  for (const [t, label] of [
    [40000, '40k'],
    [15000, '15k'],
    [6000, '6k'],
    [3000, '3k'],
  ]) {
    const x = px(t);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillText(label, x, bottom + 18);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#b1bdc3';
  ctx.font = '11px sans-serif';
  ctx.fillText('Luminosity (L☉)', left, 14);
  ctx.textAlign = 'center';
  ctx.fillText('Effective temperature (K)', (left + right) * 0.5, h - 10);
  const spectrum = ctx.createLinearGradient(left, 0, right, 0);
  for (let i = 0; i <= 10; i++) spectrum.addColorStop(i / 10, palette[100 - i * 10]);
  ctx.fillStyle = spectrum;
  ctx.fillRect(left, bottom + 2, right - left, 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  const points = [];
  ctx.globalAlpha = 0.57;
  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    if (!state.temperature) continue;
    const x = px(state.temperature),
      y = py(state.luminosity);
    if (x < left || x > right || y < top || y > bottom) continue;
    points.push([x, y, i]);
    ctx.fillStyle = palette[colorIndex(state.temperature)];
    const r = state.family === 'giant' ? 1.8 : state.family === 'remnant' ? 1.3 : 0.84;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  if (showTrack) {
    ctx.strokeStyle = '#97c9be';
    ctx.lineWidth = 1.45;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    let previous = null;
    for (const state of track) {
      if (!state.temperature) {
        previous = null;
        continue;
      }
      const x = px(state.temperature),
        y = py(state.luminosity);
      // Envelope loss and the helium flash are unresolved transitions in this simplified model.
      const discontinuity =
        !previous ||
        (state.family === 'remnant' && previous.family !== 'remnant') ||
        (state.stage === 'Core helium burning' && previous.stage !== state.stage);
      if (discontinuity) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      previous = state;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const active = states[selected];
  if (active.temperature) {
    const x = px(active.temperature),
      y = py(active.luminosity);
    ctx.strokeStyle = '#fff4c8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 6.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = palette[colorIndex(active.temperature)];
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return points;
}

export function mountStellar(host) {
  host.innerHTML = `<div class="hr-lab"><section class="hr-chart"><header><p>STELLAR POPULATION</p><h2>Hertzsprung–Russell diagram</h2></header>
    <canvas data-hr-plot aria-label="Cluster luminosity versus temperature. Tap a star to inspect its evolutionary track."></canvas>
    <div class="hr-clock"><label><span>Cluster age <output data-hr-age></output></span><input data-hr-scrub aria-label="Cluster age on a logarithmic time scale" type="range" min="0" max="1000" step="1"></label>
    <button data-hr-action="sweep" aria-label="Play age sweep">Play sweep</button></div>
    <div class="hr-census"><div><small>Main sequence</small><strong data-hr-count="sequence"></strong></div><div><small>Evolved stars</small><strong data-hr-count="giant"></strong></div><div><small>Remnants</small><strong data-hr-count="remnant"></strong></div></div></section>
    <section class="hr-inspect"><h3>Star inspector</h3><p class="hr-hint">Tap a star on the diagram or choose a birth mass.</p>
    <label class="hr-mass">Nearest birth mass <select data-hr-mass aria-label="Inspect a cluster star by birth mass"><option value="1">1 M☉</option><option value="3">3 M☉</option><option value="8">8 M☉</option><option value="20">20 M☉</option><option value="picked" hidden>Selected star</option></select></label>
    <div class="hr-star"><b data-hr-name></b><span data-hr-stage></span></div><dl data-hr-properties></dl>
    <label class="hr-track"><input data-hr-track type="checkbox" checked> Show selected evolutionary track</label>
    <div class="hr-break"></div><h3>Cluster census</h3><dl data-hr-summary></dl><button data-hr-action="resample">Sample a new cluster</button>
    <p class="hr-limits">6,144 coeval single stars sampled from a Kroupa mass function. Approximate solar-composition tracks use fixed remnant thresholds. Neutron stars and black holes appear in the census only.</p></section></div>`;
  const find = (s) => host.querySelector(s);
  const canvas = find('[data-hr-plot]'),
    scrub = find('[data-hr-scrub]'),
    output = find('[data-hr-age]'),
    mass = find('[data-hr-mass]'),
    trackBox = find('[data-hr-track]');
  const button = find('[data-hr-action="sweep"]'),
    properties = find('[data-hr-properties]'),
    summary = find('[data-hr-summary]');
  let seed = 83912,
    stars = cluster(seed),
    age = 650,
    selected = nearest(stars, 1),
    samples = markerTrack(stars[selected]),
    points = [];
  let takingTime = false,
    frame = 0,
    last = 0,
    previous = 0,
    dead = false,
    visible = true,
    data = null;
  const row = (name, value) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>';
  function refreshAge() {
    data = census(stars, age);
    scrub.value = Math.round((Math.log10(age) / logMaxAge) * 1000);
    output.textContent = ageText(age);
    for (const key of ['sequence', 'giant', 'remnant'])
      find('[data-hr-count="' + key + '"]').textContent = data.counts[key].toLocaleString('en-US');
    const turnoff = turnoffMass(age);
    summary.innerHTML =
      row('Turnoff mass', turnoff === null ? 'Above 80 M☉' : numberText(turnoff) + ' M☉') +
      row('White dwarfs', data.counts.white) +
      row('Neutron stars', data.counts.neutron) +
      row('Black holes', data.counts.black);
    refreshSelection();
  }
  function refreshSelection() {
    const star = stars[selected],
      state = data.states[selected];
    find('[data-hr-name]').textContent = 'Star ' + String(selected + 1).padStart(4, '0');
    find('[data-hr-stage]').textContent = state.stage;
    properties.innerHTML =
      row('Birth mass', numberText(star.mass) + ' M☉') +
      row('Current mass', numberText(state.currentMass) + ' M☉') +
      row(
        'Temperature',
        state.temperature ? Math.round(state.temperature).toLocaleString('en-US') + ' K' : '—',
      ) +
      row('Luminosity', state.luminosity ? numberText(state.luminosity) + ' L☉' : '—') +
      row('Main-sequence lifetime', ageText(star.life));
    points = plot(canvas, data.states, selected, samples, trackBox.checked);
  }
  function playState(value) {
    takingTime = value;
    previous = 0;
    button.textContent = value ? 'Pause' : 'Play sweep';
    button.setAttribute('aria-label', value ? 'Pause age sweep' : 'Play age sweep');
    if (value) queue();
  }
  function queue() {
    if (!dead && takingTime && visible && !document.hidden && !frame)
      frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    if (dead || !takingTime || !visible || document.hidden || !host.isConnected || !host.offsetWidth) {
      previous = 0;
      return;
    }
    if (now - last > 95) {
      const dt = previous ? Math.min((now - previous) / 1000, 0.25) : 0;
      age = Math.min(MAX_AGE, age * Math.exp(dt * 0.19));
      last = previous = now;
      refreshAge();
      if (age >= MAX_AGE) playState(false);
    }
    queue();
  }
  const change = (e) => {
    if (e.target === mass) {
      selected = nearest(stars, Number(mass.value));
      samples = markerTrack(stars[selected]);
      refreshSelection();
    }
    if (e.target === trackBox) refreshSelection();
  };
  const input = (e) => {
    if (e.target === scrub) {
      playState(false);
      age = 10 ** ((Number(scrub.value) / 1000) * logMaxAge);
      refreshAge();
    }
  };
  const click = (e) => {
    const action = e.target.closest('[data-hr-action]')?.dataset.hrAction;
    if (action === 'sweep') {
      if (age >= MAX_AGE - 0.001) {
        age = 1;
        refreshAge();
      }
      playState(!takingTime);
    }
    if (action === 'resample') {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const prior = stars[selected].mass;
      stars = cluster(seed);
      selected = nearest(stars, prior);
      samples = markerTrack(stars[selected]);
      refreshAge();
    }
    if (e.target === canvas) {
      const box = canvas.getBoundingClientRect();
      let closest = null,
        limit = 20;
      for (const point of points) {
        const d = Math.hypot(e.clientX - box.left - point[0], e.clientY - box.top - point[1]);
        if (d < limit) {
          limit = d;
          closest = point;
        }
      }
      if (closest) {
        selected = closest[2];
        samples = markerTrack(stars[selected]);
        mass.value = 'picked';
        refreshSelection();
      }
    }
  };
  const wake = () => {
    previous = 0;
    queue();
  };
  const resize =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (!dead && data) refreshSelection();
        })
      : null;
  resize?.observe(canvas);
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  intersection.observe(canvas);
  host.addEventListener('input', input);
  host.addEventListener('change', change);
  host.addEventListener('click', click);
  document.addEventListener('visibilitychange', wake);
  refreshAge();
  return {
    destroy() {
      dead = true;
      cancelAnimationFrame(frame);
      resize?.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', wake);
      host.removeEventListener('click', click);
      host.removeEventListener('change', change);
      host.removeEventListener('input', input);
      host.replaceChildren();
    },
  };
}
