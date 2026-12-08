import type { LocalWritingReview, WritingIssue } from '@lenguage/core';
import { DANISH_A0_NODES } from '../seed/a0-pack.ts';
import { isDanishModal, isDanishVerb, lookupDanishWord } from '../lexicon.ts';

const L = '\\p{L}';
const before = `(?<![${L}\\p{N}])`;
const after = `(?![${L}\\p{N}])`;

/** Adverbials that commonly open a main clause and trigger subject–verb inversion. */
const FRONTED = [
  'i dag', 'i morgen', 'i går', 'i aften', 'i weekenden', 'om morgenen', 'om aftenen', 'hver dag',
  'nogle gange', 'til sidst', 'på lørdag', 'nu', 'her', 'så', 'derfor', 'desværre', 'måske',
  'bagefter', 'først', 'senere', 'tit', 'ofte', 'altid', 'heldigvis', 'normalt',
];

/** Interrogative words/phrases that open a wh-question and require V2 inversion in main clauses. */
const INTERROGATIVES = [
  'hvor lang tid', 'hvor mange', 'hvor meget',
  'hvornår', 'hvorfor', 'hvordan', 'hvilken', 'hvilket', 'hvilke',
  'hvad', 'hvor', 'hvem',
];

const SUBJECTS = 'jeg|du|han|hun|vi|de|man|den|det';
const MID_ADVERBS = 'ikke|også|altid|aldrig|gerne|bare|lige|nok|stadig|allerede|tit|ofte';
const NOT_A_VERB = new Set(['og', 'men', 'eller', 'at', 'som', 'der', 'i', 'på', 'til', 'med', 'fra', 'en', 'et']);
// A modal before the pronoun means an inverted question ("Kan du komme?"), where the infinitive is right.
const MODALS = new Set(['kan', 'vil', 'skal', 'må', 'bør', 'tør', 'kunne', 'ville', 'skulle', 'måtte']);

const keepCase = (source: string, replacement: string) =>
  /^\p{Lu}/u.test(source) ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SURFACE_FORMS = new Set(
  DANISH_A0_NODES.filter((node) => node.kind !== 'mwe').flatMap((node) => (node.surfaceForms ?? []).map((form) => form.toLowerCase()))
);

function fixV2(text: string, issues: WritingIssue[]): string {
  const fronted = FRONTED.map((phrase) => escapeRegExp(phrase).replace(/ /g, '\\s+')).join('|');
  const pattern = new RegExp(
    `(^|[.!?]\\s+)(${fronted})\\s+(${SUBJECTS})(?:\\s+(${MID_ADVERBS}))?\\s+([${L}]+)${after}`,
    'giu'
  );
  return text.replace(pattern, (whole, start: string, front: string, subject: string, adverb: string | undefined, verb: string) => {
    if (NOT_A_VERB.has(verb.toLowerCase())) return whole;
    const fixed = `${front} ${verb} ${subject.toLowerCase()}${adverb ? ` ${adverb}` : ''}`;
    issues.push({
      kind: 'word_order',
      original: `${front} ${subject}${adverb ? ` ${adverb}` : ''} ${verb}`,
      correction: fixed,
      noteEs: `Regla V2: si la frase empieza por «${front}», el verbo conjugado («${verb}») va en segunda posición, antes del sujeto («${subject.toLowerCase()}»).`,
    });
    return `${start}${fixed}`;
  });
}

function fixQuestionV2(text: string, issues: WritingIssue[]): string {
  const interrogatives = INTERROGATIVES.map((phrase) => escapeRegExp(phrase).replace(/ /g, '\\s+')).join('|');
  const pattern = new RegExp(
    `(^|[.!?]\\s+)(${interrogatives})\\s+(${SUBJECTS})(?:\\s+(${MID_ADVERBS}))?\\s+([${L}]+)${after}`,
    'giu'
  );
  return text.replace(pattern, (whole, start: string, questionWord: string, subject: string, adverb: string | undefined, verb: string) => {
    if (NOT_A_VERB.has(verb.toLowerCase())) return whole;
    const fixed = `${questionWord} ${verb} ${subject.toLowerCase()}${adverb ? ` ${adverb}` : ''}`;
    issues.push({
      kind: 'word_order',
      original: `${questionWord} ${subject}${adverb ? ` ${adverb}` : ''} ${verb}`,
      correction: fixed,
      noteEs: `Pregunta con «${questionWord}»: el verbo conjugado («${verb}») va en segunda posición, antes del sujeto («${subject.toLowerCase()}»).`,
    });
    return `${start}${fixed}`;
  });
}

function fixGender(text: string, issues: WritingIssue[]): string {
  const pattern = new RegExp(`${before}(en|et)\\s+([${L}]+)${after}`, 'giu');
  return text.replace(pattern, (whole, article: string, noun: string) => {
    const node = lookupDanishWord(noun);
    const isBaseNoun = node?.partOfSpeech?.startsWith('sustantivo') && node.surfaceForms?.[0] === noun.toLowerCase();
    if (!node || !isBaseNoun || (node.gender !== 'en' && node.gender !== 'et') || article.toLowerCase() === node.gender) {
      return whole;
    }
    const fixed = `${keepCase(article, node.gender)} ${noun}`;
    issues.push({
      kind: 'gender',
      original: whole,
      correction: fixed,
      noteEs: `«${noun}» es de género ${node.gender === 'en' ? 'común' : 'neutro'}: se dice «${node.gender} ${noun.toLowerCase()}».`,
    });
    return fixed;
  });
}

function fixPresent(text: string, issues: WritingIssue[]): string {
  const pattern = new RegExp(`(${before}[${L}]+\\s+|^|[.!?,]\\s*)(jeg|du|han|hun|vi|de|man)\\s+([${L}]+)${after}`, 'giu');
  return text.replace(pattern, (whole, lead: string, subject: string, word: string) => {
    if (MODALS.has(lead.trim().toLowerCase())) return whole;
    const node = lookupDanishWord(word);
    const [infinitive, present] = node?.surfaceForms ?? [];
    if (!isDanishVerb(node) || isDanishModal(node) || !present || word.toLowerCase() !== infinitive || present === infinitive) {
      return whole;
    }
    const fixed = `${subject} ${keepCase(word, present)}`;
    issues.push({
      kind: 'inflection',
      original: `${subject} ${word}`,
      correction: fixed,
      noteEs: `Tras el sujeto va el verbo en presente: «${present}», no el infinitivo «${infinitive}». El presente es igual para todas las personas.`,
    });
    return `${lead}${fixed}`;
  });
}

function fixDigraphs(text: string, issues: WritingIssue[]): string {
  return text.replace(/\p{L}+/gu, (word) => {
    const lower = word.toLowerCase();
    if (!/ae|oe|aa/.test(lower) || SURFACE_FORMS.has(lower)) return word;
    const converted = lower.replace(/ae/g, 'æ').replace(/oe/g, 'ø').replace(/aa/g, 'å');
    if (!SURFACE_FORMS.has(converted)) return word;
    const fixed = keepCase(word, converted);
    issues.push({
      kind: 'spelling',
      original: word,
      correction: fixed,
      noteEs: `Escribe «${fixed}» con la letra danesa en lugar del dígrafo.`,
    });
    return fixed;
  });
}

function fixCapitalJeg(text: string, issues: WritingIssue[]): string {
  return text.replace(new RegExp(`(?<=[${L},;]\\s+)Jeg${after}`, 'gu'), () => {
    issues.push({ kind: 'spelling', original: 'Jeg', correction: 'jeg', noteEs: '«jeg» se escribe en minúscula salvo al empezar la frase.' });
    return 'jeg';
  });
}

const NOTE_BY_ISSUE: Partial<Record<WritingIssue['kind'], string>> = {
  word_order: 'da-gram-v2',
  gender: 'da-gram-gender-def',
  inflection: 'da-gram-present',
};

const ISSUE_KIND_LABEL_ES: Record<WritingIssue['kind'], string> = {
  word_order: 'orden de palabras (V2)',
  gender: 'género (en/et)',
  inflection: 'presente verbal',
  spelling: 'ortografía',
  vocabulary: 'vocabulario',
  naturalness: 'naturalidad',
  other: 'ajuste general',
};

function joinSpanishList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} y ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

function buildSummaryExplanation(issues: readonly WritingIssue[], tips: readonly string[]): string {
  const base =
    issues.length === 0
      ? 'No se encontraron errores en las reglas revisadas (orden V2, género en/et, presente y grafía æ/ø/å). La revisión local solo cubre esas reglas.'
      : issues.length === 1
        ? `Se detectó 1 ajuste de ${ISSUE_KIND_LABEL_ES[issues[0]!.kind]}. Revisa el detalle debajo.`
        : `Se detectaron ${issues.length} ajustes (${joinSpanishList([...new Set(issues.map((issue) => ISSUE_KIND_LABEL_ES[issue.kind]))])}). Revisa el detalle debajo.`;
  return [base, ...tips].filter(Boolean).join(' ');
}

/**
 * Rule-based review of short A0–A1 answers. It only reports errors it can identify with the
 * pack lexicon, so a clean result means "no known error", not "correct".
 */
export function reviewDanishWriting(response: string): LocalWritingReview {
  const issues: WritingIssue[] = [];
  let text = response.normalize('NFC').trim();
  text = fixDigraphs(text, issues);
  text = fixCapitalJeg(text, issues);
  text = fixPresent(text, issues);
  text = fixV2(text, issues);
  text = fixQuestionV2(text, issues);
  text = fixGender(text, issues);

  const grammarNoteIds = [...new Set(issues.flatMap((issue) => NOTE_BY_ISSUE[issue.kind] ?? []))];
  const tips = /[.!?…]["»”]?$/.test(text) ? [] : ['Cierra la frase con un punto o un signo de interrogación.'];
  const explanation = buildSummaryExplanation(issues, tips);
  return { correctedText: text, issues, grammarNoteIds, tips, explanation };
}
