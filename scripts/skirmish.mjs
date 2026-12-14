// Plays skirmish games between computer players and says who won.
// Run: node scripts/skirmish.mjs <games> <sides, e.g. mf or mfmm> [size] [planet]
import { createGame, step, TICK_HZ, TYPES } from '../public/game/sim.mjs';
import { generateSkirmish } from '../public/game/mapgen.mjs';
import { createRival } from '../public/game/rival.mjs';
const n = Number(process.argv[2]) || 6, code = process.argv[3] || 'mf', size = process.argv[4] || 'medium', planet = process.argv[5] || 'mars';
const sides = [...code].map(c => (c === 'f' ? 'feral' : 'mech'));
const wins = sides.map(() => 0), outAt = sides.map(() => []), held = sides.map(() => 0);
let draws = 0, mins = 0, slow = 0;
for (let seed = 1; seed <= n; seed++) {
  const s = createGame({ seed, map: generateSkirmish(seed * 7919 + 13, { sides, size, planet }), explore: true, edge: process.env.EDGE ? process.env.EDGE.split(',').map(Number) : null });
  const minds = sides.map((k, i) => createRival(i));
  while (s.winner === null) {
    const t0 = performance.now();
    step(s, minds.flatMap(m => m(s)));
    slow = Math.max(slow, performance.now() - t0);
    if (process.env.WATCH && s.tick % (60 * TICK_HZ) === 0) console.log(`seed ${seed} min ${s.tick / 1200}:`, s.sides.map((sd, i) => `${code[i]}${i} ${sd.out ? 'out' : `${s.units.filter(u => u.alive && u.side === i && !TYPES[u.type].structure).length}g ${s.posts.filter(p => p.owner === i).length}st ${Math.round(sd.res)}`}`).join(' | '));
    for (const ev of s.events) if (ev.type === 'out') outAt[ev.side].push(s.tick / 1200);
  }
  if (s.winner < 0) draws++; else wins[s.winner]++;
  s.sides.forEach((sd, i) => { held[i] += s.posts.filter(p => p.owner === i).length; });
  mins += s.tick / 1200;
}
console.log(`${n} games, ${code} ${size} ${planet}: wins ${sides.map((k, i) => `${k}${i} ${wins[i]}`).join(', ')}, draws ${draws}, average ${(mins / n).toFixed(1)} min, stations at the end ${held.map(h => (h / n).toFixed(1)).join(' / ')}, knocked out at (min) ${outAt.map(a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) + ' x' + a.length : '-').join(' / ')}, slowest step ${slow.toFixed(1)} ms`);
