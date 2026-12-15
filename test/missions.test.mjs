import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, goalMet, whyNotBuild, TYPES, TICK_HZ } from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { MISSIONS, WORLDS, missionGame } from '../public/game/missions.mjs';

const start = (id, seed = 1) => { const m = MISSIONS.find(q => q.id === id), g = missionGame(m); return { m, g, s: createGame({ seed, map: g.map, ...g.options }) }; };

test('missions: fourteen, in world order, each with its texts, and every one starts', () => {
  assert.equal(MISSIONS.length, 14);
  MISSIONS.forEach((m, i) => {
    assert.equal(m.id, 'm' + i);
    assert.ok(WORLDS[m.world] && m.name && m.aim && m.brief && m.won);
    if (i) assert.ok(m.world >= MISSIONS[i - 1].world);
    const { s } = start(m.id);
    assert.ok(s.units.some(u => u.side === 0 && u.alive));
    for (let t = 0; t < 40; t++) step(s, []);
    assert.equal(s.winner, null);
  });
});

test('missions: the same mission is the same map every time', () => {
  const a = missionGame(MISSIONS[4]).map, b = missionGame(MISSIONS[4]).map;
  assert.deepEqual(a.posts, b.posts);
});

test('missions: Touchdown is five steps in order: look around, take a station, build a third battalion, give a march order, take a second station', () => {
  const { s } = start('m0');
  assert.deepEqual(s.units.filter(u => u.side === 0).map(u => u.type), ['line', 'line']);
  assert.deepEqual(s.units.filter(u => u.side === 1).map(u => u.type), ['grazer', 'grazer', 'tender']);
  assert.match(whyNotBuild(s, 0, 0, 'line'), /Not available/);
  for (const u of s.units) if (u.side === 1) { u.alive = false; u.hp = 0; for (const m of u.models) m.alive = false; }
  for (let t = 0; t < 40; t++) step(s, []);
  assert.equal(s.winner, null); assert.equal(s.goalAt, 0);          // killing the packs is not the goal
  const out = s.posts.filter(p => p.kind !== 'base');
  out[0].owner = 0; step(s, []);
  assert.equal(s.goalAt, 0);                                         // nor is a station: the first step is a lesson, passed only by the player's own report
  step(s, [{ side: 1, kind: 'lesson', name: 'look' }]); assert.equal(s.goalAt, 0);
  step(s, [{ side: 0, kind: 'lesson', name: 'march' }]); assert.equal(s.goalAt, 0);
  out[0].owner = -1; step(s, [{ side: 0, kind: 'lesson', name: 'look' }]);
  assert.equal(s.goalAt, 1);
  out[0].owner = 0; step(s, []);
  assert.equal(s.winner, null); assert.equal(s.goalAt, 2);          // step 1 done: not won, building is now allowed
  assert.ok(s.events.some(e => e.type === 'step'));
  assert.equal(whyNotBuild(s, 0, 0, 'flanker') === null || !/Not available/.test(whyNotBuild(s, 0, 0, 'flanker')), true);
  out[1].owner = 0; for (let t = 0; t < 5; t++) step(s, []);
  assert.equal(s.goalAt, 2);                                         // a second station does not skip the build step
  s.sides[0].res = 500; step(s, [{ side: 0, kind: 'build', post: s.posts.find(p => p.kind === 'base').id, type: 'flanker' }]);
  for (let t = 0; t < 14 * TICK_HZ && s.goalAt === 2; t++) step(s, []);
  assert.equal(s.goalAt, 3);
  for (let t = 0; t < 5; t++) step(s, []);
  assert.equal(s.goalAt, 3);                                         // the march step waits for a march order
  step(s, [{ side: 0, kind: 'lesson', name: 'march' }]);
  assert.equal(s.goalAt, 4);
  for (let t = 0; t < 3 && s.winner === null; t++) step(s, []);
  assert.equal(s.winner, 0); assert.equal(s.wonBy, 'goal');
});

test('missions: a hold goal counts only while it is met, needs the right kind, and time running out loses', () => {
  const { s } = start('m3');
  const foundry = s.posts.find(p => p.kind === 'foundry'), pump = s.posts.find(p => p.kind === 'pump');
  pump.owner = 0; assert.equal(goalMet(s), false);
  step(s, []); assert.equal(s.goal.ticks, 0);
  foundry.owner = 0; foundry.by = -1; assert.equal(goalMet(s), true);
  s.goal.ticks = s.goal.secs * TICK_HZ - 2;
  s.tick = 5; step(s, []);
  if (goalMet(s)) { step(s, []); assert.equal(s.winner, 0); }
  const late = start('m3').s; late.tick = late.timeCap * TICK_HZ; step(late, []);
  assert.equal(late.winner, 1);
});

test('missions: a mission with no nest has none, and the garden nest sends nothing until it is hurt', () => {
  assert.ok(!start('m1').s.units.some(u => TYPES[u.type].core));
  const { s } = start('m9'), quiet = createSwarm(1, { passive: true });
  const nest = s.units.find(u => TYPES[u.type].core), near = u => Math.hypot(u.x - nest.x, u.y - nest.y) < 60;
  const packs = s.units.filter(u => u.side === 1 && u !== nest && near(u)).map(u => u.id);
  for (let t = 0; t < 150 * TICK_HZ; t++) step(s, quiet(s));
  assert.ok(packs.every(id => !s.units[id].alive || near(s.units[id])), 'no pack has left the nest');
});
