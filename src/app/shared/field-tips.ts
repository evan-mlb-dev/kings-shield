import type { GameId } from '../services/save-file-parser';
import { rulesOf } from './calc-rules';
import type { TerrainId, WeatherId } from './damage-calc';

/** What a weather or a terrain does, with the type whose icon stands for it */
export interface FieldInfo {
  name: string;
  symbol: string;
  description: string;
}

const HURTS = 'loses 1/16 of its HP each turn.';

/** By the rules the calc of the game goes by */
export function weatherInfo(weather: WeatherId, game: GameId): FieldInfo {
  const redux = game === 'elite-redux';
  const texts: Record<WeatherId, Omit<FieldInfo, 'name'>> = {
    Sun: { symbol: 'Fire', description: 'Fire moves: 1.5× damage.\nWater moves: half damage.' },
    Rain: {
      symbol: 'Water',
      description: 'Water moves: 1.5× damage.\nFire moves and Solar Beam: half damage.',
    },
    Sand: {
      symbol: 'Rock',
      description: `${rulesOf(game).gen.num > 3 ? 'Rock types: 1.5× Sp. Def.\n' : ''}Any type but Rock, Ground and Steel ${HURTS}\nSolar Beam: half damage.`,
    },
    Hail: {
      symbol: 'Ice',
      description: `${redux ? 'Ice types: 1.5× Defense.\n' : ''}Any type but Ice ${HURTS}\nSolar Beam: half damage.`,
    },
    Snow: {
      symbol: 'Ice',
      description: 'Ice types: 1.5× Defense.\nSolar Beam: half damage.\nHurts no one, unlike hail.',
    },
    'Heavy Rain': {
      symbol: 'Water',
      description: 'Water moves: 1.5× damage.\nFire moves fail.\nSolar Beam: half damage.',
    },
    'Strong Winds': {
      symbol: 'Flying',
      description: 'The Flying type is no longer weak to Electric, Ice and Rock.',
    },
    'Vicious Sandstorm': {
      symbol: 'Ground',
      description: `Rock and Ground types: 1.5× Sp. Def.\nAny type but Rock, Ground and Steel ${HURTS}\nSolar Beam: half damage.`,
    },
    Fog: {
      symbol: 'Ghost',
      description: 'Ghost types take 20% less damage.\nSolar Beam: half damage.',
    },
  };
  return { name: weather, ...texts[weather] };
}

/** They only count for the Pokémon on the ground: neither Flying types nor Levitate */
export function terrainInfo(terrain: TerrainId, game: GameId): FieldInfo {
  const redux = game === 'elite-redux';
  // Run & Bun keeps the boost of Gen 7
  const boost = game === 'run-and-bun' ? '1.5×' : '1.3×';
  const texts: Record<TerrainId, Omit<FieldInfo, 'name'>> = {
    Electric: {
      symbol: 'Electric',
      description: `Electric moves: ${boost} power.\nNo one can fall asleep.`,
    },
    Grassy: {
      symbol: 'Grass',
      description: `Grass moves: ${boost} power.\nHeals 1/16 of the HP each turn.${redux ? '' : '\nEarthquake and Bulldoze: half power.'}`,
    },
    Misty: {
      symbol: 'Fairy',
      description: `${redux ? `Fairy moves: ${boost} power.` : 'Dragon moves: half power.'}\nNo one can get a status.`,
    },
    Psychic: {
      symbol: 'Psychic',
      description: `Psychic moves: ${boost} power.\nPriority moves fail.`,
    },
    Toxic: {
      symbol: 'Poison',
      description: `Poison moves: ${boost} power.`,
    },
  };
  const { symbol, description } = texts[terrain];
  return {
    name: `${terrain} Terrain`,
    symbol,
    description: `${description}\nOnly for the Pokémon on the ground.`,
  };
}
