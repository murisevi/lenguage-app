import type { Mission, MissionLine, MissionQuestion, MissionVariant } from '@lenguage/core';
import { toDanishNumber } from '../numbers/base20.ts';

export const BAKERY_MISSION_ID = 'da-mission-bakery';

/** Practice voices and check voices never overlap, so day 7 and 14 also test a new voice. */
const PRACTICE_PAIR: Record<string, string> = { F1: 'M1', M1: 'F1' };
const CHECK_PAIR: Record<string, string> = { F2: 'M2', M2: 'F2' };

export function danishMissionAudioUrl(missionId: string, variantId: string, lineIndex: number): string {
  return `/audio/da/missions/${missionId}-${variantId}-l${lineIndex + 1}.mp3`;
}

/** Text for the speech synthesiser: figures read as Danish number words. */
export function danishSpokenText(text: string): string {
  return text.replace(/\d+/g, (digits) => {
    const value = Number(digits);
    return value === 1 ? 'én' : value < 100 ? toDanishNumber(value).word : digits;
  });
}

type RawLine = [speaker: MissionLine['speaker'], text: string, translationEs: string];

function variant(id: string, clerkVoice: string, lines: RawLine[], questions: MissionQuestion[]): MissionVariant {
  const customerVoice = PRACTICE_PAIR[clerkVoice] ?? CHECK_PAIR[clerkVoice] ?? clerkVoice;
  return {
    id,
    voiceId: clerkVoice,
    lines: lines.map(([speaker, text, translationEs], index) => ({
      speaker,
      text,
      translationEs,
      voiceId: speaker === 'clerk' ? clerkVoice : customerVoice,
      audioUrl: danishMissionAudioUrl(BAKERY_MISSION_ID, id, index),
    })),
    questions,
  };
}

const q = (id: string, skill: MissionQuestion['skill'], promptEs: string, options: string[], correctIndex: number): MissionQuestion => ({
  id,
  skill,
  promptEs,
  options,
  correctIndex,
});

const PRACTICE: MissionVariant[] = [
  variant('p1', 'F1', [
    ['clerk', 'Hej, hvad skulle det være?', 'Hola, ¿qué va a ser?'],
    ['customer', 'Hej. Jeg vil gerne have to rundstykker og en kanelsnegl.', 'Hola. Quería dos panecillos y una caracola de canela.'],
    ['clerk', 'Vi har desværre ikke flere kanelsnegle. Må det være en tebirkes i stedet?', 'Lo siento, no nos quedan caracolas de canela. ¿Puede ser un tebirkes en su lugar?'],
    ['customer', 'Ja, det er fint.', 'Sí, está bien.'],
    ['clerk', 'Det bliver 37 kroner.', 'Son 37 coronas.'],
  ], [
    q('soldout', 'gist', '¿Qué se ha agotado?', ['Los panecillos', 'Las caracolas de canela', 'Los tebirkes'], 1),
    q('price', 'number', '¿Cuánto paga?', ['27 coronas', '37 coronas', '73 coronas'], 1),
  ]),
  variant('p2', 'M1', [
    ['clerk', 'Godmorgen. Hvad kan jeg hjælpe med?', 'Buenos días. ¿En qué puedo ayudarle?'],
    ['customer', 'Et rugbrød, tak.', 'Un pan de centeno, por favor.'],
    ['clerk', 'Skal det være skåret?', '¿Lo quiere cortado?'],
    ['customer', 'Ja tak.', 'Sí, gracias.'],
    ['clerk', 'Det bliver 42 kroner. Vil du have en pose?', 'Son 42 coronas. ¿Quiere una bolsa?'],
  ], [
    q('sliced', 'gist', '¿Qué le pregunta sobre el pan?', ['Si lo quiere cortado', 'Si lo quiere caliente', 'Si quiere dos'], 0),
    q('offer', 'repair', '¿Qué le ofrece al final?', ['Un recibo', 'Una bolsa', 'Un café'], 1),
    q('price', 'number', '¿Cuánto cuesta?', ['42 coronas', '24 coronas', '52 coronas'], 0),
  ]),
  variant('p3', 'F1', [
    ['clerk', 'Hej. Hvad skulle det være?', 'Hola. ¿Qué va a ser?'],
    ['customer', 'Jeg vil gerne have fire rundstykker.', 'Quería cuatro panecillos.'],
    ['clerk', 'Fire? Vi har kun tre tilbage.', '¿Cuatro? Solo nos quedan tres.'],
    ['customer', 'Så tager jeg tre og et franskbrød.', 'Entonces me llevo tres y una barra de pan blanco.'],
    ['clerk', 'Det bliver 51 kroner.', 'Son 51 coronas.'],
  ], [
    q('left', 'repair', '¿Cuántos panecillos quedan?', ['Dos', 'Tres', 'Cuatro'], 1),
    q('price', 'number', '¿Cuánto paga?', ['15 coronas', '41 coronas', '51 coronas'], 2),
  ]),
  variant('p4', 'M1', [
    ['clerk', 'Næste. Hvad skulle det være?', 'El siguiente. ¿Qué va a ser?'],
    ['customer', 'En croissant og en kaffe, tak.', 'Un cruasán y un café, por favor.'],
    ['clerk', 'Det bliver 45 kroner… nej undskyld, 54 kroner.', 'Son 45 coronas… no, perdón, 54 coronas.'],
    ['customer', 'Okay. Kan jeg betale med kort?', 'Vale. ¿Puedo pagar con tarjeta?'],
    ['clerk', 'Ja, selvfølgelig.', 'Sí, claro.'],
  ], [
    q('price', 'repair', '¿Cuánto paga al final?', ['45 coronas', '54 coronas', '64 coronas'], 1),
    q('pay', 'gist', '¿Cómo quiere pagar?', ['Con tarjeta', 'En efectivo', 'Con el móvil'], 0),
  ]),
];

const BASELINE: MissionVariant[] = [
  variant('b1', 'F2', [
    ['clerk', 'Hej. Hvad må det være?', 'Hola. ¿Qué va a ser?'],
    ['customer', 'To kanelsnegle, tak.', 'Dos caracolas de canela, por favor.'],
    ['clerk', 'Der er kun én tilbage. Vil du have en spandauer i stedet for den anden?', 'Solo queda una. ¿Quiere un spandauer en lugar de la otra?'],
    ['customer', 'Ja, det er fint.', 'Sí, está bien.'],
    ['clerk', 'Det bliver 48 kroner.', 'Son 48 coronas.'],
  ], [
    q('problem', 'gist', '¿Qué problema hay?', ['Solo queda una caracola de canela', 'No hay spandauer', 'No tienen bolsas'], 0),
    q('price', 'number', '¿Cuánto paga?', ['38 coronas', '48 coronas', '84 coronas'], 1),
  ]),
  variant('b2', 'M2', [
    ['clerk', 'Godmorgen. Hvad skulle det være?', 'Buenos días. ¿Qué va a ser?'],
    ['customer', 'Et franskbrød og seks rundstykker.', 'Una barra de pan blanco y seis panecillos.'],
    ['clerk', 'Franskbrødet er desværre udsolgt. Vil du have et rugbrød?', 'Lo siento, el pan blanco está agotado. ¿Quiere un pan de centeno?'],
    ['customer', 'Nej tak, så tager jeg bare rundstykkerne.', 'No, gracias; entonces me llevo solo los panecillos.'],
    ['clerk', 'Det bliver 36 kroner.', 'Son 36 coronas.'],
  ], [
    q('takes', 'repair', '¿Qué se lleva al final?', ['Solo los panecillos', 'Los panecillos y un pan de centeno', 'El pan blanco'], 0),
    q('price', 'number', '¿Cuánto paga?', ['36 coronas', '63 coronas', '26 coronas'], 0),
  ]),
];

const DAY7: MissionVariant[] = [
  variant('d7a', 'M2', [
    ['clerk', 'Hej. Hvad kan jeg give dig?', 'Hola. ¿Qué le pongo?'],
    ['customer', 'Tre tebirkes, tak.', 'Tres tebirkes, por favor.'],
    ['clerk', 'Vi har kun to. Må det være en croissant i stedet?', 'Solo tenemos dos. ¿Puede ser un cruasán en su lugar?'],
    ['customer', 'Ja, gerne.', 'Sí, encantado.'],
    ['clerk', 'Det bliver 57 kroner… nej undskyld, 47 kroner.', 'Son 57 coronas… no, perdón, 47 coronas.'],
  ], [
    q('instead', 'gist', '¿Qué le dan en lugar del tercer tebirkes?', ['Un cruasán', 'Una caracola de canela', 'Un pan de centeno'], 0),
    q('price', 'repair', '¿Cuánto paga al final?', ['57 coronas', '47 coronas', '74 coronas'], 1),
  ]),
  variant('d7b', 'F2', [
    ['clerk', 'Godmorgen. Hvad skulle det være?', 'Buenos días. ¿Qué va a ser?'],
    ['customer', 'Et rugbrød og en kaffe, tak.', 'Un pan de centeno y un café, por favor.'],
    ['clerk', 'Skal rugbrødet være skåret?', '¿Quiere el pan de centeno cortado?'],
    ['customer', 'Nej tak.', 'No, gracias.'],
    ['clerk', 'Det bliver 68 kroner. Vil du have en kvittering?', 'Son 68 coronas. ¿Quiere un recibo?'],
  ], [
    q('sliced', 'gist', '¿Cómo se lleva el pan?', ['Sin cortar', 'Cortado', 'No hay pan de centeno'], 0),
    q('offer', 'repair', '¿Qué le ofrece al final?', ['Una bolsa', 'Un recibo', 'Un descuento'], 1),
    q('price', 'number', '¿Cuánto paga?', ['58 coronas', '68 coronas', '86 coronas'], 1),
  ]),
];

const DAY14: MissionVariant[] = [
  variant('d14a', 'F2', [
    ['clerk', 'Hej. Hvad må det være?', 'Hola. ¿Qué va a ser?'],
    ['customer', 'Fem rundstykker og en spandauer.', 'Cinco panecillos y un spandauer.'],
    ['clerk', 'Spandauerne er desværre udsolgt. Vil du have en kanelsnegl?', 'Lo siento, los spandauer están agotados. ¿Quiere una caracola de canela?'],
    ['customer', 'Ja tak.', 'Sí, gracias.'],
    ['clerk', 'Det bliver 55 kroner.', 'Son 55 coronas.'],
  ], [
    q('soldout', 'gist', '¿Qué se ha agotado?', ['Los panecillos', 'Los spandauer', 'Las caracolas de canela'], 1),
    q('price', 'number', '¿Cuánto paga?', ['45 coronas', '55 coronas', '65 coronas'], 1),
  ]),
  variant('d14b', 'M2', [
    ['clerk', 'Næste, tak. Hvad skulle det være?', 'El siguiente, por favor. ¿Qué va a ser?'],
    ['customer', 'Et franskbrød og to croissanter.', 'Una barra de pan blanco y dos cruasanes.'],
    ['clerk', 'Vi har kun én croissant tilbage.', 'Solo nos queda un cruasán.'],
    ['customer', 'Så tager jeg én og en tebirkes.', 'Entonces me llevo uno y un tebirkes.'],
    ['clerk', 'Det bliver 62 kroner… nej undskyld, 72 kroner. Vil du have en pose?', 'Son 62 coronas… no, perdón, 72 coronas. ¿Quiere una bolsa?'],
  ], [
    q('left', 'gist', '¿Cuántos cruasanes quedan?', ['Ninguno', 'Uno', 'Dos'], 1),
    q('price', 'repair', '¿Cuánto paga al final?', ['62 coronas', '72 coronas', '27 coronas'], 1),
  ]),
];

export const DANISH_BAKERY_MISSION: Mission = {
  id: BAKERY_MISSION_ID,
  titleEs: 'En la panadería',
  situationEs:
    'Pides pan y bollos en una panadería danesa. A veces algo se ha agotado, el dependiente propone otra cosa o corrige el precio.',
  goalEs: 'Entender qué pasa con tu pedido y cuánto pagas, a velocidad natural y con voces distintas.',
  voices: [
    { id: 'F1', labelEs: 'Voz sintética F1 (práctica)', kind: 'synthetic', credit: 'Supertonic 3' },
    { id: 'M1', labelEs: 'Voz sintética M1 (práctica)', kind: 'synthetic', credit: 'Supertonic 3' },
    { id: 'F2', labelEs: 'Voz sintética F2 (pruebas)', kind: 'synthetic', credit: 'Supertonic 3' },
    { id: 'M2', labelEs: 'Voz sintética M2 (pruebas)', kind: 'synthetic', credit: 'Supertonic 3' },
  ],
  variants: [...BASELINE, ...PRACTICE, ...DAY7, ...DAY14],
  schedule: {
    baseline: BASELINE.map((v) => v.id),
    practice: PRACTICE.map((v) => v.id),
    day7: DAY7.map((v) => v.id),
    day14: DAY14.map((v) => v.id),
  },
};

export const DANISH_MISSIONS: Mission[] = [DANISH_BAKERY_MISSION];

/** Clips for `scripts/generate-danish-audio.ts`. */
export function collectDanishMissionAudioClips(missions: Mission[] = DANISH_MISSIONS): { url: string; text: string; voice: string }[] {
  return missions.flatMap((mission) =>
    mission.variants.flatMap((v) =>
      v.lines.map((line) => ({ url: line.audioUrl!, text: danishSpokenText(line.text), voice: line.voiceId ?? v.voiceId }))
    )
  );
}
