import type { ContentToken, ContextExplanation, ContextExplanationInput, KnowledgeNode } from '@lenguage/core';
import { DANISH_A0_EDGES, DANISH_SEED_PROPER_NAMES } from '../seed/a0-pack.ts';
import { DANISH_NODE_BY_ID, isDanishModal, isDanishVerb, tokenizeDanishSentence } from '../lexicon.ts';
import { parseDanishNumberWord } from '../numbers/base20.ts';
import { DANISH_GRAMMAR_NOTES } from './notes.ts';

const SUBJECT_PRONOUNS = new Set(['jeg', 'du', 'han', 'hun', 'vi', 'i', 'de', 'man', 'den', 'det', 'der']);
const QUESTION_WORDS = new Set(['hvad', 'hvor', 'hvordan', 'hvornår', 'hvem', 'hvorfor', 'hvilken', 'hvilket', 'hvilke']);
const SOFT_ADVERBS = new Set(['gerne', 'ikke', 'lige', 'også', 'bare', 'nok']);

interface Part {
  structure: string;
  text: string;
  noteId?: string;
}

const lower = (text: string) => text.normalize('NFC').toLowerCase();
const nodeOf = (token: ContentToken | undefined) => (token?.nodeId ? DANISH_NODE_BY_ID.get(token.nodeId) : undefined);

function verbForms(node: KnowledgeNode) {
  const [infinitive = node.display, present] = node.surfaceForms ?? [];
  return { infinitive, present };
}

function isFiniteVerb(token: ContentToken): boolean {
  const node = nodeOf(token);
  const surface = lower(token.surface);
  // Nodes such as «regn / regner» cover a noun and a verb; their -r form is the present tense.
  if (node?.partOfSpeech === 'sustantivo / verbo') return surface !== node.surfaceForms?.[0] && surface.endsWith('r');
  if (!isDanishVerb(node)) return false;
  const { infinitive } = verbForms(node);
  return surface !== infinitive || isDanishModal(node);
}

function wordOrder(words: ContentToken[], focusIndex: number, isQuestion: boolean): Part | undefined {
  const verbIndex = words.findIndex(isFiniteVerb);
  if (verbIndex < 0) return undefined;
  const verb = words[verbIndex]!;
  const subject = words[verbIndex + 1];
  const subjectIsPronoun = subject && SUBJECT_PRONOUNS.has(lower(subject.surface));
  const touchesFocus = focusIndex <= verbIndex + 1;
  if (!touchesFocus) return undefined;

  if (isQuestion && verbIndex === 0) {
    return {
      structure: 'Pregunta de sí o no: verbo primero',
      noteId: 'da-gram-v2',
      text: `Es una pregunta de sí o no, así que empieza por el verbo «${verb.surface}»${subjectIsPronoun ? ` y el sujeto «${subject!.surface}» va detrás` : ''}.`,
    };
  }
  if (isQuestion && verbIndex === 1 && QUESTION_WORDS.has(lower(words[0]!.surface))) {
    return {
      structure: 'Pregunta con interrogativo: verbo en segunda posición',
      noteId: 'da-gram-v2',
      text: `En preguntas con «${words[0]!.surface}», el verbo «${verb.surface}» va justo después del interrogativo${subjectIsPronoun ? ` y antes del sujeto «${subject!.surface}»` : ''}. Es la misma regla V2 de las afirmaciones.`,
    };
  }
  if (!isQuestion && verbIndex >= 1 && subjectIsPronoun && !SUBJECT_PRONOUNS.has(lower(words[0]!.surface))) {
    const fronted = words.slice(0, verbIndex).map((word) => word.surface).join(' ');
    return {
      structure: 'Regla V2: inversión sujeto–verbo',
      noteId: 'da-gram-v2',
      text: `La frase empieza por «${fronted}», que no es el sujeto. Por la regla V2 el verbo conjugado «${verb.surface}» ocupa la segunda posición y el sujeto «${subject!.surface}» pasa detrás.`,
    };
  }
  return undefined;
}

function modalChain(words: ContentToken[], focusIndex: number): Part | undefined {
  for (let i = 0; i < words.length; i++) {
    const node = nodeOf(words[i]);
    if (!isDanishModal(node)) continue;
    let j = i + 1;
    while (j < words.length && (SOFT_ADVERBS.has(lower(words[j]!.surface)) || SUBJECT_PRONOUNS.has(lower(words[j]!.surface)))) j++;
    const target = words[j];
    const targetNode = nodeOf(target);
    if (!target || !isDanishVerb(targetNode) || lower(target.surface) !== verbForms(targetNode).infinitive) continue;
    if (focusIndex !== i && focusIndex !== j && !(focusIndex > i && focusIndex < j)) continue;
    const polite = lower(words[i]!.surface) === 'vil' && words.slice(i + 1, j).some((word) => lower(word.surface) === 'gerne');
    return {
      structure: 'Modal + infinitivo sin «at»',
      noteId: 'da-gram-modals',
      text: `«${words[i]!.surface}» es un verbo modal: va seguido directamente del infinitivo «${target.surface}», sin «at».${polite ? ' «vil gerne» + infinitivo es la forma educada de pedir algo.' : ''}`,
    };
  }
  return undefined;
}

function definiteOrGender(words: ContentToken[], focusIndex: number, node: KnowledgeNode): Part | undefined {
  if (!node.partOfSpeech?.startsWith('sustantivo')) return undefined;
  const surface = lower(words[focusIndex]!.surface);
  const base = node.surfaceForms?.[0] ?? surface;
  const article = node.gender === 'et' ? 'et' : 'en';
  if (surface === base) {
    const previous = words[focusIndex - 1];
    if (previous && (lower(previous.surface) === 'en' || lower(previous.surface) === 'et')) {
      return {
        structure: `Género ${article === 'en' ? 'común' : 'neutro'}`,
        noteId: 'da-gram-gender-def',
        text: `«${base}» es de género ${article === 'en' ? 'común' : 'neutro'}, por eso lleva «${article}». Conviene aprender cada sustantivo junto con su artículo.`,
      };
    }
    return undefined;
  }
  const suffix = surface.startsWith(base) ? surface.slice(base.length) : '';
  if (/^(e?n|e?t)$/.test(suffix)) {
    return {
      structure: 'Forma definida con sufijo',
      noteId: 'da-gram-gender-def',
      text: `«${words[focusIndex]!.surface}» es la forma definida de «${article} ${base}»: el artículo «el/la» se pega al final como «-${suffix}».`,
    };
  }
  if (/(ne|erne)$/.test(surface)) {
    return {
      structure: 'Plural definido',
      noteId: 'da-gram-gender-def',
      text: `«${words[focusIndex]!.surface}» es plural definido de «${base}» («los/las…»): la terminación -ne lleva el artículo.`,
    };
  }
  return undefined;
}

function presentTense(token: ContentToken, node: KnowledgeNode): Part | undefined {
  if (!isDanishVerb(node) || isDanishModal(node)) return undefined;
  const { infinitive, present } = verbForms(node);
  if (!present || lower(token.surface) !== present || present === infinitive) return undefined;
  const regular = present === `${infinitive}r`;
  return {
    structure: 'Presente',
    noteId: 'da-gram-present',
    text: regular
      ? `«${token.surface}» es el presente de «${infinitive}» (infinitivo + -r). Es igual para todas las personas: jeg/du/vi ${present}.`
      : `«${token.surface}» es el presente irregular de «${infinitive}». No cambia con la persona: jeg/du/vi ${present}.`,
  };
}

function compound(node: KnowledgeNode): Part | undefined {
  const parts = DANISH_A0_EDGES.filter((edge) => edge.sourceId === node.id && edge.relation === 'compound_of');
  if (parts.length < 2) return undefined;
  return {
    structure: 'Compuesto',
    noteId: 'da-gram-compounds',
    text: `Es un compuesto: ${parts.map((edge) => edge.noteEs ?? DANISH_NODE_BY_ID.get(edge.targetId)?.display ?? edge.targetId).join(' + ')}. El último elemento aporta el significado principal y el género.`,
  };
}

const PROPER_NAME_BY_LOWER = new Map<string, { name: string; noteEs: string }>(
  Object.entries(DANISH_SEED_PROPER_NAMES).map(([name, noteEs]) => [name.normalize('NFC').toLowerCase(), { name, noteEs }])
);

function lookupProperName(surface: string): { name: string; noteEs: string } | undefined {
  const trimmed = surface.normalize('NFC').trim();
  const exact = DANISH_SEED_PROPER_NAMES[trimmed];
  if (exact) return { name: trimmed, noteEs: exact };
  return PROPER_NAME_BY_LOWER.get(trimmed.toLowerCase());
}

function writtenNumberPart(surface: string): { part?: Part; glossEs: string } | undefined {
  const info = parseDanishNumberWord(surface);
  if (!info) return undefined;
  if (info.value >= 50) {
    const hasUnit = info.value % 10 !== 0;
    return {
      glossEs: `${info.value} (numeral)`,
      part: {
        structure: 'Número en base 20',
        text: `«${surface}» es el número ${info.value}: ${info.breakdownEs}. En danés, del 50 al 99 las decenas se construyen en base 20 (sistema vigesimal)${hasUnit ? ' y la unidad se dice antes que la decena con «og»' : ''}.`,
      },
    };
  }
  if (info.value >= 20) {
    return {
      glossEs: `${info.value} (numeral)`,
      part: {
        structure: 'Número compuesto',
        text: `«${surface}» es el número ${info.value}: ${info.breakdownEs}.`,
      },
    };
  }
  return {
    glossEs: `${info.value} (numeral · ${info.breakdownEs})`,
  };
}

/**
 * Offline explanation of why a word or chunk has its form and position in one sentence. It
 * uses the pack lexicon and grammar notes only, so it answers within the A0 material.
 */
export function explainDanishInContext({ sentence, focus, focusNodeId, translationEs }: ContextExplanationInput): ContextExplanation {
  const tokens = tokenizeDanishSentence(sentence);
  const words = tokens.filter((token) => !token.isPunctuation);
  const focusWords = lower(focus).match(/[\p{L}\p{N}]+/gu) ?? [];
  let focusIndex = words.findIndex((word) =>
    (focusNodeId && (word.nodeId === focusNodeId || word.mweIds?.includes(focusNodeId))) || lower(word.surface) === focusWords[0]
  );
  if (focusIndex < 0) focusIndex = 0;
  const focusToken = words[focusIndex];
  const node = (focusNodeId ? DANISH_NODE_BY_ID.get(focusNodeId) : undefined) ?? nodeOf(focusToken);
  const mwe = node?.kind === 'mwe' ? node : focusToken?.mweIds?.map((id) => DANISH_NODE_BY_ID.get(id)).find(Boolean);
  const isQuestion = /\?\s*$/.test(sentence.trim());

  const shown = focusToken?.surface ?? focus;
  const properName = !node ? lookupProperName(shown) ?? lookupProperName(focus) : undefined;
  const numberInfo = writtenNumberPart(shown);

  const parts: Part[] = [];
  if (mwe) {
    const reduced = mwe.orthographyHints?.map((hint) => hint.noteEs).join(' ');
    parts.push({
      structure: 'Expresión fija',
      noteId: mwe.grammarNoteId,
      text: `«${mwe.display}» es una expresión fija que significa «${mwe.glossEs}». Se aprende entera, sin traducir palabra por palabra.${
        mwe.id === 'da:mwe:hvad_skulle_det_vaere' ? ' Aquí «skulle» no expresa obligación: es la fórmula cortés del dependiente.' : ''
      }${reduced ? ` ${reduced.charAt(0).toUpperCase()}${reduced.slice(1)}.` : ''}`,
    });
  }
  if (numberInfo?.part) {
    parts.push(numberInfo.part);
  }
  if (properName) {
    parts.push({
      structure: 'Nombre propio',
      text: `«${shown}» es un nombre propio (${properName.noteEs}). Los nombres propios quedan fuera del repaso porque no se traducen ni se flexionan como el léxico común.`,
    });
  }
  if (focusToken && node && node.kind !== 'mwe') {
    const specific =
      modalChain(words, focusIndex) ??
      definiteOrGender(words, focusIndex, node) ??
      presentTense(focusToken, node) ??
      compound(node);
    if (specific) parts.push(specific);
  }
  const order = focusToken ? wordOrder(words, focusIndex, isQuestion) : undefined;
  if (order && !parts.some((part) => part.noteId === order.noteId)) parts.push(order);
  if (node?.grammarNoteId === 'da-gram-particles' && !parts.some((part) => part.noteId === 'da-gram-particles')) {
    const note = DANISH_GRAMMAR_NOTES.find((entry) => entry.id === 'da-gram-particles')!;
    parts.push({ structure: 'Partícula', noteId: note.id, text: note.summaryEs });
  }

  let gloss = '';
  if (node && node.kind !== 'mwe') {
    gloss = `«${shown}»: ${node.glossEs}${node.partOfSpeech ? ` (${node.partOfSpeech})` : ''}.`;
  } else if (properName) {
    gloss = '';
  } else if (numberInfo) {
    gloss = `«${shown}»: ${numberInfo.glossEs}.`;
  } else if (!node) {
    gloss = `«${shown}» no está en el léxico A0 de Klang. Puedes guardar tu propia glosa desde la ficha.`;
  }

  const context = translationEs ? `En esta frase: «${translationEs}».` : '';
  const selected = parts.slice(0, 2);
  const grammarNoteIds = [...new Set(selected.flatMap((part) => (part.noteId ? [part.noteId] : [])))];
  const examples = grammarNoteIds
    .flatMap((id) => DANISH_GRAMMAR_NOTES.find((note) => note.id === id)?.examples ?? [])
    .slice(0, 2)
    .map(({ target, translationEs: exampleTranslation }) => ({ target, translationEs: exampleTranslation }));

  return {
    focus: mwe?.display ?? shown,
    structure: selected[0]?.structure,
    explanation: [gloss, ...selected.map((part) => part.text), selected.length ? '' : context].filter(Boolean).join(' '),
    grammarNoteIds,
    examples,
  };
}
