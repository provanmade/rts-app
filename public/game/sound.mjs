// Sound effects. Guns and explosions are short recordings of the real thing (public/snd/, see credits.txt there);
// everything else is made in code with the Web Audio API. A sound with `rec` plays its recordings and falls back to
// its made-in-code version if they cannot be loaded.
//
//   play(name, { x, vol, rate })   x is left/right (-1..1), vol and rate multiply the sound's own level and pitch
//   setEnabled(true | false)       the settings page calls this; the stored choice is localStorage['rts.sound'] ('off' = silent)
//   frame(battle, opts)            the game calls this once per rules step; it turns shots and events into sounds
//
// How it stays cheap and quiet:
// - Nothing exists until the first touch (iOS needs one), and nothing at all if sound is off.
// - Every sound is built once into a short recording (a few variants for the common ones) and replayed,
//   so a shot costs three small audio nodes.
// - Each sound has a shortest gap between plays and a most-at-once; there is a cap on everything together (10).
//   Only what is on screen is heard (see frame); shots dip for a moment under anything bigger.
//   Shots are low priority and are dropped first; alerts take a shot's place when the cap is reached.
// - The audio session is 'ambient' where the browser allows it: the phone's mute switch silences the game
//   and the game does not stop music or a podcast.
// Sound is never needed to play: every sound goes with something already shown on screen.

const HAS = typeof window !== 'undefined';
const AC = HAS && (window.AudioContext || window.webkitAudioContext);
const OAC = HAS && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
const MAX_VOICES = 10;

let on = true;
try { if (HAS && localStorage.getItem('rts.sound') === 'off') on = false; } catch {}
let ctx = null, master = null, texture = null, warmed = null;
let sink = null;                 // tests swap the player for a recorder
const voices = [];               // what is playing now: { name, pri, src, g, end }
const lastAt = {};               // name -> when it last started
const bufs = {};                 // name -> recordings (one per variant)

// ---------- building blocks ----------
const R = (a, b) => a + Math.random() * (b - a);
const J = (x, pct = 0.08) => x * (1 + (Math.random() * 2 - 1) * pct);
const noiseOf = new Map();
function noiseBuf(ac) {
  let b = noiseOf.get(ac.sampleRate);
  if (!b) {
    b = ac.createBuffer(1, Math.floor(ac.sampleRate * 1.5), ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseOf.set(ac.sampleRate, b);
  }
  return b;
}
function env(p, t, a, d, v) {
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(v, t + a);
  p.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function shape(ac, src, t, d, o) {
  let node = src;
  if (o.lp || o.bp || o.hp) {
    const f = ac.createBiquadFilter();
    f.type = o.bp ? 'bandpass' : o.hp ? 'highpass' : 'lowpass';
    const f0 = o.bp || o.hp || o.lp;
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(f0, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + d);
    node.connect(f); node = f;
  }
  const g = ac.createGain();
  env(g.gain, t, o.a ?? 0.002, d, o.v ?? 1);
  node.connect(g);
  return g;
}
// A burst of noise through a filter. o: lp | bp | hp (start frequency), to (end frequency), q, a (attack), v (level)
function nz(ac, out, t, d, o) {
  const s = ac.createBufferSource();
  s.buffer = noiseBuf(ac); s.loop = true;
  shape(ac, s, t, d, o).connect(out);
  s.start(t, Math.random() * 1.2); s.stop(t + (o.a ?? 0.002) + d + 0.02);
}
// A pitched tone. o: type, f (start), f1 (end), vib/vibAmt (wobble), plus the filter and level options above
function os(ac, out, t, d, o) {
  const s = ac.createOscillator();
  s.type = o.type || 'sine';
  s.frequency.setValueAtTime(o.f, t);
  if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + d);
  if (o.vib) {
    const l = ac.createOscillator(), lg = ac.createGain();
    l.frequency.value = o.vib; lg.gain.value = o.vibAmt ?? 20;
    l.connect(lg); lg.connect(s.frequency);
    l.start(t); l.stop(t + d + 0.05);
  }
  shape(ac, s, t, d, o).connect(out);
  s.start(t); s.stop(t + (o.a ?? 0.002) + d + 0.02);
}
// Grit: everything sent into the returned node is squashed and roughened.
function drive(ac, out, k = 3) {
  const w = ac.createWaveShaper(), c = new Float32Array(257);
  for (let i = 0; i < 257; i++) { const x = i / 128 - 1; c[i] = Math.tanh(k * x); }
  w.curve = c; w.connect(out);
  return w;
}
// A struck piece of plate: a few clashing partials that die quickly.
function clank(ac, out, t, f, d, v) {
  for (const m of [1, 1.51, 2.27, 3.19]) os(ac, out, t, d * R(0.6, 1), { type: 'square', f: J(f * m, 0.02), lp: 3200, v: v / (m * 1.3) });
}

// ---------- the sounds ----------
// d: length in seconds. v: level. gap: shortest time between two plays. max: most at once.
// pri: 1 = battle texture (dropped first), 2 = events, 3 = alerts and the player's own taps. n: variants.
const SOUNDS = {
  // --- weapons
  rifle: { d: 0.17, v: 0.3, gap: 0.45, max: 2, pri: 1, n: 4, rec: ['ak_near_1', 'ak_near_2'], make(ac, out, t) { RIFLE(ac, out, t); } },
  rifleLight: { d: 0.17, v: 0.26, gap: 0.45, max: 2, pri: 1, n: 2, rec: ['smg_near_1', 'smg_near_2', 'smg_near_3'], make(ac, out, t) { RIFLE(ac, out, t); } },
  rifleFast: { d: 0.17, v: 0.24, gap: 0.45, max: 1, pri: 1, n: 2, rec: ['ppsh_near_1', 'ppsh_near_2'], make(ac, out, t) { RIFLE(ac, out, t); } },
  _rifle: { make(ac, out, t) {
    const dr = drive(ac, out, 2.5);
    nz(ac, dr, t, 0.016, { hp: 3800, v: 0.45 });
    nz(ac, dr, t, J(0.07, 0.2), { bp: J(1700, 0.15), to: 600, q: 0.7, v: 0.8 });
    os(ac, out, t, 0.09, { f: J(165, 0.1), f1: 55, v: 0.75 });
  } },
  flak: { d: 0.36, v: 0.3, gap: 0.8, max: 1, pri: 1, n: 3, rec: ['flak_1', 'flak_2'], make(ac, out, t) {
    const dr = drive(ac, out, 2);
    for (const k of [0, J(0.095, 0.1)]) {
      os(ac, out, t + k, 0.075, { type: 'triangle', f: J(120, 0.06), f1: 48, v: 0.9 });
      nz(ac, dr, t + k, 0.05, { bp: J(850, 0.1), q: 1.6, v: 0.7 });
    }
    nz(ac, out, t + 0.22, 0.11, { bp: J(520, 0.2), q: 0.9, a: 0.004, v: 0.22 });      // the burst, far off
  } },
  siegeFire: { d: 0.75, v: 0.85, gap: 0.5, max: 2, pri: 2, n: 2, rec: ['cannon_b'], make(ac, out, t) {
    const dr = drive(ac, out, 3);
    nz(ac, out, t, 0.014, { hp: 2400, v: 0.5 });
    os(ac, dr, t, 0.5, { f: J(92, 0.06), f1: 30, v: 0.9 });
    nz(ac, dr, t, 0.34, { lp: 950, to: 140, v: 0.7 });
    clank(ac, out, t + 0.2, J(300, 0.1), 0.06, 0.1);                                    // the breech
  } },
  shell: { d: 0.85, v: 0.85, gap: 0.5, max: 2, pri: 2, n: 2, rec: ['boom_a'], make(ac, out, t) {
    const dr = drive(ac, out, 2.5);
    nz(ac, dr, t, 0.6, { lp: J(750, 0.1), to: 85, v: 0.9 });
    os(ac, dr, t, 0.5, { f: J(72, 0.08), f1: 27, v: 0.8 });
    nz(ac, out, t + 0.05, 0.28, { bp: 2400, to: 900, q: 0.6, a: 0.01, v: 0.16 });       // dirt coming down
  } },
  bomb: { d: 1.15, v: 1, gap: 0.4, max: 2, pri: 2, n: 2, rec: ['bomb_a'], make(ac, out, t) {
    const dr = drive(ac, out, 4);
    nz(ac, out, t, 0.03, { hp: 2000, v: 0.5 });
    os(ac, dr, t, 0.95, { f: J(58, 0.06), f1: 23, v: 1 });
    nz(ac, dr, t, 0.95, { lp: 1300, to: 70, v: 0.8 });
    nz(ac, out, t + 0.1, 0.45, { bp: 1800, to: 500, q: 0.5, a: 0.02, v: 0.14 });
  } },
  // --- ferals: wet, close, no metal
  bite: { d: 0.15, v: 0.22, gap: 0.12, max: 3, pri: 1, n: 4, make(ac, out, t) {
    nz(ac, out, t, 0.012, { hp: 2600, v: 0.35 });                                        // teeth
    nz(ac, out, t + 0.008, J(0.06, 0.2), { bp: J(1500, 0.15), to: J(480, 0.1), q: 4, v: 0.9 });
    os(ac, out, t + 0.01, 0.07, { f: J(410, 0.12), f1: 170, vib: 60, vibAmt: 50, lp: 1200, v: 0.3 });
  } },
  spit: { d: 0.32, v: 0.22, gap: 0.25, max: 2, pri: 1, n: 3, make(ac, out, t) {
    nz(ac, out, t, J(0.17, 0.15), { bp: J(2500, 0.1), to: 480, q: 3, a: 0.012, v: 0.8 });
    os(ac, out, t + 0.03, 0.14, { f: J(300, 0.1), f1: 130, vib: 45, vibAmt: 40, lp: 900, a: 0.01, v: 0.3 });
    nz(ac, out, t + 0.17, 0.09, { bp: 700, q: 2, a: 0.004, v: 0.3 });                    // it lands
  } },
  feralDie: { d: 0.38, v: 0.26, gap: 0.2, max: 2, pri: 1, n: 4, make(ac, out, t) {
    const f = J(520, 0.2);
    os(ac, out, t, 0.2, { type: 'sawtooth', f, f1: f * 0.27, vib: J(34, 0.3), vibAmt: 45, bp: J(1250, 0.15), q: 5, a: 0.008, v: 0.6 });
    nz(ac, out, t + 0.07, 0.16, { bp: J(680, 0.15), to: 300, q: 2, a: 0.006, v: 0.7 });
    nz(ac, out, t + 0.16, 0.12, { lp: 420, a: 0.004, v: 0.35 });
  } },
  packWiped: { d: 0.95, v: 0.45, gap: 0.5, max: 1, pri: 2, n: 2, make(ac, out, t) {
    for (const [k, f] of [[0, 400], [0.09, 330], [0.2, 520]])
      os(ac, out, t + k, 0.5, { type: 'sawtooth', f: J(f, 0.08), f1: f * 0.22, vib: J(22, 0.3), vibAmt: 35, bp: J(1000, 0.2), q: 4, a: 0.02, v: 0.45 });
    nz(ac, out, t + 0.3, 0.5, { bp: 600, to: 180, q: 1.5, a: 0.03, v: 0.6 });
  } },
  nestDown: { d: 2.1, v: 0.85, gap: 2, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 3);
    os(ac, dr, t, 1.7, { f: 50, f1: 21, v: 0.9 });
    nz(ac, dr, t, 1.7, { lp: 520, to: 55, v: 0.7 });
    os(ac, out, t + 0.05, 1.4, { type: 'sawtooth', f: 230, f1: 52, vib: 9, vibAmt: 26, bp: 900, to: 260, q: 6, a: 0.08, v: 0.5 });   // the howl going out of it
    for (const k of [0.25, 0.5, 0.82, 1.2]) nz(ac, out, t + k, 0.2, { bp: R(400, 900), to: 200, q: 2.5, a: 0.006, v: 0.35 });
  } },
  // --- mechs and machines going down
  mechDown: { d: 0.6, v: 0.3, gap: 0.6, max: 2, pri: 1, n: 3, rec: ['ex_2'], make(ac, out, t) {
    const dr = drive(ac, out, 4);
    nz(ac, dr, t, 0.3, { bp: J(360, 0.15), q: 0.9, v: 0.8 });
    os(ac, dr, t, 0.3, { f: J(84, 0.1), f1: 34, v: 0.7 });
    clank(ac, out, t + 0.01, J(143, 0.1), 0.22, 0.2);
    clank(ac, out, t + J(0.17, 0.2), J(205, 0.1), 0.14, 0.12);                           // it hits the ground
  } },
  unitLost: { d: 1.0, v: 0.7, gap: 0.6, max: 1, pri: 2, n: 1, rec: ['big_1'], make(ac, out, t) {
    const dr = drive(ac, out, 4);
    os(ac, dr, t, 0.8, { f: 70, f1: 26, v: 0.9 });
    nz(ac, dr, t, 0.7, { lp: 900, to: 90, v: 0.7 });
    clank(ac, out, t + 0.05, 118, 0.4, 0.22);
    os(ac, out, t + 0.1, 0.7, { type: 'sawtooth', f: 180, f1: 60, lp: 700, a: 0.03, v: 0.16 });   // power winding down
  } },
  siteDown: { d: 2.1, v: 0.85, gap: 2, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 4);
    nz(ac, out, t, 0.03, { hp: 1800, v: 0.5 });
    os(ac, dr, t, 1.5, { f: 62, f1: 22, v: 1 });
    nz(ac, dr, t, 1.5, { lp: 1100, to: 60, v: 0.75 });
    os(ac, out, t + 0.2, 1.6, { type: 'sawtooth', f: 96, f1: 58, lp: 620, a: 0.1, v: 0.22 });     // the frame giving way
    os(ac, out, t + 0.2, 1.6, { type: 'sawtooth', f: 99.5, f1: 55, lp: 620, a: 0.1, v: 0.22 });
    for (const [k, f] of [[0.32, 170], [0.6, 128], [0.98, 96]]) clank(ac, out, t + k, f, 0.3, 0.2);
  } },
  shieldHit: { d: 0.12, v: 0.1, gap: 0.25, max: 1, pri: 1, n: 3, make(ac, out, t) {
    os(ac, out, t, 0.06, { f: J(1900, 0.08), f1: 1250, v: 0.6 });
    nz(ac, out, t, 0.05, { bp: J(5200, 0.1), q: 6, v: 0.8 });
  } },
  shieldDown: { d: 0.55, v: 0.36, gap: 0.4, max: 2, pri: 2, n: 2, make(ac, out, t) {
    os(ac, out, t, 0.36, { type: 'sawtooth', f: J(1400, 0.06), f1: 110, lp: 3000, to: 500, v: 0.5 });
    for (const k of [0.03, 0.11, 0.2]) nz(ac, out, t + J(k, 0.2), 0.035, { hp: 3200, v: 0.5 });
    os(ac, out, t + 0.33, 0.14, { f: 95, f1: 45, v: 0.8 });
  } },
  // --- stations, the yard, the lab
  capture: { d: 0.55, v: 0.4, gap: 0.5, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 1.6);
    nz(ac, out, t, 0.03, { bp: 900, q: 1, v: 0.5 });                                     // a latch
    os(ac, dr, t + 0.02, 0.15, { type: 'triangle', f: 196, lp: 1400, a: 0.005, v: 0.6 });
    os(ac, dr, t + 0.19, 0.3, { type: 'triangle', f: 294, lp: 1600, a: 0.005, v: 0.6 });
  } },
  lost: { d: 0.6, v: 0.42, gap: 0.5, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 2);
    os(ac, dr, t, 0.16, { type: 'triangle', f: 233, lp: 1300, a: 0.005, v: 0.6 });
    os(ac, dr, t + 0.18, 0.36, { type: 'triangle', f: 156, f1: 147, lp: 1000, a: 0.005, v: 0.65 });
    nz(ac, out, t + 0.18, 0.05, { lp: 500, v: 0.4 });
  } },
  built: { d: 0.5, v: 0.36, gap: 0.3, max: 1, pri: 2, n: 1, make(ac, out, t) {
    for (const k of [0, 0.045, 0.09, 0.135]) nz(ac, out, t + k, 0.014, { hp: 2200, v: 0.3 });   // ratchet
    clank(ac, out, t + 0.19, 420, 0.22, 0.3);
    os(ac, out, t + 0.19, 0.14, { f: 125, f1: 68, v: 0.7 });
  } },
  research: { d: 0.62, v: 0.3, gap: 0.5, max: 1, pri: 2, n: 1, make(ac, out, t) {
    [660, 880, 1320].forEach((f, i) => os(ac, out, t + i * 0.075, 0.07, { f, a: 0.004, v: 0.5 }));
    os(ac, out, t + 0.24, 0.32, { type: 'triangle', f: 220, lp: 900, a: 0.06, v: 0.35 });
  } },
  refit: { d: 0.55, v: 0.3, gap: 0.3, max: 1, pri: 2, n: 1, make(ac, out, t) {
    for (let k = 0; k < 9; k++) nz(ac, out, t + k * 0.026, 0.016, { bp: 2900, q: 1.2, v: 0.5 });   // the wrench
    nz(ac, out, t + 0.25, 0.2, { hp: 4800, a: 0.01, v: 0.25 });                           // air letting go
    clank(ac, out, t + 0.27, 360, 0.12, 0.16);
  } },
  // --- the player's own hand: the quietest things here
  ack: { d: 0.07, v: 0.1, gap: 0.12, max: 1, pri: 3, n: 1, make(ac, out, t) {
    nz(ac, out, t, 0.008, { bp: 1800, q: 1, v: 0.5 });
    os(ac, out, t, 0.05, { f: 520, f1: 470, a: 0.003, v: 0.7 });
  } },
  refuse: { d: 0.2, v: 0.26, gap: 0.25, max: 1, pri: 3, n: 1, make(ac, out, t) {
    for (const k of [0, 0.09]) os(ac, out, t + k, 0.06, { type: 'square', f: 138, lp: 520, a: 0.004, v: 0.8 });
  } },
  tap: { d: 0.045, v: 0.16, gap: 0.05, max: 2, pri: 3, n: 1, make(ac, out, t) {
    nz(ac, out, t, 0.012, { bp: 2100, q: 0.8, v: 0.9 });
    os(ac, out, t, 0.022, { f: 880, f1: 700, v: 0.35 });
  } },
  // --- alerts
  raid: { d: 0.75, v: 0.42, gap: 3, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 2);
    for (const k of [0, 0.34]) os(ac, dr, t + k, 0.24, { type: 'sawtooth', f: 372, f1: 338, lp: 1200, a: 0.02, v: 0.5 });
  } },
  alarm: { d: 0.7, v: 0.45, gap: 3, max: 1, pri: 3, n: 1, make(ac, out, t) {
    const dr = drive(ac, out, 2.5);
    for (const k of [0, 0.2, 0.4]) os(ac, dr, t + k, 0.13, { type: 'sawtooth', f: 466, f1: 440, lp: 1500, a: 0.012, v: 0.5 });
  } },
  victory: { d: 1.9, v: 0.5, gap: 2, max: 1, pri: 3, n: 1, make(ac, out, t) {
    for (const k of [0, 0.26]) { os(ac, out, t + k, 0.22, { f: 96, f1: 44, v: 0.8 }); nz(ac, out, t + k, 0.12, { lp: 600, v: 0.4 }); }   // two drum hits
    for (const f of [98, 147, 196, 294]) os(ac, out, t + 0.5, 1.25, { type: 'sawtooth', f: J(f, 0.004), lp: 380, to: 1500, a: 0.18, v: 0.3 });
  } },
  defeat: { d: 2.1, v: 0.5, gap: 2, max: 1, pri: 3, n: 1, make(ac, out, t) {
    os(ac, out, t, 0.4, { f: 80, f1: 34, v: 0.8 }); nz(ac, out, t, 0.25, { lp: 500, v: 0.4 });
    for (const [f, f1] of [[110, 82], [165, 98], [220, 123]]) os(ac, out, t + 0.15, 1.8, { type: 'sawtooth', f, f1, lp: 1300, to: 200, a: 0.12, v: 0.3 });
  } },
};
const RIFLE = SOUNDS._rifle.make; delete SOUNDS._rifle;
export const names = Object.keys(SOUNDS);

// ---------- recordings ----------
async function render(S) {
  const sr = ctx.sampleRate, oc = new OAC(1, Math.ceil(sr * (S.d + 0.03)), sr);
  S.make(oc, oc.destination, 0);
  const buf = await new Promise((res, rej) => {
    oc.oncomplete = e => res(e.renderedBuffer);
    const p = oc.startRendering();
    if (p && p.then) p.then(res, rej);
  });
  // Every recording is brought to the same peak, so `v` alone decides how loud a sound is; the tail is faded so nothing clicks.
  const d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const k = peak > 0.001 ? 0.9 / peak : 1, fade = Math.min(d.length, Math.floor(sr * 0.012));
  for (let i = 0; i < d.length; i++) d[i] *= k;
  for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
  return buf;
}
// Recordings: fetched once each and kept. `clip(name)` resolves to the recording, or null if it cannot be had.
const clips = new Map();
function clip(name) {
  if (!clips.has(name)) clips.set(name, (async () => {
    try {
      const r = await fetch(new URL('../snd/' + name + '.wav', import.meta.url));
      if (!r.ok) return null;
      const data = await r.arrayBuffer();
      return await new Promise((res, rej) => { const p = ctx.decodeAudioData(data, res, rej); if (p && p.then) p.then(res, rej); });
    } catch { return null; }
  })());
  return clips.get(name);
}
// Play any recording by its file name (the sound board uses this to let a person compare candidates).
export async function sample(name, o = {}) {
  unlock();
  if (!on || !ctx) return false;
  const buf = await clip(name);
  if (!buf || ctx.state !== 'running') return false;
  const g = ctx.createGain(), src = ctx.createBufferSource();
  g.gain.value = o.vol ?? 0.5; src.buffer = buf; src.playbackRate.value = o.rate || 1;
  src.connect(g); g.connect(master); src.start();
  src.onended = () => { try { g.disconnect(); } catch {} };
  return true;
}
function warm() {
  if (warmed) return warmed;
  warmed = (async () => {
    // the ones a first tap is likely to want come first
    for (const name of ['tap', 'ack', 'rifle', ...names]) {
      if (bufs[name]) continue;
      let list = [];
      if (SOUNDS[name].rec) list = (await Promise.all(SOUNDS[name].rec.map(clip))).filter(Boolean);
      if (!list.length && OAC) for (let i = 0; i < SOUNDS[name].n; i++) { try { list.push(await render(SOUNDS[name])); } catch { break; } }
      if (list.length) bufs[name] = list;
    }
  })();
  return warmed;
}
// Resolves when every sound has been built (the sound board waits for it to show its numbers).
export function ready() { unlock(); return warm() || Promise.resolve(); }
// Peak, loudness and length of each recording: how a session that cannot hear checks that a sound is really there.
export function stats() {
  const out = {};
  for (const name of names) {
    const b = bufs[name] && bufs[name][0];
    if (!b) { out[name] = null; continue; }
    const d = b.getChannelData(0);
    let peak = 0, sq = 0, zc = 0;
    for (let i = 0; i < d.length; i++) { peak = Math.max(peak, Math.abs(d[i])); sq += d[i] * d[i]; if (i && (d[i] >= 0) !== (d[i - 1] >= 0)) zc++; }
    out[name] = { seconds: +(d.length / b.sampleRate).toFixed(2), peak: +peak.toFixed(2), rms: +Math.sqrt(sq / d.length).toFixed(3), pitch: Math.round(zc * b.sampleRate / d.length / 2), variants: bufs[name].length };
  }
  return out;
}

// ---------- the audio device ----------
function unlock() {
  if (!AC || !on) return;
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'   /* Ben, 2026-12-15: play even with the silent switch on; Settings turns sound off */; } catch {}
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { try { ctx = new AC(); } catch { return; } }
    master = ctx.createGain(); master.gain.value = 0.8;
    const lim = ctx.createDynamicsCompressor();      // a ceiling, so a pile-up cannot get harsh
    lim.threshold.value = -14; lim.knee.value = 6; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.15;
    master.connect(lim); lim.connect(ctx.destination);
    texture = ctx.createGain(); texture.connect(master);      // shots and bites go through here, and dip while something bigger sounds
    try { const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); s.connect(ctx.destination); s.start(0); } catch {}   // iOS: something must play inside the touch
    warm();
  }
  if (ctx.state !== 'running' && !(HAS && document.hidden)) { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch {} }
}
function hush() { for (const v of voices.splice(0)) { try { v.src.stop(); } catch {} } }

export function enabled() { return on; }
export function setEnabled(b) {
  on = !!b;
  if (on) unlock();
  else if (ctx) { hush(); try { ctx.suspend(); } catch {} }
}

export function play(name, o = {}) {
  const S = SOUNDS[name];
  if (!S || !on) return false;
  if (sink) { sink(name, o); return true; }
  if (!ctx || ctx.state !== 'running') return false;
  const now = ctx.currentTime;
  if (now - (lastAt[name] ?? -99) < S.gap) return false;
  let same = 0;
  for (let i = voices.length - 1; i >= 0; i--) { if (voices[i].end <= now) voices.splice(i, 1); else if (voices[i].name === name) same++; }
  if (same >= S.max) return false;
  if (voices.length >= MAX_VOICES) {
    if (S.pri <= 1) return false;
    const i = voices.findIndex(v => v.pri < S.pri);      // the oldest lesser sound gives way
    if (i < 0) return false;
    const v = voices.splice(i, 1)[0];
    try { v.g.gain.setTargetAtTime(0, now, 0.01); v.src.stop(now + 0.05); } catch {}
  }
  const list = bufs[name];
  if (!list && (OAC || S.rec)) {
    // not built yet (the first second after the first touch): build it now; only worth playing late if it matters
    if (S.pri >= 2 && warmed) warmed.then(() => { if (bufs[name]) play(name, o); });
    return false;
  }
  lastAt[name] = now;
  const g = ctx.createGain();
  g.gain.value = S.v * Math.max(0, Math.min(2, o.vol ?? 1));
  let tail = g;
  if (o.x && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.x)); g.connect(p); tail = p; }
  tail.connect(S.pri <= 1 ? texture : master);
  const rate = (o.rate || 1) * (S.n > 1 ? J(1, 0.05) : 1);
  let src, len = S.d;
  if (list) {
    src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)]; len = src.buffer.duration;
    src.playbackRate.value = rate;
    src.connect(g); src.start(now);
  } else {
    // no offline renderer in this browser: build the sound live
    src = { stop() { try { g.disconnect(); } catch {} } };
    S.make(ctx, g, now);
  }
  const v = { name, pri: S.pri, src, g, end: now + len / rate + 0.05 };
  if (S.pri >= 2 && len >= 0.4) { const g2 = texture.gain; g2.cancelScheduledValues(now); g2.setTargetAtTime(0.4, now, 0.015); g2.setTargetAtTime(1, now + Math.min(len, 0.9) * 0.7, 0.2); }
  voices.push(v);
  if (list) src.onended = () => { const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); try { tail.disconnect(); } catch {} };
  return true;
}

// ---------- the game ----------
// frame(battle, { me, sees(x, y), view: { cx, cy, sc, w, h }, raid }) once per rules step, after step().
// Shots: the rules only say which battalions are firing, so the more individuals are firing on screen the more
// often a shot sounds, up to a ceiling; a big fight thickens instead of getting louder.
const CREATURE = new Set(['grazer', 'hauler', 'tender', 'harrier', 'drake', 'climber', 'nest']);
const GUNS = {
  line: ['rifle', 1], flanker: ['rifleLight', 1], skiff: ['rifleFast', 1], sentinel: ['flak', 1],
  grazer: ['bite', 1.15], harrier: ['bite', 1.32], climber: ['bite', 0.95], hauler: ['bite', 0.68],
  tender: ['spit', 1], drake: ['spit', 0.8],
};
// How often a sound starts, a second: [for one individual firing, ceiling]. A gun sound is a whole burst of three or four rounds.
const PACE = { rifle: [0.5, 1.8], rifleLight: [0.5, 1.5], rifleFast: [0.5, 1.2], flak: [0.35, 0.9], bite: [1, 4.5], spit: [0.6, 2.2] };
const HZ = 20;
let fb = null, ft = -1, ended = false, dangerAt = -1e9, dangerWas = false;
const shields = new Map(), cadence = new Map(), landing = [];

export function frame(b, o = {}) {
  if (!b || !b.units) return;
  if (b !== fb || b.tick < ft) { shields.clear(); cadence.clear(); landing.length = 0; ended = false; dangerAt = -1e9; dangerWas = false; }
  fb = b; ft = b.tick;
  if (!on) { shields.clear(); return; }
  const me = o.me ?? 0, sees = o.sees || (() => true), v = o.view;
  // The usual rule for this kind of game: you hear the fight you are looking at. A thing on screen is loudest at the
  // middle and a little quieter toward the edges; just past the edge it fades out; further off, or hidden by fog, it is
  // silent. Pulling the view back makes everything quieter. What happens elsewhere reaches the player as alerts instead.
  const zoom = v && v.sc && v.base ? Math.max(0.45, Math.min(1, Math.sqrt(v.sc / v.base))) : 1;
  const at = (x, y) => {
    if (x == null || !sees(x, y)) return null;
    if (!v || !v.sc || !v.w) return { x: 0, vol: 1 };
    const fx = (x - v.cx) * v.sc / (v.w / 2), fy = (y - v.cy) * v.sc / (v.h / 2), far = Math.max(Math.abs(fx), Math.abs(fy));
    if (far > 1.3) return null;
    return { x: Math.max(-1, Math.min(1, fx)) * 0.7, vol: zoom * (far <= 1 ? 1 - 0.3 * far * far : 0.7 * (1.3 - far) / 0.3) };
  };
  const loud = (p, least) => ({ x: p ? p.x : 0, vol: Math.max(least, p ? p.vol : 0) });      // things the player must not miss

  for (const ev of b.events || []) {
    if (ev.type === 'down') { const p = at(ev.x, ev.y); if (p) play(CREATURE.has(ev.unitType) ? 'feralDie' : 'mechDown', p); }
    else if (ev.type === 'destroyed') {
      const u = b.units[ev.unit], p = u ? at(u.x, u.y) : null;
      if (ev.unitType === 'nest') play('nestDown', loud(p, 0.6));
      else if (ev.unitType === 'hq') play('siteDown', loud(p, ev.side === me ? 1 : 0.6));
      else if (CREATURE.has(ev.unitType)) { if (p) play('packWiped', p); }
      else if (ev.side === me) play('unitLost', loud(p, 0.6));
      else if (p) play('unitLost', p);
    }
    else if (ev.type === 'bomb') { const p = at(ev.x, ev.y); if (p) play('bomb', p); }
    else if (ev.type === 'captured') { if (ev.side === me) play('capture'); else if (ev.from === me) play('lost'); }
    else if (ev.side === me && ev.type === 'built') play('built');
    else if (ev.side === me && ev.type === 'worked') play('built', { rate: 0.82 });
    else if (ev.side === me && ev.type === 'research') play('research');
    else if (ev.side === me && ev.type === 'refit') play('refit');
    else if (ev.side === me && ev.type === 'fortdown') play('lost', { rate: 0.85 });
    else if (ev.side === me && ev.type === 'cancelled') play('tap', { rate: 0.7 });
    else if ((ev.type === 'over' || (ev.type === 'out' && ev.side === me)) && !ended) { ended = true; play(ev.type === 'over' && ev.winner === me ? 'victory' : 'defeat'); }
  }
  if (o.raid) play('raid');
  // The red warning line about the landing site (the game shows it in #danger): sound when it appears, and now and then while it stays.
  const danger = o.danger ?? (HAS && !!(document.getElementById('danger') || {}).textContent);
  if (danger && (!dangerWas || b.tick - dangerAt > 12 * HZ)) { dangerAt = b.tick; play('alarm'); }
  dangerWas = danger;

  for (let i = landing.length - 1; i >= 0; i--) if (landing[i].tick <= b.tick) { const s = landing.splice(i, 1)[0], p = at(s.x, s.y); if (p) play('shell', p); }

  const firing = {};
  for (const u of b.units) {
    if (!u.alive) continue;
    // shields: a hit that takes some, and the moment one gives out
    if (u.shield > 0 || shields.has(u.id)) {
      const was = shields.get(u.id);
      if (was !== undefined && u.shield < was - 0.01 && b.tick - u.lastHitTick <= 1) {
        const p = at(u.x, u.y);
        if (was > 1 && u.shield <= 1) play('shieldDown', u.type === 'hq' && u.side === me ? loud(p, 0.8) : p || { vol: 0 });
        else if (p && Math.random() < 0.1) play('shieldHit', p);
      }
      shields.set(u.id, u.shield);
    }
    if (!u.firing) continue;
    const p = at(u.x, u.y);
    if (!p) continue;
    if (u.type === 'siege') {
      // each siege battalion fires on its own slow beat; the shell is heard landing a moment later where it was aimed
      const next = cadence.get(u.id) ?? b.tick + Math.floor(Math.random() * 12);
      if (b.tick >= next) {
        cadence.set(u.id, b.tick + 34 + Math.floor(Math.random() * 22));
        play('siegeFire', p);
        const m = (u.models || []).find(q => q.alive && q.tu >= 0), t = m && b.units[m.tu];
        landing.push({ tick: b.tick + 17, x: t ? t.x : u.x, y: t ? t.y : u.y });
      } else cadence.set(u.id, next);
      continue;
    }
    const gun = GUNS[u.type] || ['rifle', 1];
    let n = 0;
    for (const m of u.models || []) if (m.alive) n++;
    const f = firing[gun[0]] || (firing[gun[0]] = { n: 0, pick: null, w: 0 });
    f.n += n;
    // one of the firing battalions lends the shot its place and pitch; nearer ones are picked more often
    const w = n * p.vol; f.w += w;
    if (Math.random() * f.w < w) f.pick = { x: p.x, vol: p.vol, rate: gun[1] };
  }
  for (const k in firing) {
    const f = firing[k], [one, top] = PACE[k];
    if (f.pick && Math.random() < Math.min(top, one * Math.pow(f.n, 0.6)) / HZ) play(k, { x: f.pick.x, vol: f.pick.vol * R(0.75, 1.1), rate: f.pick.rate });
  }
}

// ---------- wiring to the page ----------
export function _test(fn) { sink = fn; }      // tests only: every play() goes to fn instead of the speakers
if (HAS) {
  // Ben, 2026-12-15: no sound after leaving the app and coming back. An iPhone's audio device can come back saying 'running' with its
  // clock standing still; a clock that has not moved between two touches is stopped and restarted. (Same in music.mjs.)
  let seen = null;
  const bounce = () => { try { ctx.suspend().then(() => { if (on && !document.hidden) return ctx.resume(); }).catch(() => {}); } catch {} };
  const wake = e => {
    unlock();
    if (ctx && on) {
      const now = performance.now();
      if (ctx.state === 'running' && seen && now - seen.at > 400 && ctx.currentTime === seen.t) bounce();
      seen = { t: ctx.currentTime, at: now };
    }
    // any button gives a small tap, unless it (or something round it) is marked data-quiet
    const t = e && e.type === 'pointerdown' && e.target && e.target.closest ? e.target.closest('button') : null;
    if (t && !t.disabled && !t.closest('[data-quiet]')) play('tap');
  };
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(type, wake, { capture: true, passive: true });
  const front = () => {
    if (!ctx) return;
    if (document.hidden) { hush(); try { ctx.suspend(); } catch {} return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    seen = null;
    if (on && ctx.state === 'running') bounce(); else unlock();
  };
  document.addEventListener('visibilitychange', front);
  window.addEventListener('pageshow', front);
  window.addEventListener('storage', e => { if (e.key === 'rts.sound') setEnabled(e.newValue !== 'off'); });
  window.__sound = { setEnabled, play, enabled, frame, names, stats, ready, sample };
}
