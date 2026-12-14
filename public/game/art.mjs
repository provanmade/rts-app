// Drawing for units, in the look Ben chose on 2026-12-13: worn painted steel plate with a dark
// outline, a sloped face cut along every plate edge, and a hard low-sun shadow. Creatures are
// dark hide and bone-coloured shell with glowing mesh. Everything is drawn in code.
//
// Nothing here knows about the rules. The caller says what to draw:
//   drawShadow(ctx, kind, o)   then   drawBody(ctx, kind, o)      (or drawUnit for both)
// with ctx already set up so that one unit of length is one map unit, and
//   o = { x, y, f, px, t, moving, firing, deploy, seed, livery, team }
//     f       facing in radians, 0 = along +x (the game's convention)
//     px      device pixels per map unit right now (zoom × screen density)
//     t       seconds, for animation;  seed: any whole number per individual
//     deploy  siege mechs only, 0 travelling to 1 set up
// Draw every shadow before any body, or shadows fall on top of neighbours.
//
// Level of detail. Small individuals are drawn once into a little picture per kind, direction
// (16), walk frame (6) and size step, then stamped: one stamp for the shadow, one for the body.
// Below about a third of a device pixel per design unit the fine wear, chips and panel lines are
// left out and the team stripe is made wider, because they only turn to noise. Above about 1.2
// (close-ups) the unit is drawn live with its exact pose.
//
// Rule learned on the study page: every surface detail is positioned from its own part, never
// from the unit's centre, or it slides when the part moves.

const TAU = Math.PI * 2;
const SUN = [-0.6, -0.8];      // points at the sun, on the map (top left)
const SHADOW = 26.5;           // shadow length in design units for a full-height part
const ND = 16, NF = 8, NA = 24;         // directions and walk frames kept as pictures

export function rng(seed) { let s = seed | 0; return () => { let t = (s = (s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const box = (cx, cy, w, h, c = 3) => { const x = w / 2, y = h / 2; return [[cx - x + c, cy - y], [cx + x - c, cy - y], [cx + x, cy - y + c], [cx + x, cy + y - c], [cx + x - c, cy + y], [cx - x + c, cy + y], [cx - x, cy + y - c], [cx - x, cy - y + c]]; };
const oval = (cx, cy, rx, ry, n = 12) => { const o = []; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * TAU / n; o.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); } return o; };
const path = (g, pts, dx = 0, dy = 0) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0] + dx, p[1] + dy) : g.moveTo(p[0] + dx, p[1] + dy))); g.closePath(); };
const bbox = pts => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } return [x0, y0, x1, y1]; };
const mid = pts => [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
const inset = (pts, f) => { const [cx, cy] = mid(pts); return pts.map(q => [cx + (q[0] - cx) * f, cy + (q[1] - cy) * f]); };
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(v * f)))).join(',')})`; };
const frac = v => v - Math.floor(v);
const ell = (g, cx, cy, rx, ry) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); };
// light across a rounded form: bright on the sun's side
function lit(g, cx, cy, r, S, hex, hi = 1.45, lo = 0.5) {
  const gr = g.createLinearGradient(cx + S[0] * r, cy + S[1] * r, cx - S[0] * r, cy - S[1] * r);
  gr.addColorStop(0, shade(hex, hi)); gr.addColorStop(0.5, hex); gr.addColorStop(1, shade(hex, lo));
  return gr;
}

export const TEAMS = {
  blue: { paint: '#408abc', light: '#9fe3ff', glow: '#58c4f6' },
  orange: { paint: '#d0662a', light: '#ffd2a0', glow: '#ff8a3c' },
  green: { paint: '#4f9a45', light: '#c6f5b4', glow: '#7bd66a' },      // third and fourth sides in a skirmish (added by the gameplay session)
  violet: { paint: '#8a5cc0', light: '#e3ccff', glow: '#c58cf2' },
  grey: { paint: '#7d8288', light: '#d9dde0', glow: '#9aa0a6' },
};

// Three paint schemes for the same machines. Ben likes all three; they can tell two mech sides apart.
export const LIVERIES = {
  steel: {
    name: 'Bare steel', wear: 1, chipSkip: 0.45, rustShare: 0.3, chip: ['rgba(176,182,188,.8)', 'rgba(118,62,34,.85)'], dust: 'rgba(150,92,62,.3)', number: 'rgba(225,228,230,.42)',
    tone: { thigh: ['#59606a', '#2c3036'], foot: ['#4c5157', '#24272b'], leg: ['#2e3135', '#17191b'], barrel: ['#2e3135', '#131416'], pod: ['#5d646b', '#30353a'], hull: ['#68707a', '#33383f'], head: ['#4b5158', '#24282c'], pack: ['#3f444a', '#1f2226'] },
  },
  drab: {
    name: 'Desert drab', wear: 0.8, chipSkip: 0.5, rustShare: 0.2, chip: ['rgba(92,96,100,.85)', 'rgba(110,58,32,.85)'], dust: 'rgba(150,92,62,.38)', number: 'rgba(40,34,26,.6)', paint: true,
    tone: { thigh: ['#8d7d5f', '#4a4030'], foot: ['#7d6f55', '#3f3729'], leg: ['#35312b', '#1a1815'], barrel: ['#33312e', '#151413'], pod: ['#9a8864', '#514632'], hull: ['#b09a72', '#62533a'], head: ['#6f6450', '#39332a'], pack: ['#7b6d52', '#3d3528'] },
  },
  gunmetal: {
    name: 'Scorched gunmetal', wear: 0.9, chipSkip: 0.6, rustShare: 0.45, chip: ['rgba(150,156,162,.75)', 'rgba(126,60,28,.85)'], dust: 'rgba(120,74,50,.3)', number: 'rgba(225,228,230,.28)', lights: true, thin: true,
    rim: ['rgba(226,214,194,.8)', 'rgba(160,150,136,.5)'],
    tone: { thigh: ['#343a41', '#16181b'], foot: ['#2b2e32', '#121315'], leg: ['#1b1d1f', '#0c0d0e'], barrel: ['#17181a', '#070708'], pod: ['#383e45', '#181b1e'], hull: ['#3d444c', '#191c20'], head: ['#2b2f34', '#111315'], pack: ['#24272b', '#0f1012'] },
  },
};

let wearTex = null;
function wearCanvas() {
  if (wearTex) return wearTex;
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rng(11);
  for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.16})`; g.beginPath(); g.ellipse(r() * n, r() * n, 4 + r() * 12, 3 + r() * 8, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 1300; i++) { g.fillStyle = `rgba(${r() < 0.6 ? '0,0,0' : '170,110,78'},${0.06 + r() * 0.2})`; g.fillRect(r() * n, r() * n, 1 + r() * 1.6, 1 + r() * 1.6); }
  for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(122,62,30,${0.18 + r() * 0.22})`; g.lineWidth = 1 + r() * 2.2; const x = r() * n, y = r() * n; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y + 8 + r() * 18); g.stroke(); }
  for (let i = 0; i < 12; i++) { g.strokeStyle = `rgba(200,205,210,${0.12 + r() * 0.14})`; g.lineWidth = 0.6; const x = r() * n, y = r() * n, a = r() * 6.3, l = 4 + r() * 10; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  return (wearTex = c);
}

// Mars ground as a repeating tile, for anything that wants it before the terrain painter exists.
let groundTex = null;
export function groundTile() {
  if (groundTex) return groundTex;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), r = rng(3);
  g.fillStyle = '#4a2f24'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '25,14,10' : '150,98,70'},${0.05 + r() * 0.12})`; const s = 0.6 + r() * 2.2; g.fillRect(r() * n, r() * n, s, s); }
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(30,18,13,${0.25 + r() * 0.3})`; g.beginPath(); g.ellipse(r() * n, r() * n, 1.5 + r() * 4, 1 + r() * 3, r() * 3, 0, 7); g.fill(); }
  return (groundTex = c);
}

// ---------- the mechs, as lists of flat plates facing up the page ----------
// Plate fields: name (which tone), pts, low (legs: short shadow, dusty), band [from top, height] or
// bandB [from bottom, height] (team stripe), paint (painted team colour in the drab scheme), detail (hull fittings).
// pose: { w walk phase in radians, moving, k [recoil per gun 0..1], d deploy 0..1, breathe }
function buildLine(p) {      // legs stay where they are; everything above the hips turns to aim
  const stride = p.moving ? Math.sin(p.w) * 11 : 0, hy = p.moving ? Math.sin(p.w * 2) * 1.1 : 0, hx = p.moving ? Math.sin(p.w) * 1.3 : p.shuf * 0.8;
  const [kL, kR] = p.k, P = [], T = { top: true };
  for (const sx of [-1, 1]) {
    const st = stride * sx - Math.max(0, p.shuf * sx) * 3.5;      // standing, it shifts a foot now and then
    P.push({ name: 'foot', pts: box(sx * 31, 2 + st * 1.25, 17, 30, 5), low: true });
    P.push({ name: 'leg', pts: box(sx * 23, 1 + st * 0.5, 12, 12, 2), low: true });
    P.push({ name: 'thigh', pts: box(sx * 30 + hx * 0.5, 1 + st * 0.35 + hy, 15, 19, 4), band: [5, 5.5], paint: true });
  }
  for (const [sx, k] of [[-1, kL], [1, kR]]) {
    P.push({ ...T, name: 'barrel', pts: box(sx * 9 + hx, -40 + hy + k * 6, 4.2, 22, 1) });
    P.push({ ...T, name: 'barrel', pts: box(sx * 15 + hx, -38 + hy + k * 6, 4.2, 20, 1) });
  }
  P.push({ ...T, name: 'hull', pts: [[-12, -27], [12, -27], [20, -16], [20, 17], [13, 27], [-13, 27], [-20, 17], [-20, -16]].map(q => [q[0] + hx, q[1] + hy]), bandB: [20, 4.5], detail: true });
  for (const [sx, k] of [[-1, kL], [1, kR]]) P.push({ ...T, name: 'pod', pts: box(sx * 12 + hx, -21 + hy + k * 2.5, 13, 17, 3), paint: true });
  P.push({ ...T, name: 'head', pts: [[-4.5, -17], [4.5, -17], [6, -6], [-6, -6]].map(q => [q[0] + hx, q[1] + hy]) });
  P.push({ ...T, name: 'pack', pts: box(hx, 20 + hy, 22, 11, 3) });
  return { P, aim: Math.max(-1.1, Math.min(1.1, p.aim + p.look * 0.4)), pivot: [0, 0], sensor: [hx - 3.5 + p.look * 1.5, hy - 14.5, 7, 1.8], lights: [[hx - 16, hy + 12, 9, 2.4], [hx + 7, hy + 12, 9, 2.4]], flash: [[-12 + hx, -53 + hy, 1], [12 + hx, -53 + hy, 1]] };
}
// Siege: a self-propelled gun on tracks. Set up (d = 1), four stabilising legs swing out from the ends
// of the hull and plant broad spades, and the barrel runs out to twice its length.
const ROD = ['#aab0b6', '#565b60'], BRASS = ['#b89a54', '#6e5a2c'];
const place = (pts, x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(q => [x + q[0] * c - q[1] * s, y + q[0] * s + q[1] * c]); };
const strut = (x1, y1, x2, y2, w) => { const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2; return [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]]; };
const TRACK = ['#43474b', '#16181a'];
function buildSiege(p) {      // tracked; the four stabilising legs stay folded against the hull until it sets up
  const d = p.d, k = p.k[0], P = [], run = p.moving && d < 0.05, tread = run ? 4 - frac(p.w / TAU * 3) * 4 : 0, hy = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {      // stabilisers: folded across the ends when travelling, swung out and planted when set up
    const mx = sx * 11, my = sy * 31, fx = sx * (5 + 35 * d), fy = sy * (35.5 + 11 * d);
    const kx = mx + (fx - mx) * 0.55, ky = my + (fy - my) * 0.55;
    P.push({ name: 'foot', pts: place(box(0, 0, 5 + 8 * d, 9 + 13 * d, 2.5), fx, fy, Math.atan2(fy - my, fx - mx)), low: true });
    P.push({ name: 'leg', pts: strut(mx, my, fx, fy, 5.5), low: true, cut: 0.5 });
    if (d > 0.15) P.push({ name: 'rod', tone: ROD, pts: strut(sx * 4, sy * 30, kx, ky, 2.6), low: true, cut: 0.4 });
    P.push({ name: 'head', pts: oval(mx, my, 4.2, 4.2, 8), h: 0.5, cut: 0.5 });
  }
  for (const sx of [-1, 1]) {
    P.push({ name: 'foot', tone: TRACK, pts: box(sx * 20.5, 0, 12, 62, 3), low: true, tread, cut: 0.9 });      // track
    P.push({ name: 'thigh', pts: box(sx * 20.5, 2, 13, 34, 2.5), band: [5, 4.5], paint: true, cut: 0.6 });      // track guard
  }
  const L = 34 + 36 * d, by = -16 + k * 8;
  P.push({ top: true, name: 'barrel', pts: box(0, by - L / 2, 6, L, 1.5) });
  P.push({ top: true, name: 'barrel', pts: box(0, by - L * 0.2, 9.5, L * 0.4, 2), cut: 0.55 });
  P.push({ top: true, name: 'head', pts: box(0, by - L * 0.62, 11, 9, 3) });      // fume extractor
  P.push({ top: true, name: 'head', pts: box(0, by - L + 8, 12, 4.5, 1.5) });      // muzzle brake, two baffles
  P.push({ top: true, name: 'head', pts: box(0, by - L + 1.5, 13.5, 5, 2) });
  for (const sx of [-1, 1]) P.push({ top: true, name: 'rod', tone: ROD, pts: box(sx * 7.5, -25 + k * 2, 3.4, 16, 1), cut: 0.4 });      // recoil cylinders
  P.push({ name: 'hull', pts: [[-11, -30], [11, -30], [15, -24], [15, 26], [11, 32], [-11, 32], [-15, 26], [-15, -24]], bandB: [13, 4] });
  P.push({ name: 'pack', pts: box(0, 23, 24, 11, 2), cut: 0.8 });      // engine deck
  for (const i of [-1, 0, 1]) P.push({ name: 'shell', tone: BRASS, pts: oval(i * 7, 23, 2.8, 2.8, 6), cut: 0.5 });      // ready rounds
  P.push({ top: true, name: 'pod', pts: [[-9, -22], [9, -22], [13.5, -12], [13.5, 6], [9, 12], [-9, 12], [-13.5, 6], [-13.5, -12]].map(q => [q[0], q[1] + k * 2]), paint: true, cut: 0.62 });      // turret
  P.push({ top: true, name: 'head', pts: box(0, -21 + k * 3, 14, 8, 2) });      // mantlet
  P.push({ top: true, name: 'head', pts: oval(-6, 2 + k * 2, 4.5, 4.5, 8), cut: 0.6 });      // hatch
  P.push({ top: true, name: 'leg', pts: box(6.5, -3 + k * 2, 6, 7, 1) });      // sight
  return { P, aim: p.aim + (p.k[0] > 0 ? 0 : p.look * 0.3), pivot: [0, -5], fixedLights: true, sensor: [4.3, -4 + k * 2, 4.4, 1.6], lights: [[-13, 11, 6, 2.2], [7, 11, 6, 2.2]], flash: [[0, by - L - 6, 1.9]] };
}
// Flanker: narrow, long-legged, built to run. Big stride, slim arrowhead hull, tail fin.
function buildFlanker(p) {      // restless when standing: it rocks from foot to foot
  const stride = p.moving ? Math.sin(p.w) * 15 : 0, hy = p.moving ? Math.sin(p.w * 2) * 1.6 - 1 : 0, hx = p.moving ? Math.sin(p.w) * 1.6 : p.shuf * 1.2;
  const [kL, kR] = p.k, P = [], T = { top: true };
  for (const sx of [-1, 1]) {
    const st = stride * sx - Math.max(0, p.shuf * sx) * 4.5;
    P.push({ name: 'foot', pts: box(sx * 19, 7 + st * 1.2, 8, 25, 3), low: true });
    P.push({ name: 'leg', pts: box(sx * 14, 3 + st * 0.5, 9, 9, 2), low: true });
    P.push({ name: 'thigh', pts: box(sx * 17 + hx * 0.5, st * 0.3 + hy, 10.5, 15, 3), band: [4, 4], paint: true });
    P.push({ ...T, name: 'pack', pts: box(sx * 6 + hx, 24 + hy, 7, 9, 2) });      // thrusters
  }
  for (const [sx, k] of [[-1, kL], [1, kR]]) P.push({ ...T, name: 'barrel', pts: box(sx * 5.5 + hx, -33 + hy + k * 4, 3, 15, 1) });
  P.push({ ...T, name: 'hull', pts: [[0, -31], [8, -20], [12, 2], [8, 22], [-8, 22], [-12, 2], [-8, -20]].map(q => [q[0] + hx, q[1] + hy]), bandB: [13, 3.5] });
  P.push({ ...T, name: 'head', pts: [[-3.5, -18], [3.5, -18], [5, -8], [-5, -8]].map(q => [q[0] + hx, q[1] + hy]) });
  P.push({ ...T, name: 'pod', pts: [[-2.2, 2], [2.2, 2], [3.4, 19], [-3.4, 19]].map(q => [q[0] + hx, q[1] + hy]), paint: true });      // tail fin
  return { P, aim: Math.max(-1.3, Math.min(1.3, p.aim + p.look * 0.5)), pivot: [0, 0], sensor: [hx - 2.6 + p.look * 1.2, hy - 16, 5.2, 1.5], lights: [[hx - 9, hy + 15, 5, 2], [hx + 4, hy + 15, 5, 2]], flash: [[-5.5 + hx, -43 + hy, 0.7], [5.5 + hx, -43 + hy, 0.7]] };
}
// A right-hand shape and its mirror image, both wound the same way so their cut edges catch the sun correctly.
const mir = (pts, sx) => (sx > 0 ? pts : pts.map(q => [-q[0], q[1]]).reverse());
// Sentinel: a flak walker. Squat legs under a turret that turns all the way round: four long barrels in two pairs,
// an ammunition drum each side, a tracking dish on the back.
function buildSentinel(p) {
  const stride = p.moving ? Math.sin(p.w) * 10 : 0, hy = p.moving ? Math.sin(p.w * 2) : 0, hx = p.moving ? Math.sin(p.w) * 1.2 : p.shuf * 0.8;
  const [kL, kR] = p.k, P = [], T = { top: true }, at = pts => pts.map(q => [q[0] + hx, q[1] + hy]);
  for (const sx of [-1, 1]) {
    const st = stride * sx - Math.max(0, p.shuf * sx) * 3.5;
    P.push({ name: 'foot', pts: box(sx * 27, 3 + st * 1.25, 19, 24, 6), low: true });
    P.push({ name: 'leg', pts: box(sx * 19, 1 + st * 0.5, 11, 11, 2), low: true });
    P.push({ name: 'thigh', pts: box(sx * 26 + hx * 0.5, 1 + st * 0.35 + hy, 14, 17, 4), band: [5, 5], paint: true });
  }
  P.push({ name: 'pack', pts: at(oval(0, 0, 15, 15, 8)), cut: 0.8 });      // turret ring
  for (const [sx, k] of [[-1, kL], [1, kR]]) for (const o of [-2.8, 2.8]) P.push({ ...T, name: 'barrel', pts: box(sx * 10.5 + o + hx, -34 + hy + k * 5, 3.2, 40, 1) });
  for (const [sx, k] of [[-1, kL], [1, kR]]) {
    P.push({ ...T, name: 'head', pts: box(sx * 10.5 + hx, -50 + hy + k * 5, 9.5, 5, 1.5) });      // flash hiders
    P.push({ ...T, name: 'pod', pts: box(sx * 10.5 + hx, -11 + hy + k * 2, 11, 21, 3), paint: true });      // breeches
    P.push({ ...T, name: 'pack', pts: at(oval(sx * 18, 8, 6.5, 6.5, 8)), cut: 0.6 });      // drums
  }
  P.push({ ...T, name: 'hull', pts: at([[-7, -17], [7, -17], [10, -6], [10, 11], [6, 17], [-6, 17], [-10, 11], [-10, -6]]), bandB: [9, 3.5] });
  P.push({ ...T, name: 'head', pts: at(oval(0, 17, 10, 6.5, 10)), cut: 0.5 });      // dish
  P.push({ ...T, name: 'leg', pts: at(oval(0, 17, 2.6, 2.6, 6)) });
  return { P, aim: p.aim + p.look * 0.5, pivot: [0, 0], sensor: [hx - 3, hy - 12, 6, 1.8], lights: [[hx - 8, hy + 5, 5, 2], [hx + 3, hy + 5, 5, 2]], flash: [[-10.5 + hx, -59 + hy, 1], [10.5 + hx, -59 + hy, 1]] };
}
// Skiff: a light gunship. Slim hull, a lift fan in a ring on each stub wing, a twin gun on a ring mount at the nose.
// The fans themselves are drawn spinning over the picture (see `spins`).
function buildSkiff(p) {
  const [kL, kR] = p.k, P = [], T = { top: true };
  P.push({ name: 'pack', pts: box(0, 29, 21, 5.5, 1.5) });      // tailplane
  for (const sx of [-1, 1]) {
    P.push({ name: 'thigh', pts: mir([[5, -9], [16, -7], [16, 3], [5, 6]], sx), band: [3.5, 3.5], paint: true });      // stub wing
    P.push({ name: 'pod', pts: oval(sx * 24, -2, 11.5, 11.5, 12), paint: true, cut: 0.8 });      // fan ring
    P.push({ name: 'leg', pts: oval(sx * 24, -2, 8.8, 8.8, 12), cut: 0.9 });
    P.push({ name: 'head', pts: oval(sx * 24, -2, 2.6, 2.6, 6) });
  }
  P.push({ name: 'hull', pts: [[0, -31], [5.5, -24], [7, -8], [5, 8], [2.6, 31], [-2.6, 31], [-5, 8], [-7, -8], [-5.5, -24]], bandB: [22, 3.5] });
  P.push({ name: 'pack', pts: box(0, 4, 9, 12, 2.5) });      // engine
  P.push({ name: 'head', pts: [[-3.6, -21], [3.6, -21], [4.6, -10], [-4.6, -10]] });      // canopy
  P.push({ name: 'pod', pts: [[-1.6, 15], [1.6, 15], [2.4, 30], [-2.4, 30]], paint: true });      // fin
  for (const [sx, k] of [[-1, kL], [1, kR]]) P.push({ ...T, name: 'barrel', pts: box(sx * 2, -36 + k * 3, 2.2, 14, 0.8) });
  P.push({ ...T, name: 'head', pts: oval(0, -27, 3.8, 3.8, 8), cut: 0.55 });
  return { P, aim: p.aim + p.look * 0.6, pivot: [0, -27], sensor: [-2.8, -18.5, 5.6, 1.6], lights: [[-37, -3, 2.4, 2.4], [34.6, -3, 2.4, 2.4]], lit: true, flash: [[-2, -46, 0.6], [2, -46, 0.6]] };
}
// Striker: a bomber. A broad swept wing with a lift fan set into each side and two engines at the back.
// With a load aboard (d = 1) a bomb sits either side of the spine; once dropped, the racks are empty.
const BOMB = ['#70744f', '#34371f'];
function buildStriker(p) {
  const P = [];
  P.push({ name: 'hull', pts: [[0, -32], [9, -22], [42, 6], [42, 15], [15, 13], [9, 27], [-9, 27], [-15, 13], [-42, 15], [-42, 6], [-9, -22]], cut: 0.86 });
  for (const sx of [-1, 1]) {
    P.push({ name: 'thigh', pts: mir([[32, -2.5], [42, 6], [42, 15], [32, 14.2]], sx), band: [6, 4], paint: true, cut: 0.75 });      // wing tip
    P.push({ name: 'leg', pts: oval(sx * 22, 5, 8, 8, 12), cut: 0.9 });      // fan well
    P.push({ name: 'head', pts: oval(sx * 22, 5, 2.4, 2.4, 6) });
    P.push({ name: 'pack', pts: box(sx * 4.6, 27, 7.5, 8, 2) });      // engines
    if (p.d > 0.5) { P.push({ name: 'bomb', tone: BOMB, pts: box(sx * 11.5, -1, 5, 18, 2.4), cut: 0.5 }); P.push({ name: 'mark', tone: MARK, pts: box(sx * 11.5, -7, 5, 2.4, 0.4), h: 0, cut: 0.6 }); }
    else P.push({ name: 'leg', pts: box(sx * 11.5, -1, 3, 14, 1), cut: 0.5 });      // empty rack
  }
  P.push({ name: 'pod', pts: [[-5.5, -25], [5.5, -25], [7.5, 8], [5.5, 25], [-5.5, 25], [-7.5, 8]], paint: true });      // spine
  P.push({ name: 'head', pts: [[-3.6, -22], [3.6, -22], [4.8, -11], [-4.8, -11]] });      // canopy
  return { P, sensor: [-3, -19.5, 6, 1.7], lights: [[-41.5, 8.5, 2.4, 2.4], [39.1, 8.5, 2.4, 2.4]], lit: true, hot: [[-7.6, 30.4, 6, 2], [1.6, 30.4, 6, 2]], flash: [] };
}
// Lift fans turning: drawn over the body each frame, so the kept pictures need no frames for them.
function spins(g, K, o) {
  const a0 = (o.t || 0) * 23 + (o.seed || 0);
  for (const [x, y, r] of K.spin) {
    g.fillStyle = 'rgba(190,200,210,.1)'; ell(g, x, y, r, r); g.fill();
    g.fillStyle = 'rgba(218,224,230,.17)';
    for (let i = 0; i < 3; i++) { const a = a0 + i * TAU / 3; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a, a + 0.6); g.closePath(); g.fill(); }
  }
}

function drawPlates(g, B, S, det, o) {
  const L = LIVERIES[o.livery] || LIVERIES.steel, T = TEAMS[o.team] || TEAMS.blue, r = rng((o.seed % 7 + 1) * 97);
  const wear = det >= 2 ? g.createPattern(wearCanvas(), 'repeat') : null;
  const S0 = S, St = B.aim ? local(S, B.aim) : S;
  for (const [pi, p] of B.P.entries()) {
    const tp = p.top && B.aim; S = tp ? St : S0;
    if (tp) { g.save(); about(g, B.pivot[0], B.pivot[1], B.aim); }
    const painted = L.paint && p.paint, [hi, lo] = painted ? [shade(T.paint, 1.05), shade(T.paint, 0.5)] : p.tone || L.tone[p.name];
    const [x0, y0, x1, y1] = bbox(p.pts), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2;
    if (L.rim) { path(g, p.pts, S[0] * 1.3, S[1] * 1.3); g.fillStyle = L.rim[p.low ? 1 : 0]; g.fill(); }      // sunlit edge
    const gr = g.createLinearGradient(cx + S[0] * rad, cy + S[1] * rad, cx - S[0] * rad, cy - S[1] * rad); gr.addColorStop(0, hi); gr.addColorStop(1, lo);
    path(g, p.pts); g.fillStyle = gr; g.fill();
    g.save(); g.clip();
    if (p.tread != null) {      // track links, which run along the track as it drives
      for (const [c, w, o] of [['rgba(0,0,0,.6)', det === 0 ? 1.6 : 1.1, 0], ['rgba(255,255,255,.13)', 0.5, 0.9]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let y = y0 - 4 + p.tread + o; y < y1; y += 4) { g.moveTo(x0, y); g.lineTo(x1, y); } g.stroke(); }
    }
    // team marks
    const band = p.band ? [y0 + p.band[0], p.band[1]] : p.bandB ? [y1 - p.bandB[0], p.bandB[1]] : null;
    if (painted && det >= 1) { g.fillStyle = 'rgba(210,225,235,.13)'; g.fillRect(x0, y0, (x1 - x0) * 0.55, (y1 - y0) * 0.5); }      // sun-bleached patch
    if (band && !painted) {
      const grow = det === 0 ? 1.7 : 1, h = band[1] * (L.thin ? 0.55 : 1) * grow;
      g.fillStyle = L.thin ? T.glow : T.paint; g.globalAlpha = L.thin ? 0.9 : 0.85; g.fillRect(x0, band[0] - (h - band[1]) / 2, x1 - x0, h); g.globalAlpha = 1;
    }
    // cut edges: a sloped face along every side, lit by how it faces the sun
    const top = inset(p.pts, p.cut || (p.name === 'barrel' ? 0.4 : 0.7)), n = p.pts.length;
    for (let i = 0; i < n; i++) {
      const a = p.pts[i], b = p.pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, f = (dy / l) * S[0] + (-dx / l) * S[1];
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(top[(i + 1) % n][0], top[(i + 1) % n][1]); g.lineTo(top[i][0], top[i][1]); g.closePath();
      g.fillStyle = f > 0 ? `rgba(255,250,240,${f * 0.26})` : `rgba(0,0,0,${-f * 0.42})`; g.fill();
    }
    if (det >= 1) {
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.5; path(g, top); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.12)'; path(g, top, -S[0] * 0.8, -S[1] * 0.8); g.stroke();
    }
    if (det >= 2) {
      if (p.detail) {      // hull fittings, placed from the plate's own corners
        const w = x1 - x0, h = y1 - y0;
        g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(x0, y0 + h * 0.44); g.lineTo(x1, y0 + h * 0.44); g.moveTo(x0 + w * 0.15, y0 + h * 0.44); g.lineTo(x0 + w * 0.15, y1 - h * 0.4); g.moveTo(x1 - w * 0.15, y0 + h * 0.44); g.lineTo(x1 - w * 0.15, y1 - h * 0.4); g.stroke();
        g.fillStyle = 'rgba(0,0,0,.55)'; for (let i = 0; i < 4; i++) g.fillRect(x0 + w * 0.2 + i * w * 0.2, y1 - h * 0.22, w * 0.12, 2);
        g.fillStyle = L.number; g.font = 'bold 6px Menlo, monospace'; g.textAlign = 'center'; g.fillText('2·1', cx, y0 + h * 0.59); g.textAlign = 'start';
        g.fillStyle = 'rgba(20,22,24,.8)'; for (const [rx, ry] of [[x0 + 3.5, y0 + h * 0.5], [x1 - 3.5, y0 + h * 0.5], [x0 + 3.5, y1 - h * 0.3], [x1 - 3.5, y1 - h * 0.3]]) { g.beginPath(); g.arc(rx, ry, 1, 0, 7); g.fill(); }
      }
      const e0 = p.pts[0], e1 = p.pts[1];      // anchored to the plate's first edge, so the wear travels and turns with the part
      g.save(); g.globalAlpha = L.wear; g.fillStyle = wear; g.translate(e0[0], e0[1]); g.rotate(Math.atan2(e1[1] - e0[1], e1[0] - e0[0])); g.translate(pi * 23, pi * 31); g.fillRect(-300, -300, 600, 600); g.restore();
      for (let i = 0; i < n; i++) {      // paint chipped back along the edges
        const a = p.pts[i], b = p.pts[(i + 1) % n], nChips = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9), cr = rng((o.seed % 7 + 1) * 97 + pi * 131 + i * 17);
        for (let c = 0; c < 12; c++) {      // every edge has its own fixed list of chips; a longer edge only shows more of the list
          const skip = cr() < L.chipSkip, u = cr(), s = 1 + cr() * 2.4, rust = cr() < L.rustShare;
          if (c >= nChips || skip) continue;
          const qx = a[0] + (b[0] - a[0]) * u, qy = a[1] + (b[1] - a[1]) * u;
          g.fillStyle = rust ? L.chip[1] : L.chip[0];
          g.beginPath(); g.moveTo(qx - s, qy - s * 0.6); g.lineTo(qx + s * 0.7, qy - s); g.lineTo(qx + s, qy + s * 0.5); g.lineTo(qx - s * 0.4, qy + s); g.closePath(); g.fill();
        }
      }
    }
    if (p.low && det >= 1) { g.fillStyle = L.dust; g.fillRect(x0, y0, x1 - x0, y1 - y0); }      // dust on the legs
    g.restore();
    path(g, p.pts); g.strokeStyle = 'rgba(8,9,10,.9)'; g.lineWidth = 0.8; g.stroke();
    if (tp) g.restore();
  }
  S = S0;
  const big = det === 0 ? 1.6 : 1;
  g.fillStyle = T.light; if (det >= 1) { g.shadowColor = T.glow; g.shadowBlur = L.lights ? 9 : 6; }
  const turned = !!B.aim; if (turned) { g.save(); about(g, B.pivot[0], B.pivot[1], B.aim); }
  const [sx, sy, sw, sh] = B.sensor; g.fillRect(sx - sw * (big - 1) / 2, sy - sh * (big - 1) / 2, sw * big, sh * big);
  if (turned && B.fixedLights) g.restore();
  if (L.lights || B.lit) for (const [x, y, w, h] of B.lights) g.fillRect(x, y, w, h * big);
  if (turned && !B.fixedLights) g.restore();
  if (B.hot) { g.fillStyle = '#ffc070'; if (det >= 1) { g.shadowColor = '#ff8a2a'; g.shadowBlur = 8; } for (const [x, y, w, h] of B.hot) g.fillRect(x, y, w, h); }      // furnace light
  g.shadowBlur = 0;
}

// ---------- the creatures: dark hide, bone-coloured shell, glowing mesh, hardware grown in ----------
const HIDE = '#3f2f27', HIDE_D = '#1b1411', SHELL = '#a08f79', SHELL_D = '#6f6052', METAL = '#565d66';
function glowOn(g, T, det, blur = 7) { if (det >= 1) { g.shadowColor = T.glow; g.shadowBlur = blur; } }
function implant(g, x, y, w, h, S) {      // a small plate of hardware set into the body
  g.fillStyle = lit(g, x + w / 2, y + h / 2, Math.hypot(w, h) / 2, S, METAL); g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(8,9,10,.85)'; g.lineWidth = 0.6; g.strokeRect(x, y, w, h);
}

// Shared tools for living things. Shapes are smooth closed curves; `form` fills one, then rounds it
// with a shaded band on the side away from the sun and a lit band on the side toward it.
function smooth(g, pts) {
  const n = pts.length; g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n], e = pts[(i + 2) % n];
    if (!i) g.moveTo(b[0], b[1]);
    g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]);
  }
  g.closePath();
}
function form(g, mk, S, fill, depth, tex = null, edge = 0.5) {
  mk(); g.fillStyle = fill; g.fill();
  g.save(); mk(); g.clip();
  if (tex) { g.fillStyle = g.createPattern(tex, 'repeat'); g.fillRect(-200, -200, 400, 400); g.fillRect(-200, -200, 400, 400); }
  for (const [m, a] of [[1, 0.24], [0.6, 0.24], [0.3, 0.26]]) { g.save(); g.translate(S[0] * depth * m, S[1] * depth * m); mk(); g.lineWidth = depth * 2 * m; g.strokeStyle = `rgba(0,0,0,${a})`; g.stroke(); g.restore(); }
  g.save(); g.translate(-S[0] * depth * 0.3, -S[1] * depth * 0.3); mk(); g.lineWidth = depth * 0.6; g.strokeStyle = 'rgba(255,240,215,.2)'; g.stroke(); g.restore();
  g.restore();
  mk(); g.strokeStyle = 'rgba(10,7,6,.62)'; g.lineWidth = edge; g.stroke();
}
// a limb through joints, tapering by the widths given; returns its outline
function limb(pts, ws) {
  const L = [], R = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * ws[i] / 2, ny = dx / l * ws[i] / 2;
    L.push([pts[i][0] + nx, pts[i][1] + ny]); R.push([pts[i][0] - nx, pts[i][1] - ny]);
  }
  return L.concat(R.reverse());
}
function leg(g, pts, ws, S, hex, depth = 1.4) { const o = limb(pts, ws); form(g, () => path(g, o), S, lit(g, pts[1][0], pts[1][1], 10, S, hex, 1.3, 0.6), depth, null, 0.6); }
function hard(g, pts, S, base = METAL, c = 0.6) {      // a piece of hardware: flat plate with cut, lit edges, like the mechs
  const top = inset(pts, c), n = pts.length;
  path(g, pts); g.fillStyle = base; g.fill();
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, f = (dy / l) * S[0] + (-dx / l) * S[1]; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(top[(i + 1) % n][0], top[(i + 1) % n][1]); g.lineTo(top[i][0], top[i][1]); g.closePath(); g.fillStyle = f > 0 ? `rgba(255,250,240,${f * 0.3})` : `rgba(0,0,0,${-f * 0.45})`; g.fill(); }
  path(g, pts); g.strokeStyle = 'rgba(8,9,10,.9)'; g.lineWidth = 0.6; g.stroke();
}
let hideTex = null, shellTex = null;
function hideCanvas() {      // pores, flecks and creases
  if (hideTex) return hideTex;
  const n = 96, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), r = rng(41);
  for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.7 ? `rgba(0,0,0,${0.08 + r() * 0.2})` : `rgba(210,170,140,${0.05 + r() * 0.1})`; const s = 0.4 + r() * 0.9; g.fillRect(r() * n, r() * n, s, s); }
  g.lineWidth = 0.4; for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(0,0,0,${0.12 + r() * 0.16})`; const x = r() * n, y = r() * n, a = r() * 6.3, l = 2 + r() * 5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 2, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 2, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  return (hideTex = c);
}
function shellCanvas() {      // pits, stains and fine growth lines
  if (shellTex) return shellTex;
  const n = 96, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), r = rng(43);
  for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(40,24,14,${0.08 + r() * 0.12})`; g.beginPath(); g.ellipse(r() * n, r() * n, 4 + r() * 10, 3 + r() * 6, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 500; i++) { g.fillStyle = r() < 0.6 ? `rgba(0,0,0,${0.1 + r() * 0.2})` : `rgba(255,244,222,${0.06 + r() * 0.12})`; const s = 0.4 + r() * 0.8; g.fillRect(r() * n, r() * n, s, s); }
  g.lineWidth = 0.35; for (let y = 0; y < n; y += 2.4) { g.strokeStyle = `rgba(30,18,10,${0.05 + r() * 0.1})`; g.beginPath(); g.moveTo(0, y + r()); g.lineTo(n, y + r()); g.stroke(); }
  return (shellTex = c);
}
// One step: the foot is planted and slides back under the body, then lifts and swings forward. Returns [along, lift].
function gait(ph, mv) { if (!mv) return [0, 0]; const u = frac(ph); if (u < 0.62) return [-1 + 2 * u / 0.62, 0]; const v = (u - 0.62) / 0.38; return [1 - 2 * v * v * (3 - 2 * v), Math.sin(v * Math.PI)]; }
// Where the middle joint goes, given both ends and the two bone lengths; `side` picks which way it bends.
function ik(a, b, l1, l2, side) { const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.max(Math.abs(l1 - l2) + 0.01, Math.min(l1 + l2 - 0.01, Math.hypot(dx, dy))), ang = Math.atan2(dy, dx) + side * Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)); return [a[0] + Math.cos(ang) * l1, a[1] + Math.sin(ang) * l1]; }
const about = (g, x, y, a) => { g.translate(x, y); g.rotate(a); g.translate(-x, -y); };
const claw = (g, x, y, a, l, w) => { const c = Math.cos(a), s = Math.sin(a); g.beginPath(); g.moveTo(x - s * w, y + c * w); g.quadraticCurveTo(x + c * l * 0.6 - s * w * 0.4, y + s * l * 0.6 + c * w * 0.4, x + c * l, y + s * l); g.quadraticCurveTo(x + c * l * 0.5 + s * w, y + s * l * 0.5 - c * w, x + s * w, y - c * w); g.closePath(); g.fillStyle = '#d9c9ad'; g.fill(); g.strokeStyle = 'rgba(10,7,6,.8)'; g.lineWidth = 0.4; g.stroke(); };

// Grazer: a low armoured soil-layer built like a woodlouse. Overlapping back plates, six jointed legs
// working underneath, digging jaws, feelers. The mesh shows as hot seams between the plates.
const GRAZ_W = [10.5, 12.2, 12.4, 11.2, 9.2, 6.6];
function drawGrazer(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const tex = det >= 2 ? shellCanvas() : null;
  const mv = p.moving ? 1 : 0, ph = p.w / TAU, idle = p.breathe || 0;
  const ex = det === 0 ? 2.2 : det === 1 ? 1.4 : 1, lw = det === 0 ? 2.1 : det === 1 ? 1.3 : 1;      // small on screen: exaggerate, or the scuttle is lost
  const bend = i => Math.sin(p.w - i * 0.85) * 0.9 * ex * mv + (p.idle2 || 0) * 0.35 * ex * Math.sin(i * 0.9);      // the body snakes a little as it runs
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {      // legs in two sets of three; hip, knee, ankle, toe
    const [al, up] = gait(ph + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5, mv), by = -7 + i * 9.5;
    const hip = [s * 6 + bend(i * 1.6), by], ank = [s * (17.5 + ex * 1.5 - up * 4.5), by + (i - 1) * 4.5 + al * (4.5 + ex * 1.5)];
    const kn = ik(hip, ank, 9.5 + ex, 9 + ex, i < 2 ? -s : s), toe = [ank[0] + s * (4.2 - up * 1.5), ank[1] + 2.4 - (i - 1) * 1.2 - up * 2];
    leg(g, [hip, kn, ank, toe], [3.6 * lw, 3 * lw, 1.9 * lw, 0.7 * lw], S, det === 0 ? '#75654f' : '#3a2c25', 1);
    if (det >= 1) { g.beginPath(); g.arc(kn[0], kn[1], 1.5, 0, TAU); g.fillStyle = '#2a1f1a'; g.fill(); g.strokeStyle = 'rgba(10,7,6,.6)'; g.lineWidth = 0.4; g.stroke(); }      // knee joint
  }
  // tail plate, then the back plates from the rear forward so each overlaps the one behind
  g.save(); g.translate(bend(7), 0);
  form(g, () => smooth(g, [[-5, 22], [0, 20.5], [5, 22], [3.2, 27], [0, 29.5], [-3.2, 27]]), S, lit(g, 0, 25, 6, S, '#5d4e42'), 1.4, tex);
  g.restore();
  for (let i = 5; i >= 0; i--) {
    const w = GRAZ_W[i], y = -8 + i * 6.1;
    g.save(); g.translate(bend(i + 1), 0);
    if (i < 5) {      // the seam: light from the mesh leaking out from under this plate
      glowOn(g, T, det, 3); g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 2.4 : 0.7;
      g.beginPath(); g.moveTo(-w * 0.6, y + 4.6); g.quadraticCurveTo(0, y + 3.5, w * 0.6, y + 4.6); g.stroke(); g.shadowBlur = 0;
    }
    form(g, () => smooth(g, [[-w, y + 1], [-w * 0.82, y - 3.4], [0, y - 5], [w * 0.82, y - 3.4], [w, y + 1], [w * 0.74, y + 4.4], [0, y + 3.1], [-w * 0.74, y + 4.4]]), S, lit(g, 0, y, w, S, i % 2 ? '#5f5246' : '#6a5b4c', 1.4, 0.42), 2.6, tex);
    if (det >= 1) { g.strokeStyle = 'rgba(255,240,215,.22)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(-w * 0.6, y - 3.2); g.quadraticCurveTo(0, y - 4.6, w * 0.6, y - 3.2); g.stroke(); }
    if (det >= 2 && i > 0 && i < 4) hard(g, oval(0, y - 0.6, 1.5, 1.5, 6), S, METAL, 0.5);      // spinal studs
    g.restore();
  }
  // head shield, eyes, feelers, jaws: the head swings side to side, the feelers sweep, the jaws work
  g.save(); g.translate(bend(0), 0); about(g, 0, -11, Math.sin(p.w) * 0.09 * ex * mv + idle * 0.04 * ex);
  const sway = p.moving ? Math.sin(p.w * 2) * 2.4 : idle * 1.6;
  g.strokeStyle = '#231a16'; g.lineWidth = 0.7;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 3.5, -20.5); g.quadraticCurveTo(s * 8, -25 + sway * s, s * (12.5 + sway * s), -30 + sway * 0.6); g.stroke(); }
  const open = 1 + p.k[0] * 3.2 + mv * (0.5 + 0.5 * Math.sin(p.w * 2)) * 1.3;
  for (const s of [-1, 1]) claw(g, s * 2.8, -21, -Math.PI / 2 + s * (0.25 - open * 0.16) * -1, 6.4, 1.3);
  form(g, () => smooth(g, [[-9.4, -12.5], [-8.4, -19], [0, -22.6], [8.4, -19], [9.4, -12.5], [0, -10.4]]), S, lit(g, 0, -16, 9, S, '#40342c', 1.4, 0.42), 2.6, tex);
  for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 6.4, -16.6, 1, 0, TAU); g.fillStyle = '#0b0807'; g.fill(); }
  if (det >= 1) hard(g, box(2.2, -14.4, 4.4, 3, 0.6), S, METAL, 0.55);      // implant
  g.restore();
}
const silGrazer = () => [{ pts: oval(0, 8, 12, 20), h: 0.5 }, { pts: oval(0, -14, 9.5, 9), h: 0.45 }, { pts: box(0, 3, 42, 28, 8), h: 0.15 }];

// Hauler: a huge four-legged beast of burden, armoured like an ankylosaur. Rows of bony scutes down the
// back, a harness of hardware bolted along the spine, and a frill of overlapping shell plates across the front.
const HAUL_R = rng(19), HAUL_CHIP = Array.from({ length: 40 }, () => HAUL_R());
function frill(g, i) {      // one of five plates of the front shield, outer edge chipped
  const a0 = Math.PI * (1.1 + i * 0.16) - 0.03, a1 = a0 + Math.PI * 0.16 + 0.06, pts = [];
  for (let k = 0; k <= 5; k++) { const a = a0 + (a1 - a0) * k / 5, r = 46 + (i === 2 ? 2.5 : 0) + (HAUL_CHIP[i * 6 + k] - 0.5) * 3.4; pts.push([Math.cos(a) * r, 8 + Math.sin(a) * r]); }
  for (let k = 5; k >= 0; k--) { const a = a0 + (a1 - a0) * k / 5; pts.push([Math.cos(a) * 29, 8 + Math.sin(a) * 29]); }
  path(g, pts);
}
function drawHauler(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const hide = det >= 2 ? hideCanvas() : null, shell = det >= 2 ? shellCanvas() : null;
  const w = p.moving ? p.w : 0, mv = p.moving ? 1 : 0;
  for (const sx of [-1, 1]) for (const front of [1, 0]) {      // legs: shoulder or hip under the body, elbow out, foot planted
    const [al, up] = gait(w / TAU + (front ? 0.25 : 0) + (sx > 0 ? 0.5 : 0), mv);      // a slow four-beat walk
    const top = front ? [sx * 19, -2] : [sx * 19, 38], foot = front ? [sx * (39 - up * 3.5), -12 + al * 8] : [sx * (40 - up * 3.5), 31 + al * 8];
    const J = [top, ik(top, foot, 15, 15, front ? sx : -sx), foot];      // elbows bend back, knees bend forward
    leg(g, J, [15, 11, 8.5], S, '#33261f', 2.6);
    const [fx, fy] = J[2];
    form(g, () => smooth(g, [[fx - 6, fy + 3], [fx - 6.5, fy - 4], [fx, fy - 7.5], [fx + 6.5, fy - 4], [fx + 6, fy + 3], [fx, fy + 5]]), S, lit(g, fx, fy, 7, S, '#2b201a'), 1.6, hide);
    for (const c of [-4, 0, 4]) claw(g, fx + c, fy - 6.2, -Math.PI / 2 + c * 0.06, 5, 1.3);
  }
  const idle = p.breathe || 0, tw = k => (Math.sin(w - k * 0.9) * 1.7 * mv + idle * 0.6) * k;      // the tail swings in a travelling wave
  leg(g, [[0, 46], [tw(1), 54], [tw(2), 61], [tw(3), 67], [tw(4), 72]], [15, 10.5, 7, 4, 1.4], S, '#33261f', 2);
  g.save(); about(g, 0, 16, Math.sin(w) * 0.03 * mv);      // the barrel of the body rolls with the walk
  const body = () => smooth(g, [[0, -22], [18, -18], [28, -2], [30.5, 18], [26, 38], [14, 52], [0, 56], [-14, 52], [-26, 38], [-30.5, 18], [-28, -2], [-18, -18]]);
  form(g, body, S, lit(g, 0, 16, 40, S, HIDE, 1.4, 0.45), 8, hide, 0.9);
  if (det >= 1) {      // creases across the flanks
    g.save(); body(); g.clip(); g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 0.6;
    for (const y of [-8, 2, 12, 22, 32, 42]) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 32, y + 3); g.quadraticCurveTo(s * 24, y - 1, s * 19, y + 1.5); g.stroke(); }
    g.restore();
  }
  for (let row = 0; row < 6; row++) for (const col of [-2, -1, 1, 2]) {      // scutes: keeled bony plates, lit on one face and shaded on the other
    const y = -8 + row * 10.4 + (Math.abs(col) === 2 ? 4 : 0), x = col * (Math.abs(col) === 2 ? 10.5 : 6.2) * (1 - Math.max(0, row - 3) * 0.14), s = (Math.abs(col) === 2 ? 3.6 : 4.4) * (1 - row * 0.05);
    if (y > 50) continue;
    const pts = [[x, y - s * 1.2], [x + s, y - s * 0.2], [x + s * 0.7, y + s], [x - s * 0.7, y + s], [x - s, y - s * 0.2]];
    path(g, pts); g.fillStyle = shade(SHELL_D, 0.95); g.fill();
    g.beginPath(); g.moveTo(x, y - s * 1.2); g.lineTo(x, y + s); g.lineTo(S[0] < 0 ? x - s * 0.7 : x + s * 0.7, y + s); g.lineTo(S[0] < 0 ? x - s : x + s, y - s * 0.2); g.closePath(); g.fillStyle = 'rgba(255,240,215,.26)'; g.fill();
    g.beginPath(); g.moveTo(x, y - s * 1.2); g.lineTo(x, y + s); g.lineTo(S[0] < 0 ? x + s * 0.7 : x - s * 0.7, y + s); g.lineTo(S[0] < 0 ? x + s : x - s, y - s * 0.2); g.closePath(); g.fillStyle = 'rgba(0,0,0,.3)'; g.fill();
    path(g, pts); g.strokeStyle = 'rgba(10,7,6,.75)'; g.lineWidth = 0.5; g.stroke();
  }
  // the harness: straps round the barrel of the body, a spine of plate with couplings and lights
  g.save(); body(); g.clip();
  for (const y of [4, 36]) { g.strokeStyle = '#14100e'; g.lineWidth = 4.4; g.beginPath(); g.moveTo(-32, y + 3); g.quadraticCurveTo(0, y - 4, 32, y + 3); g.stroke(); g.strokeStyle = 'rgba(120,125,130,.5)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-32, y + 1.4); g.quadraticCurveTo(0, y - 5.6, 32, y + 1.4); g.stroke(); }
  g.restore();
  hard(g, box(0, 20, 9, 42, 2.5), S, METAL, 0.62);
  for (const y of [2, 20, 38]) hard(g, box(0, y, 15, 6.5, 2), S, shade(METAL, 0.85), 0.6);
  if (det >= 1) for (const sx of [-1, 1]) hard(g, box(sx * 26, 4, 5, 5, 1.2), S, METAL, 0.5);
  glowOn(g, T, det); g.fillStyle = T.light; for (const y of [11, 29]) { g.beginPath(); g.arc(0, y, det === 0 ? 3.2 : 1.7, 0, TAU); g.fill(); } g.shadowBlur = 0;
  g.restore();
  // head and frill: they swing against the body, and drive forward when it strikes
  g.save(); g.translate(0, -p.k[0] * 4.5); about(g, 0, 8, Math.sin(w + 0.9) * 0.055 * mv + idle * 0.015);
  form(g, () => smooth(g, [[-8, -16], [-7, -25], [0, -29], [7, -25], [8, -16], [0, -13]]), S, lit(g, 0, -21, 9, S, '#2f231d'), 2, hide);
  // the frill: horns first, then five overlapping plates, light from the mesh in the joints between them
  for (const sx of [-1, 1]) { const o = limb([[sx * 21, -29], [sx * 26, -41], [sx * 24.5, -53]], [8, 5, 0.8]); path(g, o); const hg = g.createLinearGradient(0, -29, 0, -53); hg.addColorStop(0, '#8d7d68'); hg.addColorStop(0.6, '#d9c9ad'); hg.addColorStop(1, '#f1e6d0'); g.fillStyle = hg; g.fill(); g.strokeStyle = 'rgba(10,7,6,.85)'; g.lineWidth = 0.6; g.stroke(); }
  for (const i of [0, 4, 1, 3, 2]) {
    const am = Math.PI * (1.18 + i * 0.16), f = Math.cos(am) * S[0] + Math.sin(am) * S[1];
    form(g, () => frill(g, i), S, lit(g, Math.cos(am) * 38, 8 + Math.sin(am) * 38, 16, S, shade(SHELL, 0.86 + 0.24 * f), 1.3, 0.6), 2.4, shell, 0.8);
    if (det >= 1) {      // growth rings and a crack
      g.save(); frill(g, i); g.clip(); g.strokeStyle = 'rgba(40,24,14,.3)'; g.lineWidth = 0.5;
      for (const r of [34, 38.5, 42.5]) { g.beginPath(); g.arc(0, 8, r, am - 0.3, am + 0.3); g.stroke(); }
      g.strokeStyle = 'rgba(10,7,6,.55)'; g.lineWidth = 0.45; const c0 = am + (HAUL_CHIP[30 + i] - 0.5) * 0.3; g.beginPath(); g.moveTo(Math.cos(c0) * 47, 8 + Math.sin(c0) * 47); g.lineTo(Math.cos(c0 + 0.04) * 41, 8 + Math.sin(c0 + 0.04) * 41); g.lineTo(Math.cos(c0 - 0.02) * 37, 8 + Math.sin(c0 - 0.02) * 37); g.stroke();
      g.restore();
    }
  }
  glowOn(g, T, det, 6); g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 3.6 : 1.4;
  for (let i = 1; i < 5; i++) { const a = Math.PI * (1.1 + i * 0.16); g.beginPath(); g.moveTo(Math.cos(a) * 31, 8 + Math.sin(a) * 31); g.lineTo(Math.cos(a) * (det === 0 ? 44 : 40), 8 + Math.sin(a) * (det === 0 ? 44 : 40)); g.stroke(); }
  g.shadowBlur = 0;
  if (det >= 1) for (const a of [1.26, 1.5, 1.74]) hard(g, oval(Math.cos(Math.PI * a) * 43, 8 + Math.sin(Math.PI * a) * 43, 1.7, 1.7, 6), S, METAL, 0.5);      // bolts through the shell
  g.restore();
}
const silHauler = () => [{ pts: oval(0, 18, 30, 40, 14), h: 1 }, { pts: oval(0, -16, 46, 26, 14), h: 1.1 }, { pts: box(0, 14, 88, 70, 14), h: 0.3 }];

// Tender: built like a great ape and walks on its knuckles. Heavy shoulders and forearms, a ridged skull,
// and a caged bladder on its back that feeds whatever it spits.
function drawTender(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const hide = det >= 2 ? hideCanvas() : null, mv = p.moving ? 1 : 0, ph = p.w / TAU, idle = p.breathe || 0, k = p.k[0], HAIR = '#3a2b24';
  for (const s of [-1, 1]) {      // hind legs
    const [al, up] = gait(ph + (s > 0 ? 0.5 : 0), mv), fx = s * (10.5 - up * 2), fy = 26.5 + al * 5.5, [kx, ky] = ik([s * 6, 13], [fx, fy], 9, 9, -s);
    leg(g, [[s * 6, 13], [kx, ky], [fx, fy]], [8.5, 6.5, 4.5], S, HAIR, 1.6);
    form(g, () => smooth(g, [[fx - 3.4, fy + 1], [fx - 2.6, fy - 4.6], [fx + 2.6, fy - 4.6], [fx + 3.4, fy + 1], [fx, fy + 3]]), S, lit(g, fx, fy, 4, S, '#241a15'), 1, hide);
  }
  for (const s of [-1, 1]) {      // arms: upper arm, a heavier forearm, the hand turned under onto its knuckles
    const [al, up] = gait(ph + (s > 0 ? 0 : 0.5), mv), hx = s * (17.5 - up * 3), hy = -23 + al * 7 + k * 2.5 + idle * 1.4 * s, [ex, ey] = ik([s * 12.5, -5], [hx, hy], 12, 12.5, s);      // each arm reaches, plants and pulls, opposite the far leg
    leg(g, [[s * 12.5, -5], [ex, ey], [hx, hy]], [8.5, 9.5, 6.4], S, HAIR, 2);
    form(g, () => smooth(g, [[hx - 4.4, hy + 1.5], [hx - 4.6, hy - 2.6], [hx, hy - 4.6], [hx + 4.6, hy - 2.6], [hx + 4.4, hy + 1.5], [hx, hy + 3]]), S, lit(g, hx, hy, 5, S, '#241a15'), 1.2, hide);
    if (det >= 1) { g.strokeStyle = 'rgba(10,7,6,.7)'; g.lineWidth = 0.45; for (const c of [-2.2, 0, 2.2]) { g.beginPath(); g.moveTo(hx + c, hy - 4); g.lineTo(hx + c * 0.9, hy - 0.6); g.stroke(); } }
  }
  g.save(); about(g, 0, 5, Math.sin(p.w) * 0.08 * mv);      // shoulders twist with each reach
  const torso = () => smooth(g, [[0, -10], [11, -9.5], [16.5, -4], [13.5, 4], [8.5, 14], [5.4, 20], [0, 21.5], [-5.4, 20], [-8.5, 14], [-13.5, 4], [-16.5, -4], [-11, -9.5]]);
  form(g, torso, S, lit(g, 0, 4, 20, S, '#46352c', 1.4, 0.45), 4.5, hide, 0.8);
  if (det >= 1) {      // coat: short strokes lying back along the body, and the shoulder blades
    g.save(); torso(); g.clip();
    const r = rng(61); g.lineWidth = 0.5;
    for (let i = 0; i < 160; i++) { const x = (r() - 0.5) * 32, y = -10 + r() * 31, l = 1.6 + r() * 2.8; g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,.42)' : 'rgba(200,160,130,.24)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + x * 0.05, y + l); g.stroke(); }
    for (const s of [-1, 1]) { g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(s * 4, -7); g.quadraticCurveTo(s * 12, -4, s * 9, 3); g.stroke(); }
    g.restore();
  }
  // the bladder, its veins, and the cage and clamps that hold it
  { const q = 1 + idle * 0.04 + k * 0.14; g.translate(0, 8); g.scale(q, q); g.translate(0, -8); }      // the bladder swells as it breathes, and bulges to spit
  const sac = () => smooth(g, [[0, -1.5], [5.6, 2], [6.2, 9], [3.4, 15.6], [0, 17], [-3.4, 15.6], [-6.2, 9], [-5.6, 2]]);
  glowOn(g, T, det, 4);
  const sg = g.createRadialGradient(S[0] * 1.5, 7 + S[1] * 2, 0.5, 0, 8, 10); sg.addColorStop(0, T.glow); sg.addColorStop(0.45, shade(T.paint, 0.8)); sg.addColorStop(1, shade(T.paint, 0.3));
  sac(); g.fillStyle = sg; g.fill(); g.shadowBlur = 0;
  if (det >= 1) {
    g.save(); sac(); g.clip(); g.strokeStyle = 'rgba(90,20,6,.55)'; g.lineWidth = 0.5;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, 16); g.quadraticCurveTo(s * 2, 10, s * 5.5, 6); g.moveTo(s * 1.6, 11); g.lineTo(s * 4.6, 12.5); g.moveTo(s * 0.6, 5); g.quadraticCurveTo(s * 2.4, 2.4, s * 4.4, 1.6); g.stroke(); }
    g.fillStyle = 'rgba(255,250,235,.55)'; g.beginPath(); g.ellipse(S[0] * 2.6, 5 + S[1] * 2.4, 1.7, 0.9, -0.6, 0, TAU); g.fill();
    g.restore();
  }
  sac(); g.strokeStyle = 'rgba(10,7,6,.85)'; g.lineWidth = 0.6; g.stroke();
  if (det >= 1) {
    for (const y of [3, 9.5]) { g.strokeStyle = '#15181b'; g.lineWidth = 2; g.beginPath(); g.moveTo(-6.4, y); g.quadraticCurveTo(0, y + 2.2, 6.4, y); g.stroke(); g.strokeStyle = shade(METAL, 1.5); g.lineWidth = 0.6; g.beginPath(); g.moveTo(-6.2, y - 0.5); g.quadraticCurveTo(0, y + 1.7, 6.2, y - 0.5); g.stroke(); }
    for (const s of [-1, 1]) hard(g, box(s * 7, 6.2, 3, 5.4, 0.8), S, METAL, 0.55);
    for (const s of [-1, 1]) { g.strokeStyle = '#120e0c'; g.lineWidth = 1.7; g.beginPath(); g.moveTo(s * 3.6, 0); g.quadraticCurveTo(s * 6.5, -6, s * 3.4, -11); g.stroke(); g.strokeStyle = T.glow; g.globalAlpha = 0.75; g.lineWidth = 0.6; g.stroke(); g.globalAlpha = 1; }      // feed hoses
  }
  g.restore();
  g.save(); g.translate(0, -k * 3); about(g, 0, -10, -Math.sin(p.w) * 0.1 * mv + idle * 0.03);      // the head counters the shoulders, and snaps forward to spit
  // head: skull plate with a crest, brow, eye pits, and the collar
  if (det >= 1) hard(g, [[-6.6, -11.4], [6.6, -11.4], [5.6, -8.2], [-5.6, -8.2]], S, METAL, 0.6);
  form(g, () => smooth(g, [[0, -22], [4.6, -19.6], [6.2, -14.5], [4.8, -10], [0, -8.8], [-4.8, -10], [-6.2, -14.5], [-4.6, -19.6]]), S, lit(g, 0, -15, 7, S, SHELL_D, 1.45, 0.5), 2, det >= 2 ? shellCanvas() : null);
  if (det >= 1) {
    g.strokeStyle = 'rgba(10,7,6,.6)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(0, -20.5); g.lineTo(0, -10); g.stroke();
    g.strokeStyle = 'rgba(255,240,215,.3)'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-0.7, -20.5); g.lineTo(-0.7, -10); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 3, -18.2, 1.4, 0.9, s * 0.4, 0, TAU); g.fillStyle = '#0b0807'; g.fill(); }
  }
  glowOn(g, T, det); g.fillStyle = T.light; g.beginPath(); g.arc(0, -21.6, 0.9 + k * 2.4, 0, TAU); g.fill(); g.shadowBlur = 0;
  g.restore();
}
const silTender = () => [{ pts: oval(0, 6, 10, 17), h: 0.7 }, { pts: oval(0, -7, 17, 13), h: 0.8 }, { pts: box(0, -10, 50, 34, 8), h: 0.25 }];

// A wing membrane, drawn along +x from its root: `L` long, `c` deep, turned by `th` about the root, and
// shortened to `f` of its length (a wing seen from above looks shorter at the top and bottom of its beat).
function membrane(g, x, y, s, th, f, L, c, det, T, a = 1) {
  g.save(); g.translate(s * x, y); g.scale(s, 1); g.rotate(th); g.scale(f, 1); g.globalAlpha *= a;
  const mk = () => smooth(g, [[0, -1.4], [L * 0.45, -c * 0.5], [L, -c * 0.08], [L * 0.93, c * 0.32], [L * 0.6, c * 0.8], [L * 0.2, c * 0.6], [0, 1.4]]);
  mk(); g.fillStyle = det === 0 ? 'rgba(132,106,88,.85)' : 'rgba(66,46,37,.66)'; g.fill();
  g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 1.4 : 0.5; g.globalAlpha *= 0.6;      // the mesh shows through as veins
  g.beginPath(); for (const [vx, vy] of [[0.93, 0.3], [0.6, 0.76], [0.24, 0.56]]) { g.moveTo(1, 0); g.quadraticCurveTo(L * vx * 0.5, c * vy * 0.2, L * vx, c * vy); } g.stroke(); g.globalAlpha /= 0.6;
  mk(); g.strokeStyle = 'rgba(10,7,6,.7)'; g.lineWidth = 0.5; g.stroke();
  g.strokeStyle = '#1d1512'; g.lineWidth = det === 0 ? 2.2 : 1.3; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, -c * 0.5, L, -c * 0.08); g.stroke();      // leading edge
  g.restore();
}
// Harrier: built like a wasp. Two pairs of veined wings, a thin segmented body, six fine legs, a spike at the tail.
// d = 1 in the air: wings out and beating, legs tucked. d = 0 on the ground: wings folded back along the body, legs working.
function drawHarrier(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const d = p.d, beat = Math.sin(p.w * 2), tex = det >= 2 ? hideCanvas() : null, lw = det === 0 ? 2 : det === 1 ? 1.3 : 1, k = p.k[0];
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    const [al, up] = gait(p.w / TAU * 2 + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5, d < 0.5 ? 1 : 0), by = -7 + i * 5, r = 1 - d * 0.5;
    const hip = [s * 2.4, by], foot = [s * (3.5 + 10 * r - up * 2), by + (i - 1) * 4.5 * r + al * 3 + d * 6], kn = ik(hip, foot, 6.6, 6.6, i < 2 ? -s : s);
    leg(g, [hip, kn, foot], [2.2 * lw, 1.6 * lw, 0.6 * lw], S, det === 0 ? '#75654f' : '#33261f', 0.8);
  }
  const AB = [4.7, 4.3, 3.5, 2.3];      // the abdomen, rear segment first so each overlaps the one behind
  claw(g, 0, 21, Math.PI / 2, 5.5 + k * 2, 1.1);
  for (let i = 3; i >= 0; i--) {
    const w = AB[i], y = 3 + i * 5.2;
    form(g, () => smooth(g, [[-w, y], [-w * 0.7, y - 3.6], [0, y - 4.4], [w * 0.7, y - 3.6], [w, y], [w * 0.6, y + 3.4], [0, y + 4], [-w * 0.6, y + 3.4]]), S, lit(g, 0, y, w, S, i % 2 ? '#4d3d33' : '#5a483b', 1.4, 0.45), 1.6, tex);
    if (i < 3) { glowOn(g, T, det, 3); g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 2 : 0.6; g.beginPath(); g.moveTo(-w * 0.55, y + 3.6); g.quadraticCurveTo(0, y + 4.6, w * 0.55, y + 3.6); g.stroke(); g.shadowBlur = 0; }
  }
  const mix = (a, b) => a + (b - a) * d, f = 1 - d * 0.3 * (0.5 + 0.5 * beat);
  for (const [x, y, th0, th1, L, c, sw] of [[2.4, -2, 1.38, 0.5, 17, 8, -0.1], [2.6, -6, 1.22, -0.3, 25, 9.5, 0.12]]) for (const s of [-1, 1]) {
    if (d > 0.5 && det >= 1) membrane(g, x, y, s, mix(th0, th1) - sw * beat, Math.min(1, f + 0.18), L, c, det, T, 0.35);      // a ghost of the wing a moment ago: the beat is fast
    membrane(g, x, y, s, mix(th0, th1) + sw * beat * d, f, L, c, det, T);
  }
  form(g, () => smooth(g, [[0, -10.5], [3.8, -8.6], [5, -4], [3.6, 0.5], [0, 2], [-3.6, 0.5], [-5, -4], [-3.8, -8.6]]), S, lit(g, 0, -4, 6, S, '#46362c', 1.45, 0.45), 2, tex);
  if (det >= 1) hard(g, box(0, -3.6, 4.4, 3.2, 0.7), S, METAL, 0.55);
  const open = 1 + k * 3;
  for (const s of [-1, 1]) claw(g, s * 1.8, -15, -Math.PI / 2 - s * (0.25 - open * 0.16), 5, 1);
  form(g, () => smooth(g, [[0, -16.5], [3, -15], [3.8, -12], [2.6, -9.6], [0, -9], [-2.6, -9.6], [-3.8, -12], [-3, -15]]), S, lit(g, 0, -12.5, 4, S, '#33271f', 1.4, 0.45), 1.4, tex);
  glowOn(g, T, det, 4); g.fillStyle = T.light; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 2.5, -13, det === 0 ? 1.6 : 1, det === 0 ? 2 : 1.5, s * 0.5, 0, TAU); g.fill(); } g.shadowBlur = 0;
}
const silHarrier = p => [{ pts: oval(0, 4, 5, 18), h: 0.4 }, p.d > 0.5 ? { pts: [[-24, -10], [0, -7], [24, -10], [16, 5], [0, 1], [-16, 5]], h: 0.3 } : { pts: box(0, 4, 22, 24, 6), h: 0.15 }];

// Drake: glides on two broad skin wings stretched over long finger bones, a whip of a tail behind. It never lands.
// The sac on its back feeds what it spits; the mouth lights as a shot comes.
function drawDrake(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const flap = Math.sin(p.w), f = 0.86 + 0.14 * flap, k = p.k[0], hide = det >= 2 ? hideCanvas() : null, sway = Math.sin(p.w - 1.2) * 4;
  leg(g, [[0, 13], [sway * 0.25, 25], [sway * 0.8, 37], [sway * 1.4, 47]], [6.5, 4.2, 2.2, 0.8], S, '#3a2c25', 1.3);
  glowOn(g, T, det, 4); g.fillStyle = T.glow; path(g, [[sway * 1.4, 43], [sway * 1.4 + 2.6, 47.5], [sway * 1.5, 52], [sway * 1.4 - 2.6, 47.5]]); g.fill(); g.shadowBlur = 0;
  for (const s of [-1, 1]) {
    g.save(); g.scale(s, 1);
    const Sm = [S[0] * s, S[1]], el = [23 * f, -15 + flap * 1.5], tip = [43 * f, -4 + flap * 3], f2 = [35 * f, 8], f3 = [21 * f, 15];
    form(g, () => smooth(g, [[4, -11], el, tip, [40 * f, 2], f2, [27 * f, 5], f3, [12 * f, 9], [4, 12]]), Sm, lit(g, 20, 0, 26, Sm, det === 0 ? '#6c5646' : '#3d2c25', 1.35, 0.5), 2, hide, 0.6);
    g.strokeStyle = T.glow; g.globalAlpha = 0.5; g.lineWidth = det === 0 ? 1.6 : 0.5;      // veins between the fingers
    g.beginPath(); for (const q of [[38 * f, 3], [28 * f, 9], [15 * f, 10]]) { g.moveTo(8, 0); g.quadraticCurveTo(q[0] * 0.5, q[1] * 0.2 - 3, q[0], q[1]); } g.stroke(); g.globalAlpha = 1;
    g.strokeStyle = '#1d1512'; g.lineWidth = det === 0 ? 1.8 : 1; for (const q of [f2, f3]) { g.beginPath(); g.moveTo(el[0], el[1]); g.quadraticCurveTo((el[0] + q[0]) / 2 + 3, (el[1] + q[1]) / 2 - 2, q[0], q[1]); g.stroke(); }
    leg(g, [[4, -9], el, tip], [4.6, 3.2, 0.9], Sm, det === 0 ? '#75654f' : '#2a1f1a', 1);
    g.restore();
  }
  form(g, () => smooth(g, [[0, -15], [5.5, -10], [7, 0], [5, 11], [0, 16], [-5, 11], [-7, 0], [-5.5, -10]]), S, lit(g, 0, 0, 14, S, '#46352c', 1.4, 0.45), 3, hide, 0.7);
  { const q = 1 + (p.idle || 0) * 0.03 + k * 0.16, sg = g.createRadialGradient(S[0], 5 + S[1] * 1.5, 0.4, 0, 5.5, 7 * q);      // the sac
    sg.addColorStop(0, T.glow); sg.addColorStop(0.5, shade(T.paint, 0.8)); sg.addColorStop(1, shade(T.paint, 0.3));
    glowOn(g, T, det, 4); ell(g, 0, 5.5, 3.9 * q, 5.6 * q); g.fillStyle = sg; g.fill(); g.shadowBlur = 0; g.strokeStyle = 'rgba(10,7,6,.85)'; g.lineWidth = 0.6; g.stroke();
    if (det >= 1) { g.strokeStyle = '#15181b'; g.lineWidth = 1.7; g.beginPath(); g.moveTo(-4.4, 5); g.quadraticCurveTo(0, 6.8, 4.4, 5); g.stroke(); for (const s of [-1, 1]) hard(g, box(s * 5, 5.2, 2.4, 4.4, 0.6), S, METAL, 0.55); } }
  g.save(); g.translate(0, -k * 2.5);
  if (det >= 1) hard(g, [[-5, -14.5], [5, -14.5], [4.2, -11.5], [-4.2, -11.5]], S, METAL, 0.6);      // collar
  for (const s of [-1, 1]) claw(g, s * 3.2, -17, Math.PI / 2 - s * 0.55, 8, 1.3);      // horns swept back
  form(g, () => smooth(g, [[0, -28], [3.6, -24.5], [4.7, -18.5], [3, -14], [0, -13], [-3, -14], [-4.7, -18.5], [-3.6, -24.5]]), S, lit(g, 0, -20, 8, S, SHELL_D, 1.45, 0.5), 2, det >= 2 ? shellCanvas() : null);
  if (det >= 1) { g.strokeStyle = 'rgba(10,7,6,.6)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(0, -26.5); g.lineTo(0, -14); g.stroke(); for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 2.4, -22.4, 1.2, 0.8, s * 0.4, 0, TAU); g.fillStyle = '#0b0807'; g.fill(); } }
  glowOn(g, T, det); g.fillStyle = T.light; g.beginPath(); g.arc(0, -27.8, 0.9 + k * 2.4, 0, TAU); g.fill(); g.shadowBlur = 0;
  g.restore();
}
const silDrake = () => [{ pts: oval(0, 2, 7, 18), h: 0.5 }, { pts: [[-42, -4], [-23, -15], [0, -11], [23, -15], [42, -4], [21, 15], [0, 11], [-21, 15]], h: 0.3 }, { pts: box(0, 32, 5, 30, 2), h: 0.2 }];

// Climber: eight long hooked legs splayed wide round a low shelled body, so it can go up a cliff face or down
// into a chasm and out again. Jaws at the front, a cluster of lit eyes.
const CLIMB_A = [-1.05, -0.38, 0.3, 0.98];
function drawClimber(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const tex = det >= 2 ? shellCanvas() : null, mv = p.moving ? 1 : 0, ph = p.w / TAU, idle = p.breathe || 0, k = p.k[0], ex = det === 0 ? 1.7 : det === 1 ? 1.25 : 1;
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const a = CLIMB_A[i], [al, up] = gait(ph + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5, mv), R = 27 + (i === 0 ? 2 : 0) - up * 4;
    const hip = [s * 6.5 * Math.cos(a * 0.6), 1 + Math.sin(a) * 7], foot = [s * Math.cos(a) * R, 1 + Math.sin(a) * R + al * 5.5 + idle * 0.7 * (i % 2 ? 1 : -1)], kn = ik(hip, foot, 15, 15.5, a < 0 ? -s : s);
    leg(g, [hip, kn, foot], [4.2 * ex, 3.1 * ex, 1.1 * ex], S, det === 0 ? '#75654f' : '#33261f', 1.2);
    if (det >= 1) { g.beginPath(); g.arc(kn[0], kn[1], 1.7, 0, TAU); g.fillStyle = '#2a1f1a'; g.fill(); g.strokeStyle = 'rgba(10,7,6,.6)'; g.lineWidth = 0.4; g.stroke(); claw(g, foot[0], foot[1], Math.atan2(foot[1] - kn[1], foot[0] - kn[0]) + s * 0.9, 4.2, 0.9); }
  }
  form(g, () => smooth(g, [[0, 1.5], [8, 3.5], [11.5, 11], [9, 19.5], [0, 23], [-9, 19.5], [-11.5, 11], [-8, 3.5]]), S, lit(g, 0, 12, 13, S, '#6a5b4c', 1.4, 0.42), 3.2, tex);
  glowOn(g, T, det, 3); g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 2.2 : 0.7;      // seams
  for (const [y, w] of [[9, 9.6], [15.5, 9]]) { g.beginPath(); g.moveTo(-w, y); g.quadraticCurveTo(0, y + 3, w, y); g.stroke(); }
  g.beginPath(); g.moveTo(-6.4, 2.6); g.quadraticCurveTo(0, 5.2, 6.4, 2.6); g.stroke(); g.shadowBlur = 0;
  if (det >= 2) for (const y of [7, 13.5, 19.5]) hard(g, oval(0, y, 1.6, 1.6, 6), S, METAL, 0.5);
  const open = 1 + k * 3.2 + mv * (0.5 + 0.5 * Math.sin(p.w * 2));
  for (const s of [-1, 1]) claw(g, s * 2.8, -11.5, -Math.PI / 2 - s * (0.25 - open * 0.16), 7.5, 1.5);
  form(g, () => smooth(g, [[0, -13.5], [6.4, -11], [8.6, -3.5], [6, 2.6], [0, 4.2], [-6, 2.6], [-8.6, -3.5], [-6.4, -11]]), S, lit(g, 0, -5, 9, S, '#40342c', 1.4, 0.42), 2.6, tex);
  if (det >= 1) hard(g, box(0, -2, 5, 3.4, 0.7), S, METAL, 0.55);
  glowOn(g, T, det, 3); g.fillStyle = T.light; for (const [x, y, r] of [[2, -10.6, 0.9], [4.4, -8.6, 0.8], [-2, -10.6, 0.9], [-4.4, -8.6, 0.8]]) { g.beginPath(); g.arc(x, y, det === 0 ? r * 1.8 : r, 0, TAU); g.fill(); } g.shadowBlur = 0;
}
const silClimber = () => [{ pts: oval(0, 5, 11, 18), h: 0.5 }, { pts: box(0, 2, 54, 46, 16), h: 0.12 }];

// Nest: a mound of hide and shell around a glowing pit, roots running out, relay masts grown into it.
const NEST_R = rng(77), NEST_EDGE = Array.from({ length: 26 }, () => 0.9 + NEST_R() * 0.13), NEST_ROOT = Array.from({ length: 9 }, (_, i) => [i * TAU / 9 + NEST_R() * 0.4, 118 + NEST_R() * 26, NEST_R() - 0.5]);
function nestEdge() { return NEST_EDGE.map((e, i) => [Math.cos(i * TAU / 26) * 86 * e, Math.sin(i * TAU / 26) * 86 * e]); }
function drawNest(g, p, S, det, T) {
  const pulse = 0.5 + 0.5 * Math.sin(p.w);
  for (const [a, len, bend] of NEST_ROOT) {      // roots
    const c = Math.cos(a), s = Math.sin(a), nx = -s, ny = c, bx = c * len * 0.7 + nx * bend * 30, by = s * len * 0.7 + ny * bend * 30;
    g.beginPath(); g.moveTo(c * 60 + nx * 11, s * 60 + ny * 11); g.quadraticCurveTo(bx + nx * 5, by + ny * 5, c * len, s * len); g.quadraticCurveTo(bx - nx * 5, by - ny * 5, c * 60 - nx * 11, s * 60 - ny * 11); g.closePath();
    g.fillStyle = lit(g, c * 90, s * 90, 30, S, '#33261f'); g.fill(); g.strokeStyle = 'rgba(8,6,5,.85)'; g.lineWidth = 1; g.stroke();
  }
  const edge = nestEdge();
  g.beginPath(); edge.forEach((q, i) => { const n = edge[(i + 1) % edge.length], mx = (q[0] + n[0]) / 2, my = (q[1] + n[1]) / 2; i ? g.quadraticCurveTo(q[0], q[1], mx, my) : g.moveTo(mx, my); }); g.closePath();
  const mg = g.createRadialGradient(S[0] * 34, S[1] * 34, 8, 0, 0, 96); mg.addColorStop(0, '#6a5342'); mg.addColorStop(0.6, HIDE); mg.addColorStop(1, '#201713');
  g.fillStyle = mg; g.fill(); g.strokeStyle = 'rgba(8,6,5,.95)'; g.lineWidth = 1.4; g.stroke();
  for (const [count, r0, r1, base, off] of [[11, 50, 78, SHELL, 0.1], [7, 30, 45, SHELL_D, 0.4]]) for (let i = 0; i < count; i++) {      // rings of shell plates, each lit by where it faces
    const a0 = off + i * TAU / count, a1 = a0 + TAU / count * 0.84, am = (a0 + a1) / 2, f = Math.cos(am) * S[0] + Math.sin(am) * S[1];
    g.beginPath(); g.arc(0, 0, r1, a0, a1); g.arc(0, 0, r0, a1 - 0.03, a0 + 0.03, true); g.closePath();
    g.fillStyle = shade(base, 0.8 + 0.5 * f); g.fill(); g.strokeStyle = 'rgba(8,6,5,.8)'; g.lineWidth = 0.9; g.stroke();
    if (det >= 1) { g.strokeStyle = f > 0 ? 'rgba(255,246,230,.28)' : 'rgba(0,0,0,.3)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r1 - 2.5, a0 + 0.05, a1 - 0.05); g.stroke(); }
  }
  for (const a of [0.55, 2.65, 4.75]) {      // relay masts: hardware, drawn like the mechs' plate
    const cx = Math.cos(a) * 64, cy = Math.sin(a) * 64, hex = Array.from({ length: 6 }, (_, i) => [cx + Math.cos(i * TAU / 6) * 12, cy + Math.sin(i * TAU / 6) * 12]), top = inset(hex, 0.6);
    g.strokeStyle = T.glow; g.globalAlpha = 0.5 + 0.4 * pulse; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(Math.cos(a) * 24, Math.sin(a) * 24); g.stroke(); g.globalAlpha = 1;
    path(g, hex); g.fillStyle = METAL; g.fill();
    for (let i = 0; i < 6; i++) { const A = hex[i], Bq = hex[(i + 1) % 6], dx = Bq[0] - A[0], dy = Bq[1] - A[1], l = Math.hypot(dx, dy), f = (dy / l) * S[0] + (-dx / l) * S[1]; g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(Bq[0], Bq[1]); g.lineTo(top[(i + 1) % 6][0], top[(i + 1) % 6][1]); g.lineTo(top[i][0], top[i][1]); g.closePath(); g.fillStyle = f > 0 ? `rgba(255,250,240,${f * 0.3})` : `rgba(0,0,0,${-f * 0.45})`; g.fill(); }
    path(g, hex); g.strokeStyle = 'rgba(8,9,10,.9)'; g.lineWidth = 0.9; g.stroke();
    glowOn(g, T, det); g.fillStyle = T.light; g.beginPath(); g.arc(cx, cy, 3, 0, TAU); g.fill(); g.shadowBlur = 0;
  }
  // the pit
  g.beginPath(); g.arc(0, 0, 25, 0, TAU); g.fillStyle = '#0d0807'; g.fill();
  const pg = g.createRadialGradient(0, 0, 1, 0, 0, 25); pg.addColorStop(0, T.light); pg.addColorStop(0.35, T.glow); pg.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.45 + 0.5 * pulse; g.fillStyle = pg; g.fill(); g.globalAlpha = 1;
  g.fillStyle = '#e2d3b9'; for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + 0.2, c = Math.cos(a), s = Math.sin(a); g.beginPath(); g.moveTo(c * 26 - s * 3, s * 26 + c * 3); g.lineTo(c * 15, s * 15); g.lineTo(c * 26 + s * 3, s * 26 - c * 3); g.closePath(); g.fill(); }
  g.beginPath(); g.arc(0, 0, 26, 0, TAU); g.strokeStyle = 'rgba(8,6,5,.95)'; g.lineWidth = 1.2; g.stroke();
}
const silNest = () => [{ pts: nestEdge(), h: 1.5 }];

// ---------- stations: old terraforming works, built from the same plate as the mechs ----------
// Lights and stripes take the holder's colour (team 'grey' when nobody holds it).
const SLAB = ['#6a5d52', '#3d352f'], MARK = ['#9a8648', '#5e5230'];
const turn = (pts, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(q => [q[0] * c - q[1] * s, q[0] * s + q[1] * c]); };
const beam = (x1, y1, x2, y2, w) => { const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2; return [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]]; };
const slab = pts => ({ name: 'pad', tone: SLAB, pts, low: true, h: 0, cut: 0.94 });
const mark = pts => ({ name: 'mark', tone: MARK, pts, h: 0, cut: 0.6 });
function buildBase() {      // landing site: a pad, a dropship, a gun at each corner
  const P = [slab(turn(oval(0, 0, 104, 104, 8), Math.PI / 8))];
  for (const a of [0, 1, 2, 3]) P.push(mark(turn(box(0, -84, 34, 5, 1), a * Math.PI / 2)));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    for (const o of [-4, 4]) P.push({ name: 'barrel', pts: box(sx * 62 + o, sy * 62 + sy * 14, 4, 20, 1) });
    P.push({ name: 'pod', pts: oval(sx * 62, sy * 62, 14, 14, 8), paint: true, band: [10, 5] });
    P.push({ name: 'head', pts: oval(sx * 62, sy * 62, 6, 6, 6) });
  }
  for (const sx of [-1, 1]) { P.push({ name: 'thigh', pts: box(sx * 30, 24, 16, 30, 4), band: [8, 6], paint: true }); P.push({ name: 'pack', pts: box(sx * 20, 44, 14, 16, 3) }); }
  P.push({ name: 'hull', pts: [[0, -54], [15, -38], [20, 8], [26, 34], [18, 46], [-18, 46], [-26, 34], [-20, 8], [-15, -38]], bandB: [30, 6], detail: true, h: 1.3 });
  P.push({ name: 'head', pts: [[-7, -40], [7, -40], [9, -24], [-9, -24]] });
  return { P, sensor: [-5, -36, 10, 2.4], lights: [[-16, 30, 10, 3], [6, 30, 10, 3]], lit: true };
}
function buildPump() {      // extractor: a drill tower feeding three tanks
  const P = [slab(turn(oval(0, 0, 84, 84, 8), Math.PI / 8))];
  for (const a of [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6]) {
    const c = Math.cos(a), s = Math.sin(a);
    P.push({ name: 'barrel', pts: beam(0, 0, c * 54, s * 54, 7), h: 0.5 });
    P.push({ name: 'pod', pts: oval(c * 56, s * 56, 19, 19, 10), paint: true, band: [14, 7] });
    P.push({ name: 'head', pts: oval(c * 56, s * 56, 7, 7, 6) });
  }
  P.push({ name: 'hull', pts: turn(oval(0, 0, 27, 27, 8), Math.PI / 8), h: 1.8 });
  P.push({ name: 'pack', pts: oval(0, 0, 14, 14, 6), h: 2.2 });
  return { P, sensor: [-4, -1.5, 8, 3], lights: [], lit: true };
}
function buildFoundry() {      // foundry: a long hall with a ridged roof, two stacks and a bay door
  const P = [slab(box(0, 0, 196, 160, 24))];
  P.push(mark(box(-12, 70, 70, 5, 1)));
  P.push({ name: 'hull', pts: box(-12, -4, 124, 96, 10), bandB: [22, 7], detail: true, h: 1.4 });
  for (const i of [-1, 0, 1]) P.push({ name: 'pod', pts: box(-12 + i * 36, -12, 28, 58, 5), paint: true, h: 1.6 });
  P.push({ name: 'pack', pts: box(-12, 48, 62, 14, 3) });
  P.push({ name: 'thigh', pts: box(70, 4, 30, 78, 5), band: [8, 6], h: 1.2 });
  for (const y of [-18, 16]) { P.push({ name: 'barrel', pts: oval(70, y, 12, 12, 8), cut: 0.7, h: 2.6 }); P.push({ name: 'leg', pts: oval(70, y, 6.5, 6.5, 8), h: 2.6 }); }
  return { P, sensor: [-36, 46.5, 12, 2.6], lights: [[12, 46.5, 12, 2.6]], lit: true, hot: [[58, 36, 24, 3.5]] };
}
function buildLab() {      // lab: a faceted dome, an annex and a dish
  const P = [slab(turn(oval(0, 0, 84, 84, 8), Math.PI / 8))];
  P.push({ name: 'thigh', pts: box(46, 26, 32, 40, 5), band: [8, 6], paint: true });
  P.push({ name: 'barrel', pts: beam(-18, -12, -46, -40, 6), h: 0.6 });
  P.push({ name: 'head', pts: oval(-48, -42, 17, 17, 10), cut: 0.55, h: 1.5 });
  P.push({ name: 'leg', pts: oval(-48, -42, 4, 4, 6), h: 1.8 });
  P.push({ name: 'hull', pts: oval(0, 4, 36, 36, 12), cut: 0.45, h: 1.5 });
  P.push({ name: 'pod', pts: oval(0, 4, 16, 16, 12), paint: true, cut: 0.5, band: [12, 6], h: 1.8 });
  return { P, sensor: [-4, 2.5, 8, 3], lights: [[34, 40, 8, 2.6], [50, 40, 8, 2.6]], lit: true };
}
function buildSkyport() {      // skyport: a landing circle ringed with lights, a hangar, a control tower, two fuel tanks
  const P = [slab(turn(oval(0, 0, 100, 100, 8), Math.PI / 8))], L = [];
  for (let i = 0; i < 8; i++) { P.push(mark(turn(box(0, -40, 17, 4, 1), i * Math.PI / 4))); const a = i * Math.PI / 4 + Math.PI / 8; L.push([Math.cos(a) * 56 - 2, Math.sin(a) * 56 + 14 - 2, 4, 4]); }
  for (const q of P.slice(1)) q.pts = q.pts.map(v => [v[0], v[1] + 14]);      // the circle sits toward the open end of the pad
  P.push(mark(box(0, 14, 24, 4, 1))); P.push(mark(box(0, 14, 4, 24, 1)));
  P.push({ name: 'hull', pts: box(0, -66, 80, 28, 6), bandB: [7, 5], h: 1.3 });      // hangar
  for (const i of [-1, 0, 1]) P.push({ name: 'pod', pts: box(i * 25, -68, 21, 19, 4), paint: true, h: 1.5 });
  P.push({ name: 'pack', pts: box(0, -50.5, 46, 5, 1.5) });      // its door
  P.push({ name: 'thigh', pts: box(62, 40, 22, 22, 5), band: [6, 5], paint: true, h: 1.2 });      // tower
  P.push({ name: 'head', pts: turn(oval(0, 0, 9.5, 9.5, 8), Math.PI / 8).map(v => [v[0] + 62, v[1] + 40]), cut: 0.6, h: 2.8 });
  P.push({ name: 'leg', pts: oval(62, 40, 3.6, 3.6, 6), h: 3 });
  P.push({ name: 'barrel', pts: beam(-62, 30, -50, 58, 5), h: 0.4 });      // tanks and the pipe between them
  for (const [x, y] of [[-64, 28], [-48, 60]]) { P.push({ name: 'pod', pts: oval(x, y, 12, 12, 10), paint: true, band: [9, 5] }); P.push({ name: 'head', pts: oval(x, y, 4.5, 4.5, 6) }); }
  return { P, sensor: [58, 38.5, 8, 3], lights: L, lit: true };
}

// ---------- kinds ----------
// u: map units per design unit. e: half-size of the body picture in design units. walk: cycles a second. fire: shots a second.
const mech = (build, extra) => ({ plates: true, build, sil: pose => { const B = build(pose); return B.P.filter(p => p.h !== 0).map(p => ({ pts: p.top && B.aim ? place(p.pts.map(q => [q[0] - B.pivot[0], q[1] - B.pivot[1]]), B.pivot[0], B.pivot[1], B.aim) : p.pts, h: p.h ?? (p.low ? 0.4 : 1) })); }, ...extra });
export const KINDS = {
  line: mech(buildLine, { u: 0.041, e: 58, walk: 0.83, fire: 2.2, guns: 2 }),
  siege: mech(buildSiege, { u: 0.047, e: 102, walk: 0.6, fire: 0.5, guns: 1, deploys: true }),
  flanker: mech(buildFlanker, { u: 0.044, e: 50, walk: 1.7, fire: 3, guns: 2 }),
  // `alt`: it flies, this many map units up (its shadow falls that far away). `still`: nothing in its picture moves with the
  // walk cycle. `spin`: lift fans, drawn turning over the picture. For the striker `deploy` is the bomb load (1 = aboard).
  sentinel: mech(buildSentinel, { u: 0.041, e: 62, walk: 0.83, fire: 3, guns: 2 }),
  skiff: mech(buildSkiff, { u: 0.04, e: 50, walk: 1, fire: 4, guns: 2, alt: 3, still: true, spin: [[-24, -2, 8.6], [24, -2, 8.6]] }),
  striker: mech(buildStriker, { u: 0.046, e: 50, walk: 1, fire: 0, guns: 0, noFlash: true, alt: 3.6, still: true, deploys: true, spin: [[-22, 5, 7.8], [22, 5, 7.8]] }),
  grazer: { draw: drawGrazer, sil: silGrazer, u: 0.055, e: 32, walk: 2.4, fire: 2.5, guns: 1, noFlash: true },
  hauler: { draw: drawHauler, sil: silHauler, u: 0.05, e: 74, walk: 0.7, fire: 1.2, guns: 1, noFlash: true },
  tender: { draw: drawTender, sil: silTender, u: 0.056, e: 36, walk: 1.1, fire: 1, guns: 1, spit: [0, -22] },
  // For the harrier `deploy` is how far it is off the ground: 1 flying, 0 down and biting.
  harrier: { draw: drawHarrier, sil: silHarrier, u: 0.05, e: 34, walk: 2.5, fire: 2.5, guns: 1, noFlash: true, alt: 3, always: true, deploys: true },
  drake: { draw: drawDrake, sil: silDrake, u: 0.046, e: 56, walk: 1.2, fire: 1, guns: 1, spit: [0, -29], alt: 3.4, always: true },
  climber: { draw: drawClimber, sil: silClimber, u: 0.052, e: 40, walk: 1.8, fire: 2.2, guns: 1, noFlash: true },
  base: mech(buildBase, { u: 0.06, e: 112, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  pump: mech(buildPump, { u: 0.06, e: 92, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  foundry: mech(buildFoundry, { u: 0.055, e: 112, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  lab: mech(buildLab, { u: 0.06, e: 92, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  skyport: mech(buildSkyport, { u: 0.06, e: 108, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  nest: { draw: drawNest, sil: silNest, u: 0.062, e: 150, walk: 0.35, fire: 0, guns: 0, noFlash: true, fixed: true, always: true },
};

function poseOf(K, o, quant) {
  const t = o.t || 0, seed = o.seed || 0, moving = !!o.moving || !!K.always, d = K.deploys ? Math.max(0, Math.min(1, o.deploy || 0)) : 0;
  let ph = frac(t * (moving ? K.walk : 0.45) + seed * 0.37);      // standing still, the cycle runs slowly and drives small idle movements instead
  const nf = K.nf || NF;
  if (quant) ph = Math.floor(ph * nf) / nf;
  let aim = o.aim == null || !K.plates || K.fixed ? 0 : o.aim - o.f;
  aim -= Math.round(aim / TAU) * TAU;
  const aimI = Math.round(aim / (TAU / NA)); if (quant) aim = aimI * TAU / NA;
  let idle = moving ? 0 : Math.sin(ph * TAU), idle2 = moving ? 0 : Math.sin(ph * 2 * TAU + 1), look = 0, shuf = 0, act = 0;
  if (K.plates && !moving) {      // a standing mech is still, and now and then does one small thing: a look to one side, or a shift of a foot
    idle = idle2 = 0; ph = 0;
    const c = t / 4.5 + seed * 0.617, slot = Math.floor(c), r = rng(slot * 7 + (seed | 0) * 13 + 5), pick = r(), start = r() * 0.6, u = (frac(c) - start) / 0.3;
    if (!o.firing && pick < 0.75 && u > 0 && u < 1) {
      let e = Math.sin(Math.PI * u); e = Math.min(1, e * 1.6);      // out, hold, back
      if (quant) e = Math.round(e * 5) / 5;
      const kind = pick < 0.28 ? 1 : pick < 0.56 ? 2 : pick < 0.66 ? 3 : 4;      // look left, look right, shift left foot, shift right foot
      if (kind < 3) look = (kind === 1 ? -1 : 1) * e; else shuf = (kind === 3 ? -1 : 1) * e;
      act = e ? kind * 6 + Math.round(e * 5) : 0;
    }
  }
  const k = [], n = [];
  for (let i = 0; i < Math.max(1, K.guns); i++) { const c = t * K.fire + seed * 0.61 + i / Math.max(1, K.guns); n.push(Math.floor(c)); k.push(o.firing && K.fire ? Math.max(0, 1 - frac(c) * (K.plates ? 5 : 2.5)) : 0); }
  return { w: ph * TAU, frame: act || (K.still ? 0 : Math.round(ph * nf) % nf), look, shuf, moving, d: quant ? Math.round(d * 4) / 4 : d, k: quant && K.plates ? k.map(() => 0) : k, kLive: k, n, breathe: idle, idle, idle2, aim, aimI };
}
const local = (S, phi) => { const c = Math.cos(phi), s = Math.sin(phi); return [S[0] * c + S[1] * s, -S[0] * s + S[1] * c]; };      // the sun's direction as the unit sees it

function shadowShape(g, sil, S, len) {      // one solid shape, so overlapping parts do not darken it
  g.beginPath();
  for (const q of sil) for (let i = 0; i <= 8; i++) { const o = i / 8 * q.h * len; q.pts.forEach((v, j) => (j ? g.lineTo(v[0] - S[0] * o, v[1] - S[1] * o) : g.moveTo(v[0] - S[0] * o, v[1] - S[1] * o))); g.closePath(); }
  g.fill('nonzero');
}
function bodyShape(g, K, pose, S, det, o) {
  if (K.plates) drawPlates(g, K.build(pose), S, det, K.livery ? { ...o, livery: K.livery } : o); else K.draw(g, pose, S, det, TEAMS[o.team] || TEAMS.orange);
}

const FLASH = [
  s => { const o = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.32 : (i === 0 ? s * 1.9 : s * 0.85); o.push([Math.cos(a) * r, Math.sin(a) * r]); } return o; },      // star
  s => [[0, -s * 2.7], [s * 0.26, -s * 0.5], [s * 1.15, -s * 0.3], [s * 0.3, 0], [0, s * 0.4], [-s * 0.3, 0], [-s * 1.15, -s * 0.3], [-s * 0.26, -s * 0.5]],      // lance with side jets
  s => { const o = []; for (let i = 0; i < 11; i++) { const a = i * TAU / 11, r = s * (i % 2 ? 0.62 : 1.05 - (i % 3) * 0.12); o.push([Math.cos(a) * r, -s * 0.55 + Math.sin(a) * r]); } return o; },      // ragged bloom
  s => [[0, s * 0.3], [-s * 0.28, -s * 0.3], [-s * 0.95, -s * 2], [-s * 0.12, -s * 0.95], [0, -s * 1.3], [s * 0.12, -s * 0.95], [s * 0.95, -s * 2], [s * 0.28, -s * 0.3]],      // forked
];
function flashes(g, K, pose, o, simple) {
  if (K.noFlash) return;
  const B = K.spit ? null : K.build(pose), pts = K.spit ? [[K.spit[0], K.spit[1], 0.4]] : B.flash, T = TEAMS[o.team] || TEAMS.blue;
  if (B && B.aim) { g.save(); about(g, B.pivot[0], B.pivot[1], B.aim); }
  pts.forEach(([x, y, big], i) => {
    const k = pose.kLive[i], n = pose.n[i]; if (!(k > 0.05)) return;
    const s = (6 + 12 * k) * big * (0.85 + (((n * 5) % 4 + 4) % 4) * 0.1);
    g.save(); g.translate(x, y); g.rotate(((((n * 7) % 5 + 5) % 5) - 2) * 0.06);
    if (K.spit) { g.fillStyle = T.light; if (!simple) { g.shadowColor = T.glow; g.shadowBlur = 8; } g.beginPath(); g.ellipse(0, -s * 0.5, s * 0.45, s * 0.9, 0, 0, TAU); g.fill(); g.restore(); return; }
    if (!simple) { const gr = g.createRadialGradient(0, -s * 0.4, 0, 0, -s * 0.4, s * 2.2); gr.addColorStop(0, `rgba(255,214,150,${0.7 * k})`); gr.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, -s * 0.4, s * 2.2, 0, 7); g.fill(); }
    g.fillStyle = '#fff6dc'; path(g, FLASH[((n * 3 + i) % 4 + 4) % 4](s)); g.fill();
    g.restore();
  });
  if (B && B.aim) g.restore();
}

// ---------- pictures kept for stamping ----------
const cache = new Map();
const LIVE = 1.2;      // device pixels per design unit above which a unit is drawn live
function sprite(kind, K, layer, dir, pose, kq, o) {
  const hq = layer === 'b' ? o.hurtQ || 0 : 0;
  const key = `${kind}|${layer}|${dir}|${layer === 's' ? 0 : pose.frame}|${pose.moving ? 1 : 0}|${pose.d}|${kq.toFixed(3)}|${o.livery || ''}|${o.team || ''}|${layer === 's' || (kq < 0.9 && !hq && layer !== 'w') ? 0 : (o.seed || 0) % 3}|${hq}|${pose.aimI}`;
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 4000) cache.clear();
  const e = K.e + (layer === 's' && !K.alt ? SHADOW * 1.5 : 0), N = Math.ceil(2 * e * kq) + 2;
  c = document.createElement('canvas'); c.width = c.height = N; c.e = e;
  const g = c.getContext('2d'), phi = K.fixed ? 0 : dir * TAU / ND + Math.PI / 2, S = local(SUN, phi);
  g.translate(N / 2, N / 2); g.scale(kq, kq); g.rotate(phi);
  if (layer === 's') { g.fillStyle = '#070606'; shadowShape(g, K.sil({ ...pose, moving: false, w: 0 }), S, K.alt ? AIR_SHADOW : SHADOW); }
  else if (layer === 'w') {      // a wreck: the mark it left on the ground, bits thrown off, then the burnt and broken body
    const c2 = document.createElement('canvas'); c2.width = c2.height = N;
    const g2 = c2.getContext('2d'), sd = (o.seed || 0) % 3, r = rng(sd * 5 + 3), R = K.e * 0.6, mech = !!K.plates;
    g2.translate(N / 2, N / 2); g2.scale(kq, kq); g2.rotate(phi);
    bodyShape(g2, K, pose, S, kq < 0.35 ? 0 : kq < 0.9 ? 1 : 2, o); damage(g2, K, 2, sd, true);
    const gr = g.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.25); gr.addColorStop(0, mech ? 'rgba(8,6,5,.62)' : 'rgba(26,10,6,.6)'); gr.addColorStop(1, 'rgba(8,6,5,0)');
    g.fillStyle = gr; g.fillRect(-K.e, -K.e, K.e * 2, K.e * 2);
    for (let i = 0; i < 7; i++) { const a = r() * TAU, d = R * (0.75 + r() * 0.5), z = K.e * (0.025 + r() * 0.04); path(g, oval(Math.cos(a) * d, Math.sin(a) * d, z * (0.6 + r()), z, 5)); g.fillStyle = mech ? '#1d1f21' : r() < 0.5 ? '#2a1c16' : '#4b4036'; g.fill(); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 0.5; g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c2, 0, 0);
  } else {
    bodyShape(g, K, pose, S, kq < 0.35 ? 0 : kq < 0.9 ? 1 : 2, o); if (hq) damage(g, K, hq, (o.seed || 0) % 3, false);
    if (kq < 0.9) {      // seen small, a body gets a dark line round it so it stands off the ground
      const c2 = document.createElement('canvas'); c2.width = c2.height = N; const g2 = c2.getContext('2d'), w = 1.4;
      for (let i = 0; i < 8; i++) g2.drawImage(c, Math.cos(i * TAU / 8) * w, Math.sin(i * TAU / 8) * w);
      g2.globalCompositeOperation = 'source-in'; g2.fillStyle = 'rgba(5,3,3,.85)'; g2.fillRect(0, 0, N, N);
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-over'; g.drawImage(c2, 0, 0); g.globalCompositeOperation = 'source-over';
    }
  }
  cache.set(key, c);
  return c;
}
for (const K of Object.values(KINDS)) K.nf = Math.max(8, Math.min(16, Math.ceil(14 / K.walk)));      // slow walkers get more pictures per step, so nothing moves in jerks
export function spriteCount() { return cache.size; }

function plan(kind, o) {
  const K = KINDS[kind], k = (o.px || 4) * K.u, hq = o.hurt > 0.66 ? 2 : o.hurt > 0.33 ? 1 : 0, live = k > LIVE && !hq;
  return { K, k, live, hq, pose: poseOf(K, o, !live), kq: Math.pow(1.3, Math.ceil(Math.log(k) / Math.log(1.3))), dir: K.fixed ? 0 : ((Math.round(o.f / (TAU / ND)) % ND) + ND) % ND };
}
function stamp(ctx, c, K, o, dir) {
  const h = c.e * K.u; let r = K.fixed || dir == null ? 0 : o.f - dir * TAU / ND; r -= Math.round(r / TAU) * TAU;
  if (Math.abs(r) < 0.01) { ctx.drawImage(c, o.x - h, o.y - h, h * 2, h * 2); return; }
  ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(r); ctx.drawImage(c, -h, -h, h * 2, h * 2); ctx.restore();
}
function enter(ctx, K, o) { const phi = K.fixed ? 0 : o.f + Math.PI / 2; ctx.save(); ctx.translate(o.x, o.y); ctx.scale(K.u, K.u); ctx.rotate(phi); return local(SUN, phi); }

// Something in the air throws its shadow well away from itself, down-sun, and fainter. `o.up` (0 to 1, default 1) is how far
// off the ground it is just now: a harrier coming down to bite brings its shadow in under it.
const AIR_SHADOW = 3;
export function drawShadow(ctx, kind, o) {
  const { K, live, pose, kq, dir } = plan(kind, o), a = ctx.globalAlpha, up = K.alt ? (o.up == null ? 1 : Math.max(0, Math.min(1, o.up))) : 0;
  ctx.globalAlpha = a * (0.55 - 0.2 * up);
  if (K.alt) { ctx.save(); ctx.translate(-SUN[0] * K.alt * up, -SUN[1] * K.alt * up); }
  if (live) { const S = enter(ctx, K, o); ctx.fillStyle = '#070606'; shadowShape(ctx, K.sil(pose), S, K.alt ? AIR_SHADOW : SHADOW); ctx.restore(); }
  else stamp(ctx, sprite(kind, K, 's', dir, pose, kq, o), K, o, dir);
  if (K.alt) ctx.restore();
  ctx.globalAlpha = a;
}
export function drawBody(ctx, kind, o) {
  const { K, k, live, hq, pose, kq, dir } = plan(kind, o);
  if (live) { const S = enter(ctx, K, o); bodyShape(ctx, K, pose, S, 2, o); if (K.spin) spins(ctx, K, o); flashes(ctx, K, pose, o, false); ctx.restore(); return; }
  stamp(ctx, sprite(kind, K, 'b', dir, pose, kq, hq ? { ...o, hurtQ: hq } : o), K, o, dir);
  if (K.spin) { enter(ctx, K, o); spins(ctx, K, o); ctx.restore(); }
  if (o.firing && !K.noFlash && pose.kLive.some(v => v > 0.05)) { enter(ctx, K, o); flashes(ctx, K, pose, o, k < 0.5); ctx.restore(); }
  if (hq && K.plates && !K.fixed) {      // a hurt mech throws sparks; a badly hurt one trails smoke
    const c = (o.t || 0) * 1.7 + (o.seed || 0) * 0.37, r = rng(Math.floor(c) + 11), z = K.e * K.u;
    if (frac(c) < 0.14) drawHit(ctx, o.x + (r() - 0.5) * z * 0.6, o.y + (r() - 0.5) * z * 0.6, frac(c) / 0.14, { seed: Math.floor(c), size: 0.6 });
    if (hq === 2) drawSmoke(ctx, o.x, o.y, { t: o.t, seed: o.seed, size: z * 0.3, fade: 0.8 });
  }
}
// What is left where an individual fell. `o` as for drawBody; `age` in seconds (optional) makes a fresh mech wreck smoke.
export function drawWreck(ctx, kind, o) {
  const K = KINDS[kind], k = (o.px || 4) * K.u, kq = Math.pow(1.3, Math.ceil(Math.log(k) / Math.log(1.3))), dir = K.fixed ? 0 : ((Math.round(o.f / (TAU / ND)) % ND) + ND) % ND;
  stamp(ctx, sprite(kind, K, 'w', dir, poseOf(K, { ...o, t: 0, seed: 0, moving: false, firing: false }, true), kq, o), K, o, dir);
  if (K.plates && o.age != null && o.age < 12) drawSmoke(ctx, o.x, o.y, { t: o.t, seed: o.seed, size: K.e * K.u * 0.4, fade: 1 - o.age / 12 });
}
// Where this individual's guns end, on the map, so shots can leave the muzzle: [{ x, y, a, c }] with `a` the way
// the gun points and `c` its shot counter (pass it to drawTracer so each streak leaves with its flash).
export function muzzles(kind, o) {
  const K = KINDS[kind], pose = poseOf(K, o, false), B = K.spit ? null : K.build(pose), phi = o.f + Math.PI / 2, t = o.t || 0, seed = o.seed || 0;
  const pts = K.spit ? [K.spit] : B.aim ? place(B.flash.map(q => [q[0] - B.pivot[0], q[1] - B.pivot[1] + 6]), B.pivot[0], B.pivot[1], B.aim) : B.flash.map(q => [q[0], q[1] + 6]);
  const g = Math.max(1, K.guns);
  return place(pts, 0, 0, phi).map((q, i) => ({ x: o.x + q[0] * K.u, y: o.y + q[1] * K.u, a: o.f + (B ? B.aim : 0), c: t * K.fire + seed * 0.61 + i / g }));
}
export function drawUnit(ctx, kind, o) { drawShadow(ctx, kind, o); drawBody(ctx, kind, o); }

// ---------- battle effects ----------
// Everything here is drawn straight onto the game's canvas in map units, after the bodies
// (selection rings and scorch marks go before them). Progress values `k` run from 0 to 1.
const glowing = (ctx, fn) => { const c = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; fn(); ctx.globalCompositeOperation = c; };
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`; };
const unit = v => Math.max(0, Math.min(1, v || 0));
const disc = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, TAU); };
const seg = (ctx, x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };

// Burns, gashes and bullet pocks painted onto a body picture (mechs), or wounds (creatures). For a wreck
// the whole body is also blackened and pieces are bitten out of its outline.
function damage(g, K, q, seed, wreck) {
  const r = rng(seed * 13 + q * 7 + (wreck ? 99 : 0) + 1), R = K.e * 0.5, mech = !!K.plates;
  g.save(); g.globalCompositeOperation = 'source-atop'; g.lineCap = 'round'; g.lineJoin = 'round';
  if (wreck) { g.fillStyle = mech ? 'rgba(14,12,11,.6)' : 'rgba(18,10,8,.6)'; g.fillRect(-K.e, -K.e, K.e * 2, K.e * 2); }
  for (let i = 0; i < (wreck ? 5 : q * 2); i++) {
    const a = r() * TAU, d = r() * R * 0.8, x = Math.cos(a) * d, y = Math.sin(a) * d, z = R * (0.25 + r() * 0.3), gr = g.createRadialGradient(x, y, 0, x, y, z);
    gr.addColorStop(0, mech ? 'rgba(6,5,5,.82)' : 'rgba(34,8,4,.82)'); gr.addColorStop(1, 'rgba(6,5,5,0)'); g.fillStyle = gr; g.fillRect(x - z, y - z, z * 2, z * 2);
  }
  for (let i = 0; i < (wreck ? 4 : q * 2); i++) {
    const a = r() * TAU, d = r() * R * 0.7, b = r() * TAU, l = R * (0.2 + r() * 0.3), pts = [];
    for (let j = 0; j < 4; j++) pts.push([Math.cos(a) * d + Math.cos(b) * l * (j / 3 - 0.5) + (r() - 0.5) * l * 0.3, Math.sin(a) * d + Math.sin(b) * l * (j / 3 - 0.5) + (r() - 0.5) * l * 0.3]);
    const run = (ox, w, c) => { g.beginPath(); pts.forEach((q2, j) => (j ? g.lineTo(q2[0] + ox, q2[1] + ox) : g.moveTo(q2[0] + ox, q2[1] + ox))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    run(-0.5, 0.5, mech ? 'rgba(205,210,215,.6)' : 'rgba(255,150,70,.55)'); run(0, 1.2 + r(), mech ? '#09090a' : '#1d0704');
  }
  if (mech) for (let i = 0; i < q * 5; i++) { const a = r() * TAU, d = r() * R * 0.85, x = Math.cos(a) * d, y = Math.sin(a) * d; disc(g, x - 0.3, y - 0.3, 1.1); g.fillStyle = 'rgba(210,214,218,.5)'; g.fill(); disc(g, x, y, 0.9); g.fillStyle = '#070708'; g.fill(); }
  if (wreck) {
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
    for (let i = 0; i < 4; i++) { const a = r() * TAU, d = R * (0.8 + r() * 0.3), z = R * (0.22 + r() * 0.2), pts = []; for (let j = 0; j < 7; j++) { const b = j * TAU / 7, zz = z * (0.6 + r() * 0.6); pts.push([Math.cos(a) * d + Math.cos(b) * zz, Math.sin(a) * d + Math.sin(b) * zz]); } path(g, pts); g.fill(); }
  }
  g.restore();
}

// Smoke drifting off something burning. o: { t, seed, size (map units), fade 0..1 }
export function drawSmoke(ctx, x, y, o = {}) {
  const t = o.t || 0, z = o.size || 1, f = o.fade == null ? 1 : o.fade;
  for (let i = 0; i < 4; i++) {
    const ph = frac(t * 0.4 + i / 4 + (o.seed || 0) * 0.13), a = f * 0.42 * (1 - ph) * Math.min(1, ph * 6);
    disc(ctx, x + (0.8 + 0.3 * Math.sin(i * 2.1)) * ph * z * 3.2, y - (0.5 + 0.2 * Math.cos(i * 1.7)) * ph * z * 3.2, z * (0.45 + 1.3 * ph));
    ctx.fillStyle = `rgba(${28 + ph * 30},${26 + ph * 28},${25 + ph * 26},${a})`; ctx.fill();
  }
}

// A small strike. o: { kind: 'spark' (a round hitting plate or shell) | 'splat' (spit landing) | 'gore' (a creature bursting), team, seed, size }
export function drawHit(ctx, x, y, k, o = {}) {
  const r = rng((o.seed || 0) * 3 + 5), z = o.size || 1, kind = o.kind || 'spark', T = TEAMS[o.team] || TEAMS.orange, e = 1 - (1 - k) * (1 - k);
  if (kind === 'gore') {
    for (let i = 0; i < 9; i++) { const a = r() * TAU, d = z * (0.4 + r() * 2) * e; disc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, z * (0.18 + r() * 0.3) * (1 - k * 0.7)); ctx.fillStyle = r() < 0.7 ? `rgba(46,16,8,${1 - k})` : rgba(T.paint, 1 - k); ctx.fill(); }
    return;
  }
  glowing(ctx, () => {
    ctx.lineCap = 'round';
    if (kind === 'splat') {
      disc(ctx, x, y, z * 0.75 * (1 - k * 0.5)); ctx.fillStyle = rgba(T.glow, 0.8 * (1 - k)); ctx.fill();
      disc(ctx, x, y, z * (0.4 + 1.5 * e)); ctx.strokeStyle = rgba(T.light, 0.7 * (1 - k)); ctx.lineWidth = z * 0.22 * (1 - k) + 0.05; ctx.stroke();
      for (let i = 0; i < 6; i++) { const a = r() * TAU, d = z * (0.5 + r() * 1.6) * e; disc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, z * 0.16); ctx.fillStyle = rgba(T.glow, 1 - k); ctx.fill(); }
      return;
    }
    disc(ctx, x, y, z * (0.2 + 0.45 * (1 - k))); ctx.fillStyle = `rgba(255,246,220,${1 - k})`; ctx.fill();
    ctx.strokeStyle = `rgba(255,214,140,${1 - k})`; ctx.lineWidth = z * 0.16;
    for (let i = 0; i < 5; i++) { const a = r() * TAU, r0 = z * (0.3 + k * (0.7 + r() * 0.8)), r1 = r0 + z * 0.7 * (1 - k); seg(ctx, x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
  });
}

// Rifle fire from (x1, y1) to (x2, y2): a streak that flies the line again and again, with a strike at the far end.
// o: { t, seed, team, rate (rounds a second, default 5), hit (false for no strike) }
export function drawTracer(ctx, x1, y1, x2, y2, o = {}) {
  const T = TEAMS[o.team] || TEAMS.blue, dx = x2 - x1, dy = y2 - y1, D = Math.hypot(dx, dy) || 1, ux = dx / D, uy = dy / D;
  const c = o.c == null ? (o.t || 0) * (o.rate || 5) + (o.seed || 0) * 0.37 : o.c, ph = frac(c), FLY = 0.5;
  if (ph >= FLY) { if (o.hit !== false) { const r = rng(Math.floor(c) + 3); drawHit(ctx, x2 + (r() - 0.5) * 1.2, y2 + (r() - 0.5) * 1.2, (ph - FLY) / (1 - FLY), { seed: Math.floor(c), size: 0.55 }); } return; }
  glowing(ctx, () => {
    const h = ph / FLY * D, l = Math.min(D * 0.25, 2.4), a = Math.max(0, h - l), b = Math.max(0, h - l * 0.5);
    ctx.lineCap = 'round'; ctx.strokeStyle = rgba(T.glow, 0.32); ctx.lineWidth = 0.24; seg(ctx, x1 + ux * a, y1 + uy * a, x1 + ux * h, y1 + uy * h);
    ctx.strokeStyle = 'rgba(255,248,230,.85)'; ctx.lineWidth = 0.1; seg(ctx, x1 + ux * b, y1 + uy * b, x1 + ux * h, y1 + uy * h);
  });
}

// A siege shell on its way, k from 0 (leaving the barrel) to 1 (landing). It climbs and falls, so its shadow parts from it mid-flight.
export function drawShell(ctx, x1, y1, x2, y2, k, o = {}) {
  const dx = x2 - x1, dy = y2 - y1, D = Math.hypot(dx, dy) || 1, x = x1 + dx * k, y = y1 + dy * k, h = Math.sin(Math.PI * k) * D * 0.16, ang = Math.atan2(dy, dx);
  ctx.save(); ctx.translate(x - SUN[0] * h * 0.5, y - SUN[1] * h * 0.5); ctx.rotate(ang); ctx.fillStyle = 'rgba(7,6,6,.4)'; ctx.beginPath(); ctx.ellipse(0, 0, 0.4, 0.2, 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(0.62 + h * 0.03, 0.62 + h * 0.03);
  ctx.fillStyle = '#26282b'; ctx.beginPath(); ctx.ellipse(0, 0, 0.62, 0.24, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#9499a0'; ctx.beginPath(); ctx.ellipse(0.26, -0.05, 0.26, 0.1, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,18,17,.18)'; ctx.lineWidth = 0.3; ctx.lineCap = 'round'; seg(ctx, -0.8, 0, -1.8, 0);      // a blur of speed behind it, no flame and no smoke
  ctx.restore();
}

// A tender's spit in the air, k from 0 to 1. o: { team, t }
export function drawSpit(ctx, x1, y1, x2, y2, k, o = {}) {
  const T = TEAMS[o.team] || TEAMS.orange, dx = x2 - x1, dy = y2 - y1, D = Math.hypot(dx, dy) || 1, h = Math.sin(Math.PI * k) * D * 0.1;
  const at = kk => [x1 + dx * kk, y1 + dy * kk], [x, y] = at(k), z = 0.5 + h * 0.04;
  disc(ctx, x - SUN[0] * h * 0.5, y - SUN[1] * h * 0.5, 0.4); ctx.fillStyle = 'rgba(7,6,6,.35)'; ctx.fill();
  glowing(ctx, () => {
    for (let i = 1; i < 5; i++) { const kk = k - i * 0.035; if (kk < 0) break; const [a, b] = at(kk); disc(ctx, a + Math.sin(i * 2.3 + k * 20) * 0.2, b + Math.cos(i * 1.9 + k * 20) * 0.2, 0.26 - i * 0.04); ctx.fillStyle = rgba(T.glow, 0.7 - i * 0.13); ctx.fill(); }
    const gr = ctx.createRadialGradient(x, y, 0, x, y, z * 1.6); gr.addColorStop(0, rgba(T.light, 1)); gr.addColorStop(0.35, rgba(T.glow, 0.9)); gr.addColorStop(1, rgba(T.glow, 0));
    disc(ctx, x, y, z * 1.6); ctx.fillStyle = gr; ctx.fill();
  });
}

// A shell landing, or anything blowing up: flash, fireball, dust ring, smoke and flung debris. o: { r (map units, default 7), seed }
export function drawBlast(ctx, x, y, k, o = {}) {
  const r = o.r || 7, R = rng((o.seed || 0) * 7 + 1), e = 1 - (1 - k) * (1 - k);
  disc(ctx, x, y, r * (0.4 + 0.9 * e)); ctx.strokeStyle = `rgba(176,126,96,${0.45 * (1 - k)})`; ctx.lineWidth = r * 0.2 * (1 - k) + 0.1; ctx.stroke();
  for (let i = 0; i < 6; i++) { const a = R() * TAU, d = r * 0.55 * R() * e, z = r * (0.25 + 0.35 * k) * (0.6 + R() * 0.6); disc(ctx, x + Math.cos(a) * d + k * r * 0.3, y + Math.sin(a) * d - k * r * 0.2, z); ctx.fillStyle = `rgba(24,21,20,${0.5 * Math.min(1, k * 4) * (1 - k)})`; ctx.fill(); }
  glowing(ctx, () => {
    if (k < 0.6) { const kk = k / 0.6, z = r * (0.35 + 0.65 * e), gr = ctx.createRadialGradient(x, y, 0, x, y, z); gr.addColorStop(0, `rgba(255,250,225,${1 - kk})`); gr.addColorStop(0.4, `rgba(255,190,90,${0.9 * (1 - kk)})`); gr.addColorStop(0.8, `rgba(220,80,20,${0.5 * (1 - kk)})`); gr.addColorStop(1, 'rgba(220,80,20,0)'); disc(ctx, x, y, z); ctx.fillStyle = gr; ctx.fill(); }
    if (k < 0.12) { disc(ctx, x, y, r * 1.3); ctx.fillStyle = `rgba(255,244,220,${0.8 * (1 - k / 0.12)})`; ctx.fill(); }
  });
  for (let i = 0; i < 9; i++) { const a = R() * TAU, d = r * (0.8 + R() * 0.9) * e, z = 0.14 + R() * 0.16; ctx.fillStyle = `rgba(20,18,17,${1 - k})`; ctx.fillRect(x + Math.cos(a) * d - z, y + Math.sin(a) * d - z, z * 2, z * 2); }
}

// The burn a blast leaves on the ground. Draw it before the units, or once onto the ground picture.
export function drawScorch(ctx, x, y, r, o = {}) {
  const R = rng((o.seed || 0) * 11 + 2), gr = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  gr.addColorStop(0, 'rgba(10,7,6,.6)'); gr.addColorStop(0.6, 'rgba(14,9,7,.32)'); gr.addColorStop(1, 'rgba(14,9,7,0)'); disc(ctx, x, y, r); ctx.fillStyle = gr; ctx.fill();
  ctx.strokeStyle = 'rgba(10,7,6,.22)'; ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) { const a = R() * TAU, r0 = r * (0.3 + R() * 0.3), r1 = r * (0.8 + R() * 0.5); ctx.lineWidth = r * (0.03 + R() * 0.06); seg(ctx, x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
}

// A mech's shield. Draw after the bodies.
// o: { x, y, f, px, t, team, level (0..1, how much is left), hit (1 the moment it is struck, fading to 0),
//      hitDir (which way the blow came from, radians on the map; default the front), wall (true for line mechs:
//      the heavy shield wall across the front), broke (0..1 while a collapsing shield flies apart) }
const SHIELD_R = { line: 2.6, siege: 3.3, flanker: 2.2, sentinel: 2.6, skiff: 2.2, striker: 2.6 };
export function drawShield(ctx, kind, o) {
  const T = TEAMS[o.team] || TEAMS.blue, R = o.r || SHIELD_R[kind] || 2.5, lv = unit(o.level == null ? 1 : o.level), hit = unit(o.hit), t = o.t || 0, { x, y } = o, fine = (o.px || 4) * R > 14;
  glowing(ctx, () => {
    ctx.lineCap = 'butt';
    if (lv > 0.02) {
      disc(ctx, x, y, R); ctx.strokeStyle = rgba(T.light, 0.03 + 0.05 * lv + 0.22 * hit); ctx.lineWidth = 0.1 + 0.06 * hit; ctx.stroke();
      if (fine) { const gr = ctx.createRadialGradient(x, y, R * 0.55, x, y, R); gr.addColorStop(0, rgba(T.glow, 0)); gr.addColorStop(1, rgba(T.glow, 0.03 * lv + 0.07 * hit)); disc(ctx, x, y, R); ctx.fillStyle = gr; ctx.fill(); }
    }
    if (o.wall) {
      const up = lv > 0.02, n = 5, span = 1.9, a0 = o.f - span / 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + i * span / n + 0.035, b = a0 + (i + 1) * span / n - 0.035;
        ctx.strokeStyle = rgba(T.glow, up ? 0.22 + 0.16 * lv + 0.15 * hit : frac(t * 7 + i * 0.37 + (o.seed || 0) * 0.2) < 0.25 ? 0.22 : 0.07); ctx.lineWidth = 0.34; ctx.beginPath(); ctx.arc(x, y, R * 0.9, a, b); ctx.stroke();
        if (fine && up) { ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 0.08; ctx.beginPath(); ctx.arc(x, y, R * 0.9 + 0.13, a, b); ctx.stroke(); }
      }
    }
    if (hit > 0.02 && lv > 0.02) {
      const d = o.hitDir == null ? o.f : o.hitDir, hx = x + Math.cos(d) * R, hy = y + Math.sin(d) * R, w = 0.5 + 0.5 * (1 - hit);
      ctx.strokeStyle = `rgba(255,255,255,${0.5 * hit})`; ctx.lineWidth = 0.14 + 0.16 * hit; ctx.beginPath(); ctx.arc(x, y, R, d - w, d + w); ctx.stroke();
      const gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.6); gr.addColorStop(0, rgba(T.light, 0.4 * hit)); gr.addColorStop(1, rgba(T.light, 0)); disc(ctx, hx, hy, R * 0.6); ctx.fillStyle = gr; ctx.fill();
      disc(ctx, hx, hy, R * 0.9 * (1 - hit) + 0.2); ctx.strokeStyle = rgba(T.light, 0.25 * hit); ctx.lineWidth = 0.08; ctx.stroke();
    }
    if (o.broke != null && o.broke >= 0 && o.broke < 1) {
      const b = o.broke, e = 1 - (1 - b) * (1 - b); ctx.strokeStyle = rgba(T.light, 0.6 * (1 - b)); ctx.lineWidth = 0.16;
      for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + 0.3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * R * 0.7 * e, y + Math.sin(a) * R * 0.7 * e, R, a - 0.2, a + 0.2); ctx.stroke(); }
    }
  });
}

// The ring under a selected battalion. Draw before the units. o: { t, team }
export function drawSelect(ctx, x, y, r, o = {}) {
  const T = TEAMS[o.team] || TEAMS.blue, t = o.t || 0, turn = t * 0.25;
  disc(ctx, x, y, r); ctx.strokeStyle = 'rgba(6,8,10,.45)'; ctx.lineWidth = 0.6; ctx.stroke();
  ctx.strokeStyle = rgba(T.light, 0.28); ctx.lineWidth = 0.14; ctx.stroke();
  ctx.lineCap = 'butt'; ctx.strokeStyle = rgba(T.light, 0.95); ctx.lineWidth = 0.34;
  for (let i = 0; i < 4; i++) { const a = turn + i * Math.PI / 2; ctx.beginPath(); ctx.arc(x, y, r, a - 0.42, a + 0.42); ctx.stroke(); for (const s of [-0.42, 0.42]) seg(ctx, x + Math.cos(a + s) * (r - 0.55), y + Math.sin(a + s) * (r - 0.55), x + Math.cos(a + s) * (r + 0.17), y + Math.sin(a + s) * (r + 0.17)); }
}

// Strength bars over a battalion: a thin shield strip above a health bar cut into one pip per individual.
// (x, y) is the top centre. o: { w (map units, default 6), hp 0..1, shield 0..1 or null for none, pips, team }
export function drawBars(ctx, x, y, o = {}) {
  const T = TEAMS[o.team] || TEAMS.blue, w = o.w || 6, hp = unit(o.hp), sh = o.shield == null ? null : unit(o.shield), n = o.pips || 1, x0 = x - w / 2, hs = sh == null ? 0 : 0.36, hh = 0.6;
  ctx.fillStyle = 'rgba(6,8,10,.82)'; ctx.fillRect(x0 - 0.16, y - 0.16, w + 0.32, hs + hh + 0.32 + (hs ? 0.12 : 0));
  if (hs) { ctx.fillStyle = rgba(T.glow, 0.22); ctx.fillRect(x0, y, w, hs); ctx.fillStyle = T.light; ctx.fillRect(x0, y, w * sh, hs); }
  const y1 = y + hs + (hs ? 0.12 : 0);
  ctx.fillStyle = 'rgba(120,126,132,.25)'; ctx.fillRect(x0, y1, w, hh);
  ctx.fillStyle = hp > 0.5 ? '#e6dfcc' : hp > 0.25 ? '#e2a13c' : '#d2492f'; ctx.fillRect(x0, y1, w * hp, hh);
  ctx.fillStyle = 'rgba(6,8,10,.9)'; for (let i = 1; i < n; i++) ctx.fillRect(x0 + (w * i) / n - 0.06, y1, 0.12, hh);
}

// The mark where an order was given, k from 0 to 1. kind: 'move' (chevrons closing on the spot) or 'attack' (a closing crosshair).
export function drawMarker(ctx, kind, x, y, k, o = {}) {
  const e = 1 - (1 - k) * (1 - k), a = 1 - k * k, atk = kind === 'attack', col = atk ? `rgba(255,170,80,${a})` : `rgba(190,232,255,${a})`, r = (atk ? 5 : 4) * (1 - 0.55 * e);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [c, w] of [[`rgba(6,8,10,${0.6 * a})`, 0.75], [col, 0.34]]) {
    ctx.strokeStyle = c; ctx.lineWidth = w;
    for (let i = 0; i < 4; i++) {
      const b = i * Math.PI / 2 + (atk ? 0 : Math.PI / 4), cx = x + Math.cos(b) * r, cy = y + Math.sin(b) * r;
      if (atk) seg(ctx, cx, cy, x + Math.cos(b) * (r + 1.8), y + Math.sin(b) * (r + 1.8));
      else { ctx.beginPath(); ctx.moveTo(cx + Math.cos(b + 2.2) * 1.3, cy + Math.sin(b + 2.2) * 1.3); ctx.lineTo(cx, cy); ctx.lineTo(cx + Math.cos(b - 2.2) * 1.3, cy + Math.sin(b - 2.2) * 1.3); ctx.stroke(); }
    }
    if (atk) { disc(ctx, x, y, r); ctx.stroke(); }
    disc(ctx, x, y, 0.3); ctx.fillStyle = c; ctx.fill();
  }
}

// ---------- ground ----------
// The ground is worked out from smooth distance maps of the terrain, so cliffs, chasms and ramps have clean edges at any
// zoom, and it is painted in square tiles at the sharpness the screen needs, a few each frame, and kept.
// Lit from the top left like everything else: dusty low ground with cracks, wind ripples, craters and stones; lighter
// high ground with a sunlit rim, a shaded rock face and a hard shadow; ramps that climb; black chasms whose far wall
// catches the light.
//   level(x, y) gives 0 low, 1 high, 2 ramp, 3 chasm (the rules' groundLevel); leave it out for flat maps.
//   rifts are the older maps' straight cracks ({x1,y1,x2,y2,r}); ridges their round rises ({x,y,r}).
// makeGround(...) returns { draw(ctx, [x0, y0, x1, y1] in view, px device pixels per map unit), paint(x, y, w, h, px) }.
function ih(ix, iy, s) { let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, y, s) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = ih(ix, iy, s), b = ih(ix + 1, iy, s), c = ih(ix, iy + 1, s), d = ih(ix + 1, iy + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
let NZ = null;
function nz(x, y) {      // smooth noise from a table: far quicker than vn, for the per-pixel work
  const X = Math.floor(x), Y = Math.floor(y); let fx = x - X, fy = y - Y; const i = X & 255, j = Y & 255, i1 = (i + 1) & 255, j1 = (j + 1) & 255;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = NZ[j * 256 + i], b = NZ[j * 256 + i1], c = NZ[j1 * 256 + i], d = NZ[j1 * 256 + i1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function makeGround({ w, h, x0 = 0, y0 = 0, level = null, rifts = [], ridges = [] }) {
  if (!NZ) { NZ = new Float32Array(65536); for (let q = 0; q < 65536; q++) NZ[q] = ih(q & 255, q >> 8, 77); }
  const G = Math.max(2, Math.min(4, Math.sqrt(900000 / (w * h)))), W = Math.ceil(w * G) + 1, H = Math.ceil(h * G) + 1, L = new Uint8Array(W * H), has = [0, 0, 0, 0, 0];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + i / G, y = y0 + j / G;
    let v = level ? level(Math.min(x0 + w - 0.01, x), Math.min(y0 + h - 0.01, y)) : 0;
    if (v !== 3) for (const f of rifts) {
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - f.x1) * dx + (y - f.y1) * dy) / l2)) : 0;
      if (Math.hypot(x - f.x1 - t * dx, y - f.y1 - t * dy) < f.r * (0.78 + 0.4 * vn(x / 3, y / 3, 5))) { v = 3; break; }
    }
    if (v === 0) for (const r of ridges) if (Math.hypot(x - r.x, y - r.y) < r.r * (0.88 + 0.2 * vn(x / 5, y / 5, 6))) { v = 4; break; }      // 4: a gentle rise you can walk onto
    L[j * W + i] = v; has[v] = 1;
  }
  const far = (test) => { const D = new Float32Array(W * H).fill(1e6); for (let q = 0; q < W * H; q++) if (test(L[q])) D[q] = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const q = j * W + i; let v = D[q]; if (i) v = Math.min(v, D[q - 1] + 1); if (j) { v = Math.min(v, D[q - W] + 1); if (i) v = Math.min(v, D[q - W - 1] + 1.41); if (i < W - 1) v = Math.min(v, D[q - W + 1] + 1.41); } D[q] = v; }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const q = j * W + i; let v = D[q]; if (i < W - 1) v = Math.min(v, D[q + 1] + 1); if (j < H - 1) { v = Math.min(v, D[q + W] + 1); if (i) v = Math.min(v, D[q + W - 1] + 1.41); if (i < W - 1) v = Math.min(v, D[q + W + 1] + 1.41); } D[q] = v; }
    return D; };
  const blur = (F, only) => { const T = new Float32Array(F); for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (only && L[q] !== only) continue; F[q] = (T[q] * 4 + (T[q - 1] + T[q + 1] + T[q - W] + T[q + W]) * 2 + T[q - W - 1] + T[q - W + 1] + T[q + W - 1] + T[q + W + 1]) / 16; } };
  // Distance in map units to the edge of each kind of ground: below zero inside it, above zero outside.
  const edge = (v, dOut) => { if (!has[v]) return null; const a = dOut || far(q => q === v), b = far(q => q !== v), F = new Float32Array(W * H); for (let q = 0; q < W * H; q++) F[q] = Math.max(-40, Math.min(40, (a[q] > 0 ? a[q] - 0.5 : 0.5 - b[q]) / G)); blur(F); return F; };
  const dHigh = has[1] ? far(q => q === 1) : null;
  const sC = edge(3), sH = edge(1, dHigh), sM = edge(2), sR = edge(4);
  let Hh = null;      // how high each bit of a ramp is: 0 where it meets the low ground, 1 where it meets the high
  if (has[2]) { const dl = far(q => q === 0 || q === 4); Hh = new Float32Array(W * H); for (let q = 0; q < W * H; q++) Hh[q] = L[q] === 1 ? 1 : L[q] === 2 ? dl[q] / (dl[q] + (dHigh ? dHigh[q] : 1e6) + 1e-6) : 0; for (let p = 0; p < 4; p++) blur(Hh, 2); }
  const S = (F, x, y) => {      // a distance map read between its points
    if (!F) return 40;
    let u = (x - x0) * G, v = (y - y0) * G; u = u < 0 ? 0 : u > W - 1.001 ? W - 1.001 : u; v = v < 0 ? 0 : v > H - 1.001 ? H - 1.001 : v;
    const i = u | 0, j = v | 0, fx = u - i, fy = v - j, q = j * W + i, a = F[q], b = F[q + 1], c = F[q + W], d = F[q + W + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const S0 = SUN[0], S1 = SUN[1], E = 0.45;
  const facing = (F, x, y) => { const gx = S(F, x + E, y) - S(F, x - E, y), gy = S(F, x, y + E) - S(F, x, y - E), l = Math.hypot(gx, gy) || 1; return (gx * S0 + gy * S1) / l; };      // 1: this edge looks at the sun, -1: away
  const cellOpen = new Map(), ss = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

  function paint(px0, py0, nx, ny, P) {
    const pic = document.createElement('canvas'); pic.width = nx; pic.height = ny;
    const g = pic.getContext('2d'), img = g.createImageData(nx, ny), out = img.data, fineOK = P >= 6;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = px0 + (i + 0.5) / P, y = py0 + (j + 0.5) / P;
      const mid = nz(x / 6 + 40, y / 6 + 90), sm = nz(x / 1.6 + 13, y / 1.6 + 57);
      const m = S(sM, x, y);
      const e = ((nz(x / 4.3 + 21, y / 4.3 + 66) - 0.5) * 2 + (nz(x * 0.9 + 11, y * 0.9 + 5) - 0.5) * 0.8 + (sm - 0.5) * 0.3) * Math.max(0, Math.min(1, (m + 0.3) / 3));      // edges wander like rock: bays, notches and crumbs; true where a ramp joins
      const relief = nz(x / 9 + 3, y / 9 + 61) - nz((x + S0 * 2) / 9 + 3, (y + S1 * 2) / 9 + 61) + 0.35 * (sm - nz((x + S0 * 0.5) / 1.6 + 13, (y + S1 * 0.5) / 1.6 + 57));      // the lie of the land: swells and hollows, lit from the sun's side
      let n = 0.8 + 0.22 * nz(x / 23 + 7, y / 23 + 3) + 0.14 * mid + 0.09 * sm + (fineOK ? 0.08 * (nz(x * 2.9 + 101, y * 2.9 + 17) - 0.5) + 0.06 * (nz(x * 9.7 + 31, y * 9.7 + 77) - 0.5) : 0);
      let r, gg, b, stones = true, tint = 0, foot = 0;
      const wx = x * 0.8 + y * 0.6 + (mid - 0.5) * 7, wy = y * 0.8 - x * 0.6 + (nz(x / 5 + 70, y / 5 + 12) - 0.5) * 7;      // bent, turned co-ordinates for cracks
      const crack = Math.abs(nz(wx / 4.2 + 5, wy / 4.2 + 9) + 0.5 * nz(wx / 1.9 + 31, wy / 1.9 + 3) - 0.75);
      const c = S(sC, x, y) + e * 0.6, hg = S(sH, x, y) + e;
      if (c < 0) {      // chasm: black, with rock layers showing on the wall that faces the sun
        const lit = Math.max(0, -facing(sC, x, y)), wall = lit * Math.max(0, 1 + c / 2.6), layers = 0.55 + 0.75 * nz(-c * 2.6 + sm * 1.2, (x - y) / 11 + 20) + (frac(-c * 1.9 + mid * 2) < 0.16 ? -0.25 : 0);
        const k = wall * Math.max(0.15, layers);
        r = 6 + 124 * k; gg = 4 + 80 * k; b = 4 + 58 * k; n = 1; stones = false;
      } else if (hg < 0) {      // the top of high ground: paler, cracked into plates, with a bright rim on its sunward edges
        r = 126; gg = 86; b = 62; tint = 0.6; n *= 1 + 1.1 * relief;
        const up = hg + 3.2 + (nz(x / 7 + 19, y / 7 + 43) - 0.5) * 5 + (sm - 0.5) * 0.6;      // a second, higher shelf set back from the edge
        if (up < 0) { r += 12; gg += 9; b += 6; if (up > -0.4) { const f = facing(sH, x, y); if (f > 0) n *= 1 + 0.32 * f * (1 + up / 0.4); } }
        else if (up < 0.9) { const f = facing(sH, x, y); if (f < 0) n *= 1 + 0.42 * f * (1 - up / 0.9); }
        if (crack < 0.011) n *= 0.72; else if (crack < 0.022) n *= 1.06;
        if (hg > -0.5) { const f = facing(sH, x, y), k = 1 + hg / 0.5; if (f > 0.1) { const t = k * Math.min(1, f * 1.4); r += (216 - r) * t; gg += (162 - gg) * t; b += (120 - b) * t; } else n *= 1 - 0.14 * k; }
      } else {
        r = 76; gg = 48; b = 37; tint = m < 0 ? 0.5 : 1;
        let hh = 0, face = false;
        if (m >= 0) n *= 1 + 1.5 * relief;
        if (m < 0) {      // a ramp: colour climbs from low to high, the slope is lit by which way it faces, and ledges step up it
          hh = S(Hh, x, y); const gx = S(Hh, x + 0.7, y) - S(Hh, x - 0.7, y), gy = S(Hh, x, y + 0.7) - S(Hh, x, y - 0.7);
          r = 76 + 48 * hh; gg = 48 + 36 * hh; b = 37 + 24 * hh;
          n *= 1 + Math.max(-0.38, Math.min(0.5, -(gx * S0 + gy * S1) * 2.6));
          const band = frac(hh * 4 + 0.5 + (sm - 0.5) * 0.3), gl = Math.hypot(gx, gy) || 1e-6, fade = Math.max(0, Math.min(1, 1 - (gl - 0.14) / 0.2)); if (hh > 0.08 && hh < 0.95) { if (band < 0.07) n *= 1 - 0.2 * fade; else if (band < 0.2) n *= 1 + 0.1 * fade; }
          n *= 0.94 + 0.12 * nz((x * gy - y * gx) / gl * 1.3 + 4, hh * 2.5 + 8);      // faint streaks running down the slope
        } else {
          const rd = S(sR, x, y) + e * 0.6;
          if (rd < 0) { const t = Math.min(1, -rd / 2.4), u = t * t * (3 - 2 * t); r += 40 * u; gg += 31 * u; b += 21 * u; tint = 0.45; if (t < 1) n *= 1 + 0.55 * facing(sR, x, y) * Math.sin(t * Math.PI); }
          else if (rd < 2.2) { const f = facing(sR, x, y); if (f < 0) n *= 1 + 0.48 * f * (1 - rd / 2.2); }
        }
        if (hg < 2.2 && m >= 0) {      // at the foot of high ground: a dark rock face away from the sun, a bright scree slope towards it
          const f = facing(sH, x, y);
          if (f < 0) { if (hg < 0.2 + 1.25 * -f) { const lay = 0.7 + 0.6 * nz(hg * 3.1 + sm, (x - y) / 9 + 60) + (frac(hg * 2.3 + mid * 2) < 0.18 ? -0.2 : 0); r = 40 * lay; gg = 25 * lay; b = 19 * lay; n = 1; face = true; stones = false; tint = 0; } else if (hg < 3.5) foot = 1 - hg / 3.5; }
          else if (hg < 1.8) { n *= 1 + 0.36 * f * (1 - hg / 1.8); foot = 1 - hg / 1.8; if (fineOK && nz(x * 4.7 + 9, y * 4.7 + 44) > 0.7) n *= 0.8; }
        }
        if (!face && hg < 7.6) {      // the shadow high ground throws: look towards the sun for something tall
          let res = 1;
          for (let t = 0.35; t < 7; t += 0.6) { const d = S(sH, x + S0 * t, y + S1 * t) + e; const k = d / (0.07 * t + 0.08); if (k < res) { res = k; if (res <= 0) { res = 0; break; } } }
          if (res < 1) n *= 1 - (1 - res) * (m < 0 ? 0.5 - 0.5 * hh : 0.56);
        }
        if (!face && c < 0.45) { const f = facing(sC, x, y), k = 1 - c / 0.45; if (f < 0) { const t = k * -f; r += (164 - r) * t; gg += (114 - gg) * t; b += (86 - b) * t; } else n *= 1 - 0.34 * k * f; }      // a chasm's lit far lip, and its dark near one
        if (!face && m >= 0) {
          const k1 = nz(x / 37 + 3, y / 37 + 8); if (k1 > 0.5) { if (crack < (k1 - 0.5) * 0.06) n *= 0.64; else if (crack < (k1 - 0.5) * 0.1) n *= 1.06; }      // dry cracks, in patches
          if (nz(x / 61 + 9, y / 61 + 71) > 0.42) {      // dry stream beds: winding, a shade darker, the bank towards the sun in shadow
            const ch = Math.abs(nz(wx / 15 + 80, wy / 15 + 14) - 0.5), wd = 0.03 + 0.02 * mid;
            if (ch < wd) { const t = 1 - ch / wd, ch2 = Math.abs(nz((wx + S0 * 0.5) / 15 + 80, (wy + S1 * 0.5) / 15 + 14) - 0.5); n *= (1 - 0.2 * ss(0, 0.6, t)) * (1 + Math.max(-0.25, Math.min(0.25, (ch - ch2) * 22))); gg *= 1 - 0.05 * t; }
          }
          const k2 = nz(x / 31 + 60, y / 31 + 33); if (k2 > 0.52) n *= 1 + (k2 - 0.52) * 0.42 * Math.sin((x * 0.8 + y * 1.3) * 1.9 + mid * 9);      // wind ripples, in others
          const cx = Math.floor(x / 19), cy = Math.floor(y / 19);      // craters: the wall under the sun in shade, the far wall and the near rim lit
          if (ih(cx, cy, 40) < 0.34) {
            const R = 1 + 1.9 * ih(cx, cy, 41), ox = (cx + 0.27 + 0.46 * ih(cx, cy, 42)) * 19, oy = (cy + 0.27 + 0.46 * ih(cx, cy, 43)) * 19, dx = x - ox, dy = y - oy, q = Math.hypot(dx, dy) / R;
            if (q < 1.35) {
              const key = cx * 4096 + cy; let ok = cellOpen.get(key);
              if (ok === undefined) { ok = S(sH, ox, oy) > R + 2.5 && S(sC, ox, oy) > R + 1.5 && S(sM, ox, oy) > R + 1.5 && S(sR, ox, oy) > R + 1.5; cellOpen.set(key, ok); }
              if (ok) { const f = q > 0.01 ? (dx * S0 + dy * S1) / (q * R) : 0; if (q < 1) n *= 0.88 - 0.34 * f * q * q; else n *= 1 + 0.3 * f * (1 - (q - 1) / 0.35); }
            }
          }
        }
      }
      if (tint) {      // the country changes colour from place to place: ochre dust, dark basalt, pale dry flats, deep rust
        const o1 = ss(0.5, 0.72, nz(x / 53 + 17, y / 53 + 29) + (mid - 0.5) * 0.2) * tint, o2 = ss(0.56, 0.74, nz(x / 41 + 83, y / 41 + 7) + (sm - 0.5) * 0.18) * tint;
        const o3 = ss(0.6, 0.76, nz(x / 37 + 3, y / 37 + 8)) * (tint === 1 ? 1 : 0), o4 = ss(0.55, 0.8, nz(x / 67 + 51, y / 67 + 38)) * tint;
        r *= (1 + 0.2 * o1) * (1 - 0.34 * o2) * (1 + 0.42 * o3) * (1 + 0.1 * o4); gg *= (1 + 0.34 * o1) * (1 - 0.22 * o2) * (1 + 0.6 * o3) * (1 - 0.1 * o4); b *= (1 + 0.06 * o1) * (1 - 0.08 * o2) * (1 + 0.8 * o3) * (1 - 0.16 * o4);
        if (o2 > 0.3 && fineOK) n *= 1 + 0.22 * o2 * (nz(x * 1.9 + 7, y * 1.9 + 3) - 0.5);      // basalt is rougher
        foot = Math.max(foot, o2 * 0.5);
      }
      if (stones) {      // stones with a lit side and a short shadow, thicker in some stretches than others
        const cx = Math.floor(x / 2.6), cy = Math.floor(y / 2.6);
        if (ih(cx, cy, 20) < 0.05 + 0.16 * mid + 0.4 * foot) {      // more of them fallen at the foot of cliffs and on the dark rock
          const ox = (cx + 0.3 + 0.4 * ih(cx, cy, 21)) * 2.6, oy = (cy + 0.3 + 0.4 * ih(cx, cy, 22)) * 2.6, rr = 0.14 + 0.32 * ih(cx, cy, 23), dx = x - ox, dy = y - oy;
          const rq = rr * (0.78 + 0.44 * nz(dx / rr * 1.1 + cx * 3.7, dy / rr * 1.1 + cy * 5.3)), d2 = dx * dx + dy * dy;
          if (d2 < rq * rq) { const f = (dx * S0 + dy * S1) / rq; r = 96; gg = 70; b = 58; n = 0.78 + 0.6 * f + 0.2 * (sm - 0.5); }
          else if ((dx + S0 * rr * 0.9) ** 2 + (dy + S1 * rr * 0.9) ** 2 < rq * rq) n *= 0.58;
        }
        if (fineOK) { const px = Math.floor(x / 0.7), py = Math.floor(y / 0.7); if (ih(px, py, 30) < 0.22) { const ox = (px + 0.3 + 0.4 * ih(px, py, 31)) * 0.7, oy = (py + 0.3 + 0.4 * ih(px, py, 32)) * 0.7, rr = 0.05 + 0.07 * ih(px, py, 33), dx = x - ox, dy = y - oy, d2 = dx * dx + dy * dy; if (d2 < rr * rr) n *= dx * S0 + dy * S1 > 0 ? 1.3 : 0.7; } }      // pebbles
      }
      const o = (j * nx + i) * 4;
      out[o] = r * n; out[o + 1] = gg * n; out[o + 2] = b * n; out[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return pic;
  }

  const TS = 160, tiles = new Map(); let rough = null, tickNo = 0;
  function draw(ctx, view, px) {
    if (!rough) rough = paint(x0, y0, Math.ceil(w * 1.5), Math.ceil(h * 1.5), 1.5);      // the whole map, roughly: shown until the sharp tiles are in
    const P = px <= 5 ? 4 : px <= 9 ? 8 : 12, U = TS / P, t0 = performance.now(); tickNo++;
    const a0 = Math.max(0, Math.floor((view[0] - x0) / U)), b0 = Math.max(0, Math.floor((view[1] - y0) / U)), a1 = Math.min(Math.ceil(w / U) - 1, Math.floor((view[2] - x0) / U)), b1 = Math.min(Math.ceil(h / U) - 1, Math.floor((view[3] - y0) / U));
    const cxv = (view[0] + view[2]) / 2, cyv = (view[1] + view[3]) / 2, want = [];
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) if (!tiles.has(P + '|' + a + '|' + b)) want.push([a, b, Math.hypot(x0 + (a + 0.5) * U - cxv, y0 + (b + 0.5) * U - cyv)]);
    want.sort((p, q) => p[2] - q[2]);
    let made = 0;
    for (const [a, b] of want) { if (made && performance.now() - t0 > 9) break; tiles.set(P + '|' + a + '|' + b, { pic: paint(x0 + a * U - 1 / P, y0 + b * U - 1 / P, TS + 2, TS + 2, P), used: tickNo }); made++; }      // one always, more while there is time in the frame
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip(); ctx.imageSmoothingEnabled = true;
    if (made < want.length) ctx.drawImage(rough, x0, y0, rough.width / 1.5, rough.height / 1.5);
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const t = tiles.get(P + '|' + a + '|' + b); if (t) { t.used = tickNo; ctx.drawImage(t.pic, x0 + a * U - 1 / P, y0 + b * U - 1 / P, (TS + 2) / P, (TS + 2) / P); } }
    ctx.restore();
    if (tiles.size > 430) { const old = [...tiles].sort((p, q) => p[1].used - q[1].used).slice(0, 120); for (const [k] of old) tiles.delete(k); }
  }
  return { draw, paint, tiles };
}
// One picture of a piece of map. Draw it with ctx.drawImage(pic, x0, y0, w, h).
export function paintGround({ w, h, x0 = 0, y0 = 0, px = 2, ...rest }) { return makeGround({ w, h, x0, y0, ...rest }).paint(x0, y0, Math.ceil(w * px), Math.ceil(h * px), px); }

// ---------- ambient life ----------
// Things that are not part of the battle and only give the ground some motion: the terraformers' growth swaying in the
// wind, tiny mites scuttling about, vents breathing dust, dust blowing low over the ground, and cloud shadows passing.
export const WIND = [0.94, 0.34];
// A clump of dark fronds with glowing tips. o: { t, seed, size (map units), px }
export function drawGrowth(ctx, x, y, o = {}) {
  const t = o.t || 0, seed = o.seed || 0, s = o.size || 1.5, small = (o.px || 8) * s < 9;
  const gust = 0.24 * Math.sin(t * 0.9 + x * 0.11 + y * 0.07) + 0.1 * Math.sin(t * 2.3 + x * 0.5) + 0.12;
  ctx.save(); ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    const R = rng(seed * 31 + 7), n = 5 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const a0 = R() * TAU, len = s * (0.55 + 0.6 * R()), ph = R() * TAU;
      if (small && i > 3) continue;
      const bend = (gust + 0.1 * Math.sin(t * 1.7 + ph)) * len * 1.5, bx = x + Math.cos(a0) * s * 0.14, by = y + Math.sin(a0) * s * 0.14;
      const mx = bx + Math.cos(a0) * len * 0.5 + WIND[0] * bend * 0.3, my = by + Math.sin(a0) * len * 0.5 + WIND[1] * bend * 0.3;
      const tx = bx + Math.cos(a0) * len * 0.85 + WIND[0] * bend, ty = by + Math.sin(a0) * len * 0.85 + WIND[1] * bend;
      if (!pass) { const h = len * 0.32; ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 0.17 * s; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(mx - SUN[0] * h * 0.5, my - SUN[1] * h * 0.5, tx - SUN[0] * h, ty - SUN[1] * h); ctx.stroke(); continue; }
      ctx.strokeStyle = '#241915'; ctx.lineWidth = 0.15 * s; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(mx, my, tx, ty); ctx.stroke();
      if (!small) { ctx.strokeStyle = 'rgba(120,84,62,.55)'; ctx.lineWidth = 0.05 * s; ctx.beginPath(); ctx.moveTo(bx + SUN[0] * 0.03 * s, by + SUN[1] * 0.03 * s); ctx.quadraticCurveTo(mx + SUN[0] * 0.04 * s, my + SUN[1] * 0.04 * s, tx, ty); ctx.stroke(); }
      const glow = 0.7 + 0.3 * Math.sin(t * 1.3 + ph);
      if (!small) { ctx.fillStyle = `rgba(255,120,40,${0.2 * glow})`; ctx.beginPath(); ctx.arc(tx, ty, 0.22 * s, 0, TAU); ctx.fill(); }
      ctx.fillStyle = `rgba(255,${150 + 40 * glow | 0},70,${0.75 + 0.25 * glow})`; ctx.beginPath(); ctx.arc(tx, ty, 0.085 * s, 0, TAU); ctx.fill();
    }
    if (pass) { ctx.fillStyle = '#1b1310'; ctx.beginPath(); ctx.arc(x, y, 0.2 * s, 0, TAU); ctx.fill(); }
  }
  ctx.restore();
}
// A mite: a dark speck of an animal about half a map unit long. o: { t, seed, moving }
export function drawMite(ctx, x, y, f, o = {}) {
  const t = o.t || 0, seed = o.seed || 0;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x - SUN[0] * 0.16, y - SUN[1] * 0.16, 0.3, 0.19, f, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(x, y); ctx.rotate(f);
  ctx.strokeStyle = '#1a1210'; ctx.lineWidth = 0.05; ctx.lineCap = 'round'; ctx.beginPath();
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) { const sw = o.moving ? Math.sin(t * 26 + seed + i * 2.1 + (sd > 0 ? Math.PI : 0)) * 0.1 : 0, lx = 0.16 - i * 0.15; ctx.moveTo(lx, sd * 0.1); ctx.lineTo(lx + 0.05 + sw, sd * 0.3); }
  ctx.stroke();
  ctx.fillStyle = '#2b1e19'; ctx.beginPath(); ctx.ellipse(-0.05, 0, 0.26, 0.15, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#5c4335'; ctx.beginPath(); ctx.ellipse(-0.06 + SUN[0] * 0.0, -0.04, 0.16, 0.06, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1c1411'; ctx.beginPath(); ctx.arc(0.24, 0, 0.1, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,140,50,.9)'; ctx.beginPath(); ctx.arc(-0.14, 0, 0.045, 0, TAU); ctx.fill();
  ctx.restore();
}
// A vent in the ground breathing pale dust downwind. o: { t, seed }
export function drawVent(ctx, x, y, o = {}) {
  const t = o.t || 0, seed = o.seed || 0;
  ctx.fillStyle = '#0b0706'; ctx.beginPath(); ctx.ellipse(x, y, 0.55, 0.4, 0.4, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(196,146,108,.8)'; ctx.lineWidth = 0.12; ctx.beginPath(); ctx.ellipse(x, y, 0.6, 0.45, 0.4, 0.2, 2.4); ctx.stroke();
  ctx.strokeStyle = 'rgba(20,12,10,.6)'; ctx.beginPath(); ctx.ellipse(x, y, 0.6, 0.45, 0.4, 3.4, 5.6); ctx.stroke();
  const puff = 0.5 + 0.5 * Math.sin(t * 0.21 + seed);      // it breathes harder and softer
  for (let i = 0; i < 6; i++) {
    const k = frac(t * 0.22 + i / 6 + seed * 0.37), wob = Math.sin(k * 5 + i * 2 + seed) * 0.5 * k;
    const a = 0.2 * (0.35 + 0.65 * puff) * (1 - k) * Math.min(1, k * 7);
    ctx.fillStyle = `rgba(226,196,166,${a})`; ctx.beginPath(); ctx.arc(x + WIND[0] * k * 6 - WIND[1] * wob, y + WIND[1] * k * 6 + WIND[0] * wob, 0.35 + k * 1.7, 0, TAU); ctx.fill();
  }
}
// Dust blowing low across the ground, over whatever part of the map is in view ([x0, y0, x1, y1]).
export function drawDust(ctx, view, t) {
  const C = 34; ctx.save(); ctx.lineCap = 'round';
  for (let cy = Math.floor((view[1] - 30) / C); cy <= Math.floor(view[3] / C); cy++) for (let cx = Math.floor((view[0] - 40) / C); cx <= Math.floor(view[2] / C); cx++) for (let i = 0; i < 2; i++) {
    const h = ih(cx, cy, 60 + i), per = 5 + 5 * ih(cx, cy, 62 + i), k = frac(t / per + h * 7), n = Math.floor(t / per + h * 7);
    const x = (cx + ih(cx + n, cy, 64 + i)) * C + WIND[0] * k * 28, y = (cy + ih(cx, cy + n, 66 + i)) * C + WIND[1] * k * 28 + Math.sin(k * 6 + h * 9) * 0.8, a = Math.sin(Math.PI * k), L = 5 + 5 * h;
    for (const [lw, al] of [[1.5, 0.035], [0.8, 0.05], [0.3, 0.07]]) { ctx.strokeStyle = `rgba(232,198,160,${al * a})`; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + WIND[0] * L * 0.5 - WIND[1] * 0.6, y + WIND[1] * L * 0.5 + WIND[0] * 0.6, x + WIND[0] * L, y + WIND[1] * L); ctx.stroke(); }
  }
  ctx.restore();
}
// Cloud shadows drifting slowly over the land.
let cloudPic = null;
export function drawCloudShadows(ctx, view, t) {
  if (!cloudPic) { cloudPic = document.createElement('canvas'); cloudPic.width = cloudPic.height = 128; const g = cloudPic.getContext('2d'), gr = g.createRadialGradient(64, 64, 6, 64, 64, 64); gr.addColorStop(0, 'rgba(8,4,6,1)'); gr.addColorStop(0.55, 'rgba(8,4,6,.6)'); gr.addColorStop(1, 'rgba(8,4,6,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const C = 105, dx = t * 1.7 * WIND[0], dy = t * 1.7 * WIND[1];
  for (let cy = Math.floor((view[1] - dy - 70) / C); cy <= Math.floor((view[3] - dy + 70) / C); cy++) for (let cx = Math.floor((view[0] - dx - 70) / C); cx <= Math.floor((view[2] - dx + 70) / C); cx++) {
    if (ih(cx, cy, 70) > 0.62) continue;
    const r = 30 + 26 * ih(cx, cy, 71), x = (cx + ih(cx, cy, 72)) * C + dx, y = (cy + ih(cx, cy, 73)) * C + dy, sq = 0.6 + 0.3 * ih(cx, cy, 74);
    ctx.globalAlpha = 0.17; ctx.drawImage(cloudPic, x - r, y - r * sq, r * 2, r * 2 * sq);
    ctx.drawImage(cloudPic, x - r * 0.2, y - r * sq * 0.5, r * 1.5, r * 1.3 * sq);
  }
  ctx.globalAlpha = 1;
}
