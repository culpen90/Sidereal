import { Cosmology, COSMOLOGIES, MAX_REDSHIFT } from './cosmology-math.js';

const STORE = 'sidereal.cosmology.v1';
const sliderToZ = (level) => Math.expm1((Number(level) * Math.log1p(MAX_REDSHIFT)) / 10000);
const zToSlider = (z) => (Math.log1p(z) * 10000) / Math.log1p(MAX_REDSHIFT);
const decimal = (x, digits = 3) => x.toLocaleString('en-US', { maximumFractionDigits: digits });
const cleanZ = (z) => Number(z.toPrecision(6));
const ageText = (age) =>
  age > 0 && age < 0.001
    ? decimal(age * 1e6, 2) + ' kyr'
    : age > 0 && age < 0.1
      ? decimal(age * 1000, 2) + ' Myr'
      : decimal(age, 3) + ' Gyr';
const distText = (mpc) => (mpc >= 1000 ? decimal(mpc / 1000, 3) + ' Gpc' : decimal(mpc, 3) + ' Mpc');

const FIELDS = [
  ['H0', 'Hubble constant H₀', 'km/s/Mpc', 10, 200],
  ['matter', 'Matter Ωₘ', 'density fraction', 0, 3],
  ['radiation', 'Radiation Ωᵣ', 'density fraction', 0, 3],
  ['lambda', 'Dark energy ΩΛ', 'density fraction', 0, 3],
];
const DISTANCES = [
  ['comovingMpc', 'Comoving distance', 'Radial separation today'],
  ['properAtEmissionMpc', 'Proper distance', 'Radial separation at emission'],
  ['angularDiameterMpc', 'Angular diameter distance', 'Converts angular size to physical size'],
  ['luminosityMpc', 'Luminosity distance', 'Converts measured flux to luminosity'],
];
const EPOCHS = [
  [0, 'Today'],
  [2, 'z = 2'],
  [10, 'z = 10'],
  [1090, 'z = 1090'],
];

function initialState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved) {
      const model = new Cosmology(saved.parameters);
      model.at(saved.z);
      return { model, z: saved.z, plot: saved.plot === 'light' ? 'light' : 'expansion' };
    }
  } catch {
    /* A missing or incomplete preference restores the standard model. */
  }
  return { model: new Cosmology(), z: 2, plot: 'expansion' };
}

function parameterSet(model) {
  return Object.fromEntries(FIELDS.map(([key]) => [key, model[key]]));
}

function presetId(model) {
  return (
    COSMOLOGIES.find((preset) => FIELDS.every(([key]) => model[key] === preset[key]))?.id || 'custom'
  );
}

function template() {
  const fields = FIELDS.map(
    ([key, label, unit, min, max]) =>
      '<label><span>' +
      label +
      '</span><input data-param="' +
      key +
      '" type="number" inputmode="decimal" min="' +
      min +
      '" max="' +
      max +
      '" step="any" required><small>' +
      unit +
      '</small></label>',
  ).join('');
  const presets = COSMOLOGIES.map((p) => '<option value="' + p.id + '">' + p.name + '</option>').join(
    '',
  );
  const rows = DISTANCES.map(
    ([key, name, info]) =>
      '<div><span><b>' +
      name +
      '</b><small>' +
      info +
      '</small></span><output data-result="' +
      key +
      '"></output></div>',
  ).join('');
  return `<section class="cosmology" aria-label="Cosmology workbench">
    <div class="cz-layout"><article class="cz-chart">
      <div class="cz-chart-header">
        <div><div class="cz-kicker">Cosmic history</div><h2 data-chart-title>Expansion history</h2></div>
        <div class="cz-toggle" aria-label="Cosmological chart">
          <button data-plot="expansion">Expansion</button><button data-plot="light">Light path</button>
        </div>
      </div>
      <p class="cz-caption" data-chart-caption></p>
      <canvas class="cz-canvas" role="img" aria-label="Scale factor over cosmic time"></canvas>
      <div class="cz-epoch-readout">
        <div><span>Age at emission</span><strong data-result="emissionAgeGyr"></strong></div>
        <div><span>Lookback time</span><strong data-result="lookbackGyr"></strong></div>
        <div><span>Scale factor</span><strong data-result="a"></strong></div>
      </div>
      <div class="cz-redshift">
        <label class="cz-redshift-head">Redshift <span>z <input data-z type="number" inputmode="decimal" step="any" min="0" max="10000" required aria-label="Source redshift"></span></label>
        <input type="range" min="0" max="10000" step="1" data-slider aria-label="Scrub source redshift">
        <div class="cz-play-row"><div class="cz-presets">${EPOCHS.map(
          ([z, label]) => '<button data-epoch="' + z + '">' + label + '</button>',
        ).join('')}</div>
          <button class="cz-play" data-play aria-pressed="false">▶ Play</button></div>
        <p class="cz-error" data-z-error role="alert"></p>
      </div>
    </article>
    <aside class="cz-side">
      <article class="cz-panel"><h3>Expansion model</h3>
        <label class="cz-select-label">Cosmology <select data-preset>${presets}<option value="custom">Custom model</option></select></label>
        <dl class="cz-model-readings"><div><dt>Age today</dt><dd data-result="ageNowGyr"></dd></div>
          <div><dt>Spatial geometry</dt><dd data-result="geometry"></dd></div>
          <div><dt>H at emission</dt><dd data-result="hubble"></dd></div></dl>
        <details data-edit><summary>Model parameters</summary><div class="cz-fields">${fields}</div>
          <p class="cz-curvature" data-curvature></p>
          <p class="cz-error" data-error role="alert"></p></details>
      </article>
      <article class="cz-panel"><h3>Distance measures</h3><div class="cz-distances">${rows}</div>
        <p class="cz-error" data-antipode></p></article>
    </aside></div></section>`;
}

function drawChart(canvas, history, event, mode) {
  const box = canvas.getBoundingClientRect();
  if (box.width < 90 || box.height < 80) return null;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const w = box.width,
    h = box.height;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  const left = 42,
    right = w - 15,
    top = 13,
    bottom = h - 40;
  const light = mode === 'light';
  const getY = light ? (p) => p.photonMpc / 1000 : (p) => p.a;
  const peak = light ? Math.max(...history.map(getY)) * 1.12 : 1;
  const yMax = light ? Math.ceil(peak * 4) / 4 : 1;
  const x = (v) => left + (v / event.ageNowGyr) * (right - left);
  const y = (v) => bottom - (v / yMax) * (bottom - top);
  c.font = '10px monospace';
  c.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4,
      gy = y(yMax * frac),
      gx = x(event.ageNowGyr * frac);
    c.strokeStyle = '#26323b';
    c.beginPath();
    c.moveTo(left, gy);
    c.lineTo(right, gy);
    c.moveTo(gx, top);
    c.lineTo(gx, bottom);
    c.stroke();
    c.fillStyle = '#98a4ab';
    c.textAlign = 'right';
    c.fillText(decimal(yMax * frac, 2), left - 7, gy + 3);
    c.textAlign = 'center';
    c.fillText(decimal(frac * event.ageNowGyr, 1), gx, bottom + 15);
  }
  c.fillStyle = '#a5afb3';
  c.fillText('Cosmic age (Gyr)', (left + right) / 2, h - 5);
  const shade = c.createLinearGradient(0, top, 0, bottom);
  shade.addColorStop(0, light ? '#93c5ad48' : '#edbf833d');
  shade.addColorStop(1, '#10171e10');
  const line = () => {
    c.beginPath();
    history.forEach((point, i) => {
      const px = x(point.ageGyr),
        py = y(getY(point));
      if (i) c.lineTo(px, py);
      else c.moveTo(px, py);
    });
  };
  line();
  c.lineTo(right, bottom);
  c.lineTo(left, bottom);
  c.closePath();
  c.fillStyle = shade;
  c.fill();
  line();
  c.lineWidth = 2;
  c.strokeStyle = light ? '#93c5ad' : '#edbf83';
  c.stroke();
  const markX = x(event.emissionAgeGyr),
    markY = y(light ? event.properAtEmissionMpc / 1000 : event.a);
  c.beginPath();
  c.setLineDash([3, 4]);
  c.lineWidth = 1;
  c.strokeStyle = '#9fa6a6';
  c.moveTo(markX, bottom);
  c.lineTo(markX, markY);
  c.stroke();
  c.setLineDash([]);
  c.beginPath();
  c.arc(markX, markY, 8, 0, Math.PI * 2);
  c.fillStyle = '#f4efce21';
  c.fill();
  c.beginPath();
  c.arc(markX, markY, 3.6, 0, Math.PI * 2);
  c.fillStyle = '#faf3d5';
  c.fill();
  return { left, right };
}

export function mountCosmology(host) {
  if (!document.querySelector('[data-cosmology-css]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./cosmology.css', import.meta.url).href;
    css.dataset.cosmologyCss = '';
    document.head.appendChild(css);
  }
  host.innerHTML = template();
  const q = (selector) => host.querySelector(selector);
  const canvas = q('canvas'),
    slider = q('[data-slider]'),
    zInput = q('[data-z]');
  const presetSelect = q('[data-preset]'),
    play = q('[data-play]');
  const fieldInputs = FIELDS.map(([key]) => [key, q('[data-param="' + key + '"]')]);
  const outputs = Object.fromEntries(
    [...host.querySelectorAll('[data-result]')].map((el) => [el.dataset.result, el]),
  );
  let { model, z, plot } = initialState();
  let history = model.history(),
    event = model.at(z),
    chartBounds;
  let playing = false,
    frame = 0,
    renderFrame = 0,
    last = 0,
    destroyed = false;
  let dragging = false;

  function persist() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ parameters: parameterSet(model), z, plot }));
    } catch {
      /* Storage can be unavailable. */
    }
  }
  function queueChart() {
    if (renderFrame || destroyed) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      if (!destroyed) chartBounds = drawChart(canvas, history, event, plot);
    });
  }
  function update() {
    event = model.at(z);
    for (const key of ['ageNowGyr', 'emissionAgeGyr', 'lookbackGyr'])
      outputs[key].textContent = ageText(event[key]);
    for (const [key] of DISTANCES) outputs[key].textContent = distText(event[key]);
    outputs.a.textContent = event.a < 0.001 ? event.a.toPrecision(3) : decimal(event.a, 4);
    outputs.hubble.textContent = decimal(event.hubble, 1) + ' km/s/Mpc';
    outputs.geometry.textContent =
      model.curvature === 0 ? 'Flat' : model.curvature > 0 ? 'Open' : 'Closed';
    q('[data-curvature]').textContent = 'Derived curvature density Ωₖ = ' + decimal(model.curvature, 6);
    q('[data-antipode]').textContent = event.pastAntipode
      ? 'This light path passes the antipode of a closed universe.'
      : '';
    slider.value = String(Math.round(zToSlider(z)));
    slider.setAttribute('aria-valuetext', 'Redshift ' + cleanZ(z));
    if (document.activeElement !== zInput || playing) zInput.value = String(cleanZ(z));
    for (const el of host.querySelectorAll('[data-epoch]'))
      el.setAttribute('aria-pressed', String(Number(el.dataset.epoch) === z));
    queueChart();
  }
  function fillFields() {
    presetSelect.value = presetId(model);
    for (const [key, input] of fieldInputs) input.value = String(model[key]);
  }
  function updatePlot() {
    const light = plot === 'light';
    q('[data-chart-title]').textContent = light ? 'A photon’s journey' : 'Expansion history';
    const caption = light
      ? 'Proper distance from us (Gpc) along a light ray arriving today.'
      : 'Scale factor relative to today. The marker shows when the source emitted its light.';
    q('[data-chart-caption]').textContent = caption;
    canvas.setAttribute(
      'aria-label',
      (light ? 'Photon distance' : 'Scale factor') + ' versus cosmic age. Drag to choose an epoch.',
    );
    for (const el of host.querySelectorAll('[data-plot]'))
      el.setAttribute('aria-pressed', String(el.dataset.plot === plot));
    queueChart();
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    play.textContent = '▶ Play';
    play.setAttribute('aria-pressed', 'false');
  }
  function advance(now) {
    if (!playing || destroyed) return;
    if (!last || now - last >= 60) {
      const dt = last ? Math.min(0.3, (now - last) / 1000) : 0;
      last = now;
      z = Math.max(0, Math.expm1(Math.log1p(z) - (dt * Math.log1p(MAX_REDSHIFT)) / 28));
      update();
      if (z === 0) {
        stop();
        persist();
        return;
      }
    }
    frame = requestAnimationFrame(advance);
  }
  function selectZ(value) {
    stop();
    if (!Number.isFinite(value) || value < 0 || value > MAX_REDSHIFT) {
      q('[data-z-error]').textContent = 'Enter a redshift from 0 to 10,000.';
      return;
    }
    q('[data-z-error]').textContent = '';
    z = value;
    update();
  }
  function click(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-plot')) {
      plot = b.dataset.plot;
      updatePlot();
      persist();
    }
    if (b.hasAttribute('data-epoch')) {
      selectZ(Number(b.dataset.epoch));
      zInput.value = String(z);
      persist();
    }
    if (b === play) {
      if (playing) {
        stop();
        persist();
        return;
      }
      if (z === 0) z = 1090;
      q('[data-z-error]').textContent = '';
      playing = true;
      play.textContent = 'Ⅱ Pause';
      play.setAttribute('aria-pressed', 'true');
      frame = requestAnimationFrame(advance);
    }
  }
  function input(e) {
    if (e.target === slider) {
      selectZ(cleanZ(sliderToZ(slider.value)));
      zInput.value = String(z);
    }
    if (e.target === zInput) selectZ(zInput.valueAsNumber);
    if (e.target.hasAttribute('data-param')) {
      stop();
      try {
        model = new Cosmology(
          Object.fromEntries(fieldInputs.map(([key, el]) => [key, el.valueAsNumber])),
        );
        history = model.history();
        presetSelect.value = presetId(model);
        q('[data-error]').textContent = '';
        update();
      } catch (error) {
        q('[data-error]').textContent = error.message + ' The chart retains the last valid model.';
      }
    }
  }
  function change(e) {
    if (e.target === presetSelect) {
      const chosen = COSMOLOGIES.find((p) => p.id === presetSelect.value);
      if (!chosen) {
        q('[data-edit]').open = true;
        return;
      }
      stop();
      model = new Cosmology(chosen);
      history = model.history();
      fillFields();
      q('[data-error]').textContent = '';
      update();
    }
    persist();
  }
  function scrub(e) {
    if (!dragging || !chartBounds) return;
    const localX = e.clientX - canvas.getBoundingClientRect().left;
    const fraction = Math.min(
      1,
      Math.max(0, (localX - chartBounds.left) / (chartBounds.right - chartBounds.left)),
    );
    const t = model.ageGyr * fraction;
    let upper = history.findIndex((p) => p.ageGyr >= t);
    if (upper < 0) upper = history.length - 1;
    const hi = history[upper],
      lo = history[Math.max(0, upper - 1)];
    const mix = hi === lo ? 0 : (t - lo.ageGyr) / (hi.ageGyr - lo.ageGyr);
    const a = lo.a + (hi.a - lo.a) * mix;
    selectZ(Math.min(MAX_REDSHIFT, Math.max(0, 1 / a - 1)));
    zInput.value = String(cleanZ(z));
  }
  function pointerDown(e) {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    scrub(e);
  }
  function pointerUp() {
    dragging = false;
    persist();
  }
  function hidden() {
    if (document.hidden) {
      stop();
      persist();
    }
  }
  function suspend() {
    stop();
    persist();
  }

  host.addEventListener('click', click);
  host.addEventListener('input', input);
  host.addEventListener('change', change);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', scrub);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', pointerUp);
  window.addEventListener('sidereal-suspend', suspend);
  document.addEventListener('visibilitychange', hidden);
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(queueChart) : null;
  observer?.observe(canvas);
  window.addEventListener('resize', queueChart);
  fillFields();
  updatePlot();
  update();
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      persist();
      cancelAnimationFrame(renderFrame);
      observer?.disconnect();
      host.removeEventListener('click', click);
      host.removeEventListener('input', input);
      host.removeEventListener('change', change);
      window.removeEventListener('resize', queueChart);
      window.removeEventListener('sidereal-suspend', suspend);
      document.removeEventListener('visibilitychange', hidden);
      host.replaceChildren();
    },
  };
}
