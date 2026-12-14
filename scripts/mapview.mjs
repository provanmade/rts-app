// Prints a map's ground as text, 4 units to a character: . low  # high  = ramp  ~ chasm  x cliff
// Letters are stations (B landing site, p extractor, f foundry, l lab), N the nest.
// Run: node scripts/mapview.mjs [map]
import { MAPS, createGame, groundOf, inRift, walkDistance } from '../public/game/sim.mjs';
import { generateMap, mapFault, generateSkirmish, skirmishFault } from '../public/game/mapgen.mjs';
// A generated map: node scripts/mapview.mjs random:<size>:<planet> <seed>
const name = process.argv[2] || 'mesa', rand = name.startsWith('random');
// A skirmish map: node scripts/mapview.mjs skirmish:<size>:<planet>:<sides, e.g. mfm> <seed>
const sk = name.startsWith('skirmish');
const made = sk ? generateSkirmish(Number(process.argv[3]) || 1, { size: name.split(':')[1], planet: name.split(':')[2], sides: [...(name.split(':')[3] || 'mf')].map(c => (c === 'f' ? 'feral' : 'mech')) }) : rand ? generateMap(Number(process.argv[3]) || 1, { size: name.split(':')[1], planet: name.split(':')[2] }) : null;
const s = createGame({ seed: 1, map: made || name }), g = groundOf(s);
const rows = [];
for (let y = 2; y < s.map.h; y += 4) {
  let row = '';
  for (let x = 2; x < s.map.w; x += 4) {
    let ch = '.';
    if (g) { const c = Math.floor(y) * g.w + Math.floor(x); ch = g.wall[c] ? (g.lev[c] === 3 ? '~' : 'x') : '.#=~'[g.lev[c]]; }
    else if (inRift(s, { x, y })) ch = '~';
    for (const p of s.posts) if (Math.abs(p.x - x) <= 2 && Math.abs(p.y - y) <= 2) ch = { base: 'B', pump: 'p', foundry: 'f', lab: 'l', skyport: 's' }[p.kind];
    for (const u of s.units) if (u.type === 'nest' && Math.abs(u.x - x) <= 2 && Math.abs(u.y - y) <= 2) ch = 'N';
    row += ch;
  }
  rows.push(row);
}
console.log(rows.join('\n'));
if (sk) { console.log(`${made.name}, ${made.w} x ${made.h}, candidate ${made.tries}, fault: ${skirmishFault(made) || 'none'}`); process.exit(0); }
const base = s.posts.find(p => p.kind === 'base');
for (const p of s.posts) console.log(p.kind.padEnd(8), 'walk from landing site', Math.round(walkDistance(s, base, p)), ' clear of walls:', !inRift(s, p, 12));
console.log(made ? `${made.name} (${made.size}, ${made.planet}), candidate ${made.tries}, fault: ${mapFault(made) || 'none'}` : MAPS[name].name);
