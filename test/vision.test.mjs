// Fog of war: what a side can see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, levelAt, fingerprint, TYPES, HIGH, LOW } from '../public/game/sim.mjs';
import { sightGrid, seesPoint, seesUnit, SIGHT, SIGHT_POST, SIGHT_UP } from '../public/game/vision.mjs';

const put = (u, x, y) => { u.x = u.px = x; u.y = u.py = y; for (const m of u.models) { m.x = m.px = x; m.y = m.py = y; } };
const only = (s, keep) => { for (const u of s.units) if (!keep.includes(u) && !TYPES[u.type].structure) { u.alive = false; for (const m of u.models) m.alive = false; } };

test('a battalion sees the ground around it and no further; a held station watches too', () => {
  const s = createGame({ seed: 1, map: 'landing' });
  const line = s.units.find(u => u.side === 0 && u.type === 'line');
  only(s, [line]);
  for (const p of s.posts) p.owner = 1;
  put(line, 100, 160);
  let V = sightGrid(s, 0);
  assert.ok(seesPoint(V, 100, 160) && seesPoint(V, 100 + SIGHT.line - 6, 160));
  assert.ok(!seesPoint(V, 100 + SIGHT.line + 8, 160), 'not beyond its sight');
  const post = s.posts.find(p => Math.hypot(p.x - 100, p.y - 160) > SIGHT.line + SIGHT_POST + 10);
  assert.ok(!seesPoint(V, post.x, post.y));
  post.owner = 0;
  V = sightGrid(s, 0);
  assert.ok(seesPoint(V, post.x, post.y) && seesPoint(V, post.x, post.y - SIGHT_POST + 6), 'a station you hold sees');
});

test('flankers see furthest; the creatures\' side has its own picture', () => {
  assert.ok(SIGHT.flanker > SIGHT.line && SIGHT.line > SIGHT.siege);
  const s = createGame({ seed: 1, map: 'landing' });
  const nest = s.units.find(u => TYPES[u.type].structure);
  assert.ok(!seesPoint(sightGrid(s, 0), nest.x, nest.y), 'the nest starts out of sight');
  const pack = s.units.find(u => u.side === 1 && u.alive && !TYPES[u.type].structure);
  assert.ok(seesPoint(sightGrid(s, 1), pack.x, pack.y));
});

test('the top of a plateau cannot be seen from below, but can from a ramp or from on top, and further', () => {
  const s = createGame({ seed: 1, map: 'mesa' });
  const line = s.units.find(u => u.side === 0 && u.type === 'line');
  only(s, [line]);
  for (const p of s.posts) p.owner = 1;
  const foundry = s.posts.find(p => p.kind === 'foundry');
  assert.equal(levelAt(s, foundry), HIGH);
  // a spot on top (the middle of a sight square) and a spot on low ground within sight of it, but not close
  let top = null, low = null;
  for (let y = 150; y < 330 && !low; y += 4) for (let x = 60; x < 220 && !low; x += 4) {
    const t = { x: x + 2, y: y + 2 };
    if (levelAt(s, t) !== HIGH) continue;
    for (let a = 0; a < 16 && !low; a++) {
      const q = { x: t.x + Math.cos(a / 16 * 6.283) * 20, y: t.y + Math.sin(a / 16 * 6.283) * 20 };
      if (levelAt(s, q) === LOW) { top = t; low = q; }
    }
  }
  assert.ok(low, 'there is low ground 20 from a spot on high ground');
  put(line, low.x, low.y);
  assert.ok(!seesPoint(sightGrid(s, 0), top.x, top.y), 'hidden from below');
  assert.ok(seesPoint(sightGrid(s, 0), low.x, low.y));
  put(line, foundry.x, foundry.y + 8);
  const V = sightGrid(s, 0);
  assert.ok(seesPoint(V, foundry.x, foundry.y), 'seen from on top');
  let far = 0;
  for (let d = 0; d < 80; d++) if (seesPoint(V, line.x + d, line.y)) far = d;
  assert.ok(far > SIGHT.line, `sees further from high ground (${far})`);
});

test('an enemy pack shows only on seen ground, or once it is fighting you', () => {
  const s = createGame({ seed: 1, map: 'landing' });
  const line = s.units.find(u => u.side === 0 && u.type === 'line');
  const pack = s.units.find(u => u.side === 1 && u.type === 'grazer');
  only(s, [line, pack]);
  for (const p of s.posts) p.owner = 1;
  put(line, 100, 200); put(pack, 100, 200 - SIGHT.line - 20);
  let V = sightGrid(s, 0);
  assert.ok(!seesUnit(s, V, 0, pack), 'out of sight');
  assert.ok(seesUnit(s, V, 0, line), 'your own are always seen');
  pack.target = line.id;
  assert.ok(seesUnit(s, V, 0, pack), 'whatever is attacking you shows itself');
  pack.target = -1; line.target = pack.id;
  assert.ok(seesUnit(s, V, 0, pack), 'so does whatever you are shooting at');
  line.target = -1;
  put(pack, 100, 200 - 12);
  V = sightGrid(s, 0);
  assert.ok(seesUnit(s, V, 0, pack), 'in sight');
});

test('looking changes nothing in the battle', () => {
  const s = createGame({ seed: 4, map: 'mesa' });
  for (let i = 0; i < 40; i++) step(s, []);
  const before = fingerprint(s);
  const V = sightGrid(s, 0);
  for (const u of s.units) seesUnit(s, V, 0, u);
  assert.equal(fingerprint(s), before);
});
