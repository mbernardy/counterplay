import assert from 'node:assert/strict';
import test from 'node:test';
import { createPracticeSession, practiceFallback } from '@counterplay/runner/practice';
import { baselineDecision } from '../src/baseline.js';
import { Session } from '../src/session.js';

function fixture(overrides = {}) {
  let time = 0;
  const game = createPracticeSession({
    seed: 0,
    seat: 'h0',
    pacing: { humanMs: 1000, scriptMs: 0 },
    now: () => time,
    ...overrides,
  });
  return {
    ...game,
    setTime: value => { time = value; },
    advance() {
      const { token, at } = game.view().wake;
      time = at;
      assert.equal(game.tick(token), true);
    },
  };
}

function position(view) {
  const { x, y } = view.observation.units.find(unit => unit.id === view.player.id);
  return [x, y];
}

function move(offer, x, y) {
  const choice = offer.options.findIndex(({ action }) => action.type === 'move' && action.x === x && action.y === y);
  assert.notEqual(choice, -1);
  return choice;
}

function scriptedChoice(decision) {
  if (decision.task === 'action') return baselineDecision(decision);
  return { choice: practiceFallback(decision), message: '' };
}

test('save, replace and clear leave the original deadline, board and inbox alone', () => {
  const game = fixture();
  const { offer, wake } = game.view();
  assert.equal(offer.options[offer.fallback].action.type, 'wait');
  assert.equal(offer.saved, null);
  game.setTime(250);
  assert.equal(game.command(offer.id, 'save', { choice: move(offer, 1, 1), message: 'Going south' }), true);
  assert.equal(game.view().offer.saved.message, 'Going south');
  game.setTime(500);
  assert.equal(game.command(offer.id, 'save', { choice: move(offer, 2, 0), message: 'Going east' }), true);
  assert.equal(game.view().offer.saved.message, 'Going east');
  assert.equal(game.command(offer.id, 'save', { choice: -1, message: 'Illegal' }), false);
  assert.equal(game.view().offer.saved.message, 'Going east');
  assert.deepEqual(position(game.view()), [1, 0]);
  assert.deepEqual(game.view().log, []);
  assert.deepEqual(game.view().wake, wake);
  assert.equal(game.command(offer.id, 'clear'), true);
  assert.equal(game.view().offer.saved, null);
  game.advance();
  assert.deepEqual(position(game.view()), [1, 0]);
  assert.equal(game.view().stats.timeouts, 1);
  assert.ok(game.view().log.some(event => event.text === 'Time expired. Applied Wait.'));
  assert.ok(game.view().log.every(event => !event.text.includes('Going')));
});

test('an early final commits an unsaved choice once and expires no subsequent offer', () => {
  const game = fixture();
  const { offer, wake } = game.view();
  game.command(offer.id, 'save', { choice: move(offer, 1, 1), message: 'Discard this' });
  game.setTime(999);
  assert.equal(game.command(offer.id, 'commit', { choice: move(offer, 2, 0), message: 'Going east' }), true);
  const after = game.view();
  assert.deepEqual(position(after), [2, 0]);
  assert.equal(after.player.moved, true);
  assert.equal(after.player.acted, false);
  assert.equal(after.offer.saved, null);
  assert.equal(after.wake.at, 1999);
  assert.ok(after.log.every(event => !event.text.includes('Discard')));
  assert.equal(after.log.filter(event => event.text === 'Mara: Going east').length, 1);
  game.setTime(1000);
  assert.equal(game.tick(wake.token), false);
  assert.equal(game.command(offer.id, 'commit', { choice: 0, message: 'Duplicate' }), false);
  assert.deepEqual(game.view(), after);
});

for (const command of ['save', 'clear', 'commit']) {
  test(`expiry beats ${command} at the exact cutoff and applies the latest save`, () => {
    const game = fixture();
    const { offer, wake } = game.view();
    const initial = { choice: move(offer, 1, 1), message: 'Old route' };
    const saved = { choice: move(offer, 1, 2), message: 'Saved route' };
    const late = { choice: move(offer, 2, 0), message: 'Late route' };
    assert.equal(game.command(offer.id, 'save', initial), true);
    assert.equal(game.command(offer.id, 'save', saved), true);
    game.setTime(wake.at);
    assert.equal(game.command(offer.id, command, late), false);
    assert.equal(game.tick(wake.token), false);
    const after = game.view();
    assert.deepEqual(position(after), [1, 2]);
    assert.equal(after.stats.timeouts, 1);
    assert.equal(after.log.filter(event => event.text === 'Mara: Saved route').length, 1);
    assert.ok(after.log.every(event => !/Old route|Late route/.test(event.text)));
  });
}

test('a late wake after suspension gives the next human offer a fresh budget', () => {
  const game = fixture();
  const { offer, wake } = game.view();
  game.command(offer.id, 'save', { choice: move(offer, 1, 1), message: '' });
  game.setTime(400_000);
  assert.equal(game.tick(wake.token), true);
  assert.equal(game.view().stats.timeouts, 1);
  assert.equal(game.view().wake.at, 401_000);
  assert.equal(game.timing().remainingMs, 1000);
  assert.equal(game.tick(wake.token), false);
});

test('scripted delay preserves the cross-city queue, scoped waiting and current budget', () => {
  const trace = [];
  const script = decision => {
    trace.push(decision);
    return { choice: practiceFallback(decision), message: '' };
  };
  const game = fixture({ seat: 'h1', pacing: { humanMs: 1000, scriptMs: 250 }, script });
  assert.equal(game.view().waiting.label, 'Infected allocation');
  assert.equal(game.view().wake.at, 250);
  game.setTime(249);
  assert.equal(game.tick(game.view().wake.token), false);
  assert.equal(trace.length, 0);
  game.advance();
  assert.equal(game.view().waiting.label, 'Another decision');
  assert.equal(game.view().waiting.budgetMs, 250);
  assert.equal(game.view().observation.city.name, 'Atlanta');
  assert.ok(game.view().observation.units.every(unit => unit.city === 'Atlanta'));
  assert.equal(game.view().observation.city.allocated, undefined);
  assert.deepEqual(game.view().log, []);
  game.setPacing({ humanMs: 2000, scriptMs: 500 });
  assert.equal(game.view().wake.at, 500);
  game.advance();
  assert.deepEqual(trace.map(decision => decision.actor), ['infected', 'h0']);
  assert.equal(game.view().wake.at, 1000);
  assert.equal(game.view().waiting.label, 'Another decision');
  game.advance();
  assert.deepEqual(trace.map(decision => decision.actor), ['infected', 'h0', 'h2']);
  assert.equal(game.view().offer.budgetMs, 2000);
  assert.equal(game.view().stats.waitingMs, 1000);
  assert.equal(game.view().wake.at, 3000);
  game.setPacing({ humanMs: 3000, scriptMs: 0 });
  assert.equal(game.view().offer.budgetMs, 2000);
  const { offer } = game.view();
  game.command(offer.id, 'commit', { choice: move(offer, 1, 1), message: '' });
  assert.equal(game.view().offer.budgetMs, 3000);
  assert.equal(game.view().wake.at, 4000);
});

test('balanced allocation and shortest travel have deterministic stage-order ties', () => {
  const allocation = {
    task: 'allocate',
    options: [0, 1, 2, 3].map(n => ({ allocations: { Miami: n, Atlanta: 3 - n } })),
  };
  assert.deepEqual(allocation.options[practiceFallback(allocation)].allocations, { Miami: 2, Atlanta: 1 });
  assert.equal(practiceFallback({ task: 'allocate', options: [{ allocations: { 'San Francisco': 3 } }] }), 0);
  const destinations = [{ city: 'Houston', delay: 2 }, { city: 'Denver', delay: 0 }];
  assert.equal(practiceFallback({ task: 'travel', options: destinations }), 1);
  assert.equal(practiceFallback({ task: 'travel', options: destinations.map(route => ({ ...route, delay: 0 })) }), 0);
});

test('travel collects scoped messages sequentially and applies destinations as a batch', () => {
  const travel = [];
  const script = decision => {
    if (decision.task === 'travel') travel.push(decision);
    return scriptedChoice(decision);
  };
  // Denver's immune Theo keeps this campaign running after Miami survivors extract.
  const game = fixture({ seed: 3, pacing: { humanMs: 1000, scriptMs: 1 }, script });
  for (let n = 0; n < 600 && game.view().offer?.task !== 'travel'; n++) {
    const { offer, observation, outcome } = game.view();
    assert.equal(outcome, null);
    if (!offer) game.advance();
    else game.command(offer.id, 'commit', { ...scriptedChoice({ ...offer, unitId: 'h0', observation }) });
  }
  const { offer } = game.view();
  assert.equal(offer.task, 'travel');
  assert.equal(travel.length, 0);
  assert.equal(game.command(offer.id, 'save', { choice: 1, message: 'Saved route' }), true);
  assert.ok(game.view().log.every(event => !event.text.includes('Saved route')));
  game.advance();
  assert.equal(game.view().player.city, 'Miami');
  assert.equal(game.view().player.status, 'extracted');
  assert.equal(game.view().observation, null);
  game.advance();
  assert.equal(travel[0].actor, 'h1');
  assert.ok(travel[0].messages.every(message => message.text !== 'Saved route'));
  assert.equal(game.view().stage, 0);
  game.advance();
  assert.equal(travel[1].actor, 'h2');
  assert.equal(travel[1].messages.filter(message => message.text === 'Saved route').length, 1);
  assert.equal(game.view().stage, 0);
  game.advance();
  assert.equal(travel[2].actor, 'h3');
  assert.ok(travel[2].messages.every(message => message.text !== 'Saved route'));
  assert.equal(game.view().stage, 1);
  assert.equal(game.view().player.status, 'traveling');
  assert.equal(game.view().player.city, 'Denver');
});

test('travel without a save expires to the shortest route', () => {
  const game = fixture();
  for (let n = 0; n < 200 && game.view().offer?.task !== 'travel'; n++) {
    const { offer, observation } = game.view();
    game.command(offer.id, 'commit', scriptedChoice({ ...offer, unitId: 'h0', observation }));
  }
  const { offer } = game.view();
  assert.equal(offer.task, 'travel');
  assert.equal(offer.options[offer.fallback].city, 'Houston');
  game.advance();
  assert.equal(game.view().player.city, 'Houston');
  assert.equal(game.view().stage, 1);
  assert.equal(game.view().stats.timeouts, 1);
});

test('a complete campaign matches the runner decisions under the same policies', async () => {
  const game = fixture();
  const scripted = [];
  const scriptedOverride = fixture({
    script(decision) {
      scripted.push([decision.actor, decision.task, decision.unitId]);
      return scriptedChoice(decision);
    },
  });
  for (const practice of [game, scriptedOverride]) {
    for (let n = 0; n < 200 && !practice.view().outcome; n++) {
      const { offer, observation } = practice.view();
      if (practice === scriptedOverride) scripted.push(['h0', offer.task, offer.task === 'action' ? 'h0' : undefined]);
      assert.equal(practice.command(offer.id, 'commit', scriptedChoice({ ...offer, unitId: 'h0', observation })), true);
    }
    const final = practice.view();
    assert.equal(final.stage, 2);
    assert.equal(final.stats.travelOffers, 2);
    assert.equal(final.stats.timeouts, 0);
    assert.equal(final.wake, undefined);
    assert.equal(final.outcome.winner, 'infected');
  }
  const runner = new Session({
    seed: 0,
    store: { put: async () => {} },
    players: Object.fromEntries(['h0', 'h1', 'h2', 'h3', 'infected'].map(id => [id, { persona: 'human', notes: [], campaigns: 0 }])),
    adapter: {
      metadata: { kind: 'baseline' },
      decide: async decision => decision.task === 'reflect' ? { notes: [] } : scriptedChoice(decision),
    },
  });
  const result = await runner.play();
  assert.equal(result.status, 'completed');
  assert.deepEqual(game.view().outcome, result.game.outcome);
  assert.deepEqual(scripted, result.transcripts.filter(entry => entry.task !== 'reflect').map(entry => [
    entry.actor, entry.task, entry.input.unitId,
  ]));
});
