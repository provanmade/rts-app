import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, fingerprint, TICK_HZ, TYPES, HOME_GRACE, knows, whyNotRefit } from '../public/game/sim.mjs';
import { generateSkirmish, skirmishFault } from '../public/game/mapgen.mjs';
import { createRival } from '../public/game/rival.mjs';

const kill = (s, u) => { u.alive = false; u.hp = 0; for (const m of u.models) m.alive = false; };

test('skirmish maps: every mix of sides, size and planet passes the checks and gives everyone the same start', () => {
  for (const sides of [['mech', 'feral'], ['mech', 'mech'], ['mech', 'feral', 'mech'], ['mech', 'mech', 'feral', 'feral']]) {
    for (const size of ['small', 'medium', 'large']) for (const planet of ['mars', 'ice']) for (let seed = 1; seed <= 3; seed++) {
      const M = generateSkirmish(seed * 101, { sides, size, planet });
      assert.equal(skirmishFault(M), '', `${sides} ${size} ${planet} ${seed}`);
      const s = createGame({ seed, map: M, explore: true });
      assert.equal(s.sides.length, sides.length);
      assert.ok(s.posts.filter(p => p.kind !== 'base').every(p => p.owner === -1), 'stations start empty');
      sides.forEach((k, i) => {
        assert.equal(s.sides[i].hasCore, k === 'feral'); assert.equal(s.sides[i].hasHome, k === 'mech');
        // each side has two extractors the same distance from its start as everyone else has
        const d = s.posts.filter(p => p.kind === 'pump').map(p => Math.hypot(p.x - M.starts[i].x, p.y - M.starts[i].y)).sort((a, b) => a - b);
        const d0 = s.posts.filter(p => p.kind === 'pump').map(p => Math.hypot(p.x - M.starts[0].x, p.y - M.starts[0].y)).sort((a, b) => a - b);
        assert.ok(Math.abs(d[0] - d0[0]) < 3 && Math.abs(d[1] - d0[1]) < 3);
      });
    }
  }
});

test('skirmish: same seed, same map and same game, with computer players on every side', () => {
  const run = () => {
    const s = createGame({ seed: 5, map: generateSkirmish(77, { sides: ['mech', 'feral', 'mech'] }), explore: true });
    const minds = s.sides.map(sd => createRival(sd.id));
    for (let i = 0; i < 60 * TICK_HZ; i++) step(s, minds.flatMap(m => m(s)));
    return fingerprint(s);
  };
  assert.equal(run(), run());
});

test('skirmish: nobody knows the map, and each side learns only what it has seen', () => {
  const M = generateSkirmish(9, { sides: ['mech', 'mech'] });
  const s = createGame({ seed: 1, map: M, explore: true });
  const [a, b] = M.starts;
  assert.ok(knows(s, 0, a.x, a.y) && !knows(s, 0, b.x, b.y));
  assert.ok(knows(s, 1, b.x, b.y) && !knows(s, 1, a.x, a.y));
});

test('skirmish: a side that is knocked out leaves the map and the others play on; the last one standing wins', () => {
  const M = generateSkirmish(21, { sides: ['mech', 'mech', 'feral'] });
  const s = createGame({ seed: 3, map: M, explore: true });
  // side 1's landing site cannot be taken while it stands: side 0 parks a battalion on it
  const home1 = s.posts.find(p => p.home === 1), hull1 = s.units.find(u => u.side === 1 && u.type === 'hq');
  assert.ok(hull1 && Math.hypot(hull1.x - home1.x, hull1.y - home1.y) < 1, 'the hull stands on the station');
  for (const u of s.units) if (u.side === 1 && u !== hull1) kill(s, u);
  const squat = s.units.find(u => u.side === 0 && u.type === 'line');
  squat.x = home1.x + 9; squat.y = home1.y; for (const m of squat.models) { m.x = m.px = home1.x + 9; m.y = m.py = home1.y; }
  const tough = () => { squat.hp = 1e6; for (const m of squat.models) m.hp = 1e5; };
  for (let i = 0; i < 30 * TICK_HZ; i++) { tough(); step(s); }
  assert.equal(home1.owner, 1, 'still theirs'); assert.ok(!s.sides[1].out);
  assert.ok(hull1.hp < TYPES.hq.hpPer, 'the battalion shot at it on its own');
  // destroyed: side 1 is out, and the empty site can then be occupied
  kill(s, hull1); step(s);
  assert.ok(s.sides[1].out, 'side 1 is out');
  for (let i = 0; i < 20 * TICK_HZ && home1.owner !== 0; i++) { tough(); step(s); }
  assert.equal(home1.owner, 0, 'side 0 occupied the ruin');
  home1.owner = -1;
  assert.equal(s.winner, null, 'the game goes on');
  assert.ok(!s.units.some(u => u.alive && u.side === 1), 'its battalions are gone');
  assert.ok(!s.posts.some(p => p.owner === 1));
  // a mech side with no battalions left is still in while it holds its landing site
  for (const u of s.units) if (u.side === 0 && u.type !== 'hq') kill(s, u);
  step(s);
  assert.ok(!s.sides[0].out && s.winner === null);
  // the nest falls: side 0 is the last one standing
  const nest = s.units.find(u => u.type === 'nest');
  kill(s, nest);
  step(s);
  assert.equal(s.winner, 0);
});

test('skirmish: a nest breeds faster and bigger for every station its side holds', () => {
  const pace = held => {
    const s = createGame({ seed: 2, map: generateSkirmish(31, { sides: ['mech', 'feral'] }) });
    for (const u of s.units) if (u.side === 0 && u.type !== 'hq') kill(s, u);
    s.posts.filter(p => p.kind !== 'base').slice(0, held).forEach(p => { p.owner = 1; });
    let n = 0;
    for (let i = 0; i < 180 * TICK_HZ; i++) { step(s); n += s.events.filter(e => e.type === 'spawn').length; s.posts.filter(p => p.kind !== 'base').slice(0, held).forEach(p => { p.owner = 1; }); }
    return n;
  };
  const none = pace(0), four = pace(4);
  // (with no station it starts above its limit and breeds nothing until it has losses to replace)
  assert.ok(four > none, `${none} then ${four}`);
});

test('skirmish: computer players take stations, and games between them end', () => {
  let ended = 0;
  for (const sides of [['mech', 'mech'], ['mech', 'feral']]) {
    const s = createGame({ seed: 4, map: generateSkirmish(55, { sides }), explore: true });
    const minds = s.sides.map(sd => createRival(sd.id));
    let took = [false, false];
    while (s.winner === null && s.tick < 25 * 60 * TICK_HZ) { step(s, minds.flatMap(m => m(s))); for (const e of s.events) if (e.type === 'captured') took[e.side] = true; }
    assert.ok(took[0] && took[1], 'both sides took a station');
    if (s.winner !== null) ended++;
  }
  assert.ok(ended >= 1);
});

test('skirmish: a landing site has a shield that comes back and a hull that never does', () => {
  const s = createGame({ seed: 4, map: generateSkirmish(41, { sides: ['mech', 'mech'] }), explore: true });
  const hull = s.units.find(u => u.side === 0 && u.type === 'hq'), m = hull.models[0];
  assert.ok(TYPES.hq.shield > 0 && Math.abs(m.shield - TYPES.hq.shield) < 1e-6);
  m.shield = 0; m.hp -= 500; m.lastHit = s.tick; hull.lastHitTick = s.tick;
  for (let i = 0; i < 3 * TICK_HZ; i++) step(s);
  assert.equal(m.shield, 0, 'nothing for the first seconds after a hit');
  for (let i = 0; i < 60 * TICK_HZ; i++) step(s);
  assert.ok(Math.abs(m.shield - TYPES.hq.shield) < 1e-6, 'the shield is back in full');
  assert.equal(m.hp, TYPES.hq.hpPer - 500, 'the hull is as it was left');
  assert.ok(whyNotRefit(s, hull), 'and it cannot be refitted');
});

test('difficulty: a side with an edge earns that much more or less from the same stations', () => {
  const make = edge => createGame({ seed: 5, map: generateSkirmish(5, { sides: ['mech', 'mech'], size: 'small', planet: 'mars' }), explore: true, edge });
  const earned = edge => { const s = make(edge); const before = s.sides.map(sd => sd.res); for (let i = 0; i < 100; i++) step(s, []); return s.sides.map((sd, i) => sd.res - before[i]); };
  const plain = earned(null), hard = earned([1, 1.35]), easy = earned([1, 0.7]);
  assert.ok(plain[1] > 0);
  assert.ok(Math.abs(plain[0] - hard[0]) < 1e-9 && Math.abs(plain[0] - easy[0]) < 1e-9);      // you are never touched
  assert.ok(Math.abs(hard[1] / plain[1] - 1.35) < 1e-6);
  assert.ok(Math.abs(easy[1] / plain[1] - 0.7) < 1e-6);
});

test('skirmish maps: a skyport for every side, the same distance from each start', () => {
  for (const [sides, labs] of [[['mech', 'mech'], 2], [['mech', 'feral', 'mech', 'mech'], 1]]) for (const size of ['small', 'medium', 'large']) {
    const M = generateSkirmish(303, { sides, size, planet: 'mars' });
    const ports = M.posts.filter(p => p.kind === 'skyport');
    assert.equal(ports.length, sides.length > 2 ? 4 : 2, `${sides.length} sides ${size}`);
    assert.equal(M.posts.filter(p => p.kind === 'lab').length, labs);
    const near = a => Math.min(...ports.map(p => Math.hypot(p.x - a.x, p.y - a.y)));
    for (const a of M.starts) assert.ok(Math.abs(near(a) - near(M.starts[0])) < 3);
  }
});

test('the computer gathers before it goes for a landing site, and uses strikers once it holds a skyport', () => {
  const M = generateSkirmish(2 * 7919 + 13, { sides: ['mech', 'mech'], size: 'medium', planet: 'mars' });
  const s = createGame({ seed: 2, map: M, explore: true });
  const minds = s.sides.map(sd => createRival(sd.id));
  const hulls = s.units.filter(u => u.type === 'hq');
  let bombs = 0, firstHit = Infinity;
  for (let i = 0; i < 12 * 60 * TICK_HZ && s.winner === null; i++) {
    step(s, minds.flatMap(m => m(s)));
    for (const e of s.events) if (e.type === 'bomb') bombs++;
    if (firstHit === Infinity && hulls.some(h => h.hp + h.shield < TYPES.hq.hpPer + TYPES.hq.shield)) firstHit = s.tick / TICK_HZ / 60;
  }
  assert.ok(bombs > 0, 'somebody flew a bombing run');
  assert.ok(firstHit > 4, `no landing site is attacked in the first four minutes (first at ${firstHit.toFixed(1)})`);
});
