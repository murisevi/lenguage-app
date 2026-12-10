export interface ClipCredit {
  /** Prefix or glob-like pattern matching bundled audio URLs. */
  pattern: string;
  speaker: string;
  variant: string;
  kind: 'native' | 'synthetic';
  license: string;
  consent: string;
  reviewed: boolean;
}

/**
 * Editorial credit & provenance sheet for every bundled Danish audio asset.
 * Kept alongside `apps/web/public/audio/da/creditos.txt` and verified by unit tests.
 */
export const DANISH_CLIP_CREDITS: ClipCredit[] = [
  {
    pattern: '/audio/da/native/malene-thyssen-',
    speaker: 'Malene Thyssen',
    variant: 'Danés estándar (grabación humana)',
    kind: 'native',
    license: 'CC-BY-SA-3.0 (Wikimedia Commons)',
    consent: 'Licencia libre publicada por la autora',
    reviewed: true,
  },
  {
    pattern: '/audio/da/missions/',
    speaker: 'Supertonic 3 (voces F1, F2, M1, M2)',
    variant: 'da-DK sintético multivoz (práctica y reserva separadas)',
    kind: 'synthetic',
    license: 'Generado localmente con Supertonic 3',
    consent: 'Síntesis local sin voz de terceros',
    reviewed: false,
  },
  {
    pattern: '/audio/da/a0-v1/',
    speaker: 'Supertonic 3 (voz base)',
    variant: 'da-DK sintético (ritmo normal y ritmo cuidado 0.83x)',
    kind: 'synthetic',
    license: 'Generado localmente con Supertonic 3',
    consent: 'Síntesis local sin voz de terceros',
    reviewed: false,
  },
];

export function findClipCredit(audioUrl: string): ClipCredit | undefined {
  return DANISH_CLIP_CREDITS.find((entry) => audioUrl.startsWith(entry.pattern));
}
