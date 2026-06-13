// What an Elite Redux move sets or changes, from its block of the game's MoveList.textproto:
//   hazard: sets an entry hazard, whatever its chance
//   stats: raises stats of its side or lowers those of the foe, every time it works. Not the moves
//     that only weaken their user, nor those that swap, copy or reset stat changes
//   field: sets a weather or a terrain
//   ailment: gives a status condition (burn, poison, paralysis, sleep, frostbite, bleeding), every
//     time it works. Not those that wait for contact or for a switch
//   stall: heals, protects, sets a screen or a substitute. Not the attacks that drain HP

const HAZARD =
  /^(SPIKES|SPIKE_HIT|TOXIC_SPIKES|STEALTH_ROCK|STEALTH_ROCK_HIT|STICKY_WEB|STICKY_WEB_HIT|CALTROPS|CREEPING_THORNS_HIT)$/;
const FIELD =
  /^((ELECTRIC|GRASSY|MISTY|PSYCHIC|TOXIC|FAIRY)_TERRAIN(_HIT)?|SUNNY_DAY|RAIN_DANCE|RAIN_HIT|SANDSTORM|SANDSTORM_HIT|HAIL|CHILLY_RECEPTION|EERIE_FOG|CLEAR_SKIES)$/;
const AILMENT =
  /^(SLEEP|YAWN|TOXIC|TOXIC_THREAD|POISON|GASTRO_ACID|PARALYZE|PARALYZE_IGNORE_TYPE|WILL_O_WISP|SPECTRAL_FLAME|FROSTBITE|BLEED)$/;
const STALL = new RegExp(
  `^(${[
    'RESTORE_HP|SOFTBOILED|REST|HEAL_BELL|PAIN_SPLIT|MORNING_SUN|SYNTHESIS|MOONLIGHT|SWALLOW|WISH',
    'INGRAIN|REFRESH|ROOST|HEALING_WISH|AQUA_RING|HEAL_PULSE|SHORE_UP|PURIFY|JUNGLE_HEALING',
    'REVIVAL_BLESSING|LEECH_SEED|PROTECT|ENDURE|MAT_BLOCK|QUICK_GUARD|LIGHT_SCREEN|REFLECT',
    'AURORA_VEIL|BARRIER|SAFEGUARD|MIST|LUCKY_CHANT|SMOKESCREEN|SUBSTITUTE',
  ].join('|')})$`,
);
/** Attacks: only when their chance is 100% */
const AILMENT_HIT = /^(SLEEP|POISON|PARALYZE|BURN|FROSTBITE|BLEED)_HIT$/;
const AILMENT_ARGUMENT = /MOVE_EFFECT_(SLEEP|POISON|TOXIC|PARALYSIS|BURN|FROSTBITE|BLEED)$/m;

/** Named after a stat: ATTACK_UP_2, SPEED_DOWN_HIT… */
const STAT =
  /^(ATTACK|DEFENSE|SPEED|SPECIAL_ATTACK|SP_ATTACK|SPECIAL_DEFENSE|ACCURACY|EVASION)_(\w+_)?(UP|DOWN)/;
/** Other effects that always change a stat, whatever the chance written next to them */
const ALWAYS = new Set(
  `ACUPRESSURE AROMATIC_MIST AUTOTOMIZE BELLY_DRUM BULK_UP BULLDOZE CALM_MIND CLANGOROUS_SOUL
  COACHING COIL CONVERSION CONVERSION_2 COSMIC_POWER CURSE DECORATE DEFENSE_CURL DRAGON_DANCE
  DRAIN_BRAIN ELECTRO_SHOT FELL_STINGER FILLET_AWAY FLATTER FLOWER_SHIELD GEAR_UP GEOMANCY GROWTH
  HOWL KARMA MAGNETIC_FLUX MEDITATE MEMENTO MINIMIZE MYSTIC_DANCE NOBLE_ROAR NO_RETREAT OCTOLOCK
  PARTING_SHOT QUIVER_DANCE RAPID_SPIN RIP_AND_TEAR ROTOTILLER SCARY_FACE SHARPEN SHELL_SMASH
  SHELTER SHIFT_GEAR SNAP_JAW SPICY_EXTRACT STOCKPILE STRENGTH_SAP STUFF_CHEEKS SWAGGER TAKE_HEART
  TAR_SHOT TICKLE TIDY_UP TOXIC_THREAD VENOM_DRENCH VICTORY_DANCE`.split(/\s+/),
);
/** Same, for the effects given as an argument */
const ARGUMENT = /MOVE_EFFECT_(\w+_PLUS_\d|SCALE_SHOT|WYRM_WIND|ORDER_UP|SYRUP)$/m;

export function moveTags(block) {
  const field = (name) => new RegExp(`^ {2}${name}: (.*)`, 'm').exec(block)?.[1];
  const effect = field('effect')?.replace('EFFECT_', '') ?? '';
  // An attack without a chance is not sure to work (Shot Put)
  const sure = field('split') === 'STATUS' || field('effect_chance') === '100';
  const stats =
    ALWAYS.has(effect) ||
    (sure && (STAT.test(effect) || effect === 'GRAV_APPLE')) ||
    ((sure || effect === 'TWO_TURN_SECONDARY') && ARGUMENT.test(block));
  const ailment =
    AILMENT.test(effect) ||
    (sure &&
      (AILMENT_HIT.test(effect) ||
        (/^(ARGUMENT_HIT|MORTAL_SPIN)$/.test(effect) && AILMENT_ARGUMENT.test(block))));
  return [
    ...(HAZARD.test(effect) ? ['hazard'] : []),
    ...(stats ? ['stats'] : []),
    ...(FIELD.test(effect) ? ['field'] : []),
    ...(ailment ? ['ailment'] : []),
    ...(STALL.test(effect) ? ['stall'] : []),
  ];
}
