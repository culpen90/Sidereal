import {
  FLIGHT_BODIES,
  primaryFromBody,
  LANDABLE,
  descentTelemetry,
  MISSIONS,
  NODES,
  DIRECTIONS,
  FUEL_MASS,
  startFlight,
  elements,
  remainingDV,
  impulse,
  coast,
  preview,
  guidance,
  advanceFlight,
  queueBurn,
  missionProgress,
  validFlight,
} from './flight-dynamics.js';
import { flightChart } from './flight-chart.js';
import { icon } from './icons.js';

const pref = 'sidereal.flight.v1.';
const whole = (n) => Math.round(n).toLocaleString('en-US');
const altitude = (r, b) => (Number.isFinite(r) ? whole(r - b.radius) + ' km' : 'Escape');
function duration(seconds) {
  if (!Number.isFinite(seconds)) return 'Unavailable';
  const n = Math.max(0, Math.round(seconds)),
    d = Math.floor(n / 86400),
    h = Math.floor(n / 3600) % 24,
    m = Math.floor(n / 60) % 60;
  if (d) return d + 'd ' + h + 'h ' + m + 'm';
  if (h) return h + 'h ' + m + 'm';
  return m + 'm ' + String(n % 60).padStart(2, '0') + 's';
}
const read = (k) => {
  try {
    return localStorage.getItem(pref + k);
  } catch (_) {
    return null;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(pref + k, v);
  } catch (_) {}
};
const optionList = (select, entries) =>
  Object.entries(entries).forEach(([k, v]) => select.add(new Option(v, k)));

export function mountFlight(host, options = {}) {
  if (!document.querySelector('[data-flight-css]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./flight.css', import.meta.url).href;
    css.dataset.flightCss = '';
    document.head.appendChild(css);
  }
  const bodies = { ...FLIGHT_BODIES };
  const custom = primaryFromBody(options.body);
  if (custom) bodies[custom.id] = custom;
  let body = bodies[String(options.bodyId || custom?.id || 'earth').toLowerCase()] || bodies.earth;
  let state,
    warp = 1,
    paused = false,
    suspended = false,
    destroyed = false,
    prev = 0,
    lastDraw = 0,
    lastSave = 0,
    frame;
  let resetArmed = false,
    notice = '',
    lastComplete,
    previousBurns,
    previousStatus;

  const metric = (label, id) => `<div><dt>${label}</dt><dd data-f="${id}"></dd></div>`;
  const tool = (name, label, shape) =>
    `<button type="button" data-f="${name}" title="${label}" aria-label="${label}">${icon(shape)}</button>`;
  host.innerHTML = `
    <div class="fd">
      <header class="fd-heading"><h1>Flight deck</h1>
        <label class="fd-body-control"><span>Primary body</span><select data-f="body"></select></label></header>
      <div class="fd-columns"><div class="fd-main">
        <section class="fd-map-card">
          <header class="fd-map-header"><div><div class="fd-kicker fd-amber" data-f="plotTitle">ORBITAL TRACK</div>
            <h2 data-f="orbitName"></h2></div><div class="fd-clock"><span>FLIGHT TIME</span><b data-f="clock"></b></div></header>
          <canvas class="fd-map" data-f="chart" aria-label="Orbital flight map. Drag to rotate the view"></canvas>
          <div class="fd-map-foot" data-f="mapFoot"><div class="fd-legend"><span class="fd-active">Orbit</span><span class="fd-plan">Planned</span><span class="fd-target" data-f="targetLegend">Target</span></div>
            <div class="fd-map-tools">${tool('zoomOut', 'Zoom out', 'minus')}${tool('recenter', 'Reset camera', 'focus')}${tool('zoomIn', 'Zoom in', 'plus')}</div></div>
        </section>
        <div class="fd-timebar"><div class="fd-time-controls">${tool('pause', 'Pause flight', 'pause')}
          <label><span>Time warp</span><select data-f="warp" aria-label="Flight time warp">
            <option value="1">1×</option><option value="10">10×</option><option value="60">60×</option>
            <option value="300">300×</option><option value="1800">1,800×</option></select></label></div>
          <span data-f="status" class="fd-status"></span></div>
        <section class="fd-mission fd-panel">
          <div class="fd-panel-header"><h3>${icon('flight')}Flight plan</h3>
            <select data-f="mission" aria-label="Flight mode"></select></div>
          <p class="fd-objective" data-f="objective"></p><p class="fd-sub" data-f="instruction"></p>
          <div class="fd-mission-buttons"><button type="button" data-f="speedUp">${icon('plus')}Speed up</button>
            <button type="button" data-f="slowDown">${icon('minus')}Slow down</button>
            <button type="button" data-f="guide">${icon('focus')}Load guidance</button>
            <button type="button" data-f="restart">${icon('rewind')}Restart flight</button>
            <button type="button" data-f="keep" hidden>Keep flying</button></div>
        </section>
      </div><div class="fd-side">
        <section class="fd-panel fd-state">
          <div class="fd-panel-header"><h3>${icon('activity')}Flight telemetry</h3></div>
          <dl class="fd-metrics">${metric('Altitude', 'alt')}${metric('Speed', 'speed')}${metric('Apoapsis', 'ap')}${metric('Periapsis', 'pe')}${metric('Inclination', 'inc')}${metric('Orbital period', 'period')}</dl>
          <div class="fd-tank"><div><span>Propellant</span><b data-f="fuel"></b></div><div class="fd-fuel-track"><div data-f="fuelBar"></div></div>
            <small data-f="dv"></small></div>
        </section>
        <section class="fd-panel fd-maneuver" data-f="landerPanel" hidden>
          <div class="fd-panel-header"><h3>${icon('sliders')}Descent engine</h3></div>
          <div class="fd-inputs"><label>Engine mode<select data-f="engine">
            <option value="off">Engine off</option><option value="manual">Manual throttle</option><option value="auto">Descent guidance</option>
          </select></label><label>Attitude<select data-f="attitude"><option value="brake">Brake drift</option><option value="vertical">Vertical thrust</option></select></label>
          <label class="fd-wide">Throttle command <strong data-f="powerVal"></strong>
            <input type="range" min="0" max="100" step="1" value="35" data-f="power" aria-label="Descent throttle"></label></div>
          <div class="fd-projection"><span>Engine output</span><b data-f="output"></b></div>
        </section>
        <section class="fd-panel fd-maneuver" data-f="burnPanel">
          <div class="fd-panel-header"><h3>${icon('sliders')}Maneuver planner</h3></div>
          <div class="fd-inputs"><label>Direction<select data-f="dir"></select></label>
            <label>Burn point<select data-f="node"></select></label>
            <label class="fd-wide">Velocity change <span class="fd-unit">m/s</span>
              <input type="number" data-f="amount" inputmode="decimal" min="0.1" max="3000" value="100" step="any" aria-label="Velocity change in meters per second"></label></div>
          <div class="fd-projection"><span data-f="predictionLabel">Predicted orbit</span><b data-f="prediction"></b></div>
          <button type="button" data-f="execute" class="fd-execute">${icon('flight')}<span data-f="executeLabel"></span></button>
          <button type="button" data-f="cancel" class="fd-cancel" hidden>Cancel scheduled burn</button>
          <p class="fd-notice" data-f="notice" aria-live="polite"></p>
        </section>
      </div></div>
      <details class="fd-model"><summary>Flight model</summary><p>Orbital flight uses a local two-body gravity field with impulsive maneuvers, Keplerian coasts and surface interception. Stations follow a circular orbit. The spacecraft carries 1,320 kg of propellant at launch, has a dry mass of 2,400 kg and an effective specific impulse of 450 s.</p><p>Surface landing uses continuous thrust, changing vehicle mass and local gravity above a smooth airless sphere. Touchdown requires a vertical speed at or below 2.5 m/s and a horizontal speed at or below 1 m/s.</p></details>
      <button type="button" class="fd-exit" data-f="exit">${icon('left')}Observatory</button>
    </div>`;
  const refs = Object.fromEntries(
    Array.from(host.querySelectorAll('[data-f]'), (el) => [el.dataset.f, el]),
  );
  Object.values(bodies).forEach((b) => refs.body.add(new Option(b.name, b.id)));
  optionList(refs.dir, DIRECTIONS);
  const chart = flightChart(refs.chart);
  function save() {
    if (!state) return;
    write(
      body.id + '/' + state.mission,
      JSON.stringify({
        bodyRadius: body.radius,
        mu: body.mu,
        state,
        ...(state.mission === 'free' ? { warp, paused } : {}),
      }),
    );
    write(body.id + '/mission', state.mission);
  }
  function log(event) {
    options.onEvent?.(event);
    window.dispatchEvent(new CustomEvent('sidereal-flight-event', { detail: event }));
  }
  function load(mission, reset = false) {
    const slot = mission || read(body.id + '/mission') || 'free';
    const available = { ...MISSIONS };
    if (!LANDABLE.includes(body.id)) delete available.landing;
    refs.mission.replaceChildren();
    optionList(refs.mission, available);
    const selected = Object.prototype.hasOwnProperty.call(available, slot) ? slot : 'free';
    let stored = null;
    if (!reset)
      try {
        stored = JSON.parse(read(body.id + '/' + selected));
      } catch (_) {}
    // A modified primary can invalidate an older orbital state.
    const resume =
      stored &&
      Math.abs(stored.bodyRadius / body.radius - 1) < 1e-6 &&
      Math.abs(stored.mu / body.mu - 1) < 1e-6 &&
      stored.state?.mission === selected &&
      validFlight(stored.state, body);
    state = resume ? stored.state : startFlight(body, selected);
    refs.body.value = body.id;
    refs.mission.value = selected;
    refs.dir.value = 'prograde';
    refs.node.replaceChildren();
    optionList(refs.node, NODES);
    if (selected === 'free') refs.node.querySelector('[value="transfer"]').remove();
    refs.node.value = 'now';
    refs.amount.value = '100';
    warp = 1;
    if (selected === 'free') {
      const choices = Array.from(refs.warp.options, (option) => Number(option.value));
      const period = 2 * Math.PI * Math.sqrt(state.startRadius ** 3 / body.mu);
      const target = period / 30;
      warp = resume && choices.includes(stored.warp)
        ? stored.warp
        : choices.reduce((a, b) =>
            Math.abs(Math.log(b / target)) < Math.abs(Math.log(a / target)) ? b : a,
          );
    }
    refs.warp.value = String(warp);
    paused = !!(resume && selected === 'free' && stored.paused);
    resetArmed = false;
    notice = '';
    prev = 0;
    lastComplete = state.complete;
    previousBurns = state.burns;
    previousStatus = state.status;
    chart.reset();
    save();
    render();
  }
  function burnPlan() {
    if (state.status !== 'flying' || state.mission === 'landing') return null;
    if (!state.pending)
      return preview(state, body, refs.dir.value, Number(refs.amount.value), refs.node.value);
    const at = { ...state, pending: null },
      delay = Math.max(0, state.pending.time - state.time);
    coast(at, body, delay);
    if (at.status !== 'flying') return null;
    const delta = impulse(at, state.pending.dir, state.pending.amount);
    return { point: at.r, delay, delta, orbit: elements(at.r, at.v, body.mu) };
  }
  function updateMission(progress) {
    let objective, instruction;
    const free = state.mission === 'free';
    if (state.status === 'landed') {
      objective = 'Soft touchdown';
      instruction =
        'Landed at ' +
        duration(state.time) +
        ' with ' +
        whole(state.fuel) +
        ' kg of propellant remaining.';
    } else if (state.status === 'impact') {
      objective = 'Surface contact';
      instruction =
        'Telemetry ended at ' +
        duration(state.time) +
        '. Restart the flight to launch a fresh vehicle.';
    } else if (free) {
      objective = '';
      instruction = notice || 'Speed up to raise the far side of your orbit, or slow down to bring it closer.';
    } else if (state.complete) {
      objective = {
        relay: 'Relay orbit established',
        survey: 'Survey orbit established',
        station: 'Rendezvous complete',
      }[state.mission];
      instruction =
        'Mission complete in ' +
        duration(state.completedAt ?? state.time) +
        ' with ' +
        whole(state.fuel) +
        ' kg of propellant aboard.';
    } else if (state.mission === 'landing') {
      objective = 'Land softly on ' + body.name;
      instruction =
        'Touch down below 2.5 m/s vertically and 1 m/s sideways. Set manual throttle or engage descent guidance to brake for landing.';
    } else if (state.mission === 'survey') {
      objective = 'Reach ' + state.targetInclination.toFixed(1) + '° inclination';
      instruction =
        'Burn normal at the ascending node to tilt the orbital plane. Keep periapsis above the surface.';
    } else if (state.mission === 'station') {
      objective = 'Meet the station at ' + altitude(state.targetRadius, body);
      instruction =
        'Range ' +
        whole(progress.distance) +
        ' km · Relative speed ' +
        whole(progress.relativeSpeed) +
        ' m/s. Match the station’s circular orbit at its transfer window.';
    } else {
      objective = 'Deploy a relay at ' + altitude(state.targetRadius, body);
      instruction = progress.nearTarget
        ? 'Coast to apoapsis and burn prograde to circularize the orbit.'
        : 'Raise apoapsis to the target ring with a prograde burn, then circularize at the top of the orbit.';
    }
    refs.objective.textContent = objective;
    refs.objective.hidden = !objective;
    refs.instruction.setAttribute('aria-live', free ? 'polite' : 'off');
    if (refs.instruction.textContent !== instruction) refs.instruction.textContent = instruction;
    refs.speedUp.hidden = refs.slowDown.hidden = !free;
    refs.speedUp.disabled = refs.slowDown.disabled =
      !free || state.status !== 'flying' || !!state.pending || remainingDV(state) < 1e-8;
    refs.guide.hidden = free;
    const landing = state.mission === 'landing';
    const guideText = landing
      ? state.lander.mode === 'auto'
        ? 'Guidance engaged'
        : 'Engage descent guidance'
      : 'Load guidance';
    if (refs.guide.textContent !== guideText) refs.guide.innerHTML = icon('focus') + guideText;
    refs.guide.disabled =
      state.status !== 'flying' ||
      state.complete ||
      !!state.pending ||
      (landing && state.lander.mode === 'auto');
    refs.restart.innerHTML = icon('rewind') + (resetArmed ? 'Confirm restart' : 'Restart flight');
    refs.keep.hidden = !resetArmed;
  }
  function render() {
    const o = elements(state.r, state.v, body.mu),
      plan = burnPlan();
    chart.draw(state, body, o, plan);
    const landing = state.mission === 'landing';
    refs.orbitName.textContent = body.name + (landing ? ' descent' : ' orbit');
    refs.plotTitle.textContent = landing ? 'DESCENT TRACK' : 'ORBITAL TRACK';
    refs.mapFoot.hidden = landing;
    refs.burnPanel.hidden = landing;
    refs.landerPanel.hidden = !landing;
    refs.chart.setAttribute(
      'aria-label',
      landing
        ? 'Powered landing descent and radar altimeter'
        : 'Orbital flight map. Drag to rotate the view',
    );
    refs.clock.textContent = duration(state.time);
    refs.status.textContent =
      state.status === 'impact'
        ? 'Signal lost'
        : state.status === 'landed'
          ? 'On surface'
          : state.pending
            ? 'Burn scheduled'
            : paused
              ? 'Paused'
              : o.bound
                ? 'Coasting'
                : 'Escape trajectory';
    if (landing && state.status === 'flying' && !paused)
      refs.status.textContent = state.lander.mode === 'off' ? 'Free fall' : 'Powered descent';
    if (refs.pause.dataset.paused !== String(paused)) {
      refs.pause.innerHTML = icon(paused ? 'play' : 'pause');
      refs.pause.dataset.paused = String(paused);
    }
    refs.pause.setAttribute('aria-label', paused ? 'Resume flight' : 'Pause flight');
    refs.pause.title = paused ? 'Resume flight' : 'Pause flight';
    refs.pause.disabled = state.status !== 'flying';
    refs.warp.disabled = state.status !== 'flying';
    refs.targetLegend.hidden = state.mission !== 'relay' && state.mission !== 'station';
    refs.alt.textContent = altitude(o.radius, body);
    refs.speed.textContent = o.speed.toFixed(2) + ' km/s';
    refs.ap.textContent = altitude(o.apo, body);
    refs.pe.textContent = altitude(o.peri, body);
    refs.inc.textContent = o.inclination.toFixed(2) + '°';
    refs.period.textContent = o.bound ? duration(o.period) : 'Unbound';
    const alternateLabels = {
      ap: 'Vertical speed',
      pe: 'Horizontal speed',
      inc: 'Local gravity',
      period: 'Engine thrust',
    };
    const orbitLabels = {
      ap: 'Apoapsis',
      pe: 'Periapsis',
      inc: 'Inclination',
      period: 'Orbital period',
    };
    for (const [key, label] of Object.entries(landing ? alternateLabels : orbitLabels))
      refs[key].previousElementSibling.textContent = label;
    if (landing) {
      const t = descentTelemetry(state, body),
        l = state.lander;
      refs.alt.textContent = whole(t.height) + ' m';
      refs.speed.textContent = (o.speed * 1000).toFixed(1) + ' m/s';
      refs.ap.textContent = t.vertical.toFixed(1) + ' m/s';
      refs.pe.textContent = t.drift.toFixed(1) + ' m/s';
      refs.inc.textContent = t.gravity.toFixed(2) + ' m/s²';
      refs.period.textContent = ((l.throttle * l.peakThrust) / 1000).toFixed(1) + ' kN';
      refs.engine.value = l.mode;
      refs.attitude.value = l.brake ? 'brake' : 'vertical';
      refs.power.value = l.power;
      refs.powerVal.textContent = l.power + '%';
      refs.output.textContent =
        Math.round(l.throttle * 100) + '% throttle · ' + refs.period.textContent;
      refs.engine.disabled = state.status !== 'flying';
      refs.power.disabled = refs.attitude.disabled = refs.engine.disabled || l.mode !== 'manual';
    }
    refs.fuel.textContent = whole(state.fuel) + ' kg';
    refs.fuelBar.style.width = (100 * state.fuel) / FUEL_MASS + '%';
    refs.dv.textContent = whole(remainingDV(state)) + ' m/s available Δv';
    const waiting = !!state.pending,
      active = state.status === 'flying';
    refs.dir.disabled = refs.node.disabled = refs.amount.disabled = waiting || !active;
    if (waiting) {
      refs.dir.value = state.pending.dir;
      refs.node.value = state.pending.node || 'now';
      refs.amount.value = String(Math.round(state.pending.amount * 10) / 10);
    }
    refs.execute.disabled = !active || (!waiting && (!plan || plan.delta < 1e-8));
    refs.cancel.hidden = !waiting;
    refs.executeLabel.textContent = waiting
      ? 'Warp to burn'
      : plan && plan.delay > 1
        ? 'Schedule burn'
        : 'Execute burn';
    refs.predictionLabel.textContent = waiting
      ? 'Burn in ' + duration(Math.max(0, state.pending.time - state.time))
      : 'Predicted orbit';
    if (!active) refs.prediction.textContent = 'Flight ended';
    else if (!plan) refs.prediction.textContent = 'Burn point unavailable';
    else
      refs.prediction.textContent =
        'AP ' +
        altitude(plan.orbit.apo, body) +
        ' · PE ' +
        altitude(plan.orbit.peri, body) +
        ' · ' +
        plan.orbit.inclination.toFixed(1) +
        '°';
    if (!state.pending && active && plan && Number(refs.amount.value) > remainingDV(state) + 0.01) {
      refs.notice.textContent =
        'Burn limited to ' + whole(plan.delta) + ' m/s by remaining propellant.';
    } else if (active && plan && plan.orbit.peri < body.radius) {
      refs.notice.textContent = 'The predicted trajectory intersects the surface.';
    } else refs.notice.textContent = notice;
    updateMission(missionProgress(state, body));
  }
  function checkEvents() {
    if (state.burns > previousBurns) {
      previousBurns = state.burns;
      notice = 'Burn complete. Orbit updated.';
      log({
        title: 'Maneuver complete',
        detail: body.name + ' · ' + whole(remainingDV(state)) + ' m/s Δv remaining',
      });
      save();
    }
    if (state.complete && !lastComplete) {
      lastComplete = true;
      state.completedAt = state.time;
      notice = 'Mission complete.';
      log({
        title: MISSIONS[state.mission] + ' complete',
        detail: body.name + ' · ' + duration(state.time),
      });
      save();
    }
    if (state.status !== previousStatus) {
      previousStatus = state.status;
      log({
        title: state.status === 'landed' ? 'Soft landing' : 'Surface contact',
        detail: body.name + ' · ' + duration(state.time),
      });
      save();
    }
  }
  function frameLoop(t) {
    if (destroyed) return;
    const dt = prev ? Math.min(0.25, Math.max(0, (t - prev) / 1000)) : 0;
    prev = t;
    if (!suspended && !document.hidden) {
      if (!paused && state.status === 'flying' && dt) {
        advanceFlight(state, body, dt * warp);
        checkEvents();
      }
      if (t - lastDraw >= 66) {
        render();
        lastDraw = t;
      }
      if (t - lastSave >= 4000) {
        save();
        lastSave = t;
      }
    }
    frame = requestAnimationFrame(frameLoop);
  }
  refs.body.onchange = () => {
    save();
    body = bodies[refs.body.value];
    load();
  };
  refs.mission.onchange = () => {
    save();
    load(refs.mission.value);
  };
  refs.restart.onclick = () => {
    if (resetArmed || state.status !== 'flying' || state.complete) load(state.mission, true);
    else {
      resetArmed = true;
      render();
    }
  };
  refs.keep.onclick = () => {
    resetArmed = false;
    render();
  };
  function quickBurn(direction) {
    if (state.mission !== 'free') return;
    const amount = Math.min(200, Math.hypot(...state.v) * 1000 * 0.03);
    if (!queueBurn(state, body, direction, amount, 'now')) return;
    checkEvents();
    const orbit = elements(state.r, state.v, body.mu);
    notice = 'Now flying at ' + orbit.speed.toFixed(2) + ' km/s. ' + (orbit.bound
      ? 'Orbit high point is ' + altitude(orbit.apo, body) + '.'
      : 'Your ship is on an escape trajectory.');
    save();
    render();
  }
  refs.speedUp.onclick = () => quickBurn('prograde');
  refs.slowDown.onclick = () => quickBurn('retrograde');
  refs.guide.onclick = () => {
    if (state.mission === 'landing') {
      state.lander.mode = 'auto';
      save();
      render();
      refs.landerPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const g = guidance(state, body);
    if (!g) {
      notice = 'No solution from this trajectory. Set a manual burn.';
      render();
      return;
    }
    refs.dir.value = g.dir;
    refs.node.value = g.node;
    refs.amount.value = g.amount;
    notice = 'Guidance loaded. Review the projected orbit before committing the burn.';
    render();
    refs.execute.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  refs.execute.onclick = () => {
    if (state.pending) {
      advanceFlight(state, body, Math.max(0, state.pending.time - state.time));
    } else if (queueBurn(state, body, refs.dir.value, Number(refs.amount.value), refs.node.value)) {
      notice = state.pending
        ? 'Maneuver armed. Coast or warp directly to ignition.'
        : 'Burn complete. Orbit updated.';
    }
    checkEvents();
    save();
    render();
  };
  refs.engine.onchange = () => {
    state.lander.mode = refs.engine.value;
    save();
    render();
  };
  refs.attitude.onchange = () => {
    state.lander.brake = refs.attitude.value === 'brake';
    save();
    render();
  };
  refs.power.oninput = () => {
    state.lander.power = Number(refs.power.value);
    render();
  };
  refs.cancel.onclick = () => {
    state.pending = null;
    notice = 'Scheduled burn canceled.';
    save();
    render();
  };
  refs.pause.onclick = () => {
    paused = !paused;
    render();
  };
  refs.warp.onchange = () => {
    warp = Number(refs.warp.value);
    render();
  };
  for (const el of [refs.dir, refs.amount, refs.node])
    el.oninput = () => {
      notice = '';
      render();
    };
  refs.zoomOut.onclick = () => {
    chart.zoom(0.8);
    render();
  };
  refs.zoomIn.onclick = () => {
    chart.zoom(1.25);
    render();
  };
  refs.recenter.onclick = () => {
    chart.reset();
    render();
  };
  refs.exit.hidden = typeof options.onExit !== 'function';
  refs.exit.onclick = () => {
    save();
    options.onExit?.();
  };
  const suspend = () => {
    suspended = true;
    prev = 0;
    save();
  };
  const resume = () => {
    suspended = false;
    prev = 0;
  };
  const visibility = () => {
    prev = 0;
    if (document.hidden) save();
  };
  window.addEventListener('sidereal-suspend', suspend);
  window.addEventListener('sidereal-resume', resume);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', save);
  load();
  frame = requestAnimationFrame(frameLoop);
  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      save();
      chart.destroy();
      window.removeEventListener('sidereal-suspend', suspend);
      window.removeEventListener('sidereal-resume', resume);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', visibility);
      host.innerHTML = '';
    },
  };
}
