// The battle in the drawn look. main.mjs calls these when Look is "drawn" (the switch on the start card).
// Everything here only reads the game's state; nothing in the rules is touched. The art itself is in art.mjs.
import { TYPES, TICK_HZ, groundLevel, maxShield } from './sim.mjs';
import { KINDS, drawShadow, drawBody, drawWreck, drawTracer, drawShell, drawSpit, drawBlast, drawHit, drawShield, makeGround, muzzles } from './art.mjs';

const TAU = Math.PI * 2, frac = v => v - Math.floor(v);
const team = side => (side === 0 ? 'blue' : side === 1 ? 'orange' : 'grey');
const inView = (env, x, y) => x > env.view[0] && y > env.view[1] && x < env.view[2] && y < env.view[3];

// env: { t (seconds), px (device pixels per map unit), at (where a model is drawn this frame), view: [x0, y0, x1, y1] }

// The ground: worked out once per map, then painted in sharp tiles as they come into view.
const grounds = new WeakMap();
export function ground(ctx, battle, MAP, env) {
  const key = battle.terrain || battle.rifts || battle;
  let gr = grounds.get(key);
  if (!gr) {
    const T = battle.terrain;
    gr = makeGround({ w: MAP.w, h: MAP.h, level: T ? (x, y) => groundLevel(T, x, y) : null, rifts: battle.rifts || [], ridges: battle.ridges || [] });
    grounds.set(key, gr);
  }
  gr.draw(ctx, env.view, env.px);
}

// A station's building. Returns false for a kind the art does not have, so the caller can fall back.
export function post(ctx, p, env) {
  if (!KINDS[p.kind]) return false;
  const o = { x: p.x, y: p.y, f: 0, t: env.t, px: env.px, team: team(p.owner) };
  drawShadow(ctx, p.kind, o); drawBody(ctx, p.kind, o);
  return true;
}

// Creatures do not hold a drill-square. The rules keep each pack in a tidy formation; here every animal wanders about
// its place in it: weaving side to side, surging ahead and dropping back, turning to face the way it is really going.
// This is only where they are drawn: the rules, and who can hit whom, are untouched.
const LOOSE = { grazer: { side: 1.05, along: 1.6, rate: 1 }, hauler: { side: 0.7, along: 1, rate: 0.42 }, tender: { side: 0.8, along: 1, rate: 0.65 } };
const roam = new WeakMap();
function place(u, m, mi, env) {
  const q = env.at(m), A = LOOSE[u.type];
  if (!A) return { x: q.x, y: q.y, f: m.f, moving: null };
  let st = roam.get(m);
  if (!st) { st = { ph: (u.id * 7 + mi) * 1.7, amp: 0.15, f: m.f, x: q.x, y: q.y, t: env.t, at: -1, out: null, sp: 0 }; roam.set(m, st); }
  if (st.at === env.t) return st.out;      // asked twice in one frame (once to draw it, once as somebody's target)
  const T = TYPES[u.type], dt = Math.max(0, Math.min(0.1, env.t - st.t)), s = u.id * 7 + mi;
  const going = Math.hypot(m.x - m.px, m.y - m.py) > T.speed / TICK_HZ * 0.2;
  st.amp += ((going ? 1 : u.firing ? 0.4 : 0.15) - st.amp) * Math.min(1, dt * 2.5);
  st.ph += dt * A.rate * (going ? 1 : 0.45);
  const lat = A.side * st.amp * (Math.sin(st.ph * 1.3 + s * 2.1) + 0.6 * Math.sin(st.ph * 2.9 + s * 5.3)) / 1.6;
  const lon = A.along * st.amp * (Math.sin(st.ph * 0.9 + s * 3.7) + 0.6 * Math.sin(st.ph * 2.3 + s * 1.1)) / 1.6;
  const fx = Math.cos(u.facing), fy = Math.sin(u.facing), x = q.x + lon * fx - lat * fy, y = q.y + lon * fy + lat * fx;
  let want = m.f;
  if (dt > 0) {
    const vx = (x - st.x) / dt, vy = (y - st.y) / dt, sp = Math.hypot(vx, vy);
    st.sp += (sp - st.sp) * Math.min(1, dt * 6);
    if (going && sp > T.speed * 0.25) want = Math.atan2(vy, vx);      // running: nose along its own path, not the pack's
    else if (!u.firing) want = m.f + 0.5 * Math.sin(st.ph * 0.7 + s);      // standing: looking about
    let d = want - st.f; d -= Math.round(d / TAU) * TAU;
    st.f += d * Math.min(1, dt * 7);
  }
  st.x = x; st.y = y; st.t = env.t; st.at = env.t;
  return (st.out = { x, y, f: st.f, moving: going || st.sp > T.speed * 0.3 });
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
      const q = place(u, m, mi, env);
      if (!inView(env, q.x, q.y)) return;
      const o = { x: q.x, y: q.y, f: q.f, t: env.t, px: env.px, team: tm, livery: 'steel', seed: u.id * 7 + mi, moving: q.moving == null ? Math.hypot(m.x - m.px, m.y - m.py) > still : q.moving, hurt: 1 - m.hp / T.hpPer, deploy };
      if (u.firing && m.tu >= 0) {
        const tu = battle.units[m.tu], t2 = tu && tu.models[m.tm];
        if (t2 && t2.alive) { const b = place(tu, t2, m.tm, env); o.firing = true; o.aim = Math.atan2(b.y - q.y, b.x - q.x); o.tx = b.x; o.ty = b.y; }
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
