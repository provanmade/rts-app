#!/usr/bin/env node
// Measures the nest battle: how a do-nothing player and two simple scripted
// players fare against the creatures. Usage: node scripts/nest.mjs [battles]
import { createNestBattle, step, strength, aliveModels, TYPES, TICK_HZ } from '../public/game/sim.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { createAi } from '../public/game/ai.mjs';
import { fileURLToPath } from 'node:url';

// "Hold the line": never moves, lets the guns and line mechs fight where they stand.
const idle = () => () => [];

// "Siege push": line mechs walk ahead, guns follow until the nest is in reach, flankers guard the guns.
export function pusher(side) {
  return function think(s) {
    if (s.tick % 20 !== 0) return [];
    const out = [];
    const nest = s.units.find(u => u.alive && u.side !== side && TYPES[u.type].core);
    if (!nest) return out;
    const mine = s.units.filter(u => u.alive && u.side === side);
    const guns = mine.filter(u => u.type === 'siege');
    const gunY = guns.length ? Math.min(...guns.map(g => g.y)) : 200;
    for (const u of mine) {
      if (u.pending) continue;
      const dn = Math.hypot(u.x - nest.x, u.y - nest.y);
      if (u.type === 'siege') {
        if (dn > 46 && !u.order && u.target < 0) out.push({ side, unit: u.id, kind: 'advance', x: u.x, y: u.y - 12 });
        else if (dn <= 46 && u.focus !== nest.id && u.target < 0) out.push({ side, unit: u.id, kind: 'attack', target: nest.id });
      } else if (u.type === 'line') {
        const wantY = guns.length ? gunY - 16 : nest.y + 16;
        if (!u.order && u.target < 0 && Math.abs(u.y - wantY) > 3) out.push({ side, unit: u.id, kind: 'advance', x: u.x, y: wantY });
      } else {
        const wantY = guns.length ? gunY + 2 : nest.y + 14;
        if (!u.order && u.target < 0 && Math.abs(u.y - wantY) > 4) out.push({ side, unit: u.id, kind: 'advance', x: u.x, y: wantY });
      }
    }
    return out;
  };
}

export function nestBattle(seed, player) {
  const s = createNestBattle({ seed });
  const human = player(0), swarm = createSwarm(1);
  let killed = 0;
  while (s.winner === null) { step(s, [...human(s), ...swarm(s)]); for (const e of s.events) if (e.type === 'down' && e.side === 1) killed++; }
  const nest = s.units.find(u => TYPES[u.type].core);
  return { winner: s.winner, seconds: s.tick / TICK_HZ, kept: strength(s, 0) / 6, nest: nest.hp / TYPES.nest.hpPer, killed };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = Number(process.argv[2]) || 30;
  for (const [name, p] of [['doing nothing', idle], ['mech computer (built for the mirror battle)', createAi], ['scripted siege push', pusher]]) {
    let w = 0, t = 0, kept = 0, nest = 0, killed = 0;
    for (let seed = 1; seed <= n; seed++) { const r = nestBattle(seed, p); if (r.winner === 0) w++; t += r.seconds; kept += r.kept; nest += r.nest; killed += r.killed; }
    console.log(`${name}: wins ${w} of ${n}, average ${(t / n).toFixed(0)}s, keeps ${(kept / n * 100).toFixed(0)}% of its strength, nest left at ${(nest / n * 100).toFixed(0)}%, creatures killed ${(killed / n).toFixed(0)}`);
  }
}
