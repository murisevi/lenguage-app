import type { ContentItem, KnowledgeNode, LanguagePack } from '../../src/index.ts';

const NODES: KnowledgeNode[] = [
  {
    id: 'sol:salo',
    languageId: 'sol-XX',
    kind: 'lemma',
    canonicalKey: 'SOL.salo',
    display: 'salo',
    surfaceForms: ['salo'],
    glossEs: 'hola',
    partOfSpeech: 'saludo',
    cefrBand: 'A0',
  },
  {
    id: 'sol:pana',
    languageId: 'sol-XX',
    kind: 'lemma',
    canonicalKey: 'SOL.pana',
    display: 'pana',
    surfaceForms: ['pana', 'panas'],
    glossEs: 'pan',
    partOfSpeech: 'sustantivo',
    cefrBand: 'A0',
  },
  {
    id: 'sol:mi',
    languageId: 'sol-XX',
    kind: 'lemma',
    canonicalKey: 'SOL.mi',
    display: 'mi',
    surfaceForms: ['mi'],
    glossEs: 'yo',
    partOfSpeech: 'pronombre',
    cefrBand: 'A0',
  },
  {
    id: 'sol:vola',
    languageId: 'sol-XX',
    kind: 'lemma',
    canonicalKey: 'SOL.vola',
    display: 'vola',
    surfaceForms: ['vola'],
    glossEs: 'quiero',
    partOfSpeech: 'verbo',
    cefrBand: 'A0',
  },
  {
    id: 'sol:kafe',
    languageId: 'sol-XX',
    kind: 'lemma',
    canonicalKey: 'SOL.kafe',
    display: 'kafe',
    surfaceForms: ['kafe'],
    glossEs: 'café',
    partOfSpeech: 'sustantivo',
    cefrBand: 'A0',
  },
];

const SURFACE_MAP = new Map<string, string>(
  NODES.flatMap((n) => (n.surfaceForms ?? [n.display]).map((f) => [f.toLowerCase(), n.id] as const))
);

function tokenize(text: string) {
  const parts = text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]+/gu) ?? [];
  return parts.map((surface) => {
    if (!/[\p{L}\p{N}]/u.test(surface)) return { surface, isPunctuation: true };
    return { surface, nodeId: SURFACE_MAP.get(surface.toLowerCase()) };
  });
}

const SEED_CONTENT: ContentItem = {
  id: 'sol-seed-1',
  languageId: 'sol-XX',
  sourceType: 'seed_dialogue',
  title: 'Salo pana',
  subtitleEs: 'Saludo y pedido básico en Solari',
  levelBand: 'A0',
  estimatedMinutes: 3,
  seedNodeIds: ['sol:salo', 'sol:mi', 'sol:vola', 'sol:pana', 'sol:kafe'],
  sentences: [
    { id: 'sol-s1', idx: 0, text: 'Salo! Mi vola pana.', translationEs: '¡Hola! Quiero pan.', tokens: tokenize('Salo! Mi vola pana.') },
    { id: 'sol-s2', idx: 1, text: 'Mi vola kafe.', translationEs: 'Quiero café.', tokens: tokenize('Mi vola kafe.') },
  ],
};

/** Fictional language pack («Solari») used to test that core planners & contracts stay language-agnostic. */
export const solariTestPack: LanguagePack = {
  id: 'sol-XX',
  name: 'Solari',
  nativeName: 'Solari',
  bcp47SpeechTag: 'sol-XX',
  specialChars: ['ā', 'ē'],
  speechConfig: { defaultSpeeds: [0.8, 1.0], supportsDualRegister: false },
  theme: {
    name: 'Solari Test',
    background: '#FFFFFF',
    surface: '#FFFFFF',
    ink: '#111111',
    muted: '#666666',
    border: '#DDDDDD',
    accentWarm: '#FFEEAA',
    strandColors: { input: '#1111AA', study: '#11AA77', output: '#AA2211', fluency: '#DDAA00' },
  },
  nodes: NODES,
  edges: [],
  grammarNotes: [],
  contrasts: [],
  seedContents: [SEED_CONTENT],
  course: [
    {
      id: 'sol-mod-1',
      order: 1,
      code: 'M1',
      titleEs: 'Primeros pasos en Solari',
      subtitleEs: 'Saludos y pedidos básicos',
      cefrBand: 'A0',
      units: [
        {
          id: 'sol-u1',
          moduleId: 'sol-mod-1',
          order: 1,
          code: '1.1',
          titleEs: 'Pedir pan y café',
          subtitleEs: 'Salo, pana y kafe',
          objectiveEs: 'Saludar y pedir pan o café en Solari.',
          cefrBand: 'A0',
          kind: 'lesson',
          estimatedMinutes: 5,
          keyNodeIds: ['sol:salo', 'sol:mi', 'sol:vola', 'sol:pana', 'sol:kafe'],
          theoryCards: [
            {
              id: 'sol-t1',
              titleEs: 'Mi vola…',
              bodyEs: 'Para pedir algo en Solari dices «Mi vola + sustantivo».',
              examples: [{ target: 'Mi vola pana.', translationEs: 'Quiero pan.' }],
            },
          ],
          practiceItems: [
            {
              id: 'sol-p1',
              kind: 'fill_choice',
              promptEs: 'Completa «Quiero pan»:',
              before: 'Mi ',
              after: ' pana.',
              translationEs: 'Quiero pan.',
              options: ['vola', 'salo'],
              correctIndex: 0,
              audioText: 'Mi vola pana.',
              explanationEs: '«vola» significa «quiero».',
            },
          ],
          dialogueContentId: 'sol-seed-1',
        },
      ],
    },
  ],
  missions: [
    {
      id: 'sol-mission-shop',
      titleEs: 'En la tienda de Solari',
      situationEs: 'Pedir pan o café en la tienda.',
      goalEs: 'Entender qué hay disponible.',
      voices: [
        { id: 'v1', labelEs: 'Voz 1', kind: 'synthetic' },
        { id: 'v2', labelEs: 'Voz 2', kind: 'synthetic' },
      ],
      variants: [
        {
          id: 'base-1',
          voiceId: 'v1',
          lines: [{ speaker: 'clerk', text: 'Salo! Pana o kafe?', translationEs: '¡Hola! ¿Pan o café?' }],
          questions: [{ id: 'q1', promptEs: '¿Qué ofrece?', options: ['Pan o café', 'Agua'], correctIndex: 0, skill: 'gist' }],
        },
        {
          id: 'prac-1',
          voiceId: 'v1',
          lines: [{ speaker: 'clerk', text: 'Mi vola pana.', translationEs: 'Quiero pan.' }],
          questions: [{ id: 'q2', promptEs: '¿Qué pide?', options: ['Pan', 'Café'], correctIndex: 0, skill: 'gist' }],
        },
        {
          id: 'd7-1',
          voiceId: 'v2',
          lines: [{ speaker: 'clerk', text: 'Salo! Kafe.', translationEs: '¡Hola! Café.' }],
          questions: [{ id: 'q3', promptEs: '¿Qué dice?', options: ['Café', 'Pan'], correctIndex: 0, skill: 'gist' }],
        },
        {
          id: 'd14-1',
          voiceId: 'v2',
          lines: [{ speaker: 'clerk', text: 'Salo! Pana.', translationEs: '¡Hola! Pan.' }],
          questions: [{ id: 'q4', promptEs: '¿Qué dice?', options: ['Pan', 'Café'], correctIndex: 0, skill: 'gist' }],
        },
      ],
      schedule: { baseline: ['base-1'], practice: ['prac-1'], day7: ['d7-1'], day14: ['d14-1'] },
    },
  ],
  milestones: [
    { id: 'sol-a1', label: 'Solari A1', cefr: 'A1', targetKnownNodes: 5, descriptionEs: 'Nivel inicial en Solari.' },
  ],
  normalizeAnswer: (input) => input.trim().toLowerCase(),
  checkTypedAnswer: (input, expected) => {
    const ok = input.trim().toLowerCase() === expected.trim().toLowerCase();
    return { isExact: ok, isAccepted: ok, usedFallbackDigraph: false, distance: ok ? 0 : 1 };
  },
  explainOrthography: () => [],
  tokenizeSentence: tokenize,
  tokenizeImportedText: (title, rawText) => {
    const sentences = rawText
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text, idx) => ({
        id: `sol-imp-s${idx + 1}`,
        idx,
        text: `${text}.`,
        translationEs: '',
        tokens: tokenize(`${text}.`).map((t) =>
          !t.isPunctuation && !t.nodeId ? { ...t, nodeId: `sol:raw:${t.surface.toLowerCase()}` } : t
        ),
      }));
    return {
      id: 'sol-imp-1',
      languageId: 'sol-XX',
      sourceType: 'imported_article',
      title,
      subtitleEs: 'Texto importado Solari',
      levelBand: 'A1',
      estimatedMinutes: 2,
      sentences,
    };
  },
  reviewWriting: (response) => {
    const trimmed = response.trim();
    if (/^vola mi\b/i.test(trimmed)) {
      const corrected = trimmed.replace(/^vola mi/i, 'Mi vola');
      return {
        correctedText: corrected,
        issues: [{ kind: 'word_order', original: 'vola mi', correction: 'Mi vola', noteEs: 'En Solari el sujeto va antes del verbo.' }],
        grammarNoteIds: [],
        tips: [],
      };
    }
    return { correctedText: trimmed, issues: [], grammarNoteIds: [], tips: [] };
  },
};
