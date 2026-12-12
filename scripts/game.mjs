#!/usr/bin/env node
// Measures the full game (big map, stations, supplies) with stand-in players.
// Usage: node scripts/game.mjs [battles]
import { createGame, step, strength, battalions, whyNotBuild, whyNotResearch, whyNotRefit, TYPES, TICK_HZ, POST_KINDS, MAX_BATTALIONS, TECH } from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { pusher } from './nest.mjs';
import { fileURLToPath } from 'node:url';

const idle = () => () => [];

// "Planner": takes the stations one by one, nearest first, spends everything it
// earns (battalions up to the limit, then research), refits at a station when
// hurt, and goes for the nest once it holds every station.
export function planner(side, { economy = true } = {}) {
  return function think(s) {
    if (s.tick % 20 !== 0) return [];
    const out = [];
    const mine = s.units.filter(u => u.alive && u.side === side && !TYPES[u.type].structure);
    const nest = s.units.find(u => u.alive && u.side !== side && TYPES[u.type].core);
    if (!mine.length || !nest) return out;

    if (economy) {
      const count = t => mine.filter(u => u.type === t).length + s.posts.filter(p => p.owner === side && p.build && p.build.type === t).length;
      const want = [['line', 3], ['siege', 3], ['flanker', 2]].find(([t, n]) => count(t) < n);
      const sites = s.posts.filter(p => p.owner === side && POST_KINDS[p.kind].builds && !p.build).sort((a, b) => a.y - b.y);
      if (want && sites.length && battalions(s, side) < MAX_BATTALIONS) {
        if (!whyNotBuild(s, side, sites[0].id, want[0])) out.push({ side, kind: 'build', post: sites[0].id, type: want[0] });
      } else {
        for (const t of Object.keys(TECH)) if (!whyNotResearch(s, side, t)) { out.push({ side, kind: 'research', tech: t }); break; }
      }
      for (const u of mine) if (u.hp < 0.7 * TYPES[u.type].models * TYPES[u.type].hpPer && !whyNotRefit(s, u)) out.push({ side, kind: 'refit', unit: u.id });
    }

    const goal = s.posts.find(p => p.owner !== side) || nest;
    const cx = mine.reduce((n, u) => n + u.x, 0) / mine.length, cy = mine.reduce((n, u) => n + u.y, 0) / mine.length;
    const gd = Math.hypot(goal.x - cx, goal.y - cy) || 1, bx = (cx - goal.x) / gd, by = (cy - goal.y) / gd;      // unit vector from the goal back toward us
    const isNest = goal === nest;
    let li = 0, si = 0, fi = 0;
    for (const u of mine) {
      if (u.pending || u.order || u.target >= 0) continue;
      const side2 = (n) => ((n % 2) ? 1 : -1) * (6 + 7 * Math.floor(n / 2));
      let back, across;
      if (u.type === 'line') { back = isNest ? 20 : 0; across = side2(li++) * (isNest ? 1 : 0.6); }
      else if (u.type === 'siege') { back = isNest ? 42 : 24; across = side2(si++); }
      else { back = isNest ? 46 : 28; across = side2(fi++) * 2.2; }
      const x = goal.x + bx * back - by * across, y = goal.y + by * back + bx * across;
      if (isNest && u.type === 'siege' && Math.hypot(u.x - nest.x, u.y - nest.y) <= 46) { if (u.focus !== nest.id) out.push({ side, unit: u.id, kind: 'attack', target: nest.id }); continue; }
      if (Math.hypot(u.x - x, u.y - y) > 5) out.push({ side, unit: u.id, kind: 'advance', x, y });
    }
    return out;
  };
}

export function playGame(seed, player) {
  const s = createGame({ seed });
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
    nest: nest.hp / TYPES.nest.hpPer, killed, posts: s.posts.filter(p => p.owner === 0).length, worst,
  };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = Number(process.argv[2]) || 20;
  const players = [['doing nothing', idle], ['rush the nest, ignore the stations', pusher], ['planner without spending', s => planner(s, { economy: false })], ['planner (takes stations, spends supplies)', planner]];
  for (const [name, p] of players.filter(q => !process.argv[3] || q[0].startsWith(process.argv[3]))) {
    let w = 0, t = 0, kept = 0, nest = 0, killed = 0, posts = 0, worst = 0;
    for (let seed = 1; seed <= n; seed++) { const r = playGame(seed, p); if (r.winner === 0) w++; t += r.seconds; kept += r.kept; nest += r.nest; killed += r.killed; posts += r.posts; worst = Math.max(worst, r.worst); }
    console.log(`${name}: wins ${w} of ${n}, average ${(t / n / 60).toFixed(1)} min, ends with ${(kept / n).toFixed(1)} battalions and ${(posts / n).toFixed(1)} of 6 stations, nest left at ${(nest / n * 100).toFixed(0)}%, creatures killed ${(killed / n).toFixed(0)}, slowest step ${worst.toFixed(1)} ms`);
  }
}
