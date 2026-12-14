// Cuts the game's recorded sounds out of two free (CC0) sound packs.
//
//   node scripts/soundclips.mjs scan <file.wav>     list the separate sounds inside one recording
//   node scripts/soundclips.mjs build               write every clip in CLIPS to public/snd/
//
// The packs are NOT in the repo (232 MB). They live beside it in ../sound-sources/ (set SOUND_SOURCES to move them):
//   firearms/  "The Free Firearm Sound Library" (real guns)   https://opengameart.org/content/the-free-firearm-sound-library
//   combat/    "150 Combat Sound Effects" (a compilation)      https://opengameart.org/node/195932
// Only the short clips this writes (mono, 32 kHz, 16-bit) go into the game. See public/snd/credits.txt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.env.SOUND_SOURCES || path.join(HERE, '..', '..', 'sound-sources');
const OUT = path.join(HERE, '..', 'public', 'snd');
const RATE = 32000;

export function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), rate: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + n)); break; }
    p += 8 + n + (n & 1);
  }
  if (!fmt || !data) throw new Error('not a wav file: ' + file);
  const bytes = fmt.bits / 8, frames = Math.floor(data.length / (bytes * fmt.ch)), x = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const o = (i * fmt.ch + c) * bytes;
      s += fmt.tag === 3 ? data.readFloatLE(o) : bytes === 2 ? data.readInt16LE(o) / 32768 : bytes === 3 ? data.readIntLE(o, 3) / 8388608 : data.readInt32LE(o) / 2147483648;
    }
    x[i] = s / fmt.ch;
  }
  return { rate: fmt.rate, x };
}

// The separate sounds in a recording: stretches louder than `floor` of the peak, split by `gap` seconds of quiet.
export function segments({ rate, x }, floor = 0.03, gap = 0.3) {
  const w = Math.floor(rate * 0.004), n = Math.floor(x.length / w), e = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < w; j++) m = Math.max(m, Math.abs(x[i * w + j])); e[i] = m; peak = Math.max(peak, m); }
  const out = [];
  let start = -1, last = -1;
  for (let i = 0; i < n; i++) {
    if (e[i] > peak * floor) { if (start < 0) start = i; last = i; }
    else if (start >= 0 && (i - last) * w / rate > gap) { out.push([start, last]); start = -1; }
  }
  if (start >= 0) out.push([start, last]);
  return out.map(([a, z]) => {
    // shots inside the stretch: sudden jumps in level
    let shots = 0, hold = 0, pk = 0;
    for (let i = a; i <= z; i++) { pk = Math.max(pk, e[i]); }
    for (let i = a; i <= z; i++) { if (hold > 0) hold--; else if (e[i] > pk * 0.45 && e[i] > 2.2 * (e[i - 3] || 0)) { shots++; hold = 8; } }
    return { t: +(a * w / rate).toFixed(3), len: +((z - a + 1) * w / rate).toFixed(3), peak: +pk.toFixed(2), shots };
  });
}

// Cut one clip: from `t` for `len` seconds of the source, played at `speed` (0.5 = an octave down, twice as long),
// optionally with the top taken off (`lp`, Hz), faded at the end, brought to full level.
export function cut(wav, { t, len, speed = 1, lp = 0, pre = 0.004, fade = 0.35 }) {
  const step = wav.rate * speed / RATE, from = (t - pre) * wav.rate, count = Math.floor(len * wav.rate / step);
  const fc = 0.46 * Math.min(1, 1 / step) * (lp ? Math.min(1, lp / (RATE * 0.46)) : 1);      // cycles per source sample
  const half = Math.ceil(6 / fc), y = new Float32Array(count), x = wav.x;
  for (let n = 0; n < count; n++) {
    const c = from + n * step, i0 = Math.floor(c);
    let s = 0;
    for (let k = i0 - half; k <= i0 + half; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = k - c, a = 2 * Math.PI * fc * d;
      s += x[k] * (d === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos(Math.PI * d / (half + 1)));
    }
    y[n] = s * 2 * fc;
  }
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  const f = Math.floor(count * fade), inN = Math.floor(RATE * 0.002);
  for (let n = 0; n < count; n++) {
    let g = 0.95 / (peak || 1);
    if (n < inN) g *= n / inN;
    if (n >= count - f) { const u = (count - n) / f; g *= u * u; }
    y[n] *= g;
  }
  return y;
}

export function writeWav(file, y) {
  const b = Buffer.alloc(44 + y.length * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + y.length * 2, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(y.length * 2, 40);
  for (let i = 0; i < y.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(y[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, b);
}

// name of the clip -> where it comes from (the list is in soundclips.list.mjs)
export const CLIPS = (await import('./soundclips.list.mjs').catch(() => ({ default: null }))).default || {};

const [mode, arg] = process.argv.slice(2);
if (mode === 'scan') {
  const wav = readWav(path.isAbsolute(arg) ? arg : path.join(SRC, arg));
  console.log(arg, wav.rate + ' Hz', (wav.x.length / wav.rate).toFixed(2) + ' s');
  for (const s of segments(wav)) console.log('  at', String(s.t).padStart(7), 'len', String(s.len).padStart(6), 'peak', s.peak, 'shots', s.shots);
} else if (mode === 'build') {
  fs.mkdirSync(OUT, { recursive: true });
  const cache = new Map();
  let total = 0;
  for (const [name, c] of Object.entries(CLIPS)) {
    const file = path.join(SRC, c.src);
    if (!cache.has(file)) cache.set(file, readWav(file));
    const wav = cache.get(file), segs = segments(wav, c.floor ?? 0.03, c.gap ?? 0.3).filter(q => q.len >= 0.03), s = c.at != null ? { t: c.at, len: c.take ?? 1 } : segs[c.pick ?? 0];   // `at`: start at this second of the recording, for recordings with too much hiss to split into sounds automatically
    if (!s) { console.log('MISSING', name); continue; }
    // `take`: seconds of the recording to use (default: the whole sound plus `tail` seconds of its ring)
    const len = Math.min(c.take ?? s.len + (c.tail ?? 0.35), wav.x.length / wav.rate - s.t);
    const y = cut(wav, { t: s.t, len, speed: c.speed ?? 1, lp: c.lp, fade: c.fade });
    writeWav(path.join(OUT, name + '.wav'), y);
    total += 44 + y.length * 2;
    console.log(name.padEnd(14), (y.length / RATE).toFixed(2) + ' s', String(Math.round(y.length * 2 / 1024)).padStart(4) + ' KB', ' from', c.src.split('/').slice(-2).join('/'), 'sound', c.pick ?? 0, 'of', segs.length);
  }
  console.log('total', Math.round(total / 1024), 'KB in', OUT);
}
