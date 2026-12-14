// Which recorded clips the game carries, and where each is cut from. Used by scripts/soundclips.mjs.
//   src    the recording, under ../sound-sources/
//   pick   which separate sound inside it (0 = the first)
//   take   seconds of the recording to use (default: the whole sound plus `tail` seconds of ring, 0.35)
//   speed  0.5 plays it an octave down and twice as long: how a rifle shot becomes a cannon, and a shotgun a shell burst
//   lp     take off everything above this many Hz
const F = 'firearms/Prepared SFX Library/', X = 'combat/03_explosions_destruction/';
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
  // a mech going down: candidates for Ben to choose from (he turned down the made "crunch" sounds).
  // All are real shots slowed less than the shell, so they are shorter and sharper than a shell burst.
  down_1: { src: F + '1911/A_42P.wav', pick: 0, take: 0.5, speed: 0.5 },                      // .45 pistol, close
  down_2: { src: F + 'Nova/O_21P.wav', pick: 0, take: 0.5, speed: 0.4, lp: 5000 },            // 12-gauge, close
  down_3: { src: F + 'AK-47/C_29P.wav', pick: 1, take: 0.45, speed: 0.4 },                    // a burst slowed: several blasts in a row
  down_4: { src: F + 'CD/H_21P.wav', pick: 0, take: 0.4, speed: 0.33, lp: 3000 },             // 12-gauge, close, deeper
  down_5: { src: F + 'Savage 10 .300 Blackout/T_27P.wav', pick: 0, take: 0.5, speed: 0.45 },  // .300 rifle, close
  down_6: { src: F + 'Mosin Nagant/M_21P.wav', pick: 0, take: 0.45, speed: 0.55 },             // 7.62 rifle, close: the sharpest
};
