import type { Move, MoveKind, MoveTag } from '../services/pokemon.models';

// The moves of every game but Elite Redux, whose data says it (see data/elite-redux-move-tags.mjs).
// Written like moveKey: lowercase letters and digits only
const keys = (names: string): ReadonlySet<string> => new Set(names.trim().split(/\s+/));

const TAGGED: Readonly<Record<MoveTag, ReadonlySet<string>>> = {
  /** Set an entry hazard */
  hazard: keys('spikes toxicspikes stealthrock stickyweb stoneaxe ceaselessedge'),
  /**
   * Raise stats of their side or lower those of the foe, every time they work. Not the moves that
   * only weaken their user, nor those that swap, copy or reset stat changes
   */
  stats: keys(`
    acidarmor acidspray acupressure agility amnesia appleacid aquastep aromaticmist aurawheel
    autotomize babydolleyes barrier bellydrum bittermalice breakingswipe bulkup bulldoze calmmind
    captivate charge charm chillingwater clangoroussoul coaching coil confide cosmicpower
    cottonguard cottonspore curse decorate defendorder defensecurl doubleteam dragondance
    drumbeating eerieimpulse electroshot electroweb esperwing faketears featherdance fellstinger
    filletaway firelash flamecharge flash flatter flowerguard flowershield gearup geomancy glaciate
    gravapple growl growth harden honeclaws howl icywind irondefense kinesis leer lowsweep
    luminacrash lunge magneticflux meditate memento metalsound meteorbeam minimize mudshot mudslap
    mysticalfire mysticalpower nastyplot nobleroar noretreat octolock orderup partingshot playnice
    pounce poweruppunch psyshieldbash quiverdance rapidspin rockpolish rocktomb rototiller
    sandattack scaleshot scaryface screech sharpen shellsmash shelter shiftgear skittersmack
    skullbash smokescreen snarl spicyextract spiritbreak stockpile strengthsap stringshot
    strugglebug stuffcheeks swagger sweetscent swordsdance syrupbomb tailglow tailwhip takeheart
    tarshot tearfullook thunderouskick tickle tidyup torchsong toxicthread trailblaze tropkick
    venomdrench victorydance withdraw workup zippyzap
  `),
  /** Set a weather or a terrain */
  field: keys(`
    chillyreception electricterrain grassyterrain hail mistyterrain psychicterrain raindance
    sandstorm snowscape sunnyday
  `),
  /**
   * Give a status condition, every time they work. Not those that wait for contact or for a switch
   */
  ailment: keys(`
    darkvoid glare grasswhistle hypnosis inferno lovelykiss mortalspin nuzzle poisongas
    poisonpowder sing sleeppowder spore stunspore thunderwave toxic toxicthread willowisp yawn
    zapcannon
  `),
  /** Heal, protect, set a screen or a substitute. Not the attacks that drain HP */
  stall: keys(`
    aquaring aromatherapy auroraveil banefulbunker burningbulwark craftyshield detect endure
    floralhealing healbell healingwish healorder healpulse ingrain junglehealing kingsshield
    leechseed lifedew lightscreen luckychant lunarblessing lunardance matblock milkdrink mist
    moonlight morningsun obstruct painsplit protect purify quickguard recover reflect refresh rest
    revivalblessing roost safeguard shoreup silktrap slackoff softboiled spikyshield substitute
    swallow synthesis wideguard wish
  `),
};

const TAGS = Object.keys(TAGGED) as MoveTag[];

/** Gen 4 Rapid Spin does not raise Speed yet */
const NO_SPEED = 'rapidspin';

/** @param key name of the move, in lowercase letters and digits only */
export function officialTags(key: string, description: string): readonly MoveTag[] {
  if (key === NO_SPEED && !/spe/i.test(description)) return [];
  return TAGS.filter((tag) => TAGGED[tag].has(key));
}

/** @param priority priority of the move for its user, whose ability may change it */
export function isOfKind(move: Move, kind: MoveKind | null, priority = move.priority): boolean {
  if (!kind || move.category === kind) return true;
  if (kind === 'priority') return priority > 0;
  return (move.traits.tags ?? []).some((tag) => tag === kind);
}
