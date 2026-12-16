// The second wave of units: flight, who can shoot up, bombing runs, harriers that land, climbers, the skyport.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBattle, createGame, step, TYPES, TICK_HZ, GAME_MAP, MAPS, POST_KINDS, COST, CAPTURE_TIME,
  flies, canHit, aliveModels, whyNotBuild, levelAt, inRift, walkDistance, fingerprint,
} from '../public/game/sim.mjs';

function quiet({ mine = [], foes = [], posts = [], supplies = 0, map = GAME_MAP, terrain = null } = {}) {
  const s = createBattle({ armies: [mine, [{ type: 'nest', x: 100, y: 20 }, ...foes]], map, posts, supplies, timeCap: 3600, terrain });
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  return s;
}
const run = (s, secs, orders) => { for (let i = 0; i < secs * TICK_HZ && s.winner === null; i++) step(s, orders ? orders(s) : []); };
const of = (s, type) => s.units.find(u => u.type === type);

test('only some kinds can shoot at things in the air', () => {
  const s = quiet({ mine: [{ type: 'line', x: 50, y: 200 }, { type: 'siege', x: 60, y: 200 }, { type: 'flanker', x: 70, y: 200 }, { type: 'sentinel', x: 80, y: 200 }, { type: 'skiff', x: 90, y: 200 }],
    foes: [{ type: 'drake', x: 50, y: 100 }, { type: 'grazer', x: 60, y: 100 }, { type: 'tender', x: 70, y: 100 }, { type: 'harrier', x: 80, y: 100 }, { type: 'hauler', x: 90, y: 100 }, { type: 'climber', x: 110, y: 100 }] });
  const up = t => canHit(of(s, t), of(s, 'drake')), down = t => canHit(of(s, t), of(s, 'grazer'));
  assert.deepEqual(['line', 'siege', 'flanker', 'sentinel', 'skiff'].map(up), [true, false, false, true, true]);
  assert.deepEqual(['line', 'siege', 'flanker', 'sentinel', 'skiff'].map(down), [true, true, true, false, true]);
  const sk = of(s, 'skiff');
  assert.deepEqual(['grazer', 'tender', 'harrier', 'hauler', 'climber', 'drake'].map(t => canHit(of(s, t), sk)), [false, true, false, false, false, true]);
  // an order to attack something you cannot reach is refused
  step(s, [{ side: 0, unit: of(s, 'siege').id, kind: 'attack', target: of(s, 'drake').id }, { side: 0, unit: of(s, 'sentinel').id, kind: 'attack', target: of(s, 'grazer').id }]);
  assert.equal(of(s, 'siege').pending, null);
  assert.equal(of(s, 'sentinel').pending, null);
});

test('sentinels shoot drakes down and ignore what walks; siege mechs cannot touch drakes', () => {
  for (const type of ['sentinel', 'siege']) {
    const s = quiet({ mine: [{ type, x: 100, y: 200 }], foes: [{ type: 'drake', x: 100, y: 176 }] });
    const d = of(s, 'drake'), hp = d.hp;
    run(s, 8);
    if (type === 'sentinel') assert.ok(d.hp < hp * 0.6, 'the sentinel hurts it'); else assert.equal(d.hp, hp);
  }
  const s = quiet({ mine: [{ type: 'sentinel', x: 100, y: 200 }], foes: [{ type: 'grazer', x: 100, y: 191 }] });
  const g = of(s, 'grazer'), hp = g.hp;
  run(s, 4);
  assert.equal(g.hp, hp, 'grazers are not its business');
  assert.ok(of(s, 'sentinel').hp + of(s, 'sentinel').shield < 320 + 160, 'and they bite it');
});

test('skiffs fly over a chasm and fire while moving; line mechs do neither', () => {
  const terrain = { wobble: 0, grain: 24, shapes: [{ kind: 'chasm', line: [[-10, 200], [210, 200]], r: 8 }] };
  const s = quiet({ mine: [{ type: 'skiff', x: 80, y: 260 }, { type: 'line', x: 120, y: 260 }], foes: [{ type: 'hauler', x: 86, y: 170 }], terrain });
  const sk = of(s, 'skiff'), ln = of(s, 'line'), h = of(s, 'hauler'), hp = h.hp;
  h.heals = 0;
  step(s, [{ side: 0, unit: sk.id, kind: 'move', x: 80, y: 120 }, { side: 0, unit: ln.id, kind: 'move', x: 120, y: 120 }]);
  let firedMoving = false, overChasm = false;
  for (let i = 0; i < 12 * TICK_HZ; i++) {
    step(s, []);
    if (sk.moving && sk.firing) firedMoving = true;
    if (Math.abs(sk.y - 200) < 3) overChasm = true;
    assert.ok(!(ln.moving && ln.firing), 'line mechs never fire on the move');
  }
  assert.ok(overChasm, 'straight across the chasm');
  assert.ok(Math.hypot(sk.x - 80, sk.y - 120) < 3, 'and it kept going to where it was sent');
  assert.ok(firedMoving, 'firing as it passed');
  assert.ok(ln.y > 205, 'the line mechs are still on the near side');
});

test('a striker makes a bombing run, goes home to rearm, and comes again', () => {
  const s = quiet({ mine: [{ type: 'striker', x: 50, y: 250 }], foes: [{ type: 'hauler', x: 120, y: 150 }, { type: 'drake', x: 20, y: 60 }],
    posts: [{ kind: 'base', x: 50, y: 262, owner: 0 }] });
  const st = of(s, 'striker'), h = of(s, 'hauler'), full = h.hp;
  assert.equal(st.ammo, 1);
  step(s, [{ side: 0, unit: st.id, kind: 'attack', target: of(s, 'drake').id }]);
  assert.equal(st.pending, null, 'it cannot bomb something in the air');
  step(s, [{ side: 0, unit: st.id, kind: 'attack', target: h.id }]);
  let bombs = 0, rearmed = 0, low = full;
  for (let i = 0; i < 70 * TICK_HZ && h.alive; i++) {
    step(s, []);
    for (const e of s.events) { if (e.type === 'bomb') bombs++; if (e.type === 'rearmed') rearmed++; }
    low = Math.min(low, h.hp);
    if (bombs === 1 && !rearmed) assert.equal(st.ammo, 0);
  }
  assert.ok(low <= full - TYPES.striker.bomb.damage * 3 * 2 && low > full - TYPES.striker.bomb.damage * 3 * 3, `the first run hit all three haulers with three bombs, the outer two less than the middle one (lowest ${low} of ${full})`);
  assert.ok(rearmed >= 1, 'it rearmed at the landing site');
  assert.ok(bombs >= 2 || !h.alive, 'and went again');
});

test('harriers fly in, come down to bite, and can only then be hit by everything', () => {
  const s = quiet({ mine: [{ type: 'siege', x: 100, y: 240 }, { type: 'flanker', x: 100, y: 262 }], foes: [{ type: 'harrier', x: 100, y: 120 }] });
  const ha = of(s, 'harrier'), sg = of(s, 'siege'), fl = of(s, 'flanker');
  assert.ok(flies(ha));
  assert.ok(!canHit(fl, ha));
  step(s, [{ side: 1, unit: ha.id, kind: 'attack', target: sg.id }]);
  let landedAt = -1;
  for (let i = 0; i < 20 * TICK_HZ && landedAt < 0; i++) { step(s, []); if (ha.landed) landedAt = s.tick; else assert.equal(ha.hp, 240, 'untouched on the way in'); }
  assert.ok(landedAt > 0 && landedAt < 10 * TICK_HZ, 'they are fast');
  assert.ok(canHit(fl, ha), 'down, the flankers can shoot them');
  run(s, 6);
  assert.ok(sg.hp + sg.shield < 330 + 120, 'the guns are being bitten');
  assert.ok(ha.hp < 240, 'and the flankers are killing harriers');
  // told to leave, they need a moment to get back up
  if (ha.alive) {
    step(s, [{ side: 1, unit: ha.id, kind: 'move', x: 100, y: 60 }]);
    run(s, 0.5); assert.ok(ha.landed, 'still down');
    run(s, 3.5); assert.ok(!ha.landed && ha.y < 235, 'away');
  }
});

test('flyers cannot take a station; climbers walk over a cliff', () => {
  const s = quiet({ mine: [{ type: 'skiff', x: 60, y: 250 }], posts: [{ kind: 'pump', x: 60, y: 250, owner: 1 }] });
  run(s, CAPTURE_TIME + 3);
  assert.equal(s.posts[0].owner, 1);
  assert.equal(s.posts[0].prog, 0);
  const terrain = { wobble: 0, grain: 24, shapes: [{ kind: 'high', poly: [[-20, 150], [220, 150], [220, 210], [-20, 210]] }] };
  const t = quiet({ mine: [{ type: 'line', x: 100, y: 300 }], foes: [{ type: 'climber', x: 100, y: 110 }, { type: 'grazer', x: 60, y: 110 }], terrain });
  const cl = of(t, 'climber'), gr = of(t, 'grazer');
  step(t, [{ side: 1, unit: cl.id, kind: 'move', x: 100, y: 250 }, { side: 1, unit: gr.id, kind: 'move', x: 60, y: 250 }]);
  run(t, 22);
  assert.ok(Math.hypot(cl.x - 100, cl.y - 250) < 4, `the climbers went over the top (at ${cl.y.toFixed(0)})`);
  assert.ok(gr.y < 150, 'the grazers have no way up and stay behind');
});

test('the skyport builds flyers, the foundry sentinels, and the nest breeds the new kinds only from stations it holds', () => {
  const posts = [{ kind: 'base', x: 50, y: 290, owner: 0 }, { kind: 'skyport', x: 150, y: 250, owner: 0 }, { kind: 'foundry', x: 150, y: 150, owner: 0 }];
  const s = quiet({ mine: [{ type: 'line', x: 50, y: 270 }], posts, supplies: 2000 });
  assert.match(whyNotBuild(s, 0, 0, 'skiff'), /cannot build/);
  assert.match(whyNotBuild(s, 0, 1, 'line'), /cannot build/);
  assert.equal(whyNotBuild(s, 0, 1, 'skiff'), '');
  assert.equal(whyNotBuild(s, 0, 1, 'striker'), '');
  assert.equal(whyNotBuild(s, 0, 2, 'sentinel'), '');
  assert.match(whyNotBuild(s, 0, 0, 'sentinel'), /cannot build/);
  for (const t of ['sentinel', 'skiff', 'striker']) assert.ok(COST[t] > 0);
  const kinds = holds => {
    const g = quiet({ mine: [{ type: 'line', x: 50, y: 300 }], posts: posts.map((p, i) => ({ ...p, owner: i && holds.includes(p.kind) ? 1 : 0 })) });
    const nest = of(g, 'nest'); nest.spawnTick = 1;
    const seen = new Set();
    for (let i = 0; i < 16; i++) { nest.spawnTick = 1; step(g, []); for (const e of g.events) if (e.type === 'spawn') seen.add(e.unitType); for (const u of g.units) if (u.side === 1 && u !== nest) { u.alive = false; } }
    return ['harrier', 'drake', 'climber'].filter(k => seen.has(k));
  };
  assert.deepEqual(kinds([]), []);
  assert.deepEqual(kinds(['skyport']), ['harrier', 'drake']);
  assert.deepEqual(kinds(['foundry']), ['climber']);
  assert.deepEqual(kinds(['skyport', 'foundry']), ['harrier', 'drake', 'climber']);
});

test('the ice map: every station and the nest can be walked to, both maps on offer have a skyport, same seed same game', () => {
  const s = createGame({ seed: 5, map: 'ice' });
  const home = s.posts.find(p => p.home === 0), nest = s.units.find(u => u.type === 'nest');
  for (const p of s.posts) { assert.ok(walkDistance(s, home, p) < 600, `${p.kind} at ${p.x},${p.y} can be reached`); assert.ok(!inRift(s, p, 8), `${p.kind} stands clear of walls`); }
  assert.ok(walkDistance(s, home, nest) < 700, 'so can the nest');
  for (const name of Object.keys(MAPS).filter(n => !MAPS[n].retired)) assert.ok(MAPS[name].posts.some(p => p.kind === 'skyport'), `${name} has a skyport`);
  assert.deepEqual(Object.keys(MAPS).filter(n => !MAPS[n].retired).sort(), ['ice', 'mesa']);
  const a = createGame({ seed: 9, map: 'ice' }), b = createGame({ seed: 9, map: 'ice' });
  const orders = t => (t === 40 ? [{ side: 0, unit: 0, kind: 'advance', x: 130, y: 250 }, { side: 0, unit: 4, kind: 'move', x: 56, y: 322 }] : []);
  for (let i = 0; i < 90 * TICK_HZ; i++) { step(a, orders(i)); step(b, orders(i)); }
  assert.equal(fingerprint(a), fingerprint(b));
});

test('skiffs are the fighters: they shoot strikers down, and a bombing pass maims a line battalion without wiping it', () => {
  const air = createBattle({ armies: [[{ type: 'skiff', x: 100, y: 200 }], [{ type: 'striker', x: 100, y: 190 }]], map: GAME_MAP, timeCap: 3600 });
  const sk = of(air, 'skiff'), bm = of(air, 'striker'), full = bm.hp + bm.shield;
  step(air, [{ side: 0, unit: sk.id, kind: 'attack', target: bm.id }]);
  run(air, 6);
  assert.ok(bm.hp + bm.shield < full * 0.45, `six seconds of skiff fire more than halves a striker battalion (${Math.round(bm.hp + bm.shield)} of ${full})`);

  const s = createBattle({ armies: [[{ type: 'striker', x: 100, y: 120 }], [{ type: 'line', x: 100, y: 80 }]], map: GAME_MAP, timeCap: 3600, posts: [{ kind: 'base', x: 100, y: 130, owner: 0 }] });
  const b = of(s, 'striker'), lm = of(s, 'line');
  step(s, [{ side: 0, unit: b.id, kind: 'attack', target: lm.id }]);
  let dropped = false;
  for (let i = 0; i < 20 * TICK_HZ && !dropped; i++) { step(s, []); if (s.events.some(e => e.type === 'bomb')) dropped = true; }
  step(s, []);
  assert.ok(dropped, 'the bombs fell');
  assert.equal(aliveModels(lm), 6, 'one pass kills nobody in a fresh line battalion');
  assert.ok(lm.hp + lm.shield < 900 - 250, 'but it hurts');
});
