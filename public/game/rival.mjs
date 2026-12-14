// The computer player for skirmish games: one mind that can run either a mech side (landing site, supplies,
// building) or a feral side (a nest that breeds). It plays through orders like a person does, and it only acts
// on what its side has found: stations and enemy homes it has seen, and enemies in view right now.
//  - one fast group scouts the nearest ground it has not seen;
//  - the main body takes the nearest empty or enemy station it knows of, then the next;
//  - when the body is big enough it goes for the nearest enemy landing site or nest it has found, and keeps
//    at it until it is worn down;
//  - anything threatening its own home brings the body back.
import { TYPES, TICK_HZ, TECH, POST_KINDS, knows, battalions, battalionLimit, whyNotBuild, whyNotResearch, whyNotRefit, whyNotWork } from './sim.mjs';
import { sightGrid, seesUnit } from './vision.mjs';

export const STRIKE_AT = 7;        // groups in the main body before it goes for an enemy home
export const STRIKE_OFF = 3;       // and the number it falls back at
export const SCOUT_GRID = 56;      // scouts look at a spot every this far across the map
export const HOME_ALARM = 60;      // enemies this close to home bring the body back

export function createRival(side) {
  const hearts = new Map();        // enemy homes found: key -> { post } or { unit }
  const sent = new Map();          // unit id -> key of the last goal it was sent to
  let striking = false, scoutAt = null;

  return function think(s) {
    if (s.tick % TICK_HZ !== (side * 5) % TICK_HZ) return [];
    const me = s.sides[side];
    if (!me || me.out || s.winner !== null) return [];
    const out = [], feral = !!me.hasCore;
    const mine = s.units.filter(u => u.alive && u.side === side && !TYPES[u.type].structure);
    const V = sightGrid(s, side);
    const foes = s.units.filter(u => u.alive && u.side !== side && seesUnit(s, V, side, u));
    const nest = feral ? s.units.find(u => u.alive && u.side === side && TYPES[u.type].core) : null;
    const homePost = s.posts.find(p => p.home === side) || null;
    const home = nest || homePost;
    if (!home) return out;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    // ---- spending (mechs only)
    if (!feral) {
      const count = t => mine.filter(u => u.type === t).length + s.posts.filter(p => p.owner === side && p.build && p.build.type === t).length;
      const holds = k => s.posts.some(p => p.owner === side && p.kind === k);
      const flyers = foes.some(u => TYPES[u.type].air);
      const list = [['line', 3], ['siege', 2], ['flanker', 2], ...(flyers && holds('foundry') ? [['sentinel', 1]] : []), ['siege', 3], ...(holds('skyport') ? [['skiff', 1]] : []), ['line', 4], ['flanker', 3], ['siege', 4], ['line', 6]];
      const want = list.find(([t, n]) => count(t) < n);
      const full = battalions(s, side) >= battalionLimit(s, side);
      if (want && !full) {
        const site = s.posts.find(p => p.owner === side && POST_KINDS[p.kind].builds && !p.build && POST_KINDS[p.kind].builds.includes(want[0]) && !whyNotBuild(s, side, p.id, want[0]));
        if (site) out.push({ side, kind: 'build', post: site.id, type: want[0] });
      } else {
        const t = Object.keys(TECH).find(k => !whyNotResearch(s, side, k));
        if (t) out.push({ side, kind: 'research', tech: t });
        else if (full && me.res > 380) {
          const q = s.posts.find(p => p.owner === side && !whyNotWork(s, side, p.id, 'quarters'));
          if (q) out.push({ side, kind: 'work', post: q.id, work: 'quarters' });
        }
      }
      if (me.res > 700 && homePost && !whyNotWork(s, side, homePost.id, 'fort')) out.push({ side, kind: 'work', post: homePost.id, work: 'fort' });
      for (const u of mine) if (u.hp < 0.7 * TYPES[u.type].models * TYPES[u.type].hpPer && !whyNotRefit(s, u)) out.push({ side, kind: 'refit', unit: u.id });
    }
    if (!mine.length) return out;

    // ---- what it knows
    for (const p of s.posts) if (p.home >= 0 && p.home !== side && !s.sides[p.home].hasHq && knows(s, side, p.x, p.y)) hearts.set('p' + p.id, { post: p });
    for (const u of foes) if (TYPES[u.type].core || TYPES[u.type].home) hearts.set('u' + u.id, { unit: u });
    for (const [k, h] of hearts) if (h.post ? s.sides[h.post.home].out : !h.unit.alive) hearts.delete(k);
    const stations = s.posts.filter(p => p.owner !== side && (p.home < 0 || s.sides[p.home].out) && knows(s, side, p.x, p.y));

    // ---- the scout: the fastest group, looking at the nearest spot nobody of ours has seen
    const fast = mine.filter(u => !TYPES[u.type].air && (u.type === 'flanker' || u.type === 'grazer')).sort((a, b) => a.id - b.id)[0] || null;
    let scout = null;
    if (fast && mine.length > 2) {
      if (scoutAt && knows(s, side, scoutAt.x, scoutAt.y)) scoutAt = null;
      if (!scoutAt) {
        let bd = Infinity;
        for (let y = SCOUT_GRID / 2; y < s.map.h; y += SCOUT_GRID) for (let x = SCOUT_GRID / 2; x < s.map.w; x += SCOUT_GRID) {
          if (knows(s, side, x, y)) continue;
          const d = dist(fast, { x, y }) + 0.3 * dist(home, { x, y });
          if (d < bd) { bd = d; scoutAt = { x, y }; }
        }
      }
      if (scoutAt) scout = fast;
    }

    // ---- the main body and where it is going
    const body = mine.filter(u => u !== scout);
    if (!body.length) body.push(scout), scout = null;
    const cx = body.reduce((n, u) => n + u.x, 0) / body.length, cy = body.reduce((n, u) => n + u.y, 0) / body.length, mid = { x: cx, y: cy };
    const homeLost = homePost && homePost.owner !== side;
    const taking = homePost && homePost.by >= 0 && homePost.by !== side && homePost.prog > 0;
    const threat = foes.filter(u => TYPES[u.type].dps && dist(u, home) < HOME_ALARM).sort((a, b) => dist(a, home) - dist(b, home))[0] || null;
    if (body.length >= STRIKE_AT) striking = true;
    if (body.length <= STRIKE_OFF) striking = false;
    const heart = [...hearts.values()].map(h => h.post || h.unit).sort((a, b) => dist(a, mid) - dist(b, mid))[0] || null;
    const next = stations.map(p => [dist(p, mid) + dist(p, home) + (p.owner >= 0 ? 40 : 0), p]).sort((a, b) => a[0] - b[0])[0];
    let goal, key, strike = false;
    if (homeLost || taking) { goal = home; key = 'home'; }
    else if (threat && dist(mid, home) < 170) { goal = threat; key = 'threat' + threat.id; }
    else if (striking && heart) { goal = heart; key = 'heart' + (heart.kind ? 'p' : 'u') + heart.id; strike = true; }
    else if (next) { goal = next[1]; key = 'post' + next[1].id; }
    else if (heart) { goal = heart; key = 'heart' + (heart.kind ? 'p' : 'u') + heart.id; strike = true; }
    else if (scoutAt) { goal = scoutAt; key = 'look' + scoutAt.x + ',' + scoutAt.y; }
    else { goal = home; key = 'home'; }

    const go = (u, x, y, k, kind = 'advance') => {
      if (u.pending) return;
      const same = sent.get(u.id) === k && u.order && u.order.x != null && Math.hypot(u.order.x - x, u.order.y - y) < 6;
      if (same || (sent.get(u.id) === k && !u.order && Math.hypot(u.x - x, u.y - y) < 7)) return;
      if (sent.get(u.id) === k && u.target >= 0) return;          // busy fighting on the way there
      sent.set(u.id, k);
      out.push({ side, unit: u.id, kind, x, y });
    };
    if (scout) go(scout, scoutAt.x, scoutAt.y, 'scout' + scoutAt.x + ',' + scoutAt.y, 'move');

    const gd = Math.hypot(goal.x - cx, goal.y - cy) || 1, bx = (cx - goal.x) / gd, by = (cy - goal.y) / gd;      // from the goal back toward us
    const core = goal.type && (TYPES[goal.type].core || TYPES[goal.type].home);            // going for a nest: shoot it, do not stand on it
    const spread = n => ((n % 2) ? 1 : -1) * (6 + 7 * Math.floor(n / 2));
    let li = 0, si = 0, fi = 0;
    for (const u of body) {
      const T = TYPES[u.type];
      if (core && dist(u, goal) < (u.type === 'siege' ? 46 : 60) && !(u.type === 'siege' && dist(u, goal) < 22)) {
        if (u.pending || (u.order && u.order.kind === 'attack' && u.order.target === goal.id) || u.focus === goal.id) continue;
        sent.set(u.id, key + '!'); out.push({ side, unit: u.id, kind: 'attack', target: goal.id });
        continue;
      }
      let back, across;
      if (feral) { back = T.range > 6 ? 10 : 0; across = spread(li++) * 0.9; }
      else if (u.type === 'siege' || u.type === 'sentinel') { back = core ? 40 : 24; across = spread(si++); }
      else if (u.type === 'line') { back = core ? 20 : 0; across = spread(li++) * (core ? 1 : 0.6); }
      else { back = core ? 30 : 12; across = spread(fi++) * 1.6; }
      go(u, goal.x + bx * back - by * across, goal.y + by * back + bx * across, key + (strike ? 's' : ''));
    }
    return out;
  };
}
