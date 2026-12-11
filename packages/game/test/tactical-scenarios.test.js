import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createGame, endTurn, getGameState, makeCity } from '../src/game.js';

function hospitalGame() {
  const game = createGame(0);
  const hospital = makeCity('San Francisco', 2);
  Object.assign(game, { stage: 2, phase: 'playing', cities: { [hospital.name]: hospital } });
  game.units = game.units.filter(unit => ['h0', 'h2', 'i1', 'i2'].includes(unit.id));
  const positions = { h0: [4, 9], h2: [5, 9], i1: [7, 8], i2: [6, 9] };
  for (const unit of game.units) {
    const [x, y] = positions[unit.id];
    Object.assign(unit, { city: hospital.name, x, y });
  }
  return game;
}

test('an escort can reach the hospital without ending the campaign, then the immune survivor wins', () => {
  const game = hospitalGame();
  act(game, 'h2', { type: 'extract' });
  assert.equal(game.units[1].status, 'extracted');
  assert.equal(game.phase, 'playing');
  assert.equal(game.outcome, null);
  assert.throws(() => getGameState(game, 'h2'), /not observing a city/);

  act(game, 'h0', { type: 'extract' });
  assert.equal(game.units[0].status, 'extracted');
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.outcome, {
    winner: 'humans',
    reason: 'The immune human reached the hospital.',
  });
  assert.deepEqual(game.events.slice(-3).map(event => event.text), [
    'June reached the hospital.',
    'Mara reached the hospital.',
    'The immune human reached the hospital.',
  ]);
});

test('a lethal melee attack on the immune survivor ends the campaign during the infected phase', () => {
  const game = hospitalGame();
  const carrier = game.units[0];
  Object.assign(carrier, { x: 6, y: 8, hp: 2 });
  endTurn(game, 'San Francisco');
  act(game, 'i1', { type: 'attack', target: 'h0', weapon: 'melee' });
  assert.equal(carrier.hp, 0);
  assert.equal(carrier.status, 'dead');
  assert.equal(game.units[1].status, 'active');
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.outcome, { winner: 'infected', reason: 'The immune human was killed.' });
  assert.deepEqual(game.events.slice(-3).map(event => event.text), [
    'Runner 1 hit Mara for 2.',
    'Mara died.',
    'The immune human was killed.',
  ]);
  assert.throws(() => getGameState(game, 'h0'), /not observing a city/);
});

test('reaching the city limit with the carrier alive ends in abandonment with no winner', () => {
  const game = hospitalGame();
  const carrier = game.units[0];
  const city = game.cities['San Francisco'];
  Object.assign(carrier, { x: 4, y: 8, hp: 2 });
  city.turn = 20;
  act(game, 'h2', { type: 'extract' });
  act(game, 'h0', { type: 'wait' });
  endTurn(game, city.name);
  assert.equal(game.phase, 'playing');
  assert.equal(city.turn, 20);
  assert.equal(city.phase, 'infected');
  assert.equal(carrier.status, 'active');

  act(game, 'i1', { type: 'wait' });
  act(game, 'i2', { type: 'wait' });
  endTurn(game, city.name);
  assert.equal(city.turn, 21);
  // City resolution clears the city after the last active/traveling survivor leaves.
  assert.equal(city.status, 'cleared');
  assert.equal(carrier.hp, 2);
  assert.equal(carrier.status, 'abandoned');
  assert.equal(game.phase, 'finished');
  assert.deepEqual(game.outcome, {
    winner: 'neither',
    reason: 'The immune human survived, but abandoned the campaign.',
  });
  assert.deepEqual(game.events.slice(-2).map(event => event.text), [
    'Mara survived, but abandoned the campaign.',
    'The immune human survived, but abandoned the campaign.',
  ]);
  assert.throws(() => getGameState(game, 'h0'), /not observing a city/);
});
