import type { PokemonDb } from '../models/pokemon/pokemon-db';
import { levelReached } from './evolutions';
import { learnLevel } from './learnset';
import { OFFICIAL_AUTHOR, showBuild, type ShownBuild } from './shared-builds';

/** Far from those of the player, also below 0 */
const FIRST_ID = -1_000_000;

/** The recommended builds of the game, as those the players share */
export function recommendedBuilds(db: PokemonDb): ShownBuild[] {
  const idOf = <T extends { id: number; name: string }>(all: Iterable<T>) =>
    new Map([...all].reverse().map((x) => [x.name, x.id]));
  const items = idOf(db.items.values());
  const moves = new Map([...db.moves.values()].map((m) => [m.name, m.id]));
  const natures = idOf(db.natures);
  let id = FIRST_ID;
  return Object.entries(db.builds).flatMap(([key, raws]) =>
    raws.flatMap((raw) => {
      id--;
      const species = db.species.get(Number(key));
      const own = species?.abilityIds?.find((a) => db.abilities.get(a)?.name === raw.ability);
      const ids = raw.moves.map((name) => moves.get(name) ?? 0);
      const from = raw.base ?? Number(key);
      const shown = showBuild(
        {
          id,
          created_at: '',
          game: db.game(),
          species: Number(key),
          ability: own ?? 0,
          innates: (species?.innateIds ?? []).filter((innate) => innate),
          item: items.get(raw.item) ?? -1,
          nature: natures.get(raw.nature) ?? -1,
          moves: ids,
          evs: [0, 0, 0, 0, 0, 0],
          unrestricted: false,
          // When it has evolved and knows its moves; TMs and tutors are not counted. The game puts a
          // few moves at level 101
          level_cap: Math.min(
            100,
            Math.max(1, levelReached(from, db), ...ids.map((move) => learnLevel(from, move, db))),
          ),
          title: raw.name || 'Recommended',
          note: raw.why,
          author: OFFICIAL_AUTHOR,
        },
        db,
      );
      return shown ? [{ ...shown, recommended: true, base: raw.base }] : [];
    }),
  );
}
