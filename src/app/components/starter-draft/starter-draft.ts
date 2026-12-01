import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import {
  createStarterSave,
  isTrainerName,
  TRAINER_NAME_LENGTH,
} from '../../services/elite-redux-starter';
import {
  type Season,
  SEASONS,
  TRAINER_GENDERS,
  type TrainerGender,
} from '../../shared/elite-redux-options';
import { RADICAL_RED } from '../../shared/evolutions';
import { looksOf } from '../../shared/player-looks';
import {
  createRadicalRedSave,
  formsByDex,
  radicalRedPool,
} from '../../services/radical-red-starter';
import { GAME_NAMES, SaveFileParser } from '../../services/save-file-parser';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { GameEditionState } from '../../states/game-edition';
import { GameStateService } from '../../states/game-state';
import { SaveBytesState } from '../../states/save-bytes';
import { SaveEditorSession } from '../../states/save-editor-session';
import { SoulLinkService } from '../../states/soul-link';
import {
  type DraftGame,
  DRAFTS,
  type DraftSide,
  linesOf,
  newDraft,
  ownerOf,
  picksOf,
  picksInARow,
  turnOf,
} from '../../states/starter-draft';

/** Draft whose save was already made, after a reload */
const CREATED_KEY = 'king_shield_starter_created';

function readCreated(): string | null {
  try {
    return sessionStorage.getItem(CREATED_KEY);
  } catch {
    return null;
  }
}

// The player keeps the same character and season from a run to the next
const GENDER_KEY = 'king_shield_starter_gender';
const SEASON_KEY = 'king_shield_starter_season';
const LOOK_KEY = 'king_shield_starter_look';

const GAMES = Object.keys(DRAFTS) as DraftGame[];

function readChoice<T extends string>(key: string, options: readonly T[], fallback: T): T {
  try {
    return options.find((option) => option === localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function readLook(): string | null {
  try {
    return localStorage.getItem(LOOK_KEY);
  } catch {
    return null;
  }
}

function keepChoice(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: chosen again next time
  }
}

const STATS = [
  ['hp', 'HP'],
  ['atk', 'Atk'],
  ['def', 'Def'],
  ['spa', 'SpA'],
  ['spd', 'SpD'],
  ['spe', 'Spe'],
] as const;

interface Offer {
  id: number;
  name: string;
  types: string[];
  total: number;
}

/** Champ select of a run: both players pick in turn, then each gets a save */
@Component({
  selector: 'app-starter-draft',
  imports: [PokemonSprite, RouterLink, TypeIcon],
  templateUrl: './starter-draft.html',
  styleUrl: './starter-draft.scss',
  // Data of its own: the save loaded on the site may be from another game
  providers: [PokemonDb],
})
export class StarterDraftPanel {
  private readonly db = inject(PokemonDb, { self: true });
  private readonly editions = inject(GameEditionState);
  private readonly parser = inject(SaveFileParser);
  private readonly gameState = inject(GameStateService);
  private readonly saveBytes = inject(SaveBytesState);
  private readonly session = inject(SaveEditorSession);
  protected readonly soulLink = inject(SoulLinkService);

  protected readonly nameLength = TRAINER_NAME_LENGTH;
  protected readonly stats = STATS;

  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly connected = computed(() => this.soulLink.status() === 'connected');
  private readonly state = this.soulLink.starter;
  protected readonly draft = computed(() => this.state()?.draft ?? null);

  protected readonly games = GAMES;
  protected readonly gameNames = GAME_NAMES;
  /** Of the next draft: that of the current one, else of the save loaded on the site */
  protected readonly game = linkedSignal<DraftGame>(
    () =>
      this.draft()?.game ??
      GAMES.find((game) => game === this.gameState.pkmnData()?.game) ??
      'radical-red',
  );
  /** Of the draft on screen */
  protected readonly shownGame = computed(() => this.draft()?.game ?? this.game());
  protected readonly ready = computed(() => this.db.game() === this.shownGame());
  protected readonly rules = computed(() => DRAFTS[this.shownGame()]);
  protected readonly slots = computed(() =>
    Array.from({ length: this.rules().picksEach }, (_, i) => i),
  );
  private readonly turn = computed(() => {
    const draft = this.draft();
    return draft ? turnOf(draft) : null;
  });
  protected readonly myTurn = computed(
    () => this.connected() && !!this.turn() && this.turn() === this.state()?.side,
  );
  /** Pokémon left to pick before the other player's turn */
  protected readonly inARow = computed(() => {
    const draft = this.draft();
    return draft ? picksInARow(draft) : 0;
  });
  protected readonly done = computed(() => !!this.draft() && !this.turn());

  protected readonly partnerName = computed(
    () =>
      this.soulLink.partnerStarterName() ||
      this.soulLink.partnerSave()?.trainerName ||
      'Your partner',
  );
  protected readonly name = this.soulLink.myStarterName;
  protected readonly nameValid = computed(() => isTrainerName(this.name()));

  protected readonly offers = computed(() => {
    const state = this.state();
    if (!state || !this.ready()) return [];
    return state.draft.offers.map((id, index) => ({
      ...this.offer(id),
      index,
      owner: this.ownerLabel(ownerOf(state.draft, index), state.side),
    }));
  });

  protected readonly teams = computed(() => {
    const state = this.state();
    if (!state || !this.ready()) return null;
    const partner: DraftSide = state.side === 'host' ? 'guest' : 'host';
    return {
      mine: picksOf(state.draft, state.side).map((id) => this.offer(id)),
      theirs: picksOf(state.draft, partner).map((id) => this.offer(id)),
    };
  });

  /** Position of the offer chosen but not picked yet */
  protected readonly selected = linkedSignal<number | null>(() => {
    const draft = this.draft();
    void draft?.picks.length;
    return null;
  });
  protected readonly hovered = signal<number | null>(null);

  protected readonly selectedOffer = computed(
    () => this.offers().find((o) => o.index === this.selected()) ?? null,
  );

  /** Pokémon described under the offers */
  protected readonly detail = computed(() => {
    const index = this.hovered() ?? this.selected();
    const offer = this.offers().find((o) => o.index === index);
    const species = offer && this.db.species.get(offer.id);
    if (!offer || !species) return null;
    const abilities = (ids: readonly number[]) =>
      [...new Set(ids)].map((id) => this.db.abilityOf(offer.id, id)).filter((a) => !!a);
    return {
      ...offer,
      baseStats: species.baseStats,
      abilities: abilities(species.abilityIds),
      innates: abilities(species.innateIds ?? []),
    };
  });

  protected readonly genders = TRAINER_GENDERS;
  protected readonly seasons = SEASONS;
  protected readonly gender = signal(readChoice(GENDER_KEY, TRAINER_GENDERS, 'Boy'));
  private readonly keptLook = signal(readLook());
  protected readonly looks = computed(() => looksOf(this.gender()));
  protected readonly look = computed(
    () => this.looks().find((look) => look.name === this.keptLook()) ?? this.looks()[0],
  );
  protected readonly season = signal(readChoice(SEASON_KEY, SEASONS, 'Autumn'));
  /** Radical Red: off for each new draft, then as in the save made */
  protected readonly randomAbilities = linkedSignal(() => {
    void this.draft()?.id;
    return this.created() && !!this.gameState.pkmnData()?.randomizer?.abilities;
  });
  /** Changed since the save was made */
  private readonly touched = signal(false);
  protected readonly choicesChanged = computed(() => this.created() && this.touched());

  private readonly createdFor = signal(readCreated());
  protected readonly created = computed(
    () => this.done() && this.createdFor() === this.draft()?.id && !!this.gameState.pkmnData(),
  );
  protected readonly canDownload = this.session.canDownload;
  /** Save that making the new one replaces */
  protected readonly replacedSave = computed(() =>
    this.gameState.pkmnData() ? this.gameState.saveName() : null,
  );
  protected readonly unsaved = computed(() => this.session.canDownload());

  constructor() {
    effect(() => void this.load(this.shownGame()));
  }

  private async load(game: DraftGame): Promise<boolean> {
    try {
      await this.db.useGame(game);
      return true;
    } catch (error) {
      console.error('Draft data not loaded:', error);
      this.error.set(
        `The ${GAME_NAMES[game]} data could not be loaded. Reload the page to try again.`,
      );
      return false;
    }
  }

  protected async start(): Promise<void> {
    const game = this.game();
    const draft = this.draft();
    const losing = draft && draft.picks.length > 0 && !this.created();
    if (
      losing &&
      !confirm(
        `Draw ${DRAFTS[game].offers} new Pokémon? The current picks are lost for both players.`,
      )
    ) {
      return;
    }
    if (!(await this.load(game))) return;
    const radicalRed = game === 'radical-red';
    this.soulLink.startStarterDraft(
      newDraft(
        game,
        radicalRed ? radicalRedPool(this.db) : this.db.draftPool,
        radicalRed
          ? linesOf(formsByDex(this.db), RADICAL_RED)
          : linesOf(this.db.forms, this.db.evolutions as Parameters<typeof linesOf>[1]),
      ),
    );
  }

  protected select(index: number): void {
    if (!this.myTurn()) return;
    this.selected.update((current) => (current === index ? null : index));
  }

  protected pick(): void {
    const index = this.selected();
    if (index !== null) this.soulLink.pickStarter(index);
  }

  protected setGender(gender: TrainerGender): void {
    this.gender.set(gender);
    this.touched.set(true);
    keepChoice(GENDER_KEY, gender);
  }

  protected setLook(name: string): void {
    this.keptLook.set(name);
    this.touched.set(true);
    keepChoice(LOOK_KEY, name);
  }

  protected setSeason(season: Season): void {
    this.season.set(season);
    this.touched.set(true);
    keepChoice(SEASON_KEY, season);
  }

  protected setRandomAbilities(on: boolean): void {
    this.randomAbilities.set(on);
    this.touched.set(true);
  }

  protected async createSave(): Promise<void> {
    const state = this.state();
    if (!state || !this.done() || !this.ready() || this.busy()) return;
    if (
      this.unsaved() &&
      !confirm(
        `${this.replacedSave()} has changes you did not download: they will be lost. Continue?`,
      )
    ) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const { game } = state.draft;
      const response = await fetch(`${game}-start.sav`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const template = new Uint8Array(await response.arrayBuffer());
      const trainerName = this.name().trim();
      const species = picksOf(state.draft, state.side);
      const bytes =
        game === 'radical-red'
          ? createRadicalRedSave(
              template,
              {
                trainerName,
                species,
                look: this.look(),
                randomAbilities: this.randomAbilities(),
              },
              this.db,
              this.parser,
            )
          : createStarterSave(
              template,
              { trainerName, species, gender: this.gender(), season: this.season() },
              this.db,
              this.parser,
            );
      const parsed = this.parser.parseSaveFile(bytes.slice().buffer);
      if (!parsed) throw new Error('unreadable save');
      const save = await this.editions.prepare(parsed);
      // A new run: nobody fainted, no locked Pokémon
      this.gameState.endRun();
      this.gameState.setSaveName(`${game}-${trainerName.replace(/[^\w-]+/g, '_')}.sav`);
      this.gameState.setPkmnData(save);
      this.saveBytes.set(bytes, true);
      this.createdFor.set(state.draft.id);
      this.touched.set(false);
      try {
        sessionStorage.setItem(CREATED_KEY, state.draft.id);
      } catch {
        // Storage unavailable: a reload offers to make the save again
      }
    } catch (error) {
      console.error('Starting save not made:', error);
      this.error.set(
        `The save could not be made: ${error instanceof Error ? error.message : error}`,
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected download(): void {
    try {
      this.session.download();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : String(error));
    }
  }

  private ownerLabel(owner: DraftSide | null, side: DraftSide): 'mine' | 'theirs' | null {
    return owner && (owner === side ? 'mine' : 'theirs');
  }

  private offer(id: number): Offer {
    const species = this.db.species.get(id);
    return {
      id,
      name: species?.name ?? `#${id}`,
      types: species?.types.map((t) => t.name) ?? [],
      total: Object.values(species?.baseStats ?? {}).reduce((sum, n) => sum + n, 0),
    };
  }
}
