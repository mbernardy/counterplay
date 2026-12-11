import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, allocate, createGame, endTurn, getGameState, makeCity, reachable } from '@counterplay/game';
import { actionOptions, loadPlayers, nextDecision, Session } from '../src/session.js';
import { Store } from '../src/store.js';

const wait = { type: 'wait' };
const move = (x, y) => ({ type: 'move', x, y });
const attack = (target, weapon) => ({ type: 'attack', target, weapon });
const actions = (game, id) => actionOptions(game, id).options.map(option => option.action);
const unit = (game, id) => game.units.find(candidate => candidate.id === id);

async function fixtureSession(t, decide, maxDecisions) {
  const directory = await mkdtemp(join(tmpdir(), 'tactical-scenarios-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new Store(directory);
  return new Session({
    store, players: await loadPlayers(store), seed: 0, maxDecisions,
    adapter: { metadata: { kind: 'fixture' }, decide },
  });
}

test('the hospital approach reveals new options only after moving into sight', () => {
  const game = createGame(0);
  const hospital = makeCity('San Francisco', 2);
  Object.assign(game, { stage: 2, phase: 'playing', cities: { [hospital.name]: hospital } });
  const positions = { h0: [5, 6], h2: [4, 6], i1: [7, 8], i2: [6, 9] };
  game.units = game.units.filter(participant => Object.hasOwn(positions, participant.id));
  for (const participant of game.units) {
    const [x, y] = positions[participant.id];
    Object.assign(participant, { city: hospital.name, x, y });
  }

  const opening = actionOptions(game, 'h0');
  assert.equal(opening.observation.version, '0.0.3');
  assert.deepEqual(opening.observation.exits, [{ x: 4, y: 9 }, { x: 5, y: 9 }]);
  assert.ok(opening.observation.city.walls.includes('5,7'));
  assert.ok(opening.observation.visible.includes('0,7')); // Within the escort's sight only.
  assert.deepEqual(opening.observation.city.supplies, [{ x: 7, y: 4, type: 'ammo' }]);
  assert.deepEqual(opening.observation.units.map(participant => participant.id), ['h0', 'h2']);
  assert.deepEqual(opening.options.map(option => option.action), [
    wait, move(6, 6), move(5, 5), move(6, 5), move(4, 5), move(5, 4), move(6, 4),
    move(4, 4), move(5, 3),
  ]);

  const hiddenBlocker = structuredClone(game);
  Object.assign(unit(hiddenBlocker, 'i1'), { x: 6, y: 8 });
  assert.deepEqual(actionOptions(hiddenBlocker, 'h0'), opening);
  const canReachLane = state => reachable(state, unit(state, 'h0')).some(p => p.x === 6 && p.y === 8);
  assert.equal(canReachLane(game), true);
  assert.equal(canReachLane(hiddenBlocker), false);

  act(game, 'h0', move(6, 6));
  const revealed = actionOptions(game, 'h0');
  assert.deepEqual(revealed.observation.units.map(participant => participant.id), ['h0', 'h2', 'i1', 'i2']);
  assert.deepEqual(revealed.options.map(option => option.action), [
    wait, attack('i1', 'ranged'), attack('i2', 'ranged'),
  ]);

  endTurn(game, hospital.name);
  act(game, 'i1', move(8, 8));
  const view = getGameState(game, 'h0');
  assert.deepEqual(view.units.map(participant => participant.id), ['h0', 'h2', 'i2']);
  assert.equal(view.events.at(-1).text, 'Runner 1 moved out of sight.');
  assert.equal(getGameState(game, 'spectator', hospital.name).events.at(-1).text, 'Runner 1 moved to 8,8.');
});

test('allocation briefing ends on commit and infected sight still redacts human equipment and immunity', () => {
  const game = createGame(0);
  const opening = nextDecision(game);
  assert.equal(opening.actor, 'infected');
  assert.equal(opening.task, 'allocate');
  assert.deepEqual(opening.options, [
    { allocations: { Miami: 0, Atlanta: 3 } },
    { allocations: { Miami: 1, Atlanta: 2 } },
    { allocations: { Miami: 2, Atlanta: 1 } },
    { allocations: { Miami: 3, Atlanta: 0 } },
  ]);
  assert.deepEqual(opening.observation.map(view => view.initialDeployment), [
    [{ id: 'h0', name: 'Mara', x: 1, y: 0 }, { id: 'h2', name: 'June', x: 3, y: 0 }],
    [{ id: 'h1', name: 'Ellis', x: 1, y: 0 }, { id: 'h3', name: 'Theo', x: 3, y: 0 }],
  ]);
  allocate(game, opening.options[2].allocations);
  const view = () => getGameState(game, 'infected', 'Miami');
  assert.equal(view().initialDeployment, undefined);
  assert.deepEqual(view().units.map(participant => participant.id), ['i1', 'i2', 'i5', 'i6']);
  Object.assign(unit(game, 'h0'), { x: 4, y: 5 });
  const seen = view().units.find(participant => participant.id === 'h0');
  assert.deepEqual(seen, {
    id: 'h0', name: 'Mara', side: 'humans', kind: 'survivor', city: 'Miami',
    x: 4, y: 5, hp: 10, maxHP: 10, status: 'active', moved: false, acted: false,
  });
  assert.equal(view().immunePlayer, undefined);
  assert.equal(getGameState(game, 'h1').city.name, 'Atlanta');
  assert.throws(() => getGameState(game, 'h1', 'Miami'), /cannot request a city/);
});

test('action-first preserves movement, move-first changes the actions, and Wait spends both', () => {
  const opening = createGame(0);
  allocate(opening, { Miami: 0, Atlanta: 3 });
  Object.assign(unit(opening, 'h0'), { x: 2, y: 4, hp: 6 });
  Object.assign(unit(opening, 'i1'), { x: 3, y: 4 });
  const nonMoves = choices => choices.filter(action => action.type !== 'move');
  assert.deepEqual(nonMoves(actions(opening, 'h0')), [
    wait, { type: 'heal' }, { type: 'loot' }, attack('i1', 'melee'), attack('i1', 'ranged'),
  ]);
  assert.ok(actions(opening, 'h0').some(action => action.type === 'move' && action.x === 1 && action.y === 4));

  const attackFirst = structuredClone(opening);
  act(attackFirst, 'h0', attack('i1', 'melee'));
  assert.equal(unit(attackFirst, 'i1').hp, 2);
  assert.equal(unit(attackFirst, 'h0').ammo, 4);
  assert.deepEqual(nonMoves(actions(attackFirst, 'h0')), [wait]);
  assert.equal(nextDecision(attackFirst).unitId, 'h0');
  act(attackFirst, 'h0', move(1, 4));
  assert.equal(nextDecision(attackFirst).unitId, 'h2');

  const moveFirst = structuredClone(opening);
  act(moveFirst, 'h0', move(1, 4));
  assert.deepEqual(actions(moveFirst, 'h0'), [wait, { type: 'heal' }, attack('i1', 'ranged')]);
  assert.equal(nextDecision(moveFirst).unitId, 'h0');
  act(moveFirst, 'h0', attack('i1', 'ranged'));
  assert.equal(unit(moveFirst, 'i1').hp, 1);
  assert.equal(unit(moveFirst, 'h0').ammo, 3);
  assert.equal(nextDecision(moveFirst).unitId, 'h2');

  act(opening, 'h0', wait);
  assert.equal(unit(opening, 'h0').moved, true);
  assert.equal(unit(opening, 'h0').acted, true);
  assert.equal(nextDecision(opening).unitId, 'h2');
  act(opening, 'h2', wait);
  endTurn(opening, 'Miami');
  act(opening, 'h1', wait);
  act(opening, 'h3', wait);
  endTurn(opening, 'Atlanta');
  act(opening, 'i1', wait);
  const sentry = nextDecision(opening);
  assert.equal(sentry.actor, 'infected');
  assert.equal(sentry.unitId, 'i2');
  assert.deepEqual(sentry.options, [{ unitId: 'i2', action: wait }]);
  act(opening, 'i2', wait);
  assert.deepEqual(nextDecision(opening), { advanceCity: 'Miami' });
});

test('city choice prioritizes round, then human phase, then current city order', () => {
  const game = createGame(0);
  allocate(game, { Miami: 0, Atlanta: 3 });
  assert.equal(nextDecision(game).unitId, 'h0');
  game.cities = { Atlanta: game.cities.Atlanta, Miami: game.cities.Miami };
  assert.equal(nextDecision(game).unitId, 'h1');
  endTurn(game, 'Atlanta');
  assert.equal(nextDecision(game).unitId, 'h0');
  game.cities.Miami.turn = 2;
  assert.equal(nextDecision(game).unitId, 'i3');
});

test('an untouched opening stage with explicit Wait consumes 220 combat offers before abandonment', () => {
  const game = createGame(0);
  const opening = nextDecision(game);
  allocate(game, opening.options[2].allocations);
  const offers = { h0: 0, h1: 0, h2: 0, h3: 0, infected: 0 };
  const advances = { Miami: 0, Atlanta: 0 };
  for (let step = 0; step < 220 + 80; step++) {
    const decision = nextDecision(game);
    assert.ok(decision);
    if (decision.advanceCity) {
      endTurn(game, decision.advanceCity);
      advances[decision.advanceCity]++;
    } else {
      assert.deepEqual(decision.options[0], { unitId: decision.unitId, action: wait });
      act(game, decision.unitId, decision.options[0].action);
      offers[decision.actor]++;
    }
  }
  assert.equal(nextDecision(game), null);
  assert.deepEqual(offers, { h0: 20, h1: 20, h2: 20, h3: 20, infected: 140 });
  assert.deepEqual(advances, { Miami: 40, Atlanta: 40 });
  assert.deepEqual(game.outcome, {
    winner: 'neither', reason: 'The immune human survived, but abandoned the campaign.',
  });
});

async function playLastRound(t, secondsByOffer) {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const trace = [];
  const waiting = { h0: 0, h1: 0, h2: 0, h3: 0, infected: 0 };
  let elapsed = 0;
  const session = await fixtureSession(t, async input => {
    if (input.task === 'reflect') return { notes: [] };
    const actor = input.player.id;
    const city = input.observation.city;
    const seconds = secondsByOffer[trace.length];
    const action = actor === 'h1' ? 'extract' : 'wait';
    const choice = input.options.findIndex(option => option.action.type === action);
    trace.push([actor, input.unitId, city.name, city.turn, city.phase, action, elapsed]);
    const observing = new Set(session.record.game.units.filter(participant =>
      participant.status === 'active' && session.record.game.cities[participant.city].status === 'active',
    ).map(participant => participant.side === 'infected' ? 'infected' : participant.id));
    for (const seat of observing) if (seat !== actor) waiting[seat] += seconds;
    elapsed += seconds;
    if (trace.length === 1) {
      entered.resolve();
      await release.promise;
    }
    return { choice, message: '' };
  });
  const game = session.record.game;
  allocate(game, { Miami: 0, Atlanta: 3 });
  for (const city of Object.values(game.cities)) city.turn = 20;
  Object.assign(unit(game, 'h1'), { x: 4, y: 9 });
  for (const id of ['h2', 'h3']) Object.assign(unit(game, id), { hp: 0, status: 'dead' });

  const playing = session.play();
  await Promise.race([entered.promise, playing.then(() => assert.fail('Miami offer never opened'))]);
  const held = {
    elapsed,
    offers: trace.map(offer => offer[2]),
    atlanta: structuredClone(game.cities.Atlanta),
    atlantaFlags: [unit(game, 'h1').moved, unit(game, 'h1').acted],
    frames: session.record.frames.length,
    decisions: session.record.decisions,
  };
  release.resolve();
  return { held, result: await playing, trace, elapsed, waiting };
}

test('a held Miami offer stalls the eligible Atlanta city in the actual session loop', async t => {
  const immediate = await playLastRound(t, [0, 0, 0, 0]);
  const delayed = await playLastRound(t, [30, 10, 5, 5]);
  const expectedOrder = [
    ['h0', 'h0', 'Miami', 20, 'humans', 'wait'],
    ['h1', 'h1', 'Atlanta', 20, 'humans', 'extract'],
    ['infected', 'i1', 'Miami', 20, 'infected', 'wait'],
    ['infected', 'i2', 'Miami', 20, 'infected', 'wait'],
  ];
  assert.deepEqual(delayed.held, {
    elapsed: 30,
    offers: ['Miami'],
    atlanta: { ...makeCity('Atlanta', 0), allocated: 3, turn: 20 },
    atlantaFlags: [false, false],
    frames: 1,
    decisions: 0,
  });
  for (const [run, starts] of [[immediate, [0, 0, 0, 0]], [delayed, [0, 30, 40, 45]]]) {
    assert.deepEqual(run.trace, expectedOrder.map((offer, index) => [...offer, starts[index]]));
    assert.equal(run.result.status, 'completed');
    assert.equal(run.result.decisions, 4);
    assert.deepEqual(run.result.transcripts.map(entry => entry.task), [
      'action', 'action', 'action', 'action', 'reflect', 'reflect', 'reflect', 'reflect', 'reflect',
    ]);
    assert.ok(run.result.transcripts.every(entry => entry.attempt === 0));
    assert.equal(run.result.game.cities.Atlanta.status, 'cleared');
    assert.equal(run.result.game.cities.Atlanta.phase, 'humans');
    assert.equal(run.result.game.cities.Miami.turn, 21);
    assert.deepEqual(run.result.game.outcome, {
      winner: 'neither', reason: 'The immune human survived, but abandoned the campaign.',
    });
  }
  assert.equal(immediate.elapsed, 0);
  assert.deepEqual(immediate.waiting, { h0: 0, h1: 0, h2: 0, h3: 0, infected: 0 });
  assert.equal(delayed.elapsed, 50);
  assert.deepEqual(delayed.waiting, { h0: 20, h1: 30, h2: 0, h3: 0, infected: 40 });

  const normalized = ({ frames, observed, transcripts }) => ({
    frames, observed, transcripts: transcripts.map(({ input, decisionId, ...entry }) => {
      const { runId, decisionId: inputDecisionId, ...scopedInput } = input;
      return { ...entry, input: scopedInput };
    }),
  });
  assert.deepEqual(normalized(immediate.result), normalized(delayed.result));
});

test('travel commits choices together and delayed survivors observe Denver only after arrival', async t => {
  const offers = [];
  const session = await fixtureSession(t, async input => {
    if (input.task === 'allocate') return { choice: 2, message: '' };
    offers.push({
      actor: input.player.id, from: input.observation.from, options: input.options, messages: input.messages,
      origins: Object.keys(session.record.game.cities),
      statuses: session.record.game.units.filter(participant => participant.side === 'humans')
        .map(participant => participant.status),
    });
    return { choice: input.player.id === 'h2' ? 0 : 1, message: input.player.id === 'h0' ? 'Meet in Denver' : '' };
  }, 4);
  const game = session.record.game;
  allocate(game, { Miami: 2, Atlanta: 1 });
  Object.assign(unit(game, 'h0'), { hp: 6, ammo: 2, medkits: 0 });
  unit(game, 'h3').status = 'abandoned';
  for (const [id, x] of [['h0', 3], ['h1', 4], ['h2', 5]]) {
    Object.assign(unit(game, id), { x, y: 9 });
    act(game, id, { type: 'extract' });
  }
  assert.equal(game.phase, 'travel');
  const result = await session.play();
  assert.equal(result.decisions, 4);
  assert.equal(result.status, 'failed');
  assert.equal(result.error, 'Decision limit reached; run incomplete');
  assert.equal(game.outcome, null);
  const miamiOptions = [{ city: 'Houston', delay: 0 }, { city: 'Denver', delay: 3 }];
  const atlantaOptions = [{ city: 'Houston', delay: 2 }, { city: 'Denver', delay: 0 }];
  const message = { id: 1, actor: 'h0', city: 'Miami', turn: 1, text: 'Meet in Denver' };
  const source = { origins: ['Miami', 'Atlanta'], statuses: ['extracted', 'extracted', 'extracted', 'abandoned'] };
  assert.deepEqual(offers, [
    { ...source, actor: 'h0', from: 'Miami', options: miamiOptions, messages: [] },
    { ...source, actor: 'h1', from: 'Atlanta', options: atlantaOptions, messages: [] },
    { ...source, actor: 'h2', from: 'Miami', options: miamiOptions, messages: [message] },
  ]);
  assert.deepEqual(result.messages, [{ ...message, recipients: ['h0', 'h2'] }]);
  assert.deepEqual(game.units.filter(participant => participant.side === 'humans').map(
    ({ id, city, arrival, status }) => [id, city, arrival, status],
  ), [
    ['h0', 'Denver', 3, 'traveling'], ['h1', 'Denver', 0, 'active'],
    ['h2', 'Houston', 0, 'active'], ['h3', 'Atlanta', 0, 'abandoned'],
  ]);

  // Step only Denver from the captured post-allocation state to isolate its arrival rule.
  const arrival = structuredClone(game);
  const carrier = unit(arrival, 'h0');
  const denver = arrival.cities.Denver;
  for (const round of [1, 2, 3]) {
    assert.equal(denver.turn, round);
    assert.equal(carrier.status, 'traveling');
    assert.throws(() => getGameState(arrival, 'h0'), /not observing a city/);
    assert.ok(!getGameState(arrival, 'h1').units.some(participant => participant.id === 'h0'));
    endTurn(arrival, 'Denver');
    endTurn(arrival, 'Denver');
  }
  assert.equal(denver.turn, 4);
  assert.equal(arrival.cities.Houston.turn, 1);
  assert.deepEqual(
    [carrier.status, carrier.x, carrier.y, carrier.hp, carrier.ammo, carrier.medkits],
    ['active', 1, 0, 6, 2, 0],
  );
  assert.equal(getGameState(arrival, 'h0').city.name, 'Denver');
  assert.equal(getGameState(arrival, 'h1').events.at(-1).text, 'Mara arrived.');
  assert.equal(getGameState(arrival, 'h1').events.at(-1).turn, 4);
});
