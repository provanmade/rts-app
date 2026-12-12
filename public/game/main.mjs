// Screen, touch input and drawing for the battle prototype. All game rules live
// in sim.mjs; this file only turns taps into orders and state into pictures.
import { createNestBattle, step, TYPES, TICK_HZ, DT, MAP, aliveModels, rangeOf, strength, angDiff } from './sim.mjs';
import { createSwarm } from './swarm.mjs';

const BUILD = 'nest test 4';
const HOLD_MS = 450;                 // hold this long on the ground for a march order
const HUMAN = 0, FOE = 1;
const COLORS = ['#58c4f6', '#ff7a4d'];
const INFO = {
  line: 'Tough, with a shield wall at the front. Short range. Weak when hit from the side or behind.',
  siege: 'Very long range, but must be set up to fire and cannot hit anything close. Moving means packing up first.',
  flanker: 'Fast and light. Deadly against siege mechs and from behind. Loses a head-on fight.',
  grazer: 'Small, fast and many. They run in and bite, even on the move. Weak one by one; dangerous once they get around you.',
  hauler: 'Huge and slow, with thick armour at the front. They crush whatever they reach.',
  tender: 'Stand back and spit from a distance, outranging everything of yours except siege mechs. Fragile up close.',
  nest: 'Keeps producing creatures. Destroy it to win. It cannot fight back.',
};
const GLYPH = {
  line: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6"><rect x="-11" y="-9" width="6" height="6"/><rect x="-3" y="-9" width="6" height="6"/><rect x="5" y="-9" width="6" height="6"/><rect x="-11" y="2" width="6" height="6"/><rect x="-3" y="2" width="6" height="6"/><rect x="5" y="2" width="6" height="6"/></g></svg>',
  siege: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6" stroke="#58c4f6" stroke-width="2"><rect x="-11" y="0" width="6" height="7"/><rect x="-3" y="0" width="6" height="7"/><rect x="5" y="0" width="6" height="7"/><path d="M-8 0V-10M0 0V-10M8 0V-10"/></g></svg>',
  flanker: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6"><path d="M0 -12l4 7h-8z"/><path d="M-7 -3l4 7h-8z"/><path d="M7 -3l4 7h-8z"/><path d="M0 5l4 7h-8z"/></g></svg>',
};

const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const stage = $('stage');

let battle, ai, phase = 'intro', paused = false;
let sel = [], inspected = null, drag = null, press = null, march = false, lastTap = { id: -1, t: 0 };
let outbox = [], effects = [], wrecks = [], lastAlert = {}, kills = 0;
let view = { sc: 1, ox: 0, oy: 0, dpr: 1 };
let acc = 0, last = performance.now(), alpha = 1, frameNo = 0;

// ---------- layout ----------
function resize() {
  const r = stage.getBoundingClientRect();
  view.dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(r.width * view.dpr);
  canvas.height = Math.round(r.height * view.dpr);
  const pad = 6;
  view.sc = Math.min((r.width - pad * 2) / MAP.w, (r.height - pad * 2) / MAP.h);
  view.ox = (r.width - MAP.w * view.sc) / 2;
  view.oy = (r.height - MAP.h * view.sc) / 2;
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
new ResizeObserver(resize).observe(stage);

function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left - view.ox) / view.sc, y: (e.clientY - r.top - view.oy) / view.sc };
}

// ---------- game flow ----------
function newBattle() {
  if (updateReady) { location.reload(); return; }      // a newer version arrived during the last battle
  battle = createNestBattle({ seed: (Date.now() & 0x7fffffff) || 1 });
  ai = createSwarm(FOE);
  kills = 0;
  sel = []; inspected = drag = press = null; march = false; outbox = []; effects = []; wrecks = []; lastAlert = {};
  paused = false; acc = 0; alpha = 1;
  phase = 'playing';
  $('overlay').classList.add('off');
  $('pause').textContent = 'Pause';
  $('pausedTag').style.display = 'none';
  updateTop(); updateBottom();
}

const nestOf = () => battle.units.find(u => TYPES[u.type].core);

function showIntro() {
  $('card').innerHTML = `
    <h1>Take the nest</h1>
    <p>You are blue, at the bottom. The orange nest at the top keeps producing creatures and sends them at you in waves. <b>Destroy the nest to win.</b> You lose if every battalion falls, or if the nest still stands after 12 minutes.</p>
    <ul>
      <li>${GLYPH.line}<span><b>Line mechs.</b> ${INFO.line}</span></li>
      <li>${GLYPH.siege}<span><b>Siege mechs.</b> ${INFO.siege} Their shells also hit everything near where they land.</span></li>
      <li>${GLYPH.flanker}<span><b>Flankers.</b> ${INFO.flanker}</span></li>
    </ul>
    <p><b>Creatures.</b> Small dots are grazers: many, fast, they bite. Big discs are haulers: slow and armoured. Diamonds are tenders: they spit from a distance. Tap any of them to read about it.</p>
    <p><b>To command:</b> tap your battalions, then tap the ground, an enemy or the nest. Mechs cannot fire while moving, and lost mechs do not come back.</p>
    <button id="go">Start</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('go').onclick = newBattle;
}

function showResult() {
  const w = battle.winner;
  const title = w === HUMAN ? 'Victory' : w === FOE ? 'Defeat' : 'Draw';
  const mine = battle.units.filter(u => u.side === HUMAN);
  const kept = mine.filter(u => u.alive).length;
  const nest = nestOf(), nestPct = Math.round(100 * nest.hp / TYPES[nest.type].hpPer);
  const why = w === HUMAN ? 'The nest is destroyed.' : kept === 0 ? 'Every battalion was lost.' : 'Time ran out with the nest still standing.';
  $('card').innerHTML = `
    <h1>${title}</h1>
    <p>${why} The battle lasted ${clock(battle.tick)}.</p>
    <p>You kept <b>${kept} of ${mine.length}</b> battalions and killed <b>${kills}</b> creatures.${w === HUMAN ? '' : ` The nest had <b>${nestPct}%</b> of its strength left.`}</p>
    <button id="go">Play again</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('go').onclick = newBattle;
}

function clock(tick) {
  const s = Math.floor(tick / TICK_HZ);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

function updateTop() {
  const total = n => battle.units.filter(u => u.side === n).length || 1;
  $('barYou').firstElementChild.style.width = (100 * strength(battle, HUMAN) / total(HUMAN)) + '%';
  const nest = nestOf();
  $('barFoe').firstElementChild.style.width = (100 * nest.hp / TYPES[nest.type].hpPer) + '%';
  const leftTicks = Math.max(0, battle.timeCap * TICK_HZ - battle.tick);
  $('clock').textContent = clock(leftTicks) + ' left';
  $('clock').style.color = leftTicks < 120 * TICK_HZ ? '#ff9a7a' : '';
}

function liveSel() { sel = sel.filter(id => battle.units[id].alive); return sel; }

function updateBottom() {
  const b = $('bottom');
  if (!battle) { b.innerHTML = ''; return; }
  const ids = liveSel();
  if (!ids.length) {
    const u = battle.units[inspected];
    if (u && u.alive) {
      const T = TYPES[u.type];
      b.innerHTML = T.structure
        ? `<b>The nest</b> · ${Math.round(100 * u.hp / T.hpPer)}% left<div class="info">${INFO[u.type]}</div>`
        : `<b>${T.name}</b> · ${aliveModels(u)} of ${T.models} left<div class="info">${INFO[u.type]}</div>`;
    } else {
      b.innerHTML = '<b>Your move.</b> Tap your blue battalions to select them.<div class="info">Tap several, or drag a box around them, to move them together. Double-tap one to pick all of its kind.</div>';
    }
    return;
  }
  let head, info;
  if (ids.length === 1) {
    const u = battle.units[ids[0]], T = TYPES[u.type];
    head = `<b>${T.name}</b> · ${aliveModels(u)} of ${T.models} left`;
    info = INFO[u.type];
  } else {
    const kinds = {};
    for (const id of ids) kinds[battle.units[id].type] = (kinds[battle.units[id].type] || 0) + 1;
    head = `<b>${ids.length} battalions selected</b>`;
    info = Object.entries(kinds).map(([t, n]) => `${n} × ${TYPES[t].name.toLowerCase()}`).join(', ') + '. Tap one again to drop it.';
  }
  const go = paused ? 'Paused: resume to give orders.' : 'Now tap the ground, or tap an enemy to attack it.';
  b.innerHTML = `${head} <span class="go">${go}</span>
    <div class="modes">
      <button id="mAdv" class="${march ? '' : 'on'}"><b>Advance</b><small>fight on the way</small></button>
      <button id="mMar" class="${march ? 'on' : ''}"><b>March</b><small>don't stop to fight</small></button>
      <button id="mStop" class="stop"><b>Stop</b><small>${ids.every(id => battle.units[id].type === 'siege') ? 'set up' : 'stay here'}</small></button>
      <button id="mNone" class="none"><b>Deselect</b><small>no order</small></button>
    </div>
    <div class="info">${info}</div>`;
  $('mAdv').onclick = () => { march = false; updateBottom(); };
  $('mMar').onclick = () => { march = true; updateBottom(); };
  $('mNone').onclick = () => { sel = []; march = false; updateBottom(); };
  $('mStop').onclick = () => {
    if (paused) { toast('Paused. Resume to give orders.'); return; }
    for (const id of liveSel()) {
      outbox.push({ side: HUMAN, unit: id, kind: 'stop' });
      effects.push({ kind: 'march', x: battle.units[id].x, y: battle.units[id].y, t: performance.now() });
    }
    sel = []; march = false; updateBottom();
  };
}

$('pause').onclick = () => {
  if (phase !== 'playing') return;
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('pausedTag').style.display = paused ? 'block' : 'none';
  drag = press = null;
  updateBottom();
};

// ---------- input ----------
// Distance from a tap to the nearest living member of a battalion (or to the nest's edge).
function tapDistance(u, w) {
  let d = Infinity;
  for (const m of u.models) if (m.alive) d = Math.min(d, Math.hypot(m.x - w.x, m.y - w.y));
  return TYPES[u.type].structure ? Math.max(0, d - TYPES[u.type].modelR) : d;
}
// Your own battalions are picked by their circle, no wider: the swarm gets in
// among them, and a generous reach kept selecting mechs when an attack was meant.
// Enemies get a finger-sized reach around each creature.
function pickAt(w, side) {
  let best = null, bd = Infinity;
  for (const u of battle.units) {
    if (!u.alive || u.side !== side) continue;
    const d = side === HUMAN ? Math.hypot(u.x - w.x, u.y - w.y) : tapDistance(u, w);
    const reach = side === HUMAN ? Math.max(TYPES[u.type].radius + 1.2, 20 / view.sc) : Math.max(3, 30 / view.sc);
    if (d <= reach && d < bd) { bd = d; best = u; }
  }
  return best && { u: best, d: bd };
}
const pick = (w, side) => { const p = pickAt(w, side); return p ? p.u : null; };

function issue(w, forceMarch = false) {
  const ids = liveSel();
  if (!ids.length) return;
  if (paused) { toast('Paused. Resume to give orders.'); return; }
  const foe = pick(w, FOE);
  if (!foe && (w.x < -4 || w.y < -4 || w.x > MAP.w + 4 || w.y > MAP.h + 4)) { sel = []; updateBottom(); return; }
  if (foe) {
    for (const id of ids) outbox.push({ side: HUMAN, unit: id, kind: 'attack', target: foe.id });
    effects.push({ kind: 'atk', x: foe.x, y: foe.y, t: performance.now() });
  } else {
    // A group keeps its shape: everyone moves by the same amount (spread capped).
    const us = ids.map(id => battle.units[id]);
    const cx = us.reduce((n, u) => n + u.x, 0) / us.length, cy = us.reduce((n, u) => n + u.y, 0) / us.length;
    const far = Math.max(1, ...us.map(u => Math.hypot(u.x - cx, u.y - cy)));
    const k = Math.min(1, 20 / far);
    const kind = march || forceMarch ? 'move' : 'advance';
    for (const u of us) {
      const x = Math.max(0, Math.min(MAP.w, w.x + (u.x - cx) * k)), y = Math.max(0, Math.min(MAP.h, w.y + (u.y - cy) * k));
      outbox.push({ side: HUMAN, unit: u.id, kind, x, y });
      effects.push({ kind: kind === 'move' ? 'march' : 'go', x, y, t: performance.now() });
    }
  }
  sel = []; inspected = null; march = false;
  updateBottom();
}

canvas.addEventListener('pointerdown', e => {
  if (phase !== 'playing') return;
  e.preventDefault();
  const w = toWorld(e), now = performance.now();
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  let mine = pick(w, HUMAN);
  if (mine && liveSel().length) {
    // With battalions already selected, a tap that lands on or right beside a creature is an attack order, even inside one of your own circles.
    const foe = pickAt(w, FOE);
    if (foe && foe.d <= Math.max(2.5, 16 / view.sc)) mine = null;
  }
  if (mine) {
    inspected = null;
    const had = sel.includes(mine.id);
    if (lastTap.id === mine.id && now - lastTap.t < 380) {
      // double-tap: every battalion of this kind
      sel = battle.units.filter(u => u.alive && u.side === HUMAN && u.type === mine.type).map(u => u.id);
      lastTap = { id: -1, t: 0 };
      drag = { id: mine.id, sx: e.clientX, sy: e.clientY, w, moved: false, had: false };
    } else {
      if (!had) sel.push(mine.id);
      lastTap = { id: mine.id, t: now };
      drag = { id: mine.id, sx: e.clientX, sy: e.clientY, w, moved: false, had };
    }
    updateBottom();
    return;
  }
  // Empty ground: a tap is an order (or a look at an enemy), a drag draws a selection box.
  press = { sx: e.clientX, sy: e.clientY, w0: w, w, t: now, box: false, hasSel: liveSel().length > 0 };
});
canvas.addEventListener('pointermove', e => {
  if (drag) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 14) drag.moved = true;
    drag.w = toWorld(e);
  }
  if (press) {
    if (Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > 14) press.box = true;
    press.w = toWorld(e);
  }
});
function endPointer(e) {
  const up = e.type === 'pointerup';
  if (drag) {
    const d = drag; drag = null;
    if (d.moved && up) issue(toWorld(e));
    else if (!d.moved && d.had) { sel = sel.filter(id => id !== d.id); updateBottom(); }   // tap a selected one again to drop it
  }
  if (press) {
    const p = press; press = null;
    if (!up) return;
    const w = toWorld(e);
    if (p.box) {
      const x0 = Math.min(p.w0.x, w.x), x1 = Math.max(p.w0.x, w.x), y0 = Math.min(p.w0.y, w.y), y1 = Math.max(p.w0.y, w.y);
      sel = battle.units.filter(u => u.alive && u.side === HUMAN && u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1).map(u => u.id);
      inspected = null;
      updateBottom();
    } else if (p.hasSel) issue(w, performance.now() - p.t >= HOLD_MS);
    else { const foe = pick(w, FOE); inspected = foe ? foe.id : null; updateBottom(); }
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// ---------- simulation tick ----------
function tick() {
  const orders = outbox.splice(0).concat(ai(battle));
  step(battle, orders);
  const now = performance.now();
  for (const ev of battle.events) {
    if (ev.type === 'down') {
      effects.push({ kind: 'pop', x: ev.x, y: ev.y, t: now, side: ev.side });
      wrecks.push({ x: ev.x, y: ev.y, side: ev.side, type: ev.unitType });
      if (wrecks.length > 500) wrecks.shift();
      if (ev.side === FOE) kills++;
    } else if (ev.type === 'destroyed') {
      const u = battle.units[ev.unit];
      effects.push({ kind: 'boom', x: u.x, y: u.y, t: now, side: u.side });
      if (u.side === HUMAN) toast(`Your ${TYPES[u.type].name.toLowerCase()} were destroyed`);
      if (inspected === u.id) inspected = null;
      updateBottom();
    } else if (ev.type === 'over') {
      phase = 'over';
      setTimeout(showResult, 900);
    }
  }
  // Alerts stand in for the auto-pause: say when something needs attention.
  for (const u of battle.units) {
    if (!u.alive || u.side !== HUMAN) continue;
    const key = u.id, since = battle.tick - (lastAlert[key] ?? -9999);
    if (since < 8 * TICK_HZ) continue;
    if (u.hitSide >= 1) { lastAlert[key] = battle.tick; toast(`Your ${TYPES[u.type].name.toLowerCase()} are being hit from ${u.hitSide === 2 ? 'behind' : 'the side'}`); }
    else if (u.type === 'siege' && battle.tick - u.lastHitTick <= 1 && u.target < 0) { lastAlert[key] = battle.tick; toast('Your siege mechs are under attack and cannot fire back'); }
  }
  if (battle.tick % 5 === 0) updateTop();
  if (battle.tick % 10 === 0 && inspected != null && !sel.length) updateBottom();
}

// ---------- drawing ----------
function drawMech(type, mx, my, set) {
  if (type === 'grazer') { ctx.beginPath(); ctx.ellipse(mx, my, 1.15, 0.85, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (type === 'hauler') {
    ctx.beginPath(); ctx.arc(mx, my, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffd0bd'; ctx.beginPath(); ctx.arc(mx, my, 2.3, -1, 1); ctx.stroke();      // armoured front
  } else if (type === 'tender') { ctx.beginPath(); ctx.moveTo(mx + 1.7, my); ctx.lineTo(mx, my - 1.1); ctx.lineTo(mx - 1.3, my); ctx.lineTo(mx, my + 1.1); ctx.closePath(); ctx.fill(); }
  else if (type === 'line') ctx.fillRect(mx - 1.4, my - 1.4, 2.8, 2.8);
  else if (type === 'siege') {
    ctx.fillRect(mx - 1.7, my - 1.5, 3.4, 3);
    ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + (set ? 5.2 : 3), my); ctx.stroke();
    if (set) { ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(mx - 2.6, my - 2.4); ctx.lineTo(mx + 2.6, my + 2.4); ctx.moveTo(mx - 2.6, my + 2.4); ctx.lineTo(mx + 2.6, my - 2.4); ctx.stroke(); }
  } else {
    ctx.beginPath(); ctx.moveTo(mx + 1.9, my); ctx.lineTo(mx - 1.3, my - 1.4); ctx.lineTo(mx - 1.3, my + 1.4); ctx.closePath(); ctx.fill();
  }
}
const mechAt = m => ({ x: m.px + (m.x - m.px) * alpha, y: m.py + (m.y - m.py) * alpha });

function drawUnit(u, x, y, f, now) {
  const T = TYPES[u.type], col = COLORS[u.side];
  const shieldPct = T.shield ? u.shield / T.shield : 0;
  const hpPct = u.hp / (T.models * T.hpPer);

  if (T.structure) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 600);
    ctx.fillStyle = '#5a2414'; ctx.beginPath(); ctx.arc(x, y, T.modelR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.fillStyle = col; ctx.globalAlpha = 0.35 + 0.3 * pulse;
    ctx.beginPath(); ctx.arc(x, y, T.modelR * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * T.modelR, y + Math.sin(a) * T.modelR, 1.3, 0, Math.PI * 2); ctx.fill(); }
    const bw = 22, bx = x - bw / 2, by = y - T.modelR - 5;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 2.2);
    ctx.fillStyle = '#ff7a4d'; ctx.fillRect(bx, by, bw * hpPct, 1.6);
    ctx.fillStyle = '#ffb59c'; ctx.font = 'bold 3px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('NEST', x, y + 1);
    return;
  }
  if (T.creature) {
    // creatures: just the animals, and a small bar once the pack is hurt
    for (const m of u.models) {
      if (!m.alive) continue;
      const q = mechAt(m);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(m.f);
      ctx.fillStyle = col; ctx.globalAlpha = 0.5 + 0.5 * (m.hp / T.hpPer);
      drawMech(u.type, 0, 0, false);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (hpPct < 0.999 && u.type !== 'grazer') {
      const bw = 8, bx = x - bw / 2, by = y - T.radius - 2;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 1.4);
      ctx.fillStyle = '#ff9a7a'; ctx.fillRect(bx, by, bw * hpPct, 0.8);
    }
    return;
  }

  // faint battalion circle (what you tap); line mechs show their front wall
  ctx.lineWidth = 0.35;
  ctx.strokeStyle = col; ctx.globalAlpha = 0.1 + 0.3 * shieldPct;
  ctx.beginPath(); ctx.arc(x, y, T.radius + 1.2, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;

  // every mech where it really stands; hurt ones dim, shields show as a thin ring
  const per = T.shield / T.models;
  for (const m of u.models) {
    if (!m.alive) continue;
    const q = mechAt(m);
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(m.f);
    ctx.fillStyle = col; ctx.strokeStyle = col;
    ctx.globalAlpha = 0.45 + 0.55 * (m.hp / T.hpPer);
    drawMech(u.type, 0, 0, u.mode === 'deployed');
    if (u.type === 'line') { ctx.globalAlpha = 0.95; ctx.lineWidth = 0.55; ctx.beginPath(); ctx.arc(0, 0, 2.3, -0.95, 0.95); ctx.stroke(); }      // each one's own shield wall
    ctx.restore();
    if (m.shield > 1) {
      ctx.strokeStyle = '#cfefff'; ctx.lineWidth = 0.25; ctx.globalAlpha = 0.25 + 0.6 * (m.shield / per);
      ctx.beginPath(); ctx.arc(q.x, q.y, T.modelR + 0.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // bars (always upright)
  const bw = 11, bx = x - bw / 2, by = y - T.radius - 4.6;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 2.9);
  ctx.fillStyle = '#cfefff'; ctx.fillRect(bx, by, bw * shieldPct, 1);
  ctx.fillStyle = '#7ddc7d'; ctx.fillRect(bx, by + 1.3, bw * hpPct, 1);

  // siege set-up / pack-up progress
  if (u.type === 'siege' && (u.mode === 'deploying' || u.mode === 'undeploying')) {
    const full = (u.mode === 'deploying' ? T.deploy : T.undeploy) * TICK_HZ;
    const p = 1 - u.modeTicks / full;
    ctx.strokeStyle = '#f3d48a'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(x, y, T.radius + 2.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); ctx.stroke();
    ctx.fillStyle = '#f3d48a'; ctx.font = '2.8px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(u.mode === 'deploying' ? 'setting up' : 'packing up', x, y + T.radius + 5.4);
  }
}

function draw(now) {
  frameNo++;
  const { sc, ox, oy, dpr } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(ox, oy); ctx.scale(sc, sc);

  // ground
  ctx.fillStyle = '#2b1c16'; ctx.fillRect(0, 0, MAP.w, MAP.h);
  ctx.strokeStyle = '#4a3327'; ctx.lineWidth = 0.4; ctx.strokeRect(0, 0, MAP.w, MAP.h);
  if (!battle) return;
  for (const r of battle.ridges) {
    ctx.fillStyle = '#463024'; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b4b39'; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.fillStyle = '#8c6a55'; ctx.font = '2.8px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('high ground', r.x, r.y + 1);
  }

  const pos = u => ({
    x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha,
    f: u.pf + angDiff(u.facing, u.pf) * alpha,
  });
  const P = {};
  for (const u of battle.units) if (u.alive) P[u.id] = pos(u);

  // selection: range rings
  const shown = sel.length ? sel : (inspected != null ? [inspected] : []);
  for (const id of shown) {
    const u = battle.units[id]; if (!u || !u.alive) continue;
    const p = P[id], T = TYPES[u.type];
    ctx.setLineDash([2, 2]); ctx.lineWidth = 0.35; ctx.strokeStyle = COLORS[u.side]; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(p.x, p.y, rangeOf(battle, u), 0, Math.PI * 2); ctx.stroke();
    if (T.minRange) { ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(p.x, p.y, T.minRange, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (u.side === HUMAN) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, T.radius + 2.6, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // your standing orders
  const marked = new Set();
  for (const u of battle.units) {
    if (!u.alive || u.side !== HUMAN) continue;
    const o = u.pending || u.order;
    const p = P[u.id];
    // The enemy this battalion has been told to go for (siege mechs keep it while they relocate).
    const tid = o && o.kind === 'attack' ? o.target : (!u.pending || u.pending.kind === 'attack') && u.focus >= 0 ? u.focus : -1;
    if (tid >= 0 && P[tid]) {
      marked.add(tid);
      ctx.strokeStyle = '#ffc24d'; ctx.globalAlpha = 0.8; ctx.lineWidth = 0.5;
      ctx.setLineDash(u.pending ? [1, 1.6] : [3, 1.5]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(P[tid].x, P[tid].y); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (!o || o.kind === 'stop' || o.kind === 'attack') continue;
    ctx.strokeStyle = o.kind === 'move' ? '#ffffff' : '#8fd3f7'; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.4;
    ctx.setLineDash(u.pending ? [1, 1.6] : [3, 1.5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(o.x, o.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(o.x, o.y, 1.2, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // Target marker: amber corner brackets around every enemy you have ordered an attack on.
  for (const id of marked) {
    const t = battle.units[id], p = P[id], r = TYPES[t.type].radius + 3.2 + Math.sin(now / 220) * 0.5;
    ctx.strokeStyle = '#ffc24d'; ctx.lineWidth = 0.9;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI / 2 + Math.PI / 4 - 0.42;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, a0, a0 + 0.84); ctx.stroke();
    }
    ctx.fillStyle = '#ffc24d'; ctx.font = 'bold 2.8px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TARGET', p.x, p.y + r + 3.4);
  }

  // drag preview
  if (drag && drag.moved && P[drag.id]) {
    const p = P[drag.id];
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.5; ctx.setLineDash([2, 1.5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(drag.w.x, drag.w.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(drag.w.x, drag.w.y, 2, 0, Math.PI * 2); ctx.stroke();
  }

  // holding a finger on the ground: ring fills, then the order becomes a march
  if (press && press.box) {
    ctx.strokeStyle = '#fff'; ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 0.4; ctx.setLineDash([2, 1.5]);
    const bx = Math.min(press.w0.x, press.w.x), by = Math.min(press.w0.y, press.w.y);
    const bw = Math.abs(press.w.x - press.w0.x), bh = Math.abs(press.w.y - press.w0.y);
    ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx, by, bw, bh); ctx.setLineDash([]);
  } else if (press && press.hasSel && !paused) {
    // Charge ring, drawn wider than a fingertip so it shows around the finger.
    const k = Math.min(1, (now - press.t) / HOLD_MS);
    const R = 40 / sc, x = press.w.x, y = press.w.y;
    if (now - press.t > 90) {
      ctx.lineWidth = 7 / sc;
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = k >= 1 ? '#ffffff' : '#8fd3f7';
      ctx.beginPath(); ctx.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      if (k >= 1) { ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill(); }
      const label = k >= 1 ? 'MARCH: let go' : `hold to march ${Math.round(k * 100)}%`;
      ctx.font = `bold ${15 / sc}px -apple-system, system-ui, sans-serif`; ctx.textAlign = 'center';
      const ty = y - R - 12 / sc > 6 ? y - R - 12 / sc : y + R + 22 / sc;      // above the finger, or below near the top edge
      ctx.lineWidth = 4 / sc; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(label, x, ty);
      ctx.fillStyle = k >= 1 ? '#ffffff' : '#8fd3f7'; ctx.fillText(label, x, ty);
    }
  }

  // wrecks stay where mechs fell
  for (const w of wrecks) {
    ctx.fillStyle = COLORS[w.side]; ctx.globalAlpha = 0.22;
    if (w.side === FOE) { const r = w.type === 'hauler' ? 2 : 0.8; ctx.beginPath(); ctx.arc(w.x, w.y, r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; continue; }
    ctx.fillRect(w.x - 1.2, w.y - 1.2, 2.4, 2.4);
    ctx.strokeStyle = '#000'; ctx.globalAlpha = 0.5; ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.moveTo(w.x - 1.2, w.y - 1.2); ctx.lineTo(w.x + 1.2, w.y + 1.2); ctx.moveTo(w.x - 1.2, w.y + 1.2); ctx.lineTo(w.x + 1.2, w.y - 1.2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // fire: every mech shoots at the mech it has picked
  for (const u of battle.units) {
    if (!u.alive || !u.firing) continue;
    ctx.strokeStyle = COLORS[u.side];
    u.models.forEach((m, i) => {
      if (!m.alive || m.tu < 0) return;
      const t = battle.units[m.tu], tm = t && t.models[m.tm]; if (!tm || !tm.alive) return;
      const a = mechAt(m), b = mechAt(tm);
      if (u.type === 'siege') {
        ctx.globalAlpha = 0.45; ctx.lineWidth = 0.4; ctx.setLineDash([2.5, 3]); ctx.lineDashOffset = -(now / 28) % 5.5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
        const pulse = (now / 450 + u.id * 0.37 + i * 0.31) % 1;
        ctx.globalAlpha = 0.8 * (1 - pulse); ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.arc(b.x, b.y, 1 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
      } else if ((frameNo + u.id + i * 2) % 4 < 2) {
        ctx.globalAlpha = 0.85; ctx.lineWidth = 0.3;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  }

  for (const u of battle.units) if (u.alive) { const p = P[u.id]; drawUnit(u, p.x, p.y, p.f, now); }

  // short-lived effects
  effects = effects.filter(e => now - e.t < 700);
  for (const e of effects) {
    const k = (now - e.t) / 700;
    ctx.globalAlpha = 1 - k;
    if (e.kind === 'pop') {
      ctx.fillStyle = '#ffe2a8'; ctx.beginPath(); ctx.arc(e.x, e.y, 0.8 + k * 3, 0, Math.PI * 2); ctx.fill();
    } else if (e.kind === 'boom') {
      ctx.strokeStyle = COLORS[e.side]; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(e.x, e.y, 2 + k * 12, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = e.kind === 'atk' ? '#ffd27a' : e.kind === 'march' ? '#ffffff' : '#8fd3f7'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.kind === 'atk' ? 16 - k * 9 : 5 - k * 3.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function frame(now) {
  const el = Math.min(250, now - last); last = now;
  if (phase === 'playing' && !paused) {
    acc += el;
    let n = 0;
    while (acc >= DT * 1000 && n < 5 && phase === 'playing') { tick(); acc -= DT * 1000; n++; }
    if (n === 5) acc = 0;
    alpha = Math.min(1, acc / (DT * 1000));
  }
  draw(now);
  requestAnimationFrame(frame);
}

resize();
showIntro();
requestAnimationFrame(frame);

// ---------- self-update ----------
// The server fingerprints the game files. When that changes, reload: at once if
// no battle is running, otherwise offer a button and reload when the battle ends.
let loadedVersion = null, updateReady = false;
async function checkVersion() {
  try {
    const r = await fetch('/version', { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (loadedVersion === null) { loadedVersion = version; return; }
    if (version === loadedVersion) return;
    updateReady = true;
    if (phase !== 'playing') location.reload();
    else $('update').style.display = 'block';
  } catch {}
}
$('update').onclick = () => location.reload();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
window.addEventListener('pageshow', checkVersion);
setInterval(checkVersion, 30000);
checkVersion();

// Small hook so a browser console (or an automated check) can inspect the battle.
window.__rts = {
  get battle() { return battle; }, get phase() { return phase; }, get version() { return loadedVersion; }, checkVersion,
  advance(n) { for (let i = 0; i < n && phase === 'playing'; i++) tick(); },
};
