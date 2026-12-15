// Music (recorded tracks in public/music, made by scripts/music.mjs) and map ambience (wind and ground sounds made here in code).
// One call does everything:  set({ music: null | 'menu' | 'game', ambience: null | 'mars' | 'venus' | 'ice' })  says what should be heard now; call it as often as you like.
// Nothing is created before the first call, and a browser only lets sound start after a touch, so call it from one. Levels go through Web Audio because iPhones ignore an audio element's volume.
const MENU = ['iron'], GAME = ['patrol', 'advance', 'siege'];
// Each world has its own music in a game (Ben, 2026-12-15); `siege` is shared by Venus and Ganymede.
const WORLD_MUSIC = { mars: ['march', 'patrol'], venus: ['advance', 'siege'], ice: ['signal', 'siege'] };
const level = () => LEVEL[kind === 'menu' ? 'menu' : 'game'];
const LEVEL = { menu: 0.5, game: 0.26, ambience: 0.2 };
const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
let ctx = null, mGain, aGain, el = null, kind = null, order = [], at = 0, amb = null, ambKind = null, timers = [];
const rnd = (a, b) => a + Math.random() * (b - a);
function boot() {
  if (ctx || !AC) return !!ctx;
  try { ctx = new AC(); } catch { return false; }
  mGain = ctx.createGain(); mGain.gain.value = 0; mGain.connect(ctx.destination);
  aGain = ctx.createGain(); aGain.gain.value = 0; aGain.connect(ctx.destination);
  el = new Audio(); el.preload = 'auto';
  try { ctx.createMediaElementSource(el).connect(mGain); } catch { el.volume = 0.4; }
  el.onended = () => { if (kind) next(); };
  el.ontimeupdate = () => {      // every track fades out over its last seconds and the next fades in (one of them ends abruptly)
    if (!kind || !(el.duration > 0)) return;
    const left = el.duration - el.currentTime, t = ctx.currentTime;
    if (left < 2.5) mGain.gain.setTargetAtTime(level() * Math.max(0, (left - 0.3) / 2.2), t, 0.08);
    else if (el.currentTime > 2.2) mGain.gain.setTargetAtTime(level(), t, 0.4);
  };
  return true;
}
function next() { at = (at + 1) % order.length; el.src = `/music/${order[at]}.mp3`; el.play().catch(() => {}); }
function music(k) {
  const t = ctx.currentTime;
  if (k !== kind) {
    kind = k; mGain.gain.cancelScheduledValues(t); mGain.gain.setValueAtTime(0, t);
    if (!k) { el.pause(); return; }
    order = (k === 'menu' ? MENU : WORLD_MUSIC[k.slice(5)] || GAME).slice().sort(() => Math.random() - 0.5); at = -1; el.loop = order.length === 1; next();
    mGain.gain.linearRampToValueAtTime(level(), t + 2);
  } else if (k && el.paused) el.play().catch(() => {});
}
// Ambience: looped noise through filters, with slow gusts; each world adds its own events (far thunder, ice booming and ticking).
function noise(secs) { const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * secs), ctx.sampleRate), d = b.getChannelData(0); let p = 0; for (let i = 0; i < d.length; i++) { p = 0.97 * p + 0.03 * (Math.random() * 2 - 1); d[i] = p * 6 + (Math.random() * 2 - 1) * 0.25; } return b; }
function layer(buf, type, freq, q, level) {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = level; s.connect(f); f.connect(g); g.connect(aGain); s.start();
  return { s, f, g, freq, level };
}
function thump(freq, secs, level) {      // a far-off low boom: a burst of noise through a low filter, slow to die
  const s = ctx.createBufferSource(); s.buffer = amb.buf; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain(), t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.08 * secs); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
  s.connect(f); f.connect(g); g.connect(aGain); s.start(t, rnd(0, 2)); s.stop(t + secs + 0.1);
}
function tick() { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.type = 'triangle'; o.frequency.setValueAtTime(rnd(1800, 4200), t); o.frequency.exponentialRampToValueAtTime(rnd(500, 900), t + 0.05); g.gain.setValueAtTime(rnd(0.05, 0.15), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07); o.connect(g); g.connect(aGain); o.start(t); o.stop(t + 0.1); }
const WORLD = {
  mars: { layers: [['bandpass', 520, 0.7, 0.9], ['highpass', 3200, 0.5, 0.05]], gust: [0.25, 1], swing: 0.6, every: [14, 34], event: () => thump(90, rnd(3, 6), 0.35) },
  venus: { layers: [['lowpass', 230, 0.5, 1.5], ['bandpass', 900, 0.5, 0.18]], gust: [0.6, 1], swing: 0.3, every: [9, 24], event: () => thump(70, rnd(5, 9), 0.9) },
  ice: { layers: [['bandpass', 1500, 4, 0.28], ['lowpass', 120, 0.5, 0.7]], gust: [0.15, 0.8], swing: 0.25, every: [5, 16], event: () => { if (Math.random() < 0.45) thump(60, rnd(4, 8), 1.0); else { const n = 1 + Math.floor(rnd(0, 4)); for (let i = 0; i < n; i++) setTimeout(() => { if (amb) tick(); }, i * rnd(60, 260)); } } },
};
function ambience(k) {
  if (k === ambKind) return;
  const t = ctx.currentTime; ambKind = k;
  timers.forEach(clearTimeout); timers = [];
  if (amb) { const old = amb; amb = null; aGain.gain.cancelScheduledValues(t); aGain.gain.setValueAtTime(0, t); old.L.forEach(l => { try { l.s.stop(); } catch {} }); }
  if (!k) return;
  const W = WORLD[k], buf = noise(5);
  amb = { buf, L: W.layers.map(a => layer(buf, ...a)) };
  aGain.gain.linearRampToValueAtTime(LEVEL.ambience, t + 3);
  const mine = amb;
  const gust = () => { if (amb !== mine) return; const now = ctx.currentTime, secs = rnd(2, 6), a = rnd(...W.gust);
    for (const l of mine.L) { l.g.gain.setTargetAtTime(l.level * a, now, secs / 3); l.f.frequency.setTargetAtTime(l.freq * (1 + rnd(-W.swing, W.swing)), now, secs / 3); }
    timers.push(setTimeout(gust, secs * 1000)); };
  const event = () => { if (amb !== mine) return; W.event(); timers.push(setTimeout(event, rnd(...W.every) * 1000)); };
  gust(); timers.push(setTimeout(event, rnd(4, 12) * 1000));
}
export function set(want) {
  if (!want.music && !want.ambience && !ctx) return;
  if (!boot()) return;
  if (ctx.state !== 'running' && (want.music || want.ambience)) ctx.resume().catch(() => {});      // an iPhone back from the background says 'interrupted', not 'suspended'
  music(want.music === 'game' ? 'game:' + (want.world || '') : want.music || null); ambience(want.ambience || null);
}
// A film's narration, played through this module's audio device and not as a second media element: an iPhone plays only one
// media element's sound at a time, so a voice started beside a film with sound was never heard (Ben, 2026-12-15).
// speak(url) returns { ready: promise of the length in seconds (0 if it could not be played), stop() }.
const spoken = new Map();
// The narration is spoken unhurried (Ben, 2026-12-15): it starts `lead` seconds in, and every silence in the recording of 0.3 s or more
// (the gaps between lines) is made `pause` seconds longer. `ready` gives the whole length including those.
function phrases(buf) {      // [start, end] in seconds of each stretch of speech
  const d = buf.getChannelData(0), sr = buf.sampleRate, W = Math.round(sr * 0.02), out = [];
  let from = -1, quiet = 0;
  for (let i = 0; i + W <= d.length; i += W) {
    let sq = 0; for (let k = i; k < i + W; k++) sq += d[k] * d[k];
    if (Math.sqrt(sq / W) > 0.012) { if (from < 0) from = i; quiet = 0; }
    else if (from >= 0 && (quiet += W) >= sr * 0.3) { out.push([Math.max(0, from - W) / sr, (i - quiet + 3 * W) / sr]); from = -1; quiet = 0; }
  }
  if (from >= 0) out.push([Math.max(0, from - W) / sr, buf.duration]);
  return out.length ? out : [[0, buf.duration]];
}
export function speak(url, level = 1.5, { lead = 1, pause = 0.6 } = {}) {
  let srcs = [], dead = false;
  const stop = () => { dead = true; for (const q of srcs) { try { q.stop(); } catch {} } };
  if (!boot()) return { ready: Promise.resolve(0), stop };
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  if (!spoken.has(url)) spoken.set(url, fetch(url).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then(buf => ({ buf, parts: phrases(buf) })));
  const ready = spoken.get(url).then(({ buf, parts }) => {
    if (dead) return 0;
    const g = ctx.createGain(); g.gain.value = level; g.connect(ctx.destination);
    let at = ctx.currentTime + lead, prev = null;
    for (const [a, b] of parts) {
      if (prev !== null) at += (a - prev) + pause;      // the recording's own gap, and a breath more
      const q = ctx.createBufferSource(); q.buffer = buf; q.connect(g); q.start(at, a, b - a); srcs.push(q);
      at += b - a; prev = b;
    }
    return at - ctx.currentTime;
  }).catch(() => { spoken.delete(url); return 0; });
  return { ready, stop };
}
// A film's own sound, kept under the voice. An iPhone ignores a media element's volume, so it is taken through a gain here.
// Returns a setter, 0 to 1 of that level, used to fade the film's sound out. Safe to call again for the same film.
const wires = new WeakMap();
export function under(video, level = 0.22) {
  if (wires.has(video)) { wires.get(video)(1); return wires.get(video); }
  let set = x => { try { video.volume = 0.3 * x; } catch {} };
  if (boot()) try { const g = ctx.createGain(); ctx.createMediaElementSource(video).connect(g); g.connect(ctx.destination); set = x => { g.gain.value = level * x; }; } catch {}
  wires.set(video, set); set(1); return set;
}
// How a film is shown (Ben, 2026-12-15: slowing the film to fit the voice was choppy and its sound jarring; loop it instead).
// The film runs at its own speed and repeats for as long as `more()` says the narration is still going: each pass dissolves at its end
// into the still behind it (the film's own first frame) and the next pass comes up out of that still, and the film's own sound (`fade`,
// from under) dips to nothing across the join. The pass that is running when the narration ends plays out and holds its last frame.
// Nothing here depends on timing, so a film that stalls while loading cannot fall out of step with the voice.
const DISSOLVE = 0.9;
export function reel(video, fade, alive, more) {
  video.playbackRate = 1; video.loop = false; video.style.transition = 'none';
  let again = null;      // decided once per pass, as its last second begins
  const tick = () => {
    if (!alive()) return;
    const V = video.duration, t = video.currentTime;
    if (V > 0) {
      const left = V - t;
      if (left > DISSOLVE) again = null; else if (again === null) again = !!more();
      const up = Math.min(1, t / 0.5), down = Math.min(1, left / DISSOLVE);
      video.style.opacity = Math.min(up, again ? down : 1);
      if (fade) { const f = Math.min(up, Math.min(1, left / 1.4)); fade(f * f); }
      if (video.ended || left < 0.04) {
        if (!again) { if (fade) fade(0); return; }
        again = null; video.currentTime = 0; video.play().catch(() => {});
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
}
// Waking the audio device (Ben, 2026-12-15: no sound on the iPhone until the silent switch was flicked, and none again after leaving the app and coming back).
// An iPhone only starts or restarts sound from inside a touch that has ended (touchend, click), not from a timer; after the app has been in the
// background the device says 'interrupted', or says 'running' while its clock stands still. So: every touch wakes it, coming back to the front
// stops and restarts it, and a clock that has not moved between two touches gets the same.
let seen = null;
const session = () => { try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {} };
const bounce = () => { try { ctx.suspend().then(() => ctx.resume()).catch(() => {}); } catch {} };
function kick() {
  if (!ctx || document.hidden) return;
  session();
  const now = performance.now();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  else if (seen && now - seen.at > 400 && ctx.currentTime === seen.t) bounce();
  seen = { t: ctx.currentTime, at: now };
  if (kind && el && el.paused) el.play().catch(() => {});
}
function back() {
  if (!ctx || document.hidden) return;
  session(); seen = null;
  if (ctx.state === 'running') bounce(); else ctx.resume().catch(() => {});
}
if (AC) {
  for (const type of ['touchend', 'pointerup', 'click', 'keydown']) window.addEventListener(type, kick, { capture: true, passive: true });
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
}
export const state = () => ({ on: !!ctx, ctx: ctx && ctx.state, kind, track: order[at] || null, playing: !!el && !el.paused, music: mGain ? +mGain.gain.value.toFixed(2) : 0, ambience: ambKind, amb: aGain ? +aGain.gain.value.toFixed(2) : 0 });
