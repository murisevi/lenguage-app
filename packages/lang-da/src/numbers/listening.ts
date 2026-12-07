import type { NumberListeningItem, NumberListeningMode } from '@lenguage/core';
import { danishA0AudioUrl } from '../seed/audio.ts';
import { toDanishNumber } from './base20.ts';

const spokenNumber = (value: number) => value === 1 ? 'én' : toDanishNumber(value).word;
const numberAudio = (value: number) => toDanishNumber(value).audioUrl;
const wordAudio = (word: string) => danishA0AudioUrl(`drill-${word}`);
const twoDigits = (value: number) => String(value).padStart(2, '0');
const randomBetween = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

export const DANISH_NUMBER_DRILL_WORDS = [
  { id: 'klokken', text: 'Klokken' },
  { id: 'krone', text: 'krone' },
  { id: 'kroner', text: 'kroner' },
  { id: 'og', text: 'og' },
  { id: 'oere', text: 'øre' },
];

function numberItem(value: number): NumberListeningItem {
  const number = toDanishNumber(value);
  return {
    spoken: spokenNumber(value),
    audioUrls: [number.audioUrl],
    answer: String(value),
    explanationEs: number.breakdownEs,
    accepts: (input) => /^\d+$/.test(input.trim()) && Number(input) === value,
  };
}

export function danishTimeItem(hour: number, minute: number): NumberListeningItem {
  const audioUrls = [wordAudio('klokken'), hour === 1 ? danishA0AudioUrl('da-et') : numberAudio(hour)];
  const words = ['Klokken', hour === 1 ? 'et' : spokenNumber(hour)];
  if (minute > 0) {
    if (minute < 10) {
      audioUrls.push(numberAudio(0));
      words.push('nul');
    }
    audioUrls.push(numberAudio(minute));
    words.push(spokenNumber(minute));
  }
  return {
    audioUrls,
    spoken: words.join(' '),
    answer: `${twoDigits(hour)}:${twoDigits(minute)}`,
    accepts(input) {
      const match = input.trim().match(/^(\d{1,2})[:.](\d{2})$/);
      return !!match && Number(match[1]) === hour && Number(match[2]) === minute;
    },
  };
}

export function danishPriceItem(kroner: number, ore: number): NumberListeningItem {
  const unit = kroner === 1 ? 'krone' : 'kroner';
  const audioUrls = [numberAudio(kroner), wordAudio(unit)];
  const words = [spokenNumber(kroner), unit];
  if (ore > 0) {
    audioUrls.push(wordAudio('og'), numberAudio(ore), wordAudio('oere'));
    words.push('og', spokenNumber(ore), 'øre');
  }
  return {
    audioUrls,
    spoken: words.join(' '),
    answer: `${kroner},${twoDigits(ore)}`,
    accepts(input) {
      const match = input.trim().match(/^(\d{1,2})(?:[,.](\d{1,2}))?$/);
      return !!match && Number(match[1]) === kroner && Number((match[2] ?? '').padEnd(2, '0')) === ore;
    },
  };
}

export const DANISH_NUMBER_MODES: NumberListeningMode[] = [
  { id: 'a0_0_20', label: '0–20 (A0)', example: '12', inputMode: 'numeric', generate: () => numberItem(randomBetween(0, 20)) },
  { id: 'base20_50_99', label: '50–99', example: '52', inputMode: 'numeric', generate: () => numberItem(randomBetween(50, 99)) },
  { id: 'all_0_99', label: '0–99', example: '52', inputMode: 'numeric', generate: () => numberItem(randomBetween(0, 99)) },
  { id: 'time', label: 'Horas', example: '14:05', inputMode: 'text', generate: () => danishTimeItem(randomBetween(1, 23), randomBetween(0, 11) * 5) },
  { id: 'price', label: 'Precios', example: '52,50', inputMode: 'decimal', generate: () => danishPriceItem(randomBetween(1, 99), randomBetween(0, 19) * 5) },
];
