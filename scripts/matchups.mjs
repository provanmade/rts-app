#!/usr/bin/env node
// Prints measured results for unit matchups and computer-vs-computer battles.
// Usage: node scripts/matchups.mjs
import { createBattle, step, strength, TICK_HZ, TYPES } from '../public/game/sim.mjs';
import { createAi } from '../public/game/ai.mjs';
import { fileURLToPath } from 'node:url';

export function duel(a, b, { gap = 60, attack = true } = {}) {
  // a at the bottom, b at the top, `gap` apart, each ordered to attack the other.
  const s = createBattle({ armies: [[{ type: a, x: 50, y: 85 + gap / 2 }], [{ type: b, x: 50, y: 85 - gap / 2 }]] });
  // Siege mechs hold their deployed position; everything else is ordered to attack.
  let first = !attack ? [] : [{ side: 0, unit: 0, kind: 'attack', target: 1 }, { side: 1, unit: 1, kind: 'attack', target: 0 }]
    .filter(o => s.units[o.unit].type !== 'siege');
  while (s.winner === null) { step(s, first); first = []; }
  return { winner: s.winner, seconds: s.tick / TICK_HZ, left: [strength(s, 0), strength(s, 1)] };
}

export function aiBattle(seed) {
  const s = createBattle({ seed });
  const ais = [createAi(0), createAi(1)];
  while (s.winner === null) step(s, [...ais[0](s), ...ais[1](s)]);
  return { winner: s.winner, seconds: s.tick / TICK_HZ, left: [strength(s, 0), strength(s, 1)] };
}

// One side never gives an order; the computer plays the other.
export function passive(seed, idleSide = 0) {
  const s = createBattle({ seed });
  const ai = createAi(1 - idleSide);
  while (s.winner === null) step(s, ai(s));
  return { winner: s.winner, seconds: s.tick / TICK_HZ, left: [strength(s, 0), strength(s, 1)] };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const names = ['line', 'siege', 'flanker'];      // the mech types; creatures are measured by scripts/nest.mjs
  console.log('1v1, both ordered to attack, 60 apart (winner, seconds, winner strength left):');
  for (const a of names) for (const b of names) {
    if (a >= b) continue;
    const r = duel(a, b);
    const w = r.winner === 0 ? a : r.winner === 1 ? b : 'draw';
    console.log(`  ${a} vs ${b}: ${w} in ${r.seconds.toFixed(1)}s, ${(Math.max(...r.left) * 100).toFixed(0)}% left`);
  }
  { let w = 0, t = 0, kept = 0; for (let seed = 1; seed <= 50; seed++) { const r = passive(seed); if (r.winner === 1) w++; t += r.seconds; kept += r.left[1]; }
    console.log(`doing nothing against the computer, 50 battles: computer wins ${w}, average ${(t / 50).toFixed(0)}s, computer keeps ${(kept / 50 / 6 * 100).toFixed(0)}% strength`); }
  let wins = [0, 0, 0], total = 0;
  for (let seed = 1; seed <= 200; seed++) { const r = aiBattle(seed); wins[r.winner < 0 ? 2 : r.winner]++; total += r.seconds; }
  console.log(`computer vs computer, 200 battles: bottom ${wins[0]}, top ${wins[1]}, draws ${wins[2]}, average ${(total / 200).toFixed(0)}s`);
}
