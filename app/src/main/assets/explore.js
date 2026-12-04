import { SCENARIOS } from './sim.js';
import { $, escape, format } from './observatory-data.js';
import { addCompanion, tossComet } from './sandbox-actions.js';

const surfaceGravity = (body) => format(body.mass * (6371 / body.radiusKm) ** 2);

export function createExploreTools(api) {
  let undoState = null;

  function forgetUndo() {
    undoState = null;
    $('change-note').hidden = true;
  }
  function update() {
    const body = api.selected;
    $('companion-label').textContent = body.type === 'star' ? 'Add a planet' : 'Add a moon';
    $('companion-hint').textContent = 'Put it in orbit around ' + body.name;
    $('gravity-hint').textContent = 'Adjust the pull of ' + body.name;
  }
  function chooseSystem() {
    const options = SCENARIOS.map(({ id, name }) => {
      const current = id === api.sim.scenarioId;
      return '<button class="system-option" data-act="scenario" data-id="' + escape(id) + '">' +
        (current ? 'Restart ' : '') + escape(name) + '</button>';
    }).join('');
    api.openDialog('Change system',
      '<div class="system-list">' + options +
      '<button class="system-option surprise" data-act="random-system">Generate a new system</button></div>' +
      '<p class="sheet-note">Your current system will be saved in the advanced Logbook as “Previous system”.</p>');
  }
  function gravity() {
    const body = api.selected;
    api.openDialog('Change gravity',
      '<p class="muted-text">' + escape(body.name) + ' has ' + surfaceGravity(body) +
      ' times Earth’s surface gravity. Change its mass to see how it pulls on nearby worlds.</p>' +
      '<div class="mass-choices"><button class="plain" data-act="lighter"' +
      (body.mass / 2 < 1e-18 ? ' disabled' : '') + '>Halve mass</button>' +
      '<button class="plain" data-act="heavier"' +
      (body.mass * 2 > 1e12 ? ' disabled' : '') + '>Double mass</button></div>');
  }
  function change(action) {
    const before = api.pack();
    const target = api.selected;
    let description;
    let selectedId = target.id;
    let rate;
    if (action === 'lighter' || action === 'heavier') {
      const double = action === 'heavier';
      api.sim.editBody(target.id, { mass: target.mass * (double ? 2 : 0.5) });
      description = target.name + '’s surface gravity is now ' + surfaceGravity(target) + '× Earth’s.';
    } else {
      const comet = action === 'toss-comet';
      const added = comet ? tossComet(api.sim, target.id) : addCompanion(api.sim, target.id);
      rate = added.rate;
      // Frame a new planet so the next tap can give it a moon. Keep moon
      // hosts selected so repeated taps can fill out their satellite system.
      selectedId = added.body.type === 'moon' ? added.parentId : added.body.id;
      description = added.body.name + ' now orbits ' + api.sim.getBody(added.parentId).name + '.';
    }
    undoState = before;
    $('change-description').textContent = description;
    $('change-note').hidden = false;
    api.closeDialog();
    api.viewNearby(selectedId, rate);
    api.toast(description);
  }
  function action(el) {
    switch (el.dataset.act) {
      case 'choose-system':
        chooseSystem();
        break;
      case 'gravity':
        gravity();
        break;
      case 'add-companion':
      case 'toss-comet':
      case 'heavier':
      case 'lighter':
        try {
          change(el.dataset.act);
        } catch (error) {
          api.toast(error.message);
        }
        break;
      case 'undo-change':
        if (undoState) {
          api.load(undoState);
          api.toast('Returned to the moment before your change.');
        }
        break;
      default:
        return false;
    }
    return true;
  }
  return { action, update, forgetUndo };
}
