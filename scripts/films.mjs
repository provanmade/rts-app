// Makes the short films with Google's Gemini Omni (image to video): each film starts from one of our stills, so it keeps the ink style.
// Run: node scripts/films.mjs [name ...]      SECS=8 RES=720p to override.   Key: config.json apiKeys.google (never printed).
// Cost (Google's price list, Dec 2026): about $0.07 a second at 720p. Films are saved to public/film/NAME.mp4.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const key = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).apiKeys.google;
const KEEP = 'Keep the exact drawing style of the image for the whole clip: graphic novel ink illustration, heavy black lines, flat limited colours, halftone texture. Not photoreal, not 3D. No text, no captions, no logos. No speech, no music: only low wind and distant machine sounds.';
export const FILMS = {
  home: { from: 'home', aspect: '9:16', secs: 8, prompt: `Bring this illustration to life with small movement only. The camera pushes in very slowly. Dust and smoke drift across the ground from left to right. The mechs stand almost still: a slight shift of weight, small lights glowing. Far away the swarm of creatures moves slowly on the horizon. ${KEEP}` },
};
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
