import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapFault, SIZES, PLANETS } from '../public/game/mapgen.mjs';
import { createGame, step, fingerprint, TICK_HZ } from '../public/game/sim.mjs';

test('generated maps: every size and planet, many seeds, all fit to play', () => {
  for (const size of Object.keys(SIZES)) for (const planet of Object.keys(PLANETS)) for (let seed = 1; seed <= 12; seed++) {
    const M = generateMap(seed * 977 + 5, { size, planet });
    assert.equal(mapFault(M), '', `${size} ${planet} seed ${seed}`);
    assert.equal(M.w, SIZES[size].w); assert.equal(M.tint, PLANETS[planet].tint);
    const kinds = M.posts.map(p => p.kind);
    for (const k of ['base', 'foundry', 'lab', 'skyport']) assert.equal(kinds.filter(x => x === k).length, 1, `one ${k}`);
    assert.equal(kinds.filter(x => x === 'pump').length, { small: 3, medium: 4, large: 5 }[size]);
    assert.ok(M.terrain.shapes.some(s => s.kind === 'ramp') && M.terrain.shapes.some(s => s.kind === 'chasm'));
  }
});

test('generated maps: the same seed gives the same map and the same game, different seeds differ', () => {
  const a = generateMap(4242, { size: 'medium', planet: 'ice' }), b = generateMap(4242, { size: 'medium', planet: 'ice' }), c = generateMap(4243, { size: 'medium', planet: 'ice' });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(JSON.stringify(a.posts), JSON.stringify(c.posts));
  const s = createGame({ seed: 7, map: a, explore: true }), t = createGame({ seed: 7, map: b, explore: true });
  assert.equal(s.mapName, 'random'); assert.equal(s.tint, 'ice');
  const orders = i => (i === 30 ? [{ side: 0, unit: 0, kind: 'advance', x: a.posts[1].x, y: a.posts[1].y }] : []);
  for (let i = 0; i < 60 * TICK_HZ; i++) { step(s, orders(i)); step(t, orders(i)); }
  assert.equal(fingerprint(s), fingerprint(t));
});
