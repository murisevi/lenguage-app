import type { PhonologicalContrast } from '@lenguage/core';

export const DANISH_CONTRASTS: PhonologicalContrast[] = [
  {
    id: 'da-contrast-stod',
    languageId: 'da-DK',
    title: 'Stød (quiebre laríngeo)',
    symbol: 'ˀ',
    descriptionEs:
      'Contraste fonémico que distingue palabras idénticas por una constricción laríngea (voz crujiente) al final de la vocal larga o consonante sonora.',
    articulationTipEs:
      'No es una pausa completa como un golpe de glotis fuerte: tensa brevemente las cuerdas vocales al final de la sílaba tónica, como un micro-crujido.',
    pairs: [
      {
        id: 'pair-hun-hund',
        contrastId: 'da-contrast-stod',
        wordA: { text: 'hun', ipa: '[hun]', glossEs: 'ella', nodeId: 'da:hun' },
        wordB: { text: 'hund', ipa: '[hunˀ]', glossEs: 'perro', nodeId: 'da:hund' },
        speakers: [
          {
            speakerId: 'malene-thyssen',
            speakerName: 'Malene Thyssen',
            isNative: true,
            audioUrlA: '/audio/da/native/malene-thyssen-hun.mp3',
            audioUrlB: '/audio/da/native/malene-thyssen-hund.mp3',
            reservedForTest: false,
            reviewed: true,
          },
        ],
      },
      {
        id: 'pair-man-mand',
        contrastId: 'da-contrast-stod',
        wordA: { text: 'man', ipa: '[mæn]', glossEs: 'uno / se', nodeId: 'da:man' },
        wordB: { text: 'mand', ipa: '[mænˀ]', glossEs: 'hombre', nodeId: 'da:mand' },
        speakers: [],
      },
      {
        id: 'pair-lober',
        contrastId: 'da-contrast-stod',
        wordA: { text: 'løber', ipa: '[ˈløːbɐ]', glossEs: 'corredor (sin stød)' },
        wordB: { text: 'løber', ipa: '[ˈløˀbɐ]', glossEs: 'corre (con stød)' },
        speakers: [],
      },
      {
        id: 'pair-men-maend',
        contrastId: 'da-contrast-stod',
        wordA: { text: 'men', ipa: '[mɛn]', glossEs: 'pero', nodeId: 'da:men' },
        wordB: { text: 'mænd', ipa: '[mɛnˀ]', glossEs: 'hombres (con stød)' },
        speakers: [],
      },
    ],
  },
  {
    id: 'da-contrast-blodt-d',
    languageId: 'da-DK',
    title: 'Blødt d [ð̠˕ˠ] (d blanda)',
    symbol: 'ð',
    descriptionEs:
      'La d tras vocal o entre vocales se convierte en una aproximante velarizada casi vocálica, muy distinta de la d española.',
    articulationTipEs:
      'Atención: NO es como la d de «nada». Mantén la punta de la lengua quieta detrás de los dientes INFERIORES y levanta el dorso hacia el paladar blando (suena parecido a una «l» oscura inglesa sin rozamiento).',
    pairs: [
      {
        id: 'pair-mad-mat',
        contrastId: 'da-contrast-blodt-d',
        wordA: { text: 'mad', ipa: '[ˈmæð̠˕ˠ]', glossEs: 'comida', nodeId: 'da:mad' },
        wordB: { text: 'mat', ipa: '[ˈmæt]', glossEs: 'mate / apagado' },
        speakers: [],
      },
      {
        id: 'pair-rod-rodt',
        contrastId: 'da-contrast-blodt-d',
        wordA: { text: 'rød', ipa: '[ˈʁœð̠˕ˠˀ]', glossEs: 'rojo (común)' },
        wordB: { text: 'rødt', ipa: '[ˈʁœt]', glossEs: 'rojo (neutro)' },
        speakers: [],
      },
      {
        // «ved / hvid» was listed here, but both words end in blødt d: the contrast is the vowel.
        id: 'pair-glad-glat',
        contrastId: 'da-contrast-blodt-d',
        wordA: { text: 'glad', ipa: '[ˈɡlæð̠˕ˠ]', glossEs: 'contento' },
        wordB: { text: 'glat', ipa: '[ˈɡlæt]', glossEs: 'resbaladizo / liso' },
        speakers: [],
      },
    ],
  },
  {
    id: 'da-contrast-i-y',
    languageId: 'da-DK',
    title: 'Vocales i / y',
    symbol: 'i/y',
    descriptionEs:
      'La «y» danesa es una «i» pronunciada con los labios firmemente redondeados hacia delante (como la u francesa o ü alemana).',
    articulationTipEs:
      'Pon la lengua exactamente en posición de «i» española y, sin mover la lengua atrás, redondea los labios como si fueras a silbar.',
    pairs: [
      {
        id: 'pair-fin-fyn',
        contrastId: 'da-contrast-i-y',
        wordA: { text: 'fin', ipa: '[ˈfiˀn]', glossEs: 'fino / bien' },
        wordB: { text: 'Fyn', ipa: '[ˈfyˀn]', glossEs: 'Fionia (isla)' },
        speakers: [],
      },
      {
        id: 'pair-bi-by',
        contrastId: 'da-contrast-i-y',
        wordA: { text: 'bi', ipa: '[ˈbiˀ]', glossEs: 'abeja' },
        wordB: { text: 'by', ipa: '[ˈbyˀ]', glossEs: 'ciudad', nodeId: 'da:by' },
        speakers: [],
      },
      {
        id: 'pair-ni-ny',
        contrastId: 'da-contrast-i-y',
        wordA: { text: 'ni', ipa: '[ˈniˀ]', glossEs: 'nueve' },
        wordB: { text: 'ny', ipa: '[ˈnyˀ]', glossEs: 'nuevo', nodeId: 'da:ny' },
        speakers: [],
      },
    ],
  },
  {
    id: 'da-contrast-e-ae',
    languageId: 'da-DK',
    title: 'Vocales e / æ',
    symbol: 'e/æ',
    descriptionEs:
      'La «e» danesa es muy cerrada (más cerca de «i» que en español), mientras que «æ» se abre hacia una «e» abierta o «a» frontal.',
    articulationTipEs:
      'Cierra mucho la mandíbula en «e» (casi sonriendo) y ábrela claramente en «æ».',
    pairs: [
      {
        id: 'pair-hel-hael',
        contrastId: 'da-contrast-e-ae',
        wordA: { text: 'hel', ipa: '[ˈheˀl]', glossEs: 'entero' },
        wordB: { text: 'hæl', ipa: '[ˈhɛˀl]', glossEs: 'talón' },
        speakers: [],
      },
      {
        // «men / mænd» share the vowel [ɛ] and differ only in stød, so that pair now sits under stød.
        id: 'pair-le-lae',
        contrastId: 'da-contrast-e-ae',
        wordA: { text: 'le', ipa: '[ˈleːˀ]', glossEs: 'reír' },
        wordB: { text: 'læ', ipa: '[ˈlɛːˀ]', glossEs: 'abrigo del viento' },
        speakers: [],
      },
    ],
  },
  {
    id: 'da-contrast-o-oe',
    languageId: 'da-DK',
    title: 'Vocales o / ø (koen vs. køen)',
    symbol: 'o/ø',
    descriptionEs:
      'Distinguir la «o» posterior de la «ø» frontal redondeada evita confusiones clásicas como «koen» (la vaca) y «køen» (la cola).',
    articulationTipEs:
      'Para «ø», di una «e» española y redondea los labios sin retirar la lengua hacia atrás.',
    pairs: [
      {
        id: 'pair-koen-koeen',
        contrastId: 'da-contrast-o-oe',
        wordA: { text: 'koen', ipa: '[ˈkʰoˀən]', glossEs: 'la vaca' },
        wordB: { text: 'køen', ipa: '[ˈkʰøˀən]', glossEs: 'la cola', nodeId: 'da:koe' },
        speakers: [],
      },
      {
        id: 'pair-so-soe',
        contrastId: 'da-contrast-o-oe',
        wordA: { text: 'so', ipa: '[ˈsoˀ]', glossEs: 'cerda' },
        wordB: { text: 'sø', ipa: '[ˈsøˀ]', glossEs: 'lago' },
        speakers: [],
      },
    ],
  },
  {
    id: 'da-contrast-ae-a',
    languageId: 'da-DK',
    title: 'Vocales æ / a',
    symbol: 'æ/a',
    descriptionEs: 'Contraste entre una vocal anterior y una vocal más posterior en palabras como «bære» y «bare».',
    articulationTipEs: 'Escucha dónde resuena la vocal. En «bare» la lengua está más atrás que en «bære».',
    pairs: [
      {
        id: 'pair-baere-bare',
        contrastId: 'da-contrast-ae-a',
        wordA: { text: 'bære', ipa: '[ˈbɛːɐ]', glossEs: 'llevar' },
        wordB: { text: 'bare', ipa: '[ˈbɑːɐ]', glossEs: 'solo / simplemente' },
        speakers: [],
      },
    ],
  },
];
