import type { LanguagePack } from '@lenguage/core';
import { danishA0AudioUrl } from './seed/audio.ts';

export const DANISH_FIRST_TASK: NonNullable<LanguagePack['firstTask']> = {
  promptEs: '¿Cuánto cuesta el café?',
  text: 'En kaffe koster 32 kroner.',
  translationEs: 'Un café cuesta 32 coronas.',
  audioUrl: danishA0AudioUrl('welcome-kaffe'),
  options: ['22 coronas', '32 coronas', '23 coronas'],
  correctIndex: 1,
};
