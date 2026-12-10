import { parseSubtitles, type ContentItem, type ContentSentence, type ContentToken, type ImportTextOptions } from '@lenguage/core';
import { lemmatizeDanish } from '../lemmatize.ts';
import { danishRawNodeId, tokenizeDanishSentence } from '../lexicon.ts';
import { DANISH_A0_NODES } from '../seed/a0-pack.ts';

/** Abbreviations whose final period does not end a sentence (lowercase, without the last dot). */
const ABBREVIATIONS = new Set([
  'f.eks', 'fx', 'bl.a', 'kl', 'ca', 'dvs', 'osv', 'mv', 'm.v', 'nr', 'hhv', 'evt', 'jf', 'pga', 'p.g.a',
  'inkl', 'ekskl', 'mht', 'vedr', 'ifm', 'iflg', 'm.fl', 'mfl', 'st', 'dr', 'hr', 'fr', 'prof', 'tlf',
  'pct', 'mio', 'mia', 'mill', 'kr', 'stk', 'gl', 'ft', 'jan', 'feb', 'aug', 'sep', 'sept', 'okt', 'nov',
  'dec', 'p.t', 'o.l', 'el', 'adr', 'tv', 'red',
]);

const SENTENCE_END = /[.!?…]+["»”’)]*(?=\s)/g;

function splitParagraph(paragraph: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const match of paragraph.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    const rest = paragraph.slice(end).trimStart();
    const next = rest[0];
    if (!next) break;
    const isPeriodOnly = /^\.["»”’)]*$/.test(match[0]);
    const previousWord = paragraph.slice(start, match.index).match(/[\p{L}\p{N}.]+$/u)?.[0] ?? '';
    const keepTogether =
      /\p{Ll}/u.test(next) ||
      (isPeriodOnly && (
        ABBREVIATIONS.has(previousWord.toLowerCase()) ||
        /^\p{L}$/u.test(previousWord) ||
        (/^\p{N}+$/u.test(previousWord) && /\p{N}/u.test(next))
      ));
    if (keepTogether) continue;
    sentences.push(paragraph.slice(start, end).trim());
    start = end;
  }
  const tail = paragraph.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

/**
 * Splits pasted Danish text into sentences. Blank lines and lines that end a sentence are hard
 * boundaries; a line wrapped in the middle of a sentence is joined to the next line.
 */
export function splitDanishSentences(rawText: string): string[] {
  const lines = rawText.normalize('NFC').replace(/\r\n?/g, '\n').split('\n');
  const paragraphs: string[] = [];
  let current = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current) paragraphs.push(current);
      current = '';
      continue;
    }
    const continues = current && !/[.!?…:;"»”]$/.test(current) && /^\p{Ll}/u.test(trimmed);
    if (continues) {
      current = `${current} ${trimmed}`;
    } else {
      if (current) paragraphs.push(current);
      current = trimmed;
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs.flatMap(splitParagraph).filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}

function wordTokens(tokens: ContentToken[]) {
  return tokens.filter((token) => !token.isPunctuation);
}

/**
 * Tags tokens of imported text: lexicon words keep their node, unknown words get a learner-side
 * node so they count as unknown in coverage, and proper names and figures stay out of coverage.
 */
export function tokenizeImportedSentences(sentences: readonly string[]): ContentToken[][] {
  const tokenized = sentences.map(tokenizeDanishSentence);
  const capitalizedInside = new Set<string>();
  for (const tokens of tokenized) {
    for (const token of wordTokens(tokens).slice(1)) {
      if (!token.nodeId && /^\p{Lu}/u.test(token.surface)) capitalizedInside.add(token.surface);
    }
  }

  for (const tokens of tokenized) {
    const words = wordTokens(tokens);
    words.forEach((token, position) => {
      if (token.nodeId) return;
      const isFigure = /\p{N}/u.test(token.surface);
      const isAcronym = token.surface.length > 1 && token.surface === token.surface.toUpperCase() && /\p{L}/u.test(token.surface);
      // Danish capitalises only names and the pronouns «I» / «De» (already matched as lexicon nodes).
      // A capital word inside a sentence, or a sentence-initial unknown word followed by another
      // unknown capitalised word («Mette Frederiksen»), is taken as a name.
      const nextWord = words[position + 1];
      const nextIsCapitalizedName = Boolean(nextWord && !nextWord.nodeId && /^\p{Lu}/u.test(nextWord.surface));
      const isName = /^\p{Lu}/u.test(token.surface) && (position > 0 || nextIsCapitalizedName || capitalizedInside.has(token.surface));
      if (isFigure || isAcronym || isName) {
        token.isNonLexical = true;
      } else {
        const inferred = lemmatizeDanish(token.surface, DANISH_A0_NODES);
        if (inferred) {
          token.nodeId = inferred;
          token.inferredLemma = true;
        } else {
          token.nodeId = danishRawNodeId(token.surface);
        }
      }
    });
  }
  return tokenized;
}

export function buildDanishImportedContent(
  title: string,
  rawText: string,
  options: ImportTextOptions = {}
): ContentItem {
  const now = options.now ?? new Date();
  const id = options.id ?? `da-import-${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const cues = parseSubtitles(rawText);
  const fromSubtitles = cues.length > 0;
  const texts = fromSubtitles ? cues.map((cue) => cue.text) : splitDanishSentences(rawText);
  const tokenized = tokenizeImportedSentences(texts);
  const sentences: ContentSentence[] = texts.map((text, idx) => ({
    id: `${id}-s${idx + 1}`,
    idx,
    text,
    translationEs: '',
    ...(fromSubtitles ? { startMs: cues[idx]!.startMs, endMs: cues[idx]!.endMs } : {}),
    tokens: tokenized[idx]!,
  }));
  const wordCount = tokenized.reduce((sum, tokens) => sum + wordTokens(tokens).length, 0);
  const sourceType = options.sourceType ?? 'imported_article';
  return {
    id,
    languageId: 'da-DK',
    sourceType,
    title: title.trim() || 'Texto danés importado',
    subtitleEs: options.subtitleEs?.trim() || (sourceType === 'imported_podcast' ? 'Audio importado' : 'Artículo importado'),
    levelBand: 'A2',
    estimatedMinutes: Math.max(2, Math.round(wordCount / 90)),
    sentences,
    ...(fromSubtitles ? { timingSource: 'subtitles' as const } : {}),
    sourceUrl: options.sourceUrl?.trim() || undefined,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}
