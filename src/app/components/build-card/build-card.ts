import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';
import { ItemIcon } from '../../shared/icons/item-icon';
import { OfficialBadge } from '../../shared/icons/official-badge';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TypeSymbols } from '../../shared/icons/type-symbols';
import { abilitiesOf, type ShownBuild } from '../../shared/shared-builds';
import { NatureEffect } from '../../shared/nature-effect';
import { typeColor } from '../../shared/type-colors';
import { MoveRow } from '../move-row/move-row';

/** A build of a player; preview: not posted yet */
@Component({
  selector: 'app-build-card',
  imports: [
    ArchetypeIcon,
    DatePipe,
    ItemIcon,
    MoveRow,
    NatureEffect,
    OfficialBadge,
    PokemonSprite,
    RouterLink,
    TypeIcon,
    TypeSymbols,
  ],
  template: `
    @let build = shown().build;
    <header>
      <app-type-symbols [types]="shown().types" />
      <span class="medal">
        <app-pokemon-sprite [speciesId]="build.species" [name]="shown().species" />
      </span>
      <div class="names">
        <h2 [title]="build.title">{{ build.title }}</h2>
        <p class="species">
          @if (preview()) {
            <span>{{ shown().species }}</span>
          } @else {
            <a
              routerLink="/dex"
              [queryParams]="{ pokemon: build.species }"
              title="Open it in the Dex"
              >{{ shown().species }}</a
            >
          }
          @for (type of shown().types; track type) {
            <app-type-icon [name]="type" variant="square" />
          }
        </p>
        <p class="author">
          by
          @if (preview() || shown().recommended) {
            <b [class.official]="shown().recommended">{{ build.author || '…' }}</b>
          } @else {
            <button
              type="button"
              [title]="'See the builds of ' + build.author"
              (click)="authorPicked.emit(build.author)"
            >
              {{ build.author }}
            </button>
          }
          @if (shown().recommended) {
            <app-official-badge />
          }
        </p>
      </div>
      <div class="side">
        <span
          class="mode"
          [class.unrestricted]="build.unrestricted"
          [title]="
            build.unrestricted
              ? 'Has abilities or moves this Pokémon does not get by itself'
              : 'Everything in it is what this Pokémon gets by itself'
          "
          >{{ build.unrestricted ? 'Unrestricted' : 'Legal' }}</span
        >
        <ng-content select="app-build-votes" />
      </div>
    </header>

    <dl>
      <div>
        <dt>Ability</dt>
        <dd class="ability">
          <span class="icon">
            @if (abilities()[0].archetype; as archetype) {
              <app-archetype-icon [archetype]="archetype" />
            }
          </span>
          <span
            >{{ abilities()[0].label }} <small>{{ abilities()[0].fullDescription }}</small></span
          >
        </dd>
      </div>
      @for (innate of abilities().slice(1); track $index) {
        <div>
          <dt>Innate {{ $index + 1 }}</dt>
          <dd class="ability">
            <span class="icon">
              @if (innate.archetype; as archetype) {
                <app-archetype-icon [archetype]="archetype" />
              }
            </span>
            <span
              >{{ innate.name }} <small>{{ innate.fullDescription }}</small></span
            >
          </dd>
        </div>
      }
      <div>
        <dt>Item</dt>
        <dd [title]="shown().item?.description ?? ''">
          @if (shown().item; as item) {
            <app-item-icon [id]="item.id" [name]="item.name" />{{ item.name }}
            @if (shown().mega; as mega) {
              <small>Abilities of {{ mega.name }}</small>
            }
          } @else {
            —
          }
        </dd>
      </div>
      <div>
        <dt>Nature</dt>
        <dd>{{ shown().nature.name }} <app-nature-effect [nature]="shown().nature" /></dd>
      </div>
      <div>
        <dt>{{ shown().recommended ? 'From level' : 'Level cap' }}</dt>
        <dd>{{ build.level_cap }}</dd>
      </div>
      <div>
        <dt>EVs</dt>
        <dd>{{ shown().evs || '—' }}</dd>
      </div>
    </dl>

    <div class="moves">
      @for (move of shown().moves; track $index) {
        <app-move-row [move]="move" [mon]="shown().mon" />
      }
    </div>

    <p class="note">{{ build.note }}</p>
    <footer>
      @if (shown().recommended) {
        Recommended default
      }
      @if (build.created_at) {
        <time [attr.datetime]="build.created_at">{{ build.created_at | date: 'mediumDate' }}</time>
      }
    </footer>
    <!-- What can be done with it -->
    <ng-content />
  `,
  styleUrl: './build-card.scss',
  host: {
    class: 'type-tint',
    '[style.--type-1]': 'color(0)',
    '[style.--type-2]': 'color(1)',
  },
})
export class BuildCard {
  readonly shown = input.required<ShownBuild>();
  protected readonly abilities = computed(() => abilitiesOf(this.shown()));
  readonly preview = input(false);
  readonly authorPicked = output<string>();

  protected color(index: number): string {
    const { types } = this.shown();
    return typeColor(types[index] ?? types[0]);
  }
}
