import { Simulation, AU_KM } from './sim.js';
import { PlanetScene, paintThumbnail } from './scene.js';
import { mountFlight } from './flight.js';
import { icon, iconsIn } from './icons.js';
import {
  $,
  catalogNumbers,
  scenarioName,
  typeName,
  rates,
  read,
  write,
  format,
  distance,
  period,
  stamp,
  reading,
  metrics,
  drawProfile,
} from './observatory-data.js';
import { createLab } from './system-lab.js';
import { createExploreTools } from './explore.js';

const navPages = [
  ['observe', 'observe', 'Observe'],
  ['systems', 'systems', 'Systems'],
  ['universe', 'spark', 'Universe'],
  ['flight', 'flight', 'Flight deck'],
  ['log', 'book', 'Logbook'],
];
// Set a useful starting pace when opening each preset in the sandbox.
const sandboxRates = { solar: 0.25, moons: 0.25, encounter: 7, eight: 7, binary: 7, trojans: 30, generated: 7 };
const settings = Object.assign(
  { orbits: true, labels: true, stars: true, trails: false, grid: false },
  read('display', {}),
);
let advanced = read('workspace', 'explore') === 'advanced';
let sim = new Simulation('solar'),
  selected = 'saturn',
  mode = 'focus',
  rate = 0.25,
  playing = true;
let page = 'observe',
  suspended = false,
  flight = null,
  lastFrame = 0,
  lastDraw = 0,
  lastNumbers = 0,
  lastSave = 0,
  lastCatalog = '',
  lastFocus = null;
let instrument = read('instrument', 'galaxies'),
  universe = null,
  universeSerial = 0;
const instruments = {
  galaxies: ['./galaxies.js', 'mountGalaxies'],
  cosmology: ['./cosmology.js', 'mountCosmology'],
  relativity: ['./relativity.js', 'mountRelativity'],
  stellar: ['./stellar.js', 'mountStellar'],
};
if (!instruments[instrument]) instrument = 'galaxies';
let toastTimer = 0,
  storageError = false,
  measuredTime = 0,
  requestedTime = 0;
function selectedBody() {
  return sim.getBody(selected) || sim.bodies[0];
}
function pack() {
  return { sim: sim.serialize(), selected, mode, rate, playing };
}
function unpack(saved) {
  const restored = Simulation.restore(saved.sim);
  sim = restored;
  selected = sim.getBody(saved.selected)?.id || sim.bodies[0].id;
  mode = ['system', 'nearby'].includes(saved.mode) ? saved.mode : 'focus';
  rate = rates.some((r) => r[0] === saved.rate) ? saved.rate : 0.25;
  playing = saved.playing !== false;
  lastCatalog = '';
}
try {
  const prev = read('session', null);
  if (prev) unpack(prev);
} catch {
  toast('The saved session could not be opened. A new solar system is ready.');
}
function persist() {
  try {
    write('session', pack());
    storageError = false;
  } catch {
    if (!storageError) toast('Autosave storage is full. Save a snapshot in Logbook.');
    storageError = true;
  }
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200);
}
function selectBody(id, fromGesture = false) {
  if (!sim.getBody(id)) return;
  selected = id;
  if (fromGesture && mode !== 'focus') {
    mode = 'focus';
    scene.resetCamera();
  }
  refresh();
  persist();
}
function openDialog(title, html) {
  if ($('overlay').hidden) lastFocus = document.activeElement;
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = html;
  $('overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  $('overlay').querySelector('[data-act=close]').focus({ preventScroll: true });
  status();
}
function closeDialog() {
  if ($('overlay').hidden) return;
  $('overlay').hidden = true;
  $('dialog-body').replaceChildren();
  document.body.style.overflow = '';
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
  lastFrame = 0;
  status();
}
function selectScenario(next, preferred = '') {
  explore.forgetUndo();
  sim = next;
  selected = sim.getBody(preferred)?.id || (sim.scenarioId === 'solar' ? 'saturn' : sim.bodies[0].id);
  mode = sim.scenarioId === 'solar' ? 'focus' : 'system';
  rate = advanced ? (sim.scenarioId === 'moons' ? 1 / 24 : 0.25) : sandboxRates[sim.scenarioId];
  playing = true;
  lastCatalog = '';
  lastFrame = 0;
  scene.resetCamera();
  showPage('observe');
  refresh();
  persist();
}
const scene = new PlanetScene($('scene'), { onSelect: (id) => selectBody(id, true) });
const api = {
  get sim() {
    return sim;
  },
  get selected() {
    return selectedBody();
  },
  selectScenario,
  showPage,
  openDialog,
  closeDialog,
  refresh,
  toast,
  pack,
  bodyEdited(newSelection) {
    explore.forgetUndo();
    selected = sim.getBody(newSelection)?.id ?? selectedBody().id;
    refresh();
    persist();
  },
  viewNearby(id, suggestedRate) {
    selected = id;
    mode = 'nearby';
    rate = suggestedRate ?? rate;
    scene.resetCamera();
    refresh();
    persist();
  },
  load(saved) {
    unpack(saved);
    explore.forgetUndo();
    scene.resetCamera();
    showPage('observe');
    refresh();
    persist();
  },
};
const lab = createLab(api);
const explore = createExploreTools(api);
document.querySelectorAll('.main-nav,.mobile-nav').forEach((nav) => {
  nav.innerHTML = navPages
    .map(
      ([id, glyph, label]) =>
        '<button class="nav-item" data-page="' +
        id +
        '">' +
        icon(glyph) +
        '<span>' +
        label +
        '</span></button>',
    )
    .join('');
});
iconsIn(document);
const rateOptions = rates
  .map(([n, label]) => '<option value="' + n + '">' + label + '</option>')
  .join('');
for (const selector of [$('rate'), $('easy-rate')]) {
  selector.innerHTML = rateOptions;
  selector.addEventListener('change', () => {
    rate = Number(selector.value);
    syncRate();
    persist();
  });
}
function syncRate() {
  $('rate').value = String(rate);
  $('easy-rate').value = String(rate);
}
function setWorkspace(useAdvanced) {
  advanced = useAdvanced;
  document.body.classList.toggle('in-explore', !advanced);
  $('workspace-button').innerHTML = advanced
    ? icon('left') + 'Back to sandbox'
    : icon('sliders') + 'Advanced tools';
  $('workspace-label').textContent = advanced ? 'ORBITAL SIMULATOR' : 'SPACE SANDBOX';
  $('catalog-title').textContent = advanced ? 'Body catalog' : 'Choose a world';
  try { write('workspace', advanced ? 'advanced' : 'explore'); } catch {}
  showPage('observe');
}
function status() {
  const held = !playing || suspended || !$('overlay').hidden;
  document.body.classList.toggle('is-paused', held);
  $('head-status').textContent =
    page === 'universe'
      ? 'UNIVERSE LAB'
      : page === 'flight'
        ? 'FLIGHT DECK'
        : held
          ? 'SIM HELD'
          : 'SIM LIVE';
  for (const button of [$('play'), $('easy-play')]) {
    button.innerHTML = icon(playing ? 'pause' : 'play');
    button.setAttribute('aria-label', playing ? 'Pause simulation' : 'Resume simulation');
    button.title = playing ? 'Pause simulation' : 'Resume simulation';
  }
}
async function showInstrument(id) {
  if (!instruments[id]) return;
  const serial = ++universeSerial;
  if (universe) {
    universe.destroy();
    universe = null;
  }
  instrument = id;
  try {
    write('instrument', id);
  } catch {}
  document.querySelectorAll('[data-instrument]').forEach((b) => {
    b.classList.toggle('on', b.dataset.instrument === id);
    b.setAttribute('aria-pressed', String(b.dataset.instrument === id));
  });
  const host = $('universe-host');
  host.replaceChildren();
  try {
    const [url, fn] = instruments[id],
      module = await import(url);
    if (serial === universeSerial && page === 'universe') universe = module[fn](host);
  } catch (e) {
    if (serial === universeSerial) host.textContent = 'Unable to load this instrument. ' + e.message;
  }
}
let station = 'local',
  flightSerial = 0;
async function showStation(id) {
  station = id;
  const ticket = ++flightSerial;
  if (flight) {
    flight.destroy();
    flight = null;
  }
  document.querySelectorAll('[data-station]').forEach((b) => {
    b.classList.toggle('on', b.dataset.station === id);
    b.setAttribute('aria-pressed', String(b.dataset.station === id));
  });
  const host = $('flight-host');
  host.replaceChildren();
  if (id === 'local') {
    flight = mountFlight(host, {
      body: selectedBody(),
      bodyId: selected,
      onExit: () => showPage('observe'),
    });
    return;
  }
  try {
    const m = await import('./transfers.js');
    if (ticket === flightSerial && page === 'flight') flight = m.mountTransfers(host, { sim });
  } catch (e) {
    if (ticket === flightSerial) host.textContent = 'Unable to load transfer planner. ' + e.message;
  }
}
function showPage(id) {
  if (!navPages.some((p) => p[0] === id)) return;
  if (page === 'universe') {
    universeSerial++;
    if (universe) {
      universe.destroy();
      universe = null;
    }
  }
  if (page === 'flight') {
    flightSerial++;
    if (flight) {
      flight.destroy();
      flight = null;
    }
  }
  closeDialog();
  page = id;
  for (const section of document.querySelectorAll('.page'))
    section.classList.toggle('current', section.id === id);
  for (const button of document.querySelectorAll('.nav-item')) {
    button.classList.toggle('active', button.dataset.page === id);
    if (button.dataset.page === id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  lastFrame = 0;
  if (id === 'universe') showInstrument(instrument);
  if (id === 'systems') lab.systems();
  if (id === 'log') lab.log();
  if (id === 'flight') showStation(station);
  if (id === 'observe') refresh();
  status();
}
function renderCatalog() {
  const key = sim.bodies.map((b) => [b.id, b.name, b.color, b.type].join('|')).join(';');
  if (lastCatalog !== key) {
    $('catalog').replaceChildren();
    for (const body of sim.bodies) {
      const btn = document.createElement('button');
      btn.dataset.body = body.id;
      btn.title = 'Observe ' + body.name;
      const canvas = document.createElement('canvas');
      const label = document.createElement('span');
      label.textContent = body.name;
      btn.append(canvas, label);
      $('catalog').append(btn);
      paintThumbnail(canvas, body);
    }
    lastCatalog = key;
  }
  const catalog = $('catalog');
  for (const btn of catalog.children) {
    const active = btn.dataset.body === selected;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
    if (active && catalog.clientWidth > 0) {
      const rect = btn.getBoundingClientRect(),
        frame = catalog.getBoundingClientRect();
      if (rect.left < frame.left || rect.right > frame.right)
        catalog.scrollLeft += rect.left - frame.left - (frame.width - rect.width) / 2;
    }
  }
  $('body-count').textContent = sim.bodies.length + ' OBJECTS';
}
function updateNumbers() {
  if (!advanced) {
    $('easy-clock').textContent = 'Day ' + format(sim.time, 2);
    return;
  }
  const body = selectedBody(),
    orbit = sim.orbit(body.id);
  $('clock').textContent = stamp(sim);
  $('primary-tag').textContent = orbit ? '↳ ' + sim.getBody(orbit.primaryId).name : 'Primary';
  drawProfile($('orbit-plot'), sim, body, orbit);
  $('orbit-values').innerHTML = orbit
    ? reading('Distance', distance(orbit.distance)) +
      reading('Orbital speed', format((orbit.speed * AU_KM) / 86400, 2) + ' km/s') +
      reading('Period', period(orbit.period)) +
      reading('Eccentricity', format(orbit.eccentricity, 4))
    : reading('Orbiting bodies', sim.bodies.filter((b) => b.parentId === body.id).length) +
      reading(
        'Barycentric speed',
        format((Math.hypot(...body.velocity) * AU_KM) / 86400, 3) + ' km/s',
      ) +
      reading(
        'Escape velocity',
        format(Math.sqrt((2 * 398600.435507 * body.mass) / body.radiusKm), 1) + ' km/s',
      );
}
function refresh() {
  const body = selectedBody();
  selected = body.id;
  if (page === 'systems') {
    lab.systems();
    return;
  }
  if (page === 'log') {
    lab.log();
    return;
  }
  if (page !== 'observe') return;
  $('workspace-title').textContent = advanced ? 'Observatory' : scenarioName(sim.scenarioId);
  const num = sim.scenarioId === 'solar' ? catalogNumbers[body.id] : null;
  const parent = sim.getBody(body.parentId);
  const parentName = parent?.name === 'Sun' ? 'the Sun' : parent?.name;
  $('target-name').textContent = body.name;
  $('target-type').textContent = parent ? typeName(body) + '  ·  Orbits ' + parentName : typeName(body);
  if (mode === 'system') {
    $('target-code').textContent = 'N-BODY  /  SYSTEM VIEW';
    if (advanced) {
      $('target-name').textContent = scenarioName(sim.scenarioId);
      $('target-type').textContent = sim.bodies.length + ' interacting bodies' +
        (sim.scenarioId === 'solar' ? '  ·  Compressed distances' : '');
    } else {
      $('target-type').textContent = 'Selected on the system map';
    }
  } else if (mode === 'nearby') {
    $('target-code').textContent = 'LOCAL ORBITS';
  } else {
    $('target-code').textContent = num ? 'SOL  /  ' + num :
      scenarioName(sim.scenarioId).toUpperCase() + '  /  ' + typeName(body).toUpperCase();
  }
  $('camera-hint').textContent = mode === 'focus' ? 'Drag to rotate' : 'Tap a body for a close-up';
  document.querySelectorAll('[data-mode]').forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  syncRate();
  if (advanced) $('metric-grid').innerHTML = metrics(body);
  else explore.update();
  renderCatalog();
  updateNumbers();
  status();
}
function stepOnce(days) {
  const prior = sim.bodies.length;
  const elapsed = sim.step(days);
  if (prior !== sim.bodies.length) {
    selected = selectedBody().id;
    refresh();
    if (sim.events.length) toast(sim.events[sim.events.length - 1].text);
  }
  return elapsed;
}
function frame(now) {
  requestAnimationFrame(frame);
  if (suspended || document.hidden) {
    lastFrame = 0;
    return;
  }
  const dt = lastFrame ? Math.min(0.12, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  if (page !== 'flight' && page !== 'universe' && playing && $('overlay').hidden && dt > 0) {
    const days = dt * rate;
    requestedTime += days;
    measuredTime += stepOnce(days);
  }
  if (page === 'observe' && $('overlay').hidden && now - lastDraw >= 1000 / 40 - 2) {
    const nearby = mode === 'nearby';
    scene.render(sim, {
      ...settings,
      selectedId: selected,
      mode: nearby ? 'system' : mode,
      neighborhoodId: nearby ? selected : null,
      trails: !advanced && nearby ? true : settings.trails,
    });
    lastDraw = now;
  }
  if (now - lastNumbers > 350) {
    if (page === 'observe') {
      updateNumbers();
      const limited = requestedTime > 0 && measuredTime / requestedTime < 0.975;
      $('rate-label').textContent = limited ? 'WARP LIMITED' : 'TIME RATE';
    } else if (page === 'systems') lab.diagnostics();
    measuredTime = 0;
    requestedTime = 0;
    lastNumbers = now;
  }
  if (now - lastSave > 9000 && page !== 'flight') {
    persist();
    lastSave = now;
  }
}
function showSettings() {
  const labels = {
    orbits: 'Orbital paths',
    labels: 'Object labels',
    trails: 'Position trails',
    grid: 'Reference grid',
    stars: 'Background stars',
  };
  openDialog(
    'Display settings',
    Object.keys(labels)
      .map(
        (k) =>
          '<label class="switch-row">' +
          labels[k] +
          '<input type="checkbox" data-setting="' +
          k +
          '" ' +
          (settings[k] ? 'checked' : '') +
          '></label>',
      )
      .join('') +
      '<p class="muted-text" style="margin-top:14px">Paths, trails and object labels appear in the system view.</p>',
  );
}
document.addEventListener('change', (e) => {
  const key = e.target.dataset.setting;
  if (key && Object.prototype.hasOwnProperty.call(settings, key)) {
    settings[key] = e.target.checked;
    try {
      write('display', settings);
    } catch {
      toast('Display preferences could not be saved.');
    }
  }
});
document.addEventListener('click', (e) => {
  if (e.target === $('overlay')) {
    closeDialog();
    return;
  }
  const el = e.target.closest('button,a');
  if (!el || el.disabled) return;
  if (el.dataset.station) {
    if (el.dataset.station !== station) showStation(el.dataset.station);
    return;
  }
  if (el.dataset.instrument) {
    if (el.dataset.instrument !== instrument) showInstrument(el.dataset.instrument);
    return;
  }
  if (el.dataset.page) {
    e.preventDefault();
    if (el.dataset.page !== page) showPage(el.dataset.page);
    return;
  }
  if (el.dataset.body) {
    selectBody(el.dataset.body, !advanced);
    return;
  }
  if (el.dataset.mode) {
    mode = el.dataset.mode;
    scene.resetCamera();
    refresh();
    persist();
    return;
  }
  switch (el.dataset.act) {
    case 'explore':
      e.preventDefault();
      setWorkspace(false);
      break;
    case 'workspace':
      setWorkspace(!advanced);
      break;
    case 'settings':
      showSettings();
      break;
    case 'close':
      closeDialog();
      break;
    case 'prev':
    case 'next': {
      const i = sim.bodies.findIndex((b) => b.id === selected),
        delta = el.dataset.act === 'prev' ? -1 : 1;
      selectBody(sim.bodies[(i + delta + sim.bodies.length) % sim.bodies.length].id);
      break;
    }
    case 'in':
      scene.zoom(1.22);
      break;
    case 'out':
      scene.zoom(1 / 1.22);
      break;
    case 'reset-camera':
      scene.resetCamera();
      break;
    case 'play':
      playing = !playing;
      status();
      persist();
      break;
    case 'step':
      playing = false;
      stepOnce(1 / 24);
      status();
      updateNumbers();
      persist();
      break;
    default:
      if (advanced || !explore.action(el)) lab.action(el);
  }
});
window.siderealBack = () => {
  if (!$('overlay').hidden) {
    closeDialog();
    return true;
  }
  if (page !== 'observe') {
    showPage('observe');
    return true;
  }
  if (advanced) {
    setWorkspace(false);
    return true;
  }
  persist();
  return false;
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    window.siderealBack();
    return;
  }
  if (e.key === 'Tab' && !$('overlay').hidden) {
    const targets = Array.from($('overlay').querySelectorAll('input,select,button,textarea')).filter(
      (el) => !el.disabled && el.offsetParent !== null,
    );
    if (e.shiftKey && document.activeElement === targets[0]) {
      e.preventDefault();
      targets[targets.length - 1]?.focus();
    }
    if (!e.shiftKey && document.activeElement === targets[targets.length - 1]) {
      e.preventDefault();
      targets[0]?.focus();
    }
  }
});
window.addEventListener('sidereal-suspend', () => {
  suspended = true;
  persist();
  lastFrame = 0;
});
window.addEventListener('sidereal-resume', () => {
  suspended = false;
  lastFrame = 0;
  status();
});
window.addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => {
  lastFrame = 0;
  if (document.hidden) persist();
});
setWorkspace(advanced);
requestAnimationFrame(frame);
