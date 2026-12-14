// The creatures' mind. Like the mech opponent it only looks at the battle and
// returns orders; it has no other way to affect anything.
//
// Behaviour:
//  - packs gather in front of their nest;
//  - anything that comes near the nest, or near a pack, is attacked by the packs close to it;
//  - every so often all gathered packs except a small home guard go out as a wave.
//    Most hunt the nearest mechs. Some grazer packs instead run down one edge of
//    the map and come in at the siege mechs from the side;
//  - a pack that has been badly mauled breaks off, goes home, heals, and comes back;
//  - where there are stations: packs that start on one stay to guard it, and part
//    of every wave goes to take back a station the enemy holds, then stays on it;
//  - harriers go straight for the siege mechs; flyers never guard or raid a station (they cannot hold one);
//    nobody is sent after something it cannot reach (grazers under a skiff);
//  - every few waves a raid goes for the enemy's landing site. Held long enough, that wins the game.
import { TYPES, TICK_HZ, POST_RADIUS, aliveModels, freePoint, canHit } from './sim.mjs';

export const WAVE_EVERY = 40;      // seconds between waves
export const FIRST_WAVE = 25;      // seconds before the first
export const HOME_GUARD = 2;       // packs that stay at the nest when a wave leaves
export const NEST_ALARM = 58;      // mechs this close to the nest bring every guard out
export const PACK_ALARM = 34;      // a guard pack goes for mechs this close to it
export const PACK_KEEP = 2;        // and, once it has gone for one, keeps after it until it is this many times further from what the pack guards
export const FLANK_EVERY = 3;      // one grazer pack in this many goes round the side
export const FLEE_BELOW = 0.3;     // a pack this hurt (health of its living members) breaks off to heal
export const BACK_ABOVE = 0.9;     // and returns once healed to this
export const RETAKE_EVERY = 2;     // one pack in this many goes to take back a lost station
export const POST_GUARDS = 2;      // packs that stay on a station once it is theirs
export const RAID_EVERY = 3;       // one wave in this many sends a raid at the enemy's landing site
export const RAID_FIRST = 3;       // the first wave that does
export const RAID_PACKS = 2;       // packs in a raid, plus one for every RAID_GROW stations the enemy holds
export const RAID_GROW = 3;

export function createSwarm(side, { passive = false } = {}) {
  const role = new Map();          // pack id -> { kind: 'front' | 'flank' | 'heal', edge, arrived }
  let nextWave = FIRST_WAVE * TICK_HZ, grazersSent = 0, sent = 0, waves = 0, started = false;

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
    const MAP = state.map, posts = state.posts;
    const home = nest || { x: MAP.w / 2, y: 15, facing: Math.PI / 2 };
    const guardsOf = id => { let n = 0; for (const u of mine) { const r = role.get(u.id); if (r && r.post === id) n++; } return n; };
    if (!started) {
      started = true;
      for (const u of mine) for (const p of posts) if (Math.hypot(u.x - p.x, u.y - p.y) < POST_RADIUS + 6) role.set(u.id, { kind: 'post', post: p.id });
    }

    // A passive nest (one campaign mission) sends no waves and no raids until it has been hurt.
    if (passive && nest && nest.hp >= TYPES[nest.type].hpPer) nextWave = Math.max(nextWave, state.tick + WAVE_EVERY * TICK_HZ);
    if (state.tick >= nextWave) {
      nextWave = state.tick + WAVE_EVERY * TICK_HZ;
      const guards = mine.filter(u => !role.has(u.id));
      // The newest packs stay home; the rest go.
      // Lost stations, nearest the nest first.
      const lost = posts.filter(p => p.owner !== side && p.kind !== 'base').sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
      const going = guards.slice(0, Math.max(0, guards.length - HOME_GUARD));
      // The raid: it runs straight at the landing site and sits on it. It is bigger the more stations the enemy has taken.
      const target = posts.find(p => p.home >= 0 && p.home !== side);
      let raiders = 0;
      waves++;
      if (target && waves >= RAID_FIRST && (waves - RAID_FIRST) % RAID_EVERY === 0) {
        const size = RAID_PACKS + Math.floor(posts.filter(p => p.owner === target.home && p.home < 0).length / RAID_GROW);
        for (const u of going.filter(g => !TYPES[g.type].air).slice(0, size)) { role.set(u.id, { kind: 'post', post: target.id, raid: true }); raiders++; }
        if (raiders) orders.raid = target.id;
      }
      for (const u of going) {
        if (role.has(u.id)) continue;
        const want = lost.find(p => guardsOf(p.id) < POST_GUARDS);
        if (TYPES[u.type].air) { role.set(u.id, u.type === 'harrier' ? { kind: 'flank', edge: 0, arrived: true } : { kind: 'front' }); continue; }
        if (want && ++sent % RETAKE_EVERY === 0) { role.set(u.id, { kind: 'post', post: want.id }); continue; }
        const flank = u.type === 'grazer' && ++grazersSent % FLANK_EVERY === 0;
        role.set(u.id, flank ? { kind: 'flank', edge: (grazersSent / FLANK_EVERY) % 2 ? 6 : MAP.w - 6, arrived: false } : { kind: 'front' });
      }
    }

    const nearest = (p, list) => {
      let best = null, bd = Infinity;
      for (const e of list) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; best = e; } }
      return { e: best, d: bd };
    };
    const intruder = nearest(home, foes);
    const alarm = intruder.d < NEST_ALARM;
    const guns = foes.filter(e => e.type === 'siege');
    const moveTo = (u, x0, y0) => {
      const { x, y } = freePoint(state, { x: x0, y: y0 });
      if (Math.hypot(u.x - x, u.y - y) > 5 && !(u.order && u.order.kind === 'move' && Math.hypot(u.order.x - x, u.order.y - y) < 1)) orders.push({ side, unit: u.id, kind: 'move', x, y });
    };

    let slot = 0;
    for (const u of mine) {
      if (u.pending) continue;
      const near = nearest(u, foes.filter(e => canHit(u, e)));
      const r = role.get(u.id);
      const health = u.hp / (aliveModels(u) * TYPES[u.type].hpPer);

      // Badly hurt and away from home: break off and heal. (Not while the nest itself is threatened.)
      if (r && r.kind !== 'heal' && r.kind !== 'post' && health < FLEE_BELOW && !alarm) role.set(u.id, { kind: 'heal' });
      if (r && r.kind === 'heal' && (health >= BACK_ABOVE || alarm)) role.set(u.id, { kind: 'front' });
      const now = role.get(u.id);

      // What this pack is already after. A pack that has gone for something keeps going (within reason) rather
      // than turning back the moment the way round a chasm takes it further off, which had packs dithering on the spot.
      const after = u.order && u.order.kind === 'attack' ? state.units[u.order.target] : null;
      const chasing = guarded => (after && after.alive && after.side !== side && canHit(u, after) && Math.hypot(after.x - guarded.x, after.y - guarded.y) < (PACK_ALARM + 10) * PACK_KEEP ? after : null);
      let target = null;
      if (now && now.kind === 'heal') {
        moveTo(u, home.x + (u.x < home.x ? -12 : 12), home.y + 16);
        continue;
      }
      if (now && now.kind === 'flank' && !now.arrived && guns.length) {
        // Run down the edge until level with the guns, then turn in on them.
        const gun = nearest({ x: now.edge, y: u.y }, guns).e;
        if (Math.abs(u.x - now.edge) <= 10) now.out = true;
        if (u.y >= gun.y - 6 || near.d < 12) now.arrived = true;
        else if (!now.out) { moveTo(u, now.edge, Math.min(gun.y, home.y + 40)); continue; }      // first out to the edge
        else { moveTo(u, now.edge, gun.y); continue; }                                          // then down it, round whatever is in the way
      }
      if (now && now.kind === 'post') {
        // Hold the station: fight what comes close, otherwise stand on it.
        const p = posts[now.post];
        if (chasing(p)) target = chasing(p);
        else if (near.d < PACK_ALARM && Math.hypot(near.e.x - p.x, near.e.y - p.y) < PACK_ALARM + 10) target = near.e;
        else {
          // Each guard has its own spot on the station, so they all arrive and can fight from where they stand.
          let k = 0;
          for (const o of mine) { if (o === u) break; const q = role.get(o.id); if (q && q.post === now.post) k++; }
          const spot = [[0, 0], [9, -6], [-9, -6], [0, 9]][k % 4];
          moveTo(u, p.x + spot[0], p.y + spot[1]); continue;
        }
      } else if (now && now.kind === 'flank' && guns.length) target = nearest(u, guns).e;
      else if (now) target = near.e;
      else if (chasing(home)) target = chasing(home);
      else if (near.d < PACK_ALARM) target = near.e;
      else if (alarm) target = canHit(u, intruder.e) ? intruder.e : near.e;

      if (target) {
        const o = u.order;
        // Leave a pack alone while it is still going for something alive, and only reconsider now and then.
        if (o && o.kind === 'attack' && state.units[o.target].alive && (o.target === target.id || state.tick % 60 !== 0)) continue;
        orders.push({ side, unit: u.id, kind: 'attack', target: target.id });
      } else {
        // Wait in an arc in front of the nest.
        const i = slot++, row = Math.floor(i / 5), col = i % 5;
        moveTo(u, Math.min(MAP.w - 8, Math.max(8, home.x + (col - 2) * 15)), Math.min(MAP.h - 8, home.y + 20 + row * 12 - Math.abs(col - 2) * 3));
      }
    }
    return orders;
  };
}
