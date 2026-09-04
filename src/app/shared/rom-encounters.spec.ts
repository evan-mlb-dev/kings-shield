import { romPlaces } from './rom-encounters';

const ROM = 0x08000000;

/** A ROM with just what is read: maps 0.0 to 0.4, each with the same grass, in location 88 */
function smallRom(): Uint8Array {
  const rom = new Uint8Array(0xb0000).fill(0xaa);
  const view = new DataView(rom.buffer);
  const pointer = (at: number, to: number) => view.setUint32(at, ROM + to, true);
  for (let i = 0; i < 12; i++) {
    rom.set([5, 4], 0x3000 + 4 * i);
    view.setUint16(0x3000 + 4 * i + 2, i ? 19 : 16, true);
  }
  pointer(0x2004, 0x3000);
  for (let map = 0; map < 5; map++) {
    const at = 0x1000 + 20 * map;
    rom.fill(0, at, at + 20);
    rom[at + 1] = map;
    pointer(at + 4, 0x2000);
    pointer(0x5000 + 4 * map, 0x6000);
  }
  rom[0x1000 + 20 * 5] = 0xff;
  pointer(0xa2ab4, 0x4000);
  pointer(0x4000, 0x5000);
  rom[0x6014] = 88;
  return rom;
}

describe('romPlaces', () => {
  it('reads the wild Pokémon of a GBA ROM, the slots of a species added up', () => {
    const places = romPlaces(smallRom(), 'run-and-bun', () => true);
    expect(places).toHaveLength(5);
    expect(places[4]).toEqual({
      id: '0.4',
      area: 88,
      tables: {
        land: [
          [4, 5, 19, 80],
          [4, 5, 16, 20],
        ],
      },
    });
  });

  it('finds nothing in another file', () => {
    expect(romPlaces(new Uint8Array(4096), 'run-and-bun', () => true)).toEqual([]);
    expect(romPlaces(new Uint8Array(4096), 'renegade-platinum', () => true)).toEqual([]);
  });
});
