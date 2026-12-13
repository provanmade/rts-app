// Fog of war: what one side can see. Pure, like the rules: it reads the battle and changes nothing in it.
// The rules themselves do not use this (battalions still fire at whatever is in range, and the creatures'
// mind sees everything); it decides what the screen may show a player.
import { TYPES, levelAt, HIGH, RAMP } from './sim.mjs';

export const SIGHT_CELL = 4;                 // the sight picture is this many map units to the square
export const SIGHT = { line: 34, siege: 30, flanker: 44, sentinel: 36, skiff: 46, striker: 40 };     // how far each kind of battalion sees
export const SIGHT_DEFAULT = 30;             // anything else that can see
export const SIGHT_POST = 30;                // a station you hold watches the ground around it
export const SIGHT_HOME = 44;                // the landing site sees further
export const SIGHT_HIGH = 1.2;               // from high ground you see this much further
export const SIGHT_UP = 10;                  // from below, the top of a plateau is hidden beyond this (its edge shows)

// Everything `side` has that can see: its battalions and the stations it holds.
function watchers(state, side) {
  const list = [];
  for (const u of state.units) if (u.alive && u.side === side && !TYPES[u.type].structure) list.push({ x: u.x, y: u.y, r: SIGHT[u.type] || SIGHT_DEFAULT, air: !!TYPES[u.type].air });
  for (const p of state.posts) if (p.owner === side) list.push({ x: p.x, y: p.y, r: p.home === side ? SIGHT_HOME : SIGHT_POST });
  return list;
}

// The sight picture for a side: `vis[row * cols + col]` is 1 where it can see now.
export function sightGrid(state, side) {
  const cell = SIGHT_CELL, cols = Math.ceil(state.map.w / cell), rows = Math.ceil(state.map.h / cell);
  const vis = new Uint8Array(cols * rows);
  const tall = !!state.terrain;
  for (const w of watchers(state, side)) {
    const lw = w.air ? HIGH : tall ? levelAt(state, w) : 0, up = lw === HIGH || lw === RAMP;
    const r = w.r * (lw === HIGH ? SIGHT_HIGH : 1);
    const c0 = Math.max(0, Math.floor((w.x - r) / cell)), c1 = Math.min(cols - 1, Math.floor((w.x + r) / cell));
    const r0 = Math.max(0, Math.floor((w.y - r) / cell)), r1 = Math.min(rows - 1, Math.floor((w.y + r) / cell));
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const i = cy * cols + cx;
      if (vis[i]) continue;
      const x = (cx + 0.5) * cell, y = (cy + 0.5) * cell, d = Math.hypot(x - w.x, y - w.y);
      if (d > r) continue;
      if (tall && !up && d > SIGHT_UP && levelAt(state, { x, y }) === HIGH) continue;      // cannot see up onto a plateau from below
      vis[i] = 1;
    }
  }
  return { cell, cols, rows, vis };
}

export function seesPoint(V, x, y) {
  const cx = Math.floor(x / V.cell), cy = Math.floor(y / V.cell);
  return cx >= 0 && cy >= 0 && cx < V.cols && cy < V.rows && V.vis[cy * V.cols + cx] === 1;
}

// Can `side` see battalion or pack `e`? Yes if any living member stands on seen ground, or if the two are
// already fighting: whatever your mechs are shooting at, and whatever is attacking them, shows itself.
export function seesUnit(state, V, side, e) {
  if (!e.alive) return false;
  if (e.side === side) return true;
  if (TYPES[e.type].structure) { if (seesPoint(V, e.x, e.y)) return true; }
  else for (const m of e.models) if (m.alive && seesPoint(V, m.x, m.y)) return true;
  const t = state.units[e.target];
  if (t && t.alive && t.side === side) return true;
  for (const u of state.units) if (u.alive && u.side === side && u.target === e.id) return true;
  return false;
}
