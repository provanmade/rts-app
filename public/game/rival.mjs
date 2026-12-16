// The computer player for skirmish games: one mind that can run either a mech side (landing site, supplies,
// building) or a feral side (a nest that breeds). It plays through orders like a person does, and it only acts
// on what its side has found: stations and enemy homes it has seen, and enemies in view right now.
//  - one fast group scouts the nearest ground it has not seen, and once the map is known raids stations nobody is watching;
//  - the army is the biggest gathering of its groups. New groups wait at a rally point in front of home and walk
//    out to the army two or more at a time, never singly;
//  - the army moves together: groups that get ahead wait for the slow ones;
//  - it takes the nearest empty or enemy station it knows of, then the next; with a big enough army it goes for
//    the nearest enemy landing site or nest, taking stations that lie on the way first;
//  - if what it sees at its goal is clearly stronger than it is, it pulls back to a station of its own, refits,
//    and waits for more;
//  - siege mechs and sentinels are put on high ground overlooking the goal when there is some in reach;
//  - anything threatening its own home, or a station of its own close by, brings the army back.
// Mech sides also: build sentinels and skiffs in proportion to the flyers they have seen, build strikers at a
// skyport and send them at siege mechs and whatever is not covered by flak, and fortify the station nearest the enemy.
import { TYPES, TICK_HZ, TECH, POST_KINDS, HIGH, knows, battalions, battalionLimit, whyNotBuild, whyNotResearch, whyNotRefit, whyNotWork, levelAt, inRift, walkDistance, freePoint, postGuns, flies } from './sim.mjs';
import { sightGrid, seesUnit } from './vision.mjs';

export const STRIKE_AT = 7;        // groups gathered in the army before it goes for an enemy home (one fewer once there is no station left to take, and one fewer with more than two sides in the game)
export const STRIKE_OFF = 3;       // and the number it falls back at
export const SCOUT_GRID = 56;      // scouts look at a spot every this far across the map
export const HOME_ALARM = 60;      // enemies this close to home bring the army back
export const POST_ALARM = 30;      // and enemies this close to one of its stations, if the army is within POST_HELP of it
export const POST_HELP = 110;
export const GATHER = 75;          // groups within this of the army's heart are part of it
export const RALLY = 34;           // new groups wait this far in front of home
export const LEASH = 40;           // a group this much nearer the goal than the rearmost one waits
export const OUTMATCHED = 1.35;    // it pulls back when what it sees is this many times its own strength
export const REGROUP = 60;         // and stays back at most this many seconds before trying again
export const FORTS = 2;            // outposts it will fortify
export const AIR_MEMORY = 150;     // seconds it goes on building against flyers after last seeing one

export function createRival(side) {
  const hearts = new Map();        // enemy homes found: key -> { post } or { unit }
  const sent = new Map();          // unit id -> key of the last goal it was sent to
  const perches = new Map();       // goal key -> { at, tick }: high ground for the guns
  let striking = false, scoutAt = null, airSeen = 0, airTick = 0, fear = null;

  return function think(s) {
    if (s.tick % TICK_HZ !== (side * 5) % TICK_HZ) return [];
    const me = s.sides[side];
    if (!me || me.out || s.winner !== null) return [];
    const out = [], feral = !!me.hasCore;
    const mine = s.units.filter(u => u.alive && u.side === side && !TYPES[u.type].structure);
    const V = sightGrid(s, side);
    const foes = s.units.filter(u => u.alive && u.side !== side && seesUnit(s, V, side, u));
    const nest = feral ? s.units.find(u => u.alive && u.side === side && TYPES[u.type].core) : null;
    const homePost = s.posts.find(p => p.home === side) || null;
    const home = nest || homePost;
    if (!home) return out;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // how much a group counts for in a fight on the ground
    const power = u => { const T = TYPES[u.type]; return T.structure ? 0 : T.bomb ? 300 : T.dps && T.hitsGround !== false ? u.hp + u.shield : 0; };
    const fights = u => power(u) > 0;
    const flak = u => { const T = TYPES[u.type]; return !!T.hitsAir && T.range >= 16; };
    // flyers: the most it has seen at once lately (forgotten after AIR_MEMORY seconds with none in sight)
    const airNow = foes.filter(u => TYPES[u.type].air).length;
    if (airNow) airTick = s.tick; else if (s.tick - airTick > AIR_MEMORY * TICK_HZ) airSeen = 0;
    airSeen = Math.max(airSeen, airNow);

    // ---- what it knows
    for (const p of s.posts) if (p.home >= 0 && p.home !== side && !s.sides[p.home].hasHq && knows(s, side, p.x, p.y)) hearts.set('p' + p.id, { post: p });
    for (const u of foes) if (TYPES[u.type].core || TYPES[u.type].home) hearts.set('u' + u.id, { unit: u });
    for (const [k, h] of hearts) if (h.post ? s.sides[h.post.home].out : !h.unit.alive) hearts.delete(k);
    const stations = s.posts.filter(p => p.owner !== side && (p.home < 0 || s.sides[p.home].out) && knows(s, side, p.x, p.y));
    const held = s.posts.filter(p => p.owner === side);

    // ---- spending (mechs only)
    if (!feral) {
      const count = t => mine.filter(u => u.type === t).length + s.posts.filter(p => p.owner === side && p.build && p.build.type === t).length;
      const holds = k => s.posts.some(p => p.owner === side && p.kind === k);
      const port = holds('skyport'), works = holds('foundry');
      const list = [['line', 3], ['siege', 2], ['flanker', 2],
        ...(airSeen && works ? [['sentinel', Math.min(2, Math.ceil(airSeen / 2))]] : []),      // never more than three groups of the eight on flyers
        ...(airSeen > 1 && port ? [['skiff', 1]] : []),
        ...(port ? [['striker', 1]] : []),
        ['siege', 3], ['line', 4], ...(port ? [['striker', 2]] : []), ['flanker', 3], ['siege', 4], ['line', 6]];
      const want = list.find(([t, n]) => count(t) < n);
      const full = battalions(s, side) >= battalionLimit(s, side);
      if (want && !full) {
        const site = s.posts.find(p => p.owner === side && POST_KINDS[p.kind].builds && !p.build && POST_KINDS[p.kind].builds.includes(want[0]) && !whyNotBuild(s, side, p.id, want[0]));
        if (site) out.push({ side, kind: 'build', post: site.id, type: want[0] });
      } else {
        const t = Object.keys(TECH).find(k => !whyNotResearch(s, side, k));
        if (t) out.push({ side, kind: 'research', tech: t });
        else if (full && me.res > 380) {
          const q = s.posts.find(p => p.owner === side && !whyNotWork(s, side, p.id, 'quarters'));
          if (q) out.push({ side, kind: 'work', post: q.id, work: 'quarters' });
        }
      }
      if (me.res > 700 && homePost && !whyNotWork(s, side, homePost.id, 'fort')) out.push({ side, kind: 'work', post: homePost.id, work: 'fort' });
      // guns on the stations nearest the enemy, once there is money to spare
      const outposts = held.filter(p => p !== homePost);
      if (me.res > 520 && outposts.filter(p => p.fort || (p.work && p.work.kind === 'fort')).length < FORTS) {
        const toward = [...hearts.values()].map(h => h.post || h.unit)[0] || { x: s.map.w / 2, y: s.map.h / 2 };
        const front = outposts.filter(p => !whyNotWork(s, side, p.id, 'fort')).sort((a, b) => dist(a, toward) - dist(b, toward))[0];
        if (front) out.push({ side, kind: 'work', post: front.id, work: 'fort' });
      }
      for (const u of mine) if (u.hp < (fear ? 0.9 : 0.7) * TYPES[u.type].models * TYPES[u.type].hpPer && !whyNotRefit(s, u)) out.push({ side, kind: 'refit', unit: u.id });
    }
    if (!mine.length) return out;

    const go = (u, x, y, k, kind = 'advance') => {
      if (u.pending) return;
      const same = sent.get(u.id) === k && u.order && u.order.x != null && Math.hypot(u.order.x - x, u.order.y - y) < 6;
      if (same || (sent.get(u.id) === k && !u.order && Math.hypot(u.x - x, u.y - y) < 7)) return;
      if (sent.get(u.id) === k && u.target >= 0 && kind === 'advance') return;          // busy fighting on the way there
      sent.set(u.id, k);
      out.push({ side, unit: u.id, kind, x, y });
    };
    const attack = (u, t, k) => {
      if (u.pending || (u.order && u.order.kind === 'attack' && u.order.target === t.id) || u.focus === t.id) return;
      sent.set(u.id, k); out.push({ side, unit: u.id, kind: 'attack', target: t.id });
    };

    // ---- the scout: the fastest group, looking at the nearest spot nobody of ours has seen
    const fast = mine.filter(u => !TYPES[u.type].air && (u.type === 'flanker' || u.type === 'grazer')).sort((a, b) => a.id - b.id)[0] || null;
    let scout = null, raid = null;
    if (fast && mine.length > 2) {
      if (scoutAt && knows(s, side, scoutAt.x, scoutAt.y)) scoutAt = null;
      if (!scoutAt) {
        let bd = Infinity;
        for (let y = SCOUT_GRID / 2; y < s.map.h; y += SCOUT_GRID) for (let x = SCOUT_GRID / 2; x < s.map.w; x += SCOUT_GRID) {
          if (knows(s, side, x, y)) continue;
          const d = dist(fast, { x, y }) + 0.3 * dist(home, { x, y });
          if (d < bd) { bd = d; scoutAt = { x, y }; }
        }
      }
      if (scoutAt) scout = fast;
      else if (mine.length > 4) {
        // nothing left to find: it raids. The nearest station that nothing of the enemy's is watching and that has no guns.
        const watched = p => !!p.fort || foes.some(f => fights(f) && dist(f, p) < 34);
        raid = stations.filter(p => !watched(p)).sort((a, b) => dist(a, fast) - dist(b, fast))[0] || null;
        if (raid) scout = fast;
      }
    }

    // ---- the army: the biggest gathering. Everyone else is on the way to it, or waiting at the rally point.
    let pool = mine.filter(u => u !== scout && !TYPES[u.type].bomb);
    if (!pool.length && scout) { pool = [scout]; scout = null; raid = null; }
    if (!pool.length) pool = mine.slice();
    let seed = pool[0], most = -1;
    for (const u of pool) { let n = 0; for (const v of pool) if (dist(u, v) < 60) n++; if (n > most) { most = n; seed = u; } }
    const army = pool.filter(u => dist(u, seed) < GATHER), late = pool.filter(u => dist(u, seed) >= GATHER);
    const cx = army.reduce((n, u) => n + u.x, 0) / army.length, cy = army.reduce((n, u) => n + u.y, 0) / army.length, mid = { x: cx, y: cy };
    const A = army.reduce((n, u) => n + power(u), 0);

    if (scout && raid) {
      const near = foes.filter(f => fights(f) && dist(f, scout) < 32).reduce((n, f) => n + power(f), 0);
      if (near > power(scout) * 1.2) go(scout, Math.round(cx / 12) * 12, Math.round(cy / 12) * 12, 'flee', 'move');
      else go(scout, raid.x, raid.y, 'raid' + raid.id);
    } else if (scout) go(scout, scoutAt.x, scoutAt.y, 'scout' + scoutAt.x + ',' + scoutAt.y, 'move');

    // ---- where the army is going
    const homeLost = homePost && homePost.owner !== side;
    const taking = homePost && homePost.by >= 0 && homePost.by !== side && homePost.prog > 0;
    const threat = foes.filter(u => TYPES[u.type].dps && dist(u, home) < HOME_ALARM).sort((a, b) => dist(a, home) - dist(b, home))[0] || null;
    // one of its own stations with the enemy on it, near enough to help and not a hopeless fight
    const pressed = held.filter(p => p !== homePost && dist(p, mid) < POST_HELP).map(p => [p, foes.filter(f => fights(f) && dist(f, p) < POST_ALARM)]).filter(([p, fs]) => fs.length && fs.reduce((n, f) => n + power(f), 0) < A).sort((a, b) => dist(a[0], mid) - dist(b[0], mid))[0] || null;
    if (army.length >= STRIKE_AT - (stations.length ? 0 : 1) - (s.sides.filter(sd => !sd.out).length > 2 ? 1 : 0)) striking = true;
    if (pool.length <= STRIKE_OFF) striking = false;
    const heart = [...hearts.values()].map(h => h.post || h.unit).sort((a, b) => dist(a, mid) - dist(b, mid))[0] || null;
    const next = stations.map(p => [dist(p, mid) + dist(p, home) + (p.owner >= 0 ? 40 : 0), p]).sort((a, b) => a[0] - b[0])[0];
    // on the way to an enemy home it takes the stations that lie nearer first, rather than walking past them
    const far = heart ? dist(heart, mid) : 0;
    const onWay = striking && heart && far > 90 ? stations.filter(p => dist(p, mid) + 20 < far && dist(p, mid) + dist(p, heart) < far * 1.25 + 10).sort((a, b) => dist(a, mid) - dist(b, mid))[0] || null : null;
    let goal, key, strike = false, urgent = false;
    if (homeLost || taking) { goal = home; key = 'home'; urgent = true; }
    else if (threat && dist(mid, home) < 170) { goal = threat; key = 'threat' + threat.id; urgent = true; }
    else if (pressed && !(striking && heart && far < 90)) { goal = pressed[0]; key = 'hold' + pressed[0].id; }
    else if (onWay) { goal = onWay; key = 'post' + onWay.id; }
    else if (striking && heart) { goal = heart; key = 'heart' + (heart.kind ? 'p' : 'u') + heart.id; strike = true; }
    else if (next) { goal = next[1]; key = 'post' + next[1].id; }
    else if (heart) { goal = heart; key = 'heart' + (heart.kind ? 'p' : 'u') + heart.id; strike = true; }
    else if (scoutAt) { goal = scoutAt; key = 'look' + scoutAt.x + ',' + scoutAt.y; }
    else { goal = home; key = 'home'; }

    // ---- is it a fight worth having? What it can see at the goal and around itself, against what it has gathered.
    let E = foes.filter(u => dist(u, goal) < 55 || dist(u, mid) < 45).reduce((n, u) => n + power(u), 0);
    for (const p of s.posts) if (p.owner >= 0 && p.owner !== side && postGuns(p) && dist(p, goal) < 40) E += 500;
    if (fear && (s.tick > fear.until || A >= fear.E * 1.15)) fear = null;
    if (!urgent && !fear && A > 0 && E > A * OUTMATCHED) fear = { E, until: s.tick + REGROUP * TICK_HZ };
    let back = false;
    if (fear && !urgent) {
      const safe = held.filter(p => !foes.some(f => fights(f) && dist(f, p) < 40)).sort((a, b) => dist(a, mid) - dist(b, mid))[0] || home;
      goal = safe; key = 'back' + (safe.id ?? 'n'); strike = false; back = true;
    }

    // ---- everyone not with the army
    const rallyAt = freePoint(s, { x: home.x + (s.map.w / 2 - home.x) / (dist(home, { x: s.map.w / 2, y: s.map.h / 2 }) || 1) * RALLY, y: home.y + (s.map.h / 2 - home.y) / (dist(home, { x: s.map.w / 2, y: s.map.h / 2 }) || 1) * RALLY });
    const join = late.length >= 2 || dist(mid, rallyAt) < 100 || army.length < 2 || urgent;
    for (const u of late) {
      if (join) go(u, Math.round(cx / 12) * 12, Math.round(cy / 12) * 12, 'join');
      else go(u, rallyAt.x, rallyAt.y, 'rally');
    }

    // ---- strikers: bomb the guns first, and stay away from flak when there is anything else to hit
    const bombers = mine.filter(u => TYPES[u.type].bomb);
    if (bombers.length) {
      const guns = s.posts.filter(p => p.owner >= 0 && p.owner !== side && postGuns(p));
      const marks = foes.filter(f => !flies(f) && !TYPES[f.type].structure).map(f => {
        const cover = foes.filter(g => g !== f && flak(g) && dist(g, f) < 30).length + (guns.some(p => dist(p, f) < 28) ? 1.5 : 0);
        return [f, cover * 70 + (f.type === 'siege' ? -90 : f.type === 'sentinel' ? -40 : f.type === 'hauler' ? -30 : 0)];
      });
      for (const u of bombers) {
        if (u.pending || !u.ammo || (u.order && u.order.kind === 'attack')) continue;
        const pick = marks.map(([f, w]) => [f, w + dist(f, u)]).sort((a, b) => a[1] - b[1])[0];
        if (pick) attack(u, pick[0], 'bomb' + pick[0].id);
        else if (strike && goal.type && !flies(goal) && foes.includes(goal)) attack(u, goal, 'bomb' + goal.id);
      }
    }

    // ---- the army's line-up at the goal
    const gd = Math.hypot(goal.x - cx, goal.y - cy) || 1, bx = (cx - goal.x) / gd, by = (cy - goal.y) / gd;      // from the goal back toward us
    const core = goal.type && (TYPES[goal.type].core || TYPES[goal.type].home);            // going for a nest: shoot it, do not stand on it
    const spread = n => ((n % 2) ? 1 : -1) * (6 + 7 * Math.floor(n / 2));
    // High ground for the guns: the nearest spot on a plateau it has seen from which they reach the goal.
    let perch = null;
    if (!feral && !back && s.terrain && goal.id != null && army.some(u => u.type === 'siege' || u.type === 'sentinel')) {
      const had = perches.get(key);
      if (had && s.tick - had.tick < 15 * TICK_HZ) perch = had.at;
      else {
        const rest = core ? 40 : 24, p0 = { x: goal.x + bx * rest, y: goal.y + by * rest };
        let bd = Infinity;
        for (let dy = -24; dy <= 24; dy += 6) for (let dx = -24; dx <= 24; dx += 6) {
          const p = { x: p0.x + dx, y: p0.y + dy }, dg = dist(p, goal);
          if (dg < 26 || dg > 46 || p.x < 12 || p.y < 12 || p.x > s.map.w - 12 || p.y > s.map.h - 12) continue;
          if (!knows(s, side, p.x, p.y) || levelAt(s, p) !== HIGH || inRift(s, p, 7)) continue;
          const d = Math.hypot(dx, dy);
          if (d >= bd) continue;
          const walk = walkDistance(s, mid, p);
          if (!(walk < dist(mid, p) * 1.8 + 60)) continue;
          bd = d; perch = p;
        }
        perches.set(key, { at: perch, tick: s.tick });
      }
    }
    // Moving together: how far each group still has to go, so the ones in front can wait for the rear.
    const left = u => { if (TYPES[u.type].air) return dist(u, goal); const w = walkDistance(s, u, goal); return w < Infinity ? w : dist(u, goal); };
    const togo = urgent || back ? null : new Map(army.map(u => [u.id, left(u)]));
    const rear = togo ? Math.max(...togo.values()) : 0;

    let li = 0, si = 0, fi = 0;
    for (const u of army) {
      const T = TYPES[u.type];
      if (u.type === 'skiff') {
        // the fighters go for anything of the enemy's in the air
        const bogey = foes.filter(f => flies(f) && dist(f, u) < 80).sort((a, b) => dist(a, u) - dist(b, u))[0];
        if (bogey) { attack(u, bogey, 'air' + bogey.id); continue; }
      }
      if (!back && core && dist(u, goal) < (u.type === 'siege' ? 46 : 60) && !(u.type === 'siege' && dist(u, goal) < 22) && T.hitsGround !== false) {
        attack(u, goal, key + '!');
        continue;
      }
      if (togo && togo.get(u.id) < rear - LEASH && togo.get(u.id) > 30 && u.target < 0) { go(u, Math.round(u.x), Math.round(u.y), key + 'wait'); if (sent.get(u.id) === key + 'wait') continue; }
      let rest, across;
      if (back) { rest = 0; across = spread(li++) * 1.2; }
      else if (feral) { rest = T.range > 6 ? 10 : 0; across = spread(li++) * 0.9; }
      else if (u.type === 'siege' || u.type === 'sentinel') {
        across = spread(si++);
        if (perch) {
          const p = { x: perch.x - by * across * 0.8, y: perch.y + bx * across * 0.8 }, ok = levelAt(s, p) === HIGH && !inRift(s, p, 6);
          go(u, ok ? p.x : perch.x, ok ? p.y : perch.y, key + 'high');
          continue;
        }
        rest = core ? 40 : 24;
      }
      else if (u.type === 'line') { rest = core ? 20 : 0; across = spread(li++) * (core ? 1 : 0.6); }
      else { rest = core ? 30 : 12; across = spread(fi++) * 1.6; }
      go(u, goal.x + bx * rest - by * across, goal.y + by * rest + bx * across, key + (strike ? 's' : ''), back ? 'move' : 'advance');
    }
    return out;
  };
}
