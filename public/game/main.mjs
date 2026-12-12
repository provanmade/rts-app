// Screen, touch input and drawing for the battle prototype. All game rules live
// in sim.mjs; this file only turns taps into orders and state into pictures.
import { createBattle, step, TYPES, TICK_HZ, DT, MAP, aliveModels, rangeOf, strength, angDiff } from './sim.mjs';
import { createAi } from './ai.mjs';

const BUILD = 'battle test 1';
const HUMAN = 0, FOE = 1;
const COLORS = ['#58c4f6', '#ff7a4d'];
const INFO = {
  line: 'Tough, with a shield wall at the front. Short range. Weak when hit from the side or behind.',
  siege: 'Very long range, but must be set up to fire and cannot hit anything close. Moving means packing up first.',
  flanker: 'Fast and light. Deadly against siege mechs and from behind. Loses a head-on fight.',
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
let selected = null, inspected = null, drag = null;
let outbox = [], effects = [], lastAlert = {};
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
  battle = createBattle({ seed: (Date.now() & 0x7fffffff) || 1 });
  ai = createAi(FOE);
  selected = inspected = drag = null; outbox = []; effects = []; lastAlert = {};
  paused = false; acc = 0; alpha = 1;
  phase = 'playing';
  $('overlay').classList.add('off');
  $('pause').textContent = 'Pause';
  $('pausedTag').style.display = 'none';
  updateTop(); updateBottom();
}

function showIntro() {
  $('card').innerHTML = `
    <h1>Battle test</h1>
    <p>Mechs against mechs, to find out whether the fighting feels right. You are blue, at the bottom. Destroy every orange battalion.</p>
    <ul>
      <li>${GLYPH.line}<span><b>Line mechs.</b> ${INFO.line}</span></li>
      <li>${GLYPH.siege}<span><b>Siege mechs.</b> ${INFO.siege}</span></li>
      <li>${GLYPH.flanker}<span><b>Flankers.</b> ${INFO.flanker}</span></li>
    </ul>
    <p><b>To command:</b> tap one of your battalions, then tap the ground to move it or an enemy to attack. Battalions fight on their own once in range, and stop firing while they move.</p>
    <p>Pale patches are high ground: longer range and some cover.</p>
    <button id="go">Start battle</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('go').onclick = newBattle;
}

function showResult() {
  const w = battle.winner;
  const title = w === HUMAN ? 'Victory' : w === FOE ? 'Defeat' : 'Draw';
  const mine = battle.units.filter(u => u.side === HUMAN);
  const kept = mine.filter(u => u.alive).length;
  const foes = battle.units.filter(u => u.side === FOE);
  const killed = foes.filter(u => !u.alive).length;
  $('card').innerHTML = `
    <h1>${title}</h1>
    <p>Battle lasted ${clock(battle.tick)}.</p>
    <p>You kept <b>${kept} of ${mine.length}</b> battalions and destroyed <b>${killed} of ${foes.length}</b>.</p>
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
  $('barFoe').firstElementChild.style.width = (100 * strength(battle, FOE) / total(FOE)) + '%';
  $('clock').textContent = clock(battle.tick);
}

function updateBottom() {
  const b = $('bottom');
  const u = battle && battle.units[selected != null ? selected : inspected];
  if (!battle || !u || !u.alive) {
    b.innerHTML = '<b>Your move.</b> Tap one of your blue battalions to select it.<span class="do">Tap an orange battalion to see what it is.</span>';
    return;
  }
  const T = TYPES[u.type];
  const head = `<b>${u.side === HUMAN ? '' : 'Enemy '}${u.side === HUMAN ? T.name : T.name.toLowerCase()}</b> · ${aliveModels(u)} of ${T.models} left`;
  if (u.side !== HUMAN) { b.innerHTML = `${head}<br>${INFO[u.type]}`; return; }
  const what = paused ? 'Paused: resume to give this battalion an order.' : 'Now tap the ground to move there, or tap an enemy to attack it.';
  b.innerHTML = `${head}<br>${INFO[u.type]}<span class="do">${what}</span>`;
}

$('pause').onclick = () => {
  if (phase !== 'playing') return;
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('pausedTag').style.display = paused ? 'block' : 'none';
  drag = null;
  updateBottom();
};

// ---------- input ----------
function pick(w, side) {
  let best = null, bd = Infinity;
  for (const u of battle.units) {
    if (!u.alive || u.side !== side) continue;
    const d = Math.hypot(u.x - w.x, u.y - w.y);
    const reach = Math.max(TYPES[u.type].radius + 3, 28 / view.sc);
    if (d <= reach && d < bd) { bd = d; best = u; }
  }
  return best;
}

function issue(id, w) {
  if (paused) { toast('Paused. Resume to give orders.'); return; }
  const foe = pick(w, FOE);
  if (!foe && (w.x < -4 || w.y < -4 || w.x > MAP.w + 4 || w.y > MAP.h + 4)) { selected = null; updateBottom(); return; }
  const o = foe
    ? { side: HUMAN, unit: id, kind: 'attack', target: foe.id }
    : { side: HUMAN, unit: id, kind: 'move', x: Math.max(0, Math.min(MAP.w, w.x)), y: Math.max(0, Math.min(MAP.h, w.y)) };
  outbox.push(o);
  effects.push({ kind: foe ? 'atk' : 'go', x: foe ? foe.x : o.x, y: foe ? foe.y : o.y, t: performance.now() });
  selected = null; inspected = null;
  updateBottom();
}

canvas.addEventListener('pointerdown', e => {
  if (phase !== 'playing') return;
  e.preventDefault();
  const w = toWorld(e);
  const mine = pick(w, HUMAN);
  if (mine) {
    selected = mine.id; inspected = null;
    drag = { id: mine.id, sx: e.clientX, sy: e.clientY, w, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    updateBottom();
    return;
  }
  if (selected != null && battle.units[selected].alive) { issue(selected, w); return; }
  const foe = pick(w, FOE);
  inspected = foe ? foe.id : null; selected = null;
  updateBottom();
});
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 14) drag.moved = true;
  drag.w = toWorld(e);
});
function endDrag(e) {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.moved && e.type === 'pointerup') issue(d.id, toWorld(e));
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------- simulation tick ----------
function tick() {
  const orders = outbox.splice(0).concat(ai(battle));
  step(battle, orders);
  const now = performance.now();
  for (const ev of battle.events) {
    if (ev.type === 'destroyed') {
      const u = battle.units[ev.unit];
      effects.push({ kind: 'boom', x: u.x, y: u.y, t: now, side: u.side });
      toast(u.side === HUMAN ? `Your ${TYPES[u.type].name.toLowerCase()} were destroyed` : `Enemy ${TYPES[u.type].name.toLowerCase()} destroyed`);
      if (selected === u.id) selected = null;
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
  if (battle.tick % 10 === 0 && (selected != null || inspected != null)) updateBottom();
}

// ---------- drawing ----------
const FORM = {
  line: [[1.9, -3.5], [1.9, 0], [1.9, 3.5], [-2.1, -3.5], [-2.1, 0], [-2.1, 3.5]],
  siege: [[0, -3.9], [0, 0], [0, 3.9]],
  flanker: [[2.8, 0], [-0.2, -2.7], [-0.2, 2.7], [-3.1, 0]],
};

function drawUnit(u, x, y, f, now) {
  const T = TYPES[u.type], col = COLORS[u.side], n = aliveModels(u);
  const shieldPct = u.shield / T.shield;

  // shield bubble; line mechs show their front wall
  ctx.lineWidth = 0.45;
  ctx.strokeStyle = col; ctx.globalAlpha = 0.12 + 0.5 * shieldPct;
  ctx.beginPath(); ctx.arc(x, y, T.radius + 1.2, 0, Math.PI * 2); ctx.stroke();
  if (u.type === 'line') {
    ctx.lineWidth = 1.1; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(x, y, T.radius + 1.2, f - 1.05, f + 1.05); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.save(); ctx.translate(x, y); ctx.rotate(f);
  ctx.fillStyle = col; ctx.strokeStyle = col;
  const slots = FORM[u.type];
  for (let i = 0; i < n; i++) {
    const [mx, my] = slots[i];
    if (u.type === 'line') ctx.fillRect(mx - 1.4, my - 1.4, 2.8, 2.8);
    else if (u.type === 'siege') {
      const set = u.mode === 'deployed';
      ctx.fillRect(mx - 1.7, my - 1.5, 3.4, 3);
      ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + (set ? 5.2 : 3), my); ctx.stroke();
      if (set) { ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(mx - 2.6, my - 2.4); ctx.lineTo(mx + 2.6, my + 2.4); ctx.moveTo(mx - 2.6, my + 2.4); ctx.lineTo(mx + 2.6, my - 2.4); ctx.stroke(); }
    } else {
      ctx.beginPath(); ctx.moveTo(mx + 1.9, my); ctx.lineTo(mx - 1.3, my - 1.4); ctx.lineTo(mx - 1.3, my + 1.4); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();

  // bars (always upright)
  const bw = 11, bx = x - bw / 2, by = y - T.radius - 4.6;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 2.9);
  ctx.fillStyle = '#cfefff'; ctx.fillRect(bx, by, bw * shieldPct, 1);
  ctx.fillStyle = '#7ddc7d'; ctx.fillRect(bx, by + 1.3, bw * (u.hp / (T.models * T.hpPer)), 1);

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
  const sel = battle.units[selected != null ? selected : inspected];
  if (sel && sel.alive) {
    const p = P[sel.id], T = TYPES[sel.type];
    ctx.setLineDash([2, 2]); ctx.lineWidth = 0.35; ctx.strokeStyle = COLORS[sel.side]; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(p.x, p.y, rangeOf(battle, sel), 0, Math.PI * 2); ctx.stroke();
    if (T.minRange) { ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(p.x, p.y, T.minRange, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (sel.side === HUMAN) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, T.radius + 2.6, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // your standing orders
  for (const u of battle.units) {
    if (!u.alive || u.side !== HUMAN) continue;
    const o = u.pending || u.order; if (!o) continue;
    const p = P[u.id];
    const t = o.kind === 'attack' ? P[o.target] : o;
    if (!t) continue;
    ctx.strokeStyle = o.kind === 'attack' ? '#ffd27a' : '#bfe6fb'; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.4;
    ctx.setLineDash(u.pending ? [1, 1.6] : [3, 1.5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(t.x, t.y); ctx.stroke(); ctx.setLineDash([]);
    if (o.kind === 'move') { ctx.beginPath(); ctx.arc(t.x, t.y, 1.2, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }

  // drag preview
  if (drag && drag.moved && P[drag.id]) {
    const p = P[drag.id];
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.5; ctx.setLineDash([2, 1.5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(drag.w.x, drag.w.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(drag.w.x, drag.w.y, 2, 0, Math.PI * 2); ctx.stroke();
  }

  // fire
  for (const u of battle.units) {
    if (!u.alive || !u.firing) continue;
    const t = battle.units[u.target]; if (!t || !t.alive) continue;
    const a = P[u.id], b = P[t.id];
    ctx.strokeStyle = COLORS[u.side];
    if (u.type === 'siege') {
      ctx.globalAlpha = 0.5; ctx.lineWidth = 0.5; ctx.setLineDash([2.5, 3]); ctx.lineDashOffset = -(now / 28) % 5.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      const pulse = (now / 450 + u.id * 0.37) % 1;
      ctx.globalAlpha = 0.8 * (1 - pulse); ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(b.x, b.y, 1.5 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
    } else if ((frameNo + u.id) % 3 !== 0) {
      ctx.globalAlpha = 0.8; ctx.lineWidth = 0.3;
      const j = ((frameNo * 7 + u.id * 13) % 9) / 9 - 0.5;
      ctx.beginPath(); ctx.moveTo(a.x - j * 3, a.y + j * 3); ctx.lineTo(b.x + j * 5, b.y - j * 5); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  for (const u of battle.units) if (u.alive) { const p = P[u.id]; drawUnit(u, p.x, p.y, p.f, now); }

  // short-lived effects
  effects = effects.filter(e => now - e.t < 700);
  for (const e of effects) {
    const k = (now - e.t) / 700;
    ctx.globalAlpha = 1 - k;
    if (e.kind === 'boom') {
      ctx.strokeStyle = COLORS[e.side]; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(e.x, e.y, 2 + k * 12, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = e.kind === 'atk' ? '#ffd27a' : '#bfe6fb'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, 5 - k * 3.5, 0, Math.PI * 2); ctx.stroke();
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

// Small hook so a browser console (or an automated check) can inspect the battle.
window.__rts = {
  get battle() { return battle; }, get phase() { return phase; },
  advance(n) { for (let i = 0; i < n && phase === 'playing'; i++) tick(); },
};
