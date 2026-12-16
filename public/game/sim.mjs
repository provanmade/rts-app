import { sightGrid } from './vision.mjs';      // only for a side that is exploring (see discover); the two files import each other, neither uses the other while loading
// Battle simulation. Pure logic: no drawing, no input, no timers, no Math.random.
// Runs identically in the browser and in Node (tests, future server).
//
// Rules that keep the door open for multiplayer:
//  - fixed tick; the only way to change the battle is step(state, orders)
//  - every order carries the side that issued it; the computer opponent uses the same path
//  - sides are a list; nothing here knows which side is "the player"
//
// Two levels:
//  - a BATTALION ("unit") is what gets orders. It has an anchor position, a facing,
//    and for siege mechs a set-up state.
//  - its MODELS are the individual mechs. Each walks to its place in the formation,
//    steps around other mechs, picks its own target, and has its own shield and armour.
//    Where a mech stands decides what it can reach and which of them gets hit first.

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
export const MAP = { w: 100, h: 170 };
export const ORDER_COOLDOWN = 1.5;      // seconds a battalion needs between orders
export const SHIELD_DELAY = 5;          // seconds without damage before a mech's shield recharges
export const SHIELD_REGEN = 0.1;        // fraction of max shield per second
export const TIME_CAP = 8 * 60;         // seconds; stronger side wins if it gets this far
export const HIGH_GROUND_RANGE = 1.2;   // range multiplier when standing on a ridge
export const CHAIN_REACH = 1.6;         // after a kill, attackers go for the next enemy within this × their range
export const HIGH_GROUND_COVER = 0.8;   // direct damage taken on a ridge from below
export const ENGAGE = 0.8;              // battalions close to this × range before stopping to fire
export const STEP_OUT = 4;               // how far a mech will step out of formation to get a shot
export const HELP_RADIUS = 32;          // an idle battalion notices a friend under attack this close to it
export const HELP_LEASH = 30;           // and goes to help, but never after enemies further than this (plus its range) from where it was posted
export const HELP_MEMORY = 2;           // seconds a friend counts as "under attack" after its last hit
export const STRAGGLE = 4;              // a mech further than this from its place counts as left behind
export const STRAGGLE_PACE = 2.4;       // and may move up to this × battalion speed, finding its own way round walls
export const CATCH_UP = 1.4;            // mechs may move this × battalion speed to regain their place

export const SIEGE_DPS = 9;             // per siege mech, on the mech it aims at
export const NEST_HP = 5000;
export const HEAL_DELAY = 4;            // seconds without damage before a creature starts to heal
export const HEAL_RATE = 0.1;           // fraction of full health per second once it does
export const SPAWN_EVERY = 12;          // seconds between new packs from a nest
export const SPAWN_FIRST = 12;          // seconds before the first one
export const SPAWN_CAP = 80;            // a nest stops producing while its side has this many creatures alive
export const NEST_TIME_CAP = 12 * 60;   // an attack on a nest fails if the nest still stands after this long

// ---- the economy (only in battles that have stations; see createGame)
export const GAME_MAP = { w: 200, h: 320 };      // the size of the small map; tests build their own battles on it
export const START_SUPPLIES = 100;
export const HOME_HP = 1600;            // skirmish: a landing site's hull; never repaired; the side is out when it is destroyed
export const HOME_SHIELD = 400;         // ...and the shield over it, which recharges like a mech's after SHIELD_DELAY without a hit
export const HOME_GRACE = 45;           // a side whose landing site is in enemy hands this long has lost
export const RIFT_CELL = 4;             // route-finding works on squares this big
export const RIFT_CLEAR = 7;            // and keeps battalion centres this far from a rift's edge
export const POST_RADIUS = 12;          // stand inside this to capture a station
export const CAPTURE_TIME = 8;          // seconds alone on a station before it changes hands
export const SKIRMISH_SPAWN = 24;        // skirmish: seconds between a nest's packs when its side holds no station
export const SKIRMISH_FEED = 1.5;        // each station it holds takes this many seconds off
export const SKIRMISH_FASTEST = 12;       // but never quicker than this
export const SKIRMISH_ROOM = 6;         // and each station raises the number of ferals that side may have by this
export const FEED_STEP = 2.5;           // each station a nest's side has lost slows its production by this many seconds
export const BREED_EVERY = 4;            // a nest breeds one extra pack (harriers, drakes, climbers) with every so many ordinary ones, from the stations it holds
export const MAX_BATTALIONS = 8;
// Station works: two separate, slow purchases a side can make at any station it holds. Both are lost with the station.
//   quarters: room for more battalions (`room`; `homeRoom` at the landing site).
//   fort: guns on the station (`guns`; the landing site, which has guns already, gets `homeGuns` instead).
export const WORKS = {
  quarters: { name: 'Quarters', cost: 220, homeCost: 320, time: 30, room: 1, homeRoom: 2 },
  // Fortifications have strength of their own (`hp`): while any is left the station cannot be taken. Enemies on
  // the ground within FORT_REACH of the station wear it down at their usual damage; left alone it mends.
  fort: { name: 'Fortify', cost: 260, homeCost: 260, time: 30, guns: { range: 26, dps: 40 }, homeGuns: { range: 32, dps: 70 }, hp: 800, homeHp: 1200 },
};
export const FORT_REACH = 18;            // enemies this close to a fortified station are breaking its fortifications
export const FORT_MEND = 0.03;           // share of full strength a fortification regains each second with no enemy at it
export const SIEGE_QUIET = 5;            // seconds with nothing in reach before siege mechs on an advance pack up and carry on
export const BUILD_TIME = 12;           // seconds to build a battalion
export const REFIT_RADIUS = 16;         // a battalion this close to any station its side holds can be refitted
export const REFIT_QUIET = 4;           // seconds without being hit before a refit is allowed
export const REFIT_PRICE = 0.6;         // refitting costs this share of a new battalion, in proportion to what is missing
export const RESEARCH_TIME = 20;       // seconds a research takes; one at a time, and only while a lab is held
export const LOOSE = 1.15;             // mechs stand this much further apart than their drawn-up places
export const WANDER = 0.5;             // each mech drifts this far around its place when standing
export const WANDER_MARCH = 1.3;       // and this far on the march
export const WANDER_PERIOD = 3.5;      // seconds for one slow drift
export const STAGGER = 0.5;            // seconds: mechs of a battalion start walking, and finish setting up or packing, up to this far apart
export const COST = { line: 180, siege: 240, flanker: 140, sentinel: 160, skiff: 170, striker: 260 };
// What each kind of station gives the side that holds it. `income` is supplies per second.
export const POST_KINDS = {
  // The landing site defends itself while its first owner holds it: `guns` hit the nearest enemy in range.
  // `builds`: the battalions it can build. `pad`: strikers rearm here. `breeds`: what the creatures' nest adds to its
  // production while the creatures hold it (only on maps that have a skyport).
  base: { name: 'Landing site', income: 1.5, builds: ['flanker', 'line', 'siege'], pad: true, capture: 12, guns: { range: 26, dps: 40 } },
  pump: { name: 'Extractor', income: 2 },
  foundry: { name: 'Foundry', income: 0.5, builds: ['flanker', 'line', 'siege', 'sentinel'], breeds: ['climber'] },
  skyport: { name: 'Skyport', income: 0.5, builds: ['skiff', 'striker'], pad: true, breeds: ['harrier', 'drake'] },
  lab: { name: 'Lab', income: 0.5, research: true },
};
// Research: each level costs the next entry in `costs` and adds `per` to the multiplier.
export const TECH = {
  weapons: { name: 'Weapons', costs: [150, 250], per: 0.15, what: 'damage' },
  shields: { name: 'Shields', costs: [150, 250], per: 0.3, what: 'shield strength' },
  engines: { name: 'Engines', costs: [120, 200], per: 0.15, what: 'speed' },
};

const DEG = Math.PI / 180;

// flank multipliers: [front, side, rear]. `form` = each mech's place, x forward, y to the right.
export const TYPES = {
  line: {
    name: 'Line mechs', models: 6, hpPer: 100, shield: 300, speed: 6, turn: 120 * DEG,
    range: 18, minRange: 0, dps: 6, arc: 50 * DEG, radius: 6, modelR: 1.5,
    frontArmor: 0.5, flank: [1, 1.25, 1.5], indirect: false, helps: true, hitsAir: true, airMul: 0.6,
    form: [[1.9, -3.5], [1.9, 0], [1.9, 3.5], [-2.1, -3.5], [-2.1, 0], [-2.1, 3.5]],
  },
  siege: {
    name: 'Siege mechs', models: 3, hpPer: 110, shield: 120, speed: 4, turn: 60 * DEG,
    range: 48, minRange: 20, dps: SIEGE_DPS, arc: 30 * DEG, radius: 6, modelR: 1.8,
    frontArmor: 1, flank: [1, 1, 1], indirect: true, deploy: 3, undeploy: 2.5,
    splash: 4.5, splashDamage: 0.5,      // shells also hit everything close to where they land
    form: [[0, -3.9], [0, 0], [0, 3.9]],
  },
  flanker: {
    name: 'Flankers', models: 4, hpPer: 70, shield: 120, speed: 14, turn: 240 * DEG,
    range: 14, minRange: 0, dps: 8, arc: 60 * DEG, radius: 5, modelR: 1.4,
    frontArmor: 1, flank: [1, 1.5, 2.5], indirect: false, vsSiege: 1.5, helps: true,
    form: [[2.8, 0], [-0.2, -2.7], [-0.2, 2.7], [-3.1, 0]],
  },
  // ---- the second wave of mech types. Height matters: `air` units fly over cliffs, chasms and everybody else and
  // cannot take stations; only types with `hitsAir` can shoot at something in the air; `hitsGround: false` cannot shoot down.
  // Sentinels: flak walkers. Long reach, air only.
  sentinel: {
    name: 'Sentinels', models: 4, hpPer: 100, shield: 160, speed: 6, turn: 120 * DEG,
    range: 32, minRange: 0, dps: 13, arc: 50 * DEG, radius: 6, modelR: 1.5,
    frontArmor: 1, flank: [1, 1, 1], indirect: false, hitsAir: true, hitsGround: false,
    form: [[2, -2.8], [2, 2.8], [-2, -2.8], [-2, 2.8]],
  },
  // Skiffs: light gunships, and the one type that fires while moving (`shootMove`). Against anything in the air they do
  // double damage (`airMul`): they are the mechs' fighters.
  skiff: {
    name: 'Skiffs', models: 4, hpPer: 55, shield: 100, speed: 15, turn: 240 * DEG,
    range: 13, minRange: 0, dps: 5, arc: Math.PI, radius: 5, modelR: 1.3,
    frontArmor: 1, flank: [1, 1, 1], indirect: false, air: true, hitsAir: true, airMul: 2, shootMove: true, helps: true,
    form: [[2.8, 0], [-0.2, -2.9], [-0.2, 2.9], [-3.1, 0]],
  },
  // Strikers: no guns. An attack order is a bombing run: fly to the target, every striker drops one bomb
  // (`damage` to every enemy on the ground within `radius`, falling to `edge` of that at the rim), then home to a pad for
  // `rearm` seconds, and again while the target lives. A full battalion's pass maims a battalion; it does not delete it.
  striker: {
    name: 'Strikers', models: 3, hpPer: 90, shield: 90, speed: 11, turn: 150 * DEG,
    range: 0, minRange: 0, dps: 0, arc: 0, radius: 6, modelR: 1.7,
    frontArmor: 1, flank: [1, 1, 1], indirect: false, air: true,
    bomb: { damage: 45, radius: 7, edge: 0.5, drop: 4, rearm: 14 },
    form: [[2.6, 0], [-1.6, -3.3], [-1.6, 3.3]],
  },

  // ---- creatures. No shields. `swarm` types break formation and run at the enemy
  // one by one, and they bite while moving; `reach` is how close the pack gets
  // before its members do that.
  grazer: {
    name: 'Grazers', models: 10, hpPer: 32, shield: 0, speed: 10, turn: 300 * DEG,
    range: 3.6, reach: 11, minRange: 0, dps: 4, arc: Math.PI, radius: 6, modelR: 1.05,
    frontArmor: 1, flank: [1, 1.25, 1.5], indirect: false, swarm: true, creature: true, heals: true,
    form: grid(10, 4, 2.6),
  },
  hauler: {
    name: 'Haulers', models: 3, hpPer: 420, shield: 0, speed: 5, turn: 90 * DEG,
    range: 5.2, reach: 11, minRange: 0, dps: 16, arc: Math.PI, radius: 6, modelR: 2.3,
    frontArmor: 0.5, flank: [1, 1.25, 1.5], indirect: false, swarm: true, creature: true, heals: true,
    form: [[0, -5], [0, 0], [0, 5]],
  },
  tender: {
    name: 'Tenders', models: 5, hpPer: 55, shield: 0, speed: 6, turn: 180 * DEG,
    range: 22, minRange: 0, dps: 5, arc: 50 * DEG, radius: 5, modelR: 1.2,
    frontArmor: 1, flank: [1, 1.25, 1.5], indirect: false, creature: true, heals: true, hitsAir: true,
    form: grid(5, 5, 2.8),
  },
  // ---- the second wave of creature types.
  // Harriers: the fastest thing there is. They fly wherever they go and come down (`lands`) to bite; on the
  // ground anything can hit them, and getting back into the air takes `takeoff` seconds.
  harrier: {
    name: 'Harriers', models: 6, hpPer: 40, shield: 0, speed: 18, turn: 300 * DEG,
    range: 3.6, reach: 9, minRange: 0, dps: 6, arc: Math.PI, radius: 5, modelR: 1.1,
    frontArmor: 1, flank: [1, 1.25, 1.5], indirect: false, swarm: true, creature: true, heals: true,
    air: true, lands: true, takeoff: 1.5, vsSiege: 1.5,
    form: grid(6, 3, 2.8),
  },
  // Drakes: stay up, spit at air and ground from a medium distance.
  drake: {
    name: 'Drakes', models: 4, hpPer: 70, shield: 0, speed: 9, turn: 180 * DEG,
    range: 16, minRange: 0, dps: 5, arc: 50 * DEG, radius: 5, modelR: 1.5,
    frontArmor: 1, flank: [1, 1.25, 1.5], indirect: false, creature: true, heals: true, air: true, hitsAir: true,
    form: grid(4, 2, 3.6),
  },
  // Climbers: walk straight over cliffs and chasms (`climbs`). Otherwise ordinary biters, mid-weight.
  climber: {
    name: 'Climbers', models: 5, hpPer: 110, shield: 0, speed: 8, turn: 240 * DEG,
    range: 4, reach: 11, minRange: 0, dps: 9, arc: Math.PI, radius: 6, modelR: 1.5,
    frontArmor: 1, flank: [1, 1.25, 1.5], indirect: false, swarm: true, creature: true, heals: true, climbs: true,
    form: grid(5, 3, 3.2),
  },
  // The nest: does not move or fight. It keeps producing packs, and the side that
  // owns it loses when it is destroyed.
  nest: {
    name: 'Nest', models: 1, hpPer: NEST_HP, shield: 0, speed: 0, turn: 0,
    range: 0, minRange: 0, dps: 0, arc: 0, radius: 7, modelR: 6,
    frontArmor: 1, flank: [1, 1, 1], indirect: false, structure: true, core: true, creature: true,
    form: [[0, 0]],
    spawn: { every: SPAWN_EVERY, first: SPAWN_FIRST, cap: SPAWN_CAP, cycle: ['grazer', 'grazer', 'tender', 'grazer', 'hauler'] },
  },
  // A landing site's hull (skirmish only): stands on the landing-site station. While it stands the station cannot be
  // taken; when it is destroyed its side is out, and the empty station is then anyone's to occupy.
  hq: {
    name: 'Landing site', models: 1, hpPer: HOME_HP, shield: HOME_SHIELD, speed: 0, turn: 0,
    range: 0, minRange: 0, dps: 0, arc: 0, radius: 7, modelR: 6,
    frontArmor: 1, flank: [1, 1, 1], indirect: false, structure: true, home: true,
    form: [[0, 0]],
  },
};

// n places in rows of `cols`, front row first, centred.
function grid(n, cols, gap) {
  const out = [], rows = Math.ceil(n / cols);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), c = i % cols;
    out.push([((rows - 1) / 2 - r) * gap, (c - (inRow - 1) / 2) * gap]);
  }
  return out;
}

// Is it in the air right now? (Harriers are not while they are down biting.)
export const flies = u => !!TYPES[u.type].air && !u.landed;
// Can battalion `u` shoot at (or bomb, or bite) battalion `t` as things stand?
export function canHit(u, t) { const T = TYPES[u.type]; return flies(t) ? !!T.hitsAir : T.hitsGround !== false; }
// Types that cross cliffs and chasms.
const roams = T => !!(T.air || T.climbs);
export function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// Seeded random (mulberry32). State lives in the battle so replays match.
export function rand(state) {
  let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const DEFAULT_ARMY = [
  { type: 'line', x: 35, y: 128 }, { type: 'line', x: 65, y: 128 },
  { type: 'siege', x: 38, y: 146 }, { type: 'siege', x: 62, y: 146 },
  { type: 'flanker', x: 12, y: 138 }, { type: 'flanker', x: 88, y: 138 },
];

function slotPos(u, slot) {
  // Siege mechs keep their places while set up: the battalion's facing may swing to a new target, the formation does not (`formF`).
  const F = u.formF ?? u.facing, c = Math.cos(F), s = Math.sin(F), T = TYPES[u.type], k = T.swarm || T.structure ? 1 : LOOSE;
  return { x: u.x + (slot[0] * c - slot[1] * s) * k, y: u.y + (slot[0] * s + slot[1] * c) * k };
}
// A number from 0 to 1 that belongs to one mech of one battalion for the whole battle: its own small delay.
export function quirk(u, i, salt = 0) { return hash2(u.id + 1, i + 1, 97 + salt); }
// Is this siege mech set up? They do not all finish setting up, or start packing, on the same tick.
export function setUp(state, u, i) {
  if (u.type !== 'siege') return false;
  const lag = Math.round(quirk(u, i) * STAGGER * TICK_HZ);
  if (u.mode === 'deployed') return state.tick >= (u.readyTick ?? -9999) + lag;
  if (u.mode === 'undeploying') return TYPES.siege.undeploy * TICK_HZ - u.modeTicks < lag;
  return false;
}

export function makeUnit(id, side, type, x, y, facing) {
  const T = TYPES[type];
  const u = {
    id, side, type, x, y, facing, px: x, py: y, pf: facing,
    hp: T.models * T.hpPer, shield: T.shield, lastHitTick: -9999, alive: true,
    order: null, pending: null, orderReadyTick: 0, post: null,
    mode: type === 'siege' ? 'deployed' : 'mobile', modeTicks: 0,
    spawnTick: T.spawn ? Math.round(T.spawn.first * TICK_HZ) : 0, spawned: 0,
    goTick: -9999, wasGo: false, readyTick: -9999,
    landed: false, lift: 0, ammo: T.bomb ? 1 : 0, rearm: 0, drop: null,
    moving: false, wasMoving: false, target: -1, focus: -1, aimed: false, firing: false, hitSide: null,
    models: [],
  };
  for (let i = 0; i < T.models; i++) {
    const p = slotPos(u, T.form[i]);
    u.models.push({ x: p.x, y: p.y, px: p.x, py: p.y, f: facing, hp: T.hpPer, shield: T.shield / T.models, busy: false, lastHit: -9999, alive: true, tu: -1, tm: -1 });
  }
  return u;
}

const NEST_ARMY = [
  { type: 'nest', x: 50, y: 15 },
  { type: 'grazer', x: 30, y: 36 }, { type: 'grazer', x: 50, y: 40 }, { type: 'grazer', x: 70, y: 36 },
  { type: 'tender', x: 40, y: 30 }, { type: 'hauler', x: 60, y: 30 },
  { type: 'grazer', x: 50, y: 28 },
];

// The game proper: your mechs at the bottom, a nest and its creatures at the top.
export function createNestBattle({ seed = 1 } = {}) {
  return createBattle({ seed, armies: [DEFAULT_ARMY, NEST_ARMY], timeCap: NEST_TIME_CAP });
}

// The game proper. Every map has your landing site at the bottom, the nest at
// the top, and old terraforming stations in between. Stations pay supplies to
// whoever holds them; the creatures hold them all at the start, and every one
// they hold keeps the nest producing faster.
//  - `ridges` are high ground (round patches): more range, some cover.
//  - `rifts` are cracks in the ground nobody can cross: a line from x1,y1 to
//    x2,y2 and everything within `r` of it. Shots pass over them.
export const MAPS = {
  rift: {
    name: 'Rift country', blurb: 'Large. Rifts split the ground into lanes and gates.',
    w: 280, h: 460, timeCap: 20 * 60, spawnCap: 130,
    posts: [
      { kind: 'base', x: 140, y: 428, owner: 0 },
      { kind: 'pump', x: 56, y: 318, owner: 1 },
      { kind: 'lab', x: 226, y: 312, owner: 1 },
      { kind: 'foundry', x: 140, y: 222, owner: 1 },
      { kind: 'pump', x: 44, y: 150, owner: 1 },
      { kind: 'pump', x: 238, y: 142, owner: 1 },
      { kind: 'pump', x: 140, y: 130, owner: 1 },
      { kind: 'pump', x: 244, y: 56, owner: 1 },
    ],
    mechs: [
      { type: 'line', x: 124, y: 402 }, { type: 'line', x: 156, y: 402 },
      { type: 'siege', x: 128, y: 418 }, { type: 'siege', x: 152, y: 418 },
      { type: 'flanker', x: 102, y: 412 }, { type: 'flanker', x: 178, y: 412 },
    ],
    creatures: [
      { type: 'nest', x: 140, y: 28 },
      { type: 'grazer', x: 118, y: 50 }, { type: 'grazer', x: 140, y: 54 }, { type: 'grazer', x: 162, y: 50 },
      { type: 'tender', x: 128, y: 43 }, { type: 'hauler', x: 152, y: 43 }, { type: 'grazer', x: 140, y: 41 },
      // garrisons
      { type: 'grazer', x: 56, y: 318 }, { type: 'grazer', x: 226, y: 312 },
      { type: 'hauler', x: 140, y: 224 }, { type: 'tender', x: 140, y: 212 },
      { type: 'grazer', x: 44, y: 150 },
      { type: 'hauler', x: 238, y: 144 }, { type: 'tender', x: 238, y: 132 },
      { type: 'grazer', x: 140, y: 132 }, { type: 'tender', x: 140, y: 120 },
      { type: 'hauler', x: 244, y: 56 },
    ],
    ridges: [{ x: 104, y: 266, r: 12 }, { x: 178, y: 262, r: 12 }, { x: 140, y: 186, r: 12 }, { x: 58, y: 108, r: 12 }, { x: 222, y: 100, r: 12 }, { x: 140, y: 350, r: 11 }],
    rifts: [
      { x1: 48, y1: 372, x2: 112, y2: 366, r: 5 }, { x1: 168, y1: 366, x2: 232, y2: 372, r: 5 },      // the wall in front of the landing site, with a gate
      { x1: 140, y1: 330, x2: 140, y2: 262, r: 6 },                                                     // the spine
      { x1: 0, y1: 268, x2: 88, y2: 238, r: 5 }, { x1: 196, y1: 236, x2: 252, y2: 262, r: 5 },
      { x1: 70, y1: 188, x2: 112, y2: 170, r: 5 }, { x1: 168, y1: 170, x2: 210, y2: 188, r: 5 },
      { x1: 80, y1: 128, x2: 82, y2: 76, r: 5 }, { x1: 200, y1: 76, x2: 198, y2: 128, r: 5 },          // three lanes to the nest
      { x1: 124, y1: 98, x2: 156, y2: 98, r: 5 },
    ],
  },
  landing: {
    name: 'First landing', blurb: 'Smaller and open. No rifts.',
    w: 200, h: 320, timeCap: 20 * 60, spawnCap: 120,
    posts: [
      { kind: 'base', x: 100, y: 292, owner: 0 },
      { kind: 'pump', x: 45, y: 228, owner: 1 },
      { kind: 'lab', x: 156, y: 214, owner: 1 },
      { kind: 'foundry', x: 100, y: 158, owner: 1 },
      { kind: 'pump', x: 40, y: 104, owner: 1 },
      { kind: 'pump', x: 162, y: 96, owner: 1 },
    ],
    mechs: [
      { type: 'line', x: 85, y: 268 }, { type: 'line', x: 115, y: 268 },
      { type: 'siege', x: 88, y: 284 }, { type: 'siege', x: 112, y: 284 },
      { type: 'flanker', x: 64, y: 278 }, { type: 'flanker', x: 136, y: 278 },
    ],
    creatures: [
      { type: 'nest', x: 100, y: 24 },
      { type: 'grazer', x: 80, y: 45 }, { type: 'grazer', x: 100, y: 49 }, { type: 'grazer', x: 120, y: 45 },
      { type: 'tender', x: 90, y: 39 }, { type: 'hauler', x: 110, y: 39 }, { type: 'grazer', x: 100, y: 37 },
      // garrisons
      { type: 'grazer', x: 45, y: 228 }, { type: 'grazer', x: 156, y: 214 },
      { type: 'grazer', x: 100, y: 160 }, { type: 'tender', x: 100, y: 150 },
      { type: 'grazer', x: 40, y: 106 }, { type: 'hauler', x: 40, y: 96 },
      { type: 'grazer', x: 162, y: 98 }, { type: 'hauler', x: 162, y: 88 },
    ],
    ridges: [{ x: 70, y: 196, r: 13 }, { x: 138, y: 168, r: 12 }, { x: 62, y: 142, r: 12 }, { x: 128, y: 82, r: 13 }, { x: 100, y: 246, r: 11 }],
    rifts: [],
  },
};
MAPS.mesa = {
  name: 'Broken mesa', blurb: 'Large. Plateaus and cliffs: the only way up is a ramp. High ground shoots further.',
  w: 280, h: 480, timeCap: 20 * 60, spawnCap: 100,
  posts: [
    { kind: 'base', x: 140, y: 450, owner: 0 },
    { kind: 'pump', x: 46, y: 384, owner: 1 },
    { kind: 'lab', x: 244, y: 352, owner: 1 },          // on the east shelf
    { kind: 'foundry', x: 140, y: 252, owner: 1 },      // on the mesa
    { kind: 'pump', x: 38, y: 240, owner: 1 },
    { kind: 'skyport', x: 246, y: 226, owner: 1 },
    { kind: 'pump', x: 140, y: 156, owner: 1 },
    { kind: 'pump', x: 40, y: 128, owner: 1 },
  ],
  mechs: [
    { type: 'line', x: 124, y: 424 }, { type: 'line', x: 156, y: 424 },
    { type: 'siege', x: 128, y: 440 }, { type: 'siege', x: 152, y: 440 },
    { type: 'flanker', x: 102, y: 434 }, { type: 'flanker', x: 178, y: 434 },
  ],
  creatures: [
    { type: 'nest', x: 140, y: 30 },
    { type: 'grazer', x: 118, y: 52 }, { type: 'grazer', x: 140, y: 56 }, { type: 'grazer', x: 162, y: 52 },
    { type: 'tender', x: 128, y: 45 }, { type: 'hauler', x: 152, y: 45 }, { type: 'grazer', x: 140, y: 43 },
    // garrisons
    { type: 'grazer', x: 46, y: 384 },
    { type: 'grazer', x: 244, y: 352 },
    { type: 'grazer', x: 140, y: 252 }, { type: 'tender', x: 149, y: 246 },
    { type: 'grazer', x: 38, y: 240 },
    { type: 'hauler', x: 246, y: 226 },
    { type: 'grazer', x: 140, y: 156 }, { type: 'tender', x: 149, y: 150 },
    { type: 'hauler', x: 40, y: 128 },
  ],
  ridges: [], rifts: [],
  // Free-form ground. Later shapes paint over earlier ones; every edge is roughened by `wobble`.
  terrain: {
    wobble: 4, grain: 24,
    shapes: [
      { kind: 'high', name: 'the nest plateau', poly: [[-20, -20], [300, -20], [300, 66], [216, 92], [150, 84], [70, 98], [-20, 72]] },
      { kind: 'high', name: 'the mesa', poly: [[90, 212], [150, 202], [194, 220], [200, 272], [172, 300], [110, 298], [82, 268]] },
      { kind: 'high', name: 'the east shelf', poly: [[212, 326], [300, 316], [300, 388], [218, 382]] },
      { kind: 'high', name: 'the west terrace', poly: [[-20, 150], [58, 146], [76, 170], [68, 206], [-20, 212]] },
      { kind: 'high', name: 'the rampart', poly: [[96, 392], [122, 383], [162, 383], [190, 394], [186, 419], [98, 419]] },
      { kind: 'chasm', line: [[-10, 352], [40, 344], [76, 358], [104, 338]], r: 7 },
      { kind: 'chasm', line: [[290, 170], [248, 164], [218, 180], [196, 164]], r: 7 },
      { kind: 'chasm', line: [[112, 120], [140, 114], [170, 122]], r: 6 },
      { kind: 'chasm', line: [[134, 354], [150, 358]], r: 10 },
      { kind: 'chasm', line: [[104, 174], [106, 178]], r: 6 },
      { kind: 'chasm', line: [[122, 190], [124, 192]], r: 5 },
      { kind: 'chasm', line: [[228, 268], [246, 274]], r: 6 },
      { kind: 'chasm', line: [[-10, 416], [60, 411]], r: 5 }, { kind: 'chasm', line: [[226, 411], [290, 416]], r: 5 },      // the landing ground: two gates, one either side of the rampart
      { kind: 'ramp', line: [[84, 88], [84, 106]], r: 14 },
      { kind: 'ramp', line: [[198, 80], [198, 98]], r: 14 },
      { kind: 'ramp', line: [[258, 68], [258, 86]], r: 12 },
      { kind: 'ramp', line: [[140, 292], [140, 308]], r: 14 },
      { kind: 'ramp', line: [[78, 254], [92, 252]], r: 13 },
      { kind: 'ramp', line: [[190, 230], [204, 226]], r: 13 },
      { kind: 'ramp', line: [[208, 354], [222, 354]], r: 13 },
      { kind: 'ramp', line: [[246, 312], [246, 328]], r: 12 },
      { kind: 'ramp', line: [[40, 202], [40, 216]], r: 13 },
      { kind: 'ramp', line: [[140, 414], [140, 424]], r: 13 },
    ],
  },
};
// An ice moon. Smaller than Broken mesa, and built for things that fly or climb: one great crevasse with two
// ice bridges guards the nest, two cracks close the landing ground to a middle gate and an east gap, and ice
// pillars with no way up stand in the lanes. Flyers and climbers cross all of it in a straight line.
MAPS.ice = {
  name: 'Cracked ice', blurb: 'An ice moon. Crevasses with few bridges, pillars with no way up. Flyers cross it all.',
  w: 260, h: 400, timeCap: 20 * 60, spawnCap: 114, tint: 'ice',
  posts: [
    { kind: 'base', x: 130, y: 372, owner: 0 },
    { kind: 'pump', x: 56, y: 322, owner: 1 },
    { kind: 'pump', x: 216, y: 306, owner: 1 },
    { kind: 'foundry', x: 130, y: 222, owner: 1 },
    { kind: 'skyport', x: 220, y: 196, owner: 1 },      // on the ice dome
    { kind: 'pump', x: 30, y: 202, owner: 1 },          // on the west shelf
    { kind: 'lab', x: 60, y: 132, owner: 1 },
    { kind: 'pump', x: 204, y: 130, owner: 1 },
  ],
  mechs: [
    { type: 'line', x: 114, y: 348 }, { type: 'line', x: 146, y: 348 },
    { type: 'siege', x: 118, y: 362 }, { type: 'siege', x: 142, y: 362 },
    { type: 'flanker', x: 92, y: 356 }, { type: 'flanker', x: 168, y: 356 },
  ],
  creatures: [
    { type: 'nest', x: 130, y: 30 },
    { type: 'grazer', x: 108, y: 52 }, { type: 'grazer', x: 130, y: 56 }, { type: 'grazer', x: 152, y: 52 },
    { type: 'tender', x: 118, y: 45 }, { type: 'hauler', x: 142, y: 45 }, { type: 'grazer', x: 130, y: 43 },
    // garrisons
    { type: 'grazer', x: 56, y: 322 },
    { type: 'grazer', x: 216, y: 306 },
    { type: 'grazer', x: 130, y: 222 }, { type: 'tender', x: 139, y: 216 },
    { type: 'grazer', x: 220, y: 196 }, { type: 'drake', x: 229, y: 190 },
    { type: 'grazer', x: 30, y: 202 },
    { type: 'grazer', x: 60, y: 132 }, { type: 'tender', x: 69, y: 126 },
    { type: 'hauler', x: 204, y: 130 },
  ],
  ridges: [], rifts: [],
  terrain: {
    wobble: 4, grain: 22,
    shapes: [
      { kind: 'high', name: 'the west shelf', poly: [[-20, 152], [50, 156], [62, 200], [52, 250], [-20, 256]] },
      { kind: 'high', name: 'the ice dome', poly: [[180, 166], [228, 158], [280, 176], [280, 224], [226, 238], [184, 224]] },
      // pillars: high ground with no ramp. Only flyers and climbers ever stand on them.
      { kind: 'high', line: [[92, 302], [95, 306]], r: 7 },
      { kind: 'high', line: [[168, 330], [171, 333]], r: 7 },
      { kind: 'high', line: [[100, 168], [103, 172]], r: 7 },
      { kind: 'high', line: [[94, 206], [97, 210]], r: 7 },
      { kind: 'high', line: [[118, 300], [120, 302]], r: 6 },
      // the great crevasse in front of the nest, with two ice bridges
      { kind: 'chasm', line: [[-10, 96], [30, 92]], r: 6 },
      { kind: 'chasm', line: [[76, 90], [130, 98], [184, 90]], r: 6 },
      { kind: 'chasm', line: [[230, 92], [270, 96]], r: 6 },
      // the two cracks north of the landing ground: a gate in the middle, a gap on the east
      { kind: 'chasm', line: [[-10, 292], [40, 284], [72, 268], [96, 248]], r: 5 },
      { kind: 'chasm', line: [[164, 248], [188, 260]], r: 5 },
      { kind: 'chasm', line: [[232, 264], [270, 258]], r: 5 },
      { kind: 'chasm', line: [[124, 150], [136, 154]], r: 6 },
      { kind: 'chasm', line: [[226, 118], [236, 122]], r: 5 },
      { kind: 'chasm', line: [[36, 52], [44, 60]], r: 5 },
      { kind: 'ramp', line: [[38, 148], [38, 162]], r: 12 },
      { kind: 'ramp', line: [[36, 246], [36, 262]], r: 12 },
      { kind: 'ramp', line: [[174, 198], [188, 198]], r: 12 },
      { kind: 'ramp', line: [[222, 230], [222, 244]], r: 12 },
    ],
  },
};
// The two older maps are kept for the tests and measurements written on them, but are no longer offered to the player.
MAPS.rift.retired = true; MAPS.landing.retired = true;
export const DEFAULT_MAP = 'rift';

export function createGame({ seed = 1, map = DEFAULT_MAP, siegeCarry = true, explore = false, edge = null, mission = null } = {}) {
  const made = map && typeof map === 'object';      // a generated map (mapgen.mjs) is passed whole
  const M = made ? map : MAPS[map] || MAPS[DEFAULT_MAP];
  const state = createBattle({
    seed, armies: M.armies || [M.mechs, M.creatures], skirmish: !!M.skirmish, timeCap: M.timeCap, map: M, ridges: M.ridges, rifts: M.rifts, terrain: M.terrain || null,
    posts: M.posts, supplies: START_SUPPLIES, spawnCap: M.spawnCap, siegeCarry,
  });
  state.mapName = made ? M.key || 'random' : MAPS[map] ? map : DEFAULT_MAP;
  state.tint = M.tint || null;
  // A campaign mission can add a second way to win (`goal`: hold so many stations, perhaps one of a given kind, for so long in total)
  // and limit what may be built (`allow`: a list of battalion kinds).
  // `goals` is the same thing as a list of steps done in order (a guided mission): each step is a goal, may also ask for so many battalions (`units`)
  // and may change what can be built from then on (`allow`). Finishing a step that is not the last gives a 'step' event; finishing the last wins.
  if (mission && (mission.goal || mission.goals)) {
    // A step may instead be a `lesson`: something only the screen can witness (the player scrolled the map, gave a march order, refitted).
    // The player's side reports it with a side order { kind: 'lesson', name }, so it is replayed like every other order. A lesson step needs no stations.
    state.goals = (mission.goals || [mission.goal]).map(g => ({ posts: g.posts ?? (g.lesson ? 0 : 1), kind: g.kind || null, secs: g.secs || 0, units: g.units || 0, allow: g.allow || null, lesson: g.lesson || null }));
    state.lessons = {};
    state.goalAt = 0; state.goal = { ...state.goals[0], ticks: 0 };
  }
  if (mission && mission.allow) state.allow = mission.allow.slice();
  if (state.goal && state.goal.allow) state.allow = state.goal.allow.slice();
  // A handicap per side (difficulty): multiplies what its stations pay and how fast its nest breeds. 1 or absent = none.
  if (edge) state.sides.forEach((sd, i) => { if (edge[i] > 0 && edge[i] !== 1) sd.edge = edge[i]; });
  // Unexplored ground: side 0 only knows the walls it has seen, and finds its way with those alone.
  // In a skirmish that goes for every side: nobody knows the map.
  if (explore) {
    state.knowns = state.sides.map(sd => (sd.id === 0 || state.skirmish ? { side: sd.id, seen: new Uint8Array(Math.ceil(M.w / RIFT_CELL) * Math.ceil(M.h / RIFT_CELL)), ver: 0 } : null));
    state.known = state.knowns[0];
    discover(state);
  }
  return state;
}

export function createBattle({ seed = 1, armies, skirmish = false, timeCap = TIME_CAP, map = MAP, ridges, rifts = [], terrain = null, posts = [], supplies = 0, spawnCap = 0, siegeCarry = false } = {}) {
  const state = {
    tick: 0, rng: seed | 0, winner: null, events: [], orderLog: [], timeCap, spawnCap,
    siegeCarry,   // siege mechs on an advance set up for a fight, then pack up and carry on (false: they stay where they set up)
    map: { w: map.w, h: map.h },
    skirmish,     // any number of sides, each with a home to lose; stations start empty; a side knocked out leaves the game and the rest play on
    sides: (armies && armies.length > 2 ? armies.map((a, i) => i) : [0, 1]).map(id => ({ id, res: supplies, income: 0, away: 0, research: null, tech: { weapons: 0, shields: 0, engines: 0 } })),
    rifts: rifts.map(r => ({ x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, r: r.r })),
    terrain,      // free-form ground (plateaus, cliffs, chasms, ramps); never changed, shared with the map it came from
    ridges: ridges || [{ x: 27, y: 72, r: 12 }, { x: 73, y: 98, r: 12 }],
    posts: posts.map((p, id) => ({ id, kind: p.kind, x: p.x, y: p.y, owner: p.owner ?? -1, home: p.kind === 'base' ? p.owner ?? -1 : -1, by: -1, prog: 0, build: null, aim: null, quarters: false, fort: false, fortHp: 0, work: null })),
    units: [],
  };
  const bottom = (armies && armies[0]) || DEFAULT_ARMY;
  // Side 1 defaults to side 0's army rotated half a turn about the map centre.
  const top = (armies && armies[1]) || bottom.map(u => ({ type: u.type, x: MAP.w - u.x, y: MAP.h - u.y }));
  if (skirmish) {
    // every side starts facing the middle of the map
    armies.forEach((army, sd) => {
      const cx = army.reduce((n, u) => n + u.x, 0) / (army.length || 1), cy = army.reduce((n, u) => n + u.y, 0) / (army.length || 1);
      const f = Math.atan2(map.h / 2 - cy, map.w / 2 - cx);
      for (const u of army) state.units.push(makeUnit(state.units.length, sd, u.type, u.x, u.y, f));
    });
  } else {
    for (const u of bottom) state.units.push(makeUnit(state.units.length, 0, u.type, u.x, u.y, -Math.PI / 2));
    for (const u of top) state.units.push(makeUnit(state.units.length, 1, u.type, u.x, u.y, Math.PI / 2));
  }
  for (const sd of state.sides) {
    sd.hasCore = state.units.some(u => u.side === sd.id && TYPES[u.type].core);
    sd.hasHome = state.posts.some(p => p.home === sd.id);      // a landing site to lose
    sd.hasHq = state.units.some(u => u.side === sd.id && TYPES[u.type].home);      // ...that has to be destroyed (skirmish)
  }
  for (const u of state.units) clampTo(state, u, TYPES[u.type].radius);
  return state;
}

// ---- ground nobody can cross, and finding the way round it.
// Nothing here is kept in the battle: the squares and the distance tables are
// worked out from `state.rifts` when first needed and are the same every time,
// so a copied or replayed battle behaves identically.
function riftPoint(f, x, y) {      // the nearest point on a rift's centre line
  const dx = f.x2 - f.x1, dy = f.y2 - f.y1, l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - f.x1) * dx + (y - f.y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { x: f.x1 + t * dx, y: f.y1 + t * dy };
}
export function inRift(state, p, extra = 0) {
  for (const f of state.rifts) { const q = riftPoint(f, p.x, p.y); if (Math.hypot(p.x - q.x, p.y - q.y) < f.r + extra) return true; }
  const g = groundOf(state);
  return !!g && g.near[gcell(g, p.x, p.y)] <= extra;
}

// ---- free-form ground. A map may carry `terrain`: shapes painted in order
// (high ground, chasms, ramps), with every edge roughened by smooth noise.
// From them comes a picture of the map one unit to the square:
//   level 0 low ground, 1 high ground, 2 ramp, 3 chasm.
// Where low and high ground meet there is a cliff. Cliffs and chasms are
// `wall`: nobody stands there. A ramp is a stretch with no cliff. Like the
// route tables, the picture is worked out when first needed and kept outside
// the battle.
export const LOW = 0, HIGH = 1, RAMP = 2, CHASM = 3;
export const CLIFF = 2;            // a cliff is impassable this far either side of its edge
function hash2(ix, iy, s) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, s) {      // smooth, 0 to 1, whole-number sums only so every device agrees
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const KIND_LEVEL = { high: HIGH, ramp: RAMP, chasm: CHASM, low: LOW };
function shapeBox(sh) {
  if (sh.box) return sh.box;
  const pts = sh.poly || sh.line, pad = (sh.r || 0);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return (sh.box = [x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
}
function inShape(sh, x, y) {
  const b = shapeBox(sh);
  if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) return false;
  if (sh.poly) {
    let inside = false;
    for (let i = 0, j = sh.poly.length - 1; i < sh.poly.length; j = i++) {
      const [xi, yi] = sh.poly[i], [xj, yj] = sh.poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  for (let i = 0; i < sh.line.length - 1; i++) {
    const [ax, ay] = sh.line[i], [bx, by] = sh.line[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - ax - t * dx, ey = y - ay - t * dy;
    if (ex * ex + ey * ey < sh.r * sh.r) return true;
  }
  return false;
}
// The level of the ground at an exact point of a terrain (for drawing it finer than the rules need).
export function groundLevel(T, x, y) {
  const w = T.wobble ?? 4, g = T.grain ?? 24;
  const px = x + (noise(x / g, y / g, 1) - 0.5) * 2 * w + (noise(x / 6, y / 6, 3) - 0.5) * 1.6;
  const py = y + (noise(x / g, y / g, 2) - 0.5) * 2 * w + (noise(x / 6, y / 6, 4) - 0.5) * 1.6;
  let L = LOW;
  for (const sh of T.shapes) if (inShape(sh, px, py)) L = KIND_LEVEL[sh.kind];
  return L;
}
const GROUNDS = new WeakMap();
export function groundOf(state) {
  const T = state.terrain;
  if (!T) return null;
  let g = GROUNDS.get(T);
  if (g) return g;
  const w = Math.ceil(state.map.w), h = Math.ceil(state.map.h);
  const lev = new Uint8Array(w * h), wall = new Uint8Array(w * h), near = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) lev[y * w + x] = groundLevel(T, x + 0.5, y + 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const L = lev[y * w + x];
    if (L === CHASM) { wall[y * w + x] = 1; continue; }
    if (L === RAMP) continue;
    for (let j = -CLIFF; j <= CLIFF && !wall[y * w + x]; j++) for (let i = -CLIFF; i <= CLIFF; i++) {
      if (i * i + j * j > CLIFF * CLIFF) continue;
      const nx = x + i, ny = y + j;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const N = lev[ny * w + nx];
      if (N !== L && N !== RAMP && N !== CHASM) { wall[y * w + x] = 1; break; }
    }
  }
  // how far every square is from the nearest wall (two sweeps; plenty accurate for keeping clear of it)
  const D = Math.SQRT2;
  for (let i = 0; i < w * h; i++) near[i] = wall[i] ? 0 : 99;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = y * w + x; let d = near[c];
    if (x > 0) d = Math.min(d, near[c - 1] + 1);
    if (y > 0) { d = Math.min(d, near[c - w] + 1); if (x > 0) d = Math.min(d, near[c - w - 1] + D); if (x < w - 1) d = Math.min(d, near[c - w + 1] + D); }
    near[c] = d;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const c = y * w + x; let d = near[c];
    if (x < w - 1) d = Math.min(d, near[c + 1] + 1);
    if (y < h - 1) { d = Math.min(d, near[c + w] + 1); if (x > 0) d = Math.min(d, near[c + w - 1] + D); if (x < w - 1) d = Math.min(d, near[c + w + 1] + D); }
    near[c] = d;
  }
  g = { w, h, lev, wall, near };
  GROUNDS.set(T, g);
  return g;
}
const gcell = (g, x, y) => Math.min(g.h - 1, Math.max(0, Math.floor(y))) * g.w + Math.min(g.w - 1, Math.max(0, Math.floor(x)));
export function levelAt(state, p) { const g = groundOf(state); return g ? g.lev[gcell(g, p.x, p.y)] : LOW; }
// Is there anything on this map that walking has to go round?
export function walled(state) { return state.rifts.length > 0 || !!state.terrain; }
// Does the straight line from a to b cross a rift? (Melee creatures cannot reach across one.)
export function riftBetween(state, a, b) {
  if (!walled(state)) return false;
  const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(d / 2));
  for (let i = 1; i < n; i++) if (inRift(state, { x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n })) return true;
  return false;
}

const NAVS = new WeakMap();
function navOf(state) {
  if (!walled(state)) return null;
  const rifts = state.terrain || state.rifts;      // whichever the tables hang off
  let nav = NAVS.get(rifts);
  if (nav) return nav;
  const cols = Math.ceil(state.map.w / RIFT_CELL), rows = Math.ceil(state.map.h / RIFT_CELL);
  const blocked = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const p = { x: (cx + 0.5) * RIFT_CELL, y: (cy + 0.5) * RIFT_CELL };
    if (cx === 0 || cy === 0 || cx === cols - 1 || cy === rows - 1 || inRift(state, p, RIFT_CLEAR)) blocked[cy * cols + cx] = 1;
  }
  nav = { cols, rows, blocked, fields: new Map() };
  NAVS.set(rifts, nav);
  return nav;
}
// What a side that is exploring knows of the walls. `known.seen` has one entry per route square (the sight
// picture uses the same squares); `ver` goes up whenever a newly seen square turns out to be wall, which is
// when routes need working out again.
export const DISCOVER_EVERY = 5;      // ticks between looks
function discover(state) {
  const nav = navOf(state);
  for (const K of state.knowns) {
    if (!K || state.sides[K.side].out) continue;
    const V = sightGrid(state, K.side);
    let walls = false;
    for (let i = 0; i < K.seen.length; i++) if (V.vis[i] && !K.seen[i]) { K.seen[i] = 1; if (nav && nav.blocked[i]) walls = true; }
    if (walls) K.ver++;
  }
}
// Has `side` seen this spot yet? Always yes for a side that is not exploring.
export function knows(state, side, x, y) {
  const K = state.knowns && state.knowns[side];
  if (!K) return true;
  const cols = Math.ceil(state.map.w / RIFT_CELL), cx = Math.floor(x / RIFT_CELL), cy = Math.floor(y / RIFT_CELL);
  return cx >= 0 && cy >= 0 && cx < cols && K.seen[cy * cols + cx] === 1;
}
const KNOWN_NAVS = new WeakMap();
// The route tables a side should use: the real ones, or for a side that is exploring, only the walls it has seen.
function navFor(state, side) {
  const nav = navOf(state), K = state.knowns && state.knowns[side];
  if (!nav || !K) return nav;
  let k = KNOWN_NAVS.get(K.seen);
  if (k && k.ver === K.ver) return k.nav;
  const { cols, rows } = nav, blocked = new Uint8Array(cols * rows);
  for (let i = 0; i < blocked.length; i++) {
    const cx = i % cols, cy = (i - cx) / cols;
    blocked[i] = nav.blocked[i] && (K.seen[i] || cx === 0 || cy === 0 || cx === cols - 1 || cy === rows - 1) ? 1 : 0;
  }
  k = { ver: K.ver, nav: { cols, rows, blocked, fields: new Map() } };
  KNOWN_NAVS.set(K.seen, k);
  return k.nav;
}
const cellX = (nav, x) => Math.min(nav.cols - 1, Math.max(0, Math.floor(x / RIFT_CELL)));
const cellY = (nav, y) => Math.min(nav.rows - 1, Math.max(0, Math.floor(y / RIFT_CELL)));
// The open square nearest a point (its own, if that is open).
function openCell(nav, x, y) {
  const cx = cellX(nav, x), cy = cellY(nav, y);
  if (!nav.blocked[cy * nav.cols + cx]) return cy * nav.cols + cx;
  let best = -1, bd = Infinity;
  for (let ring = 1; ring <= 12 && best < 0; ring++) {
    for (let j = cy - ring; j <= cy + ring; j++) for (let i = cx - ring; i <= cx + ring; i++) {
      if (i < 0 || j < 0 || i >= nav.cols || j >= nav.rows || nav.blocked[j * nav.cols + i]) continue;
      const d = Math.hypot((i + 0.5) * RIFT_CELL - x, (j + 0.5) * RIFT_CELL - y);
      if (d < bd) { bd = d; best = j * nav.cols + i; }
    }
  }
  return best;
}
const cellMid = (nav, c) => ({ x: (c % nav.cols + 0.5) * RIFT_CELL, y: (Math.floor(c / nav.cols) + 0.5) * RIFT_CELL });
// A point a battalion can stand on: the point itself, or the nearest open ground.
export function freePoint(state, p) {
  const nav = navOf(state);
  if (!nav) return { x: p.x, y: p.y };
  const cx = cellX(nav, p.x), cy = cellY(nav, p.y);
  if (!nav.blocked[cy * nav.cols + cx] && !inRift(state, p, RIFT_CLEAR)) return { x: p.x, y: p.y };
  const c = openCell(nav, p.x, p.y);
  return c < 0 ? { x: p.x, y: p.y } : cellMid(nav, c);
}
const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
// Walking distance from every open square to one goal square.
function fieldTo(nav, goal) {
  let f = nav.fields.get(goal);
  if (f) { nav.fields.delete(goal); nav.fields.set(goal, f); return f; }      // keep the most recently used
  const { cols, rows, blocked } = nav;
  f = new Float64Array(cols * rows).fill(Infinity);
  // A binary heap kept in two flat arrays (distance, square): no garbage, which matters on a phone.
  if (!nav.hd) { nav.hd = new Float64Array(cols * rows * 8 + 8); nav.hi = new Int32Array(cols * rows * 8 + 8); }
  const hd = nav.hd, hi = nav.hi;
  let n = 1;
  hd[0] = 0; hi[0] = goal; f[goal] = 0;
  while (n > 0) {
    const d = hd[0], c = hi[0];
    n--;
    if (n > 0) {
      const ld = hd[n], li = hi[n];
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= n) break;
        if (k + 1 < n && hd[k + 1] < hd[k]) k++;
        if (hd[k] >= ld) break;
        hd[i] = hd[k]; hi[i] = hi[k]; i = k;
      }
      hd[i] = ld; hi[i] = li;
    }
    if (d > f[c]) continue;
    const cx = c % cols, cy = (c - cx) / cols;
    for (let s = 0; s < 8; s++) {
      const sx = STEPS[s][0], sy = STEPS[s][1], nx = cx + sx, ny = cy + sy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const q = ny * cols + nx;
      if (blocked[q] || (sx && sy && (blocked[cy * cols + nx] || blocked[ny * cols + cx]))) continue;      // no cutting corners
      const nd = d + STEPS[s][2];
      if (nd >= f[q]) continue;
      f[q] = nd;
      let i = n++;
      while (i > 0) { const up = (i - 1) >> 1; if (hd[up] <= nd) break; hd[i] = hd[up]; hi[i] = hi[up]; i = up; }
      hd[i] = nd; hi[i] = q;
    }
  }
  nav.fields.set(goal, f);
  if (nav.fields.size > 96) nav.fields.delete(nav.fields.keys().next().value);
  return f;
}
// Can a battalion walk straight from a to b? Looks at every square the line passes through.
// `fromBlocked`: the walker is itself standing on a blocked square (pressed against a rift); that square does not count.
function walkClear(nav, a, b, fromBlocked = false) {
  let cx = cellX(nav, a.x), cy = cellY(nav, a.y);
  const ox = cx, oy = cy;
  const ex = cellX(nav, b.x), ey = cellY(nav, b.y), dx = b.x - a.x, dy = b.y - a.y;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  let tx = dx ? ((cx + (dx > 0 ? 1 : 0)) * RIFT_CELL - a.x) / dx : Infinity, ty = dy ? ((cy + (dy > 0 ? 1 : 0)) * RIFT_CELL - a.y) / dy : Infinity;
  const ax = dx ? RIFT_CELL / Math.abs(dx) : Infinity, ay = dy ? RIFT_CELL / Math.abs(dy) : Infinity;
  for (let i = 0; i < 2000; i++) {
    if (nav.blocked[cy * nav.cols + cx] && !(fromBlocked && cx === ox && cy === oy)) return false;
    if (cx === ex && cy === ey) return true;
    if (tx < ty) { tx += ax; cx += sx; } else { ty += ay; cy += sy; }
    if (cx < 0 || cy < 0 || cx >= nav.cols || cy >= nav.rows) return false;
  }
  return false;
}
// Where to head right now to get from `from` to `dest`: straight there if nothing
// is in the way, otherwise the furthest point along the shortest way round that
// can be walked to in a straight line.
export function waypoint(state, from, dest, side = -1) {
  const nav = navFor(state, side);
  if (!nav) return dest;
  let here = cellY(nav, from.y) * nav.cols + cellX(nav, from.x);
  // Pressed up against a rift or the map edge: carry on from the nearest open square,
  // looking as far along the way as can be reached without crossing more blocked ground.
  const pressed = !!nav.blocked[here];
  if (pressed) { here = openCell(nav, from.x, from.y); if (here < 0) return dest; }
  if (walkClear(nav, from, dest, pressed)) return dest;
  // The way round is worked out to the middle of the 8 × 8 block the goal is in (the last
  // stretch is walked straight anyway), so a goal that moves a little does not mean new sums.
  const B = RIFT_CELL * 2;
  const goal = openCell(nav, (Math.floor(dest.x / B) + 0.5) * B, (Math.floor(dest.y / B) + 0.5) * B);
  if (goal < 0) return dest;
  const f = fieldTo(nav, goal);
  if (f[here] === Infinity) return dest;
  let c = here, best = pressed ? cellMid(nav, here) : null;
  for (let i = 0; i < 60; i++) {
    const cx = c % nav.cols, cy = (c - cx) / nav.cols;
    let next = -1, nd = f[c];
    for (const [sx, sy] of STEPS) {
      const nx = cx + sx, ny = cy + sy;
      if (nx < 0 || ny < 0 || nx >= nav.cols || ny >= nav.rows) continue;
      const n = ny * nav.cols + nx;
      if (nav.blocked[n] || (sx && sy && (nav.blocked[cy * nav.cols + nx] || nav.blocked[ny * nav.cols + cx]))) continue;
      if (f[n] < nd) { nd = f[n]; next = n; }
    }
    if (next < 0) break;
    c = next;
    const p = cellMid(nav, c);
    if (best && !walkClear(nav, from, p, pressed)) break;
    best = p;
  }
  return best || dest;
}
// The corners a battalion will turn at on its way from a to b, ending with b. For drawing.
export function route(state, a, b, side = -1) {
  const pts = [];
  let at = a;
  for (let i = 0; i < 16; i++) {
    const w = waypoint(state, at, b, side);
    pts.push(w);
    if (w === b || Math.hypot(w.x - at.x, w.y - at.y) < 0.5) break;
    at = w;
  }
  if (pts[pts.length - 1] !== b) pts.push(b);
  return pts;
}
// How far it is to walk from a to b (straight-line distance where there are no rifts).
export function walkDistance(state, a, b) {
  const nav = navOf(state);
  if (!nav) return Math.hypot(a.x - b.x, a.y - b.y);
  const g = openCell(nav, b.x, b.y), c = openCell(nav, a.x, a.y);
  if (g < 0 || c < 0) return Math.hypot(a.x - b.x, a.y - b.y);
  const d = fieldTo(nav, g)[c];
  return d === Infinity ? Infinity : d * RIFT_CELL;
}

export function aliveModels(u) { let n = 0; for (const m of u.models) if (m.alive) n++; return n; }
export function onRidge(state, p) { return state.ridges.some(r => Math.hypot(p.x - r.x, p.y - r.y) <= r.r) || (!!state.terrain && levelAt(state, p) === HIGH); }
// How far a battalion engages from. For a swarm that is the distance at which its members break and run in.
export function rangeOf(state, u) { const T = TYPES[u.type]; return (T.reach || T.range) * (!T.air && onRidge(state, u) ? HIGH_GROUND_RANGE : 1); }
// Research multipliers for the side a battalion belongs to.
const tech = (state, side) => state.sides[side].tech;
export function maxShield(state, u) { return TYPES[u.type].shield * (1 + TECH.shields.per * tech(state, u.side).shields); }
export function speedOf(state, u) { return TYPES[u.type].speed * (1 + TECH.engines.per * tech(state, u.side).engines); }
export function strength(state, side) {
  let s = 0;
  for (const u of state.units) if (u.alive && u.side === side) s += (u.hp + u.shield) / (TYPES[u.type].models * TYPES[u.type].hpPer + maxShield(state, u));
  return s;
}

// ---- the economy: everything a side can buy. Each `why...` returns '' when the
// purchase is allowed, otherwise a short reason a person can read.
export function battalions(state, side) {
  let n = 0;
  for (const u of state.units) if (u.alive && u.side === side && !TYPES[u.type].structure) n++;
  for (const p of state.posts) if (p.build && p.owner === side) n++;
  return n;
}
// How many battalions a side may have: 8, plus the room its quarters give.
export function battalionLimit(state, side) {
  let n = MAX_BATTALIONS;
  for (const p of state.posts) if (p.owner === side && p.quarters) n += p.home === side ? WORKS.quarters.homeRoom : WORKS.quarters.room;
  return n;
}
export const workCost = (state, p, kind) => (p.home === p.owner ? WORKS[kind].homeCost : WORKS[kind].cost);
export function whyNotWork(state, side, postId, kind) {
  const p = state.posts[postId], W = WORKS[kind];
  if (!W) return 'Unknown work.';
  if (!p || p.owner !== side) return 'You do not hold that station.';
  if (p[kind]) return 'Already built here.';
  if (p.work) return p.work.kind === kind ? 'Being built.' : 'Other work is under way here.';
  const c = workCost(state, p, kind);
  if (state.sides[side].res < c) return `Not enough supplies: needs ${c}.`;
  return '';
}
// The guns a station has right now, if any.
export const fortMax = p => (p.home >= 0 && p.home === p.owner ? WORKS.fort.homeHp : WORKS.fort.hp);
export function postGuns(p) {
  if (p.owner < 0) return null;
  if (p.fort) return p.home === p.owner ? WORKS.fort.homeGuns : WORKS.fort.guns;
  return p.home >= 0 && p.owner === p.home ? POST_KINDS[p.kind].guns || null : null;
}
// Whether side 0 meets its mission goal right now.
export function goalMet(state) {
  const g = state.goal; if (!g) return false;
  const held = state.posts.filter(p => p.owner === 0 && p.kind !== 'base');
  if (g.lesson && !state.lessons[g.lesson]) return false;
  return held.length >= g.posts && (!g.kind || held.some(p => p.kind === g.kind)) && (!g.units || state.units.filter(u => u.alive && u.side === 0 && !TYPES[u.type].home).length >= g.units);      // battalions on the ground, not ones still being built
}
export function whyNotBuild(state, side, postId, type) {
  const p = state.posts[postId];
  if (!p || p.owner !== side) return 'You do not hold that station.';
  if (!POST_KINDS[p.kind].builds) return 'That station cannot build.';
  if (!COST[type]) return 'Unknown battalion.';
  if (state.allow && !state.allow.includes(type)) return 'Not available in this mission.';
  if (!POST_KINDS[p.kind].builds.includes(type)) return `The ${POST_KINDS[p.kind].name.toLowerCase()} cannot build ${TYPES[type].name.toLowerCase()}.`;
  if (p.build) return 'Already building here.';
  if (battalions(state, side) >= battalionLimit(state, side)) return `You already have ${battalions(state, side)} battalions: build quarters at a station for more.`;
  if (state.sides[side].res < COST[type]) return `Not enough supplies: needs ${COST[type]}.`;
  return '';
}
export function techCost(state, side, name) {
  const T = TECH[name];
  return T ? T.costs[tech(state, side)[name]] : undefined;      // undefined once fully researched
}
export function whyNotResearch(state, side, name) {
  if (!TECH[name]) return 'Unknown research.';
  if (!state.posts.some(p => p.owner === side && POST_KINDS[p.kind].research)) return 'You need to hold a lab.';
  const c = techCost(state, side, name);
  if (c === undefined) return 'Fully researched.';
  if (state.sides[side].research) return `Still researching ${TECH[state.sides[side].research.tech].name.toLowerCase()}.`;
  if (state.sides[side].res < c) return `Not enough supplies: needs ${c}.`;
  return '';
}
export function refitCost(state, u) {
  const T = TYPES[u.type];
  if (!COST[u.type]) return 0;
  const missing = 1 - u.hp / (T.models * T.hpPer);
  return missing < 0.005 ? 0 : Math.max(5, Math.round(COST[u.type] * REFIT_PRICE * missing));
}
export function whyNotRefit(state, u) {
  if (!u || !u.alive || !COST[u.type]) return 'Cannot be refitted.';
  const cost = refitCost(state, u);
  if (!cost) return 'Nothing to repair.';
  if (!state.posts.some(p => p.owner === u.side && Math.hypot(p.x - u.x, p.y - u.y) <= REFIT_RADIUS)) return 'Take them to any station you hold.';
  if (state.tick - u.lastHitTick <= REFIT_QUIET * TICK_HZ) return 'Not while under fire.';
  if (state.sides[u.side].res < cost) return `Not enough supplies: needs ${cost}.`;
  return '';
}

// Orders that belong to a side rather than a battalion. Applied at once.
function sideOrder(state, o) {
  const sd = state.sides[o.side];
  if (!sd) return false;
  if (o.kind === 'work') {
    if (whyNotWork(state, o.side, o.post, o.work)) return false;
    const p = state.posts[o.post];
    const paid = workCost(state, p, o.work);
    sd.res -= paid;
    p.work = { kind: o.work, ticks: WORKS[o.work].time * TICK_HZ, paid };
    return true;
  }
  if (o.kind === 'build') {
    if (whyNotBuild(state, o.side, o.post, o.type)) return false;
    sd.res -= COST[o.type];
    state.posts[o.post].build = { type: o.type, ticks: BUILD_TIME * TICK_HZ, paid: COST[o.type] };
    return true;
  }
  if (o.kind === 'research') {
    if (whyNotResearch(state, o.side, o.tech)) return false;
    const paid = techCost(state, o.side, o.tech);
    sd.res -= paid;
    sd.research = { tech: o.tech, ticks: RESEARCH_TIME * TICK_HZ, paid };
    state.events.push({ type: 'researching', side: o.side, tech: o.tech });
    return true;
  }
  // Changing your mind: anything still being built or researched can be called off, and all of its price comes back.
  if (o.kind === 'cancel') {
    const p = state.posts[o.post];
    let back = null;
    if (o.what === 'research') { if (sd.research) { back = sd.research.paid; sd.research = null; } }
    else if (p && p.owner === o.side && (o.what === 'build' || o.what === 'work') && p[o.what]) { back = p[o.what].paid; p[o.what] = null; }
    if (back === null) return false;
    sd.res += back || 0;
    state.events.push({ type: 'cancelled', side: o.side, what: o.what, post: p ? p.id : -1, back: back || 0 });
    return true;
  }
  if (o.kind === 'lesson') {
    if (o.side !== 0 || !state.lessons || !state.goal || state.goal.lesson !== o.name) return false;      // only the lesson being asked for now
    state.lessons[o.name] = true;
    return true;
  }
  if (o.kind === 'refit') {
    const u = state.units[o.unit];
    if (!u || u.side !== o.side || whyNotRefit(state, u)) return false;
    sd.res -= refitCost(state, u);
    const T = TYPES[u.type];
    let k = 0;
    for (const m of u.models) {
      const slot = slotPos(u, T.form[k++]);
      if (!m.alive) Object.assign(m, { alive: true, x: slot.x, y: slot.y, px: slot.x, py: slot.y, f: u.facing, shield: 0, lastHit: state.tick, tu: -1, tm: -1 });
      m.hp = T.hpPer;
    }
    refresh(u);
    state.events.push({ type: 'refit', unit: u.id, side: u.side });
    return true;
  }
  return false;
}
const SIDE_ORDERS = { cancel: true, build: 1, research: 1, refit: 1, work: 1, lesson: 1 };

// Stations change hands, pay out, and finish what they are building.
function economy(state) {
  if (!state.posts.length) return;
  for (const sd of state.sides) sd.income = 0;
  for (const p of state.posts) {
    const here = state.sides.map(() => false);
    // A side is at a station when any of its individuals on the ground stands inside the ring (not the group's
    // centre: a battalion drawn up beside the building counts, and a pack whose animals have all run off does not).
    for (const u of state.units) {
      if (!u.alive || here[u.side] || TYPES[u.type].structure || TYPES[u.type].air) continue;
      for (const m of u.models) if (m.alive && Math.hypot(m.x - p.x, m.y - p.y) <= POST_RADIUS) { here[u.side] = true; break; }
    }
    const n = here.filter(Boolean).length, who = here.indexOf(true);
    // Fortifications: enemies at the station wear them down; nothing can be taken while they stand.
    if (p.fort) {
      if (!(p.fortHp > 0)) p.fortHp = fortMax(p);
      let dmg = 0;
      for (const u of state.units) {
        const T = TYPES[u.type];
        if (!u.alive || u.side === p.owner || T.structure || (T.air && !u.landed)) continue;
        for (const m of u.models) if (m.alive && Math.hypot(m.x - p.x, m.y - p.y) <= FORT_REACH) dmg += T.dps * DT;
      }
      if (dmg > 0) {
        p.fortHp -= dmg;
        if (p.fortHp <= 0) { p.fort = false; p.fortHp = 0; state.events.push({ type: 'fortdown', post: p.id, side: p.owner }); }
      } else p.fortHp = Math.min(fortMax(p), p.fortHp + fortMax(p) * FORT_MEND * DT);
    }
    // A landing site whose hull still stands cannot be taken at all: it has to be destroyed.
    const hull = p.home >= 0 && p.home === p.owner && state.sides[p.home].hasHq && !state.sides[p.home].out;
    if ((p.fort || hull) && who !== p.owner) {
      if (p.prog > 0) { p.prog = 0; p.by = -1; }
    } else if (n === 1 && who !== p.owner) {
      if (p.by !== who) { p.by = who; p.prog = 0; }
      p.prog += DT / (POST_KINDS[p.kind].capture || CAPTURE_TIME);
      if (p.prog >= 1) {
        state.events.push({ type: 'captured', post: p.id, side: who, from: p.owner });
        p.owner = who; p.by = -1; p.prog = 0; p.build = null;
        p.quarters = p.fort = false; p.fortHp = 0; p.work = null;          // whatever was built here goes with it
      }
    } else if (n < 2 && p.prog > 0) {
      p.prog = Math.max(0, p.prog - DT / (POST_KINDS[p.kind].capture || CAPTURE_TIME));
      if (!p.prog) p.by = -1;
    }
    if (p.owner < 0) continue;
    const sd = state.sides[p.owner];
    sd.income += POST_KINDS[p.kind].income;
    if (p.work && --p.work.ticks <= 0) { p[p.work.kind] = true; if (p.work.kind === 'fort') p.fortHp = fortMax(p); state.events.push({ type: 'worked', post: p.id, side: p.owner, work: p.work.kind }); p.work = null; }
    if (p.build && --p.build.ticks <= 0) {
      const type = p.build.type, away = p.owner === 0 ? 1 : -1;
      p.build = null;
      // (skirmish: new battalions step out toward the middle of the map)
      const mid = Math.atan2(state.map.h / 2 - p.y, state.map.w / 2 - p.x), jig = (rand(state) - 0.5) * 18;
      // It steps out in front of the station, on the first spot that is not already somebody's: straight out,
      // then to either side, then further out. (Two built in a row used to stand on top of each other.)
      const spot = (out, across) => freePoint(state, state.skirmish ? { x: p.x + Math.cos(mid) * out - Math.sin(mid) * across, y: p.y + Math.sin(mid) * out + Math.cos(mid) * across } : { x: p.x + across, y: p.y + away * out });
      const R = TYPES[type].radius, up = !!TYPES[type].air;
      const taken = q => state.units.some(o => o.alive && !!TYPES[o.type].air === up && Math.hypot(o.x - q.x, o.y - q.y) < R + TYPES[o.type].radius);
      let at = null;
      for (let ring = 0; ring < 4 && !at; ring++) for (const k of [0, 1, -1, 2, -2, 3, -3]) {
        const q = spot(POST_RADIUS + 4 + ring * (2 * R + 2), jig + k * (2 * R + 2));
        if (!taken(q) && Math.hypot(q.x - p.x, q.y - p.y) < POST_RADIUS + 4 + 5 * (2 * R + 2)) { at = q; break; }
      }
      if (!at) at = spot(POST_RADIUS + 4, jig);
      const u = makeUnit(state.units.length, p.owner, type, at.x, at.y, state.skirmish ? mid : -away * Math.PI / 2);
      clampTo(state, u, TYPES[type].radius, roams(TYPES[type]));
      state.units.push(u);
      state.events.push({ type: 'built', unit: u.id, side: u.side, unitType: type, post: p.id });
    }
  }
  for (const sd of state.sides) {
    sd.res += sd.income * (sd.edge || 1) * DT;
    // Research runs only while a lab is held; lose the lab and it waits.
    if (sd.research && state.posts.some(p => p.owner === sd.id && POST_KINDS[p.kind].research) && --sd.research.ticks <= 0) {
      const name = sd.research.tech;
      sd.research = null; sd.tech[name]++;
      state.events.push({ type: 'research', side: sd.id, tech: name, level: sd.tech[name] });
    }
    // A side with a landing site is counted out once the enemy has held it for HOME_GRACE seconds.
    if (sd.hasHome) sd.away = state.posts.some(p => p.home === sd.id && p.owner === sd.id) ? 0 : sd.away + 1;
  }
}

// Which part of a target facing `facing` at `tp` is turned toward `ap`: 0 front, 1 side, 2 rear.
export function hitSide(ap, tp, facing) {
  const rel = Math.abs(angDiff(Math.atan2(ap.y - tp.y, ap.x - tp.x), facing));
  return rel < 60 * DEG ? 0 : rel < 120 * DEG ? 1 : 2;
}

function validOrder(state, o) {
  if (!o || state.winner !== null) return false;
  const u = state.units[o.unit];
  if (!u || !u.alive || u.side !== o.side || TYPES[u.type].structure) return false;
  // 'move' = march: go there and do not stop to fight. 'advance' = go there, but stop and fight anything that comes into range.
  if (o.kind === 'move' || o.kind === 'advance') return Number.isFinite(o.x) && Number.isFinite(o.y);
  if (o.kind === 'stop') return true;       // halt here; siege mechs set up on the spot
  if (o.kind === 'attack') { const t = state.units[o.target]; return !!t && t.alive && t.side !== u.side && canHit(u, t); }
  return false;
}

function clampTo(state, p, r, free = false) {
  p.x = Math.min(state.map.w - r, Math.max(r, p.x));
  p.y = Math.min(state.map.h - r, Math.max(r, p.y));
  if (free) return;      // flyers and climbers go where they like
  // Nothing stands in a rift: whatever ends up in one is put back on its edge.
  for (const f of state.rifts) {
    const q = riftPoint(f, p.x, p.y), min = f.r + Math.min(r, 3);
    let dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy);
    if (d >= min) continue;
    if (d < 1e-6) { dx = f.y1 - f.y2; dy = f.x2 - f.x1; d = Math.hypot(dx, dy) || 1; if (!dx && !dy) dx = 1; }
    p.x = q.x + dx / d * min; p.y = q.y + dy / d * min;
  }
  // The same for cliffs and chasms: pushed back out the way the ground opens up.
  const g = groundOf(state);
  if (g) {
    const min = Math.min(r, 3), c = gcell(g, p.x, p.y), d = g.near[c];
    if (d >= min) return;
    const x = c % g.w, y = (c - x) / g.w;
    if (d > 0) {
      const gx = g.near[y * g.w + Math.min(g.w - 1, x + 1)] - g.near[y * g.w + Math.max(0, x - 1)];
      const gy = g.near[Math.min(g.h - 1, y + 1) * g.w + x] - g.near[Math.max(0, y - 1) * g.w + x];
      const gl = Math.hypot(gx, gy);
      if (gl > 1e-6) { p.x += gx / gl * (min - d); p.y += gy / gl * (min - d); return; }
    }
    let best = -1, bd = Infinity;
    for (let ring = 1; ring <= 8 && best < 0; ring++) for (let j = y - ring; j <= y + ring; j++) for (let i = x - ring; i <= x + ring; i++) {
      if (i < 0 || j < 0 || i >= g.w || j >= g.h || g.near[j * g.w + i] < 1) continue;
      const dd = Math.hypot(i + 0.5 - p.x, j + 0.5 - p.y);
      if (dd < bd) { bd = dd; best = j * g.w + i; }
    }
    if (best >= 0) { p.x = best % g.w + 0.5; p.y = Math.floor(best / g.w) + 0.5; }
  }
}

// Battalion-level "can I engage that battalion", measured anchor to anchor.
// `old` = judge by where the target stood at the start of this tick. Decisions
// use that, so the order units are processed in gives nobody an advantage.
// Distance from a battalion to the nearest living member of another (to the
// edge, for a nest). Creatures scatter far from their pack's centre, so the
// centre alone would leave strays that can bite but cannot be shot.
function reachTo(u, t, old = false) {
  const TT = TYPES[t.type];
  if (TT.structure) return Math.hypot(u.x - (old ? t.px : t.x), u.y - (old ? t.py : t.y)) - TT.modelR;
  let d = Infinity;
  for (const m of t.models) if (m.alive) d = Math.min(d, Math.hypot(u.x - (old ? m.px : m.x), u.y - (old ? m.py : m.y)));
  return d;
}

function canTarget(state, u, t, old = false) {
  if (!t || !t.alive || t.side === u.side) return false;
  if (!TYPES[u.type].dps || !canHit(u, t)) return false;
  const d = reachTo(u, t, old);
  if (d > rangeOf(state, u) || d < TYPES[u.type].minRange) return false;
  // Creatures that bite have to get there: a rift in between means going round.
  return !(TYPES[u.type].swarm && !roams(TYPES[u.type]) && riftBetween(state, u, old ? { x: t.px, y: t.py } : t));
}

// How close an attacker walks before it stands and fights. Never closer than the
// two bodies allow, or it would push against its target forever.
function stopDistance(state, u, t) {
  const blocked = TYPES[u.type].swarm || TYPES[t.type].swarm ? 0 : TYPES[u.type].radius + TYPES[t.type].radius + 0.5;
  return Math.max(rangeOf(state, u) * ENGAGE, blocked);
}

function turnAngle(from, to, max) {
  const diff = angDiff(to, from);
  return Math.abs(diff) <= max ? to : from + Math.sign(diff) * max;
}

function turnToward(u, ang) {
  const T = TYPES[u.type];
  const diff = angDiff(ang, u.facing);
  const max = T.turn * DT;
  u.facing = Math.abs(diff) <= max ? ang : u.facing + Math.sign(diff) * max;
  return Math.abs(angDiff(ang, u.facing));
}

function activateOrder(state, u) {
  const o = u.pending;
  u.pending = null;
  u.post = null;
  u.orderReadyTick = state.tick + Math.round(ORDER_COOLDOWN * TICK_HZ);
  if (o.kind === 'stop') { u.order = null; u.focus = -1; return; }
  if (o.kind === 'attack') {
    const t = state.units[o.target];
    if (!t || !t.alive) return;
    u.focus = t.id;
    if (u.type === 'siege') {
      // Siege mechs do not chase. Either the target is already coverable, or
      // they relocate to a firing position and set up again.
      if (u.mode === 'deployed' && canTarget(state, u, t)) { u.order = null; return; }
      const d = dist(u, t) || 1;
      const want = rangeOf(state, u) * 0.8;
      const at = freePoint(state, { x: t.x + (u.x - t.x) / d * want, y: t.y + (u.y - t.y) / d * want });
      u.order = { kind: 'move', x: at.x, y: at.y };
      return;
    }
    u.order = { kind: 'attack', target: t.id };
    return;
  }
  u.focus = -1;
  const at = roams(TYPES[u.type]) ? { x: o.x, y: o.y } : freePoint(state, o);      // an order onto ground nobody can stand on goes to the nearest ground they can
  u.order = { kind: o.kind, x: at.x, y: at.y };
}

// A battalion with no orders and nothing in reach does not just watch a friend
// close by being attacked (or stand being shot by something that outranges it):
// it goes for the attackers. It remembers where it was posted, will not go after
// enemies far from that spot, and walks back there when the fight is over.
// (The usual rule in this kind of game: a call for help to nearby idle units,
// with a leash so one skirmish cannot pull an army across the map.)
function helpDest(state, u) {
  if (state.units.some(e => canTarget(state, u, e, true))) return null;       // something to shoot from here
  const hx = u.post ? u.post.x : u.x, hy = u.post ? u.post.y : u.y, leash = HELP_LEASH + rangeOf(state, u);
  let best = null, bd = Infinity;
  for (const f of state.units) {
    if (!f.alive || f.side !== u.side || state.tick - f.lastHitTick > HELP_MEMORY * TICK_HZ) continue;
    if (Math.hypot(f.px - u.x, f.py - u.y) > HELP_RADIUS) continue;
    for (const e of state.units) {
      if (!e.alive || e.side === u.side || !TYPES[e.type].dps) continue;
      if (Math.hypot(e.px - f.px, e.py - f.py) > HELP_RADIUS || Math.hypot(e.px - hx, e.py - hy) > leash) continue;
      const d = Math.hypot(e.px - u.x, e.py - u.y);
      if (d < bd) { bd = d; best = e; }
    }
  }
  if (best) {
    if (!u.post) u.post = { x: u.x, y: u.y };
    return bd > stopDistance(state, u, best) ? { x: best.px, y: best.py } : null;
  }
  if (u.post) { if (Math.hypot(u.x - u.post.x, u.y - u.post.y) > 1.5) return u.post; u.post = null; }
  return null;
}

// Where a side's strikers go to rearm: the nearest pad it holds (skyport or landing site), failing that any station of its own.
function padFor(state, u) {
  let best = null, bd = Infinity;
  for (const pass of [1, 0]) {
    for (const p of state.posts) {
      if (p.owner !== u.side || (pass && !POST_KINDS[p.kind].pad)) continue;
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) break;
  }
  return best;
}
// A striker battalion's whole behaviour. Returns where it should fly to this tick, or null to hover.
function bombRun(state, u) {
  const B = TYPES[u.type].bomb, o = u.order;
  u.drop = null;
  const pad = padFor(state, u), atPad = !!pad && Math.hypot(u.x - pad.x, u.y - pad.y) <= 10;
  if (!u.ammo && atPad && !(o && o.kind !== 'attack')) {
    if (++u.rearm >= B.rearm * TICK_HZ) { u.ammo = 1; u.rearm = 0; state.events.push({ type: 'rearmed', unit: u.id, side: u.side }); }
  } else if (!atPad) u.rearm = 0;
  if (o && o.kind !== 'attack') return o;                     // told to fly somewhere
  if (o) {
    const t = state.units[o.target];
    if (!t || !t.alive || flies(t)) { u.order = null; u.focus = -1; }
    else if (u.ammo) {
      if (Math.hypot(u.x - t.px, u.y - t.py) > B.drop) return { x: t.px, y: t.py };
      u.drop = { x: t.px, y: t.py }; u.ammo = 0;
      return null;
    }
  }
  if (!u.ammo && pad && !atPad) return { x: pad.x + (u.id % 3 - 1) * 5, y: pad.y + (u.id % 2 ? 4 : -4) };      // home to rearm
  return null;
}

// Moves the battalion's anchor, runs the siege set-up states, and chooses which
// enemy battalion to engage. The individual mechs act afterwards.
function behave(state, u) {
  const T = TYPES[u.type];
  if (T.deploy) u.formF = u.mode === 'mobile' ? u.facing : u.formF ?? u.facing;      // the formation only swings round while driving
  u.moving = false;
  u.aimed = false;
  if (T.structure) return;

  if (u.type === 'siege') {
    if (u.mode === 'deploying') { if (--u.modeTicks <= 0) { u.mode = 'deployed'; u.readyTick = state.tick; } return; }
    if (u.mode === 'undeploying') { if (--u.modeTicks <= 0) u.mode = 'mobile'; return; }
  }

  let dest = null;
  if (T.bomb) dest = bombRun(state, u);
  else if (u.order) {
    if (u.order.kind === 'move') dest = u.order;
    else if (u.order.kind === 'advance') {
      const contact = state.units.some(e => canTarget(state, u, e, true));
      if (u.type === 'siege') {
        // Siege mechs set up as soon as something is in reach. Then either they stay there for good, or
        // (siegeCarry) they keep the order and move on once nothing has been in reach for SIEGE_QUIET seconds.
        if (contact) { if (state.siegeCarry) u.contactTick = state.tick; else u.order = null; }
        else if (state.siegeCarry && u.mode !== 'mobile' && state.tick - (u.contactTick ?? -1e9) < SIEGE_QUIET * TICK_HZ) { /* wait: more may be coming */ }
        else dest = u.order;
      } else if (!contact) dest = u.order;       // otherwise stand and fight, then carry on
    } else {
      let t = state.units[u.order.target];
      if (!t || !t.alive || !canHit(u, t)) {
        // Target destroyed (or out of reach in the air): carry on to the nearest enemy close by, if there is one.
        t = null;
        let best = rangeOf(state, u) * CHAIN_REACH;
        for (const e of state.units) {
          if (!e.alive || e.side === u.side || !canHit(u, e)) continue;
          const d = Math.hypot(u.x - e.px, u.y - e.py);
          if (d < best) { best = d; t = e; }
        }
        if (t) { u.order = { kind: 'attack', target: t.id }; u.focus = t.id; } else { u.order = null; u.focus = -1; }
      }
      if (t && (Math.hypot(u.x - t.px, u.y - t.py) > stopDistance(state, u, t) || (T.swarm && !roams(T) && riftBetween(state, u, { x: t.px, y: t.py })))) dest = { x: t.px, y: t.py };
    }
  }

  if (!u.order && T.helps) dest = helpDest(state, u);

  // Harriers that are down need a moment to get back into the air; until then they stay and keep biting.
  if (T.lands) {
    if (dest && u.landed) { if (++u.lift < T.takeoff * TICK_HZ) return; u.landed = false; }
    u.lift = 0;
  }

  if (dest) {
    if (u.type === 'siege' && u.mode === 'deployed') {
      u.mode = 'undeploying'; u.modeTicks = Math.round(T.undeploy * TICK_HZ); u.target = -1;
      return;
    }
    const dx = dest.x - u.x, dy = dest.y - u.y, d = Math.hypot(dx, dy);
    if (d < 0.6) { if (u.order && u.order.kind !== 'attack') u.order = null; return; }
    u.moving = true;
    u.target = -1;
    // Head for the next corner on the way round any rift, and walk around friendly
    // battalions that are standing still instead of through them.
    const free = roams(T);
    const wp = free ? dest : waypoint(state, u, dest, u.side), wx = wp.x - u.x, wy = wp.y - u.y, wd = Math.hypot(wx, wy) || 1;
    let mx = wx / wd, my = wy / wd;
    for (const o of state.units) {
      if (o === u || !o.alive || o.side !== u.side || o.wasMoving || !TYPES[o.type].air !== !T.air) continue;
      const R = T.radius + TYPES[o.type].radius + 3.5;
      const vx = o.px - u.x, vy = o.py - u.y, vd = Math.hypot(vx, vy);
      if (vd >= R || vx * wx + vy * wy <= 0) continue;                  // not close, or already behind us
      if (Math.hypot(dest.x - o.px, dest.y - o.py) < R) continue;       // we are heading for that very spot
      const k = 1 + 4 * (R - vd) / R;
      if (wx * vy - wy * vx >= 0) { mx += wy / wd * k; my -= wx / wd * k; } else { mx -= wy / wd * k; my += wx / wd * k; }
    }
    let ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    // Stepping round a friend must not mean stepping into a rift: if it would, keep to the route.
    if (!free && walled(state) && inRift(state, { x: u.x + mx * 5, y: u.y + my * 5 }, RIFT_CLEAR) && !inRift(state, { x: u.x + wx / wd * 5, y: u.y + wy / wd * 5 }, RIFT_CLEAR)) { mx = wx / wd; my = wy / wd; }
    const off = turnToward(u, Math.atan2(my, mx));
    if (off < 35 * DEG) {               // has to face roughly the right way before it walks
      const stepLen = Math.min(speedOf(state, u) * DT, d);
      u.x += mx * stepLen; u.y += my * stepLen;
      clampTo(state, u, T.radius, free);
    }
    return;
  }
  if (T.bomb) return;

  if (u.type === 'siege' && u.mode === 'mobile') {
    u.mode = 'deploying'; u.modeTicks = Math.round(T.deploy * TICK_HZ);
    return;
  }

  // Stationary: pick a battalion to engage and turn to face it. An explicit
  // order comes first. Otherwise this is looked at afresh every tick: the nearest
  // enemy that can fight, and a nest only when nothing else is in reach. The
  // current target is kept unless another is clearly closer, to stop dithering.
  let t = state.units[u.focus];
  if (!canTarget(state, u, t, true)) {
    if (t && !t.alive) u.focus = -1;
    t = null;
    let best = Infinity;
    for (const e of state.units) {
      if (!canTarget(state, u, e, true)) continue;
      let d = reachTo(u, e, true);
      if (e.id === u.target) d *= 0.8;
      if (TYPES[e.type].structure) d += 1e6;
      if (d < best) { best = d; t = e; }
    }
  }
  u.target = t ? t.id : -1;
  if (T.lands) u.landed = !!t;       // down to bite, up again when there is nothing left in reach
  if (t) u.aimed = turnToward(u, Math.atan2(t.py - u.y, t.px - u.x)) <= T.arc;
}

// Keeps battalion anchors from stacking. Enemies always block each other (that is
// what lets line mechs screen the guns). Friends only spread out once both have
// stopped, so a moving battalion can pass through a friendly one; their mechs
// weave past each other instead.
const isFixed = u => TYPES[u.type].structure || (u.type === 'siege' && u.mode !== 'mobile');

function separateAnchors(state) {
  const us = state.units;
  const push = us.map(() => [0, 0]);
  for (let i = 0; i < us.length; i++) {
    const a = us[i]; if (!a.alive) continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]; if (!b.alive) continue;
      if (!TYPES[a.type].air !== !TYPES[b.type].air) continue;      // flyers pass over everything on the ground
      if (a.side === b.side ? (a.moving || b.moving) : (TYPES[a.type].swarm || TYPES[b.type].swarm)) continue;
      const min = TYPES[a.type].radius + TYPES[b.type].radius;
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const over = min - d;
      const aFixed = isFixed(a), bFixed = isFixed(b);
      const wa = aFixed ? 0 : bFixed ? 1 : 0.5, wb = bFixed ? 0 : aFixed ? 1 : 0.5;
      push[i][0] -= dx / d * over * wa; push[i][1] -= dy / d * over * wa;
      push[j][0] += dx / d * over * wb; push[j][1] += dy / d * over * wb;
    }
  }
  for (let i = 0; i < us.length; i++) {
    if (!us[i].alive || (!push[i][0] && !push[i][1])) continue;
    us[i].x += push[i][0]; us[i].y += push[i][1];
    clampTo(state, us[i], TYPES[us[i].type].radius, roams(TYPES[us[i].type]));
  }
}

// Every mech walks toward its place in the formation, then mechs from different
// battalions that overlap push each other aside. Worked out from one snapshot so
// the result does not depend on storage order.
// (All-pairs is fine for a few dozen mechs. A swarm of hundreds will need a grid.)
function moveModels(state) {
  const list = [];
  for (const u of state.units) {
    if (!u.alive) continue;
    const T = TYPES[u.type];
    const fixed = isFixed(u);
    // A swarm that has stopped next to an enemy breaks formation: each member runs at the nearest enemy.
    const loose = T.swarm && !u.moving && u.target >= 0;
    const leash = rangeOf(state, u) + 8;
    // Mechs are individuals: each drifts a little around its place, more on the march, and when the
    // battalion sets off they do not all step out on the same tick.
    const own = !T.swarm && !T.structure && T.speed && !fixed;
    if (u.moving && !u.wasGo) u.goTick = state.tick;
    u.wasGo = u.moving;
    const amp = own ? (u.moving ? WANDER_MARCH : WANDER) : 0, drift = state.tick / (WANDER_PERIOD * TICK_HZ);
    let k = 0;
    for (let i = 0; i < u.models.length; i++) {
      const m = u.models[i];
      if (!m.alive) continue;
      let want = slotPos(u, T.form[k++]), hold = 0;
      if (amp) {
        want.x += (noise(drift + i * 17.3, u.id * 9.7, 5) - 0.5) * 2 * amp;
        want.y += (noise(drift + i * 11.9, u.id * 6.1, 6) - 0.5) * 2 * amp;
        if (u.moving && state.tick < u.goTick + quirk(u, i, 1) * STAGGER * TICK_HZ) want = { x: m.x, y: m.y };
      }
      m.busy = false;
      if (loose) {
        let best = Infinity, q = null, qr = 0;
        for (const e of state.units) {
          if (!e.alive || e.side === u.side || !canHit(u, e) || Math.hypot(e.px - u.x, e.py - u.y) > leash + 8) continue;
          if (!roams(T) && riftBetween(state, u, { x: e.px, y: e.py })) continue;
          const er = TYPES[e.type].structure ? TYPES[e.type].modelR : 0;
          for (const em of e.models) {
            if (!em.alive) continue;
            const d = Math.hypot(em.px - m.x, em.py - m.y) - er;
            if (d < best && Math.hypot(em.px - u.x, em.py - u.y) - er <= leash) { best = d; q = em; qr = er; }
          }
        }
        if (q) { want = { x: q.px, y: q.py }; hold = T.range * 0.8 + qr; m.busy = true; }
      } else if (!T.swarm && !fixed && !u.moving && u.target >= 0 && T.speed) {
        // A mech whose place in the formation is out of reach steps forward a little to get a shot.
        const t = state.units[u.target], tr = TYPES[t.type].structure ? TYPES[t.type].modelR : 0;
        let best = Infinity, q = null;
        for (const em of t.models) { if (!em.alive) continue; const d = Math.hypot(em.px - want.x, em.py - want.y) - tr; if (d < best) { best = d; q = em; } }
        const reach = T.range * (onRidge(state, want) ? HIGH_GROUND_RANGE : 1) * 0.92;
        if (q && best > reach) {
          const k = Math.min(STEP_OUT, best - reach) / (best + tr);
          want = { x: want.x + (q.px - want.x) * k, y: want.y + (q.py - want.y) * k };
        }
      }
      const dx = want.x - m.x, dy = want.y - m.y, d = Math.hypot(dx, dy);
      if (d > hold + 1e-9) {
        // A mech left well behind (shoved aside by another battalion, or caught the wrong side of a
        // cliff or rift when the group turned a corner) hurries, and finds its own way round.
        let gx = dx, gy = dy, gd = d, pace = CATCH_UP;
        if (!T.swarm && !T.structure && T.speed && d > STRAGGLE) {      // also when the battalion has set up without it
          pace = Math.min(STRAGGLE_PACE, CATCH_UP + (d - STRAGGLE) * 0.15);
          if (walled(state) && !roams(T)) { const w = waypoint(state, m, want, u.side); gx = w.x - m.x; gy = w.y - m.y; gd = Math.hypot(gx, gy) || 1; }
        }
        const stepLen = Math.min(speedOf(state, u) * pace * DT, d - hold, gd);
        m.x += gx / gd * stepLen; m.y += gy / gd * stepLen;
        if (T.swarm && m.busy) m.f = Math.atan2(dy, dx);
      }
      // With nothing to aim at, an individual turns back to face the way its group faces.
      if (T.turn && !m.busy && (u.moving || m.tu < 0)) m.f = turnAngle(m.f, u.facing, T.turn * DT);
      // A siege mech's hull (`m.h`) only turns while it drives; set up, the hull stays and `m.f` is the turret alone.
      if (T.deploy) m.h = u.mode === 'mobile' ? turnAngle(m.h ?? m.f, m.f, T.turn * DT) : m.h ?? m.f;
      list.push({ m, u, r: T.modelR, fixed, own, air: !!T.air, free: roams(T), px: 0, py: 0 });
    }
  }
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (a.air !== b.air) continue;
      if (a.u === b.u && (!a.own || a.fixed)) continue;      // creatures of one pack may crowd; mechs of one battalion walk round each other
      const min = (a.r + b.r) * (a.u === b.u ? 0.85 : 1);
      let dx = b.m.x - a.m.x, dy = b.m.y - a.m.y;
      if (dx >= min || dx <= -min || dy >= min || dy <= -min) continue;
      let d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const over = min - d;
      const wa = a.fixed ? 0 : b.fixed ? 1 : 0.5, wb = b.fixed ? 0 : a.fixed ? 1 : 0.5;
      a.px -= dx / d * over * wa; a.py -= dy / d * over * wa;
      b.px += dx / d * over * wb; b.py += dy / d * over * wb;
    }
  }
  for (const e of list) {
    if (e.px || e.py) { e.m.x += e.px; e.m.y += e.py; }
    clampTo(state, e.m, e.r, e.free);
  }
}

// Damage per second one mech of battalion `u` standing at `m` does to a mech of
// battalion `t` standing at `tm`, and which side of the target it is hitting.
export function modelDamage(state, u, m, t, tm) {
  const T = TYPES[u.type], TT = TYPES[t.type];
  const side = TT.structure ? 0 : hitSide(m, tm, tm.f);
  let dmg = T.dps * T.flank[side] * (1 + TECH.weapons.per * tech(state, u.side).weapons);
  if (!T.indirect && side === 0) dmg *= TT.frontArmor;
  if (T.vsSiege && t.type === 'siege') dmg *= T.vsSiege;
  if (T.airMul && flies(t)) dmg *= T.airMul;
  if (!T.indirect && !T.air && !TT.air && onRidge(state, tm) && !onRidge(state, m)) dmg *= HIGH_GROUND_COVER;
  return { dmg, side };
}

// Each mech of a stationary battalion picks the nearest enemy mech it can
// reach: first within the battalion it was told to engage, otherwise anyone.
function pickTargets(state, u, hits) {
  const T = TYPES[u.type];
  u.firing = false;
  if (T.bomb && u.drop) {
    // The bombs land: every striker still flying drops one, and each hurts everything of the enemy's on the ground close by.
    const n = aliveModels(u), B = T.bomb, k = 1 + TECH.weapons.per * tech(state, u.side).weapons;
    for (const t of state.units) {
      if (!t.alive || t.side === u.side || flies(t) || Math.hypot(t.x - u.drop.x, t.y - u.drop.y) > B.radius + 30) continue;
      const tr = TYPES[t.type].structure ? TYPES[t.type].modelR : 0;
      for (const tm of t.models) {
        if (!tm.alive) continue;
        const d = Math.max(0, Math.hypot(tm.x - u.drop.x, tm.y - u.drop.y) - tr);
        if (d <= B.radius) hits.push([t, tm, B.damage * n * k * (1 - (1 - B.edge) * d / B.radius), 0]);
      }
    }
    state.events.push({ type: 'bomb', x: u.drop.x, y: u.drop.y, r: B.radius, side: u.side, unit: u.id });
    u.firing = true; u.drop = null;
  }
  if (!T.dps) return;
  // Mechs and tenders must be standing still and facing their target. Swarm creatures bite whatever is next to them, even
  // on the move (harriers only once they are down); skiffs shoot whatever is in reach as they fly.
  const roam = T.swarm || T.shootMove;
  const ready = T.lands ? u.landed : roam || (!u.moving && u.target >= 0 && (u.type !== 'siege' || u.mode === 'deployed'));
  const main = ready && u.target >= 0 ? state.units[u.target] : null;
  for (let i = 0; i < u.models.length; i++) {
    const m = u.models[i];
    if (!m.alive) continue;
    m.tu = -1; m.tm = -1;
    if (ready && u.type === 'siege' && !setUp(state, u, i)) continue;      // this one is still setting up
    if (!ready || (!roam && (!main || !main.alive))) continue;
    const reach = T.range * (!T.air && onRidge(state, m) ? HIGH_GROUND_RANGE : 1);
    let best = Infinity, bu = null, bm = -1;
    const scan = t => {
      if (!canHit(u, t)) return;
      const tr = TYPES[t.type].structure ? TYPES[t.type].modelR : 0;
      for (let k = 0; k < t.models.length; k++) {
        const tm = t.models[k];
        if (!tm.alive) continue;
        const d = Math.hypot(tm.x - m.x, tm.y - m.y) - tr;
        if (d <= reach && d >= T.minRange && d < best) { best = d; bu = t; bm = k; }
      }
    };
    const ordered = main && main.alive && main.id === u.focus;
    if (main && main.alive && (ordered || !TYPES[main.type].structure)) scan(main);
    if (!bu) for (const t of state.units) if (t.alive && t.side !== u.side && t !== main && !TYPES[t.type].structure) scan(t);
    if (!bu) for (const t of state.units) if (t.alive && t.side !== u.side && TYPES[t.type].structure) scan(t);
    if (!bu) continue;
    // Every individual turns to face its own target, and mechs must be pointing at it to fire.
    const aim = Math.atan2(bu.models[bm].y - m.y, bu.models[bm].x - m.x);
    if (roam) m.f = aim;
    else {
      m.f = turnAngle(m.f, aim, T.turn * DT);
      if (Math.abs(angDiff(aim, m.f)) > T.arc) { m.tu = bu.id; m.tm = -1; continue; }
    }
    m.tu = bu.id; m.tm = bm;
    u.firing = true;
    const { dmg, side } = modelDamage(state, u, m, bu, bu.models[bm]);
    hits.push([bu, bu.models[bm], dmg * DT, side]);
    if (T.splash) {
      // The shell also catches every enemy standing close to where it lands.
      const c = bu.models[bm];
      for (const t of state.units) {
        if (!t.alive || t.side === u.side || flies(t) !== flies(bu) || Math.hypot(t.x - c.x, t.y - c.y) > T.splash + 16) continue;
        for (const tm of t.models) {
          if (!tm.alive || tm === c || Math.hypot(tm.x - c.x, tm.y - c.y) > T.splash) continue;
          const r = modelDamage(state, u, m, t, tm);
          hits.push([t, tm, r.dmg * T.splashDamage * DT, r.side]);
        }
      }
    }
  }
}

function refresh(u) {
  let hp = 0, sh = 0;
  for (const m of u.models) if (m.alive) { hp += m.hp; sh += m.shield; }
  u.hp = hp; u.shield = sh;
}

// Nests produce a new pack every so often, unless their side already has plenty.
function spawn(state) {
  for (const u of state.units.slice()) {
    const sp = TYPES[u.type].spawn;
    if (!sp || !u.alive || --u.spawnTick > 0) continue;
    // Every station the nest's side has lost slows it down.
    const feeders = state.posts.filter(p => p.kind !== 'base');
    const lost = feeders.filter(p => p.owner !== u.side).length;
    const held = feeders.length - lost;
    // (skirmish: nobody holds anything at the start, so a nest is slow and small until its side takes stations)
    u.spawnTick = Math.round((state.skirmish ? Math.max(SKIRMISH_FASTEST, SKIRMISH_SPAWN - SKIRMISH_FEED * held) : sp.every + FEED_STEP * lost) / (state.sides[u.side].edge || 1) * TICK_HZ);
    let have = 0;
    for (const o of state.units) if (o.alive && o.side === u.side && !TYPES[o.type].structure) have += aliveModels(o);
    if (have >= (state.spawnCap || sp.cap) + (state.skirmish ? SKIRMISH_ROOM * held : 0)) continue;
    // On maps with a skyport, stations the nest's side holds make it breed their own kinds as well:
    // one extra pack with every BREED_EVERY-th ordinary one, taking turns between the kinds on offer.
    const kinds = [sp.cycle[u.spawned++ % sp.cycle.length]];
    if (state.posts.some(p => p.kind === 'skyport') && u.spawned % BREED_EVERY === 0) {
      const bred = [];
      for (const p of state.posts) if (p.owner === u.side && POST_KINDS[p.kind].breeds) bred.push(...POST_KINDS[p.kind].breeds);
      if (bred.length) { kinds.push(bred[(u.bred || 0) % bred.length]); u.bred = (u.bred || 0) + 1; }
    }
    for (const type of kinds) {
      const a = u.facing + (rand(state) - 0.5) * 2.2, r = TYPES[u.type].radius + 8;
      const at = freePoint(state, { x: u.x + Math.cos(a) * r, y: u.y + Math.sin(a) * r });
      const n = makeUnit(state.units.length, u.side, type, at.x, at.y, u.facing);
      clampTo(state, n, TYPES[type].radius);
      state.units.push(n);
      state.events.push({ type: 'spawn', unit: n.id, side: n.side, unitType: type });
    }
  }
}

export function step(state, orders = []) {
  if (state.winner !== null) return state;
  state.events = [];
  for (const o of orders) {
    if (o && SIDE_ORDERS[o.kind]) { if (sideOrder(state, o)) state.orderLog.push({ tick: state.tick, ...o }); continue; }
    if (!validOrder(state, o)) continue;
    state.units[o.unit].pending = o;
    state.orderLog.push({ tick: state.tick, ...o });
  }
  state.tick++;
  if (state.knowns && state.tick % DISCOVER_EVERY === 0) discover(state);

  for (const u of state.units) {
    if (!u.alive) continue;
    u.px = u.x; u.py = u.y; u.pf = u.facing; u.hitSide = null; u.wasMoving = u.moving;
    for (const m of u.models) if (m.alive) { m.px = m.x; m.py = m.y; }
  }
  spawn(state);
  for (const u of state.units) if (u.alive && u.pending && state.tick >= u.orderReadyTick) activateOrder(state, u);
  for (const u of state.units) if (u.alive) behave(state, u);
  separateAnchors(state);
  moveModels(state);

  // All fire resolves at once, so nobody gains from being earlier in the list.
  const hits = [];
  for (const u of state.units) if (u.alive) pickTargets(state, u, hits);
  // A station's guns (the landing site's own, or a fortified station's): one target at a time, the nearest enemy in range.
  for (const p of state.posts) {
    const G = postGuns(p);
    p.aim = null;
    if (!G) continue;
    let best = G.range, bt = null, bm = null;
    for (const t of state.units) {
      if (!t.alive || t.side === p.owner || TYPES[t.type].structure || Math.hypot(t.x - p.x, t.y - p.y) > G.range + 24) continue;
      for (const tm of t.models) { if (!tm.alive) continue; const d = Math.hypot(tm.x - p.x, tm.y - p.y); if (d < best) { best = d; bt = t; bm = tm; } }
    }
    if (bt) { hits.push([bt, bm, G.dps * DT, 0]); p.aim = { x: bm.x, y: bm.y }; }
  }
  for (const [t, tm, dmg, side] of hits) {
    const absorbed = Math.min(tm.shield, dmg);
    tm.shield -= absorbed;
    tm.hp -= dmg - absorbed;
    tm.lastHit = state.tick;
    t.lastHitTick = state.tick;
    if (side > 0 && (t.hitSide === null || side > t.hitSide)) t.hitSide = side;
  }
  for (const u of state.units) {
    if (!u.alive) continue;
    const T = TYPES[u.type], per = maxShield(state, u) / T.models;
    for (const m of u.models) {
      if (!m.alive) continue;
      if (m.hp <= 0) {
        m.alive = false; m.hp = 0; m.shield = 0;
        state.events.push({ type: 'down', x: m.x, y: m.y, side: u.side, unitType: u.type });
      } else if (state.tick - m.lastHit > SHIELD_DELAY * TICK_HZ && m.shield < per) {
        m.shield = Math.min(per, m.shield + per * SHIELD_REGEN * DT);
      }
      // Creatures have no shields; left alone for a few seconds, the living ones heal. The dead stay dead.
      if (T.heals && m.alive && m.hp < T.hpPer && state.tick - m.lastHit > HEAL_DELAY * TICK_HZ) {
        m.hp = Math.min(T.hpPer, m.hp + T.hpPer * HEAL_RATE * DT);
      }
    }
    refresh(u);
    if (aliveModels(u) === 0) {
      u.alive = false; u.firing = false;
      state.events.push({ type: 'destroyed', unit: u.id, side: u.side, unitType: u.type });
    }
  }

  economy(state);

  // A side is out when it has nothing left, or when it had a nest and the nest is gone.
  const core = state.sides.map(sd => state.units.some(u => u.alive && u.side === sd.id && TYPES[u.type].core));
  // (In a skirmish a side with a landing site is only out by losing it: with no battalions left it can still build.)
  const hq = state.sides.map(sd => state.units.some(u => u.alive && u.side === sd.id && TYPES[u.type].home));
  const left = state.sides.map((sd, i) => !sd.out && (sd.hasCore ? core[i] : sd.hasHq ? hq[i] : (state.skirmish && sd.hasHome) || (state.goal && i !== 0 && !state.skirmish) || state.units.some(u => u.alive && u.side === sd.id)) && !(sd.hasHome && sd.away >= HOME_GRACE * TICK_HZ));
  const standing = left.filter(Boolean).length;
  // With others still playing, a side that is out leaves the map: its battalions or packs are lost and its stations stand empty.
  if (standing >= 2) state.sides.forEach((sd, i) => {
    if (left[i] || sd.out) return;
    sd.out = true;
    for (const u of state.units) if (u.alive && u.side === i) { u.alive = false; u.hp = u.shield = 0; for (const m of u.models) { if (m.alive) state.events.push({ type: 'down', unit: u.id, side: i, unitType: u.type, x: m.x, y: m.y }); m.alive = false; } }
    for (const p of state.posts) if (p.owner === i) { p.owner = -1; p.by = -1; p.prog = 0; p.build = null; p.quarters = p.fort = false; p.fortHp = 0; p.work = null; }
    state.events.push({ type: 'out', side: i });
  });
  // A mission's goal: side 0 holds enough stations (the landing site does not count), one of them of the asked kind.
  if (state.goal && left[0]) {
    if (goalMet(state)) state.goal.ticks++;
    if (state.goal.ticks >= Math.max(1, state.goal.secs * TICK_HZ)) {
      if (state.goalAt < state.goals.length - 1) {
        state.goalAt++; state.goal = { ...state.goals[state.goalAt], ticks: 0 };
        if (state.goal.allow) state.allow = state.goal.allow.slice();
        state.events.push({ type: 'step', at: state.goalAt });
      } else { state.winner = 0; state.wonBy = 'goal'; }
    }
  }
  if (state.winner !== null) { /* decided by the goal */ }
  else if (standing === 0) state.winner = -1;                       // draw
  else if (standing === 1) state.winner = left.indexOf(true);
  else if (state.tick >= state.timeCap * TICK_HZ) {
    if (state.goal) state.winner = state.sides.length > 2 ? -1 : 1;      // a mission not finished in time is lost
    else
    if (!state.skirmish && core.filter(Boolean).length === 1) state.winner = core.indexOf(true);      // the nest held out
    else {
      const s = state.sides.map(sd => strength(state, sd.id));
      const top = Math.max(...s);
      state.winner = s.filter(v => v === top).length > 1 ? -1 : s.indexOf(top);
    }
  }
  if (state.winner !== null) state.events.push({ type: 'over', winner: state.winner });
  return state;
}

// Compact fingerprint used by tests to prove two runs were identical.
export function fingerprint(state) {
  return state.tick + '|' + state.units.map(u =>
    [u.alive ? 1 : 0, u.x.toFixed(4), u.y.toFixed(4), u.hp.toFixed(3), u.shield.toFixed(3),
      u.models.map(m => (m.alive ? m.x.toFixed(3) + ':' + m.y.toFixed(3) + ':' + m.hp.toFixed(2) : 'x')).join('/')].join(',')).join(';') +
    '|' + state.posts.map(p => p.owner + ':' + p.prog.toFixed(3) + (p.quarters ? 'q' : '') + (p.fort ? 'f' + Math.round(p.fortHp) : '') + (p.work ? p.work.kind + p.work.ticks : '')).join(',') + '|' + state.sides.map(sd => sd.res.toFixed(2) + JSON.stringify(sd.tech) + sd.away + (sd.research ? sd.research.tech + sd.research.ticks : '')).join(',');
}
