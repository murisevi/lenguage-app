import { danishA0AudioUrl } from '../seed/audio.ts';

export interface DanishNumberItem {
  value: number;
  word: string;
  audioUrl: string;
  breakdownEs: string;
  category: '0_20' | 'tens' | 'compound_base20';
}

const UNITS: Record<number, string> = {
  0: 'nul',
  1: 'en',
  2: 'to',
  3: 'tre',
  4: 'fire',
  5: 'fem',
  6: 'seks',
  7: 'syv',
  8: 'otte',
  9: 'ni',
  10: 'ti',
  11: 'elleve',
  12: 'tolv',
  13: 'tretten',
  14: 'fjorten',
  15: 'femten',
  16: 'seksten',
  17: 'sytten',
  18: 'atten',
  19: 'nitten',
};

const TENS: Record<number, { word: string; noteEs: string }> = {
  20: { word: 'tyve', noteEs: '20 (base decimal)' },
  30: { word: 'tredive', noteEs: '30 (base decimal)' },
  40: { word: 'fyrre', noteEs: '40 (base decimal)' },
  50: { word: 'halvtreds', noteEs: 'halvtredsindstyve = 2,5 × 20' },
  60: { word: 'tres', noteEs: 'tresindstyve = 3 × 20' },
  70: { word: 'halvfjerds', noteEs: 'halvfjerdsindstyve = 3,5 × 20' },
  80: { word: 'firs', noteEs: 'firsindstyve = 4 × 20' },
  90: { word: 'halvfems', noteEs: 'halvfemsindstyve = 4,5 × 20' },
};

export function toDanishNumber(n: number): DanishNumberItem {
  const clamped = Math.max(0, Math.min(99, Math.floor(n)));
  const audioUrl = danishA0AudioUrl(`number-${clamped}`);
  if (clamped < 20) {
    return {
      value: clamped,
      word: UNITS[clamped]!,
      audioUrl,
      breakdownEs: clamped < 13 ? 'Número básico' : `${clamped - 10} + 10`,
      category: '0_20',
    };
  }

  const ten = Math.floor(clamped / 10) * 10;
  const unit = clamped % 10;
  const tenInfo = TENS[ten]!;

  if (unit === 0) {
    return {
      value: clamped,
      word: tenInfo.word,
      audioUrl,
      breakdownEs: tenInfo.noteEs,
      category: 'tens',
    };
  }

  const unitWord = UNITS[unit]!;
  return {
    value: clamped,
    word: `${unitWord}og${tenInfo.word}`,
    audioUrl,
    breakdownEs: `${unit} y ${ten} (unidades antes que decenas · ${tenInfo.noteEs})`,
    category: ten >= 50 ? 'compound_base20' : 'tens',
  };
}

export function generateNumberDrillBatch(
  mode: 'a0_0_20' | 'base20_50_99' | 'all_0_99',
  count = 10
): DanishNumberItem[] {
  const min = mode === 'base20_50_99' ? 50 : 0;
  const max = mode === 'a0_0_20' ? 20 : 99;
  const chosen = new Set<number>();

  let guard = 0;
  while (chosen.size < count && guard < 200) {
    guard += 1;
    const val = min + Math.floor(Math.random() * (max - min + 1));
    chosen.add(val);
  }
  return [...chosen].map(toDanishNumber);
}

const NUMBER_BY_WORD = new Map<string, DanishNumberItem>(
  Array.from({ length: 100 }, (_, n) => toDanishNumber(n)).map((item) => [item.word, item])
);

/** Recognizes a written Danish cardinal number from 0 to 99 (e.g. «tooghalvtreds» → 52). */
export function parseDanishNumberWord(word: string): DanishNumberItem | undefined {
  return NUMBER_BY_WORD.get(word.normalize('NFC').trim().toLowerCase());
}
