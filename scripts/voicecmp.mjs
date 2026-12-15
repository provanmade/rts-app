// Run from the repo folder: node scripts/voicecmp.mjs (costs a few cents). The voice maker speaks its direction aloud but does act on it, so each take is recorded with direction and the spoken direction is cut off: Gemini says when the real words start, and the cut goes in the quietest quarter second just before.
// Records one Commander line in several voices and deliveries, cuts off the spoken direction, saves public/voice/*.m4a
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { say } from './voicetry.mjs';
const key = JSON.parse(readFileSync('config.json')).apiKeys.google;
const S = '/private/tmp/claude-501/s/175801287929/scratchpad/';
const L = 'Third battalion went quiet out here a year ago. We found them. Our machines, our markings. They raised their guns before we did.';
const FIRST = 'third battalion';
const VOICES = ['Charon', 'Algenib', 'Fenrir', 'Orus', 'Alnilam', 'Gacrux'];
const WAYS = { urgent: 'Say this fast and urgent, voice tight and strained, a field commander reporting under fire', angry: 'Say this angry and shaken, hard and loud, barely holding it together', grim: 'Say this low, hard and grim, with gravel in the voice, like bad news over a radio' };
async function hear(file) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: readFileSync(file).toString('base64') } }, { text: `Give the exact time in seconds (one decimal) at which the words "${FIRST}" begin. Answer with the number only.` }] }] }) });
  const j = await r.json(); return parseFloat(j.candidates[0].content.parts.map(p => p.text).join(''));
}
mkdirSync('public/voice', { recursive: true });
const out = [];
for (const v of VOICES) for (const [w, d] of Object.entries(WAYS)) {
  const id = `${v.toLowerCase()}_${w}`, raw = `${S}v_${id}.wav`;
  if (!existsSync(raw)) { await say(`${d}: "${L}"`, v, raw); await new Promise(q => setTimeout(q, 6500)); }
  const wav = readFileSync(raw), at = wav.indexOf('data') + 8, rate = wav.readUInt32LE(24), pcm = wav.subarray(at);
  const t = await hear(raw), n = pcm.length / 2;
  // quietest 0.25 s window between 2 s before the reported start and 0.3 s after it
  const win = Math.round(rate * 0.25), lo = Math.max(0, Math.round((t - 2.5) * rate)), hi = Math.min(n - win, Math.round((t + 0.3) * rate));
  let best = lo, bestE = Infinity;
  for (let i = lo; i < hi; i += 240) { let e = 0; for (let k = 0; k < win; k += 8) e += Math.abs(pcm.readInt16LE((i + k) * 2)); if (e <= bestE) { bestE = e; best = i; } }
  const cut = best + Math.round(win * 0.6), body = pcm.subarray(cut * 2), head = Buffer.from(wav.subarray(0, at));
  head.writeUInt32LE(36 + body.length, 4); head.writeUInt32LE(body.length, at - 4);
  writeFileSync(`${S}c_${id}.wav`, Buffer.concat([head, body]));
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', `${S}c_${id}.wav`, `public/voice/${id}.m4a`]);
  out.push(id); console.log(id, 'said at', t, 'cut at', (cut / rate).toFixed(2), 'left', (body.length / 2 / rate).toFixed(1), 's', 'quiet', Math.round(bestE / (win / 8)));
}
