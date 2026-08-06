import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { Ability } from '../../services/pokemon.models';
import { comboOf, lastAbilityOf, type Placement } from '../../shared/elite-redux-combos';
import type { Combo } from '../../shared/elite-redux-personality';
import { MAX_TEAM_SIZE } from '../../states/game-state';
import { LevelCapState } from '../../states/level-cap';
import { SaveEditorSession } from '../../states/save-editor-session';
import { UnrestrictedState } from '../../states/unrestricted';
import { RandomInnates } from '../random-innates/random-innates';

/** Elite Redux: the ways a Pokémon can have a combo, each with a button that adds one */
@Component({
  selector: 'app-combo-ways',
  imports: [RandomInnates],
  template: `
    <h3 class="accent-title">
      Combo <span class="count">{{ ways().length }}</span>
    </h3>
    <p class="hint">
      With random abilities and innates; in grey, what comes along. Add one that has them already,
      or use Find a combo in the Save Editor for one you have: it may not have every way.
    </p>
    <ul class="combo-ways">
      @for (way of ways(); track $index) {
        <li>
          <div class="parts">
            @for (part of way.parts; track part.place) {
              <span
                class="part"
                [class.wanted]="part.wanted"
                [title]="part.ability?.description ?? ''"
                ><small>{{ part.place }}</small> {{ part.ability?.name }}</span
              >
            }
          </div>
          <button
            type="button"
            class="add"
            [disabled]="session.comboBlocked() !== null"
            [title]="
              session.comboBlocked() ??
              (teamFull()
                ? 'Your team is full: it goes to the PC'
                : 'At the level cap, with these abilities')
            "
            (click)="addWith(way.combo)"
          >
            + Add to {{ teamFull() ? 'PC' : 'team' }}
          </button>
        </li>
      } @empty {
        <li class="hint">This Pokémon cannot have them together.</li>
      }
    </ul>
    @if (asking()) {
      <app-random-innates [on]="false" (answer)="answer($event)" />
    }
  `,
  styleUrl: './combo-ways.scss',
  host: { '(keydown.escape)': 'asking.set(null)' },
})
export class ComboWays {
  private readonly db = inject(PokemonDb);
  readonly speciesId = input.required<number>();
  readonly name = input.required<string>();
  readonly placements = input.required<readonly Placement[]>();
  readonly wanted = input.required<readonly Ability[]>();
  /** What to tell once one was added, or could not be */
  readonly added = output<{ ok: boolean; text: string; edited: boolean }>();

  /** With what comes along */
  protected readonly ways = computed(() => {
    const id = this.speciesId();
    const species = this.db.species.get(id);
    if (!species) return [];
    const last = lastAbilityOf(this.db);
    return this.placements().map((placement) => {
      const combo = comboOf(id, species, placement, last);
      const parts = [...combo.picks].map(([target, ability]) => ({
        place: target === 'ability' ? 'Ability' : `Innate ${target + 1}`,
        ability: this.db.abilities.get(ability),
        wanted: placement.targets.includes(target),
      }));
      return { combo, parts };
    });
  });

  protected readonly session = inject(SaveEditorSession);
  private readonly unrestricted = inject(UnrestrictedState).on;
  private readonly levelCap = inject(LevelCapState).cap;
  protected readonly teamFull = computed(
    () => (this.session.plannedTeam() ?? this.session.save()?.team ?? []).length >= MAX_TEAM_SIZE,
  );
  /** Waits for the innates of the run to be made random */
  protected readonly asking = linkedSignal<Combo | null>(() => {
    this.ways();
    return null;
  });

  protected addWith(combo: Combo): void {
    if (this.session.save()?.run?.innates === false) this.asking.set(combo);
    else this.addNow(combo);
  }

  protected answer(yes: boolean): void {
    const combo = this.asking();
    this.asking.set(null);
    if (!yes || !combo) return;
    try {
      this.session.setRun({ innates: true });
    } catch (error) {
      this.tell(false, (error as Error).message);
      return;
    }
    this.addNow(combo);
  }

  private addNow(combo: Combo): void {
    try {
      const wanted = this.wanted().map((a) => a.id);
      const { inTeam } = this.session.addWithCombo(
        this.speciesId(),
        this.levelCap(),
        combo,
        wanted,
      );
      // Its innates can then be seen and changed in the editor
      this.unrestricted.set(true);
      const where = inTeam ? 'joined your team' : 'went to the PC: your team is full';
      this.tell(true, `${this.name()} ${where}.`);
    } catch (error) {
      this.tell(false, (error as Error).message);
    }
  }

  private tell(ok: boolean, text: string): void {
    this.added.emit({ ok, text, edited: ok });
  }
}
