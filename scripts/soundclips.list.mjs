// Which recorded clips the game carries, and where each is cut from. Used by scripts/soundclips.mjs.
//   src    the recording, under ../sound-sources/
//   pick   which separate sound inside it (0 = the first)
//   take   seconds of the recording to use (default: the whole sound plus `tail` seconds of ring, 0.35)
//   speed  0.5 plays it an octave down and twice as long: how a rifle shot becomes a cannon, and a shotgun a shell burst
//   lp     take off everything above this many Hz
const F = 'firearms/Prepared SFX Library/', X = 'combat/03_explosions_destruction/';
const K = n => X + ({ 0: 'explosion_crunch_000_48kHz_16bit_0.78s_e875be4e_s04', 1: 'explosion_crunch_001_48kHz_16bit_1.36s_5803a7f0_s04', 2: 'explosion_crunch_002_48kHz_16bit_1.26s_e0852ce0_s04',
  3: 'explosion_crunch_003_48kHz_16bit_1.55s_4b973e9c_s04', 4: 'explosion_crunch_004_48kHz_16bit_1.98s_b6838d5c_s04', low: 'low_frequency_explosion_000_48kHz_16bit_2s_84586419_s04' })[n] + '.wav';
export default {
  // AK-47, short bursts: close, and from a middle distance (with the ring of the place)
  ak_near_1: { src: F + 'AK-47/C_29P.wav', pick: 0 }, ak_near_2: { src: F + 'AK-47/C_29P.wav', pick: 1 },
  ak_mid_1: { src: F + 'AK-47/C_34P.wav', pick: 0, tail: 0.3 }, ak_mid_2: { src: F + 'AK-47/C_34P.wav', pick: 1, tail: 0.3 }, ak_mid_3: { src: F + 'AK-47/C_34P.wav', pick: 3, tail: 0.3 },
  // Carl Gustav M45 submachine gun (9 mm), short bursts
  smg_near_1: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 0 }, smg_near_2: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 1 }, smg_near_3: { src: F + 'Carl Gustav M45/G_33P.wav', pick: 2 },
  smg_mid_1: { src: F + 'Carl Gustav M45/G_22P.wav', pick: 0, tail: 0.25 }, smg_mid_2: { src: F + 'Carl Gustav M45/G_22P.wav', pick: 1, tail: 0.25 },
  // PPSh submachine gun: the fastest of the three
  ppsh_near_1: { src: F + 'PPSh/P_32P.wav', pick: 0 }, ppsh_near_2: { src: F + 'PPSh/P_32P.wav', pick: 1 },
  ppsh_mid_1: { src: F + 'PPSh/P_18P.wav', pick: 1, tail: 0.25 }, ppsh_mid_2: { src: F + 'PPSh/P_18P.wav', pick: 2, tail: 0.25 }, ppsh_mid_3: { src: F + 'PPSh/P_18P.wav', pick: 3, tail: 0.25 },
  // flak: the AK's long burst slowed down, so it is deeper and fires more slowly
  flak_1: { src: F + 'AK-47/C_36P.wav', pick: 0, take: 0.75, speed: 0.6 }, flak_2: { src: F + 'AK-47/C_36P.wav', pick: 1, take: 0.75, speed: 0.6 },
  // siege gun: one big shot, slowed down
  cannon_a: { src: F + 'Model 12/K_17P.wav', pick: 0, take: 0.85, speed: 0.45 },             // 12-gauge shotgun
  cannon_b: { src: F + 'Mosin Nagant/M_26P.wav', pick: 1, take: 0.8, speed: 0.42 },          // 7.62 rifle
  cannon_c: { src: F + 'Tikka/W_24P.wav', pick: 0, take: 0.9, speed: 0.5 },                  // .30-06 rifle
  // explosions: slowed shotgun and rifle blasts, and made ones from the second pack
  boom_a: { src: F + 'CD/H_16P.wav', pick: 0, take: 0.6, speed: 0.28, lp: 3500 },
  boom_b: { src: F + 'Mossberg/N_26P.wav', pick: 0, take: 0.7, speed: 0.3, lp: 4000 },
  boom_c: { src: K(3), tail: 0.1 }, boom_d: { src: K(1), tail: 0.05 }, boom_e: { src: K('low'), take: 1.7 },
  // bomb: bigger and longer
  bomb_a: { src: F + 'Model 12/K_17P.wav', pick: 1, take: 0.62, speed: 0.22, lp: 2500 },
  bomb_b: { src: K(4), tail: 0.05 },
  // something breaking up (a mech going down)
  crunch_1: { src: K(0), tail: 0.05 }, crunch_2: { src: K(2), tail: 0.05 },
};
