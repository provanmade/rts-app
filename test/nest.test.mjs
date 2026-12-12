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

test('left alone, mechs shoot creatures before the nest; an explicit order on the nest is kept', () => {
  const armies = [[{ type: 'siege', x: 50, y: 100 }], [{ type: 'nest', x: 50, y: 60 }, { type: 'tender', x: 30, y: 75 }]];
  const s = createBattle({ armies: [armies[0], [armies[1][0]]] });
  for (let i = 0; i < 20; i++) step(s);
  assert.equal(s.units[0].target, 1, 'with nothing else around, the guns shell the nest');
  // a new pack walks into reach while the guns are busy with the nest
  const t = createBattle({ armies: [armies[0], [armies[1][0], { type: 'tender', x: 5, y: 40 }]] });
  for (let i = 0; i < 40; i++) step(t);
  assert.equal(t.units[0].target, 1);
  step(t, [{ side: 1, unit: 2, kind: 'move', x: 30, y: 75 }]);
  let switched = false;
  for (let i = 0; i < 20 * TICK_HZ; i++) { step(t); if (t.units[0].target === 2) switched = true; }
  assert.ok(switched, 'the guns switched to the creatures that came into reach');
  assert.ok(!t.units[2].alive || t.units[2].hp < 5 * TYPES.tender.hpPer, 'and hurt them');
  // ordered onto the nest: stays on the nest
  const o = createBattle({ armies });
  step(o, [{ side: 0, unit: 0, kind: 'attack', target: 1 }]);
  for (let i = 0; i < 5 * TICK_HZ; i++) step(o);
  assert.equal(o.units[0].target, 1);
});

test('a creature that has strayed from its pack can still be shot', () => {
  const s = createBattle({ armies: [[{ type: 'flanker', x: 50, y: 90 }], [{ type: 'grazer', x: 50, y: 60 }]] });
  const stray = s.units[1].models[0];
  stray.x = stray.px = 50; stray.y = stray.py = 81;         // pack is 30 away (out of reach), this one is 9 away
  for (let i = 0; i < 8; i++) step(s);
  assert.ok(stray.hp < TYPES.grazer.hpPer, 'the flankers fired at it');
});

test('living creatures heal after a few quiet seconds; dead ones and mechs do not', () => {
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 160 }], [{ type: 'grazer', x: 50, y: 20 }]] });
  const [mech, pack] = s.units;
  pack.models[0].hp = 5; pack.models[0].lastHit = 0;
  pack.models[1].alive = false; pack.models[1].hp = 0;
  mech.models[0].hp = 40; mech.models[0].lastHit = 0;
  for (let i = 0; i < 3 * TICK_HZ; i++) step(s);
  assert.equal(pack.models[0].hp, 5, 'no healing yet');
  for (let i = 0; i < 15 * TICK_HZ; i++) step(s);
  assert.equal(pack.models[0].hp, TYPES.grazer.hpPer, 'healed to full');
  assert.equal(pack.models[1].alive, false);
  assert.equal(mech.models[0].hp, 40, 'mech armour does not repair itself');
});

test('part of each wave goes round the side instead of straight in', () => {
  const s = createNestBattle({ seed: 7 });
  const swarm = createSwarm(1);
  let wide = false;
  for (let i = 0; i < 150 * TICK_HZ && s.winner === null && !wide; i++) {
    step(s, swarm(s));
    wide = s.units.some(u => u.alive && u.type === 'grazer' && u.y > 70 && (u.x < 10 || u.x > 90));
  }
  assert.ok(wide, 'a grazer pack ran down an edge of the map');
});

test('a mauled pack breaks off and goes home to heal', () => {
  const s = createNestBattle({ seed: 7 });
  const swarm = createSwarm(1);
  let fled = false;
  for (let i = 0; i < 300 * TICK_HZ && s.winner === null && !fled; i++) {
    step(s, swarm(s));
    fled = s.units.some(u => u.alive && u.type === 'hauler' && u.hp < 0.5 * 3 * TYPES.hauler.hpPer && u.order && u.order.kind === 'move' && u.order.y < 40 && u.y > 60);
  }
  assert.ok(fled, 'a hurt hauler pack turned for home');
});
