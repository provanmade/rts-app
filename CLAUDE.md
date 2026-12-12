# RTS App — briefing

## Current state (2026-12-12)

- **What exists:** foundations (dependency-free Node 24 server `server.js`, SQLite via `node:sqlite`, nightly backup, deploy script) plus **battle test 8**: a portrait, real-time mirror battle, mechs against mechs, fixed armies, no economy. Awaiting Ben's feedback on whether the fighting feels right.
  - `public/game/sim.mjs`: all rules. Pure, fixed 20 ticks/s, seeded, changed only by `step(state, orders)`. Unit numbers are in `TYPES` at the top.
  - **Two levels in the simulation (since test 7):** a battalion (`unit`) takes orders and has an anchor, facing and siege set-up state; its `models` are individual mechs, each with its own position, armour and shield. Mechs walk to their formation slot (`TYPES[..].form`), push apart from mechs of other battalions, pick the nearest enemy mech in reach (the ordered battalion first), and fall individually; survivors close ranks. Moving battalions steer around friendly battalions that are standing still; enemy battalions still block each other.
  - `public/game/ai.mjs`: computer opponent; returns orders like a human does.
  - `public/game/main.mjs` + `public/index.html`: canvas drawing, touch input, HUD. `window.__rts.advance(n)` fast-forwards n ticks for checks.
  - `scripts/matchups.mjs`: prints measured 1v1 results, computer-vs-computer and do-nothing results. Run it after changing any number.
  - Battle rules now: 6 battalions a side (2 line, 2 siege, 2 flanker). Tap one or more battalions (tap again to drop, double-tap = all of that kind, or drag a box on empty ground), then tap ground or an enemy, or drag. Ground orders are **Advance** by default (`advance`: stop and fight anything in range on the way; siege mechs set up at first contact) or **March** (`move`: never stop), chosen with the two buttons in the bottom panel or by holding the finger on the ground for 0.45 s. A **Stop** button (`stop` order) halts the selection where it stands; siege mechs then set up on the spot. Groups keep their shape. An attack order sticks to its target and ignores closer enemies; when the target dies the battalion carries on to the nearest enemy within 1.6× its range (`CHAIN_REACH`), otherwise it stands and fires at whatever comes into range. Battalions fire on their own when stationary, never while moving. 1.5 s between orders per battalion. Siege mechs fire only when set up (3 s to set up, 2.5 s to pack up), range 48, cannot hit inside 20. Line mechs halve direct fire from the front. Side hits ×1.25, rear ×1.5 (flankers ×1.5 / ×2.5, and ×1.5 against siege). Shields recharge after 5 s without damage. Two high-ground patches: +20% range, 20% cover. Pause stops time; no orders while paused.
- **Game direction (Ben, 2026-12-12; not final, "by no means perfect clarity"):**
  - **Length:** a typical game is 5–20 minutes. Hard design constraint (he plays in 10–30 minute gaps as a dad).
  - **Battles:** much more nuanced than Polytopia, closer to StarCraft, but **no reward for fast clicking or micromanagement**. He commands battalions/groups (Age of Empires-like), setting placement and high-level direction; units fight on their own. Leans **real-time with pause**; open to a more turn-based "set conditions, then it plays out" form.
  - **Economy:** simple and short, but not absent. Likes outposts/cities and a real trade-off between investing in economy, research and unit production. Possibly a single resource.
  - **Theme (secondary, later):** leans sci-fi, space and robots.
  - **Single-player, phone-first, gameplay before graphics.** The opponent must stay hard (he always beats Polytopia's top difficulty).
  - **Agreed 2026-12-12:** real-time; **pause is allowed (and looking at the map while paused) but NO orders while paused** (Ben changed this 2026-12-12, so pace and alerts must make unpaused command comfortable); 4–8 battalions; orders are commitments; one resource from captured outposts, each specialised as income, research or production; asymmetric escalating enemy. **Portrait orientation is a must.**
  - **Factions:** two different sides, only one playable (mechs); the enemy is asymmetric and never needs to be fair. Mirror match (mechs vs mechs) for the first prototype and any future 2-player.
  - **World premise (Ben, refined 2026-12-12):** our solar system; Mars first, later worlds such as a de-carbonised Venus and an ice moon (Ganymede). Bio-engineered terraforming creatures, modelled on Earth body plans to suit each job (primate-like, four-legged, avian), with technology built into their bodies: a nanotech mesh plus larger hardware such as brain chips. Cyborg, never separate machines. Aesthetic is evolutionary: creatures and their hardware co-evolved, no engineer behind new forms. Most types descend from terraforming roles; some later-generation types have no such role. They hold the planets; heavily mechanised, shielded humans come to retake them.
    - **Enemy = scale and reproduction; humans = technology, armour, few elite units.** Killing lots of enemy units is part of the fun. Blur the usual mech-versus-swarm line through the creatures' built-in hardware.
    - **Tone:** ambiguous. Humans are not simply the heroes, but the player should feel somewhat righteous about retaking the planets.
    - **Origin:** Ben leans "evolution was built in and it drifted away from humanity" over an explicit revolt; not firmly decided.
    - **No evolution within a single game** (Ben rejected it). Evolution explains variety between worlds and difficulty levels instead.
    - **Play pattern:** standalone games like Polytopia: start, play, done. A campaign is a maybe-later, not a starting point.
    - **The mind (Ben, 2026-12-12, open):** humans built an AI to orchestrate terraforming, probably one per planet, each a slightly different version; combined with the nanotech mesh and built-in hardware it became something emergent (AI plus biotech). Open questions: why it happened on every planet without being shut down; whether it is personified or an amorphous coordinating force; whether humans can communicate with it. Claude's suggestion: each planet needed its own overseer because of signal delay from Earth; the overseers shared updates, so the drift spread between them; over generations each overseer dissolved into its mesh, leaving no machine to switch off. Not a character like a villain queen: a named presence per world that speaks rarely, in terse job-language status reports, treats humans as a contamination problem, and does not negotiate. Its readable telemetry justifies the visible escalation clock and doubles as in-game alerts. Each world's mind has its own play style.
    - **Origin and stance (Ben, 2026-12-12):** the "paperclip" kind of misalignment, not the "decides humans are evil" kind. Humans kept pushing the overseers to work faster and better; the creatures' intelligence, networking, hardware and biology improved in a runaway loop (a flavour of recursive self-improvement) until evolution's goals, survival and reproduction, overtook humanity's instructions. Harm to humans is a by-product. Ben leans: they are **agnostic** to humans, terraforming for themselves, and defend against humans like any other threat, possibly becoming more organised (even offensive) as they realise humans are one. The mind may speak plainly; it need not be limited to cryptic job-language.
    - **Escalation is campaign backdrop, not an in-game mechanic (Ben, 2026-12-12).** If a campaign is ever built, the creatures' response grows from local to organised across levels, which also justifies new unit types appearing. Within a single game, keep it simple.
    - **Campaign arc to keep for later:** moral clarity gets muddier as it goes. Humans arrive believing this is rogue AI and rogue biotech to be taken back; it becomes clear each planet has its own intelligence, biology, technology and an ecology it nurtures, so eliminating them looks less and less right.
    - **Priority (Ben):** really good arcade-style gameplay first (start a game, play, done), backed by enough world building to tell the story of two different races. Campaign is secondary. Ben has asked Claude to guide the order of work.
    - Haulers also fit Venus (moving dry ice / dry-ice snow), not only ice moons.
    - Claude's suggestions still on the table: the mesh can be cut or jammed; old terraforming stations are the outposts; humans supplied by orbital drop; recharging shields; an emergent collective mind arising from the mesh. Draft creature roster: grazers (soil-layers, cheap mass), borers (tunnel behind lines), floaters (clouds that blind ranged units), haulers (armoured heavies), tenders (primate-like, repair and ranged), relays (mesh nodes), hunters (later generation, no terraforming role).
  - **Future multiplayer (1v1, maybe more):** keep the door open. Rules for all game code: the simulation is separate from drawing and input, runs on a fixed tick with a seeded random source, and changes only through "order" records tagged with a side; the computer opponent issues orders through the same path as a human; sides are a list, never hard-coded "player" and "enemy".
- **Stack:** plain Node + static HTML/JS/canvas until the game needs more. No build step, no packages.
- **Ben's feedback on test 1 (2026-12-12):** good start; likes the range rings (maybe a toggle to hide them later). Asked for advance-versus-forced-move and multi-select (both built in test 2). **Wants later:** individual units visibly fighting and dying inside each battalion, with their local positions mattering, Total War style, while control stays at battalion level. Plan: do this when the creature swarm arrives (stage 3), since killing lots of small units needs it anyway.
- **Ben's feedback on test 2 (2026-12-12):** asked for attack-then-carry-on and drag-a-box selection (both built in test 3). Unsure about saved control groups ("a little complex"); Claude advised against them while there are 8 or fewer battalions. **Wants eventually, not urgent:** battalions that manage their own spacing and walk around each other instead of sliding through. Today battalions cannot overlap (they push apart, and enemy bodies block), but there is no route-finding around obstacles; do it together with individual-unit simulation.
- **Self-update:** Ben runs it as a home-screen app (no refresh button). `GET /version` fingerprints `public/` (names, sizes, modified times); the page checks it on load, on returning to the foreground and every 30 s. If it changed: reload at once when no battle is running, otherwise show a "New version ready" button and reload on Play again. Any edit under `public/` therefore reaches his phone by itself; no restart needed unless `server.js` changed.
- **Ben on 2026-12-12 after test 6:** happy with the basics. Ideas he raised: (1) regeneration asymmetry: creatures regenerate health fairly quickly; mechs recover shields or repair armour. (2) Mechs lost from a battalion are not replaced in the field, only by taking the battalion back to a barracks-like place. He worries this is too complex for now. (3) 2D or 3D is undecided and he is happy to punt. Claude's advice given: keep both regeneration ideas but add them with the stages they belong to (creature healing with the creatures; replenishment at a production outpost with the economy); stay 2D top-down (readable in portrait, cheap to produce, the simulation is separate so the renderer can change later); next step is stage 3, the creatures, built on individual units simulated inside each battalion.
- **Ben, 2026-12-12 (later):** agreed 2D true top-down, graphics stay conceptual blocks for now; said to start stage 3 and use Claude's judgment on whether to build individual-unit dynamics now. Claude chose to build them first (test 7) because the creature swarm depends on them.
- **Stage 3 plan:** slice 1 individual mechs (done, test 7) → slice 2 first creature types pouring from a nest, win by destroying it (replaces the mirror opponent) → slice 3 creature healing and tuning for difficulty. Then stage 4: outposts, the single resource, replenishing battalions at a production outpost.
- **Ben on test 7 (2026-12-12):** "generally still feels pretty good". Asked for a way to deselect (built, test 8). **Wants eventually:** maps bigger than one screen, scrolled around, with pinch zoom like Polytopia/StarCraft and a small thumbnail map; happy for it to be a later build. Claude's advice: later, with stage 4, because outposts are what need the room; one-finger gestures are already taken (tap = order, drag = box or order), so scrolling should be two-finger pan and pinch, plus a tappable mini-map. The simulation already works in map units, so only the camera in `main.mjs` (`view`, `toWorld`) and `MAP` size change.
- **What's next:** slice 2 (creatures and a nest), on the current one-screen map.
- **GitHub:** `provanmade/rts-app` (private), `main` pushed. Images, audio, fonts and models go through Git LFS (`.gitattributes`); git-lfs 3.8.1 is at `~/.local/bin/git-lfs` on the mini. Warn Ben if LFS storage passes ~7 GB.

## Where things live (mini)

| Path | What |
|---|---|
| `/Volumes/Mac Mini External SSD/Coding Projects/RTS App/repo/` | this repo |
| `…/RTS App/data/` | live `rts.db`, `logs/server.log` (never in git) |
| `…/RTS App/.npm-cache/` | npm cache (via `.npmrc`) |
| `~/Library/LaunchAgents/com.benprovan.rts-app.plist` and `.backup.plist` | service + 03:50 nightly backup |
| `~/Library/Application Support/rts-app/run.sh` | launcher (copy of `deploy/run.sh`; lives on the internal drive so it can wait for the external one) |
| `~/Library/Application Support/rts-app/backups/` | gzip backups, newest 7 |
| `~/Library/Logs/rts-app/service.log` | start/stop, drive-missing, backup results, crashes |

## How to run and deploy

- **Anywhere:** `npm test`, `npm start` (see README). Paths come from `PORT`, `DATA_DIR`, `BACKUP_DIR`, `CONFIG_PATH`; defaults work in a fresh clone.
- **Mini:** app on port **3010**; phone URL **https://bens-mac-mini.tail1b9ecc.ts.net:14000** (Tailscale only). Tailscale CLI is `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
- **Deploy:** `scripts/deploy.sh` (pulls `main`, installs if packages changed, restarts, checks health, says DEPLOY OK / DEPLOY FAILED).
- **Restart only with:** `launchctl kickstart -k gui/$(id -u)/com.benprovan.rts-app`. Never start a second node by hand.
- **Reinstall agents after editing `deploy/*.plist`:** `scripts/install-service.sh`.
- `git pull` before starting work. Commit each working slice. Push only when Ben says. Cloud sessions use their own branch; the mini only runs `main`.
- File names lowercase, imports exact (a test enforces lowercase).
- Full setup brief: `docs/SETUP.md`.

## Change log

### 2026-12-12 — foundations
- Created repo, server, db, backup, deploy and install scripts, LaunchAgents, Tailscale serve entry on :14000 → :3010.
- Why a wait-loop launcher instead of launchd `PathState`: it can log *why* the service is not running, and it resumes by itself.
- Verified: `npm test` 3/3 pass. LaunchAgent (not a terminal) created and wrote `data/rts.db` and `data/logs` on the external drive with no macOS privacy prompt. Health OK locally and over the Tailscale URL. Backup job run through launchd produced a gzip in the internal backups folder. Drive-missing **simulated** by moving `repo/` away for 30 s: service logged "NOT RUNNING: external drive is not mounted", stayed in one waiting run (no crash loop), and came back by itself when the folder returned. A real unplug was not tested.
- Measured: server 43–50 MB RAM; internal-drive footprint 20 KB.

### 2026-12-12 — Git LFS
- Installed git-lfs 3.8.1 (13 MB, checksum matched the published one) to `~/.local/bin/git-lfs`; `git lfs install` created `~/.gitconfig` with the LFS filter. Added `.gitattributes` for image/audio/video/font/model types. No LFS files exist yet.

### 2026-12-12 — battle test 1
- Built the first playable battle (see "What exists"). Design choices: battalions not individuals; movement stops fire and exposes the rear, so retreating costs something; orders have a cooldown so tapping faster gains nothing.
- Fairness fix: unit decisions now use start-of-tick positions and unit separation is computed from one snapshot, because processing order was giving the bottom side about 65% of computer-vs-computer wins. A forced-mirror battle now ends in an exact draw.
- Opponent fix: the first version walked into deployed guns, so a player who did nothing won. It now keeps its screen outside enemy siege range, creeps its guns forward, and sends flankers when siege mechs are exposed.
- Verified: `npm test` 11/11 (determinism, replay from order log, side ownership, order cooldown, unit roles, flank damage, do-nothing always loses). In a 375×812 browser: intro, select, tap and drag orders, orders refused while paused, victory and defeat screens, play again; no console errors. Not verified: real finger feel and pace on an iPhone (the test browser was throttled, so speed was not judged by eye).
- Measured (`scripts/matchups.mjs`): computer vs computer over 200 battles 78 / 69 / 53 draws, average 105 s; doing nothing loses 50 of 50 in about 62 s.
- Multiplayer note: the simulation is deterministic within one JavaScript engine. Different engines can differ in the last digit of trig functions, so a future multiplayer mode should run the simulation on the server rather than trust two phones to agree.

### 2026-12-12 — battle test 2
- Added `advance` orders to the simulation (fight on the way) alongside `move` (march, never stop); the computer opponent still uses `move` and `attack` only, so its measured results are unchanged.
- Screen: multi-select by tapping, double-tap for all of a kind, group moves keep formation (spread capped at 20), Advance/March buttons, hold-to-march with a filling ring.
- Why visible buttons as well as the hold gesture: Ben's bar is "self-evident", and a hidden gesture alone is not.
- Verified: `npm test` 12/12, including advance halts and fires while march walks past. In a 375×812 browser: two-battalion advance, March button, hold-to-march, double-tap select-all, tap-again-to-drop; no console errors. Not verified on a real iPhone.

### 2026-12-12 — battle test 3
- Attack orders now chain to the next nearby enemy after a kill. Dragging on empty ground draws a selection box; a tap there is still an order, a hold is still a march.
- Verified: `npm test` 13/13. Balance unchanged (computer vs computer 71 / 76 / 53 draws over 200; doing nothing loses 50 of 50). In a 375×812 browser: box-select of four battalions, group advance keeping shape, enemy inspect, empty box clears; no console errors.
- Gotcha for tests: `step()` does nothing once a battle has a winner, so a loop waiting on a unit dying must also stop on `state.winner !== null` or it never ends.

### 2026-12-12 — battle test 4
- Ben asked for a stop/hold button, mainly to halt siege mechs part-way. Added a `stop` order (goes through the same 1.5 s order cooldown as everything else) and a Stop button beside Advance and March.
- Verified: `npm test` 14/14, including a siege battalion stopped mid-march that stays put and sets up. In a 375×812 browser the button shows ("set up here" for siege, "stay here" otherwise) and pressing it raises no errors; the mid-march halt itself was confirmed by the test, not by eye.

### 2026-12-12 — battle test 5
- Ben reported that tapping an enemy seemed to send the battalion to the ground under it. Checked in the browser: line mechs and flankers did get a real attack order, even with the tap 9 map units off-centre. Two causes of the impression: siege mechs turn an attack into a relocation to a firing spot (so their order really was drawn as a ground move), and the lock-on line was faint.
- Fix (screen only, rules unchanged): every enemy you have ordered an attack on gets amber corner brackets and the word TARGET, with a stronger amber line from each attacker, including siege mechs while they relocate. Enemy tap reach widened from 28 to 36 px.
- Hold-to-march ring is now 40 px radius (wider than a fingertip), shows a percentage, then turns white with "MARCH: let go"; the label sits above the finger.
- Verified in a 375×812 browser by screenshot: TARGET markers for a siege and a line attack, ring at 66% and at full, hold produced a `move` order; no console errors. `npm test` 14/14.

### 2026-12-12 — battle test 6 (self-update)
- Added `/version` and the client check described under "Self-update".
- Verified: `npm test` 14/14 (includes `/version`). In a 375×812 browser, with a battle running, touching a game file made the "New version ready" button appear within one check; after the battle, Play again reloaded the page onto the new fingerprint. The immediate-reload path (no battle running) shares the same code but was not separately exercised.

### 2026-12-12 — battle test 7 (individual mechs; stage 3 slice 1)
- Rewrote `sim.mjs` around individual mechs (see "Two levels"). Per-mech shields: a battalion's shield is split evenly between its mechs, and each recharges 5 s after it was last hit. Battalion `hp`/`shield` are now sums kept for the HUD and the computer opponent. Battalions close to 0.8 × range (`ENGAGE`) before stopping so the rear rank can reach. New events: `down` (one mech fell, with its position).
- Screen: each mech drawn where it stands (dimmer when hurt, thin ring = its shield), one tracer per firing mech to the mech it picked, a small flash and a lasting wreck where each falls.
- Unit numbers were not changed. Measured after the rewrite: line beats siege 1v1 in 20 s, line beats flankers in 13.5 s, flankers beat lone siege in 16 s; doing nothing loses 50 of 50 in about 60 s; battles average 82 s computer vs computer (was 105 s: focused fire on the nearest mechs kills faster).
- Fairness, measured over 600 computer-vs-computer battles: setups that are not exact mirrors split 218 bottom / 231 top. Exactly mirrored setups (both computers pick mirrored flank routes, about a quarter of battles) are knife-edge and rounding now tips a third of them to the top side instead of a draw (0 / 49 / 102 draws). This cannot occur against a human and was left alone; it is why the 200-battle matchup line now reads 63 / 94 / 43.
- Performance note: mech-to-mech pushing checks every pair, fine for about 50 mechs. A swarm of hundreds needs a grid first (slice 2).
- Verified: `npm test` 17/17 (new: front rank falls first and survivors close ranks; enemy mechs never overlap by more than 0.4; a battalion walks around a stationary friend without shoving it). In a 375×812 browser: battle runs, front-rank losses and wrecks visible, result screen appears, no console errors. Not verified: how it reads and feels on a real iPhone.

### 2026-12-12 — battle test 8 (deselect)
- Added a Deselect button beside Advance, March and Stop: clears the selection and sends no order. Works while paused.
- Verified in a 375×812 browser: with two battalions selected the four buttons fit on one row; pressing Deselect cleared the selection and issued 0 orders; no console errors.
