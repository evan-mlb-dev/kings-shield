import { ACCENTS } from './gen3-text';
import { encodeText } from './save-editor';

it('writes the accents with the bytes of the game', () => {
  expect([ACCENTS[0x06], ACCENTS[0x16], ACCENTS[0x1b], ACCENTS[0x29]]).toEqual([
    'É',
    'à',
    'é',
    'ñ',
  ]);
  expect(encodeText('Écayon', 7)).toEqual([0x06, 0xd7, 0xd5, 0xed, 0xe3, 0xe2, 0xff]);
});
