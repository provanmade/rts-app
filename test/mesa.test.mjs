// Free-form ground: plateaus with cliffs, ramps and chasms (the "Broken mesa" map).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, step, fingerprint, inRift, freePoint, walkDistance, riftBetween, groundOf, levelAt, rangeOf, onRidge, waypoint,
  TYPES, TICK_HZ, MAPS, LOW, HIGH, RAMP, CHASM, HIGH_GROUND_RANGE,
} from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';

const game = () => { const s = createGame({ seed: 1, map: 'mesa' }); s.units.find(u => u.type === 'nest').spawnTick = 1e9; return s; };
const kill = (s, keep) => { for (const u of s.units) if (!keep(u) && u.type !== 'nest') { u.alive = false; for (const m of u.models) m.alive = false; } };
const wallAt = (s, p) => { const g = groundOf(s); return g.wall[Math.floor(p.y) * g.w + Math.floor(p.x)] === 1; };

test('the mesa map has high ground, ramps and chasms, and everything on it can be reached', () => {
  const s = game(), g = groundOf(s);
  const n = [0, 0, 0, 0];
  for (const v of g.lev) n[v]++;
  assert.ok(n[HIGH] > 0.15 * g.lev.length && n[RAMP] > 0 && n[CHASM] > 0 && n[LOW] > n[HIGH]);
  const home = s.posts.find(p => p.home === 0);
  for (const p of [...s.posts, s.units.find(u => u.type === 'nest')]) {
    assert.ok(walkDistance(s, home, p) < Infinity, `${p.kind || p.type} can be walked to`);
    assert.ok(!inRift(s, p, 12), `${p.kind || p.type} is clear of cliffs and chasms`);
  }
  for (const u of s.units) assert.ok(!wallAt(s, u), 'nobody starts in a cliff');
  assert.equal(levelAt(s, s.posts.find(p => p.kind === 'foundry')), HIGH);
  assert.equal(levelAt(s, s.units.find(u => u.type === 'nest')), HIGH);
  assert.equal(levelAt(s, home), LOW);
  // no pocket of ground that an order could land on and nobody could reach
  for (let y = 6; y < s.map.h; y += 6) for (let x = 6; x < s.map.w; x += 6) {
    const at = freePoint(s, { x, y });
    assert.ok(walkDistance(s, home, at) < Infinity, `ground near ${x},${y} can be reached`);
  }
});

test('the older maps have no free-form ground and behave as before', () => {
  for (const name of ['rift', 'landing']) { const s = createGame({ seed: 1, map: name }); assert.equal(s.terrain, null); assert.equal(groundOf(s), null); }
});

test('the only way onto a plateau is a ramp: a battalion ordered up walks round to one', () => {
  const s = game();
  kill(s, u => u.id === 0);
  const u = s.units[0], top = s.posts.find(p => p.kind === 'foundry');
  // start it right under the mesa's east cliff, well away from any ramp
  u.x = 210; u.y = 286; for (const m of u.models) { m.x = u.x; m.y = u.y; }
  assert.ok(walkDistance(s, u, top) > 1.2 * Math.hypot(u.x - top.x, u.y - top.y), 'the walk is much longer than the straight line');
  step(s, [{ side: 0, unit: 0, kind: 'move', x: top.x, y: top.y + 14 }]);
  let onRamp = false;
  for (let i = 0; i < 120 * TICK_HZ && u.order; i++) {
    step(s);
    assert.ok(!wallAt(s, u), `battalion centre in a cliff at ${u.x.toFixed(1)}, ${u.y.toFixed(1)}`);
    for (const m of u.models) assert.ok(!wallAt(s, m) || inRift(s, m, 0.5), 'a mech inside a cliff');
    if (levelAt(s, u) === RAMP) onRamp = true;
  }
  assert.ok(onRamp, 'it went up a ramp');
  assert.equal(levelAt(s, u), HIGH);
  assert.ok(Math.hypot(u.x - top.x, u.y - (top.y + 14)) < 2, 'and arrived');
});

test('an order onto a cliff or into a chasm goes to the nearest ground that can be stood on', () => {
  const s = game(), g = groundOf(s);
  let tried = 0;
  for (let y = 10; y < s.map.h - 10; y += 7) for (let x = 10; x < s.map.w - 10; x += 7) {
    if (!g.wall[y * g.w + x]) continue;
    tried++;
    assert.ok(!inRift(s, freePoint(s, { x, y }), 5));
  }
  assert.ok(tried > 20);
});

test('high ground gives range and cover; ramps and low ground do not', () => {
  const s = game();
  const u = s.units[0], top = s.posts.find(p => p.kind === 'foundry');
  const low = rangeOf(s, u);
  u.x = top.x; u.y = top.y;
  assert.ok(onRidge(s, u));
  assert.ok(Math.abs(rangeOf(s, u) - low * HIGH_GROUND_RANGE) < 1e-9);
  const g = groundOf(s), c = g.lev.indexOf(RAMP);
  assert.ok(!onRidge(s, { x: c % g.w + 0.5, y: Math.floor(c / g.w) + 0.5 }));
});

test('creatures that bite cannot attack up or down a cliff, but can along a ramp', () => {
  const s = game();
  // across the mesa's south-west cliff
  assert.ok(riftBetween(s, { x: 100, y: 318 }, { x: 112, y: 284 }));
  // up the mesa's south ramp
  assert.ok(!riftBetween(s, { x: 140, y: 318 }, { x: 140, y: 284 }));
  assert.equal(levelAt(s, { x: 112, y: 284 }), HIGH);
  assert.equal(levelAt(s, { x: 100, y: 318 }), LOW);
});

test('same seed, same game on the mesa map', () => {
  const play = () => {
    const s = createGame({ seed: 5, map: 'mesa' }), swarm = createSwarm(1);
    for (let i = 0; i < 150 * TICK_HZ && s.winner === null; i++) {
      const orders = swarm(s).slice();
      if (i === 20) for (const u of s.units) if (u.side === 0) orders.push({ side: 0, unit: u.id, kind: 'advance', x: 140, y: 262 });
      step(s, orders);
    }
    return fingerprint(s);
  };
  assert.equal(play(), play());
});

test('a mech left far behind, with cliffs in the way, finds its own way back to its battalion', () => {
  const s = createGame({ seed: 5, map: 'mesa' });
  for (const u of s.units) if (u.side === 1 && !TYPES[u.type].structure) { u.alive = false; for (const m of u.models) m.alive = false; }
  const u = s.units.find(q => q.side === 0 && q.type === 'siege');
  // the battalion stands on the mesa by the foundry; one of its mechs is still back at the landing site
  const foundry = s.posts.find(p => p.kind === 'foundry'), home = s.posts.find(p => p.home);
  const back = u.models[0], bx = home.x + 8, by = home.y - 10;
  u.x = foundry.x; u.y = foundry.y + 6; u.px = u.x; u.py = u.y;
  for (const m of u.models) { m.x = u.x; m.y = u.y; }
  back.x = bx; back.y = by;
  assert.equal(levelAt(s, u), 1, 'the battalion is on high ground');
  for (let t = 0; t < 150 * TICK_HZ; t++) step(s, []);
  const d = Math.hypot(back.x - u.x, back.y - u.y);
  assert.ok(d < 8, `the mech rejoined (it is ${d.toFixed(1)} away)`);
});
