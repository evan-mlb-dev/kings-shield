// Gen 3 punctuation found in species names (Farfetch'd, Nidoran♀, Flabébé, Type: Null...)
export const TEXT_SYMBOLS: Record<number, string> = {
  0x1b: 'é',
  0xab: '!',
  0xac: '?',
  0xad: '.',
  0xae: '-',
  0xb0: '…',
  0xb1: '“',
  0xb2: '”',
  0xb3: '‘',
  0xb4: '’',
  0xb5: '♂',
  0xb6: '♀',
  0xb8: ',',
  0xba: '/',
  0xf0: ':',
};

/** Letters with accents. Not in TEXT_SYMBOLS: they would make random bytes look like a name */
export const ACCENTS: Record<number, string> = {
  ...letters(0x01, 'ÀÁÂÇÈÉÊËÌ'),
  ...letters(0x0b, 'ÎÏÒÓÔŒÙÚÛÑßàá'),
  ...letters(0x19, 'çèéêëì'),
  ...letters(0x20, 'îïòóôœùúûñ'),
};

function letters(from: number, text: string): Record<number, string> {
  return Object.fromEntries([...text].map((c, i) => [from + i, c]));
}

export const SYMBOL_BYTES: Record<string, number> = {
  ...Object.fromEntries(Object.entries(ACCENTS).map(([b, c]) => [c, Number(b)])),
  ...Object.fromEntries(Object.entries(TEXT_SYMBOLS).map(([b, c]) => [c, Number(b)])),
  "'": 0xb4,
};
