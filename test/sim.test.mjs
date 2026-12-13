import test from 'node:test';
import assert from 'node:assert';
import { createBattle, step, fingerprint, modelDamage, aliveModels, TYPES, TICK_HZ, ORDER_COOLDOWN } from '../public/game/sim.mjs';
import { createAi } from '../public/game/ai.mjs';
import { duel, passive } from '../scripts/matchups.mjs';

function play(seed) {
  const s = createBattle({ seed });
  const ais = [createAi(0), createAi(1)];
  while (s.winner === null) step(s, [...ais[0](s), ...ais[1](s)]);
  return s;
}

test('same seed and same orders give exactly the same battle', () => {
  assert.equal(fingerprint(play(7)), fingerprint(play(7)));
  assert.notEqual(fingerprint(play(7)), fingerprint(play(8)));
});

test('a battle can be replayed from its order log alone', () => {
  const a = play(3);
  const b = createBattle({ seed: 3 });
  const byTick = new Map();
  for (const o of a.orderLog) { if (!byTick.has(o.tick)) byTick.set(o.tick, []); byTick.get(o.tick).push(o); }
  while (b.winner === null) step(b, byTick.get(b.tick) || []);
  assert.equal(fingerprint(a), fingerprint(b));
});

test('computer-vs-computer battles always finish, well inside the time cap', () => {
  for (let seed = 1; seed <= 20; seed++) assert.ok(play(seed).tick / TICK_HZ < 400, `seed ${seed}`);
});

test('a side cannot give orders to the other side\'s battalions', () => {
  const s = createBattle();
  step(s, [{ side: 1, unit: 0, kind: 'move', x: 50, y: 50 }]);
  assert.equal(s.units[0].pending, null);
  assert.equal(s.units[0].order, null);
});

test('orders cannot be spammed: a second order waits out the cooldown', () => {
  const s = createBattle();
  step(s, [{ side: 0, unit: 4, kind: 'move', x: 12, y: 100 }]);
  step(s, [{ side: 0, unit: 4, kind: 'move', x: 80, y: 138 }]);
  assert.equal(s.units[4].order.x, 12, 'first order is still the active one');
  for (let i = 0; i < ORDER_COOLDOWN * TICK_HZ; i++) step(s);
  assert.equal(s.units[4].order.x, 80, 'second order took over after the cooldown');
});

test('unit roles hold: flankers kill lone siege, line beats flankers head-on, guns hurt on the way in', () => {
  assert.equal(duel('flanker', 'siege').winner, 0);
  assert.equal(duel('flanker', 'line').winner, 1);
  // A deployed siege battalion takes a real bite out of a line battalion walking in.
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 115 }], [{ type: 'siege', x: 50, y: 55 }]] });
  step(s, [{ side: 0, unit: 0, kind: 'attack', target: 1 }]);
  while (!s.units[0].firing && s.winner === null) step(s);
  const lost = 900 - s.units[0].hp - s.units[0].shield;
  assert.ok(lost > 150, `lost only ${lost}`);
});

test('hitting the rear hurts more than hitting the front', () => {
  const s = createBattle({ armies: [[{ type: 'flanker', x: 50, y: 100 }], [{ type: 'line', x: 50, y: 90 }]] });
  const [f, l] = s.units;
  l.models[1].f = Math.PI / 2;          // facing the flanker
  const front = modelDamage(s, f, f.models[0], l, l.models[1]).dmg;
  l.models[1].f = -Math.PI / 2;         // back turned
  const rear = modelDamage(s, f, f.models[0], l, l.models[1]).dmg;
  assert.ok(rear >= front * 4, `${rear} vs ${front}`);
});

test('mechs are individuals: the ones nearest the enemy fall first, the rest close ranks', () => {
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 100 }], [{ type: 'line', x: 50, y: 84 }]] });
  const me = s.units[0];
  let firstDown = null;
  for (let i = 0; i < 3000 && s.winner === null && !firstDown; i++) { step(s); firstDown = s.events.find(e => e.type === 'down' && e.side === 0) || null; }
  assert.ok(firstDown, 'someone fell');
  assert.ok(firstDown.y < me.y, `first loss was in the front rank (fell at y=${firstDown.y}, battalion at ${me.y})`);
  assert.ok(me.models.slice(3).every(m => m.alive), 'the rear rank was untouched');
  // Survivors re-form: after a moment the front rank is full again.
  for (let i = 0; i < 40 && s.winner === null; i++) step(s);
  const front = me.models.filter(m => m.alive && m.y < me.y).length;
  assert.ok(front >= Math.min(3, aliveModels(me)), `front rank refilled (${front})`);
});

test('enemy mechs never end up standing on top of each other', () => {
  const s = createBattle({ seed: 5 });
  const ais = [createAi(0), createAi(1)];
  let worst = Infinity;
  while (s.winner === null) {
    step(s, [...ais[0](s), ...ais[1](s)]);
    if (s.tick % 10) continue;
    const all = [];
    for (const u of s.units) if (u.alive) for (const m of u.models) if (m.alive) all.push([u, m]);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      if (all[i][0].side === all[j][0].side) continue;       // friends may brush past each other while both are moving
      const gap = Math.hypot(all[i][1].x - all[j][1].x, all[i][1].y - all[j][1].y) - TYPES[all[i][0].type].modelR - TYPES[all[j][0].type].modelR;
      if (gap < worst) worst = gap;
    }
  }
  assert.ok(worst > -0.4, `deepest overlap ${worst.toFixed(2)}`);
});

test('doing nothing never wins against the computer', () => {
  for (let seed = 1; seed <= 15; seed++) {
    assert.equal(passive(seed, 0).winner, 1, `seed ${seed}, idle bottom`);
    assert.equal(passive(seed, 1).winner, 0, `seed ${seed}, idle top`);
  }
});

test('advance stops to fight on the way; march walks straight past', () => {
  const run = kind => {
    const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 120 }], [{ type: 'line', x: 58, y: 85 }]] });
    step(s, [{ side: 0, unit: 0, kind, x: 50, y: 40 }]);
    let fired = false;
    for (let i = 0; i < 12 * TICK_HZ && s.winner === null; i++) { step(s); if (s.units[0].firing) fired = true; }
    return { fired, y: s.units[0].y };
  };
  const adv = run('advance'), march = run('move');
  assert.equal(adv.fired, true);
  assert.ok(adv.y > 85, `advance should have halted near the enemy, at y=${adv.y}`);
  assert.equal(march.fired, false);
  assert.ok(march.y < 60, `march should have kept going, at y=${march.y}`);
});

test('an attack order sticks to its target, then carries on to the next enemy nearby', () => {
  // Enemy siege A is close (inside its own dead zone, so harmless), B is the ordered target, C is far away.
  const s = createBattle({ armies: [[{ type: 'line', x: 50, y: 110 }], [{ type: 'siege', x: 50, y: 96 }, { type: 'siege', x: 62, y: 84 }, { type: 'siege', x: 50, y: 15 }]] });
  const me = s.units[0];
  const until = (done, max = 2000) => { for (let i = 0; i < max && s.winner === null && !done(); i++) step(s); };
  step(s, [{ side: 0, unit: 0, kind: 'attack', target: 2 }]);
  until(() => false, 40);
  assert.equal(me.order.target, 2, 'ignores the closer one');
  until(() => !s.units[2].alive);
  assert.equal(s.units[2].alive, false);
  step(s);
  assert.equal(me.order && me.order.target, 1, 'moves on to the one nearby');
  until(() => !s.units[1].alive);
  step(s); step(s);
  assert.equal(me.alive, true);
  assert.equal(me.order, null, 'does not chase the one far away');
});

test('stop halts a battalion where it is, and siege mechs set up on the spot', () => {
  const s = createBattle({ armies: [[{ type: 'siege', x: 50, y: 150 }], [{ type: 'line', x: 50, y: 10 }]] });
  const me = s.units[0];
  step(s, [{ side: 0, unit: 0, kind: 'move', x: 50, y: 60 }]);
  for (let i = 0; i < 8 * TICK_HZ; i++) step(s);
  assert.equal(me.mode, 'mobile');
  step(s, [{ side: 0, unit: 0, kind: 'stop' }]);
  for (let i = 0; i < 5; i++) step(s);
  const y = me.y;
  assert.ok(y < 145 && y > 70, `stopped part-way, at y=${y}`);
  for (let i = 0; i < 4 * TICK_HZ; i++) step(s);
  assert.equal(me.y, y);
  assert.equal(me.mode, 'deployed');
});

test('a battalion walks around a friend that is standing still', () => {
  const s = createBattle({ armies: [[{ type: 'flanker', x: 50, y: 150 }, { type: 'line', x: 50, y: 120 }], [{ type: 'siege', x: 50, y: 5 }]] });
  step(s, [{ side: 0, unit: 0, kind: 'move', x: 50, y: 90 }]);
  let closest = Infinity;
  for (let i = 0; i < 10 * TICK_HZ; i++) { step(s); closest = Math.min(closest, Math.hypot(s.units[0].x - s.units[1].x, s.units[0].y - s.units[1].y)); }
  assert.ok(closest > 9, `passed ${closest.toFixed(1)} from the friend's centre`);
  assert.ok(Math.hypot(s.units[0].x - 50, s.units[0].y - 90) < 1.5, 'and still arrived');
  assert.ok(Math.abs(s.units[1].y - 120) < 0.01, 'without shoving the friend');
});

test('mechs of a battalion are individuals: they drift around their places, set off at different moments and never stack', async () => {
  const { createBattle, step, TYPES, TICK_HZ, STAGGER, setUp } = await import('../public/game/sim.mjs');
  const s = createBattle({ seed: 3, armies: [[{ type: 'line', x: 50, y: 150 }, { type: 'siege', x: 30, y: 150 }], [{ type: 'line', x: 50, y: 10 }]], timeCap: 3600 });
  const u = s.units[0], guns = s.units[1];
  // standing: each mech moves a little, none far from its place, none on top of another
  const start = u.models.map(m => ({ x: m.x, y: m.y }));
  let moved = 0;
  for (let i = 0; i < 6 * TICK_HZ; i++) step(s);
  u.models.forEach((m, i) => { const d = Math.hypot(m.x - start[i].x, m.y - start[i].y); if (d > 0.1) moved++; assert.ok(d < 2.5, 'stays near its place'); });
  assert.ok(moved >= 4, 'most of them have shifted');
  // setting off: not all on the same tick
  step(s, [{ side: 0, unit: 0, kind: 'move', x: 50, y: 100 }]);
  const first = new Array(u.models.length).fill(-1), from = u.models.map(m => ({ x: m.x, y: m.y }));
  for (let t = 0; t < 4 * TICK_HZ; t++) {
    step(s);
    u.models.forEach((m, i) => { if (first[i] < 0 && Math.hypot(m.x - from[i].x, m.y - from[i].y) > 0.6) first[i] = t; });
    for (let a = 0; a < u.models.length; a++) for (let b = a + 1; b < u.models.length; b++) assert.ok(Math.hypot(u.models[a].x - u.models[b].x, u.models[a].y - u.models[b].y) > TYPES.line.modelR, 'no two on one spot');
  }
  assert.ok(first.every(t => t >= 0), 'all set off');
  assert.ok(Math.max(...first) - Math.min(...first) >= 2 && Math.max(...first) - Math.min(...first) <= (STAGGER + 1.2) * TICK_HZ, `spread over a few ticks (${first})`);
  // siege mechs: ordered to move and stopped again, they do not all finish setting up on the same tick
  step(s, [{ side: 0, unit: 1, kind: 'move', x: 30, y: 140 }]);
  const ready = [-1, -1, -1];
  for (let t = 0; t < 30 * TICK_HZ; t++) { step(s); if (guns.mode === 'deployed' && t > 60) guns.models.forEach((m, i) => { if (ready[i] < 0 && setUp(s, guns, i)) ready[i] = t; }); }
  assert.ok(ready.every(t => t >= 0) && new Set(ready).size > 1, `set up at different moments (${ready})`);
});
