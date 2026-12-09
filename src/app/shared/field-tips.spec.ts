import { rulesOf } from './calc-rules';
import { terrainInfo, weatherInfo } from './field-tips';

describe('Weather and terrain texts', () => {
  it('follow the rules of the game', () => {
    expect(rulesOf('radical-red').weathers).toContain('Snow');
    expect(weatherInfo('Hail', 'run-and-bun').description).not.toContain('Defense');
    expect(weatherInfo('Hail', 'elite-redux').description).toContain('Ice types: 1.5× Defense');
    expect(terrainInfo('Electric', 'run-and-bun').description).toContain('1.5× power');
    expect(terrainInfo('Electric', 'radical-red').description).toContain('1.3× power');
    expect(terrainInfo('Misty', 'unbound').description).toContain('Dragon moves: half power');
    expect(terrainInfo('Misty', 'elite-redux').description).toContain('Fairy moves: 1.3× power');
  });
});
