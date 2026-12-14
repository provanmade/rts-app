// Makes the menu pictures with OpenAI's image model and saves them in public/img/.
// Run: node scripts/pictures.mjs [name ...]      (no names = all). Needs apiKeys.openai in config.json. Each run costs money.
import { readFileSync, writeFileSync } from 'node:fs';
const key = JSON.parse(readFileSync(new URL('../config.json', import.meta.url))).apiKeys.openai;
const MODEL = process.env.MODEL || 'gpt-image-2.6-sunburst', QUALITY = process.env.QUALITY || 'high';
// The house style Ben chose (option B, 2026-12-14).
const STYLE = 'Style: graphic novel illustration, heavy black ink lines and solid black shadows, limited palette of rust, bone white and steel blue, rough halftone and dry-brush texture. Gritty and serious, not cartoony. Original designs. No text, no letters, no numbers, no logos, no border.';
const MECHS = 'The human war machines are worn painted steel with chipped diagonal blue stripes: "line mechs" are heavy blocky two-legged walkers with a slab shield plate on the left arm and a rifle on the right; "siege mechs" are low tracked gun carriages with a turret, a very long barrel with a two-baffle muzzle brake and four splayed stabiliser legs; "flankers" are smaller, leaner, fast two-legged walkers.';
const FERALS = 'The creatures ("ferals") are bio-engineered animals with dark hide, bone-coloured shell and thin glowing orange seams, hardware grown into their bodies: "grazers" are waist-high armoured woodlouse-like runners with overlapping back plates and six jointed legs, in great numbers; "haulers" are huge slow ankylosaur-like beasts with a frill of chipped shell plates and horns; "tenders" are knuckle-walking ape-like creatures with a caged, glowing sac on the back.';
const NEST = 'The nest is a vast organic mound of bone-like ribs and spires with glowing orange chambers.';
const PICS = {
  home: { size: '1024x1536', prompt: `Tall portrait key art for a strategy game set on Mars. On a rocky ridge in the lower foreground, seen from behind and to the side, a battalion stands ready: three line mechs in front, two flankers, and one siege mech set up with its barrel raised. They face a vast rust plain. Far off the nest rises, and a swarm of grazers with a few haulers among them pours toward the ridge, kicking up dust. Low sun at the horizon, long hard shadows. The top third is mostly sky and the bottom fifth is dark rock, kept calm for a title. ${MECHS} ${FERALS} ${NEST}` },
  campaign: { size: '1536x1024', prompt: `Wide landscape illustration, Mars. On the right half: a squat armoured drop ship has landed on a pad of scorched ground, ramp down, and line mechs walk out past a siege mech; beyond them, across broken plateaus and a chasm, the nest stands on the horizon under a low sun with a dark tide of grazers gathering at its foot. The left third of the picture is dark, quiet rock in shadow with almost no detail. ${MECHS} ${FERALS} ${NEST}` },
  skirmish: { size: '1536x1024', prompt: `Wide landscape illustration, Mars at dusk. On the right half, two rival human forces face each other across a deep black chasm crossed by one narrow rock bridge: on the near side line mechs and a siege mech with chipped blue stripes; on the far side the same kinds of machines with chipped orange stripes, their guns levelled. Off to the far right, a pack of grazers watches from a ledge. Tense, about to break. The left third of the picture is dark, quiet rock in shadow with almost no detail. ${MECHS} ${FERALS}` },
  mars: { size: '1536x1024', prompt: `Wide landscape illustration of the surface of Mars with nobody in it: flat-topped rust plateaus with sheer cliffs and one broad ramp of scree leading up, a deep black chasm cutting across the plain, wind-rippled dust, scattered boulders, an old half-buried terraforming station with a rusted tower in the middle distance, small pale sun low in a rust sky. The lower third is darker and quieter.` },
  ice: { size: '1536x1024', prompt: `Wide landscape illustration of the surface of an ice moon of Jupiter with nobody in it: a plain of cracked blue-grey ice, a great black crevasse crossed by a natural ice bridge, tall ice pillars, a low ice dome with an old frost-covered terraforming station on top, and Jupiter huge and banded in a black sky, partly below the horizon. Palette shifted to steel blue, bone white and black, with rust only on the station. The lower third is darker and quieter.` },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PICS);
await Promise.all(names.map(async name => {
  const p = PICS[name];
  const r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt: `${p.prompt} ${STYLE}`, size: p.size, quality: QUALITY, output_format: 'jpeg', output_compression: 86, n: 1 }) });
  const d = await r.json();
  if (!r.ok) { console.log(name, 'FAILED', JSON.stringify(d.error || d).slice(0, 300)); return; }
  const out = process.env.OUT || 'public/img';
  writeFileSync(new URL(`../${out}/${name}.jpg`, import.meta.url), Buffer.from(d.data[0].b64_json, 'base64'));
  console.log(name, 'saved,', d.usage ? `${d.usage.output_tokens} output tokens` : '');
}));
