// Screen, touch input and drawing for the battle prototype. All game rules live
// in sim.mjs; this file only turns taps into orders and state into pictures.
import * as Music from './music.mjs';
// Sound plays even with the phone's silent switch on (Ben, 2026-12-15); Settings is where it is turned off.
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
import {
  createGame, step, TYPES, TICK_HZ, DT, MAPS, DEFAULT_MAP, HOME_GRACE, freePoint, route, walkDistance, groundLevel, walled, levelAt, aliveModels, rangeOf, strength, angDiff, maxShield,
  goalMet, POST_KINDS, POST_RADIUS, COST, TECH, MAX_BATTALIONS, CAPTURE_TIME, BUILD_TIME, RESEARCH_TIME, setUp, battalions, whyNotBuild, whyNotResearch, techCost, whyNotRefit, refitCost, WORKS, fortMax, whyNotWork, workCost, battalionLimit, postGuns, canHit, flies,
} from './sim.mjs';
import { createSwarm } from './swarm.mjs';
import { generateMap, generateSkirmish, SIZES, PLANETS, SQUARE } from './mapgen.mjs';
import { createRival } from './rival.mjs';
import { MISSIONS, WORLDS, FILMS, missionGame } from './missions.mjs';
import { sightGrid, seesPoint, seesUnit } from './vision.mjs';
import { KINDS as ART } from './art.mjs';      // which kinds the art can draw; anything else falls back to blocks
import { ic } from './icons.mjs';      // pictures for buttons (art session)
import * as Sound from './sound.mjs';      // sound effects (sound session); silent when Sound is off
import * as Drawn from './drawn.mjs';      // the drawn look (art session); used only when Look is "drawn"

const BUILD = 'alpha test 6';
// How one finger on empty ground behaves. 'two': a drag draws a selection box and
// the map is scrolled with two fingers. 'one': a drag scrolls the map and a box
// needs hold-then-drag. Ben is trying both; the choice is kept on the device.
const SCROLL_DEFAULT = 'two';
let scrollMode = SCROLL_DEFAULT;
try { const v = localStorage.getItem('rts.scroll'); if (v === 'one' || v === 'two') scrollMode = v; } catch {}
const scrollWords = () => (scrollMode === 'one'
  ? { map: 'Drag to scroll, pinch to zoom', box: 'To box-select, hold a finger down, then drag.', hint: 'Drag to scroll the map, pinch to zoom. Hold, then drag, to box-select.', label: 'one finger' }
  : { map: 'Two fingers scroll, a pinch zooms', box: 'Drag across the ground to box-select.', hint: 'Two fingers scroll the map, a pinch zooms. Drag on the ground to box-select.', label: 'two fingers' });
// How the battle is drawn: 'drawn' (the art in art.mjs, through drawn.mjs) or 'blocks' (the plain shapes below).
let look = 'drawn';
try { const v = localStorage.getItem('rts.look'); if (v === 'blocks' || v === 'drawn') look = v; } catch {}
// Fog of war: on unless switched off on the card; kept on the device.
let siegeCarry = true;
try { if (localStorage.getItem('rts.siege') === 'stay') siegeCarry = false; } catch {}
// Fog of war: off, on (ground known, enemies hidden) or unexplored (ground black until seen; routes use only what has been found).
let fog = true, dark = true;      // a device with nothing saved gets unexplored
try { const v = localStorage.getItem('rts.fog'); if (v === 'off') fog = false; if (v === 'on' || v === 'off') dark = false; } catch {}
// Two kinds of game. Campaign: you against the ferals, who hold the map. Skirmish: up to three computer sides,
// mechs or ferals, everyone starting with a home and nothing else on a map nobody knows.
let mode = 'campaign', rivals = ['feral'];
try { if (localStorage.getItem('rts.mode') === 'skirmish') mode = 'skirmish'; const v = localStorage.getItem('rts.rivals'); if (/^[mf]{1,3}$/.test(v || '')) rivals = [...v].map(c => (c === 'f' ? 'feral' : 'mech')); } catch {}
// How strong the computer sides in a skirmish are: a multiplier on what their stations pay (and on how fast a feral nest breeds).
const LEVELS = { easy: { name: 'Easy', edge: 0.7, blurb: 'rivals earn 30% less' }, normal: { name: 'Normal', edge: 1, blurb: 'same income as you' }, hard: { name: 'Hard', edge: 1.35, blurb: 'rivals earn 35% more' } };
let level = 'normal';
try { const v = localStorage.getItem('rts.level'); if (LEVELS[v]) level = v; } catch {}
let soundOn = true;
try { if (localStorage.getItem('rts.sound') === 'off') soundOn = false; } catch {}
const saveRivals = () => { try { localStorage.setItem('rts.rivals', rivals.map(r => r[0]).join('')); } catch {} };
const fogPref = () => { fog = true; dark = true; try { const v = localStorage.getItem('rts.fog'); if (v === 'off') fog = false; if (v === 'on' || v === 'off') dark = false; } catch {} };
// Which map to play; kept on the device like the scrolling choice.
const MAP_NAMES = ['random', ...Object.keys(MAPS).filter(n => !MAPS[n].retired)];      // a new map each game, or one of the hand-made ones (the older maps are no longer offered)
// Size and planet for generated maps, kept on the device.
let mapSize = 'medium', mapPlanet = 'mars';
try { const a = localStorage.getItem('rts.size'), b = localStorage.getItem('rts.planet'); if (SIZES[a]) mapSize = a; if (PLANETS[b]) mapPlanet = b; } catch {}
const mapInfo = () => (mode === 'skirmish'
  ? { name: 'skirmish', blurb: '', terrain: true, w: rivals.length > 1 ? SQUARE[mapSize] : SIZES[mapSize].w, h: rivals.length > 1 ? SQUARE[mapSize] : SIZES[mapSize].h }
  : mapName === 'random'
  ? { name: 'new every game', blurb: 'Plateaus, chasms and stations laid out fresh each time. Try it with fog set to unexplored.', terrain: true, w: SIZES[mapSize].w, h: SIZES[mapSize].h }
  : MAPS[mapName]);
let mapName = MAP_NAMES[0];
try { const v = localStorage.getItem('rts.map'); if (MAP_NAMES.includes(v)) mapName = v; } catch {}
const HOLD_MS = 600;                 // hold this long on the ground for a march order; it is sent the moment the ring fills, finger still down
const HUMAN = 0, FOE = 1;      // FOE: in taps, anybody who is not you
const feralSide = i => !!(battle && battle.sides[i] && battle.sides[i].hasCore);
const SIDE_NAMES = ['Blue', 'Orange', 'Green', 'Violet'];
const sideName = i => `${SIDE_NAMES[i] || 'Side ' + i} ${feralSide(i) ? 'ferals' : 'mechs'}`;
const plain = type => look !== 'drawn' || !ART[type];      // draw this kind as blocks
const COLORS = ['#58c4f6', '#ff7a4d', '#7bd66a', '#c58cf2'];
const INFO = {
  line: 'Tough, with a shield wall at the front. Short range. Weak when hit from the side or behind.',
  siege: 'Very long range, but must be set up to fire and cannot hit anything close. Moving means packing up first.',
  flanker: 'Fast and light. Deadly against siege mechs and from behind. Loses a head-on fight.',
  sentinel: 'Flak walkers. Long reach and deadly against anything that flies. Cannot shoot at the ground at all, so keep them behind your line.',
  skiff: 'Light gunships. They fly over cliffs and chasms and are the only battalion that fires while moving (use March to strafe past). Double damage against anything in the air: send them after strikers and drakes. Fragile. Cannot take stations.',
  striker: 'Bombers. Tap an enemy on the ground: they fly in, drop one load that hits hardest in the middle, go home to a skyport or the landing site to rearm, and come again. One pass hurts a battalion; it takes several to finish it. No guns of their own; sentinels and skiffs tear them up.',
  harrier: 'The fastest ferals. They fly wherever they go and land to bite. In the air only line mechs, sentinels and skiffs can hit them; once down, everything can.',
  drake: 'Flyers that stay up and spit at air and ground. Siege mechs and flankers cannot touch them: bring sentinels, skiffs or line mechs.',
  climber: 'Mid-weight biters that walk straight over cliffs and chasms. High ground does not keep them out.',
  grazer: 'Small, fast and many. They run in and bite, even on the move. Weak one by one; dangerous once they get around you.',
  hauler: 'Huge and slow, with thick armour at the front. They crush whatever they reach.',
  tender: 'Stand back and spit from a distance, outranging everything of yours except siege mechs. Fragile up close.',
  nest: 'Keeps producing ferals. Destroy it to win. It cannot fight back.',
};
const POST_INFO = {
  base: 'Builds new battalions. Pays 1.5 a second. Its guns fire on ferals that come close, but a raid still needs your help. If the ferals hold it for 45 seconds, the battle is lost.',
  pump: 'Pays 2 supplies a second to whoever holds it.',
  foundry: 'A forward base: builds battalions right here, and the only place that builds sentinels. Pays 0.5 a second. While the ferals hold it, the nest breeds climbers.',
  skyport: 'Builds skiffs and strikers, and strikers rearm here. Pays 0.5 a second. While the ferals hold it, the nest breeds harriers and drakes.',
  lab: 'Lets you research upgrades for every battalion. Pays 0.5 a second.',
};
const NEUTRAL = '#8a8f98';
const GLYPH = {
  line: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6"><rect x="-11" y="-9" width="6" height="6"/><rect x="-3" y="-9" width="6" height="6"/><rect x="5" y="-9" width="6" height="6"/><rect x="-11" y="2" width="6" height="6"/><rect x="-3" y="2" width="6" height="6"/><rect x="5" y="2" width="6" height="6"/></g></svg>',
  siege: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6" stroke="#58c4f6" stroke-width="2"><rect x="-11" y="0" width="6" height="7"/><rect x="-3" y="0" width="6" height="7"/><rect x="5" y="0" width="6" height="7"/><path d="M-8 0V-10M0 0V-10M8 0V-10"/></g></svg>',
  flanker: '<svg width="26" height="26" viewBox="-13 -13 26 26"><g fill="#58c4f6"><path d="M0 -12l4 7h-8z"/><path d="M-7 -3l4 7h-8z"/><path d="M7 -3l4 7h-8z"/><path d="M0 5l4 7h-8z"/></g></svg>',
};

const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const stage = $('stage');

let battle, ai, phase = 'intro', paused = false;
let sel = [], inspected = null, drag = null, press = null, march = false, lastTap = { id: -1, t: 0 };
let outbox = [], effects = [], wrecks = [], lastAlert = {}, kills = 0;
let MAP = mapInfo(), panelPost = null, alerts = new Map(), lastHtml = '';
// The camera: `sc` screen pixels per map unit, centred on (cx, cy).
let view = { sc: 0, cx: MAP.w / 2, cy: MAP.h / 2, dpr: 1, w: 1, h: 1, base: 1, min: 1, max: 1 };
const touches = new Map();
let gesture = null, swallow = false, mmDrag = false;
let acc = 0, last = performance.now(), alpha = 1, frameNo = 0, raidSeen = 0;
const routes = new Map();

// ---------- layout ----------
const BIG_PX = 6.2;      // points per map unit at the usual zoom on a big screen (a phone is about 4.7)
function resize() {
  const r = stage.getBoundingClientRect();
  view.dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(r.width * view.dpr);
  canvas.height = Math.round(r.height * view.dpr);
  view.w = r.width; view.h = r.height;
  // The usual zoom: about 78 map units across a phone held upright. A bigger screen (a tablet) does not blow
  // that up: past BIG_PX points to the map unit it shows more of the map instead.
  view.big = Math.min(r.width, r.height) >= 520;
  view.base = Math.min((r.width - 12) / 78, (r.height - 12) / 60, BIG_PX);
  view.min = Math.min(r.width / (MAP.w + 8), r.height / (MAP.h + 8));       // zoomed right out: the whole map
  view.max = view.base * 2.2;
  if (!view.sc) view.sc = view.base;
  clampCam();
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const OVERSCROLL = 0.3;
const PINCH_START = 0.15, PINCH_PX = 28;      // two fingers only start zooming once their spacing has changed by this share and this many pixels
function clampCam() {
  view.sc = clamp(view.sc, view.min, view.max);
  // The view may run past the map by 30% of the screen on every side, so scrolling
  // does not stop dead with the map's edge at the screen's edge.
  const vw = view.w / view.sc, vh = view.h / view.sc, mx = vw * OVERSCROLL, my = vh * OVERSCROLL;
  view.cx = clamp(view.cx, Math.min(MAP.w / 2, vw / 2 - mx), Math.max(MAP.w / 2, MAP.w - vw / 2 + mx));
  view.cy = clamp(view.cy, Math.min(MAP.h / 2, vh / 2 - my), Math.max(MAP.h / 2, MAP.h - vh / 2 + my));
}
function lookAt(x, y) { view.cx = x; view.cy = y; clampCam(); }
const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const worldOf = l => ({ x: (l.x - view.w / 2) / view.sc + view.cx, y: (l.y - view.h / 2) / view.sc + view.cy });
const screenOf = p => ({ x: (p.x - view.cx) * view.sc + view.w / 2, y: (p.y - view.cy) * view.sc + view.h / 2 });
// The mini-map sits in the top right corner of the battlefield.
function miniRect() { const h = view.big ? Math.min(210, view.h * 0.3) : 124, w = h * MAP.w / MAP.h; return { x: view.w - w - 6, y: 6, w, h, k: h / MAP.h }; }
function lookFromMini(l) { const r = miniRect(); lookAt((l.x - r.x) / r.k, (l.y - r.y) / r.k); }
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
new ResizeObserver(resize).observe(stage);

const toWorld = e => worldOf(local(e));

// ---------- game flow ----------
// What you can see right now (fog of war). `sight` is the picture of seen ground, `known` the ground seen at
// any time this battle, `seen` the enemy battalions and packs in view, `lastOwner` who held each station when
// you last saw it. None of it touches the rules: it only decides what is drawn and what a tap can reach.
let sight = null, known = null, seen = new Set(), lastOwner = [], fogPic = null, nestFound = new Set();
function look4() {
  if (!battle) return;
  sight = sightGrid(battle, HUMAN);
  if (!known || known.length !== sight.vis.length) { known = new Uint8Array(sight.vis.length); lastOwner = battle.posts.map(p => p.owner); nestFound = new Set(); fogPic = null; }
  seen = new Set();
  for (const u of battle.units) {
    if (!u.alive || u.side === HUMAN) continue;
    if (!fog || seesUnit(battle, sight, HUMAN, u)) { seen.add(u.id); if (TYPES[u.type].structure) nestFound.add(u.id); }
    else if (TYPES[u.type].structure && nestFound.has(u.id)) seen.add(u.id);          // a nest, once found, stays on the map
  }
  for (const p of battle.posts) if (!fog || p.owner === HUMAN || seesPoint(sight, p.x, p.y)) lastOwner[p.id] = p.owner;
  if (!fog) return;
  if (!fogPic) { fogPic = document.createElement('canvas'); fogPic.width = sight.cols; fogPic.height = sight.rows; fogPic.img = fogPic.getContext('2d').createImageData(sight.cols, sight.rows); }
  const d = fogPic.img.data;
  for (let i = 0; i < known.length; i++) { if (sight.vis[i]) known[i] = 1; d[i * 4 + 3] = sight.vis[i] ? 0 : known[i] ? 105 : dark ? 255 : 178; }
  fogPic.getContext('2d').putImageData(fogPic.img, 0, 0);
}
const hidden = u => fog && u.side !== HUMAN && !seen.has(u.id);
const inSight = (x, y) => !fog || !sight || seesPoint(sight, x, y);
const ownerShown = p => (fog && lastOwner.length ? lastOwner[p.id] : p.owner);

function newBattle() {
  if (updateReady) { location.reload(); return; }      // a newer version arrived during the last battle
  const seed = (Date.now() & 0x7fffffff) || 1;
  const job = mode === 'mission' && mission ? missionGame(mission) : null;
  const skirmish = job ? job.skirmish : mode === 'skirmish';
  if (skirmish || job) fog = dark = true; else fogPref();      // in a skirmish, and in every mission, nobody knows the ground
  battle = job ? createGame({ seed, map: job.map, siegeCarry, ...job.options }) : skirmish ? createGame({ seed, map: generateSkirmish(seed, { sides: ['mech', ...rivals], size: mapSize, planet: mapPlanet }), siegeCarry, explore: true, edge: [1, ...rivals.map(() => LEVELS[level].edge)] })
    : createGame({ seed, map: mapName === 'random' ? generateMap(seed, { size: mapSize, planet: mapPlanet }) : mapName, siegeCarry, explore: fog && dark });
  raidSeen = 0; routes.clear();
  MAP = battle.map; panelPost = null; alerts = new Map(); touches.clear(); gesture = null; swallow = mmDrag = false;
  const home = battle.posts.find(p => p.owner === HUMAN) || { x: MAP.w / 2, y: MAP.h };
  resize(); view.sc = view.base; lookAt(home.x, home.y - 22);
  if (skirmish) { const minds = battle.sides.slice(1).map(sd => createRival(sd.id)); ai = b => minds.flatMap(m => m(b)); } else ai = createSwarm(FOE, { passive: !!(job && job.passive) });
  battle.mission = job ? mission : null;      // screen-side note only: the rules never read it
  $('foeName').textContent = skirmish ? 'Rivals' : nestOf() ? 'Nest' : 'Ferals';
  kills = 0;
  sel = []; inspected = drag = press = null; march = false; outbox = []; effects = []; wrecks = []; lastAlert = {};
  paused = false; acc = 0; alpha = 1;
  phase = 'playing';
  $('overlay').classList.add('off'); closeMenu();
  $('pause').textContent = 'Pause';
  $('pausedTag').style.display = 'none';
  known = null; look4();
  updateTop(); updateBottom();
  if (job) setTimeout(() => toast(mission.aim), 600);
}

const nestOf = () => battle.units.find(u => TYPES[u.type].core);

// ---------- menus: home, campaign, skirmish, settings, how to play ----------
// One full-screen layer (#menu in index.html). Every control carries data-go (move to a screen or do something)
// or data-set / data-val (change a choice); one click handler below serves them all. Pictures are optional files
// in /img (home, campaign, skirmish, mars, ice .jpg): where one is missing a painted backdrop from the style sheet shows.
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const seg = (key, cur, opts, cls = '') => `<div class="seg ${cls}">${opts.map(([v, label, sub]) => `<button data-set="${key}" data-val="${v}" class="${v === cur ? 'on ' : ''}${cls ? 'pic-' + v : ''}"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
let screen = 'home', menuFrom = 'home', testOpts = false;
// Campaign progress, kept on the device: which missions are won (best time in seconds) and the two choices made.
let mission = null, progress = { won: {}, garden: null, ending: null }, unlockAll = false;
try { const v = JSON.parse(localStorage.getItem('rts.campaign') || 'null'); if (v && v.won) progress = { won: v.won, garden: v.garden || null, ending: v.ending || null }; } catch {}
const saveProgress = () => save('rts.campaign', JSON.stringify(progress));
const open = i => unlockAll || i === 0 || progress.won[MISSIONS[i - 1].id] !== undefined;
const nextUp = () => MISSIONS.find((m, i) => open(i) && progress.won[m.id] === undefined) || null;
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const worldClose = w => { const c = WORLDS[w].close; return typeof c === 'string' ? c : c[w === 1 ? progress.garden || 'spared' : progress.ending || 'core']; };
const picStyle = (name, fallback) => `background-image:linear-gradient(180deg, rgba(13,16,22,.05) 30%, rgba(13,16,22,.92)), var(--img-${name}, ${fallback})`;
// Films: a short clip over its still, the Commander's log spoken over it (when Sound is on) and written under it.
// A film that will not load simply leaves its still showing. Tap a film to see it again.
const filmFor = (m, slot) => FILMS.find(f => f[slot] === m.id && (!f.when || f.when === (m.world === 1 ? progress.garden : progress.ending))) || null;
const filmBox = (f, label) => `
    <div class="still film" data-film="${f.id}" style="${picStyle(f.from, WORLD_BACK[0])}"><video src="/film/${f.id}.mp4" poster="/img/${f.from}.jpg" playsinline preload="auto"></video><span>${label}</span></div>
    <div class="said">${f.say.map(([who, t]) => `<p class="${who === 'o' ? 'over' : ''}">${t}</p>`).join('')}</div>`;
let voice = null;
function stopFilm() { if (voice) { voice.stop(); voice = null; } }
function playFilm(root) {
  stopFilm();
  const box = root.querySelector('[data-film]'); if (!box) return;
  const v = box.querySelector('video');
  v.onerror = () => v.remove();
  let run = 0;
  const go = () => {
    stopFilm();
    const me = ++run, alive = () => me === run && v.isConnected;
    const fade = soundOn ? Music.under(v) : null;      // the film's own sound, quiet under the voice
    v.muted = !soundOn; v.currentTime = 0;
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    // The film repeats, each pass dissolving into the next, until the Commander has finished; then it plays out and holds (Music.reel).
    let talking = soundOn;
    Music.reel(v, fade, alive, () => talking);
    if (soundOn) { const a = voice = Music.speak(`/film/${box.dataset.film}.m4a`); a.ready.then(d => { if (voice !== a) return; if (!(d > 0)) talking = false; else setTimeout(() => { if (voice === a) talking = false; }, d * 1000); }); }
  };
  box.onclick = go; go();
}
const WORLD_BACK = ['linear-gradient(170deg, #b3552e, #5a2c1c 70%, #2a1712)', 'linear-gradient(170deg, #d9a441, #8a4a1c 65%, #2a1a10)', 'linear-gradient(170deg, #9fc3d6, #4d6f86 70%, #1c2a36)'];
for (const n of ['home', 'campaign', 'skirmish', 'mars', 'ice', 'venus', ...MISSIONS.map(m => m.id), ...new Set(FILMS.map(f => f.from))]) { const im = new Image(); im.onload = () => document.documentElement.style.setProperty('--img-' + n, `url(/img/${n}.jpg)`); im.src = `/img/${n}.jpg`; }
const head = title => `<div class="mhead"><button data-go="back">&lsaquo; Back</button><h1>${title}</h1></div>`;
const sizeRow = () => `<h2>Map size</h2>` + seg('size', mapSize, Object.keys(SIZES).map(k => [k, SIZES[k].name, mode === 'skirmish' ? '' : `${k === 'small' ? 6 : k === 'medium' ? 7 : 8} stations`]));
const planetRow = () => `<h2>World</h2>` + seg('planet', mapPlanet, Object.keys(PLANETS).map(k => [k, PLANETS[k].name, k === 'mars' ? 'plateaus and ramps' : k === 'venus' ? 'broken, cracked ground' : 'pillars and cracks']), 'pics');
const FB_KINDS = [['bug', 'Something broke (a bug)'], ['confusing', 'Confusing or hard to use'], ['balance', 'Too easy or too hard'], ['idea', 'An idea or a wish'], ['other', 'Something else']];
let fbSent = false;
async function sendFeedback() {
  const text = $('fbtext').value.trim(), msg = $('fbmsg');
  if (!text) { msg.textContent = 'Write a few words first.'; return; }
  msg.textContent = 'Sending...';
  try {
    const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      kind: $('fbkind').value, text, build: BUILD,
      device: `${/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'computer'} ${innerWidth}x${innerHeight}${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ' app' : ''}` }) });
    if (!r.ok) throw new Error((await r.json()).error || 'failed');
    fbSent = true; if (screen === 'feedback') redrawMenu();
  } catch (e) { if ($('fbmsg')) $('fbmsg').textContent = /first|tomorrow/.test(e.message) ? e.message : 'Could not send. Check your connection and try again.'; }
}
const SCREENS = {
  // The title card, shown once when the app opens (Ben, 2026-12-15: option A of /enter.html). Its job is to get the first touch:
  // an iPhone lets no sound start before one. The whole screen is the button.
  enter: () => `
    <div class="hero pic-home" data-go="home" data-quiet><video class="back" src="/film/home.mp4" autoplay muted playsinline></video><div class="brand"><h1>RECLAIM</h1><p>The terraformers went rogue and took the solar system. Reclaim it for humanity.</p><p class="tap">Tap to begin</p><p class="best">Best with sound</p></div></div>`,
  home: () => `
    <div class="hero pic-home"><video class="back" src="/film/home.mp4" autoplay muted playsinline></video><div class="brand"><h1>RECLAIM</h1><p>The terraformers went rogue and took the solar system. Reclaim it for humanity.</p></div></div>
    <div class="tiles">
      <button class="tile pic-campaign" data-go="campaign"><b>Campaign</b><span>The ferals hold the planet. Land, take their stations, destroy the nest.</span></button>
      <button class="tile pic-skirmish" data-go="skirmish"><b>Skirmish</b><span>One to three rivals, mechs or ferals, on ground nobody has seen.</span></button>
    </div>
    <div class="row"><button data-go="how">How to play</button><button data-go="settings">Settings</button></div>
    <button class="alpha" data-go="feedback"><b>This is an alpha test</b><span>I'd love your feedback. Tap here to send some.</span></button>
    <div class="small" data-go="test">${BUILD}</div>`,
  feedback: () => head('Feedback') + (fbSent ? `
    <p class="fbthanks">Sent. Thank you, that really helps.</p>
    <div class="row"><button data-go="feedback">Send another</button><button data-go="back">Done</button></div>` : `
    <p class="note">This is an early build and every note gets read. A sentence is plenty.</p>
    <h2>What is it about?</h2>
    <select id="fbkind">${FB_KINDS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
    <h2>Your note</h2>
    <textarea id="fbtext" rows="6" maxlength="2000" placeholder="What happened, or what you would change"></textarea>
    <p class="note" id="fbmsg"></p>
    <button class="start" data-go="sendfb">Send</button>`),
  campaign: () => head('Campaign') + WORLDS.map((w, wi) => `
    <div class="world" style="${picStyle(w.key, WORLD_BACK[wi])}"><b>${w.name}</b><span>${w.tag}</span></div>`
    + MISSIONS.map((m, i) => (m.world !== wi ? '' : `<button class="mrow ${progress.won[m.id] !== undefined ? 'won' : open(i) ? 'next' : 'shut'}" ${open(i) ? `data-mission="${i}"` : 'disabled'}><i>${i}</i><b>${m.name}</b><small>${progress.won[m.id] !== undefined ? 'won · ' + mmss(progress.won[m.id]) : open(i) ? 'ready' : 'locked'}</small></button>`)).join('')).join('') + `
    <h2>Or</h2>
    <div class="row"><button data-go="open">Open battle: one nest, fresh ground</button></div>`,
  brief: () => { const i = MISSIONS.indexOf(mission), m = mission, w = WORLDS[m.world], first = MISSIONS.findIndex(q => q.world === m.world) === i;
    const film = filmFor(m, 'before');
    return head(`${i} · ${m.name}`) + (film ? filmBox(film, `${w.name} · ${w.tag}`) : `
    <div class="still" style="${picStyle(m.id, WORLD_BACK[m.world])}"><span>${w.name} · ${w.tag}</span></div>
    ${first ? `<p class="story">${w.open}</p>` : ''}`) + `
    <p class="brief">${m.brief}</p>
    <div class="aim"><b>To win</b>${m.aim}</div>
    <button class="start" data-go="start">${m.skirmish ? 'Start' : 'Land'}</button>`; },
  open: () => head('Open battle') + `
    <div class="banner pic-campaign"><p>You land at the bottom of the map. The nest is at the top and it never stops breeding. <b>Destroy it to win.</b></p></div>
    <h2>Ground</h2>` + seg('map', mapName, MAP_NAMES.map(n => (n === 'random' ? [n, 'New ground', 'different every game'] : [n, MAPS[n].name, 'a fixed map'])))
    + (mapName === 'random' ? planetRow() + sizeRow() : '') + `
    <button class="start" data-go="start">Land</button>`,
  skirmish: () => head('Skirmish') + `
    <div class="banner pic-skirmish"><p>Everyone starts with one home on ground nobody knows. <b>Last side standing wins.</b></p></div>
    <h2>Rivals</h2>` + [0, 1, 2].map(i => `<div class="rival" style="--c:${COLORS[i + 1]}"><span>${SIDE_NAMES[i + 1]}</span>${[['mech', 'Mechs', 'line'], ['feral', 'Ferals', 'grazer'], ['off', 'None', '']].map(([v, label, pic]) => !i && v === 'off' ? `<button disabled class="na" data-quiet><b>None</b></button>` : `<button data-rival="${i}" data-val="${v}" class="${(rivals[i] || 'off') === v ? 'on' : ''}">${pic ? ic(pic) : ''}<b>${label}</b></button>`).join('')}</div>`).join('') + `
    <h2>Rivals' strength</h2>` + seg('level', level, Object.keys(LEVELS).map(k => [k, LEVELS[k].name, LEVELS[k].blurb]))
    + planetRow() + sizeRow() + `
    <button class="start" data-go="start">Start</button>`,
  settings: () => head('Settings') + `
    <h2>Scrolling the map</h2>` + seg('scroll', scrollMode, [['two', 'Two fingers', 'one finger drags a selection box'], ['one', 'One finger', 'hold, then drag, for a box']]) + `
    <h2>Siege mechs after a fight</h2>` + seg('siege', siegeCarry ? 'carry' : 'stay', [['carry', 'Carry on', 'pack up and go on to where you sent them'], ['stay', 'Stay put', 'stay where they first set up']])
    + (menuFrom === 'pause' ? `<p class="note">A change to the siege rule starts with your next game.</p>` : '') + `
    <h2>Sound</h2>` + seg('sound', soundOn ? 'on' : 'off', [['on', 'On'], ['off', 'Off']])
    + `<h2>Music</h2>` + seg('music', musicOn ? 'on' : 'off', [['on', 'On'], ['off', 'Off']])
    + (!testOpts ? '' : `
    <h2>Test options</h2>
    <p class="note">For trying things out; not part of the game.</p>` + seg('fog', !fog ? 'off' : dark ? 'dark' : 'on', [['dark', 'Unexplored', 'campaign fog'], ['on', 'Ground known'], ['off', 'No fog']]) + seg('look', look, [['drawn', 'Drawn look'], ['blocks', 'Blocks']]) + seg('unlock', unlockAll ? 'on' : 'off', [['off', 'Missions in order'], ['on', 'All missions open']]) + `
    <div class="row"><a href="/style.html">Art gallery</a><a href="/sound.html">Sound board</a></div>`) + `
    <div class="small" data-go="test">${BUILD}</div>`,
  how: () => head('How to play') + `<div class="how">
    <h2>The aim</h2>
    <p><b>Campaign:</b> destroy the ferals' nest. You lose if every battalion falls, if 20 minutes pass, or if the ferals hold your landing site for ${HOME_GRACE} seconds. They will raid it.</p>
    <p><b>Skirmish:</b> be the last side standing. A mech side is out when its landing site is destroyed; a feral side when its nest is. Tap either to attack it.</p>
    <h2>Giving orders</h2>
    <p>Tap one or more of your battalions, then tap the ground, an enemy or a station. Tap a battalion again to drop it; double-tap one to pick every battalion of that kind on screen; double-tap the ground to deselect.</p>
    <p><b>Advance</b> (a tap) stops to fight anything met on the way. <b>March</b> (hold your finger on the ground until the ring fills) never stops. <b>Stop</b> halts them where they stand.</p>
    <p>Battalions shoot by themselves at whatever comes into range. You can pause and look around, but orders wait until you resume.</p>
    <h2>The map</h2>
    <p>${scrollWords().hint} Tap the small map to jump. Red arrows at the edge point at fights out of view.</p>
    <p>Ground you have not seen is black. <b>High ground</b> can only be reached by a <b>ramp</b>; from it you shoot further and take less from below. Nobody crosses a <b>chasm</b>. Battalions find their own way round; shots pass over everything.</p>
    <h2>Stations and supplies</h2>
    <p>Stand on a station for ${CAPTURE_TIME} seconds with no enemy near to take it. Stations pay <b>supplies</b>; in the campaign each one you take also slows the nest.</p>
    <p>Supplies build battalions (landing site, foundry, skyport), research upgrades at the lab, and <b>refit</b> a damaged battalion at any station you hold (a gold + marks one that can). Any station can also take <b>quarters</b> (room for another battalion) and <b>guns</b>. Tap a station's name tag, or its tile in the bottom row.</p>
    <h2>Your battalions</h2>
    <ul>${['flanker', 'line', 'siege', 'sentinel', 'skiff', 'striker'].map(k => `<li>${ic(k)}<span><b>${TYPES[k].name || k}</b> ${INFO[k]}</span></li>`).join('')}</ul>
    <h2>The ferals</h2>
    <ul>${['grazer', 'hauler', 'tender', 'climber', 'harrier', 'drake'].map(k => `<li>${ic(k)}<span><b>${TYPES[k].name || k}</b> ${INFO[k]}</span></li>`).join('')}</ul>
    <h2>Damage</h2>
    <p>Shields come back by themselves after ${5} quiet seconds. What is underneath does not: lost mechs and armour return only with a refit, and a landing site's hull is never repaired.</p>
  </div>`,
};
// Music and map ambience (public/game/music.mjs). Menu music on the menu screens, a rotation of quieter tracks during a game, wind and ground sounds of the world during a game. Silent on briefings (films and the Commander) and in the background.
// Music has its own switch (rts.music); ambience follows Sound.
let musicOn = true; try { if (localStorage.getItem('rts.music') === 'off') musicOn = false; } catch {}
// Which world a game is on: the mission's, else the map's own tint (Venus, ice), else Mars. Decides the ground tint, the music and the ambience.
const planetOf = b => (!b ? null : b.mission ? ['mars', 'venus', 'ice'][b.mission.world] : b.tint === 'ice' || b.tint === 'venus' ? b.tint : 'mars');
function tune() {
  const menu = !$('menu').classList.contains('off'), game = !!battle && (phase === 'playing' || phase === 'over'), brief = menu && screen === 'brief';
  const world = planetOf(battle);
  if (document.hidden || brief) return Music.set({});
  Music.set({ world, music: !musicOn ? null : game ? 'game' : menu ? 'menu' : null, ambience: soundOn && game && !paused ? world : null });
}
document.addEventListener('pointerdown', () => setTimeout(tune, 0), true);
document.addEventListener('touchend', tune, true);      // an iPhone starts sound only from inside a finished touch, not from a timer
document.addEventListener('click', tune, true);
document.addEventListener('visibilitychange', tune);
setInterval(tune, 700);
function showMenu(s) {
  screen = s;
  mode = s === 'open' ? 'campaign' : s === 'skirmish' ? 'skirmish' : s === 'brief' ? 'mission' : mode;
  const m = $('menu');
  m.innerHTML = `<div class="minner s-${s}">${SCREENS[s]()}</div>`;
  m.classList.remove('off'); m.scrollTop = 0;
  $('overlay').classList.add('off');
  playFilm(m); tune();
  const hv = m.querySelector('video.back');      // the home film pushes in, so a plain loop jumps: fade it out to the still behind it (its own first frame), start again, fade in
  if (hv) { hv.ontimeupdate = () => { if (hv.duration - hv.currentTime < 1.3) hv.style.opacity = 0; }; hv.onended = () => { hv.currentTime = 0; hv.play().catch(() => {}); setTimeout(() => { hv.style.opacity = 1; }, 250); }; }
}
const redrawMenu = () => { const m = $('menu'), y = m.scrollTop; m.innerHTML = `<div class="minner s-${screen}">${SCREENS[screen]()}</div>`; m.scrollTop = y; };
const closeMenu = () => { stopFilm(); $('menu').innerHTML = ''; $('menu').classList.add('off'); tune(); };
const showIntro = () => { menuFrom = 'home'; showMenu('home'); };
$('menu').addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-set],[data-rival],[data-mission]');
  if (!b) return;
  if (b.dataset.mission !== undefined) { mission = MISSIONS[Number(b.dataset.mission)]; return showMenu('brief'); }
  if (b.dataset.rival !== undefined) {
    const slots = [0, 1, 2].map(i => rivals[i] || 'off'); slots[Number(b.dataset.rival)] = b.dataset.val;
    rivals = slots.filter(v => v !== 'off'); saveRivals(); return redrawMenu();
  }
  const v = b.dataset.val;
  switch (b.dataset.set) {
    case 'map': mapName = v; save('rts.map', v); return redrawMenu();
    case 'size': mapSize = v; save('rts.size', v); return redrawMenu();
    case 'planet': mapPlanet = v; save('rts.planet', v); return redrawMenu();
    case 'level': level = v; save('rts.level', v); return redrawMenu();
    case 'scroll': scrollMode = v; save('rts.scroll', v); if (battle) updateBottom(); return redrawMenu();
    case 'siege': siegeCarry = v === 'carry'; save('rts.siege', v); return redrawMenu();
    case 'music': musicOn = v === 'on'; save('rts.music', v); tune(); return redrawMenu();
    case 'sound': soundOn = v === 'on'; save('rts.sound', v); if (window.__sound) window.__sound.setEnabled(soundOn); tune(); return redrawMenu();
    case 'fog': fog = v !== 'off'; dark = v === 'dark'; save('rts.fog', v); if (battle) look4(); return redrawMenu();
    case 'look': look = v; save('rts.look', v); return redrawMenu();
    case 'unlock': unlockAll = v === 'on'; return redrawMenu();
  }
  switch (b.dataset.go) {
    case 'back': return menuFrom === 'pause' && (screen === 'settings' || screen === 'how') ? closeMenu() : showMenu(screen === 'brief' || screen === 'open' ? 'campaign' : 'home');
    case 'test': testOpts = !testOpts; return screen === 'settings' ? redrawMenu() : showMenu('settings');
    case 'sendfb': return sendFeedback();
    case 'feedback': fbSent = false; return showMenu('feedback');
    case 'start': closeMenu(); return newBattle();
    default: return showMenu(b.dataset.go);
  }
});
// The result cards: play the same kind of game again, or go home.
function wireCard() {
  $('go').onclick = newBattle;
  $('home').onclick = () => { if (updateReady) { location.reload(); return; } if (battle && battle.mission) { menuFrom = 'home'; showMenu('campaign'); } else showIntro(); };
  if ($('next')) $('next').onclick = () => { if (updateReady) { location.reload(); return; } mission = MISSIONS[Number($('next').dataset.i)]; menuFrom = 'home'; showMenu('brief'); };
}


function showSkirmishResult() {
  const w = battle.winner, me = battle.sides[HUMAN];
  const title = w === HUMAN ? 'Victory' : w === -1 ? 'Draw' : 'Defeat';
  const why = w === HUMAN ? 'You are the last side standing.' : me.out || me.away >= HOME_GRACE * TICK_HZ ? 'Your landing site was destroyed.' : w === -1 ? 'Time ran out with nobody ahead.' : w === null ? 'You are out.' : `Time ran out and ${sideName(w)} were strongest.`;
  const rows = battle.sides.filter(sd => sd.id !== HUMAN).map(sd => `<span style="color:${COLORS[sd.id]}">${sideName(sd.id)}</span>: ${sd.out || (battle.winner !== null && battle.winner !== sd.id && battle.sides.filter(o => !o.out).length <= 2 && battle.winner === HUMAN) ? 'out' : `${battle.posts.filter(p => p.owner === sd.id).length} stations`}`).join(' · ');
  $('card').innerHTML = `
    <h1>${title}</h1>
    <p>${why} The battle lasted ${clock(battle.tick)}.</p>
    <p>You held <b>${battle.posts.filter(p => p.owner === HUMAN).length} of ${battle.posts.length}</b> stations and destroyed <b>${kills}</b> enemy mechs and ferals.</p>
    <p>${rows}</p>
    <button id="go">Play again</button>
    <button id="home" class="opt">Home</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('danger').style.display = 'none'; $('danger').textContent = '';
  wireCard();
}

// A mission's end: record a win (and the choice, where there is one), then offer the next mission.
function showMissionResult() {
  const m = battle.mission, i = MISSIONS.indexOf(m), won = battle.winner === HUMAN, secs = battle.tick / TICK_HZ;
  if (won) {
    if (progress.won[m.id] === undefined || secs < progress.won[m.id]) progress.won[m.id] = secs;
    if (m.choice && m.world === 1) progress.garden = battle.wonBy === 'goal' ? 'spared' : 'burned';
    if (m.choice && m.world === 2) progress.ending = battle.wonBy === 'goal' ? 'hold' : 'core';
    saveProgress();
  }
  const last = won && (i === MISSIONS.length - 1 || MISSIONS[i + 1].world !== m.world), nxt = won && i < MISSIONS.length - 1 ? i + 1 : -1;
  const me = battle.sides[HUMAN], kept = battle.units.filter(u => u.side === HUMAN && u.alive && !TYPES[u.type].structure).length;
  const endFilm = won ? filmFor(m, 'after') : null;
  const why = won ? m.won : me.away >= HOME_GRACE * TICK_HZ || me.out ? 'Your landing site was lost.' : kept === 0 && !battle.skirmish ? 'Every battalion was lost.' : 'Time ran out.';
  $('card').innerHTML = `
    <h1>${won ? 'Mission won' : 'Mission lost'}</h1>
    <p><b>${i} · ${m.name}.</b> ${why} ${clock(battle.tick)}.</p>
    ${endFilm ? filmBox(endFilm, WORLDS[m.world].name) : last ? `<p class="story">${worldClose(m.world)}</p>` : ''}
    ${last && i === MISSIONS.length - 1 ? '<p><b>The campaign is complete.</b></p>' : ''}
    ${nxt >= 0 ? `<button id="next" data-i="${nxt}">Next: ${MISSIONS[nxt].name}</button>` : ''}
    <button id="go" class="${nxt >= 0 ? 'opt' : ''}">${won ? 'Play it again' : 'Try again'}</button>
    <button id="home" class="opt">Missions</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('danger').style.display = 'none'; $('danger').textContent = '';
  wireCard();
  playFilm($('card'));
}

function showResult() {
  guideAt = null; $('guide').classList.remove('on');
  if (battle.mission) return showMissionResult();
  if (battle.skirmish) return showSkirmishResult();
  const w = battle.winner;
  const title = w === HUMAN ? 'Victory' : w === FOE ? 'Defeat' : 'Draw';
  const mine = battle.units.filter(u => u.side === HUMAN);
  const kept = mine.filter(u => u.alive).length;
  const nest = nestOf(), nestPct = Math.round(100 * nest.hp / TYPES[nest.type].hpPer);
  const why = w === HUMAN ? 'The nest is destroyed.' : battle.sides[HUMAN].away >= HOME_GRACE * TICK_HZ ? 'The ferals held your landing site too long.' : kept === 0 ? 'Every battalion was lost.' : 'Time ran out with the nest still standing.';
  $('card').innerHTML = `
    <h1>${title}</h1>
    <p>${why} The battle lasted ${clock(battle.tick)}.</p>
    <p>You kept <b>${kept} of ${mine.length}</b> battalions, held <b>${battle.posts.filter(p => p.owner === HUMAN).length} of ${battle.posts.length}</b> stations and killed <b>${kills}</b> ferals.${w === HUMAN ? '' : ` The nest had <b>${nestPct}%</b> of its strength left.`}</p>
    <button id="go">Play again</button>
    <button id="home" class="opt">Home</button>
    <div class="small">${BUILD}</div>`;
  $('overlay').classList.remove('off');
  $('danger').style.display = 'none'; $('danger').textContent = '';
  wireCard();
}

function clock(tick) {
  const s = Math.floor(tick / TICK_HZ);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// A guided mission (one with `steps`): a card at the bottom of the map says which step this is, what to do, and a hint that follows what the player is doing.
// The station to go for is ringed in gold on the map and pinged on the mini-map.
let guideAt = null;
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
// Lessons: steps that are passed by doing the thing on the screen. `lesson` keeps a small note per step; `learned` reports it to the rules once.
let lessonNote = null;
function lesson(name, make) {
  if (!lessonNote || lessonNote.name !== name || lessonNote.battle !== battle) lessonNote = { name, battle, sent: false, d: make() };
  return lessonNote.d;
}
function learned(name) {
  if (!battle || !battle.goal || battle.goal.lesson !== name) return;
  if (lessonNote && lessonNote.name === name && lessonNote.battle === battle) { if (lessonNote.sent) return; lessonNote.sent = true; }
  outbox.push({ side: HUMAN, kind: 'lesson', name });
}
function guide() {
  const m = battle && battle.mission, g = battle && battle.goal, el = $('guide');
  if (!m || !m.steps || !g || phase !== 'playing' || battle.winner !== null) { guideAt = null; el.classList.remove('on'); return; }
  const st = m.steps[battle.goalAt], home = battle.posts.find(p => p.kind === 'base'), mine = battle.units.filter(u => u.alive && u.side === HUMAN && u.type !== 'hq');
  let hint = ''; guideAt = null;
  if (st.tip === 'take') {
    const t = battle.posts.filter(p => p.kind !== 'base' && p.owner !== HUMAN).sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
    if (t) {
      guideAt = t;
      const d = u => Math.hypot(u.x - t.x, u.y - t.y), on = mine.some(u => d(u) < POST_RADIUS + 4), close = mine.some(u => d(u) < 46);
      const foes = battle.units.some(u => u.alive && u.side !== HUMAN && d(u) < 30 && u.models.some(q => q.alive));
      hint = close && foes ? 'They fire on their own once they stop. Let them finish the pack.'
        : on ? 'Stay on the station. It is yours when the ring closes.'
        : !liveSel().length ? (mine.length > 2 ? 'Drag a box across your battalions to select them all, or tap them one by one.' : 'Tap one of your battalions (blue) to select it. Tap the other too: both stay selected.')
        : 'Now tap the station ringed in gold to send them there. The gold arrow points to it.';
    }
  } else if (st.tip === 'build') {
    const can = (battle.allow || []).some(k => !whyNotBuild(battle, HUMAN, home.id, k));
    hint = home.build ? 'Building. Every station you hold pays supplies each second: more stations, more battalions.'
      : !can ? 'Supplies are coming in. Wait until you can afford one.'
      : panelPost === home.id ? 'Pick a battalion to build. The small print is its cost.'
      : 'Tap Landing site in the bottom row.';
    hint += ` ${Math.min(mine.length, g.units)} of ${g.units} battalions.`;
  } else if (st.tip === 'hold') hint = 'The clock runs only while you hold them all. Ferals may try to take one back.';
  else if (st.tip === 'look') {
    // Passed by really doing it: the view has to travel some way, and the zoom has to change.
    const L = lesson('look', () => ({ cx: view.cx, cy: view.cy, sc: view.sc, sc0: view.sc, moved: 0, zoomed: false }));
    if (Math.abs(view.sc / L.sc - 1) < 0.004) L.moved += Math.hypot(view.cx - L.cx, view.cy - L.cy);
    if (Math.abs(view.sc / L.sc0 - 1) > 0.12) L.zoomed = true;
    L.cx = view.cx; L.cy = view.cy; L.sc = view.sc;
    const scrolled = L.moved > 30;
    hint = !scrolled ? (!TOUCH ? 'Tap or drag on the small map in the corner to move the view.' : scrollMode === 'one' ? 'Drag one finger across the map to scroll it.' : 'Put two fingers on the map and drag to scroll it.')
      : !L.zoomed ? (TOUCH ? 'Good. Now pinch two fingers together to zoom out, and spread them to zoom back in.' : 'Good. Now turn the mouse wheel to zoom out and in.')
      : '';
    if (scrolled && L.zoomed) learned('look');
  } else if (st.tip === 'march') {
    lesson('march', () => ({}));
    hint = !liveSel().length ? 'A tap on the ground is an Advance: they stop and fight whatever they meet. A March never stops. First select a battalion.'
      : `Now hold ${TOUCH ? 'your finger' : 'the mouse button'} still on open ground until the ring fills. They walk there without stopping to fight: use it to pull out of a fight or slip past one.`;
  } else if (st.tip === 'refit') {
    const L = lesson('refit', () => ({ calm: performance.now() }));
    const hurt = mine.filter(u => refitCost(battle, u) > 0 && u.hp < 0.9 * TYPES[u.type].models * TYPES[u.type].hpPer), ready = hurt.filter(u => !whyNotRefit(battle, u));
    const held = battle.posts.filter(p => p.owner === HUMAN);
    if (hurt.length && !ready.length) {
      const u = hurt[0], why = whyNotRefit(battle, u);
      guideAt = held.sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0] || null;
      hint = /under fire/.test(why) ? 'Shields recharge by themselves. Armour and lost mechs do not. Wait a few seconds after the shooting stops.'
        : /supplies/.test(why) ? 'A refit costs supplies. Wait for a few more to come in.'
        : 'Shields recharge by themselves. Armour and lost mechs do not. Walk a damaged battalion onto any station you hold (ringed in gold).';
    } else if (ready.length) hint = liveSel().length ? 'A gold + marks a battalion that can be repaired here. Tap Refit in the bottom panel.' : 'A gold + marks a battalion that can be repaired here. Tap the Refit button in the bottom panel.';
    else {
      hint = 'Shields recharge by themselves. Armour and lost mechs come back only by a refit at a station you hold. Nobody is damaged right now: watch for the gold + later.';
      if (performance.now() - L.calm > 9000) learned('refit');
    }
    if (hurt.length || paused) L.calm = performance.now();
  }
  const html = `<b>Step ${battle.goalAt + 1} of ${m.steps.length}</b>${st.say}<i>${hint}</i>`;
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  el.classList.add('on');
  if (guideAt && battle.tick % 60 === 0) ping('guide', guideAt.x, guideAt.y, '#ffd45a');
}
// A mission's goal, as one line under the supplies: how many stations of how many, and the time banked.
function goalLine() {
  const g = battle.goal; if (!g) return '';
  const held = battle.posts.filter(p => p.owner === HUMAN && p.kind !== 'base'), kindOk = !g.kind || held.some(p => p.kind === g.kind);
  const what = g.lesson ? { look: 'look around', march: 'give a march order', refit: 'repair at a station' }[g.lesson] : g.kind && g.posts === 1 ? `${POST_KINDS[g.kind].name} ${kindOk ? 'held' : 'not held'}` : `${Math.min(held.length, g.posts)}/${g.posts} stations`;
  return `<br><em class="${goalMet(battle) ? 'ok' : ''}">${battle.goals.length > 1 ? `Step ${battle.goalAt + 1}/${battle.goals.length}` : 'Goal'}: ${what}${g.units ? ` · ${Math.min(battle.units.filter(u => u.alive && u.side === HUMAN && u.type !== 'hq').length, g.units)}/${g.units} battalions` : ''}${g.secs > 1 ? ` · ${mmss(g.ticks / TICK_HZ)} of ${mmss(g.secs)}` : ''}</em>`;
}
function updateTop() {
  const total = n => battle.units.filter(u => u.side === n).length || 1;
  $('barYou').firstElementChild.style.width = (100 * strength(battle, HUMAN) / total(HUMAN)) + '%';
  const nest = nestOf(), others = battle.sides.filter(sd => sd.id !== HUMAN);
  $('barFoe').firstElementChild.style.width = (battle.skirmish ? 100 * others.filter(sd => !sd.out).length / others.length : nest ? 100 * nest.hp / TYPES[nest.type].hpPer : 100) + '%';
  const leftTicks = Math.max(0, battle.timeCap * TICK_HZ - battle.tick);
  $('clock').textContent = clock(leftTicks) + ' left';
  $('clock').style.color = leftTicks < 120 * TICK_HZ ? '#ff9a7a' : '';
  const me = battle.sides[HUMAN];
  guide();
  $('res').innerHTML = `<b>${Math.floor(me.res)}</b> supplies <span>+${me.income.toFixed(1)}/s</span> · ${battalions(battle, HUMAN)}/${battalionLimit(battle, HUMAN)} battalions` + goalLine();
}

function liveSel() { sel = sel.filter(id => battle.units[id].alive); return sel; }

function setBottom(html) {
  if (html === lastHtml) return;
  const old = $('bottom').querySelector('.strip'), at = old ? old.scrollLeft : stripAt;      // keep the station row where it was slid to
  lastHtml = html; $('bottom').innerHTML = html;
  const strip = $('bottom').querySelector('.strip');
  stripAt = at; if (strip) strip.scrollLeft = at;
}
let stripAt = 0;
const btn = (act, arg, title, sub, cls = '', pic = '') => `<button data-act="${act}" data-arg="${arg}" class="${cls}${pic ? ' pic' : ''}" aria-label="${title}">${pic ? ic(pic) + '<span>' : ''}<b>${title}</b><small>${sub}</small>${pic ? '</span>' : ''}</button>`;
const roman = n => 'I'.repeat(n);
// Stations of a kind the map has more than one of are numbered, the same number on the map and in the bottom row.
const postNo = p => { if (p.kind === 'base') return 0; const same = battle.posts.filter(q => q.kind === p.kind); return same.length > 1 ? same.indexOf(p) + 1 : 0; };
const postName = p => POST_KINDS[p.kind].name + (postNo(p) ? ' ' + postNo(p) : '');
// One small picture per kind of station (24 x 24), used in the bottom row and on the map tags.
const ICON = {
  base: 'M12 2 17 14H14V19H10V14H7ZM4 20.5H20V23H4Z',
  foundry: 'M3 21V10L9 14V10L15 14V4H19V21Z',
  skyport: 'M12 2 14 10 22 15V17L14 15 13.5 20 16 22H8L10.5 20 10 15 2 17V15L10 10Z',
  lab: 'M9 2H15V4H14V9L20 20Q20.5 22 18.5 22H5.5Q3.5 22 4 20L10 9V4H9Z',
  pump: 'M12 2C8 8 5 12 5 16A7 7 0 0 0 19 16C19 12 16 8 12 2Z',
};
const iconPath = {};
const postState = p => p.build ? ['building', 'busy'] : POST_KINDS[p.kind].research && battle.sides[HUMAN].research ? ['research', 'study'] : p.work ? ['works', 'busy'] : POST_KINDS[p.kind].builds || POST_KINDS[p.kind].research ? ['ready', ''] : ['+' + POST_KINDS[p.kind].income + '/s', ''];
const ORDER = ['base', 'foundry', 'skyport', 'lab', 'pump'];
const chip = p => { const [word, cls] = postState(p); return `<button data-tap="post" data-arg="${p.id}" class="${cls}" aria-label="${postName(p)}">${ic(p.kind)}${postNo(p) ? `<i>${postNo(p)}</i>` : ''}<small>${word}</small></button>`; };
const postLabel = new Map();
let postTags = [];      // where each of your stations' name tags was drawn this frame (screen points), for taps

function postPanel(p) {
  const K = POST_KINDS[p.kind], me = battle.sides[HUMAN];
  const close = btn('close', '', 'Close', 'back', 'none only', 'close');
  const show = `<button data-act="show" data-arg="" style="all:unset;margin-left:6px;padding:2px 9px;border:1px solid #3a4a63;border-radius:9px;font-size:12px;color:#9fc4ff">show on map</button>`;
  if (p.owner !== HUMAN) {
    const who = ownerShown(p) < 0 ? 'Nobody holds it.' : 'Held by the ferals, and feeding the nest.';
    return `<b>${postName(p)}</b> · not yours<div class="info">${POST_INFO[p.kind]} ${who} Stand a battalion on it for ${K.capture || CAPTURE_TIME} seconds with no ferals near to take it.</div>`;
  }
  // Two bigger builds any station of yours can take: quarters (room for more battalions) and guns.
  const home = p.home === HUMAN;
  const workBtn = (kind, title, what) => {
    const doing = p.work && p.work.kind === kind;
    return btn('work', kind, title, p[kind] ? 'built' : doing ? 'tap to cancel' : `${what} · ${workCost(battle, p, kind)}`, doing ? 'undo' : p[kind] || whyNotWork(battle, HUMAN, p.id, kind) ? 'off' : 'buy', kind);
  };
  const works = `<div class="modes slim works">${workBtn('quarters', 'Quarters', `room +${home ? WORKS.quarters.homeRoom : WORKS.quarters.room}`)}${workBtn('fort', home ? 'Heavier guns' : 'Fortify', home ? 'must fall first' : 'guns · must fall first')}</div>`;
  if (K.builds) {
    const row = K.builds.map(t => btn('build', t, TYPES[t].name.replace(' mechs', ''), p.build && p.build.type === t ? 'cancel' : `${COST[t]}`, p.build && p.build.type === t ? 'undo' : whyNotBuild(battle, HUMAN, p.id, t) ? 'off' : 'buy', t)).join('');
    const status = p.build ? `Building ${TYPES[p.build.type].name.toLowerCase()}. Tap it again to cancel.` : `${battalions(battle, HUMAN)} of ${battalionLimit(battle, HUMAN)} battalions.`;
    return `<b>${postName(p)}</b> · build${show} <span class="go">${status}</span><div class="modes slim two">${row}${close}</div>${works}`;
  }
  if (K.research) {
    const row = Object.keys(TECH).map(t => {
      const c = techCost(battle, HUMAN, t), lvl = me.tech[t];
      return btn('tech', t, TECH[t].name + (lvl ? ' ' + roman(lvl) : ''), me.research && me.research.tech === t ? 'cancel' : c === undefined ? 'complete' : `+${Math.round(TECH[t].per * 100)}% · ${c}`, me.research && me.research.tech === t ? 'undo' : c === undefined || whyNotResearch(battle, HUMAN, t) ? 'off' : 'buy', t);
    }).join('');
    return `<b>${postName(p)}</b> · research${show} <span class="go">${me.research ? `Researching ${TECH[me.research.tech].name.toLowerCase()}. Tap it again to cancel.` : 'for every battalion'}</span><div class="modes slim two">${row}${close}</div>${works}`;
  }
  return `<b>${postName(p)}</b> · yours${show}${works}<div class="info">${POST_INFO[p.kind]} Lose the station and you lose what you built on it.</div>`;
}

// Your battalions that are worth refitting (under 90%) and could be, right now, where they stand.
const worthRefit = u => u.alive && u.side === HUMAN && !TYPES[u.type].structure && u.hp < 0.9 * TYPES[u.type].models * TYPES[u.type].hpPer && !whyNotRefit(battle, u);
const refittable = () => battle.units.filter(worthRefit);

function updateBottom() {
  if (!battle) { setBottom(''); return; }
  const ids = liveSel();
  if (!ids.length) {
    const u = battle.units[inspected], p = battle.posts[panelPost];
    if (p) setBottom(postPanel(p));
    else if (u && u.alive) {
      const T = TYPES[u.type];
      setBottom(T.structure
        ? `<b>${T.home ? sideName(u.side) + ' landing site' : 'The nest'}</b> · ${T.home ? `shield ${Math.round(100 * u.shield / maxShield(battle, u))}% · hull ` : ''}${Math.round(100 * u.hp / T.hpPer)}%${T.home ? '' : ' left'}<div class="info">${T.home ? 'Destroy it and that side is out of the game. Its shield comes back after 5 quiet seconds; its hull never mends. Tap it with battalions selected to attack; siege mechs can shell it from range. Its guns fire back.' : INFO[u.type]}</div>`
        : `<b>${T.name}</b> · ${aliveModels(u)} of ${T.models} left<div class="info">${INFO[u.type]}</div>`);
    } else {
      const mine = battle.posts.filter(q => q.owner === HUMAN).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.id - b.id);
      const row = mine.map(chip).join('');
      // Reminder: battalions that are hurt and standing at a station of yours can be refitted in one tap.
      const fix = refittable();
      const cost = fix.reduce((n, q) => n + refitCost(battle, q), 0);
      const tail = fix.length
        ? `<button data-act="refitall" class="wide buy"><b>Refit ${fix.length === 1 ? '1 battalion' : fix.length + ' battalions'}</b> at ${fix.length === 1 ? 'its station' : 'their stations'} · ${cost} supplies</button>`
        : `<div class="info">${scrollWords().hint}</div>`;
      setBottom(`<b>Your move.</b> Tap battalions, or a station:<div class="strip">${row}</div>${tail}`);
    }
    return;
  }
  let head, info;
  if (ids.length === 1) {
    const u = battle.units[ids[0]], T = TYPES[u.type];
    head = `<b>${T.name}</b> · ${aliveModels(u)} of ${T.models} left`;
    info = INFO[u.type];
  } else {
    const kinds = {};
    for (const id of ids) kinds[battle.units[id].type] = (kinds[battle.units[id].type] || 0) + 1;
    head = `<b>${ids.length} battalions selected</b>`;
    info = Object.entries(kinds).map(([t, n]) => `${n} × ${TYPES[t].name.toLowerCase()}`).join(', ') + '. Tap one again to drop it.';
  }
  // Refit: offered when any selected battalion is damaged; says why not when it cannot be done.
  const hurt = ids.map(id => battle.units[id]).filter(u => refitCost(battle, u) > 0);
  let foot = `<div class="info">${info}</div>`;
  if (hurt.length) {
    const ready = hurt.filter(u => !whyNotRefit(battle, u));
    const cost = (ready.length ? ready : hurt).reduce((n, u) => n + refitCost(battle, u), 0);
    foot = ready.length
      ? `<button data-act="refit" class="wide buy"><b>Refit</b> · replace losses and repair armour · ${cost} supplies</button>`
      : `<div class="info">Refit (${cost} supplies): ${whyNotRefit(battle, hurt[0])}</div>`;
  }
  const go = paused ? 'Paused: resume to give orders.' : 'Tap ground, enemy or station.';
  setBottom(`${head} <span class="go">${go}</span>
    <div class="modes">
      ${btn('adv', '', 'Advance', 'and fight', march ? '' : 'on', 'advance')}
      ${btn('mar', '', 'March', 'no stopping', march ? 'on' : '', 'march')}
      ${btn('stop', '', 'Stop', ids.every(id => battle.units[id].type === 'siege') ? 'set up' : 'stay here', 'stop', ids.every(id => battle.units[id].type === 'siege') ? 'dig' : 'stop')}
      ${btn('none', '', 'Deselect', 'or double-tap', 'none', 'deselect')}
    </div>${foot}`);
}

// Every button in the bottom panel acts the moment it is touched. (The panel is
// redrawn as numbers change, and a slower tap could land on a replaced button.)
function act(a, arg) {
  const blocked = () => { if (paused) toast('Paused. Resume to give orders.'); return paused; };
  if (a === 'adv') march = false;
  else if (a === 'mar') march = true;
  else if (a === 'none') { sel = []; march = false; }
  else if (a === 'close') panelPost = null;
  else if (a === 'post') { panelPost = battle.posts[+arg].id; inspected = null; }        // opens the panel; the view stays where it is
  else if (a === 'show') { const p = battle.posts[panelPost]; if (p) lookAt(p.x, p.y); }
  else if (a === 'stop') {
    if (blocked()) return;
    for (const id of liveSel()) {
      outbox.push({ side: HUMAN, unit: id, kind: 'stop' });
      effects.push({ kind: 'march', x: battle.units[id].x, y: battle.units[id].y, t: performance.now() });
    }
    sel = []; march = false;
  } else if (a === 'refitall') {
    if (blocked()) return;
    let left = battle.sides[HUMAN].res;
    for (const q of refittable()) { const c = refitCost(battle, q); if (c <= left) { left -= c; outbox.push({ side: HUMAN, kind: 'refit', unit: q.id }); } }
  } else if (a === 'refit') {
    if (blocked()) return;
    for (const id of liveSel()) if (!whyNotRefit(battle, battle.units[id])) outbox.push({ side: HUMAN, kind: 'refit', unit: id });
  } else if (a === 'work') {
    if (blocked()) return;
    const p = battle.posts[panelPost];
    if (p && p.work && p.work.kind === arg) { cancel('work'); updateBottom(); return; }
    if (!p || p[arg]) return;
    const why = whyNotWork(battle, HUMAN, panelPost, arg);
    if (why) Sound.play('refuse'), toast(why); else ordered = performance.now(), outbox.push({ side: HUMAN, kind: 'work', post: panelPost, work: arg });
  } else if (a === 'build') {
    if (blocked()) return;
    const p = battle.posts[panelPost];
    if (p && p.build && p.build.type === arg) { cancel('build'); updateBottom(); return; }
    const why = whyNotBuild(battle, HUMAN, panelPost, arg);
    if (why) Sound.play('refuse'), toast(why); else ordered = performance.now(), outbox.push({ side: HUMAN, kind: 'build', post: panelPost, type: arg });
  } else if (a === 'tech') {
    if (blocked()) return;
    if (battle.sides[HUMAN].research && battle.sides[HUMAN].research.tech === arg) { cancel('research'); updateBottom(); return; }
    const why = whyNotResearch(battle, HUMAN, arg);
    if (why) Sound.play('refuse'), toast(why); else ordered = performance.now(), outbox.push({ side: HUMAN, kind: 'research', tech: arg });
  }
  updateBottom();
}
// Calling off what a station is building (or the research): the whole price comes back. A second touch straight
// after ordering is taken as a slip of the finger, not a change of mind.
let ordered = 0;
function cancel(what) { if (performance.now() - ordered > 700) outbox.push({ side: HUMAN, kind: 'cancel', what, post: panelPost }); }
// The station row slides sideways, so its tiles act on a tap (finger down and up in one place), not on touch-down.
let stripTap = null;
$('bottom').addEventListener('pointerdown', e => { const b = e.target.closest('[data-tap]'); stripTap = b && phase === 'playing' ? { act: b.dataset.tap, arg: b.dataset.arg, x: e.clientX, y: e.clientY } : null; });
window.addEventListener('pointercancel', () => { stripTap = null; });
window.addEventListener('pointerup', e => {
  const t = stripTap; stripTap = null;
  if (t && phase === 'playing' && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) act(t.act, t.arg);
});
$('bottom').addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-act]');
  if (!b || phase !== 'playing') return;
  e.preventDefault();
  act(b.dataset.act, b.dataset.arg);
});

$('pause').onclick = () => {
  if (phase !== 'playing') return;
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('pausedTag').style.display = paused ? 'block' : 'none';
  quitAsked = -1e9; $('quit').textContent = 'Quit game';
  drag = press = null;
  updateBottom();
};

$('pset').onclick = () => { if (phase === 'playing') { menuFrom = 'pause'; showMenu('settings'); } };
$('phow').onclick = () => { if (phase === 'playing') { menuFrom = 'pause'; showMenu('how'); } };
// Quit: offered while paused. The first tap asks, the second (within 4 s) leaves the game for the start card.
let quitAsked = -1e9;
$('quit').onclick = () => {
  if (phase !== 'playing') return;
  const now = performance.now();
  if (now - quitAsked > 4000) { quitAsked = now; $('quit').textContent = 'Tap again to quit this game'; return; }
  quitAsked = -1e9; $('quit').textContent = 'Quit game';
  if (updateReady) { location.reload(); return; }
  phase = 'intro'; paused = false; sel = []; panelPost = null; drag = press = null; guideAt = null; $('guide').classList.remove('on');
  $('pause').textContent = 'Pause'; $('pausedTag').style.display = 'none'; $('danger').style.display = 'none';
  setBottom('');
  showIntro();
};

// ---------- input ----------
// Distance from a tap to the nearest living member of a battalion (or to the nest's edge).
function tapDistance(u, w) {
  let d = Infinity;
  for (const m of u.models) if (m.alive) d = Math.min(d, Math.hypot(m.x - w.x, m.y - w.y));
  return TYPES[u.type].structure ? Math.max(0, d - TYPES[u.type].modelR) : d;
}
// Your own battalions are picked by their circle, no wider: the swarm gets in
// among them, and a generous reach kept selecting mechs when an attack was meant.
// Enemies get a finger-sized reach around each creature.
function pickAt(w, side) {
  let best = null, bd = Infinity;
  for (const u of battle.units) {
    if (!u.alive || (side === HUMAN ? u.side !== HUMAN || TYPES[u.type].structure : u.side === HUMAN) || hidden(u)) continue;
    const d = side === HUMAN ? Math.hypot(u.x - w.x, u.y - w.y) : tapDistance(u, w);
    const reach = side === HUMAN ? Math.max(TYPES[u.type].radius + 1.2, 20 / view.sc) : Math.max(3, 30 / view.sc);
    if (d <= reach && d < bd) { bd = d; best = u; }
  }
  return best && { u: best, d: bd };
}
const pick = (w, side) => { const p = pickAt(w, side); return p ? p.u : null; };
function postAt(w) {
  let best = null, bd = Math.max(7, 24 / view.sc);
  for (const p of battle.posts) {
    if (fog && dark && known && sight && p.owner !== HUMAN && !known[Math.floor(p.y / sight.cell) * sight.cols + Math.floor(p.x / sight.cell)]) continue;      // not found yet
    const d = Math.hypot(p.x - w.x, p.y - w.y); if (d < bd) { bd = d; best = p; }
  }
  return best;
}

// Two fingers on the map: drag to scroll, pinch to zoom. Whatever the first finger started is dropped.
function startGesture() {
  if (drag && !drag.had) sel = sel.filter(id => id !== drag.id);
  drag = press = null; mmDrag = false;
  const [a, b] = [...touches.values()];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, sc0: view.sc, w: worldOf(mid) };
  updateBottom();
}
function moveGesture() {
  const [a, b] = [...touches.values()];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Two fingers scroll. They only zoom once they have clearly spread or closed;
  // small changes in spacing while dragging are ignored.
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  if (!gesture.zoom && Math.abs(d / gesture.d0 - 1) > PINCH_START && Math.abs(d - gesture.d0) > PINCH_PX) { gesture.zoom = true; gesture.d0 = d; }
  if (gesture.zoom) view.sc = clamp(gesture.sc0 * d / gesture.d0, view.min, view.max);
  // keep the map point that was between the fingers between the fingers
  view.cx = gesture.w.x - (mid.x - view.w / 2) / view.sc;
  view.cy = gesture.w.y - (mid.y - view.h / 2) / view.sc;
  clampCam();
}
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const l = local(e), w = worldOf(l);
  view.sc = clamp(view.sc * Math.exp(-e.deltaY / 400), view.min, view.max);
  view.cx = w.x - (l.x - view.w / 2) / view.sc; view.cy = w.y - (l.y - view.h / 2) / view.sc;
  clampCam();
}, { passive: false });

function issue(w, forceMarch = false) {
  const ids = liveSel();
  if (!ids.length) return;
  if (paused) { toast('Paused. Resume to give orders.'); return; }
  const foe = pick(w, FOE);
  if (!foe && (w.x < -4 || w.y < -4 || w.x > MAP.w + 4 || w.y > MAP.h + 4)) { sel = []; updateBottom(); return; }
  if (foe) {
    const able = ids.filter(id => canHit(battle.units[id], foe));
    if (!able.length) { Sound.play('refuse'); toast(flies(foe) ? `${TYPES[foe.type].name} are in the air: only line mechs, sentinels and skiffs can hit them` : 'These cannot attack things on the ground'); return; }
    for (const id of able) outbox.push({ side: HUMAN, unit: id, kind: 'attack', target: foe.id });
    effects.push({ kind: 'atk', x: foe.x, y: foe.y, t: performance.now() });
  } else {
    // A group keeps its shape: everyone moves by the same amount (spread capped).
    const us = ids.map(id => battle.units[id]);
    const cx = us.reduce((n, u) => n + u.x, 0) / us.length, cy = us.reduce((n, u) => n + u.y, 0) / us.length;
    const far = Math.max(1, ...us.map(u => Math.hypot(u.x - cx, u.y - cy)));
    const k = Math.min(1, 20 / far);
    const kind = march || forceMarch ? 'move' : 'advance';
    if (kind === 'move') learned('march');
    // Everyone ends up on the same stretch of ground as the tap: a place in the group that would fall
    // up on a plateau, down off one, or across a chasm is pulled in toward the tapped spot until it does not.
    const heart = freePoint(battle, { x: Math.max(0, Math.min(MAP.w, w.x)), y: Math.max(0, Math.min(MAP.h, w.y)) });
    for (const u of us) {
      let x = heart.x, y = heart.y;
      for (const f of [1, 0.6, 0.3]) {
        const q = freePoint(battle, { x: Math.max(0, Math.min(MAP.w, w.x + (u.x - cx) * k * f)), y: Math.max(0, Math.min(MAP.h, w.y + (u.y - cy) * k * f)) });
        const lq = levelAt(battle, q), lh = levelAt(battle, heart), sameLevel = lq === lh || lq === 2 || lh === 2;
        if (!walled(battle) || (sameLevel && walkDistance(battle, q, heart) <= Math.hypot(q.x - heart.x, q.y - heart.y) * 1.4 + 10)) { x = q.x; y = q.y; break; }
      }
      outbox.push({ side: HUMAN, unit: u.id, kind, x, y });
      effects.push({ kind: kind === 'move' ? 'march' : 'go', x, y, t: performance.now() });
    }
  }
  Sound.play('ack');
  sel = []; inspected = null; march = false;
  updateBottom();
}

canvas.addEventListener('pointerdown', e => {
  if (phase !== 'playing') return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  const l = local(e);
  touches.set(e.pointerId, l);
  if (touches.size >= 2) { startGesture(); return; }
  if (swallow) return;
  const mr = miniRect();
  if (l.x >= mr.x - 4 && l.y <= mr.y + mr.h + 4) { mmDrag = true; lookFromMini(l); return; }
  for (const a of alerts.values()) if (a.sx !== undefined && Math.hypot(a.sx - l.x, a.sy - l.y) < 28) { lookAt(a.x, a.y); swallow = true; return; }
  // The name tag of one of your stations opens that station, whatever is standing on it.
  for (const t of postTags) if (Math.abs(l.x - t.x) <= Math.max(t.w / 2 + 4, 24) && Math.abs(l.y - t.y) <= 17) { sel = []; inspected = null; panelPost = t.id; updateBottom(); swallow = true; return; }
  const w = toWorld(e), now = performance.now();
  let mine = pick(w, HUMAN);
  if (mine && liveSel().length) {
    // With battalions already selected, a tap that lands on or right beside a creature is an attack order, even inside one of your own circles.
    const foe = pickAt(w, FOE);
    if (foe && foe.d <= Math.max(2.5, 16 / view.sc)) mine = null;
  }
  if (mine) {
    inspected = null; panelPost = null;
    const had = sel.includes(mine.id);
    if (lastTap.id === mine.id && now - lastTap.t < 380) {
      // double-tap: every battalion of this kind that is on the screen right now
      const seen = u => { const q = screenOf(u); return q.x >= 0 && q.y >= 0 && q.x <= view.w && q.y <= view.h; };
      sel = battle.units.filter(u => u.alive && u.side === HUMAN && u.type === mine.type && (u.id === mine.id || seen(u))).map(u => u.id);
      lastTap = { id: -1, t: 0 };
      drag = { id: mine.id, sx: e.clientX, sy: e.clientY, w, l, moved: false, had: false };
    } else {
      if (!had) sel.push(mine.id);
      lastTap = { id: mine.id, t: now };
      drag = { id: mine.id, sx: e.clientX, sy: e.clientY, w, l, moved: false, had };
    }
    updateBottom();
    return;
  }
  // Empty ground. A tap is an order (or a look at something). A drag scrolls the
  // map. With nothing selected: hold, then drag, draws a selection box; holding
  // near the edge of the map scrolls that way.
  press = { sx: e.clientX, sy: e.clientY, w0: w, w, l, t: now, mode: 'tap', hasSel: liveSel().length > 0 };
});
canvas.addEventListener('pointermove', e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, local(e));
  if (gesture) { if (touches.size >= 2) moveGesture(); return; }
  if (mmDrag) { lookFromMini(local(e)); return; }
  if (drag) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 14) drag.moved = true;
    drag.l = local(e); drag.w = worldOf(drag.l);
  }
  if (press) {
    const l = local(e);
    if (press.mode === 'tap' && Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > 14) {
      press.mode = scrollMode === 'two' || (!press.hasSel && performance.now() - press.t >= HOLD_MS) ? 'box' : 'pan';
    }
    if (press.mode === 'pan') { view.cx -= (l.x - press.l.x) / view.sc; view.cy -= (l.y - press.l.y) / view.sc; clampCam(); }
    press.l = l; press.w = worldOf(l);
  }
});
// A tap on open ground with battalions selected is an order, unless a second tap follows at once in the same
// place: that deselects and sends nothing. So the order waits a moment (DOUBLE_MS) to see which it is; the tap
// ring shows straight away. Attacks, marches and drags are never held back.
const DOUBLE_MS = 240, DOUBLE_PX = 44;
let tapWait = null;
function flushTap() { if (tapWait) { clearTimeout(tapWait.timer); tapWait = null; } }
function groundTap(w, e) {
  const now = performance.now();
  if (tapWait && now - tapWait.t < DOUBLE_MS + 60 && Math.hypot(e.clientX - tapWait.sx, e.clientY - tapWait.sy) < DOUBLE_PX) {
    flushTap();
    sel = []; inspected = null; march = false;
    toast('Deselected', 900);
    updateBottom();
    return;
  }
  flushTap();
  const ids = sel.join(',');
  effects.push({ kind: 'go', x: w.x, y: w.y, t: now });
  tapWait = { t: now, sx: e.clientX, sy: e.clientY, timer: setTimeout(() => { tapWait = null; if (phase === 'playing' && sel.join(',') === ids) issue(w); }, DOUBLE_MS) };
}
function endPointer(e) {
  const up = e.type === 'pointerup';
  touches.delete(e.pointerId);
  if (gesture) { if (touches.size < 2) { gesture = null; swallow = touches.size > 0; } return; }
  if (swallow) { if (!touches.size) swallow = false; drag = press = null; return; }
  if (mmDrag) { mmDrag = false; return; }
  if (drag) {
    const d = drag; drag = null;
    if (d.moved && up) issue(toWorld(e));
    else if (!d.moved && d.had) { sel = sel.filter(id => id !== d.id); updateBottom(); }   // tap a selected one again to drop it
  }
  if (press) {
    const p = press; press = null;
    if (!up) return;
    const w = toWorld(e);
    if (p.mode === 'pan' || p.mode === 'edge') return;
    if (p.mode === 'box') {
      const x0 = Math.min(p.w0.x, w.x), x1 = Math.max(p.w0.x, w.x), y0 = Math.min(p.w0.y, w.y), y1 = Math.max(p.w0.y, w.y);
      sel = battle.units.filter(u => u.alive && u.side === HUMAN && u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1).map(u => u.id);
      inspected = null; if (sel.length) panelPost = null;
      updateBottom();
    } else if (p.fired) {
      // the march was already sent when the ring filled
    } else if (p.hasSel) {
      const held = performance.now() - p.t >= HOLD_MS;
      if (held || pick(w, FOE)) { flushTap(); issue(w, held); }
      else groundTap(w, e);
    }
    else {
      const foe = pick(w, FOE), post = foe ? null : postAt(w);
      inspected = foe ? foe.id : null; panelPost = post ? post.id : null;
      updateBottom();
    }
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// ---------- simulation tick ----------
function tick() {
  const theirs = ai(battle);
  step(battle, outbox.splice(0).concat(theirs));
  look4();
  if (inspected != null && battle.units[inspected] && hidden(battle.units[inspected])) inspected = null;
  const now = performance.now();
  const home = battle.posts.find(p => p.home === HUMAN);
  if (home) {
    if (theirs.raid === home.id) { toast('A raid is heading for your landing site', 4200); ping('raid', home.x, home.y, '#ffe08a'); }
    // The landing site in danger is the one alert that stays on screen until it is dealt with.
    const away = battle.sides[HUMAN].away, d = $('danger'), hull = battle.units.find(u => u.side === HUMAN && TYPES[u.type].home);
    let msg = '';
    if (away > 0) msg = `Landing site lost. Retake it within ${Math.max(0, Math.ceil(HOME_GRACE - away / TICK_HZ))} s or the battle is over.`;
    else if (hull && hull.alive && battle.tick - hull.lastHitTick < 4 * TICK_HZ) msg = hull.shield > 1 ? `Your landing site is under attack: its shield is at ${Math.round(100 * hull.shield / maxShield(battle, hull))}%.` : `Your landing site's shield is down: hull ${Math.round(100 * hull.hp / TYPES.hq.hpPer)}%. Hull damage is never repaired.`;
    else if (home.by >= 0 && home.by !== HUMAN && home.prog > 0) msg = `${battle.skirmish ? sideName(home.by) : 'Ferals'} are taking your landing site: ${Math.round(home.prog * 100)}%`;
    if (msg) { if (battle.tick % 20 === 0) ping('home', home.x, home.y, '#ff5a4d'); }
    if (d.textContent !== msg) { d.textContent = msg; d.style.display = msg ? 'block' : 'none'; }
  }
  if (phase === 'playing' && battle.winner === null && battle.sides[HUMAN].out) { phase = 'over'; setTimeout(showResult, 900); }
  Sound.frame(battle, { me: HUMAN, sees: inSight, view, raid: !!home && theirs.raid === home.id });      // shots and events to sounds
  for (const ev of battle.events) {
    if (ev.type === 'down') {
      if (ev.side !== HUMAN) kills++;
      if (!inSight(ev.x, ev.y)) continue;                // fell out of sight: nothing to show
      effects.push({ kind: 'pop', x: ev.x, y: ev.y, t: now, side: ev.side, bio: feralSide(ev.side) });
      wrecks.push({ x: ev.x, y: ev.y, side: ev.side, type: ev.unitType });
      if (wrecks.length > 500) wrecks.shift();
    } else if (ev.type === 'destroyed') {
      const u = battle.units[ev.unit];
      if (inSight(u.x, u.y)) effects.push({ kind: 'boom', x: u.x, y: u.y, t: now, side: u.side });
      if (u.side === HUMAN) toast(TYPES[u.type].home ? 'Your landing site was destroyed' : `Your ${TYPES[u.type].name.toLowerCase()} were destroyed`);
      if (inspected === u.id) inspected = null;
      updateBottom();
    } else if (ev.type === 'bomb') {
      if (inSight(ev.x, ev.y)) { effects.push({ kind: 'boom', x: ev.x, y: ev.y, t: now, side: ev.side }); if (look !== 'drawn') effects.push({ kind: 'blast', x: ev.x, y: ev.y, r: ev.r, t: now }); }      // the drawn look has its own blast
    } else if (ev.type === 'captured') {
      const p = battle.posts[ev.post], K = POST_KINDS[p.kind];
      if (ev.side === HUMAN) { toast(`${K.name} taken: +${K.income} supplies a second`); ping('p' + p.id, p.x, p.y, COLORS[HUMAN]); }
      else if (ev.from === HUMAN) { toast(`${battle.skirmish ? sideName(ev.side) : 'The ferals'} took your ${K.name.toLowerCase()}`, 3600); ping('p' + p.id, p.x, p.y, '#ff5a4d'); }
      updateBottom();
    } else if (ev.type === 'cancelled' && ev.side === HUMAN) {
      toast(`Cancelled: ${ev.back} supplies back`);
    } else if (ev.type === 'step') {
      toast('Done. Next step.'); Sound.play('capture');
    } else if (ev.type === 'built' && ev.side === HUMAN) {
      const u = battle.units[ev.unit];
      toast(`New ${TYPES[ev.unitType].name.toLowerCase()} ready at the ${postName(battle.posts[ev.post]).toLowerCase()}`);
      ping('b' + u.id, u.x, u.y, COLORS[HUMAN]);
    } else if (ev.type === 'fortdown' && ev.side === HUMAN) {
      const p = battle.posts[ev.post];
      toast(`The ${postName(p).toLowerCase()}'s ${p.home === HUMAN ? 'heavy guns are' : 'fortifications are'} destroyed`, 3600);
      ping('f' + p.id, p.x, p.y, '#ff5a4d');
    } else if (ev.type === 'worked' && ev.side === HUMAN) {
      const p = battle.posts[ev.post], name = postName(p).toLowerCase();
      toast(ev.work === 'quarters' ? `Quarters ready at the ${name}: room for ${battalionLimit(battle, HUMAN)} battalions` : p.home === HUMAN ? 'Landing site: heavier guns ready' : `The ${name} is fortified`, 3600);
      ping('w' + p.id, p.x, p.y, COLORS[HUMAN]);
      updateBottom();
    } else if (ev.type === 'research' && ev.side === HUMAN) {
      toast(`${TECH[ev.tech].name} ${roman(ev.level)} researched: +${Math.round(TECH[ev.tech].per * 100 * ev.level)}% ${TECH[ev.tech].what}`);
    } else if (ev.type === 'refit' && ev.side === HUMAN) {
      const u = battle.units[ev.unit];
      effects.push({ kind: 'go', x: u.x, y: u.y, t: now });
      learned('refit');
    } else if (ev.type === 'out') {
      if (ev.side !== HUMAN) toast(`${sideName(ev.side)} are out of the game`, 4200);
    } else if (ev.type === 'over') {
      phase = 'over';
      setTimeout(showResult, 900);
    }
  }
  // Alerts stand in for the auto-pause: say when something needs attention.
  for (const u of battle.units) {
    if (!u.alive || u.side !== HUMAN) continue;
    if (u.lastHitTick === battle.tick) ping('u' + u.id, u.x, u.y, '#ff5a4d');
    const key = u.id, since = battle.tick - (lastAlert[key] ?? -9999);
    if (since < 8 * TICK_HZ) continue;
    if (u.hitSide >= 1) { lastAlert[key] = battle.tick; toast(`Your ${TYPES[u.type].name.toLowerCase()} are being hit from ${u.hitSide === 2 ? 'behind' : 'the side'}`); }
    else if (u.type === 'siege' && battle.tick - u.lastHitTick <= 1 && u.target < 0) { lastAlert[key] = battle.tick; toast('Your siege mechs are under attack and cannot fire back'); }
  }
  if (battle.tick % 5 === 0) updateTop();
  if (battle.tick % 5 === 0) updateBottom();
}
// Marks a place that needs attention: flashes on the mini-map, and shows as an arrow at the screen edge when it is out of view.
function ping(key, x, y, col) { const a = alerts.get(key) || {}; alerts.set(key, Object.assign(a, { x, y, col, t: performance.now() })); }

// ---------- drawing ----------
function drawMech(type, mx, my, set) {
  if (type === 'grazer') { ctx.beginPath(); ctx.ellipse(mx, my, 1.15, 0.85, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (type === 'hauler') {
    ctx.beginPath(); ctx.arc(mx, my, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffd0bd'; ctx.beginPath(); ctx.arc(mx, my, 2.3, -1, 1); ctx.stroke();      // armoured front
  } else if (type === 'tender') { ctx.beginPath(); ctx.moveTo(mx + 1.7, my); ctx.lineTo(mx, my - 1.1); ctx.lineTo(mx - 1.3, my); ctx.lineTo(mx, my + 1.1); ctx.closePath(); ctx.fill(); }
  else if (type === 'harrier') { ctx.beginPath(); ctx.moveTo(mx + 1.6, my); ctx.lineTo(mx - 0.9, my - 1.7); ctx.lineTo(mx - 0.2, my); ctx.lineTo(mx - 0.9, my + 1.7); ctx.closePath(); ctx.fill(); }
  else if (type === 'drake') { ctx.beginPath(); ctx.moveTo(mx + 2.2, my); ctx.lineTo(mx - 0.4, my - 2.6); ctx.lineTo(mx - 1.6, my - 0.6); ctx.lineTo(mx - 1.6, my + 0.6); ctx.lineTo(mx - 0.4, my + 2.6); ctx.closePath(); ctx.fill(); }
  else if (type === 'climber') {
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(mx + Math.cos(a) * 1.6, my + Math.sin(a) * 1.6); } ctx.closePath(); ctx.fill();
    ctx.lineWidth = 0.35; ctx.strokeStyle = '#ffd0bd'; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.5; ctx.moveTo(mx + Math.cos(a) * 1.5, my + Math.sin(a) * 1.5); ctx.lineTo(mx + Math.cos(a) * 2.5, my + Math.sin(a) * 2.5); } ctx.stroke();
  }
  else if (type === 'sentinel') {
    ctx.fillRect(mx - 1.3, my - 1.3, 2.6, 2.6);
    ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(mx, my - 0.7); ctx.lineTo(mx + 3, my - 1.5); ctx.moveTo(mx, my + 0.7); ctx.lineTo(mx + 3, my + 1.5); ctx.stroke();
  }
  else if (type === 'skiff') { ctx.beginPath(); ctx.moveTo(mx + 2.4, my); ctx.lineTo(mx - 1.4, my - 1.1); ctx.lineTo(mx - 0.7, my); ctx.lineTo(mx - 1.4, my + 1.1); ctx.closePath(); ctx.fill(); }
  else if (type === 'striker') { ctx.beginPath(); ctx.moveTo(mx + 2.6, my); ctx.lineTo(mx - 1.8, my - 2.6); ctx.lineTo(mx - 1, my); ctx.lineTo(mx - 1.8, my + 2.6); ctx.closePath(); ctx.fill(); }
  else if (type === 'line') ctx.fillRect(mx - 1.4, my - 1.4, 2.8, 2.8);
  else if (type === 'siege') {
    ctx.fillRect(mx - 1.7, my - 1.5, 3.4, 3);
    ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + (set ? 5.2 : 3), my); ctx.stroke();
    if (set) { ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(mx - 2.6, my - 2.4); ctx.lineTo(mx + 2.6, my + 2.4); ctx.moveTo(mx - 2.6, my + 2.4); ctx.lineTo(mx + 2.6, my - 2.4); ctx.stroke(); }
  } else {
    ctx.beginPath(); ctx.moveTo(mx + 1.9, my); ctx.lineTo(mx - 1.3, my - 1.4); ctx.lineTo(mx - 1.3, my + 1.4); ctx.closePath(); ctx.fill();
  }
}
const mechAt = m => ({ x: m.px + (m.x - m.px) * alpha, y: m.py + (m.y - m.py) * alpha });
// Flyers throw a shadow on the ground below and to the right; a harrier that is down has none.
function worldTint(x, y, w, h) {      // the ground is painted as Mars; other worlds are recoloured over it
  const k = planetOf(battle); if (k !== 'ice' && k !== 'venus') return;
  ctx.save();
  ctx.globalCompositeOperation = 'color'; ctx.fillStyle = k === 'ice' ? '#7fb2d6' : '#c7a23f'; ctx.fillRect(x, y, w, h);
  ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = k === 'ice' ? 'rgba(228,242,255,.6)' : 'rgba(255,196,84,.4)'; ctx.fillRect(x, y, w, h);
  ctx.restore();
}
function airShadow(u, q) {
  const T = TYPES[u.type];
  if (!T.air || u.landed) return;
  ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.ellipse(q.x + 2.4, q.y + 3.4, T.modelR * 1.1, T.modelR * 0.7, 0, 0, Math.PI * 2); ctx.fill();
}

function drawUnit(u, x, y, f, now) {
  const T = TYPES[u.type], col = COLORS[u.side];
  const shieldPct = T.shield ? Math.min(1, u.shield / maxShield(battle, u)) : 0;
  const hpPct = u.hp / (T.models * T.hpPer);

  if (T.home) {          // a landing site's hull: the station is the picture, this is only its strength
    if (hpPct < 0.995 || shieldPct < 0.995) {          // shield (pale, comes back) over hull (the side's colour, never does)
      const bw = 22, bx = x - bw / 2, by = y - T.modelR - 8;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 3.6);
      ctx.fillStyle = '#bfe6ff'; ctx.fillRect(bx, by, bw * shieldPct, 1);
      ctx.fillStyle = col; ctx.fillRect(bx, by + 1.4, bw * hpPct, 1.6);
    }
    return;
  }
  if (T.structure) {
    if (look !== 'drawn') {
    const pulse = 0.5 + 0.5 * Math.sin(now / 600);
    ctx.fillStyle = '#5a2414'; ctx.beginPath(); ctx.arc(x, y, T.modelR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.fillStyle = col; ctx.globalAlpha = 0.35 + 0.3 * pulse;
    ctx.beginPath(); ctx.arc(x, y, T.modelR * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.arc(x + Math.cos(a) * T.modelR, y + Math.sin(a) * T.modelR, 1.3, 0, Math.PI * 2); ctx.fill(); }
    }
    const bw = 22, bx = x - bw / 2, by = y - T.modelR - 5;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 2.2);
    ctx.fillStyle = '#ff7a4d'; ctx.fillRect(bx, by, bw * hpPct, 1.6);
    ctx.fillStyle = '#ffb59c'; ctx.font = 'bold 3px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    if (look !== 'drawn') ctx.fillText('NEST', x, y + 1);
    return;
  }
  if (T.creature) {
    // creatures: just the animals, and a small bar once the pack is hurt
    if (plain(u.type)) for (const m of u.models) {
      if (!m.alive) continue;
      const q = mechAt(m);
      airShadow(u, q);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(m.f);
      ctx.fillStyle = col; ctx.globalAlpha = 0.5 + 0.5 * (m.hp / T.hpPer);
      drawMech(u.type, 0, 0, false);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (hpPct < 0.999 && u.type !== 'grazer') {
      // The bar rides over the animals that are still alive, not over the spot the pack is posted to:
      // survivors run well away from that spot, which left a bar floating over empty ground.
      let ax = 0, ay = 0, n = 0, top = Infinity;
      for (const m of u.models) { if (!m.alive) continue; const q = mechAt(m); ax += q.x; ay += q.y; n++; top = Math.min(top, q.y); }
      if (!n) return;
      const bw = 8, bx = ax / n - bw / 2, by = top - T.modelR - 2.4;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 1.4);
      ctx.fillStyle = '#ff9a7a'; ctx.fillRect(bx, by, bw * hpPct, 0.8);
    }
    return;
  }

  // faint battalion circle (what you tap); line mechs show their front wall
  if (plain(u.type)) {      // the drawn look puts a soft glow under the battalion instead (drawn.mjs)
  ctx.lineWidth = 0.35;
  ctx.strokeStyle = col; ctx.globalAlpha = 0.1 + 0.3 * shieldPct;
  ctx.beginPath(); ctx.arc(x, y, T.radius + 1.2, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // every mech where it really stands; hurt ones dim, shields show as a thin ring
  const per = maxShield(battle, u) / T.models;
  if (plain(u.type)) for (let mi = 0; mi < u.models.length; mi++) {
    const m = u.models[mi];
    if (!m.alive) continue;
    const q = mechAt(m);
    airShadow(u, q);
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(m.f);
    ctx.fillStyle = col; ctx.strokeStyle = col;
    ctx.globalAlpha = 0.45 + 0.55 * (m.hp / T.hpPer);
    drawMech(u.type, 0, 0, setUp(battle, u, mi));
    if (u.type === 'line') { ctx.globalAlpha = 0.95; ctx.lineWidth = 0.55; ctx.beginPath(); ctx.arc(0, 0, 2.3, -0.95, 0.95); ctx.stroke(); }      // each one's own shield wall
    ctx.restore();
    if (m.shield > 1) {
      ctx.strokeStyle = '#cfefff'; ctx.lineWidth = 0.25; ctx.globalAlpha = 0.25 + 0.6 * Math.min(1, m.shield / per);
      ctx.beginPath(); ctx.arc(q.x, q.y, T.modelR + 0.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // bars (always upright)
  const bw = 11, bx = x - bw / 2, by = y - T.radius - 4.6;
  // In the drawn look a battalion at full strength shows no bars: only when hurt, selected or lately hit.
  if (look !== 'drawn' || shieldPct < 0.995 || hpPct < 0.995 || sel.includes(u.id) || battle.tick - u.lastHitTick < 3 * TICK_HZ) {
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 0.3, by - 0.3, bw + 0.6, 2.9);
  ctx.fillStyle = '#cfefff'; ctx.fillRect(bx, by, bw * shieldPct, 1);
  ctx.fillStyle = '#7ddc7d'; ctx.fillRect(bx, by + 1.3, bw * hpPct, 1);
  }
  // gold plus: hurt, at a station of yours, and a refit would go through
  if (u.side === HUMAN && worthRefit(u)) {
    const px = x, py = by - 2.9, k = 1.5 + 0.2 * Math.sin(now / 260);
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.beginPath(); ctx.arc(px, py, 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(px - k, py); ctx.lineTo(px + k, py); ctx.moveTo(px, py - k); ctx.lineTo(px, py + k); ctx.stroke();
  }

  // strikers: say when the bombs are gone
  if (u.type === 'striker' && !u.ammo) {
    ctx.fillStyle = '#f3d48a'; ctx.font = '2.8px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(u.rearm > 0 ? 'rearming' : 'no bombs', x, y + T.radius + 5.4);
    if (u.rearm > 0) { ctx.strokeStyle = '#f3d48a'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(x, y, T.radius + 2.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * u.rearm / (T.bomb.rearm * TICK_HZ)); ctx.stroke(); }
  }
  // siege set-up / pack-up progress
  if (u.type === 'siege' && (u.mode === 'deploying' || u.mode === 'undeploying')) {
    const full = (u.mode === 'deploying' ? T.deploy : T.undeploy) * TICK_HZ;
    const p = 1 - u.modeTicks / full;
    ctx.strokeStyle = '#f3d48a'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(x, y, T.radius + 2.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); ctx.stroke();
    ctx.fillStyle = '#f3d48a'; ctx.font = '2.8px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(u.mode === 'deploying' ? 'setting up' : 'packing up', x, y + T.radius + 5.4);
  }
}

// The picture of a map's free-form ground (plateaus, cliffs, chasms, ramps), painted once
// at two pixels to the map unit and then drawn scaled. Light comes from the top left, so a
// plateau throws a hard shadow down and to the right and its top-left edge catches the sun.
const groundPics = new WeakMap();
function groundPic(state) {
  const T = state.terrain;
  if (!T) return null;
  let pic = groundPics.get(T);
  if (pic) return pic;
  const PX = 2, W = Math.ceil(state.map.w * PX), H = Math.ceil(state.map.h * PX);
  const L = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) L[j * W + i] = groundLevel(T, (i + 0.5) / PX, (j + 0.5) / PX);
  const at = (i, j) => L[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))];
  pic = document.createElement('canvas'); pic.width = W; pic.height = H;
  const g = pic.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return ((seed >>> 8) & 0xffff) / 65536; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = at(i, j);
    let r, gg, b;
    if (v === 3) {                                   // chasm: black, with the far wall catching light near the rim
      const lit = at(i + 5, j + 5) !== 3, rim = at(i - 2, j - 2) !== 3;
      [r, gg, b] = rim ? [4, 3, 3] : lit ? [52, 34, 26] : [12, 8, 7];
    } else if (v === 1) {                            // high ground
      const drop = k => { const n = at(i + k, j + k); return n === 0 || n === 3; }, rise = k => { const n = at(i - k, j - k); return n === 0 || n === 3; };
      if (drop(2) || drop(4)) [r, gg, b] = [24, 15, 11];                    // the cliff face in shade
      else if (rise(1) || rise(3)) [r, gg, b] = [158, 112, 84];            // the sunlit edge
      else if (at(i + 2, j - 2) === 0 || at(i - 2, j + 2) === 0) [r, gg, b] = [96, 66, 50];
      else [r, gg, b] = [84, 56, 41];
    } else {
      [r, gg, b] = v === 2 ? [64, 43, 32] : [43, 28, 22];
      if (v === 2 && ((i + j) >> 1) % 5 === 0) { r += 22; gg += 15; b += 11; }      // a ramp is hatched
      let sh = 0;                                    // shadow thrown by high ground up and to the left
      for (let k = 2; k <= 14; k += 2) if (at(i - k, j - k) === 1) { sh = v === 2 ? 0.2 : 0.62 - k * 0.03; break; }
      if (sh) { r *= 1 - sh; gg *= 1 - sh; b *= 1 - sh; }
      else if (v === 0 && (at(i + 1, j + 1) === 3 || at(i - 1, j - 1) === 3 || at(i + 1, j - 1) === 3 || at(i - 1, j + 1) === 3)) [r, gg, b] = [124, 84, 64];      // a chasm's rim
    }
    const n = 1 + (rnd() - 0.5) * 0.16, c = (j * W + i) * 4;
    d[c] = r * n; d[c + 1] = gg * n; d[c + 2] = b * n; d[c + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  pic.labels = T.shapes.filter(sh => sh.kind === 'high' || sh.kind === 'ramp').map(sh => {
    const pts = sh.poly || sh.line;
    const x0 = Math.max(0, Math.min(...pts.map(q => q[0]))), x1 = Math.min(state.map.w, Math.max(...pts.map(q => q[0])));
    const y0 = Math.max(0, Math.min(...pts.map(q => q[1]))), y1 = Math.min(state.map.h, Math.max(...pts.map(q => q[1])));
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, text: sh.kind === 'ramp' ? 'ramp' : 'high ground' };
  });
  groundPics.set(T, pic);
  return pic;
}

function draw(now) {
  frameNo++;
  const { sc, dpr } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(view.w / 2 - view.cx * sc, view.h / 2 - view.cy * sc); ctx.scale(sc, sc);

  // ground
  ctx.fillStyle = '#2b1c16'; ctx.fillRect(0, 0, MAP.w, MAP.h);
  ctx.strokeStyle = '#4a3327'; ctx.lineWidth = 0.4; ctx.strokeRect(0, 0, MAP.w, MAP.h);
  if (!battle) return;
  const drawn = look === 'drawn';
  const env = drawn ? { t: now / 1000, px: sc * dpr, sc, at: mechAt, view: [view.cx - view.w / 2 / sc - 10, view.cy - view.h / 2 / sc - 10, view.cx + view.w / 2 / sc + 10, view.cy + view.h / 2 / sc + 10] } : null;
  if (env) env.hide = hidden;
  if (drawn) Drawn.ground(ctx, battle, MAP, env);
  else {
  for (const r of battle.ridges) {
    ctx.fillStyle = '#463024'; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b4b39'; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.fillStyle = '#8c6a55'; ctx.font = '2.8px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('high ground', r.x, r.y + 1);
  }

  const pic = groundPic(battle);
  if (pic) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(pic, 0, 0, MAP.w, MAP.h);
    ctx.font = '2.8px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    for (const l of pic.labels) {
      if (levelAt(battle, l) !== (l.text === 'ramp' ? 2 : 1)) continue;
      ctx.fillStyle = l.text === 'ramp' ? 'rgba(232,200,170,.75)' : 'rgba(168,130,106,.8)';
      ctx.fillText(l.text, l.x, l.y + (l.text === 'ramp' ? 1 : 12));
    }
  }

  // rifts: black cracks with a lit rim
  ctx.lineCap = 'round';
  for (const pass of [0, 1]) for (const f of battle.rifts) {
    ctx.strokeStyle = pass ? '#0a0706' : '#7a5340'; ctx.lineWidth = f.r * 2 + (pass ? 0 : 1.4);
    ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2 + 0.01, f.y2); ctx.stroke();
  }
  for (const f of battle.rifts) {
    ctx.strokeStyle = '#2a1a14'; ctx.lineWidth = Math.max(0.6, f.r * 0.35);
    ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2 + 0.01, f.y2); ctx.stroke();
  }
  ctx.lineCap = 'butt';
  }

  // An ice moon: the same ground, recoloured cold and pale.
  worldTint(0, 0, MAP.w, MAP.h);

  // stations: a ring to stand in, a building, a label that stays readable when zoomed out
  for (const p of battle.posts) {
    const own = ownerShown(p), lit = inSight(p.x, p.y) || p.owner === HUMAN;
    const K = POST_KINDS[p.kind], col = own < 0 ? NEUTRAL : COLORS[own];
    ctx.fillStyle = col; ctx.globalAlpha = 0.07; ctx.beginPath(); ctx.arc(p.x, p.y, POST_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.6; ctx.strokeStyle = col; ctx.lineWidth = 0.4; ctx.setLineDash([1.5, 1.5]); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (lit && p.prog > 0 && p.by >= 0) {
      ctx.strokeStyle = COLORS[p.by]; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(p.x, p.y, POST_RADIUS, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.prog); ctx.stroke();
    }
    if (panelPost === p.id) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.arc(p.x, p.y, POST_RADIUS + 1.6, 0, Math.PI * 2); ctx.stroke(); }
    if (!(drawn && Drawn.post(ctx, own === p.owner ? p : { kind: p.kind, x: p.x, y: p.y, owner: own }, env))) {
    ctx.fillStyle = '#1a1512'; ctx.strokeStyle = col; ctx.lineWidth = 0.6;
    ctx.beginPath();
    if (p.kind === 'pump') ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
    else if (p.kind === 'lab') { ctx.moveTo(p.x, p.y - 4.4); ctx.lineTo(p.x + 4.2, p.y + 3.2); ctx.lineTo(p.x - 4.2, p.y + 3.2); ctx.closePath(); }
    else if (p.kind === 'foundry') { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(p.x + Math.cos(a) * 4.2, p.y + Math.sin(a) * 4.2); } ctx.closePath(); }
    else ctx.rect(p.x - 4, p.y - 4, 8, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = col;
    if (p.aim) {
      // the landing site's guns firing
      ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 0.5; ctx.globalAlpha = 0.5 + 0.5 * ((frameNo >> 1) & 1);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.aim.x, p.aim.y); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (postGuns(p) && p.owner === HUMAN && panelPost === p.id) {
      ctx.setLineDash([2, 2]); ctx.lineWidth = 0.35; ctx.strokeStyle = col; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(p.x, p.y, postGuns(p).range, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    const rs = POST_KINDS[p.kind].research && p.owner >= 0 ? battle.sides[p.owner].research : null;
    if (rs && p.owner === HUMAN) {
      // researching: the same ring, in blue
      const k = 1 - (rs.ticks - alpha) / (RESEARCH_TIME * TICK_HZ);
      ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(140,210,255,.22)'; ctx.beginPath(); ctx.arc(p.x, p.y, 6.6, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#8cd2ff'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(p.x, p.y, 6.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(k, 0, 1)); ctx.stroke(); ctx.lineCap = 'butt';
    }
    if (p.work && p.owner === HUMAN) {
      // quarters or guns going up: a wider white ring, slower than a battalion's
      const k = 1 - (p.work.ticks - alpha) / (WORKS[p.work.kind].time * TICK_HZ);
      ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(p.x, p.y, 8.6, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#e8ecf1'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(p.x, p.y, 8.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(k, 0, 1)); ctx.stroke(); ctx.lineCap = 'butt';
    }
    if (p.build) {
      // building: a gold ring closes around the building as the battalion nears completion
      const k = 1 - (p.build.ticks - alpha) / (BUILD_TIME * TICK_HZ);
      ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,224,138,.22)'; ctx.beginPath(); ctx.arc(p.x, p.y, 6.6, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffe08a'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(p.x, p.y, 6.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(k, 0, 1)); ctx.stroke(); ctx.lineCap = 'butt';
    }
    const fs = Math.max(2.8, 10 / sc);
    ctx.font = `bold ${fs}px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif`; ctx.textAlign = 'center';
    const NAME = postName(p).toUpperCase();
    const label = p.build ? `${NAME} · building` : rs && p.owner === HUMAN ? `${NAME} · researching` : lit && p.prog > 0 ? `${NAME} · ${p.by === HUMAN ? 'taking' : 'being taken'} ${Math.round(p.prog * 100)}%` : `${NAME} +${K.income}/s`;
    postLabel.set(p.id, label);
    ctx.lineWidth = fs * 0.28; ctx.strokeStyle = 'rgba(0,0,0,.75)';
    if (p.owner !== HUMAN) { ctx.strokeText(label, p.x, p.y + POST_RADIUS + fs * 1.1); ctx.fillText(label, p.x, p.y + POST_RADIUS + fs * 1.1); }      // yours get a tag on top of everything (drawOverlay)
    if (p.owner === HUMAN && (p.quarters || p.fort || p.work)) {
      const tags = [p.quarters && 'quarters', p.fort && (p.home === HUMAN ? 'heavy guns' : 'fortified'), p.work && (p.work.kind === 'quarters' ? 'building quarters' : 'fitting guns')].filter(Boolean).join(' · ');
      ctx.font = `${fs * 0.82}px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif`;
      ctx.strokeText(tags, p.x, p.y + POST_RADIUS + fs * 1.1 + 22 / sc); ctx.fillStyle = '#e8ecf1'; ctx.fillText(tags, p.x, p.y + POST_RADIUS + fs * 1.1 + 22 / sc);
      // a fortification under attack shows how much of it is left
      if (p.fort && p.fortHp < fortMax(p) - 1) {
        const w = 16, k = Math.max(0, p.fortHp / fortMax(p)), y = p.y - POST_RADIUS - 3.4;
        ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(p.x - w / 2 - 0.3, y - 0.3, w + 0.6, 1.9);
        ctx.fillStyle = k > 0.4 ? '#e8ecf1' : '#ff7a4d'; ctx.fillRect(p.x - w / 2, y, w * k, 1.3);
      }
    }
  }

  if (fog && fogPic) { ctx.imageSmoothingEnabled = true; ctx.drawImage(fogPic, 0, 0, sight.cols * sight.cell, sight.rows * sight.cell); }

  const pos = u => ({
    x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha,
    f: u.pf + angDiff(u.facing, u.pf) * alpha,
  });
  const P = {};
  for (const u of battle.units) if (u.alive && !hidden(u)) P[u.id] = pos(u);

  // selection: range rings
  const shown = sel.length ? sel : (inspected != null ? [inspected] : []);
  for (const id of shown) {
    const u = battle.units[id]; if (!u || !u.alive || !P[id]) continue;
    const p = P[id], T = TYPES[u.type];
    ctx.setLineDash([2, 2]); ctx.lineWidth = 0.35; ctx.strokeStyle = COLORS[u.side]; ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.arc(p.x, p.y, rangeOf(battle, u), 0, Math.PI * 2); ctx.stroke();
    if (T.minRange) { ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(p.x, p.y, T.minRange, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (u.side === HUMAN) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, T.radius + 2.6, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // your standing orders
  const marked = new Set();
  for (const u of battle.units) {
    if (!u.alive || u.side !== HUMAN) continue;
    const o = u.pending || u.order;
    const p = P[u.id];
    // The enemy this battalion has been told to go for (siege mechs keep it while they relocate).
    const tid = o && o.kind === 'attack' ? o.target : (!u.pending || u.pending.kind === 'attack') && u.focus >= 0 ? u.focus : -1;
    if (tid >= 0 && P[tid]) {
      marked.add(tid);
      ctx.strokeStyle = '#ffc24d'; ctx.globalAlpha = 0.8; ctx.lineWidth = 0.5;
      ctx.setLineDash(u.pending ? [1, 1.6] : [3, 1.5]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(P[tid].x, P[tid].y); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (!o || o.kind === 'stop' || o.kind === 'attack') continue;
    ctx.strokeStyle = o.kind === 'move' ? '#ffffff' : '#8fd3f7'; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.4;
    ctx.setLineDash(u.pending ? [1, 1.6] : [3, 1.5]);
    // The line follows the way the battalion will actually walk, round any rift (worked out afresh a few times a second).
    let way = routes.get(u.id);
    if (!way || way.x !== o.x || way.y !== o.y || frameNo - way.f > 8) { way = { x: o.x, y: o.y, f: frameNo, pts: walled(battle) ? route(battle, u, o, HUMAN) : [o] }; routes.set(u.id, way); }
    ctx.beginPath(); ctx.moveTo(p.x, p.y); for (const q of way.pts) ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(o.x, o.y, 1.2, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // Target marker: amber corner brackets around every enemy you have ordered an attack on.
  for (const id of marked) {
    const t = battle.units[id], p = P[id], r = TYPES[t.type].radius + 3.2 + Math.sin(now / 220) * 0.5;
    ctx.strokeStyle = '#ffc24d'; ctx.lineWidth = 0.9;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI / 2 + Math.PI / 4 - 0.42;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, a0, a0 + 0.84); ctx.stroke();
    }
    ctx.fillStyle = '#ffc24d'; ctx.font = 'bold 2.8px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TARGET', p.x, p.y + r + 3.4);
  }

  // drag preview
  if (drag && drag.moved && P[drag.id]) {
    const p = P[drag.id];
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.5; ctx.setLineDash([2, 1.5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(drag.w.x, drag.w.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(drag.w.x, drag.w.y, 2, 0, Math.PI * 2); ctx.stroke();
  }

  // holding a finger on the ground: ring fills, then the order becomes a march
  if (press && scrollMode === 'one' && press.mode === 'tap' && !press.hasSel && now - press.t >= HOLD_MS) {
    // held long enough with nothing selected: say that a drag now draws a box
    const R = 30 / sc, x = press.w.x, y = press.w.y;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / sc; ctx.setLineDash([5 / sc, 4 / sc]); ctx.strokeRect(x - R, y - R, R * 2, R * 2); ctx.setLineDash([]);
    ctx.font = `bold ${14 / sc}px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.lineWidth = 4 / sc; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText('drag to select', x, y - R - 10 / sc);
    ctx.fillStyle = '#fff'; ctx.fillText('drag to select', x, y - R - 10 / sc);
  }
  if (press && press.mode === 'box') {
    ctx.strokeStyle = '#fff'; ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 0.4; ctx.setLineDash([2, 1.5]);
    const bx = Math.min(press.w0.x, press.w.x), by = Math.min(press.w0.y, press.w.y);
    const bw = Math.abs(press.w.x - press.w0.x), bh = Math.abs(press.w.y - press.w0.y);
    ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx, by, bw, bh); ctx.setLineDash([]);
  } else if (press && press.mode === 'tap' && press.hasSel && !paused) {
    // Charge ring, drawn wider than a fingertip so it shows around the finger.
    const k = Math.min(1, (now - press.t) / HOLD_MS);
    const R = 40 / sc, x = press.w.x, y = press.w.y;
    if (now - press.t > 90) {
      ctx.lineWidth = 7 / sc;
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = k >= 1 ? '#ffffff' : '#8fd3f7';
      ctx.beginPath(); ctx.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      if (k >= 1) { ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill(); }
      const label = k >= 1 ? 'MARCH' : `hold to march ${Math.round(k * 100)}%`;
      ctx.font = `bold ${15 / sc}px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif`; ctx.textAlign = 'center';
      const ty = y - R - 12 / sc > 6 ? y - R - 12 / sc : y + R + 22 / sc;      // above the finger, or below near the top edge
      ctx.lineWidth = 4 / sc; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(label, x, ty);
      ctx.fillStyle = k >= 1 ? '#ffffff' : '#8fd3f7'; ctx.fillText(label, x, ty);
    }
  }

  // wrecks stay where mechs fell
  if (drawn) Drawn.wrecks(ctx, wrecks, env);
  else for (const w of wrecks) {
    ctx.fillStyle = COLORS[w.side]; ctx.globalAlpha = 0.22;
    if (feralSide(w.side)) { const r = w.type === 'hauler' ? 2 : 0.8; ctx.beginPath(); ctx.arc(w.x, w.y, r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; continue; }
    ctx.fillRect(w.x - 1.2, w.y - 1.2, 2.4, 2.4);
    ctx.strokeStyle = '#000'; ctx.globalAlpha = 0.5; ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.moveTo(w.x - 1.2, w.y - 1.2); ctx.lineTo(w.x + 1.2, w.y + 1.2); ctx.moveTo(w.x - 1.2, w.y + 1.2); ctx.lineTo(w.x + 1.2, w.y - 1.2); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // fire: every mech shoots at the mech it has picked
  for (const u of battle.units) {
    if ((drawn && ART[u.type]) || !u.alive || !u.firing || hidden(u)) continue;
    ctx.strokeStyle = COLORS[u.side];
    u.models.forEach((m, i) => {
      if (!m.alive || m.tu < 0) return;
      const t = battle.units[m.tu], tm = t && t.models[m.tm]; if (!tm || !tm.alive) return;
      const a = mechAt(m), b = mechAt(tm);
      if (u.type === 'siege') {
        ctx.globalAlpha = 0.45; ctx.lineWidth = 0.4; ctx.setLineDash([2.5, 3]); ctx.lineDashOffset = -(now / 28) % 5.5;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
        const pulse = (now / 450 + u.id * 0.37 + i * 0.31) % 1;
        ctx.globalAlpha = 0.8 * (1 - pulse); ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.arc(b.x, b.y, 1 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
      } else if ((frameNo + u.id + i * 2) % 4 < 2) {
        ctx.globalAlpha = 0.85; ctx.lineWidth = 0.3;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  }

  if (drawn) { Drawn.bodies(ctx, battle, env); Drawn.fire(ctx, battle, env); }      // bodies and shots from the art; drawUnit then adds only bars and marks
  for (const u of battle.units) if (u.alive && P[u.id]) { const p = P[u.id]; drawUnit(u, p.x, p.y, p.f, now); }

  // short-lived effects
  effects = effects.filter(e => now - e.t < 700);
  for (const e of effects) {
    const k = clamp((now - e.t) / 700, 0, 1);
    ctx.globalAlpha = 1 - k;
    if (drawn && (e.kind === 'pop' || e.kind === 'boom')) { ctx.globalAlpha = 1; Drawn.effect(ctx, e, k); }
    else if (e.kind === 'pop') {
      ctx.fillStyle = '#ffe2a8'; ctx.beginPath(); ctx.arc(e.x, e.y, 0.8 + k * 3, 0, Math.PI * 2); ctx.fill();
    } else if (e.kind === 'blast') {
      ctx.fillStyle = '#ffd9a0'; ctx.globalAlpha = 0.55 * (1 - k); ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.5 + 0.5 * k), 0, Math.PI * 2); ctx.fill();
    } else if (e.kind === 'boom') {
      ctx.strokeStyle = COLORS[e.side]; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(e.x, e.y, 2 + k * 12, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = e.kind === 'atk' ? '#ffd27a' : e.kind === 'march' ? '#ffffff' : '#8fd3f7'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.kind === 'atk' ? 16 - k * 9 : 5 - k * 3.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  drawOverlay(now);
}

// Drawn in screen pixels on top of the map: edge arrows and the mini-map.
function drawOverlay(now) {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  if (guideAt && phase === 'playing') {      // the guided mission's target: a gold ring that breathes
    const q = screenOf(guideAt), r = (POST_RADIUS + 3) * view.sc * (1 + 0.06 * Math.sin(now / 260));
    ctx.strokeStyle = '#ffd45a'; ctx.lineWidth = 3; ctx.setLineDash([10, 7]); ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }
  const mr = miniRect();
  // Your stations' name tags: on top of every unit, and a button (tap one to open the station).
  postTags = [];
  for (const p of battle.posts) {
    if (p.owner !== HUMAN) continue;
    const s = screenOf(p), small = view.sc < 2.6, y = s.y + (POST_RADIUS + 1) * view.sc + 9;
    if (s.x < -80 || s.x > view.w + 80 || y < -20 || y > view.h + 20) continue;
    const text = small ? (postNo(p) ? String(postNo(p)) : '') : (postLabel.get(p.id) || postName(p).toUpperCase());
    ctx.font = 'bold 10.5px "Avenir Next Condensed", "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tw = text ? ctx.measureText(text).width + 4 : 0, w = 8 + 13 + tw + 6, h = 19, x0 = s.x - w / 2;
    const state = postState(p)[1];
    ctx.fillStyle = panelPost === p.id ? 'rgba(36,80,110,.95)' : 'rgba(18,24,34,.88)'; ctx.strokeStyle = state === 'busy' ? '#ffe08a' : state === 'study' ? '#8fd3f7' : COLORS[HUMAN]; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x0, y - h / 2, w, h, 9); ctx.fill(); ctx.stroke();
    const d = ICON[p.kind] || ICON.pump, path = iconPath[d] || (iconPath[d] = new Path2D(d));
    ctx.save(); ctx.translate(x0 + 7, y - 6.5); ctx.scale(13 / 24, 13 / 24); ctx.fillStyle = COLORS[HUMAN]; ctx.fill(path); ctx.restore();
    if (text) { ctx.fillStyle = '#fff'; ctx.fillText(text, x0 + 8 + 13 + 3, y + 0.5); }
    ctx.textBaseline = 'alphabetic';
    postTags.push({ id: p.id, x: s.x, y, w });
  }
  for (const [key, a] of alerts) {
    const age = now - a.t;
    if (age > 3500) { alerts.delete(key); continue; }
    const s = screenOf(a);
    a.sx = a.sy = undefined;
    if (s.x > 0 && s.x < view.w && s.y > 0 && s.y < view.h) continue;          // in view: nothing to point at
    const x = clamp(s.x, 22, view.w - 22), y = clamp(s.y, 22, view.h - 22), ang = Math.atan2(s.y - y, s.x - x);
    a.sx = x; a.sy = y;
    const pulse = 0.5 + 0.5 * Math.sin(now / 130);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.globalAlpha = 0.55 + 0.45 * pulse; ctx.fillStyle = a.col; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -12); ctx.lineTo(-3, 0); ctx.lineTo(-8, 12); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.restore(); ctx.globalAlpha = 1;
  }

  ctx.fillStyle = 'rgba(10,13,18,.88)'; ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
  const mx = v => mr.x + v.x * mr.k, my = v => mr.y + v.y * mr.k;
  { const pic = groundPic(battle); if (pic) { ctx.globalAlpha = 0.9; ctx.drawImage(pic, mr.x, mr.y, MAP.w * mr.k, MAP.h * mr.k); ctx.globalAlpha = 1; worldTint(mr.x, mr.y, MAP.w * mr.k, MAP.h * mr.k); } }
  ctx.strokeStyle = '#000'; ctx.lineCap = 'round';
  for (const f of battle.rifts) { ctx.lineWidth = Math.max(2, f.r * 2 * mr.k); ctx.beginPath(); ctx.moveTo(mr.x + f.x1 * mr.k, mr.y + f.y1 * mr.k); ctx.lineTo(mr.x + f.x2 * mr.k, mr.y + f.y2 * mr.k); ctx.stroke(); }
  ctx.strokeStyle = '#8a6048'; ctx.lineWidth = 1.2;
  for (const f of battle.rifts) { ctx.beginPath(); ctx.moveTo(mr.x + f.x1 * mr.k, mr.y + f.y1 * mr.k); ctx.lineTo(mr.x + f.x2 * mr.k, mr.y + f.y2 * mr.k); ctx.stroke(); }
  ctx.lineCap = 'butt';
  for (const p of battle.posts) {
    ctx.fillStyle = ownerShown(p) < 0 ? NEUTRAL : COLORS[ownerShown(p)];
    ctx.fillRect(mx(p) - 3, my(p) - 3, 6, 6);
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(mx(p) - 1.2, my(p) - 1.2, 2.4, 2.4);
  }
  if (fog && fogPic) { ctx.imageSmoothingEnabled = true; ctx.drawImage(fogPic, mr.x, mr.y, sight.cols * sight.cell * mr.k, sight.rows * sight.cell * mr.k); }
  for (const u of battle.units) {
    if (!u.alive || hidden(u)) continue;
    ctx.fillStyle = COLORS[u.side];
    const r = TYPES[u.type].structure ? 4 : u.side === HUMAN ? 2 : 1.4;
    ctx.beginPath(); ctx.arc(mx(u), my(u), r, 0, Math.PI * 2); ctx.fill();
  }
  for (const a of alerts.values()) {
    const k = (Math.max(0, now - a.t) % 700) / 700;
    ctx.strokeStyle = a.col; ctx.globalAlpha = 1 - k; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(mx(a), my(a), 2 + k * 7, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
  }
  const vw = view.w / view.sc, vh = view.h / view.sc;
  ctx.save(); ctx.beginPath(); ctx.rect(mr.x, mr.y, mr.w, mr.h); ctx.clip();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(mr.x + (view.cx - vw / 2) * mr.k, mr.y + (view.cy - vh / 2) * mr.k, vw * mr.k, vh * mr.k);
  ctx.restore();
  ctx.strokeStyle = '#3b4a63'; ctx.lineWidth = 1; ctx.strokeRect(mr.x - 0.5, mr.y - 0.5, mr.w + 1, mr.h + 1);
}

// How hard a finger at `l` is pushing against the edge of the map view: 0 in the middle, up to 1 at the very edge.
function edgePush(l) {
  const m = 36, a = v => (v < m ? -(m - v) / m : 0), b = (v, max) => (v > max - m ? (v - (max - m)) / m : 0);
  return { x: clamp(a(l.x) + b(l.x, view.w), -1, 1), y: clamp(a(l.y) + b(l.y, view.h), -1, 1) };
}
// The map slides when a finger is at its edge: while dragging an order or a
// selection box, or (with nothing selected) simply held there.
function edgeScroll(el, now) {
  let l = null;
  if (drag && drag.moved) l = drag.l;
  else if (press && press.mode === 'box') l = press.l;
  else if (press && !press.hasSel && (press.mode === 'edge' || (press.mode === 'tap' && now - press.t > 200))) {
    const v = edgePush(press.l);
    if (v.x || v.y) { press.mode = 'edge'; l = press.l; }
  }
  if (!l) return;
  const v = edgePush(l);
  if (!v.x && !v.y) return;
  const speed = 110 * view.base / view.sc;              // map units a second at full push; the same on-screen speed at any zoom
  view.cx += v.x * speed * el / 1000; view.cy += v.y * speed * el / 1000;
  clampCam();
  if (drag) drag.w = worldOf(drag.l);
  if (press) press.w = worldOf(press.l);
}

function frame(now) {
  const el = Math.min(250, now - last); last = now;
  if (phase === 'playing') edgeScroll(el, now);
  // A finger held on the ground with battalions selected: the march goes the moment the ring is full.
  if (phase === 'playing' && !paused && press && press.mode === 'tap' && press.hasSel && !press.fired && now - press.t >= HOLD_MS) { press.fired = true; flushTap(); issue(press.w, true); }
  if (phase === 'playing' && !paused) {
    acc += el;
    let n = 0;
    while (acc >= DT * 1000 && n < 5 && phase === 'playing') { tick(); acc -= DT * 1000; n++; }
    if (n === 5) acc = 0;
    alpha = Math.min(1, acc / (DT * 1000));
  }
  draw(now);
  requestAnimationFrame(frame);
}

resize();
menuFrom = 'home'; showMenu('enter');
requestAnimationFrame(frame);

// ---------- self-update ----------
// The server fingerprints the game files. When that changes, reload: at once if
// no battle is running, otherwise offer a button and reload when the battle ends.
let loadedVersion = null, updateReady = false;
async function checkVersion() {
  try {
    const r = await fetch('/version', { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (loadedVersion === null) { loadedVersion = version; return; }
    if (version === loadedVersion) return;
    updateReady = true;
    if (phase !== 'playing') location.reload();
    else $('update').style.display = 'block';
  } catch {}
}
$('update').onclick = () => location.reload();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
window.addEventListener('pageshow', checkVersion);
setInterval(checkVersion, 30000);
checkVersion();

// Small hook so a browser console (or an automated check) can inspect the battle.
window.__music = Music;
window.__rts = {
  get battle() { return battle; }, get view() { return view; }, act, lookAt, screenOf, miniRect, get sel() { return sel; }, get outbox() { return outbox; }, get phase() { return phase; }, get version() { return loadedVersion; }, checkVersion,
  get fog() { return { on: fog, sight, known, seen, lastOwner }; },
  advance(n) { for (let i = 0; i < n && phase === 'playing'; i++) tick(); },
};
