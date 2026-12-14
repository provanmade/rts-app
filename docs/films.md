# Films: the plan (all twelve made 2026-12-14; see `/films.html`)

Tool: Google **Gemini Omni 1.2 Flash** (Veo was withdrawn from this API on 2026-10-22; Omni is Google's replacement).
Made by `node scripts/films.mjs [name]`, each from one of our stills so the ink style carries over.

## Limits we design around
- One clip is 3 to 15 seconds. So every film is a **vignette: one picture coming to life, one thing happening.** No scenes, no cuts.
- Nobody speaks on screen. The Commander's log is recorded separately and played over the film, and shown as text under it.
- Each clip comes with its own sound (wind, machines). The game plays it only if Sound is on.
- Price: about 7 cents a second at 720p. The test (8 s) used 46,336 units = about $0.56. Expect 2 or 3 tries per film.

## The list (12 films, about 95 seconds)
| # | Film | Where it plays | From still | Secs | What happens |
|---|---|---|---|---|---|
| 1 | Home | behind the home screen, looping, portrait | home | 8 | dust drifts, the swarm creeps, slow push in. **Made: the test.** |
| 2 | Landing | before mission 0 | m0 | 10 | the ramp drops, two mechs step out into the dust |
| 3 | Site four | after mission 4 | m4 | 8 | the nest burns down; far off, lights come on across the plain |
| 4 | Venus | before mission 5 | venus | 8 | cloud rolls over the tower; winged shapes pass |
| 5 | The garden | before mission 9 | m9 | 8 | tenders work among the fronds; nothing looks up |
| 6 | Left standing | after mission 9, spared | m9 | 6 | the mechs turn and walk away; the garden glows |
| 7 | Burned | after mission 9, burned | m9 | 6 | the fronds catch, one after another |
| 8 | Ganymede | before mission 10 | m10 | 8 | lamps cross the ice bridge; one window lit ahead |
| 9 | Mirror | before mission 11 | m11 | 6 | the far line raises its guns first |
| 10 | The core | before mission 13 | m13 | 8 | the core pulses; the mech lowers its rifle a little |
| 11 | Ending: destroyed | after mission 13, core killed | m13 | 8 | the light goes out, rib by rib |
| 12 | Ending: held | after mission 13, held | m13 | 8 | the core opens; light floods the chamber |

Budget: about $6.70 if every film worked first time; realistically $15 to $20. Spent so far: about $0.56 of the $20.

## Order
1. Ben judges the test (`/films.html`).
2. If the style is right: films 2 and 3 (the Mars pair), wire them into the "Film to come" boxes, judge again in the game.
3. Then the rest.
