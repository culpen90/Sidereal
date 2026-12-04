import { Simulation, SCENARIOS, AU_KM, MAX_BODIES } from './sim.js';
import { paintThumbnail } from './scene.js';
import { telescope } from './photometry.js';
import { icon } from './icons.js';
import {
  $,
  escape as esc,
  format,
  reading,
  scenarioName,
  typeName,
  options,
  stamp,
  makeCanvas,
  physical,
  snapshots,
  read,
  write,
} from './observatory-data.js';

const button = (act, label, glyph, style = 'plain', attrs = '') =>
  '<button class="' +
  style +
  '" data-act="' +
  act +
  '" ' +
  attrs +
  '>' +
  icon(glyph) +
  esc(label) +
  '</button>';
const heading = (tag, title, end = '') =>
  '<div class="page-heading"><div><div class="eyebrow"><span class="signal-line"></span>' +
  tag +
  '</div><h1>' +
  title +
  '</h1></div>' +
  end +
  '</div>';
const input = (label, name, value, type = 'number', extra = '') =>
  '<label class="field">' +
  label +
  '<input required type="' +
  type +
  '" name="' +
  name +
  '" value="' +
  esc(value) +
  '" ' +
  (type === 'number' ? 'step="any" ' : '') +
  extra +
  '></label>';
const fieldSelect = (label, name, opts) =>
  '<label class="field">' + label + '<select name="' + name + '">' + opts + '</select></label>';
const pair = (a, b) => '<div class="field-pair">' + a + b + '</div>';
const choices = Object.entries({
  rocky: 'Rocky planet',
  gas: 'Gas giant',
  ice: 'Ice giant',
  moon: 'Moon',
  comet: 'Comet',
  asteroid: 'Asteroid',
  star: 'Star',
});
const typeOptions = (type) =>
  choices
    .map(
      ([v, n]) => '<option value="' + v + '" ' + (v === type ? 'selected' : '') + '>' + n + '</option>',
    )
    .join('');
function profileArt(canvas, system) {
  const frame = makeCanvas(canvas);
  if (!frame) return;
  const { c, w, h } = frame;
  const p = system.bodies,
    paths = p.map((b) => (b.type === 'asteroid' ? [] : system.orbitPath(b.id, 90)));
  let scale = 0;
  for (const path of [...paths, p.map((b) => b.position)])
    for (const q of path) scale = Math.max(scale, Math.hypot(...q));
  scale = scale || 1;
  const project = (q) => {
    const r = Math.hypot(...q) || 1e-15,
      k = Math.pow(r / scale, 0.58) / r;
    const a = q[0] * k,
      b = q[1] * k,
      d = q[2] * k;
    return [
      w * (0.5 + 0.42 * (a * 0.9 - b * 0.33)),
      h * (0.52 + 0.38 * (a * 0.31 + b * 0.64 - d * 0.8)),
    ];
  };
  for (let j = 0; j < 60; j++) {
    const n = Math.sin(j * 748.4) * 3874,
      m = Math.sin(j * 335.6) * 4782;
    c.fillStyle = j % 7 ? '#46515c' : '#89918f';
    c.fillRect((n - Math.floor(n)) * w, (m - Math.floor(m)) * h, j % 7 ? 0.65 : 1, j % 7 ? 0.65 : 1);
  }
  paths.forEach((path, i) => {
    if (!path.length) return;
    c.beginPath();
    path.forEach((q, j) => {
      const [x, y] = project(q);
      if (j) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.strokeStyle = p[i].color + '76';
    c.lineWidth = 0.8;
    c.stroke();
  });
  p.forEach((b) => {
    const [x, y] = project(b.position),
      r = b.type === 'star' ? 4 : b.type === 'gas' ? 3 : 1.6;
    if (b.type === 'star') {
      const g = c.createRadialGradient(x, y, 1, x, y, 15);
      g.addColorStop(0, b.color + '9a');
      g.addColorStop(1, b.color + '00');
      c.fillStyle = g;
      c.fillRect(x - 15, y - 15, 30, 30);
    }
    c.fillStyle = b.color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  });
}
export function createLab(api) {
  let listRequest = 0;
  let changingSystem = false;
  const storedFlight = () => read('flight-events', []);
  window.addEventListener('sidereal-flight-event', (e) => {
    if (!e.detail?.title) return;
    try {
      write(
        'flight-events',
        [
          { title: String(e.detail.title), detail: String(e.detail.detail || ''), at: Date.now() },
          ...storedFlight(),
        ].slice(0, 48),
      );
    } catch {}
  });
  const snapshotRecord = (
    name,
    id = 'slot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
  ) => ({ id, name, at: Date.now(), state: api.pack() });
  async function backup() {
    await snapshots('put', snapshotRecord('Previous system', 'previous'));
  }
  const importFile = async (text) => {
    try {
      const parsed = JSON.parse(text);
      if (parsed.format !== 'sidereal-system' || parsed.version !== 1 || !parsed.state)
        throw Error('Choose a Sidereal system file (version 1).');
      Simulation.restore(parsed.state.sim);
      await backup();
      api.load(parsed.state);
      api.toast('System file imported');
    } catch (e) {
      api.toast('Import failed. ' + e.message);
    }
  };
  window.addEventListener('sidereal-file', (e) => {
    if (e.detail?.kind === 'import') importFile(e.detail.value);
    else if (e.detail) api.toast(e.detail.value);
  });
  function transfer() {
    const native = Boolean(window.SiderealFiles);
    api.openDialog(
      'Transfer a system',
      '<div class="stack"><p class="muted-text">Export the current system or import a saved experiment. Import keeps a copy of the current system in Logbook.</p>' +
        (native
          ? button('export-file', 'Export JSON file', 'save') +
            button('import-file', 'Import JSON file', 'book')
          : '<label class="field">System JSON<textarea id="transfer-text" rows="6" placeholder="Paste a Sidereal system here"></textarea></label>' +
            button('copy-json', 'Show current system JSON', 'save') +
            button('read-json', 'Load pasted system', 'book')) +
        '</div>',
    );
  }
  function systems() {
    const sim = api.sim;
    $('systems').innerHTML =
      heading('GRAVITY SANDBOX', 'Systems', button('generate', 'Generate', 'spark', 'action')) +
      '<div class="system-gallery">' +
      SCENARIOS.map(
        (s) =>
          '<button class="sys-card ' +
          (s.id === sim.scenarioId ? 'loaded' : '') +
          '" data-act="scenario" data-id="' +
          s.id +
          '"><canvas aria-hidden="true"></canvas><div class="sys-copy"><div class="micro">' +
          (s.id === sim.scenarioId ? 'CURRENT SYSTEM' : 'PRESET') +
          '</div><h3>' +
          esc(s.name) +
          '</h3><p>' +
          esc(s.description) +
          '</p></div></button>',
      ).join('') +
      '</div>' +
      '<div class="lab-grid"><section class="box"><div class="box-head"><h3>' +
      esc(scenarioName(sim.scenarioId)) +
      ' bodies</h3>' +
      button('add', 'Add body', 'plus', 'plain', sim.bodies.length >= MAX_BODIES ? 'disabled' : '') +
      '</div><div id="lab-bodies">' +
      sim.bodies
        .map(
          (b) =>
            '<div class="lab-object" data-id="' +
            esc(b.id) +
            '"><canvas></canvas><div><b>' +
            esc(b.name) +
            '</b><small>' +
            esc(typeName(b)) +
            '</small></div>' +
            button('edit', 'Edit', 'sliders', 'plain', 'data-id="' + esc(b.id) + '"') +
            '</div>',
        )
        .join('') +
      '</div></section>' +
      '<div><section class="box"><div class="box-head"><h3>Integration monitor</h3>' +
      icon('activity') +
      '</div><div id="diagnostics"></div><p class="muted-text" style="margin-top:12px">Drift is measured since the last edit or merger.</p></section>' +
      '<section class="box"><div class="box-head"><h3>Current experiment</h3></div><div class="stack">' +
      button('snapshot', 'Save snapshot', 'save') +
      button('reset', 'Restart system', 'rewind') +
      '</div></section></div></div>';
    document
      .querySelectorAll('.sys-card')
      .forEach((el) => profileArt(el.querySelector('canvas'), new Simulation(el.dataset.id)));
    document
      .querySelectorAll('.lab-object')
      .forEach((el) => paintThumbnail(el.querySelector('canvas'), sim.getBody(el.dataset.id)));
    diagnostics();
  }
  function diagnostics() {
    if (!$('diagnostics')) return;
    const d = api.sim.diagnostics(),
      delta = (n) => (n === null ? '—' : (n * 100).toExponential(2) + '%');
    $('diagnostics').innerHTML =
      reading('Elapsed time', format(api.sim.time, 2) + ' d') +
      reading('Active bodies', api.sim.bodies.length + ' / ' + MAX_BODIES) +
      reading('Total mass', format(d.mass, 2) + ' M⊕') +
      reading('Energy drift', delta(d.relativeEnergyDrift)) +
      reading('Angular momentum drift', delta(d.relativeAngularMomentumDrift)) +
      reading('Integrator', 'Velocity Verlet') +
      (api.sim.generation
        ? reading('System seed', api.sim.generation.seed) +
          reading('Initial planets', api.sim.generation.count) +
          reading('Initial star mass', format(api.sim.generation.starMass) + ' M☉')
        : '');
  }
  function form(title, html, label, onSubmit, extras = '') {
    api.openDialog(
      title,
      '<form id="lab-form">' +
        html +
        '<p class="message" role="alert" hidden></p><div class="form-actions">' +
        extras +
        '<button class="action" type="submit">' +
        label +
        icon('arrow') +
        '</button></div></form>',
    );
    const element = $('lab-form');
    element.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submit = element.querySelector('[type=submit]');
      if (submit.disabled) return;
      submit.disabled = true;
      const error = element.querySelector('.message');
      try {
        await onSubmit(new FormData(element));
      } catch (cause) {
        error.hidden = false;
        error.textContent = cause?.message || 'Could not complete this operation.';
      } finally {
        submit.disabled = false;
      }
    });
    return element;
  }
  function edit(id) {
    const b = api.sim.getBody(id);
    if (!b) return;
    const hint =
      '<details><summary>Inertial state vector</summary><div class="stack state-fields"><p class="muted-text">Position in AU and velocity in km/s, along the system X, Y and Z axes.</p>' +
      [0, 1, 2]
        .map((axis) =>
          pair(
            input('Position ' + ['X', 'Y', 'Z'][axis], 'p' + axis, b.position[axis]),
            input('Velocity ' + ['X', 'Y', 'Z'][axis], 'v' + axis, (b.velocity[axis] * AU_KM) / 86400),
          ),
        )
        .join('') +
      '</div></details>';
    form(
      'Edit ' + b.name,
      input('Body name', 'name', b.name, 'text', 'maxlength="64"') +
        pair(
          input('Mass · Earth masses', 'mass', b.mass, 'number', 'min="0.000000000000000001"'),
          input('Radius · km', 'radius', b.radiusKm, 'number', 'min="0.001"'),
        ) +
        pair(
          fieldSelect('Classification', 'type', typeOptions(b.type)),
          input('Map color', 'color', b.color, 'color'),
        ) +
        hint,
      'Apply changes',
      (f) => {
        const vector = (key) => [0, 1, 2].map((i) => Number(f.get(key + i)));
        const patch = {
          name: f.get('name'),
          mass: +f.get('mass'),
          radiusKm: +f.get('radius'),
          type: f.get('type'),
          color: f.get('color'),
        };
        const pos = vector('p'),
          vel = vector('v');
        if (pos.some((v, i) => v !== b.position[i])) patch.position = pos;
        if (vel.some((v, i) => v !== (b.velocity[i] * AU_KM) / 86400))
          patch.velocity = vel.map((x) => (x * 86400) / AU_KM);
        api.sim.editBody(b.id, patch);
        api.closeDialog();
        api.bodyEdited();
        api.toast('Updated ' + patch.name);
      },
      '<button type="button" class="danger" data-act="remove" data-id="' +
        esc(b.id) +
        '" ' +
        (api.sim.bodies.length < 2 ? 'disabled' : '') +
        '>' +
        icon('trash') +
        'Remove</button>',
    );
  }
  function add() {
    const sim = api.sim,
      parent = sim.bodies.reduce((a, b) => (a.mass > b.mass ? a : b));
    const f = form(
      'Add an orbiting body',
      input('Body name', 'name', 'New world', 'text', 'maxlength="64"') +
        pair(
          fieldSelect('Classification', 'type', typeOptions('rocky')),
          fieldSelect('Orbit around', 'parent', options(sim.bodies, parent.id)),
        ) +
        pair(input('Mass · Earth masses', 'mass', 1), input('Radius · km', 'radius', 6371)) +
        pair(
          input('Periapsis · AU', 'distance', parent.type === 'star' ? 1.5 : 0.01),
          input('Eccentricity', 'eccentricity', 0.04, 'number', 'min="0" max="10"'),
        ) +
        pair(
          input('Inclination · degrees', 'inclination', 2),
          input('Periapsis longitude · degrees', 'phase', 42),
        ) +
        input('Map color', 'color', '#8eb7a4', 'color'),
      'Insert body',
      (f) => {
        const b = sim.addOrbiter({
          name: f.get('name'),
          type: f.get('type'),
          parentId: f.get('parent'),
          mass: +f.get('mass'),
          radiusKm: +f.get('radius'),
          distance: +f.get('distance'),
          eccentricity: +f.get('eccentricity'),
          inclination: +f.get('inclination'),
          phase: +f.get('phase'),
          color: f.get('color'),
        });
        api.closeDialog();
        api.bodyEdited(b.id);
        api.showPage('observe');
        api.toast(b.name + ' inserted');
      },
    );
    const defaults = {
      rocky: [1, 6371],
      gas: [95, 58232],
      ice: [16, 25000],
      moon: [0.0123, 1737],
      comet: [1e-11, 2.5],
      asteroid: [1e-8, 32],
      star: [166000, 460000],
    };
    f.elements.type.onchange = () => {
      const values = defaults[f.elements.type.value];
      f.elements.mass.value = values[0];
      f.elements.radius.value = values[1];
    };
    f.elements.parent.onchange = () => {
      const b = sim.getBody(f.elements.parent.value);
      f.elements.distance.value =
        b.type === 'star' ? 1.5 : Math.max(0.001, (b.radiusKm * 12) / AU_KM).toPrecision(4);
    };
  }
  function generate() {
    const seed = new Uint32Array(1);
    crypto.getRandomValues(seed);
    form(
      'Generate a planetary system',
      input('System seed', 'seed', seed[0], 'number', 'min="0" max="4294967295"') +
        pair(
          input('Planets', 'count', 8, 'number', 'min="1" max="18"'),
          input('Star mass · solar masses', 'starMass', 1, 'number', 'min="0.1" max="3"'),
        ) +
        '<p class="muted-text">Reuse the seed and settings to generate the same starting system. Your current system will be saved in Logbook.</p>',
      'Generate',
      async (f) => {
        const next = Simulation.generate({
          seed: +f.get('seed'),
          count: +f.get('count'),
          starMass: +f.get('starMass'),
        });
        await backup();
        api.selectScenario(next);
      },
    );
  }
  function compare() {
    const b = api.selected,
      others = api.sim.bodies.filter((o) => o.id !== b.id);
    if (!others.length) {
      api.toast('Add a second body to compare.');
      return;
    }
    api.openDialog(
      'Compare bodies',
      fieldSelect(
        'Compare ' + esc(b.name) + ' with',
        'compare-body',
        options(others, others.find((o) => o.id === 'earth')?.id || others[0].id),
      ) + '<div id="comparison"></div>',
    );
    const select = $('dialog-body').querySelector('select');
    const render = () => {
      const other = api.sim.getBody(select.value),
        first = physical(b),
        second = physical(other);
      $('comparison').innerHTML =
        '<table><thead><tr><th>Quantity</th><th>' +
        esc(b.name) +
        '</th><th>' +
        esc(other.name) +
        '</th></tr></thead><tbody>' +
        first
          .map(
            ([, name, value, unit, digits], i) =>
              '<tr><td>' +
              name +
              '<small>' +
              unit +
              '</small></td><td>' +
              format(value, digits) +
              '</td><td>' +
              format(second[i][2], digits) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table>';
    };
    select.addEventListener('change', render);
    render();
  }
  function save() {
    const sim = api.sim;
    form(
      'Save snapshot',
      input(
        'Snapshot name',
        'name',
        scenarioName(sim.scenarioId) + ' · Day ' + Math.floor(sim.time),
        'text',
        'maxlength="64"',
      ),
      'Save snapshot',
      async (f) => {
        const name = String(f.get('name')).trim();
        if (!name) throw Error('Give the snapshot a name.');
        await snapshots('put', snapshotRecord(name));
        api.closeDialog();
        api.toast('Snapshot saved');
        api.refresh();
      },
    );
  }
  function log() {
    const ticket = ++listRequest,
      sim = api.sim;
    const events = sim.events.slice().reverse();
    $('log').innerHTML =
      heading(
        'SESSION ARCHIVE',
        'Logbook',
        '<div class="heading-actions">' +
          button('transfer', 'Transfer', 'compare') +
          button('snapshot', 'Save snapshot', 'save', 'action') +
          '</div>',
      ) +
      '<div class="log-layout"><section class="box"><div class="box-head"><h3>Saved snapshots</h3></div><div id="snapshot-list" class="stack"></div></section>' +
      '<div><section class="box"><div class="box-head"><h3>System events</h3></div>' +
      (events.length ? events : [{ text: scenarioName(sim.scenarioId) + ' initialized', time: 0 }])
        .map(
          (e) =>
            '<div class="log-event"><i>' +
            icon('observe') +
            '</i><div><b>' +
            esc(e.text) +
            '</b><small>' +
            esc(stamp(sim, e.time)) +
            '</small></div></div>',
        )
        .join('') +
      '</section>' +
      '<section class="box"><div class="box-head"><h3>Flight recorder</h3></div>' +
      (storedFlight().length
        ? storedFlight()
            .map(
              (e) =>
                '<div class="log-event"><i>' +
                icon('flight') +
                '</i><div><b>' +
                esc(e.title) +
                '</b><small>' +
                esc(e.detail) +
                '</small></div></div>',
            )
            .join('')
        : '<p class="notice">Fly a spacecraft to record your maneuvers here.</p>') +
      '</section></div></div>';
    snapshots('getAll')
      .then((rows) => {
        if (ticket !== listRequest || !$('snapshot-list')) return;
        rows.sort((a, b) => b.at - a.at);
        $('snapshot-list').innerHTML = rows.length
          ? rows
              .map(
                (s) =>
                  '<div class="save-row"><div><b>' +
                  esc(s.name) +
                  '</b><small>' +
                  esc(scenarioName(s.state.sim.scenarioId)) +
                  ' · Day ' +
                  format(s.state.sim.time, 2) +
                  '</small></div>' +
                  button('restore', 'Load', 'rewind', 'plain', 'data-id="' + esc(s.id) + '"') +
                  '<button class="icon-button" aria-label="Delete snapshot" data-act="delete-snapshot" data-id="' +
                  esc(s.id) +
                  '">' +
                  icon('trash') +
                  '</button></div>',
              )
              .join('')
          : '<p class="notice">Save a snapshot to return to this system, time and camera target.</p>';
      })
      .catch(() => {
        if ($('snapshot-list')) $('snapshot-list').textContent = 'Snapshot storage is unavailable.';
      });
  }
  async function action(el) {
    const id = el.dataset.id;
    try {
      switch (el.dataset.act) {
        case 'random-system':
        case 'scenario': {
          if (changingSystem) break;
          changingSystem = true;
          try {
            const next = el.dataset.act === 'scenario'
              ? new Simulation(id)
              : Simulation.generate({ seed: crypto.getRandomValues(new Uint32Array(1))[0] });
            await backup();
            api.selectScenario(next);
          } finally {
            changingSystem = false;
          }
          break;
        }
        case 'generate':
          generate();
          break;
        case 'add':
          add();
          break;
        case 'edit':
          edit(id || api.selected.id);
          break;
        case 'compare':
          compare();
          break;
        case 'telescope':
          telescope(api);
          break;
        case 'reset':
          form(
            'Restart this system?',
            '<p class="muted-text">Restore the initial conditions. A snapshot of this moment will appear in Logbook.</p>',
            'Restart',
            async () => {
              const next = api.sim.generation
                ? Simulation.generate(api.sim.generation)
                : new Simulation(api.sim.scenarioId);
              await backup();
              api.selectScenario(next);
            },
          );
          break;
        case 'remove':
          form(
            'Remove ' + api.sim.getBody(id).name + '?',
            '<p class="muted-text">Its gravity will no longer act on the remaining bodies. The previous state will be saved in Logbook.</p>',
            'Remove body',
            async () => {
              await backup();
              api.sim.removeBody(id);
              api.closeDialog();
              api.bodyEdited();
            },
          );
          break;
        case 'transfer':
          transfer();
          break;
        case 'export-file':
          window.SiderealFiles.exportSession(
            JSON.stringify({ format: 'sidereal-system', version: 1, state: api.pack() }),
          );
          break;
        case 'import-file':
          window.SiderealFiles.importSession();
          break;
        case 'copy-json': {
          const field = $('transfer-text');
          field.value = JSON.stringify({ format: 'sidereal-system', version: 1, state: api.pack() });
          field.focus();
          field.select();
          break;
        }
        case 'read-json':
          await importFile($('transfer-text').value);
          break;
        case 'snapshot':
          save();
          break;
        case 'restore': {
          const rec = await snapshots('get', id);
          if (rec) {
            await backup();
            api.load(rec.state);
            api.toast('Loaded ' + rec.name);
          }
          break;
        }
        case 'delete-snapshot':
          form(
            'Delete snapshot?',
            '<p class="muted-text">This removes the saved copy from this device.</p>',
            'Delete',
            async () => {
              await snapshots('delete', id);
              api.closeDialog();
              log();
            },
          );
          break;
      }
    } catch (e) {
      api.toast(e.message || 'Unable to complete the operation.');
    }
  }
  return { systems, diagnostics, log, action };
}
