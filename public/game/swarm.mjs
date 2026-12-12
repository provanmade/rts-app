// The creatures' mind. Like the mech opponent it only looks at the battle and
// returns orders; it has no other way to affect anything.
//
// Behaviour, kept deliberately simple for now:
//  - packs gather in front of their nest;
//  - anything that comes near the nest, or near a pack, is attacked by the packs close to it;
//  - every so often all gathered packs except a small home guard go out as a wave
//    and hunt the nearest mechs.
import { TYPES, TICK_HZ, MAP } from './sim.mjs';

export const WAVE_EVERY = 40;      // seconds between waves
export const FIRST_WAVE = 25;      // seconds before the first
export const HOME_GUARD = 2;       // packs that stay at the nest when a wave leaves
export const NEST_ALARM = 58;      // mechs this close to the nest bring every guard out
export const PACK_ALARM = 34;      // a guard pack goes for mechs this close to it

export function createSwarm(side) {
  const raiding = new Set();
  let nextWave = FIRST_WAVE * TICK_HZ;

  return function think(state) {
    if (state.tick % 10 !== 0) return [];
    const orders = [];
    const mine = [], foes = [];
    let nest = null;
    for (const u of state.units) {
      if (!u.alive) continue;
      if (u.side !== side) foes.push(u);
      else if (TYPES[u.type].core) nest = u;
      else if (!TYPES[u.type].structure) mine.push(u);
    }
    if (!foes.length) return orders;
    const home = nest || { x: MAP.w / 2, y: 15, facing: Math.PI / 2 };

    if (state.tick >= nextWave) {
      nextWave = state.tick + WAVE_EVERY * TICK_HZ;
      const guards = mine.filter(u => !raiding.has(u.id));
      // The newest packs stay home; the rest go.
      for (const u of guards.slice(0, Math.max(0, guards.length - HOME_GUARD))) raiding.add(u.id);
    }

    const nearest = (p, list) => {
      let best = null, bd = Infinity;
      for (const e of list) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; best = e; } }
      return { e: best, d: bd };
    };
    const intruder = nearest(home, foes);
    const alarm = intruder.d < NEST_ALARM;

    let slot = 0;
    for (const u of mine) {
      if (u.pending) continue;
      const near = nearest(u, foes);
      let target = null;
      if (raiding.has(u.id)) target = near.e;
      else if (near.d < PACK_ALARM) target = near.e;
      else if (alarm) target = intruder.e;

      if (target) {
        const o = u.order;
        // Leave a pack alone while it is still going for something alive and close enough to matter.
        if (o && o.kind === 'attack' && state.units[o.target].alive && (o.target === target.id || state.tick % 60 !== 0)) continue;
        orders.push({ side, unit: u.id, kind: 'attack', target: target.id });
      } else {
        // Wait in an arc in front of the nest.
        const i = slot++, row = Math.floor(i / 5), col = i % 5;
        const gx = Math.min(MAP.w - 8, Math.max(8, home.x + (col - 2) * 15));
        const gy = Math.min(MAP.h - 8, home.y + 20 + row * 12 - Math.abs(col - 2) * 3);
        if (Math.hypot(u.x - gx, u.y - gy) > 5 && !(u.order && u.order.kind === 'move' && Math.hypot(u.order.x - gx, u.order.y - gy) < 1)) {
          orders.push({ side, unit: u.id, kind: 'move', x: gx, y: gy });
        }
      }
    }
    return orders;
  };
}
