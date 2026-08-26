import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoadSave } from './load-save';

describe('LoadSave', () => {
  let component: LoadSave;
  let fixture: ComponentFixture<LoadSave>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoadSave],
    }).compileComponents();

    fixture = TestBed.createComponent(LoadSave);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Game shown', () => {
  it('can be another than the game of the save, and go back to it', async () => {
    const { PokemonDb } = await import('../../models/pokemon/pokemon-db');
    const { GameStateService } = await import('../../states/game-state');
    const { ShownGame } = await import('../../states/shown-game');
    const db = TestBed.inject(PokemonDb);
    const shown = TestBed.inject(ShownGame);
    const gameState = TestBed.inject(GameStateService);
    await db.useGame('radical-red');
    expect(shown.saveGame()).toBeNull();

    gameState.setPkmnData({ game: 'unbound', team: [], pc: [] } as never);
    await shown.show('unbound');
    expect(shown.saveGame()).toBeNull();

    await shown.show('elite-redux 2.65-final');
    expect(db.game()).toBe('elite-redux');
    expect(db.edition()).toBe('2.65-final');
    expect(shown.label()).toBe('Elite Redux 2.65 final');
    expect(shown.saveGame()?.key).toBe('unbound');

    // What was read from the data of a game is read again from the next one
    const { computed } = await import('@angular/core');
    const name = computed(() => db.species.get(1)?.name);
    expect(name()).toBe('Bulbasaur');
    await shown.backToSave();
    expect(db.game()).toBe('unbound');
    expect(name()).toBe(db.species.get(1)?.name);
    expect(shown.saveGame()).toBeNull();
    await db.useGame('radical-red');
  });
});
