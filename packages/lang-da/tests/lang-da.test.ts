import { describe, expect, test } from 'bun:test';
import { computeContentCoverage, findReinforcementNodes, projectLearnerState } from '@lenguage/core';
import {
  danishPack,
  explainDanishInContext,
  reviewDanishWriting,
  splitDanishSentences,
  tokenizeImportedSentences,
} from '../src/index.ts';

describe('lang-da · importing authentic text', () => {
  test('sentence splitting keeps abbreviations, clock times and dates together', () => {
    expect(splitDanishSentences('Kl. 14.30 mødes vi. Det er f.eks. godt! Hvad så?')).toEqual([
      'Kl. 14.30 mødes vi.',
      'Det er f.eks. godt!',
      'Hvad så?',
    ]);
    expect(splitDanishSentences('Den 7. december kommer H. C. hjem. Han bor i Aarhus.')).toEqual([
      'Den 7. december kommer H. C. hjem.',
      'Han bor i Aarhus.',
    ]);
  });

  test('paragraph breaks split, and a line wrapped mid-sentence is joined', () => {
    expect(splitDanishSentences('Ny metro åbner\n\nI dag åbner den nye metro.\nDer er mange\nmennesker.')).toEqual([
      'Ny metro åbner',
      'I dag åbner den nye metro.',
      'Der er mange mennesker.',
    ]);
  });

  test('unknown words count as unknown coverage, while names and figures stay out', () => {
    const [tokens] = tokenizeImportedSentences(['Statsministeren besøgte København i 2024 med DR.']);
    const byText = new Map(tokens!.filter((token) => !token.isPunctuation).map((token) => [token.surface, token]));
    expect(byText.get('Statsministeren')?.nodeId).toBe('da:raw:statsministeren');
    expect(byText.get('besøgte')?.nodeId).toBe('da:raw:besøgte');
    expect(byText.get('København')).toMatchObject({ isNonLexical: true, nodeId: undefined });
    expect(byText.get('2024')?.isNonLexical).toBe(true);
    expect(byText.get('DR')?.isNonLexical).toBe(true);
    expect(byText.get('i')?.nodeId).toBe('da:i');
    const [names] = tokenizeImportedSentences(['Mette Frederiksen bor ikke her.']);
    expect(names!.slice(0, 2).every((token) => token.isNonLexical)).toBe(true);
  });

  test('coverage of an imported article reflects the words outside the lexicon', () => {
    const content = danishPack.tokenizeImportedText('Test', 'Jeg bor i København. Jeg elsker smørrebrød.', {
      id: 'import-test',
      now: new Date('2026-12-07T10:00:00Z'),
    });
    expect(content.sentences.map((sentence) => sentence.text)).toEqual(['Jeg bor i København.', 'Jeg elsker smørrebrød.']);
    expect(content.sentences[0]!.translationEs).toBe('');
    const coverage = computeContentCoverage(content, projectLearnerState([]));
    // jeg, bor, i, jeg, elsker, smørrebrød: two are outside the lexicon, København is a name.
    expect(coverage.totalLexicalTokens).toBe(6);
    expect(coverage.unknownNodeIds).toContain('da:raw:elsker');
    expect(coverage.unknownNodeIds).toContain('da:raw:smørrebrød');
  });
});

describe('lang-da · local writing review', () => {
  test('fixes V2 word order after a fronted time expression', () => {
    const review = reviewDanishWriting('I dag jeg cykler i regnvejr.');
    expect(review.correctedText).toBe('I dag cykler jeg i regnvejr.');
    expect(review.issues.map((issue) => issue.kind)).toEqual(['word_order']);
    expect(review.grammarNoteIds).toEqual(['da-gram-v2']);
    expect(review.issues[0]!.noteEs).toContain('V2');
  });

  test('fixes the article of a noun with known gender and suggests final punctuation', () => {
    const review = reviewDanishWriting('Jeg vil gerne have et kaffe');
    expect(review.correctedText).toBe('Jeg vil gerne have en kaffe');
    expect(review.issues[0]).toMatchObject({ kind: 'gender', correction: 'en kaffe' });
    expect(review.tips.length).toBe(1);
  });

  test('replaces an infinitive after the subject and spells æ, ø and å', () => {
    const review = reviewDanishWriting('jeg bo i København og jeg laere dansk.');
    expect(review.correctedText).toBe('jeg bor i København og jeg lærer dansk.');
    expect(review.issues.map((issue) => issue.kind).sort()).toEqual(['inflection', 'inflection', 'spelling']);
  });

  test('leaves correct questions with modals and inversion alone', () => {
    for (const text of ['Kan du komme i morgen?', 'Hvad hedder du?', 'I dag cykler jeg.', 'Jeg vil gerne betale med kort.']) {
      expect(reviewDanishWriting(text).issues).toEqual([]);
    }
  });

  test('reinforcement nodes come from the corrected fragments', () => {
    const review = reviewDanishWriting('Jeg vil gerne have et kaffe.');
    expect(findReinforcementNodes(danishPack.tokenizeSentence, 'Jeg vil gerne have et kaffe.', review.correctedText, review.issues))
      .toEqual(['da:en', 'da:kaffe']);
  });
});

describe('lang-da · contextual tutor', () => {
  test('explains inversion after a fronted adverb', () => {
    const answer = explainDanishInContext({ sentence: 'Her regner det ofte.', focus: 'det' });
    expect(answer.structure).toContain('V2');
    expect(answer.grammarNoteIds).toContain('da-gram-v2');
    expect(answer.explanation).toContain('«Her»');
  });

  test('explains the polite fixed chunk instead of an obligation reading of skulle', () => {
    const answer = explainDanishInContext({ sentence: 'Hvad skulle det være?', focus: 'skulle' });
    expect(answer.focus).toBe('Hvad skulle det være?');
    expect(answer.structure).toBe('Expresión fija');
    expect(answer.explanation).toContain('no expresa obligación');
  });

  test('explains the definite suffix, modal chains and question order', () => {
    expect(explainDanishInContext({ sentence: 'Der er mange mennesker i køen.', focus: 'køen' }).explanation).toContain('-en');
    const modal = explainDanishInContext({ sentence: 'Jeg vil gerne have en kaffe.', focus: 'vil', focusNodeId: 'da:ville' });
    expect(modal.grammarNoteIds[0]).toBe('da-gram-modals');
    const question = explainDanishInContext({ sentence: 'Hvor kommer du fra?', focus: 'kommer' });
    expect(question.grammarNoteIds).toEqual(['da-gram-present', 'da-gram-v2']);
    expect(question.examples.length).toBeGreaterThan(0);
  });

  test('is honest about words outside the lexicon', () => {
    const answer = explainDanishInContext({ sentence: 'Jeg spiller fodbold.', focus: 'fodbold', translationEs: 'Juego al fútbol.' });
    expect(answer.explanation).toContain('no está en el léxico');
    expect(answer.explanation).toContain('Juego al fútbol.');
  });
});
