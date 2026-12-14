// Which recorded clips the game carries, and where each is cut from. Used by scripts/soundclips.mjs.
//   src    the recording, under ../sound-sources/
//   pick   which separate sound inside it (0 = the first)
//   at     start at this second of the recording instead of `pick` (for old tapes whose hiss hides the gaps)
//   fade   share of the clip that fades out at the end (default 0.35)
//   take   seconds of the recording to use (default: the whole sound plus `tail` seconds of ring, 0.35)
//   speed  0.5 plays it an octave down and twice as long: how a rifle shot becomes a cannon, and a shotgun a shell burst
//   lp     take off everything above this many Hz
const R = 'red/', F = 'firearms/Prepared SFX Library/', X = 'combat/03_explosions_destruction/';
const K = n => X + ({ 1: 'explosion_crunch_001_48kHz_16bit_1.36s_5803a7f0_s04' })[n] + '.wav';
export default {
  // AK-47, short bursts, close (line mechs)
  ak_near_1: { src: F + 'AK-47/C_29P.wav', pick: 0 }, ak_near_2: { src: F + 'AK-47/C_29P.wav', pick: 1 },
  // Carl Gustav M45 submachine gun (9 mm), short bursts (flankers)
  smg_near_1: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 0 }, smg_near_2: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 1 }, smg_near_3: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 2 },
  // PPSh submachine gun: the fastest of the three (skiffs)
  ppsh_near_1: { src: F + 'PPSh/P_32P.wav', pick: 0 }, ppsh_near_2: { src: F + 'PPSh/P_32P.wav', pick: 1 },
  // flak: the AK's long burst slowed down, so it is deeper and fires more slowly
  flak_1: { src: F + 'AK-47/C_36P.wav', pick: 0, take: 0.75, speed: 0.6 }, flak_2: { src: F + 'AK-47/C_36P.wav', pick: 1, take: 0.75, speed: 0.6 },
  // siege gun: one big rifle shot (7.62), slowed down. Ben's pick, 2026-12-14
  cannon_b: { src: F + 'Mosin Nagant/M_26P.wav', pick: 1, take: 0.8, speed: 0.42 },
  // siege shell landing: a slowed shotgun blast. Ben's pick
  boom_a: { src: F + 'CD/H_16P.wav', pick: 0, take: 0.6, speed: 0.28, lp: 3500 },
  // battalion lost: a made explosion from the second pack (not yet judged for this job)
  boom_d: { src: K(1), tail: 0.05 },
  // bomb: bigger and longer. Ben's pick
  bomb_a: { src: F + 'Model 12/K_17P.wav', pick: 1, take: 0.62, speed: 0.22, lp: 2500 },
  // A mech going down, and a battalion lost: candidates for Ben to choose from, 2026-12-14. He turned down the made
  // "crunch" sounds and slowed gunshots ("sound like gunfire"). These are real explosions recorded for films
  // (USC "Red Library", CC0, on the Internet Archive), at their true speed.
  ex_1: { src: R + 'R29-59-Three Large Explosions or Shells.wav', at: 0.14, take: 1.4, fade: 0.6 },
  ex_2: { src: R + 'R29-59-Three Large Explosions or Shells.wav', at: 4.52, take: 1.5, fade: 0.6 },
  ex_3: { src: R + 'R11-53-Explosive Blast.wav', at: 2.08, take: 1.6, fade: 0.6 },
  ex_4: { src: R + 'R30-06-Big Crisp Explosions.wav', at: 3.16, take: 1.6, fade: 0.6 },
  ex_5: { src: R + 'R30-07-Big Explosions Some Debris.wav', at: 12.56, take: 1.6, fade: 0.6 },
  ex_6: { src: R + 'R29-33-Large Explosion with Metal and Glass Debris.wav', at: 1.84, take: 2.4, fade: 0.6 },
  big_1: { src: R + 'R09-53-Huge Explosion.wav', at: 0.14, take: 3.0, fade: 0.6 },
  big_2: { src: R + 'R30-06-Big Crisp Explosions.wav', at: 9.76, take: 2.8, fade: 0.6 },
  big_3: { src: R + 'R09-49-Short Explosion with Debris.wav', at: 0.74, take: 3.0, fade: 0.6 },
  big_4: { src: R + 'R30-01-Large Explosions with Debris.wav', at: 14.24, take: 3.2, fade: 0.6 },
};
