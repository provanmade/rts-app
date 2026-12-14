// Makes the short films with Google's Gemini Omni (image to video): each film starts from one of our stills, so it keeps the ink style.
// Run: node scripts/films.mjs [name ...]      SECS=8 RES=720p to override.     node scripts/films.mjs voice [name ...] records the spoken lines (public/film/NAME.m4a).   Key: config.json apiKeys.google (never printed).
// Cost (Google's price list, Dec 2026): about $0.07 a second at 720p. Films are saved to public/film/NAME.mp4.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { FILMS as SAY } from '../public/game/missions.mjs';
const key = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).apiKeys.google;
const KEEP = 'Keep the exact drawing style of the image for the whole clip: graphic novel ink illustration, heavy black lines, flat limited colours, halftone texture. Not photoreal, not 3D. No text, no captions, no logos. No speech, no voices, no music: only quiet wind and low distant sounds.';
const SHOT = {
  home: { from: 'home', aspect: '9:16', secs: 8, prompt: 'Bring this illustration to life with small movement only. The camera pushes in very slowly. Dust and smoke drift across the ground from left to right. The mechs stand almost still: a slight shift of weight, small lights glowing. Far away the swarm of creatures moves slowly on the horizon.' },
  mars_open: { secs: 10, prompt: 'The two war machines walk slowly forward down the ramp and out onto the red dust, away from the camera, heavy steps, dust rising at their feet. The small creatures on the distant station stir. Slow, steady camera following behind.' },
  mars_close: { secs: 10, prompt: 'The great nest is burning: its glowing chambers flare and go dark one after another, ribs crack and fall, thick black smoke rolls up. The war machines stop firing and stand still. The creatures at their feet thin out and lie still. Slow pull back.' },
  venus_open: { secs: 8, prompt: 'Thick amber cloud rolls slowly across the sky and over the leaning tower. Dry-ice snow blows low across the black rock. Far off, winged shapes circle in the haze. Very slow push in.' },
  garden: { secs: 9, prompt: 'Quiet. The tall dark fronds sway gently and their orange tips glow and dim. The ape-like creatures move slowly among the plants, tending them, never looking up. The war machines on the ridge stand watching, guns lowered, completely still. Very slow push in.' },
  venus_spared: { secs: 8, prompt: 'The war machines on the ridge turn slowly and walk away out of the frame toward the camera side. Behind them the nest and its garden go on glowing softly, fronds swaying, creatures tending. Calm. Slow pull back.' },
  venus_burned: { secs: 8, prompt: 'Fire spreads through the garden: the tall fronds catch one after another and burn bright, embers rise into the amber sky, the nest glows hotter and cracks. The creatures run. The war machines on the ridge stand and fire. Slow push in.' },
  ice_open: { secs: 8, prompt: 'The three scout machines walk carefully forward across the narrow ice bridge, lamp beams sweeping across the black crevasse. Far ahead one window glows. The great banded planet hangs still. Almost everything else is dark. Slow following camera.' },
  mirror: { secs: 8, prompt: 'Two lines of the same war machines face each other across the ice. Nothing moves. Then the far line, the ones with bone-coloured growths and thin orange seams, slowly raise their guns and take one step forward. Wind blows ice dust between them. Slow push in.' },
  core: { secs: 10, prompt: 'The great glowing orange core pulses slowly, brighter and dimmer, like breathing; light ripples along the bone ribs of the chamber. The lone war machine stands before it and slowly lowers its rifle a little. Very slow push in toward the core.' },
  end_core: { secs: 9, prompt: 'The glowing orange core flickers and dims. The light dies along the bone ribs one after another, from the outside in, until the chamber is almost black and only the small lights of the lone war machine remain. Still camera.' },
  end_hold: { secs: 9, prompt: 'The glowing orange core slowly opens like a seed splitting; warm white-gold light pours out and fills the whole chamber, washing over the lone war machine, which lowers its rifle completely and stands still. Slow pull back.' },
};
export const FILMS = Object.fromEntries(Object.entries(SHOT).map(([id, f]) => [id, { from: (SAY.find(q => q.id === id) || f).from, aspect: f.aspect || '16:9', secs: f.secs, prompt: `${f.prompt} ${KEEP}` }]));
// The spoken lines: Google's voice maker, one voice for the Commander and one for the overseers, joined with short gaps, then packed small by macOS.
const VOICES = { c: 'Charon', o: 'Kore' };      // the voice maker reads any acting direction aloud, so it gets the words only
async function speak(who, text) {
  const voiceName = VOICES[who];
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent', { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } } }) });
  const j = await r.json();
  if (r.status === 429) { await new Promise(q => setTimeout(q, 30000)); return speak(who, text); }      // ten voice requests a minute
  if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 400));
  await new Promise(q => setTimeout(q, 6500));
  const wav = Buffer.from(j.candidates[0].content.parts.find(q => q.inlineData).inlineData.data, 'base64');
  const at = wav.indexOf('data'); return { rate: wav.readUInt32LE(24), pcm: wav.subarray(at + 8) };
}
if (process.argv[2] === 'voice') {
  const only = process.argv.slice(3);
  for (const f of SAY.filter(q => !only.length || only.includes(q.id))) {
    const parts = []; let rate = 24000;
    for (const [who, text] of f.say) { const a = await speak(who, text); rate = a.rate; parts.push(a.pcm, Buffer.alloc(Math.round(rate * 0.7) * 2)); }
    const pcm = Buffer.concat([Buffer.alloc(Math.round(rate * 0.6) * 2), ...parts]), head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
    const tmp = `/private/tmp/claude-501/s/175801287929/scratchpad/${f.id}.wav`, out = new URL(`../public/film/${f.id}.m4a`, import.meta.url).pathname;
    writeFileSync(tmp, Buffer.concat([head, pcm]));
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', tmp, decodeURIComponent(out)]);
    console.log(f.id, 'voice', (pcm.length / 2 / rate).toFixed(1), 's');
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
