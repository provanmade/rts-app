// Rifts (ground nobody can cross), finding the way round them, the large map,
// and the landing site as something that can be lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBattle, createGame, step, fingerprint, inRift, freePoint, walkDistance, riftBetween,
  TYPES, TICK_HZ, GAME_MAP, MAPS, DEFAULT_MAP, HOME_GRACE, POST_KINDS, CAPTURE_TIME,
} from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';

const run = (s, seconds, orders = () => []) => { for (let i = 0; i < seconds * TICK_HZ && s.winner === null; i++) step(s, orders(s)); return s; };
// A wall across the middle of the small map with one gap at its right-hand end.
const WALL = [{ x1: 0, y1: 200, x2: 150, y2: 200, r: 5 }];
function walled({ mine = [{ type: 'line', x: 40, y: 240 }], foes = [], posts = [], rifts = WALL } = {}) {
  const s = createBattle({ armies: [mine, [{ type: 'nest', x: 100, y: 20 }, ...foes]], map: GAME_MAP, posts, rifts, timeCap: 3600 });
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  return s;
}

test('the default map is the large one, with rifts and more stations', () => {
  const s = createGame({ seed: 1 });
  assert.equal(s.mapName, DEFAULT_MAP);
  assert.ok(s.map.w > GAME_MAP.w && s.map.h > GAME_MAP.h);
  assert.ok(s.rifts.length >= 6);
  assert.ok(s.posts.length > MAPS.landing.posts.length);
  for (const p of s.posts) assert.ok(!inRift(s, p, 12), 'no station on or beside a rift');
  for (const u of s.units) assert.ok(!inRift(s, u, 4), 'nobody starts in a rift');
  // every station and the nest can be walked to from the landing site
  const home = s.posts.find(p => p.home === 0);
  for (const p of [...s.posts, s.units.find(u => u.type === 'nest')]) assert.ok(walkDistance(s, home, p) < Infinity);
});

test('a battalion ordered to the far side of a rift walks round it and never stands in it', () => {
  const s = walled();
  const u = s.units[0];
  step(s, [{ side: 0, unit: 0, kind: 'move', x: 40, y: 160 }]);
  let worst = Infinity;
  for (let i = 0; i < 80 * TICK_HZ && u.order; i++) {
    step(s);
    assert.ok(!inRift(s, u), 'battalion centre in the rift');
    for (const m of u.models) assert.ok(!inRift(s, m, -0.5), 'a mech in the rift');
    worst = Math.min(worst, u.x);
  }
  assert.ok(Math.hypot(u.x - 40, u.y - 160) < 1.5, `arrived (at ${u.x.toFixed(1)}, ${u.y.toFixed(1)})`);
  assert.ok(walkDistance(s, { x: 40, y: 240 }, { x: 40, y: 160 }) > 200, 'the way round is much longer than the 80 straight across');
});

test('an order onto a rift goes to the nearest ground that can be stood on', () => {
  const s = walled();
  const at = freePoint(s, { x: 60, y: 200 });
  assert.ok(!inRift(s, at, 6));
  step(s, [{ side: 0, unit: 0, kind: 'move', x: 60, y: 200 }]);
  run(s, 2);
  assert.ok(!inRift(s, s.units[0].order, 6));
});

test('shots cross a rift; creatures that bite have to go round', () => {
  // Line mechs (range 18) and grazers face each other across the wall, 16 apart.
  const s = walled({ mine: [{ type: 'line', x: 40, y: 209 }], foes: [{ type: 'grazer', x: 40, y: 191 }] });
  const [mechs, , grazers] = s.units;
  assert.ok(riftBetween(s, mechs, grazers));
  step(s, [{ side: 1, unit: grazers.id, kind: 'attack', target: mechs.id }]);
  run(s, 4);
  assert.ok(grazers.hp < TYPES.grazer.models * TYPES.grazer.hpPer, 'the mechs shot across');
  assert.equal(mechs.hp + mechs.shield, TYPES.line.models * TYPES.line.hpPer + TYPES.line.shield, 'nothing bit them across the rift');
  for (const m of grazers.models) if (m.alive) assert.ok(!inRift(s, m, -0.5));
  // Given time, what is left of the pack comes round the end of the wall.
  const far = walled({ mine: [{ type: 'siege', x: 130, y: 215 }], foes: [{ type: 'hauler', x: 130, y: 185 }] });
  const hauler = far.units[2];
  step(far, [{ side: 1, unit: hauler.id, kind: 'attack', target: 0 }]);
  run(far, 25);
  assert.ok(hauler.y > 200 || far.units[0].hp < TYPES.siege.models * TYPES.siege.hpPer, 'the haulers got round');
});

test('the landing site takes longer to capture, and a side that loses it for too long is out', () => {
  const posts = [{ kind: 'base', x: 100, y: 292, owner: 0 }];
  const s = walled({ rifts: [], posts, mine: [{ type: 'line', x: 30, y: 60 }], foes: [{ type: 'hauler', x: 100, y: 292 }] });
  assert.ok(POST_KINDS.base.capture > CAPTURE_TIME);
  run(s, CAPTURE_TIME + 1);
  assert.equal(s.posts[0].owner, 0, 'still ours after the usual capture time');
  run(s, POST_KINDS.base.capture - CAPTURE_TIME);
  assert.equal(s.posts[0].owner, 1, 'taken');
  run(s, HOME_GRACE - 2);
  assert.equal(s.winner, null, 'there is time to take it back');
  run(s, 3);
  assert.equal(s.winner, 1, 'held too long: the creatures win');

  // Taking it back in time stops the clock.
  const t = walled({ rifts: [], posts, mine: [{ type: 'line', x: 100, y: 270 }], foes: [] });
  t.posts[0].owner = 1;
  run(t, 5);
  assert.ok(t.sides[0].away > 0);
  step(t, [{ side: 0, unit: 0, kind: 'move', x: 100, y: 292 }]);
  run(t, 25);
  assert.equal(t.posts[0].owner, 0);
  assert.equal(t.sides[0].away, 0);
  run(t, HOME_GRACE);
  assert.equal(t.winner, null);
});

test('the swarm raids the landing site', () => {
  const s = createGame({ seed: 4 }), swarm = createSwarm(1);
  const home = s.posts.find(p => p.home === 0);
  let raid = false, closest = Infinity;
  for (let i = 0; i < 240 * TICK_HZ && s.winner === null; i++) {
    const o = swarm(s);
    if (o.raid === home.id) raid = true;
    step(s, o);
    for (const u of s.units) if (u.alive && u.side === 1) closest = Math.min(closest, Math.hypot(u.x - home.x, u.y - home.y));
  }
  assert.ok(raid, 'a raid was sent');
  assert.ok(closest < 40, `creatures got to the landing site (closest ${closest.toFixed(0)})`);
});

test('the large map plays the same every time for the same seed', () => {
  const play = () => {
    const s = createGame({ seed: 9 }), swarm = createSwarm(1);
    for (let i = 0; i < 80 * TICK_HZ; i++) {
      const mine = i === 5 ? s.units.filter(u => u.side === 0).map(u => ({ side: 0, unit: u.id, kind: 'advance', x: 56, y: 322 })) : [];
      step(s, [...mine, ...swarm(s)]);
    }
    return fingerprint(s);
  };
  assert.equal(play(), play());
});
