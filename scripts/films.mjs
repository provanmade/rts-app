// Makes the short films with Google's Gemini Omni (image to video): each film starts from one of our stills, so it keeps the ink style.
// Run: node scripts/films.mjs [name ...]      SECS=8 RES=720p to override.     node scripts/films.mjs voice [name ...] records the spoken lines (public/film/NAME.m4a), each take checked by machine listening.   Key: config.json apiKeys.google (never printed).
// Cost (Google's price list, Dec 2026): about $0.07 a second at 720p. Films are saved to public/film/NAME.mp4.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { FILMS as SAY } from '../public/game/missions.mjs';
const key = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).apiKeys.google;
const KEEP = 'Keep the exact drawing style of the image for the whole clip: graphic novel ink illustration, heavy black lines, flat limited colours, halftone texture. Not photoreal, not 3D. No text, no captions, no logos. No speech, no voices, no music: only the sounds of the scene itself (wind, engines, footfalls, gunfire, fire). Guns fire short bright tracer rounds and shells, never beams or lasers.';
const SHOT = {
  home: { from: 'home', aspect: '9:16', secs: 8, prompt: 'Bring this illustration to life with small movement only. The camera pushes in very slowly. Dust and smoke drift across the ground from left to right. The mechs stand almost still: a slight shift of weight, small lights glowing. Far away the swarm of creatures moves slowly on the horizon.' },
  mars_open: { secs: 10, prompt: 'A landing in force. The battalion marches forward in step, away from the drop ships, rank after rank of heavy walkers, dust rolling from their feet; the tracked guns grind forward behind them; the small fast walkers run out on the wings. Overhead more drop ships fall through the sky on trails of fire and one roars low over the camera. The camera rises slowly and moves forward over the marching ranks toward the distant nest.' },
  mars_close: { secs: 10, prompt: 'A battle at full pitch. The walkers push forward firing their rifles, tracer rounds streaking into the tide of creatures, which charge and fall; the two long guns fire with heavy recoil and their shells burst high on the nest. Then the nest\'s glowing chambers flare and go dark one after another, ribs crack and fall, black smoke rolls up, and the creatures falter. The camera tracks sideways along the firing line.' },
  venus_open: { secs: 8, prompt: 'An attack from the air. The winged creatures dive fast out of the amber cloud toward the ground; the flak walker turns its turret and fires all four barrels upward in hammering bursts, tracer rounds climbing, shells bursting in dark puffs among the flyers; one flyer is hit and tumbles down trailing smoke. Dry-ice snow blows across the rock. The camera tilts up from the walker to the sky.' },
  garden: { secs: 9, prompt: 'Quiet. The tall dark fronds sway gently and their orange tips glow and dim. The ape-like creatures move slowly among the plants, tending them, never looking up. The war machines on the ridge stand watching, guns lowered, completely still. Very slow push in.' },
  venus_spared: { secs: 8, prompt: 'A whole column on the march, leaving. The war machines walk steadily toward and past the camera with heavy steps, dry-ice snow bursting from their feet, the tracked guns grinding along among them, the small walkers pacing on the flanks. Far behind them the nest and its garden go on glowing, untouched. The camera slowly sinks lower and lets the nearest machine stride past, close and huge.' },
  venus_burned: { secs: 8, prompt: 'Chaos and fire. The fronds burn and collapse, embers whirl, black smoke pours across the frame. The ape-like creatures scramble and flee toward the camera and past it; the shelled creatures stampede. Behind the flames the war machines advance in a rank, rifles hammering short bright tracer rounds, and the long gun fires, its shell bursting on the nest. Hand-held, shaking camera pulling back from the flames.' },
  ice_open: { secs: 8, prompt: 'The three scout machines walk carefully forward across the narrow ice bridge, lamp beams sweeping across the black crevasse. Far ahead one window glows. The great banded planet hangs still. Almost everything else is dark. Slow following camera.' },
  mirror: { secs: 9, prompt: 'A stand-off that breaks. For a moment nothing moves but ice dust in the wind. Then the far line, the machines with bone-coloured growths and thin orange seams, raise their guns and open fire: tracer rounds streak across the ice both ways, both lines firing, shields flaring, ice bursting where rounds strike; one machine in the near line staggers and falls; the near line starts to advance, firing. The camera pushes forward low between the two lines.' },
  core: { secs: 10, prompt: 'The great glowing orange core pulses slowly, brighter and dimmer, like breathing; light ripples along the bone ribs of the chamber. The lone war machine stands before it and slowly lowers its rifle a little. Very slow push in toward the core.' },
  end_core: { secs: 9, prompt: 'The end of it. The last glowing chambers at the top of the great nest flicker and go dark one by one; far across the ice the two distant nests go dark too. A slow wind carries smoke away. The battalion stands in its ranks, lamps small in the dark, not moving. The camera pulls back and rises slowly until the machines are tiny on the ice under the huge banded planet.' },
  end_hold: { secs: 13, prompt: 'The nest opens wider, splitting like a seed, and the column of white-gold light swells and climbs into the black sky; motes of light drift up in it; a wave of light rolls outward across the ice and washes over the firing line. The machines hold position; one by one they lower their guns. The camera stays level and almost still, behind the line, pushing in very slowly toward the nest; it never tilts up and never leaves the ground. The single banded planet stays exactly where it is in the sky for the whole clip; no other planet or moon ever appears.' },
};
export const FILMS = Object.fromEntries(Object.entries(SHOT).map(([id, f]) => [id, { from: (SAY.find(q => q.id === id) || f).from, aspect: f.aspect || '16:9', secs: f.secs, prompt: `${f.prompt} ${KEEP}` }]));
// The spoken lines: Google's voice maker, one voice for the Commander and one for the overseers, joined with short gaps, then packed small by macOS.
const VOICES = { c: 'Algenib', o: 'Kore' };      // Ben's pick 2026-12-14: Algenib, grim; urgent where the scene is
// The voice maker speaks its direction aloud but does act on it. So the Commander is recorded as  Direction: "words",  Gemini says when the real words start, and the cut goes in the quietest quarter second just before. The overseers get the words only (flat on purpose).
const WAYS = { urgent: 'Say this fast and urgent, voice tight and strained, a field commander reporting under fire', grim: 'Say this low, hard and grim, with gravel in the voice, like bad news over a radio' };
const URGENT = ['mars_open', 'venus_open', 'mirror'];      // every other film is grim
const wavOf = (rate, pcm) => { const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40); return Buffer.concat([head, pcm]); };
async function ask(a, question) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: wavOf(a.rate, a.pcm).toString('base64') } }, { text: question }] }] }) });
  const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 400));
  return j.candidates[0].content.parts.map(p => p.text || '').join('').trim();
}
const words = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean).join(' ');
async function record(voiceName, text) {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } } }) });
  const j = await r.json();
  if (r.status === 429 && /spending cap/.test(JSON.stringify(j))) throw new Error('Google refused: monthly spending cap');
  if (r.status === 429) { await new Promise(q => setTimeout(q, 30000)); return record(voiceName, text); }      // ten voice requests a minute
  if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 400));
  await new Promise(q => setTimeout(q, 6500));
  const wav = Buffer.from(j.candidates[0].content.parts.find(q => q.inlineData).inlineData.data, 'base64');
  const at = wav.indexOf('data'); return { rate: wav.readUInt32LE(24), pcm: wav.subarray(at + 8) };
}
async function speak(who, text, way) {
  if (who !== 'c') return record(VOICES[who], text);
  const first = text.split(/\s+/).slice(0, 3).join(' ').replace(/[.,]+$/, '');
  for (let go = 1; go <= 4; go++) {
    const a = await record(VOICES.c, `${WAYS[way]}: "${text}"`), n = a.pcm.length / 2, rate = a.rate;
    const t = parseFloat(await ask(a, `Give the exact time in seconds (one decimal) at which the words "${first}" begin, the last time they are said. Answer with the number only.`));
    if (!(t >= 0)) { console.log('  no start time, again'); continue; }
    const win = Math.round(rate * 0.25), lo = Math.max(0, Math.round((t - 2.5) * rate)), hi = Math.min(n - win, Math.round((t + 0.3) * rate));
    let best = lo, bestE = Infinity;
    for (let i = lo; i < hi; i += 240) { let e = 0; for (let k = 0; k < win; k += 8) e += Math.abs(a.pcm.readInt16LE((i + k) * 2)); if (e <= bestE) { bestE = e; best = i; } }
    const cut = { rate, pcm: a.pcm.subarray((best + Math.round(win * 0.6)) * 2) };
    const heard = words(await ask(cut, 'Write down exactly the words spoken in this recording, nothing else.'));
    const h = heard.split(' '), w = words(text).split(' ');      // listening writes "80" for "eighty", so compare the ends and the length, not every word
    if (h.slice(0, 2).join(' ') === w.slice(0, 2).join(' ') && h.slice(-3).join(' ') === w.slice(-3).join(' ') && Math.abs(h.length - w.length) <= 1) return cut;
    console.log(`  take ${go} heard as: ${heard.slice(0, 160)}`);
  }
  throw new Error('no clean take of: ' + text);
}
if (process.argv[2] === 'voice') {
  const only = process.argv.slice(3);
  for (const f of SAY.filter(q => !only.length || only.includes(q.id))) {
    const parts = []; let rate = 24000;
    const way = URGENT.includes(f.id) ? 'urgent' : 'grim';
    for (const [who, text] of f.say) { const a = await speak(who, text, way); rate = a.rate; parts.push(a.pcm, Buffer.alloc(Math.round(rate * 0.7) * 2)); }
    parts[parts.length - 1] = Buffer.alloc(Math.round(rate * 0.15) * 2);      // no dead air at either end: the game slows the film so that film and voice end together
    const pcm = Buffer.concat([Buffer.alloc(Math.round(rate * 0.25) * 2), ...parts]);
    const tmp = `/private/tmp/claude-501/s/175801287929/scratchpad/${f.id}.wav`, out = new URL(`../public/film/${f.id}.m4a`, import.meta.url).pathname;
    writeFileSync(tmp, wavOf(rate, pcm));
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', tmp, decodeURIComponent(out)]);
    console.log(f.id, way, 'voice', (pcm.length / 2 / rate).toFixed(1), 's');
  }
  process.exit(0);
}
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FILMS);
mkdirSync(new URL('../public/film/', import.meta.url), { recursive: true });
for (const n of names) {
  const f = FILMS[n]; if (!f) { console.log(n, 'unknown'); continue; }
  const body = { model: process.env.MODEL || 'gemini-omni-1.2-flash',
    input: [{ type: 'image', data: readFileSync(new URL(`../public/img/${f.from}.jpg`, import.meta.url)).toString('base64'), mime_type: 'image/jpeg' }, { type: 'text', text: f.prompt }],
    response_format: { type: 'video', duration: `${process.env.SECS || f.secs}s`, aspect_ratio: f.aspect, resolution: process.env.RES || '720p' } };
  const t0 = Date.now();
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) { console.log(n, 'failed', r.status, JSON.stringify(j.error || j).slice(0, 600)); continue; }
  const v = (j.steps || []).flatMap(s => s.content || []).find(c => c.type === 'video');
  if (!v) { console.log(n, 'no video in answer', JSON.stringify(j).slice(0, 600)); continue; }
  let bytes;
  if (v.data) bytes = Buffer.from(v.data, 'base64');
  else { const d = await fetch(v.uri, { headers: { 'x-goog-api-key': key } }); bytes = Buffer.from(await d.arrayBuffer()); }
  writeFileSync(new URL(`../public/film/${n}.mp4`, import.meta.url), bytes);
  console.log(n, 'saved', (bytes.length / 1e6).toFixed(1), 'MB', ((Date.now() - t0) / 1000).toFixed(0), 's', JSON.stringify(j.usage || {}).slice(0, 300));
}
