// Plays every campaign mission with a stand-in player and says how it went.
// Run: node scripts/missions.mjs [games] [mission ids ...]        (SIEGE_STAY=1 gives the stand-in the siege rule it understands)
import { createGame, step, TICK_HZ } from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { createRival } from '../public/game/rival.mjs';
import { MISSIONS, missionGame } from '../public/game/missions.mjs';
import { planner } from './game.mjs';
const n = Number(process.argv[2]) || 6, only = process.argv.slice(3);
for (const m of MISSIONS.filter(q => !only.length || only.includes(q.id))) {
  let wins = 0, byGoal = 0, mins = 0, kept = 0, overrun = 0, slow = 0;
  for (let seed = 1; seed <= n; seed++) {
    const g = missionGame(m);
    const s = createGame({ seed, map: g.map, siegeCarry: !process.env.SIEGE_STAY, ...g.options });
    const taker = st => (st.tick % 40 ? [] : (() => { const mine = st.units.filter(u => u.alive && u.side === 0); if (!mine.length) return []; const cx = mine.reduce((a, u) => a + u.x, 0) / mine.length, cy = mine.reduce((a, u) => a + u.y, 0) / mine.length; const t = st.posts.filter(q => q.owner !== 0).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]; const home = st.posts.find(q => q.kind === 'base'), build = st.allow && st.allow.length ? [{ side: 0, kind: 'build', post: home.id, type: st.allow[st.allow.length - 1] }] : []; return t ? [...build, ...mine.map(u => ({ side: 0, unit: u.id, kind: 'advance', x: t.x, y: t.y }))] : build; })());
    const me = g.skirmish ? createRival(0) : m.strip ? taker : planner(0);
    const foes = g.skirmish ? s.sides.slice(1).map(sd => createRival(sd.id)) : [createSwarm(1, { passive: g.passive })];
    while (s.winner === null) { const t0 = performance.now(); step(s, [...me(s), ...(s.goal && s.goal.lesson ? [{ side: 0, kind: 'lesson', name: s.goal.lesson }] : []), ...foes.flatMap(f => f(s))]); slow = Math.max(slow, performance.now() - t0); }
    if (s.winner === 0) { wins++; if (s.wonBy === 'goal') byGoal++; }
    mins += s.tick / TICK_HZ / 60; kept += s.units.filter(u => u.alive && u.side === 0 && u.type !== 'hq').length; if (s.sides[0].away > 0) overrun++;
  }
  console.log(`${m.id} ${m.name.padEnd(14)} wins ${wins}/${n} (by goal ${byGoal})  ${(mins / n).toFixed(1)} min  kept ${(kept / n).toFixed(1)}  overrun ${overrun}  slowest ${slow.toFixed(0)} ms`);
}
