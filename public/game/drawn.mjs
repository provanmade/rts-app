// The battle in the drawn look. main.mjs calls these when Look is "drawn" (the switch on the start card).
// Everything here only reads the game's state; nothing in the rules is touched. The art itself is in art.mjs.
import { TYPES, TICK_HZ, groundLevel, maxShield } from './sim.mjs';
import { KINDS, drawShadow, drawBody, drawWreck, drawTracer, drawShell, drawSpit, drawBlast, drawHit, drawShield, makeGround, muzzles, drawGrowth, drawMite, drawVent, drawDust, drawCloudShadows } from './art.mjs';

const TAU = Math.PI * 2, frac = v => v - Math.floor(v);
const team = side => ['blue', 'orange', 'green', 'violet'][side] || 'grey';      // skirmish games have up to four sides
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
  ambient(ctx, battle, MAP, env, key);
}

// Background life: not part of the battle, never in the rules. Where each thing sits is worked out once per map from
// the map itself, on open ground away from edges and stations; growth is thickest round the nest.
const lives = new WeakMap();
function hash(a, b, c) { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function scatter(battle, MAP) {
  const T = battle.terrain, rifts = battle.rifts || [], nest = battle.units.find(u => TYPES[u.type] && TYPES[u.type].structure);
  const clear = (x, y) => {
    if (x < 3 || y < 3 || x > MAP.w - 3 || y > MAP.h - 3) return false;
    if (T) { const v = groundLevel(T, x, y); if (v !== 0 && v !== 1) return false; }
    for (const f of rifts) { const dx = f.x2 - f.x1, dy = f.y2 - f.y1, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - f.x1) * dx + (y - f.y1) * dy) / l2)) : 0; if (Math.hypot(x - f.x1 - t * dx, y - f.y1 - t * dy) < f.r + 2) return false; }
    for (const p of battle.posts) if (Math.hypot(x - p.x, y - p.y) < 10) return false;
    return true;
  };
  const open = (x, y, r) => clear(x, y) && clear(x + r, y) && clear(x - r, y) && clear(x, y + r) && clear(x, y - r) && (!T || (groundLevel(T, x + r, y) === groundLevel(T, x, y) && groundLevel(T, x - r, y + r) === groundLevel(T, x, y)));
  const out = [], C = 13;
  for (let cy = 0; cy * C < MAP.h; cy++) for (let cx = 0; cx * C < MAP.w; cx++) {
    const x = (cx + 0.15 + 0.7 * hash(cx, cy, 1)) * C, y = (cy + 0.15 + 0.7 * hash(cx, cy, 2)) * C, h = hash(cx, cy, 3), s = cx * 131 + cy * 17;
    const near = nest ? Math.max(0, 1 - Math.hypot(x - nest.x, y - nest.y) / 75) : 0;
    if (h < 0.2 + 0.65 * near) {      // a stand of growth: a few clumps close together
      const n = 2 + Math.floor(hash(cx, cy, 4) * (3 + 4 * near));
      for (let i = 0; i < n; i++) { const gx = x + (hash(s, i, 5) - 0.5) * 7, gy = y + (hash(s, i, 6) - 0.5) * 7; if (open(gx, gy, 2.2) && (!nest || Math.hypot(gx - nest.x, gy - nest.y) > 9)) out.push({ k: 'g', x: gx, y: gy, seed: s + i * 7, size: 1 + 1.3 * hash(s, i, 7) }); }
    } else if (h < 0.36 + 0.65 * near) { if (open(x, y, 4.5)) out.push({ k: 'm', x, y, seed: s, n: 3 + Math.floor(hash(cx, cy, 8) * 4) }); }      // a little band of mites
    else if (h > 0.955) { if (open(x, y, 2.5)) out.push({ k: 'v', x, y, seed: s }); }      // a vent
  }
  return out;
}
function ambient(ctx, battle, MAP, env, key) {
  let all = lives.get(key);
  if (!all) { all = scatter(battle, MAP); lives.set(key, all); }
  const t = env.t;
  for (const a of all) {
    if (!inView(env, a.x, a.y)) continue;
    if (a.k === 'v') drawVent(ctx, a.x, a.y, { t, seed: a.seed });
    else if (a.k === 'g') drawGrowth(ctx, a.x, a.y, { t, seed: a.seed, size: a.size, px: env.px });
    else if (env.px > 3.2) for (let j = 0; j < a.n; j++) {      // mites: stop and go, each on its own loop round the band's patch
      const at = q => { const p = q * 0.33 + 0.55 * Math.sin(q * 0.6 + j * 3.1) + j * 1.9 + a.seed; return [a.x + 2.6 * (Math.sin(p + j) + 0.5 * Math.sin(p * 2.3 + a.seed)) / 1.5, a.y + 2.6 * (Math.cos(p * 0.8 + j * 2) + 0.5 * Math.sin(p * 1.9 + j)) / 1.5]; };
      const p0 = at(t), p1 = at(t + 0.06), sp = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 0.06;
      const far = at(t + 0.5);      // heading from a little way ahead, so it does not spin when it slows
      drawMite(ctx, p0[0], p0[1], Math.atan2(far[1] - p0[1], far[0] - p0[0]), { t, seed: a.seed + j, moving: sp > 0.25 });
    }
  }
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, MAP.w, MAP.h); ctx.clip();      // weather stops at the edge of the map
  drawDust(ctx, env.view, t);
  drawCloudShadows(ctx, env.view, t);
  ctx.restore();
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
const LOOSE = { grazer: { side: 1.05, along: 1.6, rate: 1 }, hauler: { side: 0.7, along: 1, rate: 0.42 }, tender: { side: 0.8, along: 1, rate: 0.65 },
  harrier: { side: 1.3, along: 1.8, rate: 1.3 }, drake: { side: 0.9, along: 1.1, rate: 0.5 }, climber: { side: 0.9, along: 1.3, rate: 0.8 } };
const roam = new WeakMap();
function place(u, m, mi, env) {
  const q = env.at(m), A = LOOSE[u.type];
  if (!A) return { x: q.x, y: q.y, f: m.h ?? m.f, moving: null };      // siege mechs: `m.h` is the hull, `m.f` the turret (gameplay session's change)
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
// Zoomed out, individuals are drawn bigger than they are, so they can still be seen: full size once a map unit is
// about 6 screen points or more, growing to 1.7 times as the view pulls back. Only the picture: places and sizes in the rules stay.
let list = [], BIG = 1;
// How far off the ground a battalion of flyers is, 0 to 1, eased so a harrier pack is seen to come down and lift off.
const lift = new WeakMap();
function height(u, env) {
  let st = lift.get(u);
  if (!st) { st = { v: u.landed ? 0 : 1, t: env.t }; lift.set(u, st); }
  const dt = Math.max(0, Math.min(0.1, env.t - st.t)); st.t = env.t;
  st.v = Math.max(0, Math.min(1, st.v + (u.landed ? -1 : 1) * dt / 0.5));
  return st.v;
}
const grown = (ctx, o, fn) => { if (BIG === 1) { fn(); return; } ctx.save(); ctx.translate(o.x, o.y); ctx.scale(BIG, BIG); ctx.translate(-o.x, -o.y); fn(); ctx.restore(); };
function gather(battle, env) {
  list = [];
  BIG = env.sc ? Math.max(1, Math.min(1.7, Math.pow(6.2 / env.sc, 0.7))) : 1;
  for (const u of battle.units) {
    if (!u.alive || !KINDS[u.type] || (env.hide && env.hide(u))) continue;      // env.hide: fog of war, set by the game
    const T = TYPES[u.type], tm = team(u.side);
    if (T.structure) { if (inView(env, u.x, u.y)) list.push({ u, m: null, o: { x: u.x, y: u.y, f: 0, t: env.t, px: env.px, team: tm, seed: u.id, hurt: 1 - u.hp / (T.models * T.hpPer) } }); continue; }
    const up = T.air ? height(u, env) : 0;
    const deploy = T.lands ? up : T.bomb ? (u.ammo ? 1 : 0) : u.type !== 'siege' ? 0 : u.mode === 'deployed' ? 1 : u.mode === 'deploying' ? 1 - u.modeTicks / (T.deploy * TICK_HZ) : u.mode === 'undeploying' ? u.modeTicks / (T.undeploy * TICK_HZ) : 0;
    const still = T.speed / TICK_HZ * 0.2;      // nudging about in formation is not walking: only a real stride counts
    u.models.forEach((m, mi) => {
      if (!m.alive) return;
      const q = place(u, m, mi, env);
      if (!inView(env, q.x, q.y)) return;
      const o = { x: q.x, y: q.y, f: q.f, t: env.t, px: env.px * BIG, team: tm, livery: 'steel', seed: u.id * 7 + mi, moving: q.moving == null ? Math.hypot(m.x - m.px, m.y - m.py) > still : q.moving, hurt: 1 - m.hp / T.hpPer, deploy };
      if (T.air) o.up = up;
      if (m.h != null) o.aim = m.f;      // a siege turret points where the rules aim it, whatever the hull does
      if (u.firing && m.tu >= 0) {
        const tu = battle.units[m.tu], t2 = tu && tu.models[m.tm];
        if (t2 && t2.alive) { const b = place(tu, t2, m.tm, env); o.firing = true; o.aim = Math.atan2(b.y - q.y, b.x - q.x); o.tx = b.x; o.ty = b.y; }
      }
      list.push({ u, m, o, air: !!T.air && up > 0.3 });
    });
  }
}

// Every shadow, then every body, then the shields.
export function bodies(ctx, battle, env) {
  gather(battle, env);
  // a soft pool of the side's colour under each of your battalions, in place of a ring round it
  for (const u of battle.units) {
    const T = TYPES[u.type];
    if (!u.alive || !T || T.creature || T.structure || !inView(env, u.x, u.y) || (env.hide && env.hide(u))) continue;
    let ax = 0, ay = 0, n = 0; for (const m of u.models) if (m.alive) { const q = env.at(m); ax += q.x; ay += q.y; n++; }
    if (!n) continue;
    const x = ax / n, y = ay / n, R = T.radius + 2.5, gr = ctx.createRadialGradient(x, y, R * 0.2, x, y, R), c = u.side === 0 ? '88,196,246' : '255,122,77';
    gr.addColorStop(0, `rgba(${c},.2)`); gr.addColorStop(0.7, `rgba(${c},.1)`); gr.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  }
  // everything on the ground first; then whatever is flying, whose shadows fall across the ones below
  for (const air of [false, true]) {
    for (const { u, m, o, air: a } of list) { if (!a !== !air) continue; if (m) grown(ctx, o, () => drawShadow(ctx, u.type, o)); else drawShadow(ctx, u.type, o); }
    for (const { u, m, o, air: a } of list) { if (!a !== !air) continue; if (m) grown(ctx, o, () => drawBody(ctx, u.type, o)); else drawBody(ctx, u.type, o); }
  }
  for (const { u, m, o } of list) {
    const T = TYPES[u.type];
    if (!m || !T.shield || T.creature) continue;
    const per = maxShield(battle, u) / T.models, level = Math.min(1, m.shield / per), hit = Math.max(0, 1 - (battle.tick - m.lastHit) / (0.5 * TICK_HZ));
    if (level < 0.02 && u.type !== 'line') continue;
    grown(ctx, o, () => drawShield(ctx, u.type, { x: o.x, y: o.y, f: o.aim == null ? o.f : o.aim, px: o.px, t: o.t, team: o.team, seed: o.seed, level, hit, wall: u.type === 'line' }));
  }
}

const guns = (kind, o) => muzzles(kind, o).map(z => ({ ...z, x: o.x + (z.x - o.x) * BIG, y: o.y + (z.y - o.y) * BIG }));      // gun ends, on the enlarged body
// Shots, from the muzzle of whoever is firing to whoever they picked. Call after bodies().
export function fire(ctx, battle, env) {
  for (const { u, o } of list) {
    if (!o.firing) continue;
    const kind = u.type;
    if (kind === 'line' || kind === 'flanker' || kind === 'skiff' || kind === 'sentinel') {
      for (const z of guns(kind, o)) {
        const D = Math.hypot(o.tx - z.x, o.ty - z.y); drawTracer(ctx, z.x, z.y, z.x + Math.cos(z.a) * D, z.y + Math.sin(z.a) * D, { c: z.c, team: o.team });
        if (kind === 'sentinel') {      // flak: each round bursts in a small dark puff about the target
          const n = Math.floor(z.c), k = frac(z.c);
          if (k < 0.6) drawBlast(ctx, o.tx + (hash(n, o.seed, 1) - 0.5) * 2.4, o.ty + (hash(n, o.seed, 2) - 0.5) * 2.4, k / 0.6, { r: 1.5, seed: n });
        }
      }
    } else if (kind === 'siege') {
      const z = guns(kind, o)[0], k = frac(z.c);
      if (k < 0.45) drawShell(ctx, z.x, z.y, o.tx, o.ty, k / 0.45); else if (k < 0.9) drawBlast(ctx, o.tx, o.ty, (k - 0.45) / 0.45, { seed: Math.floor(z.c) + o.seed });
    } else if (kind === 'tender' || kind === 'drake') {
      const z = guns(kind, o)[0], k = frac(z.c);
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
  else if (e.bio ?? e.side === 1) drawHit(ctx, e.x, e.y, k, { kind: 'gore', team: 'orange', seed: Math.floor(e.t), size: 1.3 });
  else drawBlast(ctx, e.x, e.y, k, { r: 3.2, seed: Math.floor(e.t) });
}
