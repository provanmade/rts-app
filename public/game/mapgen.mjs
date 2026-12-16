// Map generator: a fresh map from a seed, built from the same pieces as the hand-made maps (plateaus with
// ramps, chasms with gaps, pillars) and held to the same rules: everything can be walked to, nothing stands
// in a wall, and no station is an unreasonable walk away. Pure: the same seed and options always give the
// same map, on every device (whole-number random source, no Math.random).
import { createGame, inRift, walkDistance } from './sim.mjs';

// `cap` is the feral limit: tuned by measurement with the stand-in player (see CLAUDE.md, map test 1). Very touchy.
export const SIZES = {
  small: { name: 'Small', w: 240, h: 380, cap: 108, cracks: 0 },
  medium: { name: 'Medium', w: 260, h: 440, cap: 117, cracks: 1 },
  large: { name: 'Large', w: 280, h: 500, cap: 130, cracks: 2 },
};
export const PLANETS = {
  mars: { name: 'Mars', tint: null, plateau2: 0.8, nestHigh: 0.5, pillars: [2, 4], cracks: [1, 3] },
  venus: { name: 'Venus', tint: 'venus', plateau2: 0.6, nestHigh: 0.3, pillars: [1, 3], cracks: [3, 5] },
  ice: { name: 'Ganymede', tint: 'ice', plateau2: 0.4, nestHigh: 0.15, pillars: [4, 6], cracks: [3, 5] },
};
const TRIES = 40;

function source(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const round = v => Math.round(v);

function build(seed, size, planet, plain) {
  const S = SIZES[size], P = PLANETS[planet], W = S.w, H = S.h;
  const rnd = source(seed), R = (a, b) => a + (b - a) * rnd(), I = (a, b) => Math.floor(R(a, b + 1)), side = () => (rnd() < 0.5 ? -1 : 1);
  const home = { x: round(W / 2 + R(-18, 18)), y: H - 28 }, nest = { x: round(W / 2 + R(-28, 28)), y: 30 };
  const s1 = side(), s2 = side();
  const yBar = home.y - R(100, 112), yNest = nest.y + R(60, 68);      // the two barriers
  const fy = f => yBar - 14 - f * (yBar - 14 - (yNest + 22));            // a height in the field between them, 0 near home, 1 near the nest
  const at = (kind, x, y, guard) => ({ kind, x: round(Math.min(W - 26, Math.max(26, x))), y: round(y), owner: 1, guard });

  const posts = [
    at('pump', W / 2 + s1 * W * R(0.27, 0.36), home.y - R(46, 58), ['grazer']),
    at('pump', W / 2 - s1 * W * R(0.27, 0.36), home.y - R(58, 70), ['grazer']),
    at('foundry', W / 2 + R(-0.12, 0.12) * W, fy(R(0.12, 0.3)), ['grazer', 'tender']),
    at('skyport', W / 2 + s2 * W * R(0.3, 0.36), fy(R(0.35, 0.55)), ['grazer', 'drake']),
    at('lab', W / 2 - s2 * W * R(0.2, 0.32), fy(R(0.65, 0.85)), ['grazer', 'tender']),
    at('pump', W / 2 + s2 * W * R(0.24, 0.36), fy(R(0.82, 0.96)), ['hauler']),
  ];
  if (size !== 'small') posts.push(at('pump', W / 2 - s2 * W * R(0.33, 0.4), fy(R(0.28, 0.48)), ['grazer']));
  if (size === 'large') posts.push(at('pump', W / 2 + R(-0.1, 0.1) * W, fy(R(0.55, 0.7)), ['grazer', 'tender']));
  for (let i = 0; i < posts.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(posts[i].x - posts[j].x, posts[i].y - posts[j].y) < 48) return null;

  const shapes = [], keep = [];      // `keep`: circles that pillars and cracks must stay out of
  for (const p of posts) keep.push({ x: p.x, y: p.y, r: 26 });
  keep.push({ x: home.x, y: home.y, r: 48 }, { x: nest.x, y: nest.y, r: 46 });

  // A barrier across the map with gaps in it: chasm stretches, each a slightly crooked line.
  const barrier = (y, gaps, hw, r) => {
    const edges = [-12, ...gaps.flatMap(g => [g - hw, g + hw]), W + 12];
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i], b = edges[i + 1];
      if (b - a < 10) continue;
      const pts = [[a, y + R(-5, 5)]];
      for (let x = a + 34; x < b - 20; x += 34) pts.push([x, y + R(-7, 7)]);
      pts.push([b, y + R(-5, 5)]);
      shapes.push({ kind: 'chasm', line: pts.map(q => [round(q[0]), round(q[1])]), r });
    }
    for (const g of gaps) keep.push({ x: g, y, r: 34 });
  };
  // the landing ground: two gates
  barrier(yBar, [W * R(0.16, 0.36), W * R(0.64, 0.84)], R(22, 28), 5);

  // A plateau: a rough blob with ramps cut into its edge. One that comes near the map's edge runs off it as a shelf.
  const plateau = (c, rad, ramps, name) => {
    const n = 9, poly = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, rr = rad * R(0.92, 1.08);
      let x = c.x + Math.cos(a) * rr * 1.15, y = c.y + Math.sin(a) * rr * 0.9;
      if (x < 24) x = -20; if (x > W - 24) x = W + 20;
      poly.push([round(x), round(y)]);
    }
    shapes.push({ kind: 'high', name, poly });
    for (const a of ramps) {
      const ex = Math.cos(a) * rad * 1.15, ey = Math.sin(a) * rad * 0.9, d = Math.hypot(ex, ey), ux = ex / d, uy = ey / d;
      shapes.push({ kind: 'ramp', line: [[round(c.x + ux * (d - 9)), round(c.y + uy * (d - 9))], [round(c.x + ux * (d + 9)), round(c.y + uy * (d + 9))]], r: 12 });
      keep.push({ x: c.x + ux * (d + 14), y: c.y + uy * (d + 14), r: 24 });
    }
    keep.push({ x: c.x, y: c.y, r: rad * 1.15 + 16 });
  };
  const inward = p => (p.x < W / 2 ? 0 : Math.PI);      // the direction from a station toward the middle of the map
  const sky = posts[3];
  plateau(sky, R(30, 36), [inward(sky) + R(-0.25, 0.25), Math.PI / 2 + R(-0.3, 0.3)], 'the dome');
  if (rnd() < P.plateau2) {
    const p = posts[rnd() < 0.6 ? 4 : 5];
    plateau(p, R(27, 32), [inward(p) + R(-0.3, 0.3), Math.PI / 2 + (p.x < W / 2 ? -1 : 1) * R(0.1, 0.5)], 'the shelf');
  }

  // the nest: on a plateau with three ramps, or behind a great chasm with two bridges
  if (rnd() < P.nestHigh) {
    const ye = round(nest.y + R(48, 56));
    shapes.push({ kind: 'high', name: 'the nest plateau', poly: [[-20, -20], [W + 20, -20], [W + 20, ye + round(R(-6, 6))], [round(W / 2), ye + round(R(-4, 8))], [-20, ye + round(R(-6, 6))]] });
    for (const f of [R(0.14, 0.26), R(0.42, 0.58), R(0.74, 0.86)]) {
      const x = round(W * f);
      shapes.push({ kind: 'ramp', line: [[x, ye - 12], [x, ye + 12]], r: 12 });
      keep.push({ x, y: ye, r: 32 });
    }
  } else barrier(yNest, [W * R(0.14, 0.3), W * R(0.7, 0.86)], R(22, 26), 6);

  if (!plain) {
    const clear = (x, y, pad) => x > 16 && x < W - 16 && y > yNest + 14 && y < home.y - 40 && Math.abs(y - yBar) > 16 + pad && keep.every(k => Math.hypot(k.x - x, k.y - y) > k.r + pad);
    // pillars: high ground with no way up
    for (let i = I(P.pillars[0], P.pillars[1]), tries = 0; i > 0 && tries < 200; tries++) {
      const x = R(20, W - 20), y = R(yNest + 16, home.y - 44), r = R(5.5, 7.5);
      if (!clear(x, y, r)) continue;
      shapes.push({ kind: 'high', line: [[round(x), round(y)], [round(x + R(-3, 3)), round(y + R(2, 5))]], r: Math.round(r * 2) / 2 });
      keep.push({ x, y, r: r + 20 }); i--;
    }
    // cracks: short chasms out in the open
    for (let i = I(P.cracks[0], P.cracks[1]) + S.cracks, tries = 0; i > 0 && tries < 300; tries++) {
      const x = R(16, W - 16), y = R(yNest + 18, home.y - 46), a = R(0, Math.PI), len = R(14, 34);
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len * 0.6, xm = (x + x2) / 2, ym = (y + y2) / 2;
      if (!clear(x, y, 5) || !clear(x2, y2, 5) || !clear(xm, ym, 5)) continue;
      shapes.push({ kind: 'chasm', line: [[round(x), round(y)], [round(x2), round(y2)]], r: 5 });
      keep.push({ x, y, r: 26 }, { x: x2, y: y2, r: 26 }, { x: xm, y: ym, r: 26 }); i--;
    }
  }

  // Ramps are painted last so they always cut through whatever high ground they touch.
  shapes.sort((a, b) => (a.kind === 'ramp') - (b.kind === 'ramp'));
  const creatures = [
    { type: 'nest', x: nest.x, y: nest.y },
    ...[[-22, 22, 'grazer'], [0, 26, 'grazer'], [22, 22, 'grazer'], [-12, 15, 'tender'], [12, 15, 'hauler'], [0, 13, 'grazer']].map(([dx, dy, type]) => ({ type, x: nest.x + dx, y: nest.y + dy })),
  ];
  for (const p of posts) p.guard.forEach((type, i) => creatures.push({ type, x: p.x + i * 9, y: p.y - i * 6 }));
  return {
    key: 'random', seed, size, planet, name: `${P.name} survey ${String(seed % 10000).padStart(4, '0')}`,
    blurb: `${S.name} map on ${P.name}, made for this game.`,
    w: W, h: H, timeCap: 20 * 60, spawnCap: S.cap, tint: P.tint,
    posts: [{ kind: 'base', x: home.x, y: home.y, owner: 0 }, ...posts.map(({ kind, x, y, owner }) => ({ kind, x, y, owner }))],
    mechs: [[-16, -24, 'line'], [16, -24, 'line'], [-12, -10, 'siege'], [12, -10, 'siege'], [-38, -16, 'flanker'], [38, -16, 'flanker']].map(([dx, dy, type]) => ({ type, x: home.x + dx, y: home.y + dy })),
    creatures, ridges: [], rifts: [],
    terrain: { wobble: 4, grain: 22, shapes },
  };
}

// What is wrong with a map, or '' if it is fit to play.
export function mapFault(M) {
  const s = createGame({ seed: 1, map: M });
  const home = s.posts.find(p => p.home === 0), nest = s.units.find(u => u.type === 'nest');
  for (const p of s.posts) {
    if (inRift(s, p, 8)) return `${p.kind} at ${p.x},${p.y} is in a wall`;
    if (p === home) continue;
    const walk = walkDistance(s, p, home), straight = Math.hypot(p.x - home.x, p.y - home.y);
    if (!(walk < Infinity)) return `${p.kind} at ${p.x},${p.y} cannot be reached`;
    if (walk > straight * 1.9 + 40) return `${p.kind} at ${p.x},${p.y} is too long a walk (${Math.round(walk)} for ${Math.round(straight)})`;
  }
  const first = Math.min(...s.posts.filter(p => p !== home).map(p => walkDistance(s, p, home)));
  if (first > 110) return 'no station near the landing site';
  const toNest = walkDistance(s, nest, home), flat = Math.hypot(nest.x - home.x, nest.y - home.y);
  if (!(toNest < Infinity)) return 'the nest cannot be reached';
  if (toNest > flat * 1.6) return 'the nest is too long a walk';
  for (const u of s.units) if (u.type !== 'nest' && inRift(s, u, 3)) return `a ${u.type} battalion starts in a wall`;
  return '';
}

// A map for this seed: the first of a run of candidates that passes every check.
export function generateMap(seed, { size = 'medium', planet = 'mars' } = {}) {
  if (!SIZES[size]) size = 'medium';
  if (!PLANETS[planet]) planet = 'mars';
  seed = (seed >>> 0) || 1;
  let last = null;
  for (let i = 0; i < TRIES * 2; i++) {
    const M = build((Math.imul(seed, 2654435761) + i * 7919) >>> 0, size, planet, i >= TRIES);      // the second half of the tries leave out pillars and cracks
    if (!M) continue;
    M.seed = seed; M.name = `${PLANETS[planet].name} survey ${String(seed % 10000).padStart(4, '0')}`; M.tries = i + 1;
    last = M;
    if (!mapFault(M)) return M;
  }
  return last;
}

// ---- Skirmish maps: two to four sides, each with the same ground in front of it. One player's share of the
// map is made, then turned about the centre for the others (half a turn for two sides on a tall map, quarter
// turns on a square one for three or four), so no start is better than another. Stations begin empty.
// `sides` lists what each side is: 'mech' (a landing site and six battalions) or 'feral' (a nest and its packs).
export const SQUARE = { small: 340, medium: 380, large: 420 };
export const SKIRMISH_CAP = 34;      // ferals a nest's side may have before it holds any station (each station adds SKIRMISH_ROOM)

function buildSkirmish(seed, sides, size, planet, plain) {
  const P = PLANETS[planet], n = sides.length, four = n > 2;
  const W = four ? SQUARE[size] : SIZES[size].w, H = four ? SQUARE[size] : SIZES[size].h, cx = W / 2, cy = H / 2;
  const rnd = source(seed), R = (a, b) => a + (b - a) * rnd(), I = (a, b) => Math.floor(R(a, b + 1)), sgn = () => (rnd() < 0.5 ? -1 : 1);
  const turns = four ? 4 : 2;
  const turn = (q, k) => { let x = q[0], y = q[1]; for (let i = 0; i < k; i++) { if (four) { const nx = W - y; y = x; x = nx; } else { x = W - x; y = H - y; } } return [x, y]; };
  const home = four ? [46, H - 46] : [round(cx + R(-18, 18)), H - 28];
  const D = Math.hypot(cx - home[0], cy - home[1]), fx = (cx - home[0]) / D, fy = (cy - home[1]) / D, dirC = Math.atan2(fy, fx);
  const local = (fwd, lat) => [home[0] + fx * fwd - fy * lat, home[1] + fy * fwd + fx * lat];      // a spot `fwd` toward the middle and `lat` to the side
  const polar = (d, a) => [home[0] + Math.cos(dirC + a) * d, home[1] + Math.sin(dirC + a) * d];
  const fit = q => [round(Math.min(W - 26, Math.max(26, q[0]))), round(Math.min(H - 26, Math.max(26, q[1])))];
  const s2 = sgn(), Rb = R(98, 108), wide = four ? Math.PI / 4 : Math.PI / 2;

  // this side's own stations
  const own = [
    ['pump', polar(R(62, 76), four ? R(0.55, 0.7) : R(0.95, 1.25))],
    ['pump', polar(R(62, 76), -(four ? R(0.55, 0.7) : R(0.95, 1.25)))],
    ['foundry', local(Math.min(D - 66, Rb + R(22, 34)), four ? R(-10, 10) : s2 * R(0.1, 0.2) * W)],
    // Two sides: a lab and a skyport each, the skyport furthest forward, on the other flank from the lab.
    // Three or four: there is less room, so each side's skyport stands on the border with a neighbour and the one lab is on the dome.
    four ? ['skyport', [home[0] + R(40, 56), cy + R(-10, 10)]] : ['lab', local(D * R(0.62, 0.74), -s2 * W * R(0.28, 0.34))],
  ];
  if (!four) own.push(['skyport', local(D * R(0.84, 0.9), s2 * W * R(0.32, 0.38))]);
  if (size === 'large') own.push(['pump', local(D * R(0.68, 0.74), -s2 * R(34, 46))]);
  const posts = [];
  for (let k = 0; k < turns; k++) for (const [kind, q] of own) { const t = fit(turn(q, k)); posts.push({ kind, x: t[0], y: t[1] }); }
  posts.push({ kind: four ? 'lab' : 'pump', x: round(cx), y: round(cy) });      // the dome in the middle: an extractor for two sides, the only lab for more
  const starts = []; for (let k = 0; k < turns; k++) { const t = turn(home, k); starts.push({ x: round(t[0]), y: round(t[1]) }); }
  for (let i = 0; i < posts.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(posts[i].x - posts[j].x, posts[i].y - posts[j].y) < 48) return null;

  const shapes = [], keep = [];
  for (const p of posts) keep.push({ x: p.x, y: p.y, r: 26 });
  for (const s of starts) keep.push({ x: s.x, y: s.y, r: 48 });
  const all = (shape, pts, key = 'line') => { for (let k = 0; k < turns; k++) shapes.push({ ...shape, [key]: pts.map(q => turn(q, k).map(round)) }); };
  const hold = (q, r) => { for (let k = 0; k < turns; k++) { const t = turn(q, k); keep.push({ x: t[0], y: t[1], r }); } };

  // the home ground: a chasm in an arc round the start, with two gates
  const gates = [wide * R(0.4, 0.7), -wide * R(0.4, 0.7)], hw = R(22, 27) / Rb;
  let run = [];
  const end = () => { if (run.length > 1) all({ kind: 'chasm', r: 5 }, run); run = []; };
  for (let a = -Math.PI; a <= Math.PI; a += 30 / Rb) {
    const q = polar(Rb + R(-5, 5), a), inside = q[0] > -14 && q[0] < W + 14 && q[1] > -14 && q[1] < H + 14;
    if (!inside || gates.some(g => Math.abs(a - g) < hw)) end(); else run.push(q);
  }
  end();
  for (const g of gates) hold(polar(Rb, g), 34);

  // A plateau: a rough blob with ramps cut into its edge.
  const blob = (c, rad) => { const poly = []; for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, rr = rad * R(0.92, 1.08); poly.push([c[0] + Math.cos(a) * rr * 1.08, c[1] + Math.sin(a) * rr]); } return poly; };
  const ramp = (c, rad, a) => { const d = rad * 1.04, ux = Math.cos(a), uy = Math.sin(a); return [[c[0] + ux * (d - 9), c[1] + uy * (d - 9)], [c[0] + ux * (d + 9), c[1] + uy * (d + 9)]]; };
  // the dome in the middle, with a station on top and a ramp facing every start
  const domeR = R(29, 34), j = R(-0.3, 0.3);
  shapes.push({ kind: 'high', name: 'the dome', poly: blob([cx, cy], domeR).map(q => q.map(round)) });
  for (let k = 0; k < turns; k++) { const a = dirC + Math.PI + j + k * (four ? Math.PI / 2 : Math.PI); shapes.push({ kind: 'ramp', line: ramp([cx, cy], domeR, a).map(q => q.map(round)), r: 12 }); keep.push({ x: cx + Math.cos(a) * (domeR + 16), y: cy + Math.sin(a) * (domeR + 16), r: 24 }); }
  keep.push({ x: cx, y: cy, r: domeR * 1.1 + 16 });
  // sometimes each lab (with more than two sides: each skyport) stands on a shelf of its own
  if (rnd() < P.plateau2 * 0.7) {
    const c = own[3][1], rad = R(26, 30), toHome = Math.atan2(home[1] - c[1], home[0] - c[0]), toMid = Math.atan2(cy - c[1], cx - c[0]);
    all({ kind: 'high', name: 'the shelf' }, blob(c, rad), 'poly');
    for (const a of [toHome + R(-0.25, 0.25), toMid + R(-0.25, 0.25)]) { all({ kind: 'ramp', r: 12 }, ramp(c, rad, a)); hold([c[0] + Math.cos(a) * (rad + 16), c[1] + Math.sin(a) * (rad + 16)], 24); }
    hold(c, rad * 1.1 + 16);
  }

  if (!plain) {
    const mine = (x, y) => { const d0 = Math.hypot(x - home[0], y - home[1]); for (let k = 1; k < turns; k++) { const t = turn(home, k); if (Math.hypot(x - t[0], y - t[1]) < d0) return false; } return true; };
    const clear = (x, y, pad) => x > 16 && x < W - 16 && y > 16 && y < H - 16 && mine(x, y) && Math.abs(Math.hypot(x - home[0], y - home[1]) - Rb) > 18 + pad && keep.every(k => Math.hypot(k.x - x, k.y - y) > k.r + pad);
    const share = four ? 0.6 : 1;      // a quarter of a square map is smaller than half of a tall one
    for (let i = Math.max(1, Math.round(I(P.pillars[0], P.pillars[1]) * share / 2)), tries = 0; i > 0 && tries < 300; tries++) {
      const x = R(20, W - 20), y = R(20, H - 20), r = R(5.5, 7.5);
      if (!clear(x, y, r)) continue;
      all({ kind: 'high', r: Math.round(r * 2) / 2 }, [[x, y], [x + R(-3, 3), y + R(2, 5)]]);
      hold([x, y], r + 20); i--;
    }
    for (let i = Math.max(1, Math.round((I(P.cracks[0], P.cracks[1]) + SIZES[size].cracks) * share / 2)), tries = 0; i > 0 && tries < 400; tries++) {
      const x = R(16, W - 16), y = R(16, H - 16), a = R(0, Math.PI), len = R(14, 34);
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len, xm = (x + x2) / 2, ym = (y + y2) / 2;
      if (!clear(x, y, 5) || !clear(x2, y2, 5) || !clear(xm, ym, 5)) continue;
      all({ kind: 'chasm', r: 5 }, [[x, y], [x2, y2]]);
      hold([x, y], 26); hold([x2, y2], 26); hold([xm, ym], 26); i--;
    }
  }
  shapes.sort((a, b) => (a.kind === 'ramp') - (b.kind === 'ramp'));

  // who starts where: side 0 (the player) at the first start, the others spread as far apart as the map allows
  const order = n === 3 ? [0, 1, 2] : n === 2 ? [0, four ? 2 : 1] : [0, 1, 2, 3];
  const MECHS = [[24, -16, 'line'], [24, 16, 'line'], [10, -12, 'siege'], [10, 12, 'siege'], [16, -38, 'flanker'], [16, 38, 'flanker']];
  const PACKS = [[22, -22, 'grazer'], [26, 0, 'grazer'], [22, 22, 'grazer'], [15, -12, 'tender'], [15, 12, 'hauler'], [13, 0, 'grazer']];
  const bases = [], armies = [];
  sides.forEach((kind, i) => {
    const k = order[i], put = (fwd, lat) => turn(local(fwd, lat), k);
    if (kind === 'feral') armies.push([{ type: 'nest', x: starts[k].x, y: starts[k].y }, ...PACKS.map(([f, l, type]) => { const q = put(f, l); return { type, x: q[0], y: q[1] }; })]);
    else { bases.push({ kind: 'base', x: starts[k].x, y: starts[k].y, owner: i }); armies.push([{ type: 'hq', x: starts[k].x, y: starts[k].y }, ...MECHS.map(([f, l, type]) => { const q = put(f, l); return { type, x: q[0], y: q[1] }; })]); }
  });
  return {
    key: 'skirmish', skirmish: true, seed, size, planet, kinds: sides.slice(), starts: order.slice(0, n).map(k => starts[k]),
    name: `${P.name} skirmish ${String(seed % 10000).padStart(4, '0')}`,
    blurb: `${n} sides on ${P.name}. Nobody knows the ground.`,
    w: W, h: H, timeCap: 30 * 60, spawnCap: SKIRMISH_CAP, tint: P.tint,
    posts: [...bases, ...posts], armies, ridges: [], rifts: [],
    terrain: { wobble: 4, grain: 22, shapes },
  };
}

// What is wrong with a skirmish map, or '' if it is fit to play.
export function skirmishFault(M) {
  const s = createGame({ seed: 1, map: M });
  for (const p of s.posts) if (inRift(s, p, 8)) return `${p.kind} at ${p.x},${p.y} is in a wall`;
  for (const u of s.units) if (inRift(s, u, u.type === 'nest' || u.type === 'hq' ? 8 : 3)) return `a ${u.type} starts in a wall`;
  for (const a of M.starts) {
    let near = Infinity;
    for (const p of s.posts) {
      if (p.kind === 'base') continue;
      const walk = walkDistance(s, p, a), straight = Math.hypot(p.x - a.x, p.y - a.y);
      if (!(walk < Infinity)) return `${p.kind} at ${p.x},${p.y} cannot be reached`;
      if (walk > straight * 1.9 + 50) return `${p.kind} at ${p.x},${p.y} is too long a walk`;
      near = Math.min(near, walk);
    }
    if (near > 110) return 'no station near a start';
    for (const b of M.starts) if (b !== a) { const walk = walkDistance(s, b, a); if (!(walk < Infinity) || walk > Math.hypot(b.x - a.x, b.y - a.y) * 1.7 + 60) return 'two starts are too long a walk apart'; }
  }
  return '';
}

export function generateSkirmish(seed, { sides = ['mech', 'feral'], size = 'medium', planet = 'mars' } = {}) {
  if (!SIZES[size]) size = 'medium';
  if (!PLANETS[planet]) planet = 'mars';
  sides = sides.slice(0, 4); if (sides.length < 2) sides = ['mech', 'feral'];
  seed = (seed >>> 0) || 1;
  let last = null;
  for (let i = 0; i < TRIES * 2; i++) {
    const M = buildSkirmish((Math.imul(seed, 2654435761) + i * 7919) >>> 0, sides, size, planet, i >= TRIES);
    if (!M) continue;
    M.seed = seed; M.name = `${PLANETS[planet].name} skirmish ${String(seed % 10000).padStart(4, '0')}`; M.tries = i + 1;
    last = M;
    if (!skirmishFault(M)) return M;
  }
  return last;
}
