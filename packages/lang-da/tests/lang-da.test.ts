import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { computeContentCoverage, findReinforcementNodes, maskClozeSentence, projectLearnerState } from '@lenguage/core';
import {
  DANISH_COURSE_MODULES,
  DANISH_SEED_PROPER_NAMES,
  danishPack,
  explainDanishInContext,
  parseDanishNumberWord,
  reviewDanishWriting,
  splitDanishSentences,
  tokenizeDanishSentence,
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

  test('reinforcement nodes come only from tokens changed in the correction (QA-18)', () => {
    const genderReview = reviewDanishWriting('Jeg vil gerne have et kaffe.');
    expect(findReinforcementNodes(danishPack.tokenizeSentence, 'Jeg vil gerne have et kaffe.', genderReview.correctedText, genderReview.issues))
      .toEqual(['da:en']);

    const verbReview = reviewDanishWriting('Jeg hedde Ana.');
    expect(verbReview.correctedText).toBe('Jeg hedder Ana.');
    expect(findReinforcementNodes(danishPack.tokenizeSentence, 'Jeg hedde Ana.', verbReview.correctedText, verbReview.issues))
      .toEqual(['da:hedde']);
  });

  test('fixes missing V2 inversion after interrogative words without touching indirect questions (QA-18)', () => {
    const q1 = reviewDanishWriting('Hvor du kommer fra?');
    expect(q1.correctedText).toBe('Hvor kommer du fra?');
    expect(q1.issues).toHaveLength(1);
    expect(q1.issues[0]!.kind).toBe('word_order');
    expect(q1.grammarNoteIds).toContain('da-gram-v2');

    expect(reviewDanishWriting('Hvad du hedder?').correctedText).toBe('Hvad hedder du?');
    expect(reviewDanishWriting('Hvorfor du ikke kommer?').correctedText).toBe('Hvorfor kommer du ikke?');
    expect(reviewDanishWriting('Hvor meget det koster?').correctedText).toBe('Hvor meget koster det?');
    expect(reviewDanishWriting('Hvor mange du har?').correctedText).toBe('Hvor mange har du?');

    // Indirect questions in subordinate clauses must NOT invert
    expect(reviewDanishWriting('Jeg ved ikke, hvor du bor.').issues).toEqual([]);
  });

  test('produces a concise summary explanation that does not duplicate issue notes verbatim (QA-18)', () => {
    const review = reviewDanishWriting('Hvor du kommer fra?');
    expect(review.explanation).toBeTruthy();
    expect(review.explanation).not.toContain(review.issues[0]!.noteEs);

    const clean = reviewDanishWriting('Hvor kommer du fra?');
    expect(clean.issues).toEqual([]);
    expect(clean.explanation).toContain('reglas revisadas');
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

  test('explains seed proper names as proper names instead of missing lexicon words (QA-09)', () => {
    const mikkel = explainDanishInContext({ sentence: 'Hej! Jeg hedder Mikkel.', focus: 'Mikkel' });
    expect(mikkel.structure).toBe('Nombre propio');
    expect(mikkel.explanation).toContain('nombre propio');
    expect(mikkel.explanation).not.toContain('no está en el léxico');

    const cph = explainDanishInContext({ sentence: 'Jeg bor i København nu.', focus: 'København' });
    expect(cph.structure).toBe('Nombre propio');
    expect(cph.explanation).toContain('Copenhague');
  });

  test('explains written Danish base-20 numbers using the vigesimal module (QA-09)', () => {
    expect(parseDanishNumberWord('tooghalvtreds')?.value).toBe(52);
    expect(parseDanishNumberWord('halvtreds')?.value).toBe(50);

    const n52 = explainDanishInContext({ sentence: 'Det bliver tooghalvtreds kroner.', focus: 'tooghalvtreds' });
    expect(n52.structure).toBe('Número en base 20');
    expect(n52.explanation).toContain('52');
    expect(n52.explanation).toContain('2,5 × 20');

    const n65 = explainDanishInContext({ sentence: 'Det koster femogtres kroner.', focus: 'femogtres' });
    expect(n65.structure).toBe('Número en base 20');
    expect(n65.explanation).toContain('65');
    expect(n65.explanation).toContain('3 × 20');
    expect(n65.explanation).not.toContain('no está en el léxico');
  });
});

describe('lang-da · seed lexicon integrity, cloze masking & capitalized pronouns (QA-05, QA-09, QA-45, QA-46)', () => {
  test('QA-09: every word in every seed dialogue has a valid node or is a listed proper name', () => {
    const nodeIds = new Set(danishPack.nodes.map((n) => n.id));
    for (const content of danishPack.seedContents) {
      for (const sentence of content.sentences) {
        for (const token of sentence.tokens) {
          if (token.isPunctuation) continue;
          if (token.isNonLexical) {
            expect(DANISH_SEED_PROPER_NAMES[token.surface]).toBeDefined();
          } else {
            expect(token.nodeId).toBeDefined();
            expect(nodeIds.has(token.nodeId!)).toBe(true);
          }
        }
      }
    }
  });

  test('QA-05: every node in danishPack masks cleanly without splitting inside words or leaving ellipsis', () => {
    const findSentence = (nodeId: string, exampleSentence?: string) => {
      for (const content of danishPack.seedContents) {
        for (const sentence of content.sentences) {
          if (sentence.tokens.some((t) => t.nodeId === nodeId || t.mweIds?.includes(nodeId))) {
            return sentence;
          }
        }
      }
      if (exampleSentence) {
        return { text: exampleSentence, tokens: tokenizeDanishSentence(exampleSentence) };
      }
      return undefined;
    };

    for (const node of danishPack.nodes) {
      const sentence = findSentence(node.id, node.exampleSentence);
      if (!sentence) continue;
      const result = maskClozeSentence(sentence, node);
      expect(result.matched).toBe(true);
      expect(result.maskedText).toContain('_____');
      expect(result.maskedText).not.toMatch(/[\p{L}\p{N}]_____|_____[\p{L}\p{N}]/u);
      expect(result.expectedAnswer).not.toContain('…');
      expect(danishPack.checkTypedAnswer(result.expectedAnswer, result.expectedAnswer).isAccepted).toBe(true);
    }

    // Specific confirmed regressions: da:i inside Spanien and MWE with trailing ellipsis
    const allSeedSentences = danishPack.seedContents.flatMap((c) => c.sentences);
    const intro = allSeedSentences.find((s) => s.text.includes('Spanien'))!;
    const iNode = danishPack.nodes.find((n) => n.id === 'da:i')!;
    const maskedI = maskClozeSentence(intro, iNode);
    expect(maskedI.maskedText).toBe('Jeg kommer fra Spanien, men jeg bor _____ København nu.');
    expect(maskedI.expectedAnswer).toBe('i');

    const mweSentence = allSeedSentences.find((s) => s.text.includes('Jeg vil gerne have'))!;
    const mweNode = danishPack.nodes.find((n) => n.id === 'da:mwe:jeg_vil_gerne_have')!;
    const maskedMwe = maskClozeSentence(mweSentence, mweNode);
    expect(maskedMwe.maskedText).toBe('Hej! _____ en kaffe med mælk.');
    expect(maskedMwe.expectedAnswer).toBe('Jeg vil gerne have');

    expect(danishPack.normalizeAnswer('Jeg vil gerne have…')).toBe('jeg vil gerne have');
    expect(danishPack.normalizeAnswer('Jeg vil gerne have...')).toBe('jeg vil gerne have');
  });

  test('QA-46: capitalized pronouns I and De are recognized in seed and imported sentences', () => {
    const midI = tokenizeDanishSentence('Hvor bor I?');
    expect(midI.find((t) => t.surface === 'I')?.nodeId).toBe('da:pron_i');

    const startIVerb = tokenizeDanishSentence('I kommer fra Spanien.');
    expect(startIVerb.find((t) => t.surface === 'I')?.nodeId).toBe('da:pron_i');

    const startIPrep = tokenizeDanishSentence('I dag cykler jeg.');
    expect(startIPrep.find((t) => t.surface === 'I')?.nodeId).toBe('da:i');
    expect(startIPrep.find((t) => t.surface === 'I')?.mweIds).toContain('da:mwe:i_dag');

    const formalDe = tokenizeDanishSentence('Kan De betale med kort?');
    expect(formalDe.find((t) => t.surface === 'De')?.nodeId).toBe('da:pron_de_formal');

    // Imported sentences must not misclassify I/De as proper names OR the preceding unknown word as a name
    const [imported] = tokenizeImportedSentences(['Kender I København og kender De Mikkel?']);
    const bySurface = new Map(imported!.filter((t) => !t.isPunctuation).map((t) => [t.surface, t]));
    expect(bySurface.get('Kender')).toMatchObject({ nodeId: 'da:raw:kender' });
    expect(bySurface.get('Kender')?.isNonLexical).toBeUndefined();
    expect(bySurface.get('I')).toMatchObject({ nodeId: 'da:pron_i' });
    expect(bySurface.get('I')?.isNonLexical).toBeUndefined();
    expect(bySurface.get('De')).toMatchObject({ nodeId: 'da:pron_de_formal' });
    expect(bySurface.get('De')?.isNonLexical).toBeUndefined();
    expect(bySurface.get('København')?.isNonLexical).toBe(true);
    expect(bySurface.get('Mikkel')?.isNonLexical).toBe(true);
  });

  test('QA-45: seed translations are consistent for Det går nok and the bakery reply is natural', () => {
    const detGarNokSentences = danishPack.seedContents
      .flatMap((c) => c.sentences)
      .filter((s) => s.text.toLowerCase().includes('det går nok'));
    expect(detGarNokSentences.length).toBeGreaterThanOrEqual(3);
    for (const s of detGarNokSentences) {
      expect(s.translationEs.toLowerCase()).toContain('seguro que sale bien');
    }
    const bakery = danishPack.seedContents.find((c) => c.id === 'da-seed-02-bageren')!;
    expect(bakery.sentences[bakery.sentences.length - 1]!.text).toBe('Ja, det kan du godt. God dag!');
  });
});

describe('lang-da · guided course curriculum & audio integrity', () => {
  test('every unit references valid nodes, grammar notes, contrasts, dialogues, exercises, and existing MP3 clips', () => {
    const nodeIds = new Set(danishPack.nodes.map((n) => n.id));
    const grammarIds = new Set(danishPack.grammarNotes.map((g) => g.id));
    const contrastIds = new Set(danishPack.contrasts.map((c) => c.id));
    const contentIds = new Set(danishPack.seedContents.map((c) => c.id));
    const publicDir = resolve(import.meta.dir, '../../../apps/web/public');

    expect(DANISH_COURSE_MODULES.length).toBeGreaterThanOrEqual(3);
    const seenUnitIds = new Set<string>();

    for (const mod of DANISH_COURSE_MODULES) {
      expect(mod.units.length).toBeGreaterThan(0);
      for (const unit of mod.units) {
        expect(seenUnitIds.has(unit.id)).toBe(false);
        seenUnitIds.add(unit.id);
        expect(unit.moduleId).toBe(mod.id);
        expect(unit.theoryCards.length).toBeGreaterThan(0);
        expect(unit.practiceItems.length).toBeGreaterThan(0);

        for (const nodeId of unit.keyNodeIds) {
          expect(nodeIds.has(nodeId)).toBe(true);
        }
        for (const noteId of unit.grammarNoteIds ?? []) {
          expect(grammarIds.has(noteId)).toBe(true);
        }
        for (const contrastId of unit.contrastIds ?? []) {
          expect(contrastIds.has(contrastId)).toBe(true);
        }
        if (unit.dialogueContentId) {
          expect(contentIds.has(unit.dialogueContentId)).toBe(true);
        }

        for (const card of unit.theoryCards) {
          for (const ex of card.examples) {
            if (ex.audioUrl) {
              const diskPath = resolve(publicDir, ex.audioUrl.replace(/^\//, ''));
              expect(existsSync(diskPath)).toBe(true);
            }
          }
        }

        for (const item of unit.practiceItems) {
          if (item.audioUrl) {
            const diskPath = resolve(publicDir, item.audioUrl.replace(/^\//, ''));
            expect(existsSync(diskPath)).toBe(true);
          }
          if (item.kind === 'listen_choose' || item.kind === 'fill_choice') {
            expect(item.correctIndex).toBeGreaterThanOrEqual(0);
            expect(item.correctIndex).toBeLessThan(item.options.length);
          } else if (item.kind === 'build_sentence') {
            expect(item.tokens.length).toBeGreaterThanOrEqual(2);
            for (const token of item.tokens) {
              const url = danishPack.courseTokenAudioUrl!(token);
              expect(existsSync(resolve(publicDir, url.slice(1)))).toBe(true);
            }
          }
        }
      }
    }

    // Verify all seed dialogue and node audio files exist on disk too
    for (const node of danishPack.nodes) {
      if (node.audioUrl) {
        expect(existsSync(resolve(publicDir, node.audioUrl.replace(/^\//, '')))).toBe(true);
      }
    }
    for (const content of danishPack.seedContents) {
      for (const s of content.sentences) {
        if (s.audioUrl) {
          expect(existsSync(resolve(publicDir, s.audioUrl.replace(/^\//, '')))).toBe(true);
        }
        if (s.slowAudioUrl) {
          expect(existsSync(resolve(publicDir, s.slowAudioUrl.replace(/^\//, '')))).toBe(true);
        }
      }
    }
  });
});

describe('lang-da · Danish lemmatization & subtitle import (11.2)', () => {
  test('lemmatizes a 20-word annotated sample of inflected Danish forms and marks inferredLemma in imports', async () => {
    const { lemmatizeDanish, DANISH_A0_NODES } = await import('../src/index.ts');
    const annotated: [string, string][] = [
      ['kaffen', 'da:kaffe'],
      ['mælken', 'da:maelk'],
      ['togene', 'da:tog'],
      ['byerne', 'da:by'],
      ['kortet', 'da:kort'],
      ['kortene', 'da:kort'],
      ['minutterne', 'da:minut'],
      ['cyklen', 'da:cykel'],
      ['cyklerne', 'da:cykel'],
      ['boede', 'da:bo'],
      ['lærte', 'da:laere'],
      ['talte', 'da:tale'],
      ['betalte', 'da:betale'],
      ['kronerne', 'da:krone'],
      ['rundstykkerne', 'da:rundstykke'],
      ['menneskene', 'da:menneske'],
      ['hundene', 'da:hund'],
      ['brødet', 'da:broed'],
      ['stykkerne', 'da:stykke'],
      ['landene', 'da:land'],
    ];
    expect(annotated).toHaveLength(20);
    for (const [surface, expectedNodeId] of annotated) {
      expect(lemmatizeDanish(surface, DANISH_A0_NODES)).toBe(expectedNodeId);
    }

    const [tokens] = tokenizeImportedSentences(['Hun betalte for cyklerne i morges.']);
    const betalte = tokens!.find((t) => t.surface === 'betalte');
    const cyklerne = tokens!.find((t) => t.surface === 'cyklerne');
    expect(betalte).toMatchObject({ nodeId: 'da:betale', inferredLemma: true });
    expect(cyklerne).toMatchObject({ nodeId: 'da:cykel', inferredLemma: true });
  });

  test('imports SRT and VTT subtitles preserving exact sentence timings', () => {
    const srt = '1\n00:00:02,000 --> 00:00:04,500\nHej Mikkel!\n\n2\n00:00:05,000 --> 00:00:08,000\nHun betalte for kaffen.\n';
    const content = danishPack.tokenizeImportedText('Episodio SRT', srt, { sourceType: 'imported_podcast' });
    expect(content.timingSource).toBe('subtitles');
    expect(content.sentences).toHaveLength(2);
    expect(content.sentences[0]).toMatchObject({ text: 'Hej Mikkel!', startMs: 2000, endMs: 4500 });
    expect(content.sentences[1]).toMatchObject({ text: 'Hun betalte for kaffen.', startMs: 5000, endMs: 8000 });
  });

  test('provides a 3-episode graded miniseries with continuity and essential words (14.2)', () => {
    const episodes = danishPack.seedContents
      .filter((c) => c.sourceType === 'graded_story' && c.seriesId)
      .sort((a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0));
    expect(episodes).toHaveLength(3);
    expect(episodes.map((e) => e.episodeNumber)).toEqual([1, 2, 3]);
    expect(new Set(episodes.map((e) => e.seriesId)).size).toBe(1);
    for (const ep of episodes) {
      expect(ep.sentences.every((s) => (s.essentialNodeIds?.length ?? 0) >= 1)).toBe(true);
    }
  });
});
