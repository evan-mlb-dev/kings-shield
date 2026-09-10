import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { type SpriteTint, tintedSprite } from '../individual-colors';
import { SHINY_TIERS } from '../shiny-tiers';

const FALLBACK = 'images/pokemon/unknown.png';

/** "elite-redux/12" has its shiny sprite in "elite-redux/shiny/12" */
export function spritePath(id: number | string, shiny: boolean): string {
  const path = shiny ? String(id).replace(/(\d+)$/, 'shiny/$1') : id;
  return `images/pokemon/${path}.png`;
}

/** Sprite of a species; the rare and legendary shinies of Elite Redux fall back to the usual one */
export function spriteUrl(db: PokemonDb, speciesId: number, shiny: boolean, tier = 1): string {
  const name = shiny ? SHINY_TIERS[tier]?.sprites : undefined;
  if (name && db.shinyTiers.get(speciesId)?.includes(name)) {
    return `images/pokemon/elite-redux/${name}/${speciesId}.png`;
  }
  return spritePath(db.spriteId(speciesId), shiny);
}

@Component({
  selector: 'app-pokemon-sprite',
  template: `<img [src]="shown()" [alt]="name()" [title]="name()" (error)="onError()" />`,
  styles: `
    :host {
      display: inline-flex;
    }
    img {
      width: var(--sprite-size, 64px);
      height: var(--sprite-size, 64px);
      object-fit: contain;
      image-rendering: pixelated;
    }
  `,
})
export class PokemonSprite {
  private readonly db = inject(PokemonDb);
  readonly speciesId = input.required<number>();
  readonly name = input('');
  readonly shiny = input(false);
  /** Elite Redux: 2 rare, 3 legendary */
  readonly shinyTier = input(1);
  /** Elite Redux: colours of its own */
  readonly tint = input<SpriteTint | null>(null);

  /** Sprites are stored under Radical Red's species IDs, or in a folder of the game */
  private url(shiny: boolean): string {
    this.db.game();
    return spriteUrl(this.db, this.speciesId(), shiny, this.shinyTier());
  }

  protected readonly src = linkedSignal(() => this.url(this.shiny()));

  private readonly tinted = signal<{ src: string; tint: SpriteTint; url: string } | null>(null);

  /** The plain sprite until the tinted one is drawn */
  protected readonly shown = computed(() => {
    const tinted = this.tinted();
    const current = tinted && tinted.src === this.src() && tinted.tint === this.tint();
    return current ? tinted.url : this.src();
  });

  private readonly drawTinted = effect(() => {
    const src = this.src();
    const tint = this.tint();
    if (!tint || src === FALLBACK) return;
    void tintedSprite(src, tint).then((url) => {
      if (url) this.tinted.set({ src, tint, url });
    });
  });

  protected onError(): void {
    if (this.src() === FALLBACK) return;
    const normal = this.url(false);
    this.src.set(this.src() === normal ? FALLBACK : normal);
  }
}
