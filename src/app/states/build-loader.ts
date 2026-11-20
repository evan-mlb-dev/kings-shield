import { inject, Injectable } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { type Ability, Pokemon } from '../services/pokemon.models';
import type { ParsedPokemon, Stats } from '../services/save-file-parser';
import { randomizedAbilityIds } from '../shared/ability-randomizer';
import { learnableMoves, progressStage, unrestrictedMoves } from '../shared/learnset';
import type { ShownBuild } from '../shared/shared-builds';
import { STAT_LABELS } from '../shared/training';
import { pokemonKey } from './game-state';
import { LevelCapState } from './level-cap';
import { MoveRemindersState } from './move-reminders';
import { type PokemonEdit, SaveEditorSession } from './save-editor-session';
import { UnrestrictedState } from './unrestricted';

export interface Loaded {
  /** Its key now */
  key: string;
  /** What it could not have, and what changed along */
  notes: string[];
}

const listOf = (parts: readonly (Ability | { name: string })[]) =>
  parts.map((p) => ('label' in p ? p.label : p.name)).join(', ');

/** Gives a shared build to a Pokémon of the save: what it can have now, the rest is told */
@Injectable({ providedIn: 'root' })
export class BuildLoader {
  private readonly db = inject(PokemonDb);
  private readonly session = inject(SaveEditorSession);
  private readonly unrestricted = inject(UnrestrictedState).on;
  private readonly levelCap = inject(LevelCapState).cap;
  private readonly reminders = inject(MoveRemindersState);

  /** A new one, in the team when there is room */
  add(shown: ShownBuild): Loaded & { inTeam: boolean } {
    const { mon, inTeam } = this.session.add(shown.base ?? shown.build.species, this.levelCap());
    const loaded = this.load(mon, shown);
    this.session.lastAdded.set(loaded.key);
    return { ...loaded, inTeam };
  }

  load(mon: ParsedPokemon, shown: ShownBuild): Loaded {
    const { build } = shown;
    const notes: string[] = [];
    // It asks for what only this mode gives
    if (build.unrestricted && !this.unrestricted()) {
      this.unrestricted.set(true);
      notes.push('Unrestricted mode is now on');
    }

    const evs = Object.fromEntries(STAT_LABELS.map(([stat], i) => [stat, build.evs[i]]));
    const trained = build.evs.some((ev) => ev > 0);
    const countsEvs = !!this.session.training()?.evs;
    if (trained && !countsEvs) notes.push('EVs are off in this run');
    const { slots, waiting } = this.movesFor(mon, shown);
    this.session.apply(mon, {
      nature: build.nature,
      evs: trained && countsEvs ? (evs as unknown as Stats) : undefined,
      moves: slots.some((id) => id) ? slots.filter((id) => id) : undefined,
    });
    if (waiting.length) {
      notes.push(`${listOf(waiting)}: not available yet, kept as a reminder in the Save Editor`);
    }

    const extended = this.session.extended();
    const refused = shown.base ? '' : this.giveAbilities(this.again(mon), shown);
    if (refused) notes.push(refused);
    if (!extended && this.session.extended()) {
      notes.push('The next Pokémon you catch, and those that evolve, now get a random ability');
    }

    // Last: a Mega Stone changes the abilities looked at
    if (build.item && (shown.base || build.item !== this.again(mon).heldItem)) {
      const bag = this.session.holdableItems();
      const held = this.again(mon).heldItem;
      if ([held, ...(bag?.items ?? []), ...(bag?.berries ?? [])].includes(build.item)) {
        this.session.apply(this.again(mon), { item: build.item });
        if (shown.base) notes.push(...this.giveMegaAbility(this.again(mon), shown));
      } else notes.push(`${shown.item?.name}: not in the bag`);
    }

    const key = pokemonKey(this.again(mon));
    this.session.moveLayouts.update((all) => new Map(all).set(key, slots));
    this.reminders.set(
      key,
      waiting.map((m) => m.id),
    );
    return { key, notes };
  }

  /** The same one, after an edit: its key may have changed, not its place */
  private again({ location, box, slot }: ParsedPokemon): ParsedPokemon {
    const save = this.session.save()!;
    return [...save.team, ...save.pc].find(
      (p) => p.location === location && p.box === box && p.slot === slot,
    )!;
  }

  private movesFor(mon: ParsedPokemon, { moves }: ShownBuild) {
    const learnset = learnableMoves(
      mon.speciesId,
      Pokemon.fromParsed(mon, this.db).level ?? 1,
      this.session.ownedTms(),
      this.db,
      progressStage(this.levelCap(), this.db),
      mon.randomMoves,
    );
    const known = this.unrestricted()
      ? unrestrictedMoves(learnset, this.db, this.db.game())
      : learnset;
    const ready = new Set([
      ...mon.moves,
      ...known.filter((l) => l.available).map((l) => l.move.id),
    ]);
    const slots = [0, 1, 2, 3].map((i) => (moves[i] && ready.has(moves[i].id) ? moves[i].id : 0));
    return { slots, waiting: moves.filter((m) => !ready.has(m.id)) };
  }

  /** Returns why not, when it keeps its own */
  private giveAbilities(mon: ParsedPokemon, { ability, innates, build }: ShownBuild): string {
    const now = Pokemon.fromParsed(mon, this.db);
    const sameInnates = now.innates.every((i, at) => i.ability.id === build.innates[at]);
    if (now.ability?.id === ability.id && sameInnates) return '';
    const wanted = listOf(sameInnates ? [ability] : [ability, ...innates]);
    const edit = this.abilityEdit(mon, build, sameInnates);
    if (typeof edit === 'string') return `${wanted}: ${edit}`;
    try {
      this.session.apply(mon, edit);
      return '';
    } catch (error) {
      return `${wanted}: ${(error as Error).message}`;
    }
  }

  /** With its stone, a Mega has its own ability in the slot of the one it had */
  private giveMegaAbility(mon: ParsedPokemon, { ability, build }: ShownBuild): string[] {
    if (this.session.save()?.randomizer?.abilities) {
      return [`${ability.label}: not known in a run with random abilities`];
    }
    const at = this.db.species.get(build.species)?.abilityIds?.indexOf(ability.id) ?? -1;
    if (at >= 0) this.session.apply(mon, { ability: at === 0 ? 2 : at === 1 ? 0 : 1 });
    return [];
  }

  private abilityEdit(
    mon: ParsedPokemon,
    { ability, innates }: ShownBuild['build'],
    sameInnates: boolean,
  ): PokemonEdit | string {
    const game = this.db.game();
    const species = this.db.species.get(mon.speciesId)!;
    const random = this.session.save()?.randomizer;
    const free = this.unrestricted();
    if (game === 'elite-redux' && free && random?.innates) {
      const blocked = this.session.comboBlocked();
      if (blocked) return blocked;
      const places = (species.innateIds ?? []).flatMap((id, slot) => (id ? [slot] : []));
      const combo = this.session
        .combos(mon, [ability, ...innates])
        .find(
          ({ picks }) =>
            picks.get('ability') === ability &&
            places.every((slot, i) => picks.get(slot as 0 | 1 | 2) === innates[i]),
        );
      return combo ? { combo } : 'this Pokémon cannot have them together';
    }
    if (!sameInnates && random?.innates) return 'only in Unrestricted mode';
    if (!sameInnates) return 'turn on Random innates in the Save Editor, then load it again';

    const own = randomizedAbilityIds(species.abilityIds ?? [], mon.speciesId, mon.randomAbilities);
    const at = own.indexOf(ability);
    if (game === 'elite-redux') {
      if (at >= 0 && !random?.abilities) return { ability: at === 0 ? 2 : at === 1 ? 0 : 1 };
      return free ? { abilityId: ability } : 'only in Unrestricted mode';
    }
    if (game === 'renegade-platinum') {
      return free ? { abilityId: ability } : 'only in Unrestricted mode';
    }
    if (at < 0) return 'its species does not have it in this save';
    const hidden = !!mon.hiddenAbility && !!own[0];
    const bag = this.session.abilityItems();
    const missing =
      ((at === 0) !== hidden && !bag?.patch) ||
      (at > 0 && at - 1 !== mon.abilitySlot && !bag?.pill);
    if (missing && !free) return 'needs an Ability Pill or Patch in the bag';
    return { ability: at === 0 ? 2 : at === 1 ? 0 : 1 };
  }
}
