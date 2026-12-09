import type { GrammarNote } from '@lenguage/core';

export const DANISH_GRAMMAR_NOTES: GrammarNote[] = [
  {
    id: 'da-gram-v2',
    languageId: 'da-DK',
    titleEs: 'Regla V2: el verbo conjugado siempre va en 2.ª posición',
    summaryEs:
      'En oraciones principales, si empiezas por tiempo, lugar o complemento (no por el sujeto), el sujeto salta DETRÁS del verbo. Es la regla de orden más importante del danés.',
    cefrBand: 'A0',
    examples: [
      {
        target: 'Jeg cykler i dag. → I dag cykler jeg.',
        translationEs: 'Hoy voy en bici (lit. «Hoy pedaleo yo»).',
        highlight: 'cykler jeg',
      },
      {
        target: 'Her regner det ofte.',
        translationEs: 'Aquí llueve a menudo (lit. «Aquí llueve ello a menudo»).',
        highlight: 'regner det',
      },
    ],
  },
  {
    id: 'da-gram-gender-def',
    languageId: 'da-DK',
    titleEs: 'Dos géneros (en / et) y artículo definido pegado al final',
    summaryEs:
      'El danés tiene género común (en, ~75 % de sustantivos) y neutro (et, ~25 %). Para decir «el / la», el artículo se pega como sufijo al final del sustantivo.',
    cefrBand: 'A0',
    examples: [
      {
        target: 'en kø → køen · en bager → bageren',
        translationEs: 'una cola → la cola · un panadero → el panadero',
        highlight: '-en',
      },
      {
        target: 'et rugbrød → rugbrødet · et kort → kortet',
        translationEs: 'un pan de centeno → el pan de centeno · una tarjeta → la tarjeta',
        highlight: '-et',
      },
    ],
  },
  {
    id: 'da-gram-present',
    languageId: 'da-DK',
    titleEs: 'Presente invariable: la misma forma para todas las personas',
    summaryEs:
      'A diferencia del español, el verbo danés NO cambia según quién habla. Casi todos los verbos regulares forman el presente añadiendo -r al infinitivo.',
    cefrBand: 'A0',
    examples: [
      {
        target: 'jeg betaler · du betaler · han betaler · vi betaler',
        translationEs: 'pago · pagas · paga · pagamos',
        highlight: 'betaler',
      },
    ],
  },
  {
    id: 'da-gram-questions-neg',
    languageId: 'da-DK',
    titleEs: 'Preguntas (verbo antes del sujeto) y negación con «ikke»',
    summaryEs:
      'Para hacer una pregunta de sí/no, el verbo va primero («Taler du dansk?»). Con palabra interrogativa («hvad, hvor, hvem»), el verbo va justo detrás («Hvor bor du?»). Para negar, «ikke» va siempre DESPUÉS del verbo conjugado.',
    cefrBand: 'A0',
    examples: [
      {
        target: 'Taler du dansk? · Hvor bor du?',
        translationEs: '¿Hablas danés? · ¿Dónde vives?',
        highlight: 'Taler du',
      },
      {
        target: 'Jeg forstår ikke. · Jeg bor ikke i Nørrebro.',
        translationEs: 'No entiendo. · No vivo en Nørrebro.',
        highlight: 'forstår ikke',
      },
    ],
  },
  {
    id: 'da-gram-compounds',
    languageId: 'da-DK',
    titleEs: 'Sustantivos compuestos: se leen de atrás hacia delante',
    summaryEs:
      'Como en alemán, el danés une palabras para crear conceptos nuevos. El último elemento manda el significado principal y el género (en/et).',
    cefrBand: 'A1',
    examples: [
      {
        target: 'rug (centeno) + et brød (pan) = et rugbrød',
        translationEs: 'pan de centeno (es neutro porque «brød» es «et brød»)',
        highlight: 'rugbrød',
      },
      {
        target: 'regn (lluvia) + et vejr (tiempo) = et regnvejr',
        translationEs: 'tiempo lluvioso / lluvia',
        highlight: 'regnvejr',
      },
    ],
  },
  {
    id: 'da-gram-modals',
    languageId: 'da-DK',
    titleEs: 'Modales (vil, kan, skal) + infinitivo sin «at»',
    summaryEs:
      'Los verbos modales son irregulares en presente (sin -r) y van seguidos directamente del infinitivo sin la partícula «at». «Jeg vil gerne have…» es la fórmula educada estándar para pedir.',
    cefrBand: 'A0',
    examples: [
      {
        target: 'Jeg vil gerne have en kaffe.',
        translationEs: 'Querría un café, por favor.',
        highlight: 'vil gerne have',
      },
      {
        target: 'Kan jeg betale med kort?',
        translationEs: '¿Puedo pagar con tarjeta?',
        highlight: 'Kan jeg betale',
      },
    ],
  },
  {
    id: 'da-gram-particles',
    languageId: 'da-DK',
    titleEs: 'Partículas de cortesía y matiz (lige, nok, jo)',
    summaryEs:
      'El danés hablado usa palabras cortas sin traducción literal exacta para suavizar peticiones o expresar actitud: «lige» (un momentito / suavizador), «nok» (probablemente / ya verás que sí), «jo» (como ya sabes).',
    cefrBand: 'A1',
    examples: [
      {
        target: 'Det går nok.',
        translationEs: 'Seguro que sale bien / No pasa nada.',
        highlight: 'nok',
      },
      {
        target: 'Kan du lige vente?',
        translationEs: '¿Puedes esperar un momentito?',
        highlight: 'lige',
      },
    ],
  },
];
