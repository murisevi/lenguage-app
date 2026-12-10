import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { danishPack, danishSpokenText } from '../src/index.ts';

describe('lang-da · official milestones (1.4)', () => {
  test('PD1 states A1 for the written part and A2+ for the oral part, with its source', () => {
    const pd1 = danishPack.milestones.find((milestone) => milestone.id === 'da-pd1')!;
    expect(pd1.cefr).not.toContain('B1');
    expect(pd1.levels).toEqual([
      { partEs: 'Lectura y escritura', cefr: 'A1' },
      { partEs: 'Oral', cefr: 'A2+' },
    ]);
  });

  test('every official milestone links the Danish authority and says when it was checked', () => {
    for (const milestone of danishPack.milestones.filter((m) => m.id.startsWith('da-pd'))) {
      expect(milestone.sourceUrl).toStartWith('https://danskogproever.dk/');
      expect(milestone.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(milestone.canDoEs?.length).toBeGreaterThan(0);
    }
  });
});

describe('lang-da · bakery mission (2.2)', () => {
  const mission = danishPack.missions![0]!;
  const byId = new Map(mission.variants.map((v) => [v.id, v]));
  const voicesOf = (ids: string[]) => new Set(ids.flatMap((id) => byId.get(id)!.lines.map((line) => line.voiceId ?? byId.get(id)!.voiceId)));

  test('has baseline, practice and two later checks, with six check conversations', () => {
    expect(mission.schedule.practice.length).toBeGreaterThanOrEqual(4);
    expect(mission.schedule.baseline.length + mission.schedule.day7.length + mission.schedule.day14.length).toBe(6);
    for (const id of Object.values(mission.schedule).flat()) expect(byId.has(id)).toBe(true);
  });

  test('check voices and conversations never appear in practice', () => {
    const checks = [...mission.schedule.baseline, ...mission.schedule.day7, ...mission.schedule.day14];
    for (const id of checks) expect(mission.schedule.practice).not.toContain(id);
    const practiceVoices = voicesOf(mission.schedule.practice);
    for (const voice of voicesOf([...mission.schedule.day7, ...mission.schedule.day14])) {
      expect(practiceVoices.has(voice)).toBe(false);
    }
  });

  test('every line has a translation and an existing MP3, and every answer is one of its options', () => {
    for (const variant of mission.variants) {
      for (const line of variant.lines) {
        expect(line.translationEs.length).toBeGreaterThan(0);
        expect(existsSync(resolve(import.meta.dir, '../../../apps/web/public', line.audioUrl!.slice(1)))).toBe(true);
      }
      for (const question of variant.questions) {
        expect(question.options[question.correctIndex]).toBeDefined();
      }
    }
  });

  test('price answers match the final price said by the clerk', () => {
    for (const variant of mission.variants) {
      const prices = variant.lines.filter((line) => line.speaker === 'clerk').flatMap((line) => line.text.match(/\d+/g) ?? []);
      const finalPrice = prices.at(-1);
      for (const question of variant.questions.filter((q) => q.id === 'price')) {
        expect(question.options[question.correctIndex]).toBe(`${finalPrice} coronas`);
      }
    }
  });

  test('figures are spoken as Danish number words', () => {
    expect(danishSpokenText('Det bliver 37 kroner.')).toBe('Det bliver syvogtredive kroner.');
    expect(danishSpokenText('Der er 1 tilbage.')).toBe('Der er én tilbage.');
  });
});

describe('lang-da · writing hints and transfer prompts (6.1)', () => {
  test('three graded hints for every issue kind, none empty', () => {
    for (const kind of ['word_order', 'gender', 'inflection', 'spelling', 'vocabulary', 'naturalness', 'other'] as const) {
      const hints = danishPack.writingHints!(kind);
      expect(hints).toHaveLength(3);
      for (const hint of hints) expect(hint.length).toBeGreaterThan(10);
    }
  });

  test('every rule kind that triggers a follow-up has transfer prompts', () => {
    for (const kind of ['word_order', 'gender', 'inflection'] as const) {
      expect(danishPack.transferPromptsEs?.[kind]?.length ?? 0).toBeGreaterThanOrEqual(3);
    }
  });

  test('the local review flags the V2 error the word-order hints explain', () => {
    const review = danishPack.reviewWriting!('I dag jeg cykler.');
    expect(review.issues.some((issue) => issue.kind === 'word_order')).toBe(true);
  });
});

describe('lang-da · node context and confusables (8.1)', () => {
  test('existing confuses_with pairs build context and drill items from pack contents', async () => {
    const { nodeContext, buildConfusableDrill } = await import('@lenguage/core');
    const confusableEdges = danishPack.edges.filter((e) => e.relation === 'confuses_with');
    expect(confusableEdges.length).toBeGreaterThan(0);

    for (const edge of confusableEdges) {
      const ctx = nodeContext(edge.sourceId, [], danishPack.seedContents, danishPack.edges);
      expect(ctx.confusables).toContain(edge.targetId);
      const drill = buildConfusableDrill(edge.sourceId, edge.targetId, danishPack.seedContents, danishPack.nodes);
      expect(drill.length).toBeGreaterThanOrEqual(2);
      for (const item of drill) {
        expect(item.sentence).toContain('_____');
        expect(item.options).toEqual([edge.sourceId, edge.targetId]);
        expect([edge.sourceId, edge.targetId]).toContain(item.answer);
      }
    }
  });
});

describe('lang-da · seed dialogue comprehension and reduction notes (9.2)', () => {
  test('every seed dialogue has at least one gist question and two spoken-reduction notes', () => {
    const seedDialogues = danishPack.seedContents.filter((c) => c.sourceType === 'seed_dialogue');
    expect(seedDialogues.length).toBeGreaterThanOrEqual(6);
    for (const dialogue of seedDialogues) {
      expect(dialogue.gistQuestions?.length ?? 0).toBeGreaterThanOrEqual(1);
      for (const q of dialogue.gistQuestions ?? []) {
        expect(q.options.length).toBeGreaterThanOrEqual(3);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThan(q.options.length);
      }
      const reductions = dialogue.sentences.filter((s) => Boolean(s.reductionNoteEs?.trim()));
      expect(reductions.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('lang-da · numbers in purchase context (9.3)', () => {
  test('purchase mode rectifies the initial price and accepts only the final amount', async () => {
    const { danishPurchaseItem, DANISH_NUMBER_MODES } = await import('../src/numbers/listening.ts');
    expect(DANISH_NUMBER_MODES.some((m) => m.id === 'purchase')).toBe(true);
    const item = danishPurchaseItem(42, 68);
    expect(item.spoken).toContain('nej undskyld, det bliver');
    expect(item.accepts('68')).toBe(true);
    expect(item.accepts('68,00')).toBe(true);
    expect(item.accepts('42')).toBe(false);
    expect(item.audioUrls.length).toBe(6);
    for (const url of item.audioUrls) {
      const exists = await Bun.file(new URL(`../../../apps/web/public${url}`, import.meta.url)).exists();
      expect(exists).toBe(true);
    }
  });
});

describe('lang-da · exam tasks by skill (13.1)', () => {
  test('provides three original exam tasks with rubrics and official sample links', () => {
    expect(danishPack.examTasks?.length).toBeGreaterThanOrEqual(3);
    const skills = new Set(danishPack.examTasks!.map((t) => t.skill));
    expect(skills.has('writing')).toBe(true);
    expect(skills.has('reading')).toBe(true);
    expect(skills.has('speaking')).toBe(true);
    for (const task of danishPack.examTasks!) {
      expect(task.rubric.length).toBeGreaterThanOrEqual(3);
      expect(task.officialSampleUrl).toContain('danskogproever.dk');
    }
  });
});

describe('lang-da · editorial clip credits coverage (15.2)', () => {
  test('every bundled audio URL in danishPack matches a ClipCredit entry', async () => {
    const { findClipCredit, collectDanishCourseAudioClips, collectDanishMissionAudioClips } = await import('../src/index.ts');
    const urls = new Set<string>();
    for (const node of danishPack.nodes) if (node.audioUrl) urls.add(node.audioUrl);
    for (const c of danishPack.seedContents) {
      for (const s of c.sentences) {
        if (s.audioUrl) urls.add(s.audioUrl);
        if (s.slowAudioUrl) urls.add(s.slowAudioUrl);
      }
    }
    for (const clip of collectDanishCourseAudioClips()) urls.add(clip.url);
    for (const clip of collectDanishMissionAudioClips()) urls.add(clip.url);
    if (danishPack.firstTask?.audioUrl) urls.add(danishPack.firstTask.audioUrl);
    for (const contrast of danishPack.contrasts) {
      for (const pair of contrast.pairs) {
        for (const sp of pair.speakers) {
          if (sp.audioUrlA) urls.add(sp.audioUrlA);
          if (sp.audioUrlB) urls.add(sp.audioUrlB);
        }
      }
    }
    expect(urls.size).toBeGreaterThan(100);
    for (const url of urls) {
      const credit = findClipCredit(url);
      expect(credit).toBeDefined();
      expect(credit!.license.length).toBeGreaterThan(0);
    }
  });
});
