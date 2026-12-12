// Battle simulation. Pure logic: no drawing, no input, no timers, no Math.random.
// Runs identically in the browser and in Node (tests, future server).
//
// Rules that keep the door open for multiplayer:
//  - fixed tick; the only way to change the battle is step(state, orders)
//  - every order carries the side that issued it; the computer opponent uses the same path
//  - sides are a list; nothing here knows which side is "the player"
//
// Two levels:
//  - a BATTALION ("unit") is what gets orders. It has an anchor position, a facing,
//    and for siege mechs a set-up state.
//  - its MODELS are the individual mechs. Each walks to its place in the formation,
//    steps around other mechs, picks its own target, and has its own shield and armour.
//    Where a mech stands decides what it can reach and which of them gets hit first.

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
export const MAP = { w: 100, h: 170 };
export const ORDER_COOLDOWN = 1.5;      // seconds a battalion needs between orders
export const SHIELD_DELAY = 5;          // seconds without damage before a mech's shield recharges
export const SHIELD_REGEN = 0.1;        // fraction of max shield per second
export const TIME_CAP = 8 * 60;         // seconds; stronger side wins if it gets this far
export const HIGH_GROUND_RANGE = 1.2;   // range multiplier when standing on a ridge
export const CHAIN_REACH = 1.6;         // after a kill, attackers go for the next enemy within this × their range
export const HIGH_GROUND_COVER = 0.8;   // direct damage taken on a ridge from below
export const ENGAGE = 0.8;              // battalions close to this × range before stopping to fire
export const CATCH_UP = 1.4;            // mechs may move this × battalion speed to regain their place

const DEG = Math.PI / 180;

// flank multipliers: [front, side, rear]. `form` = each mech's place, x forward, y to the right.
export const TYPES = {
  line: {
    name: 'Line mechs', models: 6, hpPer: 100, shield: 300, speed: 6, turn: 120 * DEG,
    range: 18, minRange: 0, dps: 6, arc: 50 * DEG, radius: 6, modelR: 1.5,
    frontArmor: 0.5, flank: [1, 1.25, 1.5], indirect: false,
    form: [[1.9, -3.5], [1.9, 0], [1.9, 3.5], [-2.1, -3.5], [-2.1, 0], [-2.1, 3.5]],
  },
  siege: {
    name: 'Siege mechs', models: 3, hpPer: 110, shield: 120, speed: 4, turn: 60 * DEG,
    range: 48, minRange: 20, dps: 15, arc: 30 * DEG, radius: 6, modelR: 1.8,
    frontArmor: 1, flank: [1, 1, 1], indirect: true, deploy: 3, undeploy: 2.5,
    form: [[0, -3.9], [0, 0], [0, 3.9]],
  },
  flanker: {
    name: 'Flankers', models: 4, hpPer: 70, shield: 120, speed: 14, turn: 240 * DEG,
    range: 14, minRange: 0, dps: 8, arc: 60 * DEG, radius: 5, modelR: 1.4,
    frontArmor: 1, flank: [1, 1.5, 2.5], indirect: false, vsSiege: 1.5,
    form: [[2.8, 0], [-0.2, -2.7], [-0.2, 2.7], [-3.1, 0]],
  },
};

export function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// Seeded random (mulberry32). State lives in the battle so replays match.
export function rand(state) {
  let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const DEFAULT_ARMY = [
  { type: 'line', x: 35, y: 128 }, { type: 'line', x: 65, y: 128 },
  { type: 'siege', x: 38, y: 146 }, { type: 'siege', x: 62, y: 146 },
  { type: 'flanker', x: 12, y: 138 }, { type: 'flanker', x: 88, y: 138 },
];

function slotPos(u, slot) {
  const c = Math.cos(u.facing), s = Math.sin(u.facing);
  return { x: u.x + slot[0] * c - slot[1] * s, y: u.y + slot[0] * s + slot[1] * c };
}

export function makeUnit(id, side, type, x, y, facing) {
  const T = TYPES[type];
  const u = {
    id, side, type, x, y, facing, px: x, py: y, pf: facing,
    hp: T.models * T.hpPer, shield: T.shield, lastHitTick: -9999, alive: true,
    order: null, pending: null, orderReadyTick: 0,
    mode: type === 'siege' ? 'deployed' : 'mobile', modeTicks: 0,
    moving: false, wasMoving: false, target: -1, focus: -1, aimed: false, firing: false, hitSide: null,
    models: [],
  };
  for (let i = 0; i < T.models; i++) {
    const p = slotPos(u, T.form[i]);
    u.models.push({ x: p.x, y: p.y, px: p.x, py: p.y, hp: T.hpPer, shield: T.shield / T.models, lastHit: -9999, alive: true, tu: -1, tm: -1 });
  }
  return u;
}

export function createBattle({ seed = 1, armies } = {}) {
  const state = {
    tick: 0, rng: seed | 0, winner: null, events: [], orderLog: [],
    sides: [{ id: 0 }, { id: 1 }],
    ridges: [{ x: 27, y: 72, r: 12 }, { x: 73, y: 98, r: 12 }],
    units: [],
  };
  const bottom = (armies && armies[0]) || DEFAULT_ARMY;
  // Side 1 defaults to side 0's army rotated half a turn about the map centre.
  const top = (armies && armies[1]) || bottom.map(u => ({ type: u.type, x: MAP.w - u.x, y: MAP.h - u.y }));
  for (const u of bottom) state.units.push(makeUnit(state.units.length, 0, u.type, u.x, u.y, -Math.PI / 2));
  for (const u of top) state.units.push(makeUnit(state.units.length, 1, u.type, u.x, u.y, Math.PI / 2));
  return state;
}

export function aliveModels(u) { let n = 0; for (const m of u.models) if (m.alive) n++; return n; }
export function onRidge(state, p) { return state.ridges.some(r => Math.hypot(p.x - r.x, p.y - r.y) <= r.r); }
export function rangeOf(state, u) { return TYPES[u.type].range * (onRidge(state, u) ? HIGH_GROUND_RANGE : 1); }
export function strength(state, side) {
  let s = 0;
  for (const u of state.units) if (u.alive && u.side === side) s += (u.hp + u.shield) / (TYPES[u.type].models * TYPES[u.type].hpPer + TYPES[u.type].shield);
  return s;
}

// Which part of a target facing `facing` at `tp` is turned toward `ap`: 0 front, 1 side, 2 rear.
export function hitSide(ap, tp, facing) {
  const rel = Math.abs(angDiff(Math.atan2(ap.y - tp.y, ap.x - tp.x), facing));
  return rel < 60 * DEG ? 0 : rel < 120 * DEG ? 1 : 2;
}

function validOrder(state, o) {
  if (!o || state.winner !== null) return false;
  const u = state.units[o.unit];
  if (!u || !u.alive || u.side !== o.side) return false;
  // 'move' = march: go there and do not stop to fight. 'advance' = go there, but stop and fight anything that comes into range.
  if (o.kind === 'move' || o.kind === 'advance') return Number.isFinite(o.x) && Number.isFinite(o.y);
  if (o.kind === 'stop') return true;       // halt here; siege mechs set up on the spot
  if (o.kind === 'attack') { const t = state.units[o.target]; return !!t && t.alive && t.side !== u.side; }
  return false;
}

function clampTo(p, r) {
  p.x = Math.min(MAP.w - r, Math.max(r, p.x));
  p.y = Math.min(MAP.h - r, Math.max(r, p.y));
}

// Battalion-level "can I engage that battalion", measured anchor to anchor.
// `old` = judge by where the target stood at the start of this tick. Decisions
// use that, so the order units are processed in gives nobody an advantage.
function canTarget(state, u, t, old = false) {
  if (!t || !t.alive || t.side === u.side) return false;
  const d = old ? Math.hypot(u.x - t.px, u.y - t.py) : dist(u, t);
  return d <= rangeOf(state, u) && d >= TYPES[u.type].minRange;
}

function turnToward(u, ang) {
  const T = TYPES[u.type];
  const diff = angDiff(ang, u.facing);
  const max = T.turn * DT;
  u.facing = Math.abs(diff) <= max ? ang : u.facing + Math.sign(diff) * max;
  return Math.abs(angDiff(ang, u.facing));
}

function activateOrder(state, u) {
  const o = u.pending;
  u.pending = null;
  u.orderReadyTick = state.tick + Math.round(ORDER_COOLDOWN * TICK_HZ);
  if (o.kind === 'stop') { u.order = null; u.focus = -1; return; }
  if (o.kind === 'attack') {
    const t = state.units[o.target];
    if (!t || !t.alive) return;
    u.focus = t.id;
    if (u.type === 'siege') {
      // Siege mechs do not chase. Either the target is already coverable, or
      // they relocate to a firing position and set up again.
      if (u.mode === 'deployed' && canTarget(state, u, t)) { u.order = null; return; }
      const d = dist(u, t) || 1;
      const want = rangeOf(state, u) * 0.8;
      u.order = { kind: 'move', x: t.x + (u.x - t.x) / d * want, y: t.y + (u.y - t.y) / d * want };
      return;
    }
    u.order = { kind: 'attack', target: t.id };
    return;
  }
  u.focus = -1;
  u.order = { kind: o.kind, x: o.x, y: o.y };
}

// Moves the battalion's anchor, runs the siege set-up states, and chooses which
// enemy battalion to engage. The individual mechs act afterwards.
function behave(state, u) {
  const T = TYPES[u.type];
  u.moving = false;
  u.aimed = false;

  if (u.type === 'siege') {
    if (u.mode === 'deploying') { if (--u.modeTicks <= 0) u.mode = 'deployed'; return; }
    if (u.mode === 'undeploying') { if (--u.modeTicks <= 0) u.mode = 'mobile'; return; }
  }

  let dest = null;
  if (u.order) {
    if (u.order.kind === 'move') dest = u.order;
    else if (u.order.kind === 'advance') {
      const contact = state.units.some(e => canTarget(state, u, e, true));
      if (u.type === 'siege') {
        // Siege mechs set up as soon as something is in reach, and stay there.
        if (contact) u.order = null; else dest = u.order;
      } else if (!contact) dest = u.order;       // otherwise stand and fight, then carry on
    } else {
      let t = state.units[u.order.target];
      if (!t || !t.alive) {
        // Target destroyed: carry on to the nearest enemy close by, if there is one.
        t = null;
        let best = rangeOf(state, u) * CHAIN_REACH;
        for (const e of state.units) {
          if (!e.alive || e.side === u.side) continue;
          const d = Math.hypot(u.x - e.px, u.y - e.py);
          if (d < best) { best = d; t = e; }
        }
        if (t) { u.order = { kind: 'attack', target: t.id }; u.focus = t.id; } else { u.order = null; u.focus = -1; }
      }
      if (t && Math.hypot(u.x - t.px, u.y - t.py) > rangeOf(state, u) * ENGAGE) dest = { x: t.px, y: t.py };
    }
  }

  if (dest) {
    if (u.type === 'siege' && u.mode === 'deployed') {
      u.mode = 'undeploying'; u.modeTicks = Math.round(T.undeploy * TICK_HZ); u.target = -1;
      return;
    }
    const dx = dest.x - u.x, dy = dest.y - u.y, d = Math.hypot(dx, dy);
    if (d < 0.6) { if (u.order.kind !== 'attack') u.order = null; return; }
    u.moving = true;
    u.target = -1;
    // Walk around friendly battalions that are standing still, instead of through them.
    let mx = dx / d, my = dy / d;
    for (const o of state.units) {
      if (o === u || !o.alive || o.side !== u.side || o.wasMoving) continue;
      const R = T.radius + TYPES[o.type].radius + 3.5;
      const vx = o.px - u.x, vy = o.py - u.y, vd = Math.hypot(vx, vy);
      if (vd >= R || vx * dx + vy * dy <= 0) continue;                  // not close, or already behind us
      if (Math.hypot(dest.x - o.px, dest.y - o.py) < R) continue;       // we are heading for that very spot
      const k = 1 + 4 * (R - vd) / R;
      if (dx * vy - dy * vx >= 0) { mx += dy / d * k; my -= dx / d * k; } else { mx -= dy / d * k; my += dx / d * k; }
    }
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    const off = turnToward(u, Math.atan2(my, mx));
    if (off < 35 * DEG) {               // has to face roughly the right way before it walks
      const stepLen = Math.min(T.speed * DT, d);
      u.x += mx * stepLen; u.y += my * stepLen;
      clampTo(u, T.radius);
    }
    return;
  }

  if (u.type === 'siege' && u.mode === 'mobile') {
    u.mode = 'deploying'; u.modeTicks = Math.round(T.deploy * TICK_HZ);
    return;
  }

  // Stationary: pick a battalion to engage and turn to face it.
  let t = state.units[u.focus];
  if (!canTarget(state, u, t, true)) {
    if (t && !t.alive) u.focus = -1;
    t = state.units[u.target];
    if (!canTarget(state, u, t, true)) {
      t = null;
      let best = Infinity;
      for (const e of state.units) {
        if (!canTarget(state, u, e, true)) continue;
        const d = Math.hypot(u.x - e.px, u.y - e.py);
        if (d < best) { best = d; t = e; }
      }
    }
  }
  u.target = t ? t.id : -1;
  if (t) u.aimed = turnToward(u, Math.atan2(t.py - u.y, t.px - u.x)) <= T.arc;
}

// Keeps battalion anchors from stacking. Enemies always block each other (that is
// what lets line mechs screen the guns). Friends only spread out once both have
// stopped, so a moving battalion can pass through a friendly one; their mechs
// weave past each other instead.
function separateAnchors(state) {
  const us = state.units;
  const push = us.map(() => [0, 0]);
  for (let i = 0; i < us.length; i++) {
    const a = us[i]; if (!a.alive) continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]; if (!b.alive) continue;
      if (a.side === b.side && (a.moving || b.moving)) continue;
      const min = TYPES[a.type].radius + TYPES[b.type].radius;
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const over = min - d;
      const aFixed = a.type === 'siege' && a.mode !== 'mobile';
      const bFixed = b.type === 'siege' && b.mode !== 'mobile';
      const wa = aFixed ? 0 : bFixed ? 1 : 0.5, wb = bFixed ? 0 : aFixed ? 1 : 0.5;
      push[i][0] -= dx / d * over * wa; push[i][1] -= dy / d * over * wa;
      push[j][0] += dx / d * over * wb; push[j][1] += dy / d * over * wb;
    }
  }
  for (let i = 0; i < us.length; i++) {
    if (!us[i].alive || (!push[i][0] && !push[i][1])) continue;
    us[i].x += push[i][0]; us[i].y += push[i][1];
    clampTo(us[i], TYPES[us[i].type].radius);
  }
}

// Every mech walks toward its place in the formation, then mechs from different
// battalions that overlap push each other aside. Worked out from one snapshot so
// the result does not depend on storage order.
// (All-pairs is fine for a few dozen mechs. A swarm of hundreds will need a grid.)
function moveModels(state) {
  const list = [];
  for (const u of state.units) {
    if (!u.alive) continue;
    const T = TYPES[u.type];
    const fixed = u.type === 'siege' && u.mode !== 'mobile';
    let k = 0;
    for (const m of u.models) {
      if (!m.alive) continue;
      const want = slotPos(u, T.form[k++]);
      const dx = want.x - m.x, dy = want.y - m.y, d = Math.hypot(dx, dy);
      if (d > 1e-9) {
        const stepLen = Math.min(T.speed * CATCH_UP * DT, d);
        m.x += dx / d * stepLen; m.y += dy / d * stepLen;
      }
      list.push({ m, u, r: T.modelR, fixed, px: 0, py: 0 });
    }
  }
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (a.u === b.u) continue;
      const min = a.r + b.r;
      let dx = b.m.x - a.m.x, dy = b.m.y - a.m.y;
      if (dx >= min || dx <= -min || dy >= min || dy <= -min) continue;
      let d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const over = min - d;
      const wa = a.fixed ? 0 : b.fixed ? 1 : 0.5, wb = b.fixed ? 0 : a.fixed ? 1 : 0.5;
      a.px -= dx / d * over * wa; a.py -= dy / d * over * wa;
      b.px += dx / d * over * wb; b.py += dy / d * over * wb;
    }
  }
  for (const e of list) {
    if (e.px || e.py) { e.m.x += e.px; e.m.y += e.py; }
    clampTo(e.m, e.r);
  }
}

// Damage per second one mech of battalion `u` standing at `m` does to a mech of
// battalion `t` standing at `tm`, and which side of the target it is hitting.
export function modelDamage(state, u, m, t, tm) {
  const T = TYPES[u.type], TT = TYPES[t.type];
  const side = hitSide(m, tm, t.facing);
  let dmg = T.dps * T.flank[side];
  if (!T.indirect && side === 0) dmg *= TT.frontArmor;
  if (T.vsSiege && t.type === 'siege') dmg *= T.vsSiege;
  if (!T.indirect && onRidge(state, tm) && !onRidge(state, m)) dmg *= HIGH_GROUND_COVER;
  return { dmg, side };
}

// Each mech of a stationary, aimed battalion picks the nearest enemy mech it can
// reach: first within the battalion it was told to engage, otherwise anyone.
function pickTargets(state, u, hits) {
  const T = TYPES[u.type];
  u.firing = false;
  const ready = !u.moving && u.aimed && u.target >= 0 && (u.type !== 'siege' || u.mode === 'deployed');
  const main = ready ? state.units[u.target] : null;
  for (const m of u.models) {
    if (!m.alive) continue;
    m.tu = -1; m.tm = -1;
    if (!main || !main.alive) continue;
    const reach = T.range * (onRidge(state, m) ? HIGH_GROUND_RANGE : 1);
    let best = Infinity, bu = null, bm = -1;
    const scan = t => {
      for (let k = 0; k < t.models.length; k++) {
        const tm = t.models[k];
        if (!tm.alive) continue;
        const d = Math.hypot(tm.x - m.x, tm.y - m.y);
        if (d <= reach && d >= T.minRange && d < best) { best = d; bu = t; bm = k; }
      }
    };
    scan(main);
    if (!bu) for (const t of state.units) if (t.alive && t.side !== u.side && t !== main) scan(t);
    if (!bu) continue;
    m.tu = bu.id; m.tm = bm;
    u.firing = true;
    const { dmg, side } = modelDamage(state, u, m, bu, bu.models[bm]);
    hits.push([bu, bu.models[bm], dmg * DT, side]);
  }
}

function refresh(u) {
  let hp = 0, sh = 0;
  for (const m of u.models) if (m.alive) { hp += m.hp; sh += m.shield; }
  u.hp = hp; u.shield = sh;
}

export function step(state, orders = []) {
  if (state.winner !== null) return state;
  state.events = [];
  for (const o of orders) {
    if (!validOrder(state, o)) continue;
    state.units[o.unit].pending = o;
    state.orderLog.push({ tick: state.tick, ...o });
  }
  state.tick++;

  for (const u of state.units) {
    if (!u.alive) continue;
    u.px = u.x; u.py = u.y; u.pf = u.facing; u.hitSide = null; u.wasMoving = u.moving;
    for (const m of u.models) if (m.alive) { m.px = m.x; m.py = m.y; }
  }
  for (const u of state.units) if (u.alive && u.pending && state.tick >= u.orderReadyTick) activateOrder(state, u);
  for (const u of state.units) if (u.alive) behave(state, u);
  separateAnchors(state);
  moveModels(state);

  // All fire resolves at once, so nobody gains from being earlier in the list.
  const hits = [];
  for (const u of state.units) if (u.alive) pickTargets(state, u, hits);
  for (const [t, tm, dmg, side] of hits) {
    const absorbed = Math.min(tm.shield, dmg);
    tm.shield -= absorbed;
    tm.hp -= dmg - absorbed;
    tm.lastHit = state.tick;
    t.lastHitTick = state.tick;
    if (side > 0 && (t.hitSide === null || side > t.hitSide)) t.hitSide = side;
  }
  for (const u of state.units) {
    if (!u.alive) continue;
    const T = TYPES[u.type], per = T.shield / T.models;
    for (const m of u.models) {
      if (!m.alive) continue;
      if (m.hp <= 0) {
        m.alive = false; m.hp = 0; m.shield = 0;
        state.events.push({ type: 'down', x: m.x, y: m.y, side: u.side, unitType: u.type });
      } else if (state.tick - m.lastHit > SHIELD_DELAY * TICK_HZ && m.shield < per) {
        m.shield = Math.min(per, m.shield + per * SHIELD_REGEN * DT);
      }
    }
    refresh(u);
    if (aliveModels(u) === 0) {
      u.alive = false; u.firing = false;
      state.events.push({ type: 'destroyed', unit: u.id, side: u.side, unitType: u.type });
    }
  }

  const left = state.sides.map(s => state.units.some(u => u.alive && u.side === s.id));
  const standing = left.filter(Boolean).length;
  if (standing === 0) state.winner = -1;                       // draw
  else if (standing === 1) state.winner = left.indexOf(true);
  else if (state.tick >= TIME_CAP * TICK_HZ) {
    const s = state.sides.map(sd => strength(state, sd.id));
    const top = Math.max(...s);
    state.winner = s.filter(v => v === top).length > 1 ? -1 : s.indexOf(top);
  }
  if (state.winner !== null) state.events.push({ type: 'over', winner: state.winner });
  return state;
}

// Compact fingerprint used by tests to prove two runs were identical.
export function fingerprint(state) {
  return state.tick + '|' + state.units.map(u =>
    [u.alive ? 1 : 0, u.x.toFixed(4), u.y.toFixed(4), u.hp.toFixed(3), u.shield.toFixed(3),
      u.models.map(m => (m.alive ? m.x.toFixed(3) + ':' + m.y.toFixed(3) + ':' + m.hp.toFixed(2) : 'x')).join('/')].join(',')).join(';');
}
