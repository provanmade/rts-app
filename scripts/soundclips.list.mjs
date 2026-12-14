// Which recorded clips the game carries, and where each is cut from. Used by scripts/soundclips.mjs.
//   src    the recording, under ../sound-sources/
//   pick   which separate sound inside it (0 = the first)
//   at     start at this second of the recording instead of `pick` (for old tapes whose hiss hides the gaps)
//   fade   share of the clip that fades out at the end (default 0.35)
//   take   seconds of the recording to use (default: the whole sound plus `tail` seconds of ring, 0.35)
//   speed  0.5 plays it an octave down and twice as long: how a rifle shot becomes a cannon, and a shotgun a shell burst
//   lp     take off everything above this many Hz
const R = 'red/', F = 'firearms/Prepared SFX Library/';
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
  // bomb: bigger and longer. Ben's pick
  bomb_a: { src: F + 'Model 12/K_17P.wav', pick: 1, take: 0.62, speed: 0.22, lp: 2500 },
  // A mech going down, and a battalion lost: real explosions recorded for films (USC "Red Library", CC0, on the
  // Internet Archive), at their true speed. Ben's picks, 2026-12-14, after turning down made sounds and slowed gunshots.
  ex_2: { src: R + 'R29-59-Three Large Explosions or Shells.wav', at: 4.52, take: 1.5, fade: 0.6 },
  big_1: { src: R + 'R09-53-Huge Explosion.wav', at: 0.14, take: 3.0, fade: 0.6 },
};
