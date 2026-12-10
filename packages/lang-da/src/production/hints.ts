import type { WritingIssueKind } from '@lenguage/core';

/**
 * Three graded hints per kind of writing issue: first the rule, then the pattern to fill,
 * then a worked example with other words (never the learner's own sentence).
 */
const HINTS: Record<WritingIssueKind, [string, string, string]> = {
  word_order: [
    'En danés el verbo conjugado va siempre en segunda posición de la frase principal.',
    'Si empiezas por un tiempo o un lugar, el sujeto pasa detrás del verbo: [cuándo] + verbo + sujeto + resto.',
    'Ejemplo: «I morgen arbejder jeg.» (mañana trabajo), no «I morgen jeg arbejder».',
  ],
  gender: [
    'Cada sustantivo es común (en) o neutro (et); el artículo, el adjetivo y la forma definida dependen de eso.',
    'Común: en … / …-en · Neutro: et … / …-et. Comprueba el género en la ficha de la palabra.',
    'Ejemplo: «en kaffe → kaffen», «et æble → æblet».',
  ],
  inflection: [
    'Mira la terminación: los verbos en presente acaban en -r y los sustantivos cambian en forma definida y plural.',
    'Presente: infinitivo + r (spise → spiser). Definido: -en/-et. Plural: -er, -e o sin cambio.',
    'Ejemplo: «Jeg spiser to boller.» (como dos bollos), no «Jeg spise to bolle».',
  ],
  spelling: [
    'Revisa letra a letra las palabras que se corrigieron; fíjate en æ, ø y å.',
    'Copia mentalmente la palabra sílaba a sílaba y compárala con la forma de la ficha.',
    'Ejemplo: «København», «også», «hedder».',
  ],
  vocabulary: [
    'La palabra que usaste no encaja aquí; piensa en la que se propuso en la corrección.',
    'Busca la palabra danesa del mismo campo (comida, tiempo, lugares) que ya has visto en el curso.',
    'Ejemplo: «Jeg vil gerne have …» para pedir algo, no «Jeg vil …» a secas.',
  ],
  naturalness: [
    'La frase se entiende, pero un hablante lo diría de otra forma.',
    'Piensa en las expresiones hechas del curso (gerne, tak, lige) y en frases cortas.',
    'Ejemplo: «Det er fint.» en vez de una traducción palabra por palabra.',
  ],
  other: [
    'Repasa la corrección mentalmente antes de escribir: qué cambió y por qué.',
    'Escribe primero sujeto y verbo, y añade el resto después.',
    'Ejemplo: «Jeg bor i Aarhus.»',
  ],
};

export function danishWritingHints(kind: WritingIssueKind): string[] {
  return [...HINTS[kind]];
}

/** New prompts that make the learner use a corrected rule again on another topic. */
export const DANISH_TRANSFER_PROMPTS_ES: Partial<Record<WritingIssueKind, string[]>> = {
  word_order: [
    'Cuenta qué haces mañana empezando la frase por «I morgen».',
    'Escribe qué haces los sábados empezando por «Om lørdagen».',
    'Di dónde comes hoy empezando por «I dag».',
    'Empieza por «Nu» y di qué estás haciendo.',
  ],
  gender: [
    'Describe dos cosas de tu cocina, cada una con «en» o «et».',
    'Pide en una panadería dos cosas distintas con su artículo.',
    'Escribe qué hay en tu mesa usando la forma definida (-en / -et).',
  ],
  inflection: [
    'Escribe tres cosas que haces cada día, con el verbo en presente.',
    'Di cuántas cosas compras (to, tre…) con el sustantivo en plural.',
    'Escribe qué bebe y qué come alguien de tu familia.',
  ],
};
