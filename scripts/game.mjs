#!/usr/bin/env node
// Measures the full game (big map, stations, supplies) with stand-in players.
// Usage: node scripts/game.mjs [battles] [player name starts with, or ''] [map]
import { createGame, step, strength, battalions, whyNotBuild, whyNotResearch, whyNotRefit, whyNotWork, battalionLimit, walkDistance, TYPES, TICK_HZ, POST_KINDS, MAX_BATTALIONS, TECH } from '../public/game/sim.mjs';
import { generateMap } from '../public/game/mapgen.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { pusher } from './nest.mjs';
import { fileURLToPath } from 'node:url';

const idle = () => () => [];

// "Planner": takes the stations one by one, nearest first, spends everything it
// earns (battalions up to the limit, then research), refits at a station when
// hurt, and goes for the nest once it holds every station. It calls
// its flankers back when creatures come near its landing site.
// Two habits the planner only has on maps with plateaus (it needs them there; on the older maps it is kept as it was measured):
// HOMEWARD: how much it prefers stations near its landing site. PUSH: the share of stations it holds before going for the nest.
const ENV = n => (process.env[n] === undefined ? null : Number(process.env[n]));
const PUSH_MIN = Number(process.env.PUSH_MIN || 9);
const homeHeld = (s, side) => { const h = s.posts.find(p => p.home === side); return !h || h.owner === side; };
export function planner(side, { economy = true } = {}) {
  return function think(s) {
    if (s.tick % 20 !== 0) return [];
    const out = [];
    const mine = s.units.filter(u => u.alive && u.side === side && !TYPES[u.type].structure);
    const nest = s.units.find(u => u.alive && u.side !== side && TYPES[u.type].core);
    if (!mine.length || !nest) return out;

    if (economy) {
      const count = t => mine.filter(u => u.type === t).length + s.posts.filter(p => p.owner === side && p.build && p.build.type === t).length;
      // On maps with a skyport: a sentinel once the creatures have anything that flies, a skiff battalion once it holds the skyport, and quarters when rich.
      const air = s.posts.some(p => p.kind === 'skyport');
      const holds = k => s.posts.some(p => p.owner === side && p.kind === k);
      const flyers = air && (s.units.some(u => u.alive && u.side !== side && TYPES[u.type].air) || !holds('skyport'));
      const list = !air || process.env.OLD_ARMY ? [['line', 3], ['siege', 3], ['flanker', 2]]
        : [['line', 3], ['siege', 2], ...(flyers && holds('foundry') ? [['sentinel', 1]] : []), ['flanker', 1], ...(holds('skyport') ? [['skiff', 1]] : []), ['siege', 3], ['flanker', 2], ['line', 4], ['siege', 4]];
      const want = list.find(([t, n]) => count(t) < n);
      const sites = s.posts.filter(p => p.owner === side && POST_KINDS[p.kind].builds && !p.build && (!want || POST_KINDS[p.kind].builds.includes(want[0]))).sort((a, b) => a.y - b.y);
      if (air && !process.env.OLD_ARMY && battalions(s, side) >= battalionLimit(s, side) && s.sides[side].res > 420) {
        const q = s.posts.find(p => p.owner === side && !whyNotWork(s, side, p.id, 'quarters'));
        if (q) out.push({ side, kind: 'work', post: q.id, work: 'quarters' });
      }
      if (want && sites.length && battalions(s, side) < battalionLimit(s, side)) {
        if (!whyNotBuild(s, side, sites[0].id, want[0])) out.push({ side, kind: 'build', post: sites[0].id, type: want[0] });
      } else {
        for (const t of Object.keys(TECH)) if (!whyNotResearch(s, side, t)) { out.push({ side, kind: 'research', tech: t }); break; }
      }
      for (const u of mine) if (u.hp < 0.7 * TYPES[u.type].models * TYPES[u.type].hpPer && !whyNotRefit(s, u)) out.push({ side, kind: 'refit', unit: u.id });
    }

    const home0 = s.posts.find(p => p.home === side);
    const HOMEWARD = ENV('HOMEWARD') ?? (s.terrain ? 2 : 0), PUSH = ENV('PUSH') ?? (s.terrain ? 0.7 : 0);
    const cx = mine.reduce((n, u) => n + u.x, 0) / mine.length, cy = mine.reduce((n, u) => n + u.y, 0) / mine.length;
    // The landing site first if it is lost, otherwise whichever station is the shortest walk away.
    const open = s.posts.filter(p => p.owner !== side).map(p => [p.home === side ? -1 : walkDistance(s, { x: cx, y: cy }, p) + (HOMEWARD && home0 ? HOMEWARD * walkDistance(s, home0, p) : 0), p]).sort((a, b) => a[0] - b[0]);
    // Enough stations in hand (or enough time gone): stop chasing the last ones and go for the nest.
    const held = s.posts.filter(p => p.owner === side && p.home < 0).length, others = s.posts.filter(p => p.home < 0).length;
    const push = PUSH && homeHeld(s, side) && (held >= Math.ceil(others * PUSH) || (s.tick > PUSH_MIN * 60 * TICK_HZ && held >= others / 2));
    const goal = open.length && !(push && open[0][0] >= 0) ? open[0][1] : nest;
    const guns = mine.filter(u => u.type === 'siege');
    const gd = Math.hypot(goal.x - cx, goal.y - cy) || 1, bx = (cx - goal.x) / gd, by = (cy - goal.y) / gd;      // unit vector from the goal back toward us
    const isNest = goal === nest;
    let li = 0, si = 0, fi = 0;
    const homePost = s.posts.find(p => p.home === side);
    // The landing site has its own guns, so nobody is left behind while taking stations. Going for the nest is a long way from home: one line battalion stays.
    const guard = goal === nest && PUSH ? mine.find(u => u.type === 'line') || null : null;
    const threat = homePost && (homePost.owner !== side || s.units.some(u => u.alive && u.side !== side && TYPES[u.type].dps && Math.hypot(u.x - homePost.x, u.y - homePost.y) < 45));
    for (const u of mine) {
      if (homePost && (u === guard || (threat && u.type === 'flanker'))) {
        const hx = homePost.x + (u === guard ? 0 : u.id % 2 ? 9 : -9), hy = homePost.y - (u === guard ? 6 : 0);
        const going = u.pending || (u.order && Math.hypot(u.order.x - hx, u.order.y - hy) < 2);
        if (!going && Math.hypot(u.x - hx, u.y - hy) > 4 && u.target < 0) out.push({ side, unit: u.id, kind: 'advance', x: hx, y: hy });
        continue;
      }
      // Keep the army together: anything that has run more than 40 ahead of the guns goes back to them.
      if (u.type !== 'siege' && guns.length && !u.pending && u.target < 0) {
        const g = guns.reduce((a, b) => (Math.hypot(a.x - u.x, a.y - u.y) < Math.hypot(b.x - u.x, b.y - u.y) ? a : b));
        if (Math.hypot(g.x - u.x, g.y - u.y) > 40 && walkDistance(s, u, goal) < walkDistance(s, g, goal)) {
          if (!(u.order && Math.hypot(u.order.x - g.x, u.order.y - g.y) < 20)) out.push({ side, unit: u.id, kind: 'advance', x: g.x + (u.id % 3 - 1) * 10, y: g.y + (u.id % 2 ? 8 : -8) });
          continue;
        }
      }
      if (u.pending || u.order || u.target >= 0) continue;
      const side2 = (n) => ((n % 2) ? 1 : -1) * (6 + 7 * Math.floor(n / 2));
      let back, across;
      if (u.type === 'line') { back = isNest ? 20 : 0; across = side2(li++) * (isNest ? 1 : 0.6); }
      else if (u.type === 'siege' || u.type === 'sentinel') { back = isNest ? 42 : 24; across = side2(si++); }
      else { back = isNest ? 46 : 28; across = side2(fi++) * 2.2; }
      const x = goal.x + bx * back - by * across, y = goal.y + by * back + bx * across;
      if (isNest && u.type === 'siege' && Math.hypot(u.x - nest.x, u.y - nest.y) <= 46) { if (u.focus !== nest.id) out.push({ side, unit: u.id, kind: 'attack', target: nest.id }); continue; }
      if (Math.hypot(u.x - x, u.y - y) > 5) out.push({ side, unit: u.id, kind: 'advance', x, y });
    }
    return out;
  };
}

export function playGame(seed, player, map) {
  // `random[:size[:planet]]` plays a freshly generated map each game (the map's seed follows the game's).
  const made = typeof map === 'string' && map.startsWith('random') ? generateMap(seed * 7919 + 13, { size: map.split(':')[1], planet: map.split(':')[2] }) : null;
  const s = createGame({ seed, map: made || map, siegeCarry: process.env.SIEGE_STAY ? false : true });
  const human = player(0), swarm = createSwarm(1);
  let killed = 0, worst = 0;
  while (s.winner === null) {
    const t0 = performance.now();
    step(s, [...human(s), ...swarm(s)]);
    worst = Math.max(worst, performance.now() - t0);
    for (const e of s.events) if (e.type === 'down' && e.side === 1) killed++;
  }
  const nest = s.units.find(u => TYPES[u.type].core);
  return {
    winner: s.winner, seconds: s.tick / TICK_HZ, kept: s.units.filter(u => u.alive && u.side === 0).length, strength: strength(s, 0),
    nest: nest.hp / TYPES.nest.hpPer, killed, posts: s.posts.filter(p => p.owner === 0).length, of: s.posts.length, worst,
    overrun: s.sides[0].away > 0,
  };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = Number(process.argv[2]) || 20, map = process.argv[4] || undefined;
  console.log(`map: ${map || 'default'}`);
  const players = [['doing nothing', idle], ['rush the nest, ignore the stations', pusher], ['planner without spending', s => planner(s, { economy: false })], ['planner (takes stations, spends supplies)', planner]];
  for (const [name, p] of players.filter(q => !process.argv[3] || q[0].startsWith(process.argv[3]))) {
    let w = 0, t = 0, kept = 0, nest = 0, killed = 0, posts = 0, worst = 0, of = 0, over = 0;
    for (let seed = 1; seed <= n; seed++) { const r = playGame(seed, p, map); of = r.of; if (r.overrun) over++; if (r.winner === 0) w++; t += r.seconds; kept += r.kept; nest += r.nest; killed += r.killed; posts += r.posts; worst = Math.max(worst, r.worst); }
    console.log(`${name}: wins ${w} of ${n}, average ${(t / n / 60).toFixed(1)} min, ends with ${(kept / n).toFixed(1)} battalions and ${(posts / n).toFixed(1)} of ${of} stations, landing site overrun in ${over}, nest left at ${(nest / n * 100).toFixed(0)}%, creatures killed ${(killed / n).toFixed(0)}, slowest step ${worst.toFixed(1)} ms`);
  }
}
