import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { ParsedPokemon, ParsedSave, SaveFileParser } from '../services/save-file-parser';
import { SaveFileWriter } from '../services/save-file-writer';
import { GameStateService, markTwins, pokemonKey } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';

const mon = (speciesId: number, slot: number, metLocation: number): ParsedPokemon =>
  ({
    ...{ location: 'box', box: 1, slot, personality: 7, trainerId: 1, secretId: 2 },
    ...{ speciesId, metLocation, experience: 0, nickname: '', ivs: { hp: metLocation } },
  }) as unknown as ParsedPokemon;
const save = (...pc: ParsedPokemon[]) => ({ team: [], pc }) as unknown as ParsedSave;

describe('Pokémon with the same personality', () => {
  it('are told apart, wherever they are in the PC', () => {
    const keys = (of: ParsedSave) => {
      markTwins(of);
      return of.pc.map((p) => `${p.speciesId} ${pokemonKey(p)}`).sort();
    };
    const first = keys(save(mon(10, 1, 5), mon(20, 2, 6)));
    expect(first).toEqual(['10 7-1-2', '20 7-1-2~1']);
    expect(keys(save(mon(20, 1, 6), mon(10, 2, 5)))).toEqual(first);
  });

  it('keep their number once one of them is edited', () => {
    const before = save(mon(10, 1, 5), mon(20, 2, 6));
    markTwins(before);
    const after = save({ ...mon(10, 1, 5), personality: 8 }, mon(20, 2, 6));
    markTwins(after, before);
    expect(after.pc.map(pokemonKey)).toEqual(['8-1-2', '7-1-2~1']);
    // Given the personality of another one
    const twins = save(mon(10, 1, 5), { ...mon(20, 2, 6), experience: 9 });
    markTwins(twins, save({ ...mon(10, 1, 5), personality: 8 }, twins.pc[1]));
    expect(twins.pc.map(pokemonKey)).toEqual(['7-1-2~1', '7-1-2']);
  });

  it('do not hide each other', () => {
    localStorage.clear();
    const state = TestBed.inject(GameStateService);
    state.setPkmnData(save(mon(10, 1, 5), mon(20, 2, 6)));
    state.addToTeam(state.pc()[0]);
    expect(state.pc()).toHaveLength(1);
    state.faint(state.pc()[0]);
    expect([state.team().length, state.fainted().length]).toEqual([1, 1]);
  });
});

const SAVE = resolve(process.cwd(), 'test-data/radical-red/team-level-34.sav');

describe.skipIf(!existsSync(SAVE))('Twins in the save', () => {
  it('keeps the one that leaves the team for the other', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    let bytes = new Uint8Array(readFileSync(SAVE));
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    const raw = opened.editor.bytes;
    const parse = () => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;
    const all = (of: ParsedSave) => [...of.team, ...of.pc];
    const species = (mons: readonly ParsedPokemon[]) => mons.map((p) => p.speciesId).sort();
    const { team, pc } = parse();
    // One of the PC gets the personality and the trainer of the first of the team
    const ids = (p: ParsedPokemon) => {
      const out = new DataView(new ArrayBuffer(8));
      out.setUint32(0, p.personality, true);
      out.setUint16(4, p.trainerId, true);
      out.setUint16(6, p.secretId, true);
      return new Uint8Array(out.buffer);
    };
    const wanted = pc.find((p) => !p.isEgg)!;
    const old = ids(wanted);
    for (let i = 0; i + 8 <= raw.length; i++)
      if (old.every((b, j) => raw[i + j] === b)) raw.set(ids(team[0]), i);
    // With its checksums
    bytes = new Uint8Array(opened.editor.toBytes());

    const state = TestBed.inject(GameStateService);
    const session = TestBed.inject(SaveEditorSession);
    const before = parse();
    state.setPkmnData(before);
    TestBed.inject(SaveBytesState).set(bytes);
    TestBed.tick();
    const joining = state.pc().find((p) => p.box === wanted.box && p.slot === wanted.slot)!;
    expect(joining.personality).toBe(team[0].personality);
    state.setTeam([joining, ...state.team().slice(1)]);
    expect(session.partyChanged()).toBe(true);
    session.saveToSite();
    TestBed.tick();

    const written = new SaveFileParser().parseSaveFile(
      TestBed.inject(SaveBytesState).bytes()!.slice().buffer,
    )!;
    expect(species(all(written))).toEqual(species(all(before)));
    expect(written.team[0].speciesId).toBe(wanted.speciesId);
    expect(state.team()[0].speciesId).toBe(wanted.speciesId);
    expect(state.pc().some((p) => p.speciesId === team[0].speciesId)).toBe(true);
  });
});
