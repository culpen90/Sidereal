import { GalaxyEncounter, DEFAULT_ENCOUNTER } from './galaxies-model.js';
import { EncounterView } from './galaxies-view.js';

if (!document.querySelector('link[data-galaxy-style]')) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.dataset.galaxyStyle = '';
  css.href = new URL('./galaxies.css', import.meta.url).href;
  document.head.append(css);
}
const playPath = '<path d="m8 5 11 7-11 7z" fill="currentColor"/>';
const pausePath = '<path d="M7.5 5v14m9-14v14" stroke="currentColor" stroke-width="3"/>';
function icon(path) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24">' + path + '</svg>';
}
const buttons = {
  minus: icon('<path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  plus: icon('<path d="M5 12h14m-7-7v14" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  reset: icon(
    '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  ),
};
function slider(key, title, min, max, step) {
  return (
    '<label class="gal-control"><span>' +
    title +
    '<output data-value="' +
    key +
    '"></output></span><input data-param="' +
    key +
    '" type="range" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    DEFAULT_ENCOUNTER[key] +
    '"></label>'
  );
}
const presets = {
  massRatio: (x) => x.toFixed(2) + ' : 1',
  passage: (x) => x.toFixed(0) + ' kpc',
  halo: (x) => x.toFixed(1) + '×',
};

export function mountGalaxies(host) {
  host.innerHTML = `<div class="gal-lab">
        <section class="gal-visual"><header><div><p class="gal-kicker">INTERACTING SYSTEMS</p><h2>Galaxy encounter</h2></div><span class="gal-live" data-clock>0 Myr</span></header>
        <div class="gal-screen"><canvas class="gal-field" aria-hidden="true"></canvas><canvas class="gal-overlay" aria-label="Three-dimensional galaxy encounter. Drag to orbit and pinch to zoom."></canvas></div>
        <div class="gal-transport"><button data-gal="play" class="gal-play" aria-label="Pause encounter"></button>
        <label>Rate <select data-gal="rate" aria-label="Encounter time rate"><option value="1">1 Myr/s</option><option value="5" selected>5 Myr/s</option><option value="15">15 Myr/s</option><option value="40">40 Myr/s</option></select></label>
        <span class="gal-spacer"></span><button data-gal="out" aria-label="Zoom out">${buttons.minus}</button><button data-gal="in" aria-label="Zoom in">${buttons.plus}</button><button data-gal="camera" aria-label="Reset galaxy camera">${buttons.reset}</button></div>
        <div class="gal-metrics"><div><span>Core separation</span><strong data-separation></strong></div><div><span>Relative speed</span><strong data-speed></strong></div><div><span>Closest recorded</span><strong data-closest></strong></div></div></section>
        <section class="gal-config"><h3>Encounter controls</h3>
        <label class="gal-geometry">Disk orientation<select data-param="geometry"><option value="prograde">Prograde</option><option value="retrograde">Retrograde</option><option value="polar">Polar</option></select></label>
        ${slider('massRatio', 'Companion mass', 0.2, 1.5, 0.01)}${slider('passage', 'Pericenter', 0, 24, 1)}${slider('halo', 'Dark halo mass', 0, 2, 0.1)}
        <label class="gal-paths"><input type="checkbox" data-paths> Show core tracks</label>
        <button class="gal-restart" data-gal="restart">${buttons.reset}<span>Restart encounter</span></button>
        <p class="gal-assumption"><b data-count></b> massless stellar tracers orbit two moving, softened stellar cores with spherical Hernquist dark halos. Changing the initial conditions restarts the encounter.</p></section>
    </div>`;
  const find = (selector) => host.querySelector(selector);
  const view = new EncounterView(find('.gal-field'), find('.gal-overlay'));
  const params = { ...DEFAULT_ENCOUNTER };
  const count = view.renderer ? 12000 : 6000;
  let model,
    paths,
    playing = true,
    rate = 5,
    previous = 0,
    lastMetric = 0,
    lastPath = 0,
    frame = 0,
    lastPaint = 0,
    visible = true,
    dead = false;
  const clock = find('[data-clock]'),
    separation = find('[data-separation]'),
    speed = find('[data-speed]'),
    closest = find('[data-closest]');
  const playButton = find('[data-gal="play"]'),
    pathControl = find('[data-paths]');
  find('[data-count]').textContent = count.toLocaleString('en-US');
  function updatePlay() {
    playButton.innerHTML = icon(playing ? pausePath : playPath);
    playButton.setAttribute('aria-label', playing ? 'Pause encounter' : 'Resume encounter');
  }
  function diagnostics() {
    const m = model.metrics();
    clock.textContent = model.time.toFixed(1) + ' Myr';
    separation.textContent = m.distance.toFixed(1) + ' kpc';
    speed.textContent = Math.round(m.speed) + ' km/s';
    closest.textContent = m.minimum.toFixed(1) + ' kpc';
  }
  function restart() {
    model = new GalaxyEncounter(params, count);
    paths = model.cores.map((c) => [[...c.pos]]);
    lastPath = 0;
    previous = 0;
    lastMetric = 0;
    view.dirty = true;
    playing = true;
    updatePlay();
    diagnostics();
    queue();
  }
  function tick(now) {
    frame = 0;
    if (dead || !visible || document.hidden || !host.isConnected || !host.offsetWidth) {
      previous = 0;
      return;
    }
    // Wall time spent in another app or tab never advances the pass.
    const delta = previous ? Math.min(0.1, (now - previous) / 1000) : 0;
    const interval = view.renderer ? 32 : 55;
    if (now - lastPaint >= interval || view.dirty) {
      previous = now;
      lastPaint = now;
      if (playing) {
        const duration = Math.min(1100 - model.time, delta * rate);
        model.advance(Math.max(0, duration));
        if (model.time >= 1100 - 1e-9) {
          playing = false;
          updatePlay();
        }
        if (model.time - lastPath >= 1) {
          lastPath = model.time;
          model.cores.forEach((c, i) => paths[i].push([...c.pos]));
        }
      }
      view.draw(model, paths, pathControl.checked);
      if (now - lastMetric > 160 || !playing) {
        diagnostics();
        lastMetric = now;
      }
    }
    if (playing || view.dirty) queue();
  }
  function queue() {
    if (!dead && !frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function setReadout(key, value) {
    find('[data-value="' + key + '"]').textContent = presets[key](Number(value));
  }
  for (const key of Object.keys(presets)) setReadout(key, params[key]);
  const input = (e) => {
    const key = e.target.dataset.param;
    if (presets[key]) setReadout(key, e.target.value);
  };
  const change = (e) => {
    const key = e.target.dataset.param;
    if (key) {
      params[key] = key === 'geometry' ? e.target.value : Number(e.target.value);
      restart();
    }
    if (e.target.dataset.gal === 'rate') rate = Number(e.target.value);
    if (e.target === pathControl) {
      view.dirty = true;
      queue();
    }
  };
  const click = (e) => {
    const action = e.target.closest('[data-gal]')?.dataset.gal;
    if (action === 'play') {
      if (model.time >= 1100 - 1e-9) {
        restart();
        return;
      }
      playing = !playing;
      previous = 0;
      view.dirty = true;
      updatePlay();
      diagnostics();
    }
    if (action === 'restart') restart();
    if (action === 'in') view.zoomBy(1.25);
    if (action === 'out') view.zoomBy(0.8);
    if (action === 'camera') view.reset();
    queue();
  };
  const wake = () => {
    previous = 0;
    queue();
  };
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  intersection.observe(find('.gal-visual'));
  const resize =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          view.dirty = true;
          queue();
        })
      : null;
  resize?.observe(find('.gal-screen'));
  view.onChange = queue;
  document.addEventListener('visibilitychange', wake);
  host.addEventListener('input', input);
  host.addEventListener('change', change);
  host.addEventListener('click', click);
  restart();
  return {
    destroy() {
      dead = true;
      cancelAnimationFrame(frame);
      intersection.disconnect();
      resize?.disconnect();
      document.removeEventListener('visibilitychange', wake);
      host.removeEventListener('input', input);
      host.removeEventListener('change', change);
      host.removeEventListener('click', click);
      view.destroy();
      host.replaceChildren();
    },
  };
}
