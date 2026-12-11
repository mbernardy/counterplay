import { PRACTICE_PRESETS, createPracticeSession, practiceOptionLabel } from '@counterplay/runner/practice';
import { RULES, key } from '@counterplay/game';

const byId = id => document.getElementById(id);
const now = () => performance.now();
const seconds = ms => `${Number((ms / 1000).toFixed(3))} s`;
const elapsed = ms => {
  const whole = Math.floor(ms / 1000);
  return whole >= 60 ? `${Math.floor(whole / 60)}m ${whole % 60}s` : `${Math.floor(ms / 100) / 10} s`;
};
const statusText = {
  extracted: 'Extracted · awaiting the next stage',
  traveling: 'In transit · awaiting arrival',
  dead: 'Fallen · your seat is out',
  abandoned: 'Survived · your seat left the campaign',
};
let session;
let view;
let wakeTimer;
let draft = null;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function bindPacing(prefix) {
  const preset = byId(`${prefix}-preset`);
  const human = byId(`${prefix}-human`);
  const script = byId(`${prefix}-script`);
  const read = () => ({
    humanMs: Math.round(human.valueAsNumber * 1000),
    scriptMs: Math.round(script.valueAsNumber * 1000),
  });
  function identifyPreset() {
    const current = read();
    preset.value = Object.keys(PRACTICE_PRESETS).find(name =>
      PRACTICE_PRESETS[name].humanMs === current.humanMs && PRACTICE_PRESETS[name].scriptMs === current.scriptMs
    ) ?? 'custom';
  }
  function write({ humanMs, scriptMs }) {
    human.value = humanMs / 1000;
    script.value = scriptMs / 1000;
    identifyPreset();
  }
  preset.addEventListener('change', () => write(PRACTICE_PRESETS[preset.value]));
  human.addEventListener('input', identifyPreset);
  script.addEventListener('input', identifyPreset);
  return { read, write };
}

const setupPacing = bindPacing('setup');
const livePacing = bindPacing('live');

function labelChoice(index) {
  return practiceOptionLabel(view.offer.options[index], view.observation);
}

function selectDraft(choice) {
  draft = choice;
  updateDraft();
}

function updateDraft() {
  const { saved, fallback } = view.offer;
  byId('draft').textContent = draft === null ? 'Choose an option' : labelChoice(draft);
  const next = saved
    ? `${labelChoice(saved.choice)} · Saved${saved.message ? ` — “${saved.message}”` : ''}`
    : `${labelChoice(fallback)} · Default`;
  if (byId('next-move').textContent !== next) byId('next-move').textContent = next;
  byId('next-status').classList.toggle('is-saved', Boolean(saved));
  byId('save').disabled = draft === null;
  byId('commit').disabled = draft === null;
  // Retain focus when the user clears a save through the keyboard.
  byId('clear').setAttribute('aria-disabled', String(!saved));
  for (const node of byId('campaign').querySelectorAll('[data-choice]')) {
    const selected = Number(node.dataset.choice) === draft;
    node.setAttribute('aria-pressed', String(selected));
  }
}

function bindChoice(node, index) {
  const { id } = view.offer;
  node.type = 'button';
  node.dataset.choice = index;
  node.addEventListener('click', () => {
    if (view?.offer?.id === id) selectDraft(index);
  });
}

function renderChoices() {
  const nodes = view.offer.options.map((option, index) => {
    const button = element('button', 'choice', labelChoice(index));
    if (view.offer.task === 'travel') {
      const delay = option.delay ? `+${option.delay} ${option.delay === 1 ? 'turn' : 'turns'}` : 'Immediate arrival';
      button.append(element('span', 'choice-detail', delay));
    }
    bindChoice(button, index);
    return button;
  });
  byId('choices').replaceChildren(...nodes);
}

function tileContents({ supply, unit, wall, exit, legalMove, visible }) {
  if (unit) {
    const text = unit.side === 'humans' ? unit.name[0] : unit.kind === 'runner' ? 'R' : 'S';
    const side = unit.id === view.player.id ? 'self' : unit.side === 'humans' ? 'ally' : 'enemy';
    const token = element('span', `unit ${side}`, text);
    if (unit.immune) token.append(element('sup', 'immune', '✦'));
    return token;
  }
  if (supply) return element('span', 'supply', supply.type === 'ammo' ? '▤' : '+');
  if (wall) return element('span', 'wall-mark');
  if (exit) return element('span', 'exit-mark', '↓');
  if (legalMove) return element('span', 'move-mark');
  if (visible) return element('span', 'ground-mark');
  return null;
}

function axis(label) {
  const node = element('span', 'axis', label);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function renderMap() {
  const { observation, offer } = view;
  const container = byId('map');
  byId('legend').hidden = !observation;
  const enemies = observation?.units.filter(unit => unit.side === 'infected') ?? [];
  byId('contacts').hidden = !enemies.length;
  byId('contacts').replaceChildren(...enemies.map(unit => element('li', '', `${unit.name} · ${unit.hp}/${unit.maxHP} HP · (${unit.x}, ${unit.y})`)));
  if (!observation) {
    container.replaceChildren(element('p', 'no-map', view.outcome ? 'Campaign complete' : 'No live field view for this seat.'));
    return;
  }
  const { city, units, exits } = observation;
  const tiles = new Map(units.map(unit => [key(unit.x, unit.y), unit]));
  const supplies = new Map(city.supplies.map(supply => [key(supply.x, supply.y), supply]));
  const open = new Set(observation.visible);
  const objectives = new Set(exits.map(exit => key(exit.x, exit.y)));
  const moves = new Map();
  const attacks = new Map();
  if (offer?.task === 'action') offer.options.forEach(({ action }, index) => {
    if (action.type === 'move') moves.set(key(action.x, action.y), index);
    if (action.type === 'attack' && !attacks.has(action.target)) attacks.set(action.target, index);
  });
  const board = element('div', 'tactical-map');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', `${city.name} tactical board. Coordinates are x, y. Legal choices are also listed beside the board.`);
  board.append(axis('y/x'));
  for (let x = 0; x < RULES.size; x++) board.append(axis(x));
  for (let y = 0; y < RULES.size; y++) {
    board.append(axis(y));
    for (let x = 0; x < RULES.size; x++) {
      const position = key(x, y);
      const unit = tiles.get(position);
      const supply = supplies.get(position);
      const visible = open.has(position);
      const wall = city.walls.includes(position);
      const exit = objectives.has(position);
      const legalMove = moves.has(position);
      const choice = moves.get(position) ?? attacks.get(unit?.id);
      const label = [
        `(${x}, ${y})`, unit && `${unit.name}${unit.immune ? ', immune' : ''}, ${unit.hp} HP`,
        supply?.type, wall && 'Wall', exit && (observation.stage === 2 ? 'Hospital' : 'Exit'), !visible && 'Out of sight',
      ].filter(Boolean).join(' · ');
      const tile = element(choice === undefined ? 'div' : 'button', 'tile');
      tile.title = label;
      tile.classList.toggle('fog', !visible);
      tile.classList.toggle('wall', wall);
      tile.classList.toggle('exit', exit);
      tile.classList.toggle('legal-move', legalMove);
      tile.classList.toggle('target', attacks.has(unit?.id));
      if (choice !== undefined) {
        bindChoice(tile, choice);
        tile.setAttribute('aria-label', labelChoice(choice));
      } else {
        tile.setAttribute('role', 'img');
        tile.setAttribute('aria-label', label);
      }
      const content = tileContents({ supply, unit, wall, exit, legalMove, visible });
      if (content) {
        content.setAttribute('aria-hidden', 'true');
        tile.append(content);
      }
      board.append(tile);
    }
  }
  container.replaceChildren(board);
}

function renderField() {
  const { player, observation, outcome } = view;
  byId('stage').textContent = `STAGE ${view.stage + 1} / 3 · SEED ${view.seed}`;
  byId('city').textContent = player.city;
  byId('objective').textContent = view.immune === player.name
    ? 'You’re immune. Reach the San Francisco hospital.'
    : `Escort ${view.immune}, the immune survivor, to the San Francisco hospital.`;
  byId('survivor').textContent = `${player.name}${view.immune === player.name ? ' ✦' : ''}`;
  const phase = observation?.city.phase === 'humans' ? 'Survivors' : 'Infected';
  byId('field-status').textContent = player.status === 'active'
    ? outcome ? 'Final field view' : observation.phase === 'allocation' ? 'Deployment' : `Turn ${observation.city.turn} · ${phase}`
    : statusText[player.status];
  byId('gear').replaceChildren(...[
    ['HP', `${player.hp}/${player.maxHP}`], ['Ammo', player.ammo], ['Medkits', player.medkits],
  ].map(([label, value]) => {
    const stat = element('div');
    stat.append(element('dt', '', label), element('dd', '', value));
    return stat;
  }));
  byId('economy').textContent = player.status === 'active' && !outcome
    ? `Move ${player.moved ? 'spent' : 'available'} · Action ${player.acted ? 'spent' : 'available'} · ${view.stage === 2 ? 'Hospital at (4, 9) and (5, 9)' : 'Extract on the southern edge'}`
    : '';
  renderMap();
}

function renderLog() {
  const rows = view.log.toReversed().map(event => {
    const li = element('li');
    li.append(element('span', 'log-place', `${event.city} · T${event.turn}`), element('span', '', event.text));
    return li;
  });
  byId('log').replaceChildren(...(rows.length ? rows : [element('li', 'muted', 'No activity observed yet.')]));
}

function renderDecision() {
  const { offer, outcome, waiting, settings } = view;
  const title = byId('decision-title');
  const kicker = byId('decision-kicker');
  const detail = byId('decision-detail');
  const clockLabel = byId('clock-label');
  byId('composer').hidden = !offer;
  byId('time-track').hidden = !offer;
  byId('quick-decision').hidden = Boolean(outcome);
  byId('jump-decision').hidden = !offer;

  if (outcome) {
    kicker.textContent = 'CAMPAIGN COMPLETE';
    title.textContent = { humans: 'Survivors win', infected: 'Infected win', neither: 'Campaign ended' }[outcome.winner];
    detail.textContent = outcome.reason;
    clockLabel.textContent = '';
  } else if (offer) {
    kicker.textContent = offer.task === 'travel' ? 'TRAVEL' : 'COMBAT';
    title.textContent = offer.task === 'travel' ? 'Choose a route' : 'Your move';
    const next = settings.humanMs !== offer.budgetMs ? ` Future offers use ${seconds(settings.humanMs)}.` : '';
    detail.textContent = `This offer has ${seconds(offer.budgetMs)}.${next}`;
    clockLabel.textContent = 'remaining';
    updateDraft();
  } else {
    kicker.textContent = 'CAMPAIGN IN PROGRESS';
    title.textContent = 'Waiting';
    const next = settings.scriptMs !== waiting.budgetMs ? ` Future scripted decisions use ${seconds(settings.scriptMs)}.` : '';
    detail.textContent = `${waiting.label} · ${seconds(waiting.budgetMs)} simulated response delay.${next}`;
    clockLabel.textContent = 'waiting';
  }
  const script = settings.scriptMs ? seconds(settings.scriptMs) : 'instant';
  byId('pacing-summary').textContent = `${seconds(settings.humanMs)} / ${script}`;
  byId('combat-offers').textContent = view.stats.combatOffers;
  byId('travel-offers').textContent = view.stats.travelOffers;
  byId('timeouts').textContent = view.stats.timeouts;
}

function tickDisplay() {
  if (!session) return;
  const { remainingMs, waitingMs, totalWaitingMs } = session.timing();
  const clockText = view.offer ? `${Math.ceil(remainingMs / 1000)} s` : view.waiting ? elapsed(waitingMs) : '';
  if (byId('clock-number').textContent !== clockText) byId('clock-number').textContent = clockText;
  const quickText = view.offer ? `Your turn · ${clockText}` : `Waiting · ${clockText}`;
  if (byId('quick-clock').textContent !== quickText) byId('quick-clock').textContent = quickText;
  byId('time-fill').style.transform = `scaleX(${view.offer ? remainingMs / view.offer.budgetMs : 0})`;
  byId('time-track').classList.toggle('urgent', remainingMs <= 3000);
  const totalText = elapsed(totalWaitingMs);
  if (byId('total-wait').textContent !== totalText) byId('total-wait').textContent = totalText;
}

function scheduleWake() {
  clearTimeout(wakeTimer);
  if (!view.wake) return;
  const owner = session;
  const { token, at } = view.wake;
  wakeTimer = setTimeout(() => {
    if (owner !== session) return;
    if (session.tick(token)) paint();
    else if (view.wake?.token === token) scheduleWake();
  }, Math.max(0, Math.ceil(at - now())));
}

function paint() {
  const previous = view;
  const focus = document.activeElement;
  view = session.view();
  const newOffer = previous?.offer?.id !== view.offer?.id;
  const newState = !previous || previous.wake?.token !== view.wake?.token;
  if (newOffer) {
    draft = null;
    byId('message').value = '';
    if (view.offer) renderChoices();
  }
  if (newState) {
    renderField();
    renderLog();
  }
  renderDecision();
  tickDisplay();
  scheduleWake();

  if (newOffer || (!previous?.outcome && view.outcome)) {
    const title = byId('decision-title');
    byId('decision-announcement').textContent = `${title.textContent}. ${byId('decision-detail').textContent}`;
    if (focus?.matches('[data-choice]') || byId('composer').contains(focus)) title.focus({ preventScroll: true });
  }
}

function start(seed, seat, pacing) {
  session = createPracticeSession({ seed, seat, pacing, now });
  view = undefined;
  draft = null;
  livePacing.write(pacing);
  byId('pacing-feedback').textContent = '';
  byId('setup').hidden = true;
  byId('campaign').hidden = false;
  paint();
  byId('city').focus();
}

byId('setup-form').addEventListener('submit', event => {
  event.preventDefault();
  start(byId('seed').valueAsNumber, byId('seat').value, setupPacing.read());
});
byId('restart').addEventListener('click', () => start(view.seed, view.player.id, view.settings));
byId('jump-decision').addEventListener('click', () => byId('decision-title').focus());
byId('back-setup').addEventListener('click', () => {
  setupPacing.write(view.settings);
  clearTimeout(wakeTimer);
  session = undefined;
  view = undefined;
  byId('campaign').hidden = true;
  byId('setup').hidden = false;
  byId('setup-title').focus();
});

byId('pacing-form').addEventListener('submit', event => {
  event.preventDefault();
  session.setPacing(livePacing.read());
  paint();
  byId('pacing-feedback').textContent = 'Settings applied to future decisions.';
});

for (const kind of ['save', 'clear', 'commit']) {
  byId(kind).addEventListener('click', () => {
    const offer = view.offer;
    if (!offer || (kind === 'clear' && !offer.saved)) return;
    session.command(offer.id, kind, { choice: draft, message: byId('message').value.trim() });
    paint();
  });
}

setInterval(tickDisplay, 100);
