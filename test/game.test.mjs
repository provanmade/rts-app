// The economy: stations, supplies, building, research, refits, and the bigger map.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBattle, createGame, step, fingerprint, modelDamage, maxShield, speedOf, aliveModels, battalions, refitCost,
  whyNotBuild, whyNotResearch, whyNotRefit, whyNotWork, workCost, battalionLimit, postGuns, WORKS, SIEGE_QUIET,
  TYPES, TICK_HZ, GAME_MAP, POST_KINDS, COST, TECH, RESEARCH_TIME, CAPTURE_TIME, BUILD_TIME, MAX_BATTALIONS, FEED_STEP, SPAWN_EVERY,
} from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';

const run = (s, seconds, orders = () => []) => { for (let i = 0; i < seconds * TICK_HZ && s.winner === null; i++) step(s, orders(s)); return s; };
// A quiet map: my battalions where I put them, a nest far away that never gets to produce.
function quiet({ mine = [{ type: 'line', x: 50, y: 250 }], foes = [], posts = [], supplies = 0 } = {}) {
  const s = createBattle({ armies: [mine, [{ type: 'nest', x: 100, y: 20 }, ...foes]], map: GAME_MAP, posts, supplies, timeCap: 3600 });
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  return s;
}

test('the game map is bigger than one screen and units can use all of it', () => {
  const s = createGame({ seed: 3, map: 'landing' });
  assert.deepEqual(s.map, GAME_MAP);
  assert.ok(s.map.w >= 200 && s.map.h >= 300);
  const q = quiet();
  run(q, 60, st => (st.tick === 0 ? [{ side: 0, unit: 0, kind: 'move', x: 190, y: 300 }] : []));
  assert.ok(q.units[0].x > 150, 'walked past the old 100-wide map');
});

test('the same seed and orders give the same game, supplies and stations included', () => {
  const play = () => {
    const s = createGame({ seed: 11, map: 'landing' }), swarm = createSwarm(1);
    for (let i = 0; i < 90 * TICK_HZ; i++) {
      const mine = i === 5 ? s.units.filter(u => u.side === 0).map(u => ({ side: 0, unit: u.id, kind: 'advance', x: 45, y: 232 })) : [];
      if (i === 40) mine.push({ side: 0, kind: 'build', post: 0, type: 'flanker' });
      step(s, [...mine, ...swarm(s)]);
    }
    return fingerprint(s);
  };
  assert.equal(play(), play());
});

test('standing alone on a station takes it; a creature nearby stops that', () => {
  const posts = [{ kind: 'pump', x: 50, y: 250, owner: 1 }];
  const s = quiet({ posts });
  run(s, CAPTURE_TIME - 1);
  assert.equal(s.posts[0].owner, 1, 'not yet');
  assert.ok(s.posts[0].prog > 0.8);
  let took = false;
  for (let i = 0; i < 2 * TICK_HZ; i++) { step(s); if (s.events.some(e => e.type === 'captured' && e.side === 0)) took = true; }
  assert.equal(s.posts[0].owner, 0);
  assert.ok(took, 'announced');

  const c = quiet({ posts, mine: [{ type: 'siege', x: 50, y: 250 }], foes: [{ type: 'hauler', x: 56, y: 250 }] });
  run(c, 3);      // siege mechs cannot hit anything this close, so the hauler stays
  assert.equal(c.posts[0].prog, 0, 'contested: no progress');
});

test('a station left alone part-way goes back to its owner', () => {
  const s = quiet({ posts: [{ kind: 'pump', x: 50, y: 250, owner: 1 }] });
  run(s, 4);
  assert.ok(s.posts[0].prog > 0.4);
  run(s, 20, st => (st.units[0].order ? [] : [{ side: 0, unit: 0, kind: 'move', x: 120, y: 250 }]));
  assert.equal(s.posts[0].prog, 0);
  assert.equal(s.posts[0].owner, 1);
});

test('stations pay supplies to whoever holds them', () => {
  const s = quiet({ posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 200, owner: 1 }] });
  run(s, 10);
  const want = (POST_KINDS.base.income + POST_KINDS.pump.income) * 10;
  assert.ok(Math.abs(s.sides[0].res - want) < 0.01, `got ${s.sides[0].res}, wanted ${want}`);
  assert.equal(s.sides[0].income, POST_KINDS.base.income + POST_KINDS.pump.income);
});

test('building costs supplies, takes time, and is refused when it should be', () => {
  const posts = [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 250, owner: 0 }, { kind: 'foundry', x: 150, y: 150, owner: 1 }];
  const s = quiet({ posts, supplies: COST.line + 10 });
  assert.match(whyNotBuild(s, 0, 1, 'line'), /cannot build/);
  assert.match(whyNotBuild(s, 0, 2, 'line'), /do not hold/);
  assert.match(whyNotBuild(s, 0, 0, 'siege'), /Not enough/);
  assert.equal(whyNotBuild(s, 0, 0, 'line'), '');
  step(s, [{ side: 0, kind: 'build', post: 0, type: 'line' }, { side: 1, kind: 'build', post: 0, type: 'line' }]);
  assert.ok(s.sides[0].res < 12, 'paid once');
  assert.equal(battalions(s, 0), 2, 'the one being built counts');
  assert.match(whyNotBuild(s, 0, 0, 'flanker'), /Already building/);
  run(s, BUILD_TIME - 1);
  assert.equal(s.units.filter(u => u.side === 0).length, 1);
  run(s, 1.5);
  const built = s.units.filter(u => u.side === 0);
  assert.equal(built.length, 2);
  assert.equal(built[1].type, 'line');
  assert.ok(Math.hypot(built[1].x - 50, built[1].y - 250) < 30, 'appears beside the station');
});

test('no more than the battalion limit', () => {
  const mine = Array.from({ length: MAX_BATTALIONS }, (_, i) => ({ type: 'flanker', x: 20 + i * 20, y: 280 }));
  const s = quiet({ mine, posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }], supplies: 1000 });
  assert.match(whyNotBuild(s, 0, 0, 'line'), /already have/);
  step(s, [{ side: 0, kind: 'build', post: 0, type: 'line' }]);
  assert.equal(s.posts[0].build, null);
});

test('research needs a lab and makes every battalion better', () => {
  const s = quiet({ posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'lab', x: 150, y: 250, owner: 1 }], supplies: 2000 });
  assert.match(whyNotResearch(s, 0, 'weapons'), /lab/);
  step(s, [{ side: 0, kind: 'research', tech: 'weapons' }]);
  assert.equal(s.sides[0].tech.weapons, 0);
  s.posts[1].owner = 0;
  const u = s.units[0], foe = s.units.find(x => x.type === 'nest');
  const before = { dmg: modelDamage(s, u, u.models[0], foe, foe.models[0]).dmg, shield: maxShield(s, u), speed: speedOf(s, u) };
  // research takes time, one at a time, and waits while the lab is in enemy hands
  step(s, ['weapons', 'shields', 'engines'].map(tech => ({ side: 0, kind: 'research', tech })));
  assert.equal(s.sides[0].research.tech, 'weapons', 'only the first is started');
  assert.match(whyNotResearch(s, 0, 'shields'), /Still researching/);
  assert.equal(s.sides[0].tech.weapons, 0, 'nothing yet');
  assert.ok(Math.abs(2000 - s.sides[0].res - TECH.weapons.costs[0]) < 5, 'paid for one');
  run(s, RESEARCH_TIME / 2);
  s.posts[1].owner = 1;
  run(s, RESEARCH_TIME);
  assert.equal(s.sides[0].tech.weapons, 0, 'it waits while the lab is lost');
  s.posts[1].owner = 0;
  run(s, RESEARCH_TIME / 2 + 0.2);
  assert.equal(s.sides[0].tech.weapons, 1);
  assert.equal(s.sides[0].research, null);
  for (const tech of ['shields', 'engines']) { step(s, [{ side: 0, kind: 'research', tech }]); run(s, RESEARCH_TIME + 0.2); }
  assert.ok(Math.abs(modelDamage(s, u, u.models[0], foe, foe.models[0]).dmg / before.dmg - (1 + TECH.weapons.per)) < 1e-9);
  assert.ok(Math.abs(maxShield(s, u) / before.shield - (1 + TECH.shields.per)) < 1e-9);
  assert.ok(Math.abs(speedOf(s, u) / before.speed - (1 + TECH.engines.per)) < 1e-9);
  run(s, 20);
  assert.ok(u.shield > before.shield + 1, 'shields fill up to the new maximum');
  step(s, [{ side: 0, kind: 'research', tech: 'weapons' }]);
  run(s, RESEARCH_TIME + 0.2);
  assert.match(whyNotResearch(s, 0, 'weapons'), /Fully/);
});

test('a refit at any held station brings back lost mechs; elsewhere or under fire it is refused', () => {
  const s = quiet({ mine: [{ type: 'line', x: 50, y: 262 }, { type: 'line', x: 150, y: 100 }], posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }], supplies: 500 });
  for (const u of s.units.filter(x => x.side === 0)) { u.models[0].alive = false; u.models[0].hp = 0; u.models[1].hp = 40; u.hp = 440; }
  const [near, far] = s.units;
  assert.equal(refitCost(s, near), Math.round(COST.line * 0.6 * (160 / 600)));
  assert.match(whyNotRefit(s, far), /any station you hold/);
  s.posts.push({ ...s.posts[0], id: s.posts.length, kind: 'pump', x: 150, y: 110, owner: 1, home: false });
  assert.match(whyNotRefit(s, far), /any station you hold/, 'a station the creatures hold does not count');
  s.posts[s.posts.length - 1].owner = 0;
  assert.equal(whyNotRefit(s, far), '', 'an extractor you hold does');
  s.posts.pop();
  near.lastHitTick = s.tick;
  assert.match(whyNotRefit(s, near), /under fire/);
  near.lastHitTick = -9999;
  assert.equal(whyNotRefit(s, near), '');
  const cost = refitCost(s, near);
  step(s, [{ side: 0, kind: 'refit', unit: near.id }, { side: 0, kind: 'refit', unit: far.id }]);
  assert.equal(aliveModels(near), 6);
  assert.equal(near.hp, 600);
  assert.equal(aliveModels(far), 5);
  assert.ok(Math.abs(500 - s.sides[0].res - cost) < 1, 'paid for one refit only');
});

test('every station the creatures lose slows the nest', () => {
  const s = createGame({ seed: 5, map: 'landing' });
  const nest = s.units.find(u => u.type === 'nest');
  const next = () => { nest.spawnTick = 1; step(s); return nest.spawnTick / TICK_HZ; };
  assert.equal(next(), SPAWN_EVERY);
  s.posts[1].owner = 0; s.posts[3].owner = 0;
  assert.equal(next(), SPAWN_EVERY + 2 * FEED_STEP);
});

test('the swarm guards its stations and sends packs to take back a lost one', () => {
  const s = createGame({ seed: 7, map: 'landing' }), swarm = createSwarm(1);
  const post = s.posts[3];                                   // the foundry in the middle
  const guards = s.units.filter(u => u.side === 1 && Math.hypot(u.x - post.x, u.y - post.y) < 14).map(u => u.id);
  run(s, 20, st => swarm(st));
  for (const id of guards) assert.ok(Math.hypot(s.units[id].x - post.x, s.units[id].y - post.y) < 16, 'garrison stays put');
  for (const id of guards) for (const m of s.units[id].models) { m.alive = false; m.hp = 0; }
  post.owner = 0;
  run(s, 120, st => swarm(st));
  assert.equal(post.owner, 1, 'taken back');
});

test('doing nothing in the full game never wins', () => {
  const s = createGame({ seed: 2, map: 'landing' }), swarm = createSwarm(1);
  while (s.winner === null) step(s, swarm(s));
  assert.equal(s.winner, 1);
});

test('an idle battalion goes to help a friend under attack nearby, not one far away, and comes back', () => {
  // A tender pack (range 22) shoots the left line battalion from beyond line range (18).
  const mk = () => quiet({ mine: [{ type: 'line', x: 60, y: 250 }, { type: 'line', x: 78, y: 262 }, { type: 'line', x: 160, y: 262 }, { type: 'siege', x: 60, y: 296 }], foes: [{ type: 'tender', x: 60, y: 229 }] });
  const s = mk();
  const [victim, helper, distant, guns] = s.units;
  const start = { x: helper.x, y: helper.y }, gunsAt = { x: guns.x, y: guns.y };
  const tender = s.units.find(u => u.type === 'tender');
  let closest = Infinity;
  for (let i = 0; i < 40 * TICK_HZ && tender.alive; i++) { step(s); closest = Math.min(closest, Math.hypot(helper.x - tender.x, helper.y - tender.y)); }
  assert.ok(!tender.alive, 'the tenders were dealt with');
  assert.ok(closest < 24, `the helper closed to firing range (got to ${closest.toFixed(1)})`);
  assert.ok(victim.alive);
  assert.ok(Math.hypot(distant.x - 160, distant.y - 262) < 1, 'a battalion far away stayed where it was');
  assert.ok(Math.hypot(guns.x - gunsAt.x, guns.y - gunsAt.y) < 1, 'siege mechs do not wander off');
  run(s, 15);
  assert.ok(Math.hypot(helper.x - start.x, helper.y - start.y) < 2, 'the helper walked back to its post');

  // An order cancels all of that: a battalion told to march keeps marching.
  const o = mk();
  run(o, 30, st => (st.tick === 0 ? [{ side: 0, unit: 1, kind: 'move', x: 190, y: 300 }] : []));
  assert.ok(o.units[1].x > 150);
});

test('helpers do not chase beyond their leash', () => {
  // The victim is near the helper, but its attackers stand far from the helper's post.
  const s = quiet({ mine: [{ type: 'line', x: 60, y: 200 }, { type: 'flanker', x: 60, y: 230 }], foes: [{ type: 'tender', x: 60, y: 179 }] });
  const helper = s.units[1];
  run(s, 12);
  assert.ok(Math.hypot(helper.x - 60, helper.y - 230) < 1, `stayed put, at ${helper.x.toFixed(1)}, ${helper.y.toFixed(1)}`);
});

test('quarters raise the battalion limit: one at an outpost, two at the landing site, slowly, and are lost with the station', () => {
  const mine = Array.from({ length: MAX_BATTALIONS }, (_, i) => ({ type: 'flanker', x: 20 + i * 20, y: 280 }));
  const s = quiet({ mine, posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 200, owner: 0 }, { kind: 'pump', x: 150, y: 120, owner: 1 }], supplies: 2000 });
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS);
  assert.match(whyNotWork(s, 0, 2, 'quarters'), /do not hold/);
  assert.ok(workCost(s, s.posts[0], 'quarters') > workCost(s, s.posts[1], 'quarters'), 'the landing site costs more');
  const before = s.sides[0].res;
  step(s, [{ side: 0, kind: 'work', post: 1, work: 'quarters' }, { side: 0, kind: 'work', post: 0, work: 'quarters' }]);
  assert.ok(Math.abs(before - s.sides[0].res - WORKS.quarters.cost - WORKS.quarters.homeCost) < 5, 'both paid for');
  assert.match(whyNotWork(s, 0, 1, 'quarters'), /Being built/);
  assert.match(whyNotWork(s, 0, 1, 'fort'), /Other work/);
  assert.ok(WORKS.quarters.time > BUILD_TIME * 2, 'a bigger build than a battalion');
  run(s, WORKS.quarters.time - 1);
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS, 'not yet');
  assert.match(whyNotBuild(s, 0, 0, 'line'), /quarters/);
  run(s, 1.5);
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS + 3, 'one for the outpost, two for the landing site');
  assert.match(whyNotWork(s, 0, 1, 'quarters'), /Already built/);
  assert.equal(whyNotBuild(s, 0, 0, 'line'), '');
  // the creatures take the outpost: its quarters go with it
  s.posts[1].owner = 1; s.posts[1].quarters = false;
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS + 2);
});

test('a fortified station shoots creatures that come near; the landing site gets heavier guns', () => {
  const s = quiet({ mine: [{ type: 'line', x: 20, y: 290 }], foes: [{ type: 'grazer', x: 150, y: 60 }], posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 200, owner: 0 }], supplies: 2000 });
  const pack = s.units.find(u => u.type === 'grazer');
  assert.equal(postGuns(s.posts[1]), null);
  assert.ok(postGuns(s.posts[0]), 'the landing site has guns already');
  step(s, [{ side: 0, kind: 'work', post: 1, work: 'fort' }, { side: 0, kind: 'work', post: 0, work: 'fort' }]);
  run(s, WORKS.fort.time + 0.5);
  assert.ok(s.posts[1].fort && s.posts[0].fort);
  assert.equal(postGuns(s.posts[1]), WORKS.fort.guns);
  assert.equal(postGuns(s.posts[0]), WORKS.fort.homeGuns);
  assert.ok(WORKS.fort.homeGuns.dps > WORKS.fort.guns.dps);
  pack.x = pack.px = 150; pack.y = pack.py = 185;
  for (const m of pack.models) { m.x = m.px = 150; m.y = m.py = 185; }
  const alive0 = aliveModels(pack);
  run(s, 6);
  assert.ok(!pack.alive || aliveModels(pack) < alive0, 'the guns kill');
});

test('when a station is taken, everything built there is lost', () => {
  const s = quiet({ mine: [{ type: 'line', x: 20, y: 290 }], foes: [{ type: 'hauler', x: 150, y: 200 }], posts: [{ kind: 'base', x: 50, y: 250, owner: 0 }, { kind: 'pump', x: 150, y: 200, owner: 0 }], supplies: 0 });
  s.posts[1].quarters = true; s.posts[1].work = { kind: 'fort', ticks: 9999 };
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS + 1);
  run(s, CAPTURE_TIME + 2);
  assert.equal(s.posts[1].owner, 1);
  assert.ok(!s.posts[1].quarters && !s.posts[1].fort && s.posts[1].work === null);
  assert.equal(battalionLimit(s, 0), MAX_BATTALIONS);
});

test('siege mechs on an advance set up for a fight, then carry on to where they were sent (or stay, with the old rule)', () => {
  for (const carry of [true, false]) {
    const s = quiet({ mine: [{ type: 'siege', x: 100, y: 290 }], foes: [{ type: 'grazer', x: 100, y: 215 }], posts: [{ kind: 'base', x: 20, y: 300, owner: 0 }] });
    s.siegeCarry = carry;
    const u = s.units.find(q => q.type === 'siege'), foe = s.units.find(q => q.type === 'grazer');
    step(s, [{ side: 0, unit: u.id, kind: 'advance', x: 100, y: 120 }]);
    let setUpAt = null;
    for (let i = 0; i < 60 * TICK_HZ && foe.alive; i++) { step(s, []); if (u.mode === 'deployed' && setUpAt === null) setUpAt = u.y; }
    assert.ok(setUpAt !== null && setUpAt > 240, 'set up when the creatures came into reach');
    assert.ok(!foe.alive, 'and shelled them');
    const diedAt = s.tick;
    run(s, SIEGE_QUIET - 1);
    assert.equal(u.mode, 'deployed', 'does not rush off');
    run(s, 60);
    if (carry) assert.ok(Math.hypot(u.x - 100, u.y - 120) < 3 && u.mode === 'deployed', `carried on and set up at the destination (at ${u.y.toFixed(0)})`);
    else assert.ok(Math.abs(u.y - setUpAt) < 1, 'old rule: stays where it set up');
    assert.ok(diedAt > 0);
  }
});

test('fortifications must be destroyed before a station can be taken, and mend when left alone', async () => {
  const { WORKS, FORT_REACH, fortMax } = await import('../public/game/sim.mjs');
  const s = createGame({ seed: 4, map: 'mesa' });
  for (const u of s.units) if (u.side === 1 && u.type !== 'nest') { u.alive = false; for (const m of u.models) m.alive = false; }      // the mechs stay at home, far away
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  const home = s.posts.find(q => q.home === 0);
  const p = s.posts.filter(q => q.kind === 'pump').sort((a, b) => Math.hypot(b.x - home.x, b.y - home.y) - Math.hypot(a.x - home.x, a.y - home.y))[0];
  p.owner = 0; p.fort = true; p.fortHp = fortMax(p);
  assert.equal(fortMax(p), WORKS.fort.hp);
  const pack = s.units.find(u => u.type === 'hauler');
  const put = () => { pack.alive = true; pack.x = pack.px = p.x; pack.y = pack.py = p.y + 3; pack.order = null; pack.models.forEach((m, i) => Object.assign(m, { alive: true, hp: 1e6, x: p.x + i * 3, y: p.y + 3, px: p.x + i * 3, py: p.y + 3 })); };
  put();
  for (let i = 0; i < 6 * TICK_HZ; i++) step(s);
  assert.ok(p.fortHp < fortMax(p) && p.fort, 'the fortifications are being worn down');
  assert.equal(p.prog, 0, 'and nothing is captured while they stand');
  assert.equal(p.owner, 0);
  const left = p.fortHp;
  pack.alive = false; for (const m of pack.models) m.alive = false;
  for (let i = 0; i < 5 * TICK_HZ; i++) step(s);
  assert.ok(p.fortHp > left, 'left alone they mend');
  put();
  let fell = false;
  for (let i = 0; i < 90 * TICK_HZ && p.owner === 0; i++) { step(s); if (s.events.some(e => e.type === 'fortdown' && e.post === p.id)) fell = true; }
  assert.ok(fell, 'they fall in the end');
  assert.equal(p.owner, 1, 'and only then is the station taken');
  assert.equal(p.fort, false);
  assert.ok(FORT_REACH > 12);
});

test('siege mechs set up keep their places and their hulls; only the turrets turn', () => {
  const s = createGame({ seed: 6, map: 'landing' });
  for (const u of s.units) if (u.side === 1 && u.type !== 'nest') { u.alive = false; for (const m of u.models) m.alive = false; }
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  const g = s.units.find(u => u.type === 'siege' && u.side === 0);
  step(s, [{ side: 0, unit: g.id, kind: 'stop' }]);
  for (let i = 0; i < 6 * TICK_HZ; i++) step(s);
  assert.equal(g.mode, 'deployed');
  const before = g.models.map(m => ({ x: m.x, y: m.y, h: m.h, f: m.f }));
  // something to shoot at, off to one side and behind
  const t = s.units.find(u => u.type === 'hauler');
  t.alive = true; t.x = t.px = g.x + 30; t.y = t.py = g.y + 14; t.order = null;
  t.models.forEach((m, i) => Object.assign(m, { alive: true, hp: 1e6, x: t.x + i * 3, y: t.y, px: t.x + i * 3, py: t.y }));
  t.speedMul = 0;
  for (let i = 0; i < 4 * TICK_HZ; i++) { t.x = t.px = g.x + 30; t.y = t.py = g.y + 14; t.models.forEach((m, k) => { m.x = m.px = t.x + k * 3; m.y = m.py = t.y; }); step(s); }
  g.models.forEach((m, i) => {
    assert.ok(Math.hypot(m.x - before[i].x, m.y - before[i].y) < 1.6, `mech ${i} stayed in its place (moved ${Math.hypot(m.x - before[i].x, m.y - before[i].y).toFixed(1)})`);
    assert.equal(m.h, before[i].h, 'its hull did not turn');
    assert.ok(Math.abs(m.f - before[i].f) > 0.5, 'its turret did');
  });
});

test('a station is taken by individuals standing in its ring, wherever their group is centred', () => {
  const s = createGame({ seed: 2, map: 'mesa' });
  for (const u of s.units) if (u.side === 1 && u.type !== 'nest') { u.alive = false; for (const m of u.models) m.alive = false; }
  s.units.find(u => u.type === 'nest').spawnTick = 1e9;
  const home = s.posts.find(q => q.home === 0);
  const p = s.posts.filter(q => q.kind === 'pump').sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
  const u = s.units.find(v => v.side === 0 && v.type === 'line');
  // the battalion's centre is outside the ring (12), but its mechs reach into it
  const dx = u.models[0].x - u.x, dy = u.models[0].y - u.y;      // move the whole battalion, keeping its formation
  const shift = { x: p.x - u.x, y: p.y + 13.5 - u.y };
  u.x = u.px = u.x + shift.x; u.y = u.py = u.y + shift.y; u.order = null;
  for (const m of u.models) { m.x = m.px = m.x + shift.x; m.y = m.py = m.y + shift.y; }
  void dx; void dy;
  for (let i = 0; i < 3 * TICK_HZ; i++) step(s);
  assert.ok(Math.hypot(u.x - p.x, u.y - p.y) > 12, 'its centre is outside the ring');
  assert.ok(u.models.some(m => Math.hypot(m.x - p.x, m.y - p.y) <= 12), 'some of its mechs are inside');
  assert.ok(p.prog > 0 && p.by === 0, 'the capture is under way');
  // and a feral pack whose centre is on the station but whose animals are all elsewhere does not hold it up
  const g = s.units.find(v => v.type === 'hauler');
  g.alive = true; g.x = g.px = p.x; g.y = g.py = p.y; g.models.forEach(m => Object.assign(m, { alive: true, hp: 1e6, x: p.x + 60, y: p.y - 60, px: p.x + 60, py: p.y - 60 }));
  const before = p.prog;
  step(s);
  assert.ok(p.prog > before || p.owner === 0);
});

test('battalions built one after another at a station do not stand on each other', () => {
  const s = createGame({ seed: 5 });
  for (const u of s.units) if (u.side === 1 && u.type !== 'nest') { u.alive = false; for (const m of u.models) m.alive = false; }
  for (const u of s.units) if (u.side === 0) { u.x += 90; for (const m of u.models) { m.x += 90; m.px = m.x; } }      // out of the way
  s.units.filter(u => u.side === 0).slice(0, 4).forEach(u => { u.alive = false; for (const m of u.models) m.alive = false; });
  const home = s.posts.find(p => p.home === 0), before = s.units.length;
  s.sides[0].res = 5000;
  for (let n = 0; n < 3; n++) {
    step(s, [{ side: 0, kind: 'build', post: home.id, type: 'siege' }]);
    for (let i = 0; i < 13 * TICK_HZ; i++) step(s);
  }
  const built = s.units.slice(before).filter(u => u.side === 0);
  assert.equal(built.length, 3);
  for (const a of built) for (const b of built) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 2 * TYPES.siege.radius - 1, `${a.id} and ${b.id} are ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} apart`);
});

test('a build, a station work and research can each be cancelled for the full price', () => {
  const s = createGame({ seed: 6 });
  const home = s.posts.find(p => p.home === 0), lab = s.posts.find(p => POST_KINDS[p.kind].research);
  lab.owner = 0; s.sides[0].res = 2000;
  const before = s.units.length;
  step(s, [{ side: 0, kind: 'build', post: home.id, type: 'siege' }, { side: 0, kind: 'work', post: home.id, work: 'quarters' }, { side: 0, kind: 'research', tech: 'weapons' }]);
  assert.ok(home.build && home.work && s.sides[0].research);
  const spent = 2000 - s.sides[0].res;
  assert.ok(spent > COST.siege + 300);
  for (let i = 0; i < 5 * TICK_HZ; i++) { lab.owner = 0; step(s); }
  const res = s.sides[0].res;
  step(s, [{ side: 1, kind: 'cancel', what: 'build', post: home.id }]);                 // not the other side's to cancel
  assert.ok(home.build);
  step(s, [{ side: 0, kind: 'cancel', what: 'build', post: home.id }, { side: 0, kind: 'cancel', what: 'work', post: home.id }, { side: 0, kind: 'cancel', what: 'research', post: -1 }]);
  assert.ok(!home.build && !home.work && !s.sides[0].research);
  assert.ok(Math.abs(s.sides[0].res - res - spent) < 2, 'everything paid came back');
  for (let i = 0; i < 40 * TICK_HZ; i++) step(s);
  assert.equal(s.units.slice(before).filter(u => u.side === 0).length, 0, 'nothing was built');
  assert.equal(s.sides[0].tech.weapons, 0); assert.ok(!home.quarters);
  // and the station is free to build something else straight away
  assert.ok(!whyNotBuild(s, 0, home.id, 'flanker'));
});
