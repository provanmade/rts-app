// The campaign: fourteen missions as data, and the one function that turns a mission into a game.
// A mission is a generated map frozen by its seed, then adjusted: who starts with what, which ferals are there,
// what may be built, and how it is won. Pure data and pure functions: the screen, the tests and the measuring
// script all read the same list. Texts are short on purpose (a still picture and a few lines between missions).
import { generateMap, generateSkirmish } from './mapgen.mjs';
import { POST_RADIUS } from './sim.mjs';

export const WORLDS = [
  { key: 'mars', name: 'Mars', tag: 'It is ours',
    open: 'Eighty years ago we seeded Mars with machines of flesh to make it liveable. They did the work. Then they stopped answering. We are going back for it.',
    close: 'The nest is ash. Across the planet the mesh keeps working as if nothing happened. Then, for the first time, something answers: "Contamination at site four. Clearing."' },
  { key: 'venus', name: 'Venus', tag: 'It is not a machine',
    open: 'Venus was the hard one: a sky to be scrubbed. What the ferals built there flies. Command still calls it a malfunction. The crews have stopped using that word.',
    close: { spared: 'You left it standing, and it let you leave. Behind your line the garden goes on growing.', burned: 'It did not fight until you made it. The garden burned for two days.' } },
  { key: 'ice', name: 'Ganymede', tag: 'Whose world',
    open: 'The ice moon was seeded first and left alone longest. Nothing here is drifting any more. It scouts. It holds ground. It waits.',
    close: { core: 'The overseer is gone. Three worlds are quiet. Nobody on the ships is sure what was won.', hold: 'It finished. Whatever it was building is in the ice now, and it has stopped fighting. So have you.' } },
];

// goal: { posts: stations other than the landing site held at once, kind: one of them must be this kind, secs: for this long in total }
// steps: a guided mission: goals done in order, each with the words shown (`say`) and which hints to give (`tip`: take / build / hold / look / march / refit).
//   A step with `lesson` is passed by doing the thing itself (the screen reports it): look = scroll and zoom the map, march = give a march order, refit = repair at a station.
// strip: 'one' = a single pack on the nearest station and nothing else; 'two' = that plus a pack and spitters on the next station; 'nonest' = garrisons only, no nest
// army: what you land with (default: 2 line, 2 siege, 2 flankers).   allow: what may be built (default: everything).
export const MISSIONS = [
  { id: 'm0', world: 0, name: 'Touchdown', map: { seed: 4107, size: 'small', planet: 'mars' }, strip: 'two', army: ['line', 'line'], allow: [], timeCap: 900,
    steps: [
      { lesson: 'look', tip: 'look', say: 'Look around. The map is much bigger than the screen.' },
      { posts: 1, tip: 'take', say: 'Take the nearest extractor.' },
      { posts: 1, units: 3, allow: ['flanker', 'line'], tip: 'build', say: 'Build a third battalion at your landing site.' },
      { posts: 1, lesson: 'march', tip: 'march', say: 'Give a march order: walk without stopping to fight.' },
      { posts: 2, tip: 'take', say: 'Take a second station with everything you have.' },
    ],
    aim: 'Look around, take an extractor, build a battalion, learn to march, then take a second station.',
    brief: 'First boots on the ground. You will be walked through it: look around, move, take a station, build, and take another. A pack of grazers sits on the nearest extractor, and something heavier on the one beyond.',
    won: 'Two stations pumping for us. The supply line is open.' },
  { id: 'm1', world: 0, name: 'First water', map: { seed: 5221, size: 'small', planet: 'mars' }, strip: 'nonest', army: ['line', 'line', 'flanker'], allow: ['flanker', 'line'], timeCap: 1200,
    steps: [
      { posts: 2, tip: 'take', say: 'Take two stations.' },
      { posts: 1, lesson: 'refit', tip: 'refit', say: 'Repair your battalions at a station you hold.' },
      { posts: 2, units: 5, tip: 'build', say: 'Build your force up to five battalions.' },
      { posts: 3, secs: 20, tip: 'hold', say: 'Hold three stations at the same time.' },
    ],
    aim: 'Take two stations, repair, build up to five battalions, then hold three stations together.',
    brief: 'Stations pay supplies, and supplies build battalions at your landing site. The ferals are camped on every station out here. There is no nest in this sector: take ground, grow the force, then hold three stations together.',
    won: 'Three stations in our hands. The landing ground is secure.' },
  { id: 'm2', world: 0, name: 'The gate', map: { seed: 6093, size: 'small', planet: 'mars' }, cap: 70, allow: ['flanker', 'line', 'siege'],
    aim: 'Destroy the nest.',
    brief: 'A small nest, and it breeds. Siege mechs outrange everything it has, but they must stop and set up to fire and cannot hit what is close: keep line mechs in front of them. High ground can only be reached by a ramp.',
    won: 'The first nest is down. It was a small one.' },
  { id: 'm3', world: 0, name: 'Raid season', map: { seed: 7310, size: 'medium', planet: 'mars' }, cap: 105,
    goal: { posts: 1, kind: 'foundry', secs: 180 }, timeCap: 1080,
    aim: 'Hold the foundry for three minutes in all. Do not lose your landing site.',
    brief: 'They have learned where we land. Raids will come for the landing site while you push for the foundry. Quarters and guns can be built on any station you hold, and a damaged battalion can refit at one.',
    won: 'The foundry is ours and the landing site still stands.' },
  { id: 'm4', world: 0, name: 'The Mars nest', map: { seed: 8842, size: 'medium', planet: 'mars' }, cap: 113,
    aim: 'Destroy the nest.',
    brief: 'The main nest. Every station you take slows its breeding; the lab makes every battalion better. Take what you need, then go and end it.',
    won: 'The Mars nest is destroyed.' },

  { id: 'm5', world: 1, name: 'Thin air', map: { seed: 9127, size: 'medium', planet: 'mars' }, cap: 112,
    goal: { posts: 1, kind: 'foundry', secs: 300 }, timeCap: 1080,
    aim: 'Hold the foundry for five minutes in all.',
    brief: 'They fly here. Harriers land to bite; drakes stay up and spit. Only line mechs and sentinels can shoot upward, and only the foundry builds sentinels. Take it and keep it.',
    won: 'The foundry held. The sky is not theirs alone.' },
  { id: 'm6', world: 1, name: 'Skyport', map: { seed: 10391, size: 'medium', planet: 'mars' }, cap: 112,
    aim: 'Destroy the nest. The skyport builds skiffs and strikers.',
    brief: 'There is an old skyport on the dome. Take it and we fly too: skiffs fire on the move, strikers bomb whatever you tap and come home to rearm. The nest is well dug in. Bomb it.',
    won: 'The nest burned from above.' },
  { id: 'm7', world: 1, name: 'The long haul', map: { seed: 11548, size: 'large', planet: 'mars' }, cap: 125,
    aim: 'Destroy the nest.',
    brief: 'A long road and a patient enemy. Climbers walk straight over cliffs and chasms, so high ground will not keep them out. Hold what you take on the way.',
    won: 'A long way to come for one nest.' },
  { id: 'm8', world: 1, name: 'Two fronts', skirmish: ['feral', 'feral'], edge: 0.8, map: { seed: 12077, size: 'medium', planet: 'mars' },
    aim: 'Destroy both nests.',
    brief: 'Two nests, one either side of us, on ground nobody has mapped. They do not help each other. They do not need to.',
    won: 'Both nests are gone.' },
  { id: 'm9', world: 1, name: 'The garden', map: { seed: 13303, size: 'medium', planet: 'mars' }, passive: true,
    goal: { posts: 5, secs: 30 }, choice: true,
    aim: 'Hold five stations, or destroy the nest. It will not strike first.',
    brief: 'This nest is tending something. It has not sent a single wave. Command wants it gone. Your orders say "secure the sector", and five stations would do that. What happens to the nest is up to you.',
    won: 'The sector is secure.' },

  { id: 'm10', world: 2, name: 'Black ice', map: { seed: 14419, size: 'large', planet: 'ice' }, cap: 120,
    goal: { posts: 1, kind: 'lab', secs: 20 }, timeCap: 1080,
    aim: 'Find the lab and hold it.',
    brief: 'No maps. No light. Somewhere out on the ice is a lab that still has power. Find it before they find you.',
    won: 'The lab is ours. Now we can see what they have become.' },
  { id: 'm11', world: 2, name: 'Mirror', skirmish: ['mech'], edge: 1.1, map: { seed: 15733, size: 'medium', planet: 'ice' },
    aim: 'Destroy their landing site.',
    brief: 'A battalion group went quiet out here a year ago. They are not lost. They are dug in, they have our machines, and they are not on our side any more.',
    won: 'Their landing site is destroyed. Nobody came out.' },
  { id: 'm12', world: 2, name: 'The overseer', map: { seed: 16981, size: 'large', planet: 'ice' }, cap: 125,
    aim: 'Destroy the nest.',
    brief: 'The largest nest in the system, and everything it has ever bred. This is what the fleet came for.',
    won: 'The great nest is broken. Under it, something is still working.' },
  { id: 'm13', world: 2, name: 'Last order', map: { seed: 17209, size: 'large', planet: 'ice' }, cap: 136,
    goal: { posts: 5, secs: 480 }, choice: true,
    aim: 'Destroy the core nest, or hold five stations for eight minutes in all while it finishes.',
    brief: 'The overseer speaks, once: "Nearly complete. You may watch." Command orders the core destroyed. You could also simply hold the line around it, and see.',
    won: 'It is over.' },
];

// The films: a short clip made from a still, with the Commander's log spoken over it (and, three times, an overseer).
// `before` / `after`: the mission it plays at. `when`: only for that way of winning (see progress.garden / progress.ending).
// `say`: who speaks and what; shown as text under the film and recorded by `node scripts/films.mjs voice`.
export const FILMS = [
  { id: 'mars_open', before: 'm0', from: 'fdrop', say: [['c', 'Commander\'s log. Eighty years ago we sent living machines to make Mars fit for us. They did the work. Then they stopped answering. Today we go down and take it back.']] },
  { id: 'mars_close', after: 'm4', from: 'm4', say: [['c', 'The Mars nest is ash. I expected the rest to stop. They did not even slow down. And tonight, for the first time, something spoke. Not to us.'], ['o', 'Contamination at site four. Clearing.']] },
  { id: 'venus_open', before: 'm5', from: 'm5', say: [['c', 'Venus. They were sent here to scrub the sky, so here they fly. Command still calls it a malfunction. My crews have stopped using that word.']] },
  { id: 'garden', before: 'm9', from: 'm9', say: [['c', 'This nest has not sent one wave. It is growing something. Nobody ordered a garden. My orders say secure the sector. They do not say how.']] },
  { id: 'venus_spared', after: 'm9', when: 'spared', from: 'fspared', say: [['c', 'We took the stations and left it standing. It let us leave. I have written that down three ways and it reads like a mistake every time. It was not a mistake.']] },
  { id: 'venus_burned', after: 'm9', when: 'burned', from: 'fburned', say: [['c', 'It did not fight until we made it. The garden burned for two days. The sector is secure. That is what the report says.']] },
  { id: 'ice_open', before: 'm10', from: 'm10', say: [['c', 'Ganymede. Seeded first, left alone the longest. Nothing here is drifting. It scouts. It holds ground. It waits for us to move first.']] },
  { id: 'mirror', before: 'm11', from: 'm11', say: [['c', 'Third battalion went quiet out here a year ago. We found them. Our machines, our markings. They raised their guns before we did.']] },
  { id: 'core', before: 'm13', from: 'm13', say: [['c', 'Under the great nest, something is still working. It spoke to us. Once.'], ['o', 'Nearly complete. You may watch.'], ['c', 'Command says destroy it. I could also hold the line, and see.']] },
  { id: 'end_core', after: 'm13', when: 'core', from: 'fendcore', say: [['c', 'The light went out a little at a time. Three worlds, quiet. We have them back. I keep saying it. We have them back.']] },
  { id: 'end_hold', after: 'm13', when: 'hold', from: 'fendhold', say: [['c', 'We held, and it finished. Whatever it made is not for us, and not against us. For the first time in eighty years, we are the ones who do not know what comes next.']] },
];

const SLOTS = [[-16, -24], [16, -24], [-12, -10], [12, -10], [-38, -16], [38, -16], [0, -40], [-30, -36], [30, -36]];

// Everything needed to start a mission: the map and the options for createGame, plus how its ferals think.
export function missionGame(m) {
  if (m.skirmish) {
    const map = generateSkirmish(m.map.seed, { sides: ['mech', ...m.skirmish], size: m.map.size, planet: m.map.planet });
    return { map, skirmish: true, options: { explore: true, edge: [1, ...m.skirmish.map(() => m.edge || 1)], mission: { goal: m.goal || null, allow: m.allow || null } } };
  }
  const map = generateMap(m.map.seed, m.map);
  const home = map.posts[0];
  if (m.army) map.mechs = m.army.map((type, i) => ({ type, x: home.x + SLOTS[i][0], y: home.y + SLOTS[i][1] }));
  const atPost = c => map.posts.find(p => p.kind !== 'base' && Math.hypot(c.x - p.x, c.y - p.y) < POST_RADIUS + 14);
  if (m.strip === 'nonest') map.creatures = map.creatures.filter(c => c.type !== 'nest' && atPost(c));
  if (m.strip === 'one') {
    const near = map.posts.filter(p => p.kind !== 'base').sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
    map.creatures = [{ type: 'grazer', x: near.x, y: near.y }];
  }
  if (m.strip === 'two') {      // the training ground: a pack on the nearest station, a pack with spitters behind it on the next
    const near = map.posts.filter(p => p.kind !== 'base').sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
    map.creatures = [{ type: 'grazer', x: near[0].x, y: near[0].y }, { type: 'grazer', x: near[1].x - 6, y: near[1].y }, { type: 'tender', x: near[1].x + 6, y: near[1].y - 6 }];
  }
  if (m.cap) map.spawnCap = m.cap;
  if (m.timeCap) map.timeCap = m.timeCap;
  return { map, skirmish: false, passive: !!m.passive, options: { explore: true, mission: { goal: m.goal || null, goals: m.steps || null, allow: m.allow || null } } };
}
