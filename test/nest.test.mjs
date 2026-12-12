import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattle, createNestBattle, step, fingerprint, aliveModels, TYPES, TICK_HZ } from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';

function run(seed, ticks) {
  const s = createNestBattle({ seed });
  const swarm = createSwarm(1);
  for (let i = 0; i < ticks && s.winner === null; i++) step(s, swarm(s));
  return s;
}

test('nest battle: same seed, same battle', () => {
  assert.equal(fingerprint(run(11, 1500)), fingerprint(run(11, 1500)));
});

test('the nest keeps producing packs, up to its cap', () => {
  const s = createNestBattle({ seed: 2 });
  const before = s.units.length;
  for (let i = 0; i < 60 * TICK_HZ; i++) step(s);
  assert.ok(s.units.length >= before + 4, `only ${s.units.length - before} new packs in a minute`);
  for (let i = 0; i < 400 * TICK_HZ && s.winner === null; i++) step(s);
  const alive = s.units.filter(u => u.alive && u.side === 1 && !TYPES[u.type].structure).reduce((n, u) => n + aliveModels(u), 0);
  assert.ok(alive <= TYPES.nest.spawn.cap + 12, `${alive} creatures alive`);
});

test('a player who does nothing never wins', () => {
  for (const seed of [1, 2, 3]) {
    const s = run(seed, 1e9);
    assert.equal(s.winner, 1, `seed ${seed}`);
  }
});

test('destroying the nest wins at once, whatever creatures are left', () => {
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 150 }], [{ type: 'nest', x: 50, y: 15 }, { type: 'grazer', x: 20, y: 40 }]] });
  s.units[1].models[0].hp = 1;
  const siege = { side: 0, unit: 0, kind: 'attack', target: 1 };
  step(s, [siege]);
  for (let i = 0; i < 60 * TICK_HZ && s.winner === null; i++) step(s);
  assert.equal(s.winner, 0);
  assert.ok(s.units[2].alive, 'grazers were still alive');
});

test('the nest cannot be given orders', () => {
  const s = createNestBattle({ seed: 1 });
  const nest = s.units.find(u => u.type === 'nest');
  step(s, [{ side: 1, unit: nest.id, kind: 'move', x: 50, y: 100 }]);
  for (let i = 0; i < 100; i++) step(s);
  assert.equal(nest.y, 15);
  assert.equal(s.orderLog.length, 0);
});

test('siege shells hit every creature near where they land', () => {
  const s = createBattle({ armies: [[{ type: 'siege', x: 50, y: 100 }], [{ type: 'grazer', x: 50, y: 65 }]] });
  for (let i = 0; i < 2 * TICK_HZ; i++) step(s);
  const hurt = s.units[1].models.filter(m => m.hp < TYPES.grazer.hpPer).length;
  assert.ok(hurt >= 4, `only ${hurt} grazers hurt`);
});

test('grazers break formation, run in and bite; line mechs hold a single pack', () => {
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 100 }], [{ type: 'grazer', x: 50, y: 60 }]] });
  step(s, [{ side: 1, unit: 1, kind: 'attack', target: 0 }]);
  let bitten = false;
  for (let i = 0; i < 90 * TICK_HZ && s.winner === null; i++) { step(s); if (s.units[0].shield < 299) bitten = true; }
  assert.ok(bitten, 'the pack reached the mechs and did damage');
  assert.equal(s.winner, 0, 'six line mechs facing one pack win');
});

test('creatures have no shields and mechs do', () => {
  const s = createNestBattle({ seed: 1 });
  for (const u of s.units) assert.equal(u.shield > 0, u.side === 0, u.type);
});
