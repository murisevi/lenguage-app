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
  { id: 'det-bliver', text: 'Det bliver' },
  { id: 'nej-undskyld-det-bliver', text: 'Nej undskyld, det bliver' },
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

export function danishPurchaseItem(initialKroner: number, finalKroner: number): NumberListeningItem {
  const unit1 = initialKroner === 1 ? 'krone' : 'kroner';
  const unit2 = finalKroner === 1 ? 'krone' : 'kroner';
  const finalInfo = toDanishNumber(finalKroner);
  const audioUrls = [
    wordAudio('det-bliver'),
    numberAudio(initialKroner),
    wordAudio(unit1),
    wordAudio('nej-undskyld-det-bliver'),
    numberAudio(finalKroner),
    wordAudio(unit2),
  ];
  const spoken = `Det bliver ${spokenNumber(initialKroner)} ${unit1}… nej undskyld, det bliver ${spokenNumber(finalKroner)} ${unit2}.`;
  return {
    audioUrls,
    spoken,
    answer: `${finalKroner} kr`,
    explanationEs: `Primero dijo ${initialKroner} y luego rectificó a ${finalKroner} kroner${finalInfo.breakdownEs ? ` (${finalInfo.breakdownEs})` : ''}.`,
    accepts(input) {
      const match = input.trim().replace(/\s*kr\.?$/i, '').match(/^(\d{1,3})(?:[,.]0{1,2})?$/);
      return !!match && Number(match[1]) === finalKroner;
    },
  };
}

function randomPurchaseItem(): NumberListeningItem {
  const initial = randomBetween(18, 95);
  let final = randomBetween(18, 95);
  if (final === initial) final = final >= 90 ? final - 7 : final + 7;
  return danishPurchaseItem(initial, final);
}

export const DANISH_NUMBER_MODES: NumberListeningMode[] = [
  { id: 'a0_0_20', label: '0–20 (A0)', example: '12', inputMode: 'numeric', generate: () => numberItem(randomBetween(0, 20)) },
  { id: 'base20_50_99', label: '50–99', example: '52', inputMode: 'numeric', generate: () => numberItem(randomBetween(50, 99)) },
  { id: 'all_0_99', label: '0–99', example: '52', inputMode: 'numeric', generate: () => numberItem(randomBetween(0, 99)) },
  { id: 'time', label: 'Horas', example: '14:05', inputMode: 'text', generate: () => danishTimeItem(randomBetween(1, 23), randomBetween(0, 11) * 5) },
  { id: 'price', label: 'Precios', example: '52,50', inputMode: 'decimal', generate: () => danishPriceItem(randomBetween(1, 99), randomBetween(0, 19) * 5) },
  { id: 'purchase', label: 'Compra', example: '68', inputMode: 'numeric', generate: randomPurchaseItem },
];
