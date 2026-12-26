import { Component, computed, inject } from '@angular/core';
import { terrainInfo, weatherInfo } from '../../shared/field-tips';
import type { ArenaId, SideState, TerrainId, WeatherId } from '../../shared/damage-calc';
import { AbilityTip } from '../ability-tip/ability-tip';
import { CalcState, type SideId } from '../../states/calc';

interface Effect {
  id: keyof SideState;
  label: string;
  /** The most that can be laid, for those that pile up */
  layers?: number;
}

/** Weather, terrain and what lies on each side of the field */
@Component({
  selector: 'app-calc-field',
  imports: [AbilityTip],
  templateUrl: './calc-field.html',
  styleUrl: './calc-field.scss',
})
export class CalcField {
  protected readonly state = inject(CalcState);

  protected readonly sides: readonly { id: SideId; label: string }[] = [
    { id: 'mine', label: 'You' },
    { id: 'foe', label: 'Foe' },
  ];
  protected readonly rules = this.state.rules;
  /** Whether the game has what came with this generation */
  protected since(generation: number): boolean {
    return this.rules().gen.num >= generation;
  }
  protected readonly weathers = computed(() =>
    this.rules().weathers.map((id) => ({ id, about: weatherInfo(id, this.state.game()) })),
  );
  protected readonly terrains = computed(() =>
    this.rules().terrains.map((id) => ({ id, about: terrainInfo(id, this.state.game()) })),
  );
  protected readonly kinds = computed<readonly { label: string; effects: readonly Effect[] }[]>(
    () => [
      {
        label: 'Hazards',
        effects: [
          { id: 'stealthRock', label: 'Stealth Rock' } as const,
          { id: 'spikes', label: 'Spikes', layers: 3 } as const,
          { id: 'toxicSpikes', label: 'Toxic Spikes', layers: 2 } as const,
        ].filter(({ id }) => id === 'spikes' || this.since(4)),
      },
      {
        label: 'Screens',
        effects: [
          { id: 'reflect', label: 'Reflect' },
          { id: 'lightScreen', label: 'Light Screen' },
          // Not in Gen 4
          ...(this.rules().terrains.length
            ? [{ id: 'auroraVeil', label: 'Aurora Veil' } as const]
            : []),
        ],
      },
      {
        label: 'Others',
        effects: [
          { id: 'tailwind', label: 'Tailwind' } as const,
          { id: 'leechSeed', label: 'Leech Seed' } as const,
          { id: 'helpingHand', label: 'Helping Hand' } as const,
          { id: 'friendGuard', label: 'Friend Guard' } as const,
        ].filter(({ id }) => !id.match(/tailwind|friendGuard/) || this.since(4)),
      },
    ],
  );

  /** A second click takes it off, whatever the abilities bring */
  protected setWeather(weather: WeatherId): void {
    this.state.weather.set(this.state.field().weather === weather ? null : weather);
  }

  protected setArena(arena: ArenaId): void {
    this.state.arena.set(this.state.arena() === arena ? null : arena);
  }

  protected setTerrain(terrain: TerrainId): void {
    this.state.terrain.set(this.state.field().terrain === terrain ? null : terrain);
  }

  /** On or off, or one more layer */
  protected next(side: SideId, { id, layers }: Effect): void {
    const now = this.state.sides()[side][id];
    this.state.setSide(side, { [id]: layers ? (Number(now) + 1) % (layers + 1) : !now });
  }
}
