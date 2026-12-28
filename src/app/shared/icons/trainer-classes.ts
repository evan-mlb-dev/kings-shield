/** How a trainer is drawn: public/images/trainers/<sprite>.png, see fetch-trainer-sprites.mjs */
export interface TrainerClass {
  sprite: string;
  /** Rival, Gym Leaders and the like: with a gold ring */
  special: boolean;
}

/** Those who matter: anyone else keeps the sprite of its class, whatever its name */
const SPECIAL =
  /^(Rival|(Sinnoh )?Leader|Elite Four|(Monotype )?Champion|((Team )?Aqua|(Team )?Magma|Rocket|Shadow|Light of Ruin) (Admins?|Leader)|Team Rocket Admin|Boss|Galactic Boss|Commander|Professor|Title Defense|Successor|Arcade Star|Castle Valet|Superboss|Pokémon Trainer|Steven|Wally|Chelle|Soupercell|Brendan|May|Red)\b/;

/** Characters with a sprite of their own, by a word of their name */
const PEOPLE: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    (
      'Roxanne Brawly Wattson Flannery Norman Winona Juan Sidney Phoebe Glacia Drake Steven Wallace ' +
      'Wally Archie Maxie Matt Shelly Courtney Tabitha Greta Lucy Spenser Brendan May Brock Misty ' +
      'Erika Koga Sabrina Blaine Giovanni Lorelei Bruno Agatha Lance Oak Red'
    )
      .split(' ')
      .map((name) => [name, `${name.toLowerCase()}-gen3`]),
  ),
  ...Object.fromEntries(
    (
      'Falkner Bugsy Whitney Morty Chuck Jasmine Pryce Clair Archer Ariana Roark Gardenia Fantina ' +
      'Maylene Byron Candice Volkner Aaron Bertha Flint Lucian Cyrus Mars Jupiter Saturn Buck ' +
      'Cheryl Marley Mira Riley Dahlia Darach'
    )
      .split(' ')
      .map((name) => [name, name.toLowerCase()]),
  ),
  Tate: 'tateandliza-gen3',
  Liza: 'tateandliza-gen3',
  Surge: 'ltsurge-gen3',
  Green: 'leaf-gen3',
  Terry: 'blue-gen3',
  Cynthia: 'cynthia-gen4',
  Wake: 'crasherwake',
  // SoulGold, in the clothes of others
  Silver: 'blue-gen3',
  Gold: 'brendan-gen3',
  Crystal: 'may-gen3',
  Blue: 'blue-gen3',
  // The rival, under the name the game keeps for them
  Cedric: 'barry',
  Dawn: 'dawn-gen4pt',
  Lucas: 'lucas-gen4pt',
};

/** By how their names start, the most precise first: the sprite, and that of a woman */
const CLASSES: readonly (readonly [RegExp, string, string?])[] = [
  [/^(Aqua|Team Aqua)/, 'teamaquagruntm-gen3', 'teamaquagruntf-gen3'],
  [/^(Magma|Team Magma)/, 'teammagmagruntm-gen3', 'teammagmagruntf-gen3'],
  [/^(Team Rocket|Rocket)/, 'teamrocketgruntm-gen3', 'teamrocketgruntf-gen3'],
  [/^Galactic/, 'galacticgrunt', 'galacticgruntf'],
  [/^(Shadow |Science Society )?Scientist/, 'scientist-gen3', 'scientistf'],
  [/^Shadow/, 'shadowtriad'],
  [/^Light of Ruin/, 'plasmagrunt', 'plasmagruntf'],
  [/^(Black (Ferrothorn|Emboar)|Terror Granbull|Gang Boss|Biker)/, 'biker-gen3'],
  [/^(Goon|Cue Ball)/, 'cueball-gen3'],
  [/^Gatekeeper/, 'policeman'],
  [/^(Wild|Spirit)/, 'unknown'],
  [/^Winstrate (Victoria)/, 'pokefanf-gen3'],
  [/^Winstrate Victor/, 'pokefan-gen3'],
  [/^Winstrate Vicky/, 'expertf-gen3'],
  [/^Winstrate Vivi/, 'lass-gen3'],
  [/^Dumbass Gambler|^Gambler/, 'gamer-gen3'],
  [/^Dumbass|^Clown/, 'clown'],
  [/^(Tester|Super Nerd)/, 'supernerd-gen3'],
  [/^Twins/, 'twins-gen3'],
  [/^Sis (&|And) Bro/, 'sisandbro-gen3'],
  [/^Sr\. & Jr\./, 'srandjr-gen3'],
  [/^Young Couple/, 'youngcouple-gen3'],
  [/^Old Couple/, 'oldcouple-gen3'],
  [/^Crush Kin/, 'crushkin-gen3'],
  [/^Interviewer/, 'interviewers-gen3'],
  [/^Double Team/, 'doubleteam'],
  [/^Belle & Pa/, 'bellepa'],
  [/^Triathlete/, 'triathleterunnerm-gen3', 'triathleterunnerf-gen3'],
  [/^Swimmer♀/, 'swimmerf-gen3'],
  [/^Swimmer/, 'swimmerm-gen3', 'swimmerf-gen3'],
  [/^Tuber/, 'tuber-gen3', 'tuberf-gen3'],
  [/^Youngster/, 'youngster-gen3'],
  [/^Lass/, 'lass-gen3'],
  [/^School Kid/, 'schoolkid-gen3', 'schoolkidf-gen3'],
  [/^Pok[ée]fan/, 'pokefan-gen3', 'pokefanf-gen3'],
  [/^Pok[ée] ?[Mm]aniac/, 'pokemaniac-gen3'],
  [/^Pok[ée] Kid/, 'pokekid'],
  [/^(Pokémon )?Breeder/, 'pokemonbreeder-gen3', 'pokemonbreederf-gen3'],
  [/^(Pokémon )?Ranger/, 'pokemonranger-gen3', 'pokemonrangerf-gen3'],
  [/^Psychic/, 'psychic-gen3', 'psychicf-gen3'],
  [/^(Expert|Sage)/, 'expert-gen3', 'expertf-gen3'],
  [/^Fisherman/, 'fisherman-gen3'],
  [/^Hiker/, 'hiker-gen3'],
  [/^Camper/, 'camper-gen3'],
  [/^Picnicker/, 'picnicker-gen3'],
  [/^Battle Girl/, 'battlegirl-gen3'],
  [/^Crush Girl/, 'crushgirl-gen3'],
  [/^Black Belt/, 'blackbelt-gen3'],
  [/^Bug Catcher/, 'bugcatcher-gen3'],
  [/^Bug Maniac/, 'bugmaniac-gen3'],
  [/^(Kindler|Firebreather)/, 'kindler-gen3'],
  [/^Hex Maniac/, 'hexmaniac-gen3'],
  [/^Channeler/, 'channeler-gen3'],
  [/^Medium/, 'medium'],
  [/^Ninja Boy/, 'ninjaboy-gen3'],
  [/^Bird Keeper/, 'birdkeeper-gen3'],
  [/^(Lady|Kimono Girl)/, 'lady-gen3'],
  [/^Rich Boy/, 'richboy-gen3'],
  [/^(Gentleman|PI|Mystery Man)/, 'gentleman-gen3'],
  [/^Socialite/, 'madame-gen4dp'],
  [/^Parasol Lady/, 'parasollady-gen3'],
  [/^Ruin Ma/, 'ruinmaniac-gen3'],
  // Radical Red names some pairs without their class
  [/^(Sailor|Edmond & Trevor)/, 'sailor-gen3'],
  [/^Guitarist/, 'guitarist-gen3'],
  [/^(Rocker|Shocker)/, 'rocker-gen3'],
  [/^Collector/, 'collector-gen3'],
  [/^(Beauty|Lola & Sheila)/, 'beauty-gen3'],
  [/^Aroma Lady/, 'aromalady-gen3'],
  [/^Dragon Tamer/, 'dragontamer-gen3'],
  [/^Tamer/, 'tamer-gen3'],
  [/^Juggler/, 'juggler-gen3'],
  [/^Burglar/, 'burglar-gen3'],
  [/^Engineer/, 'engineer-gen3'],
  [/^Painter/, 'painter-gen3'],
  [/^Artist/, 'artist-gen4'],
  [/^Skier/, 'skier', 'skierf'],
  [/^Cyclist/, 'cyclist-gen4', 'cyclistf-gen4'],
  [/^Jogger/, 'jogger'],
  [/^Worker/, 'worker-gen4'],
  [/^Roughneck/, 'roughneck-gen4'],
  [/^(Policeman|Officer)/, 'policeman-gen4'],
  [/^Nurse/, 'nurse'],
  [/^(Veteran|Mega Trainer)/, 'veteran-gen4', 'veteranf'],
  [/^Waitress/, 'waitress-gen4'],
  [/^Maid/, 'maid-gen4'],
  [/^Idol/, 'idol'],
  [/^Reporter/, 'reporter'],
  [/^Cameraman/, 'cameraman'],
  [/^Cowgirl/, 'cowgirl'],
  [/^Rancher/, 'rancher'],
  [/^Rival \(/, 'brendan-gen3'],
  // Two people who are nobody in particular
  [/ & /, 'acetrainercouple-gen3'],
];

/** The Ace Trainers, and those the official games do not know */
const OTHER = ['acetrainer-gen3', 'acetrainerf-gen3'] as const;

export function trainerClass(name: string, woman = false): TrainerClass {
  const special = SPECIAL.test(name);
  const known = special && name.split(/[^\p{L}]+/u).find((word) => Object.hasOwn(PEOPLE, word));
  if (known) return { sprite: PEOPLE[known], special };
  const [man, female = man] = CLASSES.find(([starts]) => starts.test(name))?.slice(1) ?? OTHER;
  return { sprite: (woman ? female : man) as string, special };
}

/** Every sprite there is, for fetch-trainer-sprites.mjs */
export const TRAINER_SPRITES: readonly string[] = [
  ...new Set([
    ...Object.values(PEOPLE),
    ...CLASSES.flatMap(([, ...sprites]) => sprites as string[]),
    ...OTHER,
  ]),
].sort();
