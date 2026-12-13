// Plays stand-in games and reports two kinds of trouble: a feral pack that has somewhere to go and is not
// getting there, and a station the player's battalions stand on, with no feral near, that is not being taken.
// Run: node scripts/scan.mjs <games> <map, e.g. random:large:ice>
import { createGame, step, TYPES, TICK_HZ, POST_RADIUS, levelAt, inRift } from '../public/game/sim.mjs';
import { generateMap } from '../public/game/mapgen.mjs';
import { createSwarm } from '../public/game/swarm.mjs';
import { planner } from './game.mjs';
const n = Number(process.argv[2]) || 6, map = process.argv[3] || 'random:medium:mars';
const stuckKinds = {}, capKinds = {};
let games = 0;
for (let seed = 1; seed <= n; seed++) {
  const made = map.startsWith('random') ? generateMap(seed * 7919 + 13, { size: map.split(':')[1], planet: map.split(':')[2] }) : null;
  const s = createGame({ seed, map: made || map, explore: !!process.env.EXPLORE });
  const human = planner(0), swarm = createSwarm(1);
  const track = new Map(), capT = new Map(), said = new Set();
  while (s.winner === null && s.tick < 20 * 60 * TICK_HZ) {
    step(s, [...human(s), ...swarm(s)]);
    if (s.tick % (5 * TICK_HZ)) continue;
    for (const u of s.units) {
      if (!u.alive || u.side !== 1 || TYPES[u.type].structure) continue;
      const o = u.order;
      const nearMech = s.units.some(v => v.alive && v.side === 0 && Math.hypot(v.x - u.x, v.y - u.y) < 34);
      let t = track.get(u.id);
      if (u.firing) { track.delete(u.id); continue; }
      const cx = u.models.filter(m => m.alive).reduce((a, m) => a + m.x, 0) / u.models.filter(m => m.alive).length, cy = u.models.filter(m => m.alive).reduce((a, m) => a + m.y, 0) / u.models.filter(m => m.alive).length;
      if (!t) { track.set(u.id, { x: u.x, y: u.y, tick: s.tick, path: 0, lx: u.x, ly: u.y, mp: 0, mx: cx, my: cy }); continue; }
      t.path += Math.hypot(u.x - t.lx, u.y - t.ly); t.lx = u.x; t.ly = u.y;
      t.mp += Math.hypot(cx - t.mx, cy - t.my); t.mx = cx; t.my = cy;
      const net = Math.hypot(u.x - t.x, u.y - t.y), secs = (s.tick - t.tick) / TICK_HZ;
      const far = o && o.x != null && Math.hypot(o.x - u.x, o.y - u.y) > 16;
      if (secs >= 40) {
        if (net < 8 && (t.path > 45 || t.mp > 60) && !said.has('s' + u.id)) {
          said.add('s' + u.id);
          const key = `${u.type} ${nearMech ? 'near mechs' : 'alone'} ${far ? 'has somewhere to go' : 'no order'}`;
          stuckKinds[key] = (stuckKinds[key] || 0) + 1;
          console.log(`seed ${seed} t=${Math.round(s.tick / TICK_HZ)}s STUCK ${u.type}#${u.id} at ${Math.round(u.x)},${Math.round(u.y)} lev ${levelAt(s, u)} wall ${inRift(s, u, 0)} target ${u.target} order ${o ? o.kind + ' to ' + Math.round(o.x) + ',' + Math.round(o.y) + ' unit ' + o.target : '-'} net ${net.toFixed(1)} anchor path ${t.path.toFixed(0)} animals path ${t.mp.toFixed(0)} in ${secs}s`);
        }
        track.set(u.id, { x: u.x, y: u.y, tick: s.tick, path: 0, lx: u.x, ly: u.y, mp: 0, mx: cx, my: cy });
      }
    }
    for (const p of s.posts) {
      if (p.owner === 0) { capT.delete(p.id); continue; }
      const mine = s.units.filter(u => u.alive && u.side === 0 && !TYPES[u.type].air && Math.hypot(u.x - p.x, u.y - p.y) <= POST_RADIUS);
      const foeNear = s.units.some(u => u.alive && u.side === 1 && !TYPES[u.type].structure && u.models.some(m => m.alive && Math.hypot(m.x - p.x, m.y - p.y) < 24));
      void foeNear;
      if (!mine.length || p.prog > (capT.get(p.id)?.prog ?? -1) + 0.001) { capT.set(p.id, { tick: s.tick, prog: p.prog }); if (!mine.length) capT.delete(p.id); continue; }
      const c = capT.get(p.id) || { tick: s.tick, prog: p.prog };
      capT.set(p.id, c);
      if (s.tick - c.tick >= 15 * TICK_HZ && !said.has('c' + p.id + ':' + c.tick)) {
        said.add('c' + p.id + ':' + c.tick);
        const block = s.units.filter(u => u.alive && u.side === 1 && !TYPES[u.type].structure && !TYPES[u.type].air && Math.hypot(u.x - p.x, u.y - p.y) <= POST_RADIUS);
        const key = block.length ? `anchor of ${block[0].type} on the station, animals elsewhere` : 'nothing in the way';
        capKinds[key] = (capKinds[key] || 0) + 1;
        console.log(`seed ${seed} t=${Math.round(s.tick / TICK_HZ)}s NOCAPTURE ${p.kind} at ${p.x},${p.y} prog ${p.prog.toFixed(2)} by ${p.by} mine ${mine.map(u => u.type)} blockers ${block.map(u => `${u.type}#${u.id} order ${u.order ? u.order.kind : '-'} nearest animal ${Math.min(...u.models.filter(m => m.alive).map(m => Math.hypot(m.x - p.x, m.y - p.y))).toFixed(0)}`)}`);
      }
    }
  }
  games++;
}
console.log(`${games} games on ${map}. stuck:`, stuckKinds, 'not captured:', capKinds);
