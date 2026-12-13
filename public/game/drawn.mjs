// The battle in the drawn look. main.mjs calls these when Look is "drawn" (the switch on the start card).
// Everything here only reads the game's state; nothing in the rules is touched. The art itself is in art.mjs.
import { TYPES, TICK_HZ, groundLevel, maxShield } from './sim.mjs';
import { KINDS, drawShadow, drawBody, drawWreck, drawTracer, drawShell, drawSpit, drawBlast, drawHit, drawShield, paintGround, muzzles } from './art.mjs';

const TAU = Math.PI * 2, frac = v => v - Math.floor(v);
const team = side => (side === 0 ? 'blue' : side === 1 ? 'orange' : 'grey');
const inView = (env, x, y) => x > env.view[0] && y > env.view[1] && x < env.view[2] && y < env.view[3];

// env: { t (seconds), px (device pixels per map unit), at (where a model is drawn this frame), view: [x0, y0, x1, y1] }

// The whole map, painted once per map and kept.
const pics = new WeakMap();
export function ground(ctx, battle, MAP) {
  const key = battle.terrain || battle.rifts || battle;
  let pic = pics.get(key);
  if (!pic) {
    const T = battle.terrain;
    pic = paintGround({ w: MAP.w, h: MAP.h, px: 2, level: T ? (x, y) => groundLevel(T, x, y) : null, rifts: battle.rifts || [], ridges: battle.ridges || [] });
    pics.set(key, pic);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(pic, 0, 0, MAP.w, MAP.h);
}

// A station's building. Returns false for a kind the art does not have, so the caller can fall back.
export function post(ctx, p, env) {
  if (!KINDS[p.kind]) return false;
  const o = { x: p.x, y: p.y, f: 0, t: env.t, px: env.px, team: team(p.owner) };
  drawShadow(ctx, p.kind, o); drawBody(ctx, p.kind, o);
  return true;
}

// One entry per living individual on screen: what it is and how it stands this frame.
let list = [];
function gather(battle, env) {
  list = [];
  for (const u of battle.units) {
    if (!u.alive || !KINDS[u.type]) continue;
    const T = TYPES[u.type], tm = team(u.side);
    if (T.structure) { if (inView(env, u.x, u.y)) list.push({ u, m: null, o: { x: u.x, y: u.y, f: 0, t: env.t, px: env.px, team: tm, seed: u.id, hurt: 1 - u.hp / (T.models * T.hpPer) } }); continue; }
    const deploy = u.type !== 'siege' ? 0 : u.mode === 'deployed' ? 1 : u.mode === 'deploying' ? 1 - u.modeTicks / (T.deploy * TICK_HZ) : u.mode === 'undeploying' ? u.modeTicks / (T.undeploy * TICK_HZ) : 0;
    const still = T.speed / TICK_HZ * 0.2;      // nudging about in formation is not walking: only a real stride counts
    u.models.forEach((m, mi) => {
      if (!m.alive) return;
      const q = env.at(m);
      if (!inView(env, q.x, q.y)) return;
      const o = { x: q.x, y: q.y, f: m.f, t: env.t, px: env.px, team: tm, livery: 'steel', seed: u.id * 7 + mi, moving: Math.hypot(m.x - m.px, m.y - m.py) > still, hurt: 1 - m.hp / T.hpPer, deploy };
      if (u.firing && m.tu >= 0) {
        const tu = battle.units[m.tu], t2 = tu && tu.models[m.tm];
        if (t2 && t2.alive) { const b = env.at(t2); o.firing = true; o.aim = Math.atan2(b.y - q.y, b.x - q.x); o.tx = b.x; o.ty = b.y; }
      }
      list.push({ u, m, o });
    });
  }
}

// Every shadow, then every body, then the shields.
export function bodies(ctx, battle, env) {
  gather(battle, env);
  for (const { u, o } of list) drawShadow(ctx, u.type, o);
  for (const { u, o } of list) drawBody(ctx, u.type, o);
  for (const { u, m, o } of list) {
    const T = TYPES[u.type];
    if (!m || !T.shield || T.creature) continue;
    const per = maxShield(battle, u) / T.models, level = Math.min(1, m.shield / per), hit = Math.max(0, 1 - (battle.tick - m.lastHit) / (0.5 * TICK_HZ));
    if (level < 0.02 && u.type !== 'line') continue;
    drawShield(ctx, u.type, { x: o.x, y: o.y, f: o.aim == null ? o.f : o.aim, px: o.px, t: o.t, team: o.team, seed: o.seed, level, hit, wall: u.type === 'line' });
  }
}

// Shots, from the muzzle of whoever is firing to whoever they picked. Call after bodies().
export function fire(ctx, battle, env) {
  for (const { u, o } of list) {
    if (!o.firing) continue;
    const kind = u.type;
    if (kind === 'line' || kind === 'flanker') {
      for (const z of muzzles(kind, o)) { const D = Math.hypot(o.tx - z.x, o.ty - z.y); drawTracer(ctx, z.x, z.y, z.x + Math.cos(z.a) * D, z.y + Math.sin(z.a) * D, { c: z.c, team: o.team }); }
    } else if (kind === 'siege') {
      const z = muzzles(kind, o)[0], k = frac(z.c);
      if (k < 0.45) drawShell(ctx, z.x, z.y, o.tx, o.ty, k / 0.45); else if (k < 0.9) drawBlast(ctx, o.tx, o.ty, (k - 0.45) / 0.45, { seed: Math.floor(z.c) + o.seed });
    } else if (kind === 'tender') {
      const z = muzzles(kind, o)[0], k = frac(z.c);
      if (k < 0.5) drawSpit(ctx, z.x, z.y, o.tx, o.ty, k / 0.5, { team: o.team }); else if (k < 0.8) drawHit(ctx, o.tx, o.ty, (k - 0.5) / 0.3, { kind: 'splat', team: o.team, seed: Math.floor(z.c) });
    }
  }
}

// What is left where individuals fell. The game keeps only the place, side and type, so each wreck's
// heading and look come from where it lies.
export function wrecks(ctx, all, env) {
  for (const w of all) {
    if (!KINDS[w.type] || !inView(env, w.x, w.y)) continue;
    drawWreck(ctx, w.type, { x: w.x, y: w.y, f: frac(w.x * 12.9898 + w.y * 78.233) * TAU, px: env.px, team: team(w.side), livery: 'steel', seed: Math.floor(w.x * 7 + w.y * 13) });
  }
}

// The game's two short effects: 'pop' (one individual falls) and 'boom' (a whole battalion or pack is gone). k runs 0 to 1.
export function effect(ctx, e, k) {
  if (e.kind === 'boom') drawBlast(ctx, e.x, e.y, k, { r: 8, seed: Math.floor(e.t) });
  else if (e.side === 1) drawHit(ctx, e.x, e.y, k, { kind: 'gore', team: 'orange', seed: Math.floor(e.t), size: 1.3 });
  else drawBlast(ctx, e.x, e.y, k, { r: 3.2, seed: Math.floor(e.t) });
}
