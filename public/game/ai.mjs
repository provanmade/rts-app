// Computer opponent for the mirror-match prototype. It only reads the battle
// state and returns orders, exactly like a human player's taps do.
//
// Plan: creep the siege mechs forward until they can shell something while
// staying outside the enemy guns' reach, keep the line mechs as a screen just
// in front of them, and send flankers at enemy siege mechs when they are
// exposed (packed up, or their escort has wandered off). Go all in once
// clearly ahead or after a long stand-off.
import { TYPES, TICK_HZ, MAP, dist, rangeOf, strength, rand } from './sim.mjs';

const THINK_EVERY = TICK_HZ;            // once a second
const ALL_IN_AFTER = 150 * TICK_HZ;
const MARGIN = 4;                       // how far outside enemy gun range to stay

export function createAi(side) {
  const memo = {};                      // per-flanker: which edge it uses, and whether it has committed
  let allIn = false;

  function same(u, o) {
    const cur = u.pending || u.order;
    if (o.kind === 'attack') return cur ? cur.kind === 'attack' && cur.target === o.target : u.focus === o.target;
    return !!cur && cur.kind === 'move' && Math.hypot(cur.x - o.x, cur.y - o.y) < 4;
  }

  return function think(state) {
    if (state.winner !== null || state.tick % THINK_EVERY !== 0) return [];
    const mine = state.units.filter(u => u.alive && u.side === side);
    const foes = state.units.filter(u => u.alive && u.side !== side);
    if (!mine.length || !foes.length) return [];
    const orders = [];
    const give = (u, o) => { if (!same(u, o)) orders.push({ side, unit: u.id, ...o }); };
    const nearest = (from, list) => list.reduce((b, e) => (!b || dist(from, e) < dist(from, b) ? e : b), null);

    const mySiege = mine.filter(u => u.type === 'siege');
    const foeSiege = foes.filter(u => u.type === 'siege');
    const foeOther = foes.filter(u => u.type !== 'siege');
    const foeStrength = state.sides.reduce((s, sd) => (sd.id === side ? s : s + strength(state, sd.id)), 0);
    if (state.tick > ALL_IN_AFTER || strength(state, side) > foeStrength * 1.35 || !mySiege.length) allIn = true;

    // Is this spot inside the reach of an enemy siege battalion that is set up (or setting up)?
    const shelled = p => foeSiege.some(s => s.mode !== 'mobile' && s.mode !== 'undeploying' && dist(s, p) < rangeOf(state, s) + MARGIN);

    for (const u of mine) {
      const foe = nearest(u, foes);

      if (u.type === 'siege') {
        const hasTarget = foes.some(e => { const d = dist(u, e); return d <= rangeOf(state, u) && d >= TYPES.siege.minRange; });
        if (hasTarget || u.pending || u.order || u.mode !== 'deployed') continue;
        // Find a firing spot on something that is not covered by enemy guns.
        let spot = null;
        const list = [...foeOther, ...(allIn || !foeOther.length ? foeSiege : [])].sort((a, b) => dist(u, a) - dist(u, b));
        for (const t of list) {
          const d = dist(u, t) || 1, want = TYPES.siege.range * 0.9;
          const p = { x: t.x + (u.x - t.x) / d * want, y: t.y + (u.y - t.y) / d * want };
          if (allIn || !shelled(p)) { spot = p; break; }
        }
        if (spot) give(u, { kind: 'move', x: spot.x, y: spot.y });
        continue;
      }

      if (u.type === 'flanker') {
        const m = memo[u.id] || (memo[u.id] = { edgeX: rand(state) < 0.5 ? 7 : MAP.w - 7, go: false });
        const prey = foeSiege.length ? nearest(u, foeSiege) : foes.reduce((b, e) => (!b || e.hp + e.shield < b.hp + b.shield ? e : b), null);
        // Defend our own guns first.
        const raiders = foes.filter(e => e.type === 'flanker' && mySiege.some(s => dist(s, e) < 22));
        if (raiders.length && !m.go) { give(u, { kind: 'attack', target: nearest(u, raiders).id }); continue; }
        const escort = foeOther.filter(e => e.type === 'line' && dist(e, prey) < 26).length;
        const exposed = prey.type !== 'siege' || prey.mode !== 'deployed' || escort === 0;
        if (allIn || exposed) m.go = true;
        if (!m.go) {
          // Wait on the wing, level with our screen, out of the guns' reach.
          const gun = nearest(u, mySiege) || u;
          const wait = { x: m.edgeX, y: gun.y + (prey.y > gun.y ? 10 : -10) };
          if (!shelled(wait)) give(u, { kind: 'move', x: wait.x, y: wait.y });
          continue;
        }
        if (Math.abs(u.x - prey.x) > 30 && dist(u, prey) > 40 && Math.abs(u.y - prey.y) > 25) {
          give(u, { kind: 'move', x: m.edgeX, y: prey.y });       // swing wide first
          continue;
        }
        give(u, { kind: 'attack', target: prey.id });
        continue;
      }

      // Line mechs.
      const threat = mySiege.length ? foes.filter(e => mySiege.some(s => dist(s, e) < 22)) : [];
      if (threat.length) { give(u, { kind: 'attack', target: nearest(u, threat).id }); continue; }
      if (allIn) { give(u, { kind: 'attack', target: foe.id }); continue; }
      if (dist(u, foe) < 26 && !shelled(foe)) { give(u, { kind: 'attack', target: foe.id }); continue; }
      // Hold a screen a little in front of the nearest gun, but never under enemy shelling.
      const gun = nearest(u, mySiege);
      const dg = dist(gun, foe) || 1;
      const lines = mine.filter(e => e.type === 'line');
      const slot = (lines.indexOf(u) - (lines.length - 1) / 2) * 16;
      let ahead = 13;
      let p;
      do {
        p = { x: gun.x + (foe.x - gun.x) / dg * ahead - (foe.y - gun.y) / dg * slot, y: gun.y + (foe.y - gun.y) / dg * ahead + (foe.x - gun.x) / dg * slot };
        ahead -= 5;
      } while (shelled(p) && ahead > -12);
      give(u, { kind: 'move', x: Math.max(8, Math.min(MAP.w - 8, p.x)), y: Math.max(8, Math.min(MAP.h - 8, p.y)) });
    }
    return orders;
  };
}
