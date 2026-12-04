import {
  solveTransfer,
  windowGrid,
  sourcesFor,
  futureState,
  orbitPoints,
  parkingBurn,
} from './transfer-model.js';
import { icon } from './icons.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fmt = (n, d = 1) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
const val = (n) => (Math.abs(n) < 0.001 ? Number(n.toPrecision(4)) : Number(n.toFixed(3)));
const DAY_LIMIT = 1e9;
const metric = (name, key) => `<div><dt>${name}</dt><dd data-tr="${key}">—</dd></div>`;

function context(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = Math.min(2, window.devicePixelRatio || 1);
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function drawMap(canvas, star, from, to, p, paths, fraction) {
  const view = context(canvas);
  if (!view) return;
  const { ctx, w, h } = view;
  const extent = Math.max(1e-12, ...paths.flat().map((r) => Math.hypot(r[0], r[1])));
  const scale = Math.min(w * 0.43, h * 0.41) / extent,
    cx = w * 0.5,
    cy = h * 0.48;
  const proj = (r) => [cx + scale * r[0], cy - scale * r[1]];
  const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(w, h) * 0.6);
  bg.addColorStop(0, '#18212b');
  bg.addColorStop(1, '#0a1017');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 104; i++) {
    const xx = Math.sin(i * 14.31) * 4322,
      yy = Math.cos(i * 91.27) * 1829;
    ctx.fillStyle = i % 7 === 0 ? '#61717b' : '#30404b';
    ctx.fillRect((xx - Math.floor(xx)) * w, (yy - Math.floor(yy)) * h, 1, 1);
  }
  ctx.strokeStyle = '#33424c';
  ctx.setLineDash([1, 5]);
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.stroke();
  ctx.setLineDash([]);
  function line(points, color, width, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    points.forEach((r, i) => {
      const z = proj(r);
      if (i) ctx.lineTo(...z);
      else ctx.moveTo(...z);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  line(paths[0], '#6d98aa', 1.2);
  line(paths[1], '#ba8d75', 1.2);
  if (p) line(paths[2], '#e7b879', 1.9, [6, 3]);
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 12);
  glow.addColorStop(0, '#f8ca80cc');
  glow.addColorStop(1, '#f8ca8000');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 12, cy - 12, 24, 24);
  ctx.beginPath();
  ctx.arc(cx, cy, 3.3, 0, 2 * Math.PI);
  ctx.fillStyle = '#fbd194';
  ctx.fill();
  function marker(pos, color, label, style) {
    const [x, y] = proj(pos);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    if (style === 'end') {
      ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    } else if (style === 'craft') {
      ctx.beginPath();
      ctx.moveTo(x, y - 5.2);
      ctx.lineTo(x + 5.2, y);
      ctx.lineTo(x, y + 5.2);
      ctx.lineTo(x - 5.2, y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#392c24';
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (label) {
      const right = x < w * 0.7;
      ctx.textAlign = right ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.font = '11px monospace';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#101821';
      ctx.strokeText(label, x + (right ? 8 : -8), y - 9);
      ctx.fillStyle = color;
      ctx.fillText(label, x + (right ? 8 : -8), y - 9);
    }
  }
  const day = p ? p.depart + fraction * p.travel : 0;
  marker(futureState(from, from.mu, day).r, '#a4cddd', from.name, 'planet');
  marker(futureState(to, to.mu, day).r, '#dfab88', to.name, 'planet');
  if (p) {
    marker(p.launch.r, '#e7bd88', '', 'end');
    marker(p.arrival.r, '#e7bd88', '', 'end');
    marker(futureState(p.craft, star.mu, p.travel * fraction).r, '#f7d39d', '', 'craft');
  }
  const au = 10 ** Math.floor(Math.log10(Math.max(1e-12, 58 / scale)));
  ctx.font = '10px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9ba9b1';
  ctx.strokeStyle = '#75828b';
  ctx.lineWidth = 1;
  ctx.fillText(fmt(au, 5) + ' AU', 16, h - 23);
  ctx.beginPath();
  ctx.moveTo(16, h - 18);
  ctx.lineTo(16, h - 15);
  ctx.lineTo(16 + au * scale, h - 15);
  ctx.lineTo(16 + au * scale, h - 18);
  ctx.stroke();
}

const ramp = [
  [167, 211, 177],
  [87, 158, 150],
  [49, 100, 115],
  [51, 65, 92],
  [44, 38, 59],
];
function windowColor(x) {
  const t = clamp(x, 0, 1) * (ramp.length - 1),
    i = Math.min(ramp.length - 2, Math.floor(t)),
    f = t - i;
  return 'rgb(' + ramp[i].map((a, j) => Math.round(a * (1 - f) + ramp[i + 1][j] * f)).join(',') + ')';
}
function drawWindows(canvas, grid, p) {
  const view = context(canvas);
  if (!view) return null;
  const { ctx, w, h } = view,
    l = 54,
    t = 17,
    r = 10,
    b = 39,
    iw = w - l - r,
    ih = h - t - b;
  const nx = grid.days.length,
    ny = grid.flights.length,
    cw = iw / nx,
    ch = ih / ny;
  const numbers = grid.cells
    .flat()
    .filter(Number.isFinite)
    .sort((a, z) => a - z);
  const low = numbers[0] ?? 0,
    high = numbers[Math.floor(0.9 * (numbers.length - 1))] ?? 1;
  ctx.fillStyle = '#0c131a';
  ctx.fillRect(0, 0, w, h);
  grid.cells.forEach((row, j) =>
    row.forEach((v, i) => {
      ctx.fillStyle =
        v === null
          ? '#16171b'
          : windowColor(Math.log1p((3 * (v - low)) / Math.max(1e-12, high - low)) / Math.log(4));
      ctx.fillRect(l + i * cw, t + (ny - 1 - j) * ch, Math.ceil(cw), Math.ceil(ch));
    }),
  );
  const near = (xs, x) =>
    xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0);
  if (
    p &&
    p.depart >= grid.days[0] &&
    p.depart <= grid.days.at(-1) * 1.001 &&
    p.travel >= grid.flights[0] * 0.999 &&
    p.travel <= grid.flights.at(-1) * 1.001
  ) {
    const i = near(grid.days, p.depart),
      j = near(grid.flights, p.travel),
      x = l + i * cw,
      y = t + (ny - 1 - j) * ch;
    ctx.strokeStyle = '#10141a';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 0.6, y + 0.6, cw - 1.2, ch - 1.2);
    ctx.strokeStyle = '#f6e0bd';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x + 0.6, y + 0.6, cw - 1.2, ch - 1.2);
  }
  ctx.fillStyle = '#b1bec4';
  ctx.font = '10px monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(fmt(grid.flights[ny - 1], 0), l - 6, t + 4);
  ctx.fillText(fmt(grid.flights[0], 0), l - 6, t + ih - 3);
  ctx.save();
  ctx.translate(10, t + ih * 0.52);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('TRIP DAYS', 0, 0);
  ctx.restore();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('0', l, t + ih + 5);
  ctx.textAlign = 'right';
  ctx.fillText(fmt(grid.days[nx - 1], 0), l + iw, t + ih + 5);
  ctx.textAlign = 'center';
  ctx.fillText('DEPARTURE IN DAYS', l + iw / 2, h - 17);
  return { l, t, iw, ih, low, high };
}

export function mountTransfers(host, { sim } = {}) {
  if (!document.querySelector('[data-transfer-css]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./transfer.css', import.meta.url).href;
    css.dataset.transferCss = '';
    document.head.appendChild(css);
  }
  host.innerHTML = `<div class="tr">
    <div class="tr-heading"><div class="eyebrow"><span class="signal-line"></span> ORBITAL NAVIGATION</div><h1>Transfer planner</h1><p data-tr="source"></p></div>
    <div class="tr-wrap"><div class="tr-left">
    <section class="tr-map"><header><div class="eyebrow amber">INTERPLANETARY COAST</div><h2 data-tr="route"></h2></header>
      <canvas data-tr="map" aria-label="Transfer path and moving planets in the reference plane"></canvas>
      <div class="tr-key"><span>◇ Spacecraft</span><span>□ Encounter</span><span>Top-down projection</span></div>
      <div class="tr-transport"><button data-tr="play" aria-label="Replay transfer"></button>
        <label><span>Flight replay <b data-tr="progress"></b></span><input type="range" data-tr="scrub" aria-label="Transfer progress" min="0" max="1000" step="1" value="0"></label></div>
    </section>
    <section class="tr-panel"><div class="tr-panel-top"><h3>${icon('orbits')}Departure windows</h3><button data-tr="best">Best sampled window</button></div>
      <canvas data-tr="windows" aria-label="Transfer cost by departure and flight time. Tap a cell to select that window"></canvas>
      <div class="tr-scale"><b data-tr="low"></b><i></i><b data-tr="high"></b><span>Σ v∞</span></div></section></div>
    <div class="tr-right"><section class="tr-panel"><h3>${icon('sliders')}Trajectory inputs</h3>
      <div class="tr-fields"><label data-tr="starLabel">Primary star<select data-tr="star"></select></label>
        <label>Origin<select data-tr="from"></select></label><label>Destination<select data-tr="to"></select></label>
        <label>Days to departure<input type="number" inputmode="decimal" min="0" step="any" data-tr="depart"></label>
        <label>Trip duration <small>days</small><input type="number" inputmode="decimal" min="0.000001" step="any" data-tr="travel"></label></div>
      <p class="tr-warning" data-tr="error" role="status"></p>
    </section>
    <section class="tr-panel"><h3>${icon('activity')}Encounter velocities</h3><dl>${metric('Departure hyperbolic excess', 'depV')}${metric('Arrival hyperbolic excess', 'arrV')}${metric('Launch characteristic energy', 'energy')}${metric('Star-relative departure speed', 'dSpeed')}${metric('Star-relative arrival speed', 'aSpeed')}${metric('Arrival after epoch', 'epoch')}</dl></section>
    <details class="tr-panel tr-parking"><summary>Parking orbit burns</summary><div class="tr-fields">
      <label>Departure altitude <small>km</small><input type="number" min="0" step="any" data-tr="parkFrom" aria-label="Departure parking altitude"></label>
      <label>Arrival altitude <small>km</small><input type="number" min="0" step="any" data-tr="parkTo" aria-label="Arrival parking altitude"></label></div>
      <dl>${metric('Departure injection', 'injection')}${metric('Arrival circularization', 'capture')}${metric('Total impulsive Δv', 'budget')}</dl>
      <p>Assumes tangential burns from and into circular parking orbits at encounter periapsis. Altitudes are measured above each body’s mean radius.</p></details>
    <details class="tr-panel tr-model"><summary>Trajectory model</summary><p>Each planet follows its osculating two-body orbit from the displayed snapshot. The spacecraft follows a prograde, zero-revolution Lambert arc around the same star. Encounter excess speed is relative to the planet before local capture or after local escape.</p><p>The window chart ranks the sum of both excess speeds across sampled launch times and durations. Gravity assists, atmospheric drag, powered flight and other bodies’ perturbations are outside this model.</p></details>
    </div></div></div>`;
  const ref = Object.fromEntries(
    Array.from(host.querySelectorAll('[data-tr]'), (el) => [el.dataset.tr, el]),
  );
  const sources = sourcesFor(sim);
  for (const s of sources) ref.star.add(new Option(s.name, s.id));
  ref.starLabel.hidden = sources.length < 2;
  let star,
    from,
    to,
    grid,
    plan,
    paths,
    hitBox,
    frac = 0,
    playing = false,
    frame = 0,
    last = 0,
    destroyed = false;
  function draw() {
    if (!paths) return;
    drawMap(ref.map, star, from, to, plan, paths, frac);
    ref.progress.textContent = plan ? fmt(plan.travel * frac) + ' / ' + fmt(plan.travel) + ' d' : '—';
    ref.scrub.value = Math.round(frac * 1000);
    ref.play.innerHTML = icon(playing ? 'pause' : 'play');
    ref.play.setAttribute('aria-label', playing ? 'Pause transfer replay' : 'Replay transfer');
  }
  function heat() {
    hitBox = drawWindows(ref.windows, grid, plan);
    if (hitBox) {
      ref.low.textContent = fmt(hitBox.low) + ' km/s';
      ref.high.textContent = fmt(hitBox.high) + '+ km/s';
    }
  }
  function animate(t) {
    frame = 0;
    if (destroyed || !playing) return;
    if (last && !document.hidden) frac = Math.min(1, frac + Math.min(0.15, (t - last) / 1000) / 12);
    last = t;
    if (frac >= 1) playing = false;
    draw();
    if (playing) frame = requestAnimationFrame(animate);
  }
  function stop() {
    playing = false;
    last = 0;
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function parking() {
    let dp = null,
      ar = null;
    if (plan) {
      try {
        dp = parkingBurn(
          plan.departureExcess,
          from.bodyMuKm,
          from.radiusKm,
          ref.parkFrom.valueAsNumber,
        );
      } catch (_) {}
      try {
        ar = parkingBurn(plan.arrivalExcess, to.bodyMuKm, to.radiusKm, ref.parkTo.valueAsNumber);
      } catch (_) {}
    }
    const label = (v) => (v === null ? '—' : fmt(v, 2) + ' km/s');
    ref.injection.textContent = label(dp);
    ref.capture.textContent = label(ar);
    ref.budget.textContent = label(dp !== null && ar !== null ? dp + ar : null);
  }
  function calculate() {
    stop();
    frac = 0;
    plan = null;
    ref.error.textContent = '';
    const d = ref.depart.valueAsNumber,
      t = ref.travel.valueAsNumber;
    try {
      if (!(d >= 0 && t > 0 && d <= DAY_LIMIT && t <= DAY_LIMIT))
        throw new RangeError('Enter a valid departure offset and trip duration.');
      plan = solveTransfer(star, from, to, d, t);
    } catch (e) {
      ref.error.textContent = e.message;
    }
    paths = [orbitPoints(from.orbit), orbitPoints(to.orbit)];
    if (plan) {
      paths.push(
        Array.from(
          { length: 151 },
          (_, i) => futureState(plan.craft, star.mu, (plan.travel * i) / 150).r,
        ),
      );
    }
    const speed = (n) => fmt(n, 2) + ' km/s';
    ref.depV.textContent = plan ? speed(plan.departureExcess) : '—';
    ref.arrV.textContent = plan ? speed(plan.arrivalExcess) : '—';
    ref.energy.textContent = plan ? fmt(plan.c3, 2) + ' km²/s²' : '—';
    ref.dSpeed.textContent = plan ? speed(plan.departureSpeed) : '—';
    ref.aSpeed.textContent = plan ? speed(plan.arrivalSpeed) : '—';
    ref.epoch.textContent = plan ? fmt(d + t) + ' d' : '—';
    ref.scrub.disabled = ref.play.disabled = !plan;
    parking();
    draw();
    heat();
  }
  function choose(d, t) {
    ref.depart.value = val(d);
    ref.travel.value = val(t);
    calculate();
  }
  function destinations(prefer) {
    from = star.planets.find((p) => p.id === ref.from.value);
    ref.to.replaceChildren();
    for (const p of star.planets.filter((p) => p !== from)) ref.to.add(new Option(p.name, p.id));
    if (prefer && Array.from(ref.to.options).some((o) => o.value === prefer)) ref.to.value = prefer;
  }
  function route() {
    to = star.planets.find((p) => p.id === ref.to.value);
    ref.route.textContent = from.name + ' to ' + to.name;
    const parkingAltitude = (p) => Math.max(120, Math.round(p.radiusKm * 0.032));
    ref.parkFrom.value = parkingAltitude(from);
    ref.parkTo.value = parkingAltitude(to);
    grid = windowGrid(star, from, to);
    ref.best.disabled = !grid.best;
    if (grid.best) choose(grid.best.depart, grid.best.travel);
    else choose(0, grid.flights[Math.floor(grid.flights.length / 2)]);
  }
  function source() {
    star = sources.find((s) => s.id === ref.star.value);
    ref.source.textContent = star.reference
      ? 'Solar System reference · The active system has fewer than two eligible planets around one star.'
      : star.name + ' system · Snapshot at simulation day ' + fmt(star.epoch, 2);
    ref.from.replaceChildren();
    for (const p of star.planets) ref.from.add(new Option(p.name, p.id));
    if (star.planets.some((p) => p.id === 'earth')) ref.from.value = 'earth';
    destinations('mars');
    route();
  }
  ref.star.onchange = source;
  ref.from.onchange = () => {
    destinations(ref.to.value);
    route();
  };
  ref.to.onchange = route;
  ref.parkFrom.oninput = ref.parkTo.oninput = parking;
  ref.depart.oninput = ref.travel.oninput = calculate;
  ref.best.onclick = () => choose(grid.best.depart, grid.best.travel);
  ref.windows.onclick = (e) => {
    if (!hitBox) return;
    const rect = ref.windows.getBoundingClientRect(),
      x = (e.clientX - rect.left - hitBox.l) / hitBox.iw,
      y = (e.clientY - rect.top - hitBox.t) / hitBox.ih;
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return;
    const i = Math.floor(x * grid.days.length),
      j = grid.flights.length - 1 - Math.floor(y * grid.flights.length);
    choose(grid.days[i], grid.flights[j]);
  };
  ref.play.onclick = () => {
    if (playing) {
      stop();
      draw();
      return;
    }
    if (frac >= 1) frac = 0;
    playing = true;
    last = 0;
    frame = requestAnimationFrame(animate);
    draw();
  };
  ref.scrub.oninput = () => {
    stop();
    frac = Number(ref.scrub.value) / 1000;
    draw();
  };
  const freeze = () => {
    stop();
    draw();
  };
  const visibility = () => {
    if (document.hidden) freeze();
  };
  const resize = new ResizeObserver(() => {
    if (!destroyed && grid) {
      draw();
      heat();
    }
  });
  resize.observe(ref.map);
  resize.observe(ref.windows);
  window.addEventListener('sidereal-suspend', freeze);
  document.addEventListener('visibilitychange', visibility);
  source();
  return {
    destroy() {
      destroyed = true;
      stop();
      resize.disconnect();
      window.removeEventListener('sidereal-suspend', freeze);
      document.removeEventListener('visibilitychange', visibility);
      host.innerHTML = '';
    },
  };
}
