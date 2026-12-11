import { act, allocate, createGame, endTurn, getGameState, travel } from '@counterplay/game';
import { baselineDecision } from './baseline.js';
import { nextDecision, survivorMessage, travelDecisions } from './decisions.js';

/** Pacing presets in milliseconds. Zero delay runs scripted decisions immediately. */
export const PRACTICE_PRESETS = Object.freeze({
  fast: Object.freeze({ humanMs: 8_000, scriptMs: 0 }),
  normal: Object.freeze({ humanMs: 20_000, scriptMs: 250 }),
  deliberate: Object.freeze({ humanMs: 45_000, scriptMs: 750 }),
});

/** Resolve combat to Wait, travel by shortest delay, and allocation by the most even split. */
export function practiceFallback(decision) {
  if (decision.task === 'action') {
    return decision.options.findIndex(option => option.action.type === 'wait');
  }
  if (decision.task === 'travel') {
    const shortest = Math.min(...decision.options.map(option => option.delay));
    return decision.options.findIndex(option => option.delay === shortest);
  }
  const splits = decision.options.map(option => Object.values(option.allocations));
  const spreads = splits.map(split => Math.max(...split) - Math.min(...split));
  const evenest = Math.min(...spreads);
  const extraFirst = Math.max(...splits.filter((_, index) => spreads[index] === evenest).map(([first]) => first));
  return splits.findIndex(([first], index) => spreads[index] === evenest && first === extraFirst);
}

function practiceScript(decision) {
  if (decision.task === 'action') return baselineDecision(decision);
  return { choice: practiceFallback(decision), message: '' };
}

function validatePacing({ humanMs, scriptMs }) {
  if (!Number.isInteger(humanMs) || humanMs < 1_000 || humanMs > 120_000) {
    throw Error('Human deadline must be between 1 and 120 seconds.');
  }
  if (!Number.isInteger(scriptMs) || scriptMs < 0 || scriptMs > 10_000) {
    throw Error('Scripted response delay must be between 0 and 10 seconds.');
  }
  return { humanMs, scriptMs };
}

/**
 * Run one browser-local campaign with an injected millisecond clock. The caller schedules
 * tick(token) for the current wake; commands synchronize with that same clock before use.
 * Only the selected survivor’s observation, messages and decisions leave the session.
 */
export function createPracticeSession({ seed, seat, pacing, now, script = practiceScript }) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw Error('Choose a valid seed.');
  const game = createGame(seed);
  const player = game.units.find(unit => unit.id === seat && unit.side === 'humans');
  if (!player) throw Error('Choose a survivor seat.');
  const immune = game.units.find(unit => unit.immune).name;
  let settings = validatePacing(pacing);
  let pending;
  let serial = 0;
  let travelQueue = [];
  let destinations = {};
  let waitingSince = now();
  let eventsRead = 0;
  const messages = [];
  const log = [];
  const stats = { combatOffers: 0, travelOffers: 0, timeouts: 0, waitingMs: 0 };

  function collectEvents() {
    for (const event of game.events.slice(eventsRead)) {
      if (!event.audience.includes(seat)) continue;
      const { city, turn, text, views } = event;
      log.push({ city, turn, text: views[seat] ?? text });
    }
    eventsRead = game.events.length;
  }

  function messagesFor(actor) {
    return messages.filter(message => message.recipients.includes(actor)).map(({ recipients, ...message }) => message);
  }

  function apply(decision, { choice, message }, time, human = false, expired = false) {
    const option = decision.options[choice];
    const delivery = survivorMessage(game, decision.actor, message, messages.length + 1);
    if (delivery) {
      messages.push(delivery);
      if (delivery.recipients.includes(seat)) {
        const sender = game.units.find(unit => unit.id === delivery.actor);
        log.push({ city: delivery.city, turn: delivery.turn, text: `${sender.name}: ${delivery.text}` });
      }
    }
    if (human) {
      waitingSince = time;
      if (expired) stats.timeouts++;
      if (expired || decision.task === 'travel' || option.action.type === 'wait') {
        const status = expired ? 'Time expired. Applied' : 'Committed';
        log.push({
          city: player.city,
          turn: game.cities[player.city].turn,
          text: `${status} ${practiceOptionLabel(option, decision.observation)}.`,
        });
      }
    }
    if (decision.task === 'travel') {
      destinations[decision.actor] = option.city;
      if (travelQueue.length === 0) {
        travel(game, destinations);
        destinations = {};
      }
    } else if (decision.task === 'allocate') {
      allocate(game, option.allocations);
    } else {
      act(game, option.unitId, option.action);
    }
    collectEvents();
  }

  function stopWaiting(time) {
    if (waitingSince !== null) stats.waitingMs += time - waitingSince;
    waitingSince = null;
  }

  function runScript(decision, time) {
    const response = script(structuredClone({ ...decision, messages: messagesFor(decision.actor) }));
    apply(decision, response, time);
  }

  function openNext() {
    while (game.phase !== 'finished') {
      let decision;
      if (game.phase === 'travel') {
        // The pending offer owns the queue head. Travel applies only after the final commit.
        if (!travelQueue.length) travelQueue = travelDecisions(game);
        decision = travelQueue.shift();
      } else {
        decision = nextDecision(game);
        if (decision.advanceCity) {
          endTurn(game, decision.advanceCity);
          collectEvents();
          continue;
        }
      }
      const human = decision.actor === seat;
      const budget = human ? settings.humanMs : settings.scriptMs;
      const time = now();
      if (human || budget > 0) {
        pending = { token: ++serial, decision, human, budget, due: time + budget, saved: null };
        if (human) {
          stopWaiting(time);
          if (decision.task === 'travel') stats.travelOffers++;
          else stats.combatOffers++;
        }
        return;
      }
      runScript(decision, time);
    }
    stopWaiting(now());
  }

  function settleDue(time) {
    if (!pending || time < pending.due) return false;
    const { decision, human, saved } = pending;
    pending = undefined;
    if (human) {
      apply(decision, saved ?? { choice: practiceFallback(decision), message: '' }, time, true, true);
    } else {
      runScript(decision, time);
    }
    return true;
  }

  function waitingFor(observation) {
    if (pending.decision.task === 'allocate') return 'Infected allocation';
    if (pending.decision.task === 'action' && observation) {
      const unit = observation.units.find(unit => unit.id === pending.decision.unitId);
      if (unit) return unit.name;
    }
    return 'Another decision';
  }

  function timing() {
    const time = now();
    const waitingMs = waitingSince === null ? 0 : time - waitingSince;
    return { remainingMs: pending ? Math.max(0, pending.due - time) : 0, waitingMs, totalWaitingMs: stats.waitingMs + waitingMs };
  }

  openNext();

  return {
    /** Read continuously changing numbers without rebuilding the board or the forms. */
    timing,
    /** Read a detached, seat-scoped snapshot for rendering. */
    view() {
      const observation = player.status === 'active' ? getGameState(game, seat) : null;
      const offer = pending?.human && {
        id: pending.token,
        task: pending.decision.task,
        budgetMs: pending.budget,
        options: pending.decision.options,
        fallback: practiceFallback(pending.decision),
        saved: pending.saved,
      };
      const waiting = pending && !pending.human && { label: waitingFor(observation), budgetMs: pending.budget };
      const { id, name, hp, maxHP, ammo, medkits, city, status, moved, acted } = player;
      return structuredClone({
        seed, immune, stage: game.stage, version: game.version, outcome: game.outcome, settings,
        player: { id, name, hp, maxHP, ammo, medkits, city, status, moved, acted },
        observation, offer, waiting,
        wake: pending && { token: pending.token, at: pending.due },
        log: log.slice(-16),
        stats: { ...stats, waitingMs: timing().totalWaitingMs },
      });
    },
    /** Ignore duplicate or stale callbacks. A new decision starts with a fresh window. */
    tick(token) {
      const time = now();
      if (token !== pending?.token || !settleDue(time)) return false;
      openNext();
      return true;
    },
    /** Change future decisions' settings, preserving the budget of a live decision. */
    setPacing(pacing) {
      const time = now();
      const next = validatePacing(pacing);
      const settled = settleDue(time);
      settings = next;
      if (settled) openNext();
    },
    /** Apply a save, clear or final command for the identified human offer. */
    command(id, kind, selection) {
      const time = now();
      if (settleDue(time)) {
        openNext();
        return false;
      }
      if (!pending?.human || id !== pending.token) return false;
      if (kind === 'clear') {
        pending.saved = null;
        return true;
      }
      if (kind !== 'save' && kind !== 'commit') return false;
      const { choice, message } = selection ?? {};
      if (!Number.isInteger(choice) || !pending.decision.options[choice] || typeof message !== 'string' || message.length > 500) {
        return false;
      }
      if (kind === 'save') {
        pending.saved = { choice, message };
      } else {
        const { decision } = pending;
        pending = undefined;
        apply(decision, { choice, message }, time, true);
        openNext();
      }
      return true;
    },
  };
}

/** Describe an offered choice from the same observation used to generate it. */
export function practiceOptionLabel(option, observation) {
  if ('city' in option) return `Travel to ${option.city}`;
  const action = option.action;
  switch (action.type) {
    case 'wait': return 'Wait';
    case 'move': return `Move to (${action.x}, ${action.y})`;
    case 'attack': {
      const target = observation.units.find(unit => unit.id === action.target);
      return `${action.weapon === 'ranged' ? 'Shoot' : 'Strike'} ${target.name} at (${target.x}, ${target.y})`;
    }
    case 'heal': return 'Use medkit';
    case 'loot': return 'Collect supplies';
    case 'extract': return observation.stage === 2 ? 'Enter hospital' : 'Extract';
  }
}
