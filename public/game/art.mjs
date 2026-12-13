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
const ND = 16, NF = 6;         // directions and walk frames kept as pictures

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
function buildLine(p) {
  const stride = p.moving ? Math.sin(p.w) * 11 : 0, hy = p.moving ? Math.sin(p.w * 2) * 1.1 : p.breathe * 0.35, hx = p.moving ? Math.sin(p.w) * 1.3 : 0;
  const [kL, kR] = p.k, P = [];
  for (const sx of [-1, 1]) {
    const st = stride * sx;
    P.push({ name: 'foot', pts: box(sx * 31, 2 + st * 1.25, 17, 30, 5), low: true });
    P.push({ name: 'leg', pts: box(sx * 23, 1 + st * 0.5, 12, 12, 2), low: true });
    P.push({ name: 'thigh', pts: box(sx * 30 + hx * 0.5, 1 + st * 0.35 + hy, 15, 19, 4), band: [5, 5.5], paint: true });
  }
  for (const [sx, k] of [[-1, kL], [1, kR]]) {
    P.push({ name: 'barrel', pts: box(sx * 9 + hx, -40 + hy + k * 6, 4.2, 22, 1) });
    P.push({ name: 'barrel', pts: box(sx * 15 + hx, -38 + hy + k * 6, 4.2, 20, 1) });
  }
  P.push({ name: 'hull', pts: [[-12, -27], [12, -27], [20, -16], [20, 17], [13, 27], [-13, 27], [-20, 17], [-20, -16]].map(q => [q[0] + hx, q[1] + hy]), bandB: [20, 4.5], detail: true });
  for (const [sx, k] of [[-1, kL], [1, kR]]) P.push({ name: 'pod', pts: box(sx * 12 + hx, -21 + hy + k * 2.5, 13, 17, 3), paint: true });
  P.push({ name: 'head', pts: [[-4.5, -17], [4.5, -17], [6, -6], [-6, -6]].map(q => [q[0] + hx, q[1] + hy]) });
  P.push({ name: 'pack', pts: box(hx, 20 + hy, 22, 11, 3) });
  return { P, sensor: [hx - 3.5, hy - 14.5, 7, 1.8], lights: [[hx - 16, hy + 12, 9, 2.4], [hx + 7, hy + 12, 9, 2.4]], flash: [[-12 + hx, -53 + hy, 1], [12 + hx, -53 + hy, 1]] };
}
// Siege: four legs, one long gun. Set up (d = 1) the legs splay into braced spades and the barrel runs out to twice its length.
function buildSiege(p) {
  const d = p.d, stride = p.moving && d < 0.05 ? Math.sin(p.w) * 7 : 0, hy = p.moving && d < 0.05 ? Math.sin(p.w * 2) * 0.8 : 0, k = p.k[0], P = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const st = stride * sx * sy;
    P.push({ name: 'leg', pts: box(sx * (19 + 4 * d), sy * (17 + 7 * d) + st * 0.5, 12, 11, 2), low: true });
    P.push({ name: 'foot', pts: box(sx * (27 + 10 * d), sy * (22 + 13 * d) + st, 14 + 8 * d, 22 - 7 * d, 4), low: true });
  }
  const L = 30 + 36 * d, by = -20 + hy + k * 8;
  P.push({ name: 'barrel', pts: box(0, by - L / 2, 8.5, L, 2) });
  P.push({ name: 'head', pts: box(0, by - L + 2, 14, 9, 3) });      // muzzle brake
  for (const sx of [-1, 1]) P.push({ name: 'thigh', pts: box(sx * 24, 3 + hy, 10, 28, 3), band: [6, 5], paint: true });
  P.push({ name: 'hull', pts: [[-14, -26], [14, -26], [21, -14], [21, 18], [14, 28], [-14, 28], [-21, 18], [-21, -14]].map(q => [q[0], q[1] + hy]), bandB: [17, 4.5], detail: true });
  P.push({ name: 'pod', pts: box(0, -17 + hy + k * 3, 20, 19, 4), paint: true });      // gun cradle
  P.push({ name: 'head', pts: box(0, -1 + hy, 13, 11, 3) });
  P.push({ name: 'pack', pts: box(0, 20 + hy, 26, 11, 3) });
  return { P, sensor: [-3.5, hy - 3, 7, 1.8], lights: [[-18, hy + 13, 8, 2.2], [10, hy + 13, 8, 2.2]], flash: [[0, by - L - 6, 1.9]] };
}
// Flanker: narrow, long-legged, built to run. Big stride, slim arrowhead hull, tail fin.
function buildFlanker(p) {
  const stride = p.moving ? Math.sin(p.w) * 15 : 0, hy = p.moving ? Math.sin(p.w * 2) * 1.6 - 1 : p.breathe * 0.3, hx = p.moving ? Math.sin(p.w) * 1.6 : 0;
  const [kL, kR] = p.k, P = [];
  for (const sx of [-1, 1]) {
    const st = stride * sx;
    P.push({ name: 'foot', pts: box(sx * 19, 7 + st * 1.2, 8, 25, 3), low: true });
    P.push({ name: 'leg', pts: box(sx * 14, 3 + st * 0.5, 9, 9, 2), low: true });
    P.push({ name: 'thigh', pts: box(sx * 17 + hx * 0.5, st * 0.3 + hy, 10.5, 15, 3), band: [4, 4], paint: true });
    P.push({ name: 'pack', pts: box(sx * 6 + hx, 24 + hy, 7, 9, 2) });      // thrusters
  }
  for (const [sx, k] of [[-1, kL], [1, kR]]) P.push({ name: 'barrel', pts: box(sx * 5.5 + hx, -33 + hy + k * 4, 3, 15, 1) });
  P.push({ name: 'hull', pts: [[0, -31], [8, -20], [12, 2], [8, 22], [-8, 22], [-12, 2], [-8, -20]].map(q => [q[0] + hx, q[1] + hy]), bandB: [13, 3.5] });
  P.push({ name: 'head', pts: [[-3.5, -18], [3.5, -18], [5, -8], [-5, -8]].map(q => [q[0] + hx, q[1] + hy]) });
  P.push({ name: 'pod', pts: [[-2.2, 2], [2.2, 2], [3.4, 19], [-3.4, 19]].map(q => [q[0] + hx, q[1] + hy]), paint: true });      // tail fin
  return { P, sensor: [hx - 2.6, hy - 16, 5.2, 1.5], lights: [[hx - 9, hy + 15, 5, 2], [hx + 4, hy + 15, 5, 2]], flash: [[-5.5 + hx, -43 + hy, 0.7], [5.5 + hx, -43 + hy, 0.7]] };
}

function drawPlates(g, B, S, det, o) {
  const L = LIVERIES[o.livery] || LIVERIES.steel, T = TEAMS[o.team] || TEAMS.blue, r = rng((o.seed % 7 + 1) * 97);
  const wear = det >= 2 ? g.createPattern(wearCanvas(), 'repeat') : null;
  for (const [pi, p] of B.P.entries()) {
    const painted = L.paint && p.paint, [hi, lo] = painted ? [shade(T.paint, 1.05), shade(T.paint, 0.5)] : p.tone || L.tone[p.name];
    const [x0, y0, x1, y1] = bbox(p.pts), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2;
    if (L.rim) { path(g, p.pts, S[0] * 1.3, S[1] * 1.3); g.fillStyle = L.rim[p.low ? 1 : 0]; g.fill(); }      // sunlit edge
    const gr = g.createLinearGradient(cx + S[0] * rad, cy + S[1] * rad, cx - S[0] * rad, cy - S[1] * rad); gr.addColorStop(0, hi); gr.addColorStop(1, lo);
    path(g, p.pts); g.fillStyle = gr; g.fill();
    g.save(); g.clip();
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
      const ox = x0 + pi * 23, oy = y0 + pi * 31;      // anchored to the plate, so the wear travels with the part
      g.globalAlpha = L.wear; g.fillStyle = wear; g.translate(ox, oy); g.fillRect(-200, -200, 400, 400); g.translate(-ox, -oy); g.globalAlpha = 1;
      for (let i = 0; i < n; i++) {      // paint chipped back along the edges
        const a = p.pts[i], b = p.pts[(i + 1) % n], nChips = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9);
        for (let c = 0; c < nChips; c++) {
          if (r() < L.chipSkip) continue;
          const u = r(), qx = a[0] + (b[0] - a[0]) * u, qy = a[1] + (b[1] - a[1]) * u, s = 1 + r() * 2.4;
          g.fillStyle = r() < L.rustShare ? L.chip[1] : L.chip[0];
          g.beginPath(); g.moveTo(qx - s, qy - s * 0.6); g.lineTo(qx + s * 0.7, qy - s); g.lineTo(qx + s, qy + s * 0.5); g.lineTo(qx - s * 0.4, qy + s); g.closePath(); g.fill();
        }
      }
    }
    if (p.low && det >= 1) { g.fillStyle = L.dust; g.fillRect(x0, y0, x1 - x0, y1 - y0); }      // dust on the legs
    g.restore();
    path(g, p.pts); g.strokeStyle = 'rgba(8,9,10,.9)'; g.lineWidth = 0.8; g.stroke();
  }
  const big = det === 0 ? 1.6 : 1;
  g.fillStyle = T.light; if (det >= 1) { g.shadowColor = T.glow; g.shadowBlur = L.lights ? 9 : 6; }
  const [sx, sy, sw, sh] = B.sensor; g.fillRect(sx - sw * (big - 1) / 2, sy - sh * (big - 1) / 2, sw * big, sh * big);
  if (L.lights || B.lit) for (const [x, y, w, h] of B.lights) g.fillRect(x, y, w, h * big);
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

// Grazer: small, low, six legs, a soil-layer. Comes in tens.
function drawGrazer(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    const a = p.w + (i + (s > 0 ? 1 : 0)) * Math.PI, sw = p.moving ? Math.sin(a) * 5 : 0, by = -9 + i * 10;
    g.strokeStyle = HIDE_D; g.lineWidth = 2.8;
    g.beginPath(); g.moveTo(s * 6, by); g.lineTo(s * 13.5, by - 3 + sw * 0.4); g.lineTo(s * 19.5, by + 3 + sw); g.stroke();
  }
  ell(g, 0, 11, 9.5, 14); g.fillStyle = lit(g, 0, 11, 14, S, HIDE); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.8; g.stroke();
  if (det >= 1) { g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 0.8; for (const y of [6, 12, 18]) { g.beginPath(); g.moveTo(-8.5, y - 1); g.quadraticCurveTo(0, y + 3, 8.5, y - 1); g.stroke(); } }
  ell(g, 0, -5, 9, 8.5); g.fillStyle = lit(g, 0, -5, 9, S, SHELL_D, 1.5); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.8; g.stroke();
  ell(g, 0, -16, 6, 5.5); g.fillStyle = lit(g, 0, -16, 6, S, '#4d3f35'); g.fill(); g.stroke();
  const open = 1.5 + p.k[0] * 3.5;      // jaws
  g.strokeStyle = '#c9b89c'; g.lineWidth = 1.4;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 3.2, -20); g.quadraticCurveTo(s * (4 + open), -25, s * open * 0.7, -27.5); g.stroke(); }
  if (det >= 1) implant(g, -3.2, -8.5, 6.4, 5, S);
  glowOn(g, T, det); g.strokeStyle = T.glow; g.lineWidth = det === 0 ? 5 : 1.8;
  g.beginPath(); g.moveTo(0, det === 0 ? -6 : 0); g.lineTo(0, 22); g.stroke();
  g.fillStyle = T.light; for (const y of [3, 11, 19]) { g.beginPath(); g.arc(0, y, det === 0 ? 2.4 : 1.5, 0, TAU); g.fill(); }
  g.shadowBlur = 0;
}
const silGrazer = () => [{ pts: oval(0, 11, 9.5, 14), h: 0.45 }, { pts: oval(0, -8, 9, 13), h: 0.45 }, { pts: box(0, 1, 38, 26, 8), h: 0.15 }];

// Hauler: huge and slow, four thick legs, a cargo frame grown into its back, and a wall of shell across the front.
function shieldPath(g) { g.beginPath(); g.arc(0, 8, 47, Math.PI * 1.11, Math.PI * 1.89); g.arc(0, 8, 30, Math.PI * 1.84, Math.PI * 1.16, true); g.closePath(); }
function drawHauler(g, p, S, det, T) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const sw = p.moving ? Math.sin(p.w + (sx * sy > 0 ? 0 : Math.PI)) * 6 : 0, fx = sx * 33, fy = sy * 24 + 8 + sw;
    ell(g, fx, fy, 10, 13); g.fillStyle = lit(g, fx, fy, 13, S, '#2b201b'); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.9; g.stroke();
    if (det >= 1) { g.strokeStyle = '#cdbda3'; g.lineWidth = 1.6; g.lineCap = 'round'; for (const c of [-5, 0, 5]) { g.beginPath(); g.moveTo(fx + c, fy - 11); g.lineTo(fx + c, fy - 15); g.stroke(); } }
  }
  ell(g, 0, 16, 30, 40); g.fillStyle = lit(g, 0, 16, 40, S, HIDE); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 1; g.stroke();
  if (det >= 1) for (const [y, w] of [[2, 24], [16, 21], [30, 17], [43, 11]]) {      // ridge plates down the spine
    const pts = [[0, y - 6], [w / 2, y], [w / 2 - 3, y + 5], [0, y + 2], [-w / 2 + 3, y + 5], [-w / 2, y]];
    path(g, pts); g.fillStyle = lit(g, 0, y, w / 2, S, SHELL_D); g.fill(); g.strokeStyle = 'rgba(8,6,5,.7)'; g.lineWidth = 0.6; g.stroke();
  }
  for (const sx of [-1, 1]) {      // cargo frame
    g.fillStyle = lit(g, sx * 15, 20, 20, S, METAL); g.fillRect(sx * 15 - 2.2, 0, 4.4, 40); g.strokeStyle = 'rgba(8,9,10,.85)'; g.lineWidth = 0.6; g.strokeRect(sx * 15 - 2.2, 0, 4.4, 40);
  }
  if (det >= 1) for (const y of [6, 20, 34]) { g.fillStyle = shade(METAL, 0.8); g.fillRect(-17, y - 1.6, 34, 3.2); g.strokeStyle = 'rgba(8,9,10,.7)'; g.strokeRect(-17, y - 1.6, 34, 3.2); }
  glowOn(g, T, det); g.fillStyle = T.light; for (const sx of [-1, 1]) for (const y of [2, 38]) { g.beginPath(); g.arc(sx * 15, y, det === 0 ? 3.4 : 2.2, 0, TAU); g.fill(); } g.shadowBlur = 0;
  // the armoured front
  shieldPath(g); g.fillStyle = lit(g, 0, -26, 46, S, SHELL, 1.35, 0.6); g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 5; i++) {      // lit and shaded faces of the shell segments
    const a0 = Math.PI * (1.11 + i * 0.156), a1 = a0 + Math.PI * 0.156, am = (a0 + a1) / 2, f = Math.cos(am) * S[0] + Math.sin(am) * S[1];
    g.beginPath(); g.moveTo(0, 8); g.arc(0, 8, 50, a0, a1); g.closePath(); g.fillStyle = f > 0 ? `rgba(255,248,232,${f * 0.22})` : `rgba(0,0,0,${-f * 0.38})`; g.fill();
    if (det >= 1) { g.strokeStyle = 'rgba(8,6,5,.55)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(Math.cos(a0) * 30, 8 + Math.sin(a0) * 30); g.lineTo(Math.cos(a0) * 48, 8 + Math.sin(a0) * 48); g.stroke(); }
  }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 5; g.beginPath(); g.arc(0, 8, 31, Math.PI * 1.1, Math.PI * 1.9); g.stroke();      // shade where the shell meets the body
  g.fillStyle = T.paint; g.globalAlpha = 0.9;      // the mesh shows through the shell as three hot marks
  for (const a of [1.33, 1.5, 1.67]) { const w = det === 0 ? 0.09 : 0.055; g.beginPath(); g.arc(0, 8, 43, Math.PI * (a - w), Math.PI * (a + w)); g.arc(0, 8, 35, Math.PI * (a + w * 0.4), Math.PI * (a - w * 0.4), true); g.closePath(); g.fill(); }
  g.globalAlpha = 1; g.restore();
  shieldPath(g); g.strokeStyle = 'rgba(8,6,5,.95)'; g.lineWidth = 1.1; g.stroke();
  for (const sx of [-1, 1]) { const pts = [[sx * 20, -32], [sx * 26, -29], [sx * 27, -47]]; path(g, pts); g.fillStyle = '#e2d3b9'; g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.7; g.stroke(); }      // tusks
}
const silHauler = () => [{ pts: oval(0, 16, 30, 40, 14), h: 1 }, { pts: oval(0, -14, 46, 26, 14), h: 1.1 }, { pts: box(0, 8, 86, 74, 14), h: 0.3 }];

// Tender: primate build, walks on its knuckles, stands back and spits from the glowing sac on its back.
function drawTender(g, p, S, det, T) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const sw = p.moving ? Math.sin(p.w) * 5 : 0, k = p.k[0];
  for (const s of [-1, 1]) { ell(g, s * 9, 20 - sw * s, 4.5, 7); g.fillStyle = lit(g, s * 9, 20, 7, S, '#2b201b'); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.7; g.stroke(); }
  for (const s of [-1, 1]) {      // long arms
    const a = sw * s, ex = s * 21, ey = -13 + a * 0.5, hx = s * 15, hy = -25 + a;
    g.strokeStyle = 'rgba(8,6,5,.95)'; g.lineWidth = 6.4; g.beginPath(); g.moveTo(s * 12, -4); g.lineTo(ex, ey); g.lineTo(hx, hy); g.stroke();
    g.strokeStyle = shade(HIDE, S[0] * s < 0 ? 0.8 : 1.35); g.lineWidth = 4.6; g.beginPath(); g.moveTo(s * 12, -4); g.lineTo(ex, ey); g.lineTo(hx, hy); g.stroke();
    g.beginPath(); g.arc(hx, hy, 3.6, 0, TAU); g.fillStyle = SHELL; g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.7; g.stroke();
  }
  ell(g, 0, 10, 8.5, 12); g.fillStyle = lit(g, 0, 10, 12, S, HIDE); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.8; g.stroke();
  ell(g, 0, -4, 15, 8.5); g.fillStyle = lit(g, 0, -4, 15, S, '#5a473c'); g.fill(); g.stroke();
  // the sac and the tube that feeds the throat
  glowOn(g, T, det, 9);
  const sg = g.createRadialGradient(0, 7, 0.5, 0, 7, 9); sg.addColorStop(0, T.light); sg.addColorStop(0.55, T.glow); sg.addColorStop(1, shade(T.paint, 0.55));
  ell(g, 0, 7, det === 0 ? 7 : 5.8, det === 0 ? 10 : 8.8); g.fillStyle = sg; g.fill();
  g.strokeStyle = T.glow; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, -1); g.lineTo(0, -12); g.stroke();
  g.shadowBlur = 0;
  if (det >= 1) { g.strokeStyle = shade(METAL, 0.9); g.lineWidth = 1.3; for (const y of [3, 7.5, 12]) { g.beginPath(); g.moveTo(-5.6, y); g.quadraticCurveTo(0, y + 2, 5.6, y); g.stroke(); } }      // cage bands
  ell(g, 0, -14, 6, 6.5); g.fillStyle = lit(g, 0, -14, 6.5, S, SHELL); g.fill(); g.strokeStyle = 'rgba(8,6,5,.9)'; g.lineWidth = 0.8; g.stroke();
  if (det >= 1) { g.strokeStyle = METAL; g.lineWidth = 1.6; g.beginPath(); g.arc(0, -13, 7.2, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); }      // collar
  glowOn(g, T, det); g.fillStyle = T.light; g.beginPath(); g.arc(0, -19.5, 1.6 + k * 2.2, 0, TAU); g.fill(); g.shadowBlur = 0;
}
const silTender = () => [{ pts: oval(0, 6, 9, 16), h: 0.7 }, { pts: oval(0, -6, 16, 12), h: 0.8 }, { pts: box(0, -12, 46, 30, 8), h: 0.25 }];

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

// ---------- kinds ----------
// u: map units per design unit. e: half-size of the body picture in design units. walk: cycles a second. fire: shots a second.
const mech = (build, extra) => ({ plates: true, build, sil: pose => build(pose).P.filter(p => p.h !== 0).map(p => ({ pts: p.pts, h: p.h ?? (p.low ? 0.4 : 1) })), ...extra });
export const KINDS = {
  line: mech(buildLine, { u: 0.041, e: 58, walk: 0.83, fire: 2.2, guns: 2 }),
  siege: mech(buildSiege, { u: 0.047, e: 96, walk: 0.6, fire: 0.5, guns: 1, deploys: true }),
  flanker: mech(buildFlanker, { u: 0.044, e: 50, walk: 1.7, fire: 3, guns: 2 }),
  grazer: { draw: drawGrazer, sil: silGrazer, u: 0.055, e: 32, walk: 2.4, fire: 2.5, guns: 1, noFlash: true },
  hauler: { draw: drawHauler, sil: silHauler, u: 0.05, e: 62, walk: 0.7, fire: 1.2, guns: 1, noFlash: true },
  tender: { draw: drawTender, sil: silTender, u: 0.056, e: 34, walk: 1.1, fire: 1, guns: 1, spit: [0, -22] },
  base: mech(buildBase, { u: 0.06, e: 112, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  pump: mech(buildPump, { u: 0.06, e: 92, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  foundry: mech(buildFoundry, { u: 0.055, e: 112, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  lab: mech(buildLab, { u: 0.06, e: 92, walk: 0, fire: 0, guns: 0, noFlash: true, fixed: true, livery: 'steel' }),
  nest: { draw: drawNest, sil: silNest, u: 0.062, e: 150, walk: 0.35, fire: 0, guns: 0, noFlash: true, fixed: true, always: true },
};

function poseOf(K, o, quant) {
  const t = o.t || 0, seed = o.seed || 0, moving = !!o.moving || !!K.always, d = K.deploys ? Math.max(0, Math.min(1, o.deploy || 0)) : 0;
  let ph = frac(t * K.walk + seed * 0.37);
  if (quant) ph = Math.floor(ph * NF) / NF;
  const k = [], n = [];
  for (let i = 0; i < Math.max(1, K.guns); i++) { const c = t * K.fire + seed * 0.61 + i / Math.max(1, K.guns); n.push(Math.floor(c)); k.push(o.firing && K.fire ? Math.max(0, 1 - frac(c) * (K.plates ? 5 : 2.5)) : 0); }
  return { w: ph * TAU, frame: Math.round(ph * NF) % NF, moving, d: quant ? Math.round(d * 4) / 4 : d, k: quant && K.plates ? k.map(() => 0) : k, kLive: k, n, breathe: quant ? 0 : Math.sin(t * 1.4 + seed) };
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
  const pts = K.spit ? [[K.spit[0], K.spit[1], 0.4]] : K.build(pose).flash, T = TEAMS[o.team] || TEAMS.blue;
  pts.forEach(([x, y, big], i) => {
    const k = pose.kLive[i], n = pose.n[i]; if (!(k > 0.05)) return;
    const s = (6 + 12 * k) * big * (0.85 + (((n * 5) % 4 + 4) % 4) * 0.1);
    g.save(); g.translate(x, y); g.rotate(((((n * 7) % 5 + 5) % 5) - 2) * 0.06);
    if (K.spit) { g.fillStyle = T.light; if (!simple) { g.shadowColor = T.glow; g.shadowBlur = 8; } g.beginPath(); g.ellipse(0, -s * 0.5, s * 0.45, s * 0.9, 0, 0, TAU); g.fill(); g.restore(); return; }
    if (!simple) { const gr = g.createRadialGradient(0, -s * 0.4, 0, 0, -s * 0.4, s * 2.2); gr.addColorStop(0, `rgba(255,214,150,${0.7 * k})`); gr.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, -s * 0.4, s * 2.2, 0, 7); g.fill(); }
    g.fillStyle = '#fff6dc'; path(g, FLASH[((n * 3 + i) % 4 + 4) % 4](s)); g.fill();
    g.restore();
  });
}

// ---------- pictures kept for stamping ----------
const cache = new Map();
const LIVE = 1.2;      // device pixels per design unit above which a unit is drawn live
function sprite(kind, K, layer, dir, pose, kq, o) {
  const key = `${kind}|${layer}|${dir}|${layer === 's' ? 0 : pose.frame}|${pose.moving ? 1 : 0}|${pose.d}|${kq.toFixed(3)}|${o.livery || ''}|${o.team || ''}|${layer === 's' || kq < 0.9 ? 0 : (o.seed || 0) % 3}`;
  let c = cache.get(key);
  if (c) return c;
  if (cache.size > 6000) cache.clear();
  const e = K.e + (layer === 's' ? SHADOW * 1.5 : 0), N = Math.ceil(2 * e * kq) + 2;
  c = document.createElement('canvas'); c.width = c.height = N; c.e = e;
  const g = c.getContext('2d'), phi = K.fixed ? 0 : dir * TAU / ND + Math.PI / 2, S = local(SUN, phi);
  g.translate(N / 2, N / 2); g.scale(kq, kq); g.rotate(phi);
  if (layer === 's') { g.fillStyle = '#070606'; shadowShape(g, K.sil({ ...pose, moving: false, w: 0 }), S, SHADOW); }
  else bodyShape(g, K, pose, S, kq < 0.35 ? 0 : kq < 0.9 ? 1 : 2, o);
  cache.set(key, c);
  return c;
}
export function spriteCount() { return cache.size; }

function plan(kind, o) {
  const K = KINDS[kind], k = (o.px || 4) * K.u, live = k > LIVE;
  return { K, k, live, pose: poseOf(K, o, !live), kq: Math.pow(1.3, Math.ceil(Math.log(k) / Math.log(1.3))), dir: K.fixed ? 0 : ((Math.round(o.f / (TAU / ND)) % ND) + ND) % ND };
}
function stamp(ctx, c, K, o) { const h = c.e * K.u; ctx.drawImage(c, o.x - h, o.y - h, h * 2, h * 2); }
function enter(ctx, K, o) { const phi = K.fixed ? 0 : o.f + Math.PI / 2; ctx.save(); ctx.translate(o.x, o.y); ctx.scale(K.u, K.u); ctx.rotate(phi); return local(SUN, phi); }

export function drawShadow(ctx, kind, o) {
  const { K, live, pose, kq, dir } = plan(kind, o), a = ctx.globalAlpha;
  ctx.globalAlpha = a * 0.55;
  if (live) { const S = enter(ctx, K, o); ctx.fillStyle = '#070606'; shadowShape(ctx, K.sil(pose), S, SHADOW); ctx.restore(); }
  else stamp(ctx, sprite(kind, K, 's', dir, pose, kq, o), K, o);
  ctx.globalAlpha = a;
}
export function drawBody(ctx, kind, o) {
  const { K, k, live, pose, kq, dir } = plan(kind, o);
  if (live) { const S = enter(ctx, K, o); bodyShape(ctx, K, pose, S, 2, o); flashes(ctx, K, pose, o, false); ctx.restore(); return; }
  stamp(ctx, sprite(kind, K, 'b', dir, pose, kq, o), K, o);
  if (o.firing && !K.noFlash && pose.kLive.some(v => v > 0.05)) { enter(ctx, K, o); flashes(ctx, K, pose, o, k < 0.5); ctx.restore(); }
}
export function drawUnit(ctx, kind, o) { drawShadow(ctx, kind, o); drawBody(ctx, kind, o); }

// ---------- ground ----------
// paintGround makes one picture of a piece of map, lit from the top left like everything else:
// dusty low ground, lighter high ground with a sunlit rim, a shaded cliff face and a hard shadow,
// ramps, black chasms whose far wall catches the light, and scattered rocks.
//   level(x, y) gives 0 low, 1 high, 2 ramp, 3 chasm (the rules' groundLevel); leave it out for flat maps.
//   rifts are the older maps' straight cracks ({x1,y1,x2,y2,r}); ridges their round rises ({x,y,r}).
// Draw the result with ctx.drawImage(pic, x0, y0, w, h). Costs a fraction of a second; keep the picture.
function ih(ix, iy, s) { let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, y, s) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = ih(ix, iy, s), b = ih(ix + 1, iy, s), c = ih(ix, iy + 1, s), d = ih(ix + 1, iy + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
export function paintGround({ w, h, x0 = 0, y0 = 0, level = null, rifts = [], ridges = [], px = 2 }) {
  const W = Math.ceil(w * px), H = Math.ceil(h * px), L = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) / px, y = y0 + (j + 0.5) / px;
    let v = level ? level(x, y) : 0;
    if (v !== 3) for (const f of rifts) {
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - f.x1) * dx + (y - f.y1) * dy) / l2)) : 0;
      if (Math.hypot(x - f.x1 - t * dx, y - f.y1 - t * dy) < f.r * (0.78 + 0.4 * vn(x / 3, y / 3, 5))) { v = 3; break; }
    }
    if (v === 0) for (const r of ridges) if (Math.hypot(x - r.x, y - r.y) < r.r * (0.88 + 0.2 * vn(x / 5, y / 5, 6))) { v = 4; break; }      // 4: a gentle rise you can walk onto
    L[j * W + i] = v;
  }
  const at = (i, j) => L[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))];
  const pic = document.createElement('canvas'); pic.width = W; pic.height = H;
  const g = pic.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  const below = v => v === 0 || v === 3 || v === 4, REACH = Math.round(7 * px), EDGE = Math.max(1, Math.round(px * 0.7));
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) / px, y = y0 + (j + 0.5) / px, v = L[j * W + i];
    let n = 0.8 + 0.24 * vn(x / 11, y / 11, 7) + 0.14 * vn(x / 2.7, y / 2.7, 8) + (ih(i, j, 9) - 0.5) * 0.12, r, gg, b;
    if (v === 3) {
      let k = 1; while (k <= 3 * px && at(i + k, j + k) === 3) k++;      // how far to the wall on the far side
      const near = at(i - EDGE, j - EDGE) !== 3 || at(i - 2 * EDGE, j - 2 * EDGE) !== 3, far = k <= 3 * px ? 1 - (k - 1) / (3 * px) : 0;
      const strata = 0.75 + 0.5 * vn(x / 9, y * 1.6, 12);
      if (near) [r, gg, b] = [5, 3, 3]; else [r, gg, b] = [10 + 112 * far * strata, 7 + 72 * far * strata, 6 + 52 * far * strata];
      n = 1;
    } else if (v === 1) {
      let face = false, rim = false;
      for (let k = 1; k <= 2 * EDGE; k++) { if (below(at(i + k, j + k))) face = true; if (k <= EDGE + 1 && below(at(i - k, j - k))) rim = true; }
      if (face) [r, gg, b] = [34, 21, 16]; else if (rim) [r, gg, b] = [206, 152, 112]; else [r, gg, b] = [122, 82, 60];
    } else if (v === 4) {
      [r, gg, b] = [102, 68, 50];
      for (let k = 1; k <= 3 * EDGE; k++) { if (at(i - k, j - k) === 0) { n *= 1.28; break; } if (at(i + k, j + k) === 0) { n *= 0.68; break; } }
    } else {
      [r, gg, b] = v === 2 ? [100, 67, 49] : [74, 47, 36];
      if (v === 2 && Math.abs(((x + y) / 2.6) % 1 - 0.5) < 0.09) n *= 1.22;      // faint tread lines across a ramp
      for (let k = 1; k <= REACH; k++) { const q = at(i - k, j - k); if (q === 1) { n *= v === 2 ? 0.8 : 0.42; break; } if (q === 4 && k <= 3 * px) { n *= 0.74; break; } }
      if (v === 0) { if (at(i - 1, j - 1) === 3) { [r, gg, b] = [156, 108, 80]; } else if (at(i + EDGE, j + EDGE) === 3) n *= 0.72; }      // a chasm's lit far lip, and its dark near one
    }
    if (v !== 3) {      // rocks: a dark stone with a lit side and a short shadow
      const cx = Math.floor(x / 3.4), cy = Math.floor(y / 3.4);
      if (ih(cx, cy, 20) < 0.05 + 0.1 * vn(x / 30, y / 30, 24)) {      // thicker in some stretches than others
        const rx = (cx + 0.2 + 0.6 * ih(cx, cy, 21)) * 3.4, ry = (cy + 0.2 + 0.6 * ih(cx, cy, 22)) * 3.4, rr = 0.22 + 0.42 * ih(cx, cy, 23), dx = x - rx, dy = y - ry;
        if (dx * dx + dy * dy < rr * rr) n *= dx + dy < 0 ? 1.45 : 0.6;
        else if ((dx - rr * 0.9) ** 2 + (dy - rr * 0.9) ** 2 < rr * rr) n *= 0.6;
      }
    }
    const c = (j * W + i) * 4;
    d[c] = r * n; d[c + 1] = gg * n; d[c + 2] = b * n; d[c + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return pic;
}
