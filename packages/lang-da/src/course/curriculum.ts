import type { CourseModule } from '@lenguage/core';
import { DANISH_A0_NODES } from '../seed/a0-pack.ts';
import { danishA0AudioUrl, danishNodeAudio } from '../seed/audio.ts';

const clip = (id: string) => danishA0AudioUrl(id);
const courseClip = (slug: string) => danishA0AudioUrl(`course-${slug}`);

function term(target: string, translationEs: string, audioUrl?: string) {
  const slug = target.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/-$/, '');
  return { target, translationEs, audioUrl: audioUrl ?? courseClip(`term-${slug}`) };
}

const nodeAudioByWord = new Map(DANISH_A0_NODES.map((node) => {
  const { text, url } = danishNodeAudio(node);
  return [text.toLowerCase(), url] as const;
}));

function spokenToken(token: string): string {
  return token.trim().replace(/\p{P}+$/u, '');
}

export function danishCourseTokenAudioUrl(token: string): string {
  const word = spokenToken(token).toLowerCase();
  return nodeAudioByWord.get(word) ?? courseClip(`word-${word}`);
}

/**
 * Guided Danish curriculum («Libro de texto vivo»):
 * - Module 0 (recommended first): sound-to-spelling foundations before facing dialogues
 * - Module 1: A0 -> A1 first contact in Copenhagen (4 progressive units with spiral recycling)
 * - Module 2: Moving around & daily life (connects existing dialogues into the same guided flow)
 */
export const DANISH_COURSE_MODULES: CourseModule[] = [
  // ==========================================================================
  // MODULE 0 · EL CÓDIGO DEL DANÉS (Bases fonéticas y de lectura)
  // ==========================================================================
  {
    id: 'da-mod-0',
    order: 0,
    code: 'M0',
    titleEs: 'El código del danés',
    subtitleEs: 'Sienta las bases del sonido y la lectura antes de lanzarte a diálogos completos.',
    cefrBand: 'A0',
    recommendedFirst: true,
    units: [
      {
        id: 'da-u0-1-vowels',
        moduleId: 'da-mod-0',
        order: 1,
        code: '0.1',
        titleEs: 'Las 3 letras nuevas y la «y» danesa',
        subtitleEs: 'æ, ø, å y la vocal frontal redondeada «y»',
        objectiveEs: 'Reconocer de oído y por escrito las cuatro vocales que no existen en español.',
        cefrBand: 'A0',
        kind: 'foundations',
        estimatedMinutes: 6,
        contrastIds: ['da-contrast-i-y', 'da-contrast-e-ae', 'da-contrast-o-oe'],
        keyNodeIds: ['da:maelk', 'da:koe', 'da:gaa', 'da:by', 'da:ny'],
        theoryCards: [
          {
            id: 'u0-1-c1',
            badgeEs: 'Alfabeto danés',
            titleEs: 'Tres letras extra al final del abecedario: æ, ø, å',
            bodyEs:
              'El danés tiene 29 letras: las 26 del inglés más æ, ø y å. No son adornos ni acentos: cambian por completo el significado de una palabra (como «koen», la vaca, frente a «køen», la cola).',
            pointsEs: [
              { label: 'æ [ɛ]', detailEs: 'Como una «e» muy abierta, bajando la mandíbula (parecida a la «a» de cat).' },
              { label: 'ø [ø / œ]', detailEs: 'Di una «e» española y redondea los labios hacia delante sin mover la lengua atrás.' },
              { label: 'å [ɔ]', detailEs: 'Como una «o» abierta y redonda (antes se escribía «aa», como en Aarhus).' },
            ],
            examples: [
              {
                target: 'mælk',
                highlight: 'æ',
                translationEs: 'leche',
                ipa: '[ˈmɛlˀɡ]',
                audioUrl: clip('da-maelk'),
              },
              {
                target: 'kø',
                highlight: 'ø',
                translationEs: 'cola / fila',
                ipa: '[ˈkʰøˀ]',
                audioUrl: clip('da-koe'),
              },
              {
                target: 'går',
                highlight: 'å',
                translationEs: 'va / camina',
                ipa: '[ˈɡɔˀɐ̯]',
                audioUrl: courseClip('u01-gaar'),
              },
            ],
            tipEs: 'Si escribes con teclado español, la app también acepta «ae», «oe» y «aa» (aunque conviene usar los botones æ ø å).',
          },
          {
            id: 'u0-1-c2',
            badgeEs: 'Ojo con la y',
            titleEs: 'La «y» danesa es una vocal, nunca una «i» normal',
            bodyEs:
              'En danés, «y» no suena como «ye» ni como «i». Se articula poniendo la lengua exactamente en posición de «i» española y redondeando los labios como para silbar (como la «u» francesa o la «ü» alemana).',
            examples: [
              {
                target: 'by',
                highlight: 'y',
                translationEs: 'ciudad',
                ipa: '[ˈbyˀ]',
                audioUrl: clip('da-by'),
              },
              {
                target: 'ny',
                highlight: 'y',
                translationEs: 'nuevo / nueva',
                ipa: '[ˈnyˀ]',
                audioUrl: clip('da-ny'),
              },
              {
                target: 'cykel',
                highlight: 'y',
                translationEs: 'bicicleta',
                ipa: '[ˈsyɡəl]',
                audioUrl: clip('da-cykel'),
              },
            ],
          },
        ],
        practiceItems: [
          {
            id: 'u0-1-p1',
            kind: 'listen_choose',
            promptEs: 'Escucha y elige qué palabra oyes:',
            audioText: 'mælk',
            audioUrl: clip('da-maelk'),
            cueEs: 'Fíjate en la vocal abierta «æ».',
            options: [
              { label: 'mælk', sublabelEs: 'leche' },
              { label: 'kø', sublabelEs: 'cola' },
              { label: 'by', sublabelEs: 'ciudad' },
            ],
            correctIndex: 0,
            explanationEs: '«mælk» lleva «æ» abierta [ɛ] y significa «leche».',
          },
          {
            id: 'u0-1-p2',
            kind: 'listen_choose',
            promptEs: 'Escucha y distingue la vocal redondeada:',
            audioText: 'kø',
            audioUrl: clip('da-koe'),
            options: [
              { label: 'kø', sublabelEs: 'cola / fila' },
              { label: 'to', sublabelEs: 'dos' },
              { label: 'ny', sublabelEs: 'nuevo' },
            ],
            correctIndex: 0,
            explanationEs: '«kø» lleva «ø» (lengua de «e», labios redondeados).',
          },
          {
            id: 'u0-1-p3',
            kind: 'listen_choose',
            promptEs: 'Escucha la «y» danesa y elige la palabra:',
            audioText: 'by',
            audioUrl: clip('da-by'),
            options: [
              { label: 'bo', sublabelEs: 'vivir' },
              { label: 'by', sublabelEs: 'ciudad' },
              { label: 'brød', sublabelEs: 'pan' },
            ],
            correctIndex: 1,
            explanationEs: '«by» [ˈbyˀ] significa «ciudad»: lengua de «i» con labios redondeados.',
          },
          {
            id: 'u0-1-p4',
            kind: 'listen_choose',
            promptEs: '¿Qué palabra contiene el sonido «å» [ɔ]?',
            audioText: 'går',
            audioUrl: courseClip('u01-gaar'),
            options: [
              { label: 'går', sublabelEs: 'va / camina' },
              { label: 'gerne', sublabelEs: 'con gusto' },
              { label: 'god', sublabelEs: 'bueno' },
            ],
            correctIndex: 0,
            explanationEs: '«går» suena con «å» abierta [ɔ]: «at gå → går» (ir a pie).',
          },
        ],
      },
      {
        id: 'da-u0-2-silent',
        moduleId: 'da-mod-0',
        order: 2,
        code: '0.2',
        titleEs: 'Por qué no suena como se escribe',
        subtitleEs: 'Letras mudas frecuentes y la «d» blanda (blødt d)',
        objectiveEs: 'Dejar de leer el danés «a la española» dominando las 4 reglas que desbloquean la mayoría de palabras.',
        cefrBand: 'A0',
        kind: 'foundations',
        estimatedMinutes: 7,
        contrastIds: ['da-contrast-blodt-d'],
        keyNodeIds: ['da:hvad', 'da:hvor', 'da:og', 'da:mad', 'da:broed', 'da:land'],
        theoryCards: [
          {
            id: 'u0-2-c1',
            badgeEs: 'Reglas de lectura',
            titleEs: 'Tres letras que suelen callarse: h, d y g',
            bodyEs:
              'La ortografía danesa conserva letras históricas que hoy no se pronuncian. Conocer estos tres patrones te evita confundirte en casi cada frase:',
            pointsEs: [
              { label: 'h muda ante v / j', detailEs: '«hvad» (qué), «hvor» (dónde), «hvem» (quién) y «hjørne» (esquina) se pronuncian sin h.' },
              { label: 'd muda en nd / ld / dt', detailEs: '«land» [lanˀ], «hund» [hunˀ], «undskyld» y «lidt» [led] no pronuncian esa d.' },
              { label: 'g muda o vocalizada', detailEs: '«og» (y) suena [ʌ]; «dag» (día) suena [dæˀ]; «bager» suaviza la g casi como «y».' },
            ],
            examples: [
              {
                target: 'hvad',
                highlight: 'h',
                translationEs: 'qué',
                ipa: '[væð̠˕ˠ]',
                noteEs: 'la «h» no suena',
                audioUrl: clip('da-hvad'),
              },
              {
                target: 'og',
                highlight: 'g',
                translationEs: 'y',
                ipa: '[ʌ]',
                noteEs: 'suena casi «o» corta',
                audioUrl: clip('da-og'),
              },
              {
                target: 'land',
                highlight: 'd',
                translationEs: 'país',
                ipa: '[lanˀ]',
                noteEs: '«nd» suena solo «n»',
                audioUrl: clip('da-land'),
              },
            ],
          },
          {
            id: 'u0-2-c2',
            badgeEs: 'Sonido emblemático',
            titleEs: 'La «d» blanda (blødt d): el sonido más famoso del danés',
            bodyEs:
              'Cuando la «d» va después de una vocal o entre vocales (como en «mad», «brød» o «hedder»), NO suena como la «d» dura española ni como «nada». Es una aproximante muy suave que a oído hispano recuerda al principio a una «l» oscura.',
            examples: [
              {
                target: 'mad',
                highlight: 'd',
                translationEs: 'comida',
                ipa: '[ˈmæð̠˕ˠ]',
                audioUrl: clip('da-mad'),
              },
              {
                target: 'brød',
                highlight: 'd',
                translationEs: 'pan',
                ipa: '[ˈbʁœð̠˕ˠˀ]',
                audioUrl: clip('da-broed'),
              },
              {
                target: 'hedder',
                highlight: 'dd',
                translationEs: 'se llama',
                ipa: '[ˈheð̠˕ˠɐ]',
                audioUrl: courseClip('u02-hedder'),
              },
            ],
            tipEs: 'Truco físico: apoya la punta de la lengua quieta detrás de los dientes INFERIORES y deja salir aire suavemente.',
          },
        ],
        practiceItems: [
          {
            id: 'u0-2-p1',
            kind: 'listen_choose',
            promptEs: 'Escucha esta palabra tan común (la «g» es muda):',
            audioText: 'og',
            audioUrl: clip('da-og'),
            options: [
              { label: 'og', sublabelEs: 'y' },
              { label: 'i', sublabelEs: 'en' },
              { label: 'er', sublabelEs: 'es / está' },
            ],
            correctIndex: 0,
            explanationEs: '«og» (y) se pronuncia [ʌ], sin sonar la «g».',
          },
          {
            id: 'u0-2-p2',
            kind: 'listen_choose',
            promptEs: 'Escucha la «h» muda ante «v»:',
            audioText: 'hvor',
            audioUrl: clip('da-hvor'),
            options: [
              { label: 'her', sublabelEs: 'aquí' },
              { label: 'hvor', sublabelEs: 'dónde' },
              { label: 'han', sublabelEs: 'él' },
            ],
            correctIndex: 1,
            explanationEs: 'En «hvor» [vɒː] la «h» es completamente muda.',
          },
          {
            id: 'u0-2-p3',
            kind: 'listen_choose',
            promptEs: 'Escucha el blødt d al final de la palabra:',
            audioText: 'mad',
            audioUrl: clip('da-mad'),
            options: [
              { label: 'mand', sublabelEs: 'hombre (d muda en nd)' },
              { label: 'mad', sublabelEs: 'comida (blødt d)' },
              { label: 'men', sublabelEs: 'pero' },
            ],
            correctIndex: 1,
            explanationEs: '«mad» lleva blødt d tras vocal; en «mand», la d en «nd» es muda.',
          },
          {
            id: 'u0-2-p4',
            kind: 'listen_choose',
            promptEs: 'Escucha e identifica la palabra con «d» muda en «dt»:',
            audioText: 'lidt',
            audioUrl: clip('da-lidt'),
            options: [
              { label: 'lidt', sublabelEs: 'un poco' },
              { label: 'land', sublabelEs: 'país' },
              { label: 'dag', sublabelEs: 'día' },
            ],
            correctIndex: 0,
            explanationEs: '«lidt» suena [led]: la «d» delante de «t» no se pronuncia.',
          },
        ],
      },
      {
        id: 'da-u0-3-rhythm',
        moduleId: 'da-mod-0',
        order: 3,
        code: '0.3',
        titleEs: 'Reducciones reales y qué es el stød',
        subtitleEs: 'Por qué las palabras cortas suenan distinto en frase y cómo reconocer el stød',
        objectiveEs: 'Reconocer las reducciones más frecuentes del danés hablado y entender el stød sin agobios.',
        cefrBand: 'A0',
        kind: 'foundations',
        estimatedMinutes: 6,
        contrastIds: ['da-contrast-stod'],
        keyNodeIds: ['da:jeg', 'da:det', 'da:til', 'da:hun', 'da:hund'],
        theoryCards: [
          {
            id: 'u0-3-c1',
            badgeEs: 'Habla cotidiana',
            titleEs: 'Palabras pequeñas que el danés recorta al hablar',
            bodyEs:
              'En habla natural en Copenhague, las palabras muy frecuentes se acortan mucho. Escucharlas antes de leer diálogos evita la sensación de «esto no coincide con lo que está escrito».',
            examples: [
              {
                target: 'jeg',
                translationEs: 'yo',
                ipa: '[jɑ]',
                noteEs: 'suena casi «ya»',
                audioUrl: clip('da-jeg'),
              },
              {
                target: 'det',
                highlight: 't',
                translationEs: 'eso / ello',
                ipa: '[de]',
                noteEs: 'la «t» final no suena',
                audioUrl: clip('da-det'),
              },
              {
                target: 'til',
                highlight: 'l',
                translationEs: 'a / hacia',
                ipa: '[tˢe]',
                noteEs: 'en frase rápida casi «te»',
                audioUrl: clip('da-til'),
              },
            ],
          },
          {
            id: 'u0-3-c2',
            badgeEs: 'Conciencia fonética',
            titleEs: 'Qué es el stød [ˀ] (sin obsesionarse todavía)',
            bodyEs:
              'El stød es una breve tensión o micro-crujido en las cuerdas vocales al final de ciertas sílabas tónicas. Puede distinguir dos palabras idénticas, como «hun» (ella, sin stød) y «hund» (perro, con stød). En A0 basta con empezar a notarlo de oído; lo irás afinando poco a poco.',
            examples: [
              {
                target: 'hun',
                translationEs: 'ella (suave, sin stød)',
                ipa: '[hun]',
                noteEs: 'voz nativa · Malene Thyssen',
                audioUrl: '/audio/da/native/malene-thyssen-hun.mp3',
              },
              {
                target: 'hund',
                highlight: 'd',
                translationEs: 'perro (con stød en la n, d muda)',
                ipa: '[hunˀ]',
                noteEs: 'voz nativa · Malene Thyssen',
                audioUrl: '/audio/da/native/malene-thyssen-hund.mp3',
              },
            ],
            tipEs: 'Pulsa primero «hun» y justo después «hund» varias veces: nota el pequeño corte o crujido al final de «hund».',
          },
        ],
        practiceItems: [
          {
            id: 'u0-3-p1',
            kind: 'listen_choose',
            promptEs: 'Escucha esta palabra muy frecuente (recuerda cómo se recorta):',
            audioText: 'jeg',
            audioUrl: clip('da-jeg'),
            options: [
              { label: 'jeg', sublabelEs: 'yo [jɑ]' },
              { label: 'ja', sublabelEs: 'sí [jæ]' },
              { label: 'det', sublabelEs: 'eso [de]' },
            ],
            correctIndex: 0,
            explanationEs: '«jeg» (yo) suena [jɑ], casi como «ya».',
          },
          {
            id: 'u0-3-p2',
            kind: 'listen_choose',
            promptEs: 'Escucha el audio nativo: ¿oyes «hun» (sin stød) o «hund» (con stød)?',
            audioText: 'hund',
            audioUrl: '/audio/da/native/malene-thyssen-hund.mp3',
            cueEs: 'Busca el breve crujido/tensión al final de la «n».',
            options: [
              { label: 'hun', sublabelEs: 'ella (sin stød)' },
              { label: 'hund', sublabelEs: 'perro (con stød)' },
            ],
            correctIndex: 1,
            explanationEs: 'Era «hund» [hunˀ]: se nota una breve constricción (stød) al final de la «n».',
          },
          {
            id: 'u0-3-p3',
            kind: 'listen_choose',
            promptEs: 'Otra prueba con voz nativa: ¿cuál oyes ahora?',
            audioText: 'hun',
            audioUrl: '/audio/da/native/malene-thyssen-hun.mp3',
            options: [
              { label: 'hun', sublabelEs: 'ella (sin stød)' },
              { label: 'hund', sublabelEs: 'perro (con stød)' },
            ],
            correctIndex: 0,
            explanationEs: 'Era «hun» [hun]: suena continua y suave, sin quiebre laríngeo.',
          },
          {
            id: 'u0-3-p4',
            kind: 'listen_choose',
            promptEs: 'Escucha esta frase corta y reconoce la palabra inicial (t muda):',
            audioText: 'Det er godt!',
            audioUrl: courseClip('u03-det-er-godt'),
            options: [
              { label: 'Det er godt!', sublabelEs: '¡Está bien!' },
              { label: 'Jeg bor her.', sublabelEs: 'Vivo aquí.' },
              { label: 'Hvor er du?', sublabelEs: '¿Dónde estás?' },
            ],
            correctIndex: 0,
            explanationEs: '«Det er godt!» suena casi «de e go(d)t»: la «t» de «det» no se pronuncia.',
          },
        ],
      },
    ],
  },

  // ==========================================================================
  // MODULE 1 · PRIMER CONTACTO EN COPENHAGUE (A0 -> A1)
  // ==========================================================================
  {
    id: 'da-mod-1',
    order: 1,
    code: 'M1',
    titleEs: 'Primer contacto en Copenhague',
    subtitleEs: 'Presentarte, preguntar, negar y pedir en cafés o panaderías entendiendo cada regla antes de usarla.',
    cefrBand: 'A0',
    units: [
      {
        id: 'da-u1-1-presentarse',
        moduleId: 'da-mod-1',
        order: 1,
        code: '1.1',
        vocabularyExtras: [
          term('kommer fra', 'vengo de / viene de'),
          term('bor i', 'vivo en / vive en'),
          term('lidt dansk', 'un poco de danés'),
          term('København', 'Copenhague'),
          term('Spanien', 'España', danishCourseTokenAudioUrl('Spanien')),
        ],
        titleEs: 'Presentarte y el presente en «-r»',
        subtitleEs: 'Pronombres básicos y la mejor noticia de la gramática danesa',
        objectiveEs: 'Decir cómo te llamas, de dónde vienes, dónde vives y qué estás aprendiendo.',
        cefrBand: 'A0',
        kind: 'lesson',
        estimatedMinutes: 12,
        grammarNoteIds: ['da-gram-present'],
        keyNodeIds: ['da:hej', 'da:jeg', 'da:du', 'da:vaere', 'da:hedde', 'da:komme', 'da:bo', 'da:laere', 'da:dansk', 'da:lidt'],
        theoryCards: [
          {
            id: 'u1-1-c1',
            badgeEs: 'Gramática clave',
            titleEs: 'El presente NO cambia por persona: casi todo acaba en -r',
            bodyEs:
              'A diferencia del español (vivo, vives, vive, vivimos…), en danés el verbo usa exactamente la MISMA forma para todas las personas. En casi todos los verbos basta añadir «-r» al infinitivo (y el verbo «at være» es «er»).',
            pointsEs: [
              { label: 'at hedde → hedder', detailEs: 'llamarse (jeg hedder, du hedder, han hedder…)' },
              { label: 'at bo → bor', detailEs: 'vivir / residir (jeg bor, vi bor…)' },
              { label: 'at komme → kommer', detailEs: 'venir (jeg kommer fra Spanien)' },
              { label: 'at være → er', detailEs: 'ser / estar (irregular, pero también invariable)' },
            ],
            examples: [
              {
                target: 'Jeg hedder Mikkel.',
                highlight: 'hedder',
                translationEs: 'Me llamo Mikkel.',
                audioUrl: courseClip('u11-jeg-hedder-mikkel'),
              },
              {
                target: 'Jeg bor i København.',
                highlight: 'bor',
                translationEs: 'Vivo en Copenhague.',
                audioUrl: courseClip('u11-jeg-bor-i-kbh'),
              },
              {
                target: 'Vi bor i København.',
                highlight: 'bor',
                translationEs: 'Vivimos en Copenhague.',
                noteEs: 'el verbo «bor» NO cambia con «vi»',
                audioUrl: courseClip('u11-vi-bor-i-kbh'),
              },
            ],
          },
          {
            id: 'u1-1-c2',
            badgeEs: 'Estructura básica',
            titleEs: 'Siempre hace falta el pronombre sujeto',
            bodyEs:
              'Como el verbo no cambia, en danés no puedes omitir el sujeto («Bor i København» es incorrecto). Siempre va delante: jeg (yo), du (tú), han (él), hun (ella), vi (nosotros).',
            examples: [
              {
                target: 'Jeg kommer fra Spanien.',
                highlight: 'Jeg',
                translationEs: 'Vengo de España.',
                audioUrl: courseClip('u11-jeg-kommer-fra-spanien'),
              },
              {
                target: 'Jeg lærer lidt dansk.',
                highlight: 'lærer',
                translationEs: 'Estoy aprendiendo un poco de danés.',
                audioUrl: courseClip('u11-jeg-laerer-lidt-dansk'),
              },
            ],
          },
        ],
        practiceItems: [
          {
            id: 'u1-1-p1',
            kind: 'fill_choice',
            promptEs: 'Elige la forma de presente correcta (infinitivo: at bo):',
            before: 'Jeg ',
            after: ' i København.',
            translationEs: 'Vivo en Copenhague.',
            options: ['bo', 'bor', 'boer'],
            correctIndex: 1,
            audioText: 'Jeg bor i København.',
            audioUrl: courseClip('u11-jeg-bor-i-kbh'),
            explanationEs: '«at bo» añade «-r» en presente: «bor», igual para todas las personas.',
          },
          {
            id: 'u1-1-p2',
            kind: 'fill_choice',
            promptEs: 'Completa con el presente de «at hedde» (llamarse):',
            before: 'Hej! Jeg ',
            after: ' Antonio.',
            translationEs: '¡Hola! Me llamo Antonio.',
            options: ['hedde', 'hedder', 'er'],
            correctIndex: 1,
            audioText: 'Hej! Jeg hedder Antonio.',
            audioUrl: courseClip('u11-hej-jeg-hedder-antonio'),
            explanationEs: 'Infinitivo «at hedde» → presente «hedder» (con blødt d en «dd»).',
          },
          {
            id: 'u1-1-p3',
            kind: 'build_sentence',
            promptEs: 'Ordena las piezas para decir «Vengo de España»:',
            translationEs: 'Vengo de España.',
            tokens: ['Jeg', 'kommer', 'fra', 'Spanien'],
            audioText: 'Jeg kommer fra Spanien.',
            audioUrl: courseClip('u11-jeg-kommer-fra-spanien'),
            explanationEs: 'Orden normal: Sujeto (Jeg) + Verbo en -r (kommer) + Complemento (fra Spanien).',
          },
          {
            id: 'u1-1-p4',
            kind: 'build_sentence',
            promptEs: 'Construye: «Estoy aprendiendo un poco de danés»:',
            translationEs: 'Estoy aprendiendo un poco de danés.',
            tokens: ['Jeg', 'lærer', 'lidt', 'dansk'],
            audioText: 'Jeg lærer lidt dansk.',
            audioUrl: courseClip('u11-jeg-laerer-lidt-dansk'),
            explanationEs: 'El danés usa el mismo presente («lærer») para «aprendo» y «estoy aprendiendo».',
          },
          {
            id: 'u1-1-p5',
            kind: 'listen_choose',
            promptEs: 'Escucha y elige qué acaba de decir:',
            audioText: 'Vi bor i København.',
            audioUrl: courseClip('u11-vi-bor-i-kbh'),
            options: [
              { label: 'Vi bor i København.', sublabelEs: 'Vivimos en Copenhague.' },
              { label: 'Jeg kommer fra Spanien.', sublabelEs: 'Vengo de España.' },
              { label: 'Jeg lærer lidt dansk.', sublabelEs: 'Aprendo un poco de danés.' },
            ],
            correctIndex: 0,
            explanationEs: '«Vi bor i København»: mismo verbo «bor» aunque el sujeto sea «vi» (nosotros).',
          },
        ],
        dialogueContentId: 'da-seed-01-hej',
        production: {
          promptEs: 'Preséntate en 2 frases en danés: di cómo te llamas y dónde vives (o de dónde vienes).',
          placeholderEs: 'Ej. Hej! Jeg hedder… Jeg bor i København.',
          starterFrames: [
            'Hej! Jeg hedder ___.',
            'Jeg kommer fra ___, men jeg bor i København nu.',
            'Jeg lærer lidt dansk.',
          ],
          wordBank: ['Hej!', 'Jeg', 'hedder', 'kommer fra', 'bor i', 'lærer', 'lidt dansk', 'København', 'Spanien'],
        },
      },
      {
        id: 'da-u1-2-preguntar-negar',
        moduleId: 'da-mod-1',
        order: 2,
        code: '1.2',
        vocabularyExtras: [
          term('kun lidt', 'solo un poco'),
          term('Nørrebro', 'barrio de Copenhague'),
        ],
        titleEs: 'Preguntar y negar con «ikke»',
        subtitleEs: 'Invertir verbo y sujeto en preguntas y colocar bien el «no»',
        objectiveEs: 'Hacer preguntas básicas (sí/no y con hvad/hvor/hvem) y decir qué no entiendes o no haces.',
        cefrBand: 'A0',
        kind: 'lesson',
        estimatedMinutes: 12,
        grammarNoteIds: ['da-gram-questions-neg'],
        keyNodeIds: ['da:undskyld', 'da:tale', 'da:forstaa', 'da:ikke', 'da:kun', 'da:hvem', 'da:han', 'da:hvor'],
        theoryCards: [
          {
            id: 'u1-2-c1',
            badgeEs: 'Orden de preguntas',
            titleEs: 'En preguntas, el verbo salta DELANTE del sujeto',
            bodyEs:
              'No basta con subir la entonación como en español: el orden cambia. Hay dos tipos de pregunta muy regulares:',
            pointsEs: [
              { label: 'Pregunta de sí / no', detailEs: 'Empieza directamente por el verbo: «Taler du dansk?» (lit. ¿Hablas tú danés?).' },
              { label: 'Con hv- (hvad, hvor, hvem)', detailEs: 'Interrogativo + Verbo + Sujeto: «Hvor bor du?» (lit. ¿Dónde vives tú?).' },
            ],
            examples: [
              {
                target: 'Taler du dansk?',
                highlight: 'Taler du',
                translationEs: '¿Hablas danés?',
                audioUrl: courseClip('u12-taler-du-dansk'),
              },
              {
                target: 'Hvor bor du nu?',
                highlight: 'bor du',
                translationEs: '¿Dónde vives ahora?',
                audioUrl: clip('da-seed-01b-sporg-s3'),
              },
              {
                target: 'Hvem er han?',
                highlight: 'er han',
                translationEs: '¿Quién es él?',
                audioUrl: clip('da-seed-01b-sporg-s5'),
              },
            ],
          },
          {
            id: 'u1-2-c2',
            badgeEs: 'Negación',
            titleEs: '«ikke» va siempre DESPUÉS del verbo conjugado',
            bodyEs:
              'En español decimos «no entiendo». En danés se dice al revés: Sujeto + Verbo + «ikke» («Jeg forstår ikke»). Recuerda que «ikke» suena casi con una «e» cerrada: [ˈeɡ̊ə].',
            examples: [
              {
                target: 'Jeg forstår ikke.',
                highlight: 'forstår ikke',
                translationEs: 'No entiendo.',
                audioUrl: courseClip('u12-jeg-forstaar-ikke'),
              },
              {
                target: 'Jeg bor ikke i Nørrebro.',
                highlight: 'bor ikke',
                translationEs: 'No vivo en Nørrebro.',
                audioUrl: courseClip('u12-jeg-bor-ikke-norrebro'),
              },
            ],
            tipEs: 'Para responder simplemente «No», se usa «Nej». «ikke» solo niega el verbo dentro de la frase.',
          },
        ],
        practiceItems: [
          {
            id: 'u1-2-p1',
            kind: 'build_sentence',
            promptEs: 'Forma la pregunta de sí/no: «¿Hablas danés?»',
            translationEs: '¿Hablas danés?',
            tokens: ['Taler', 'du', 'dansk?'],
            audioText: 'Taler du dansk?',
            audioUrl: courseClip('u12-taler-du-dansk'),
            explanationEs: 'Las preguntas de sí/no empiezan directamente por el verbo: «Taler du dansk?».',
          },
          {
            id: 'u1-2-p2',
            kind: 'build_sentence',
            promptEs: 'Ordena la pregunta con «Hvor» (¿Dónde vives ahora?):',
            translationEs: '¿Dónde vives ahora?',
            anchorPrefix: ['Hvor'],
            tokens: ['bor', 'du', 'nu?'],
            audioText: 'Hvor bor du nu?',
            audioUrl: clip('da-seed-01b-sporg-s3'),
            explanationEs: 'Tras «Hvor», el verbo conjugado va en 2.ª posición y el sujeto detrás: «Hvor bor du nu?».',
          },
          {
            id: 'u1-2-p3',
            kind: 'build_sentence',
            promptEs: 'Coloca «ikke» en su sitio: «No entiendo».',
            translationEs: 'No entiendo.',
            tokens: ['Jeg', 'forstår', 'ikke'],
            audioText: 'Jeg forstår ikke.',
            audioUrl: courseClip('u12-jeg-forstaar-ikke'),
            explanationEs: '«ikke» va detrás del verbo: «Jeg forstår ikke» (nunca «Jeg ikke forstår»).',
          },
          {
            id: 'u1-2-p4',
            kind: 'fill_choice',
            promptEs: 'Elige el interrogativo adecuado para «¿Quién es él?»:',
            before: '',
            after: ' er han?',
            translationEs: '¿Quién es él?',
            options: ['Hvad', 'Hvor', 'Hvem'],
            correctIndex: 2,
            audioText: 'Hvem er han?',
            audioUrl: clip('da-seed-01b-sporg-s5'),
            explanationEs: '«Hvem» = quién, «Hvor» = dónde, «Hvad» = qué (en las tres la «h» es muda).',
          },
          {
            id: 'u1-2-p5',
            kind: 'fill_choice',
            promptEs: 'Completa la negación correcta:',
            before: 'Jeg ',
            after: ' i Nørrebro.',
            translationEs: 'No vivo en Nørrebro.',
            options: ['ikke bor', 'bor ikke', 'nej bor'],
            correctIndex: 1,
            audioText: 'Jeg bor ikke i Nørrebro.',
            audioUrl: courseClip('u12-jeg-bor-ikke-norrebro'),
            explanationEs: 'Verbo primero, «ikke» detrás: «Jeg bor ikke…».',
          },
        ],
        dialogueContentId: 'da-seed-01b-sporg',
        production: {
          promptEs: 'Escribe una pregunta en danés (sí/no o con Hvor/Hvem) y una frase negativa con «ikke».',
          placeholderEs: 'Ej. Taler du dansk? Jeg forstår ikke.',
          starterFrames: [
            'Undskyld, taler du ___?',
            'Hvor bor ___?',
            'Jeg forstår ikke ___.',
            'Jeg bor ikke i ___.',
          ],
          wordBank: ['Undskyld,', 'Taler', 'Forstår', 'Hvor', 'Hvem', 'du', 'jeg', 'bor', 'ikke', 'kun lidt', 'dansk'],
        },
      },
      {
        id: 'da-u1-3-pedir-generos',
        moduleId: 'da-mod-1',
        order: 3,
        code: '1.3',
        vocabularyExtras: [
          term('med mælk', 'con leche'),
          term('et stykke brød', 'un trozo de pan'),
          term('Hvad koster det?', '¿Cuánto cuesta?'),
        ],
        titleEs: 'Pedir en un café y los géneros «en / et»',
        subtitleEs: 'Fórmula educada con modales y cómo distinguir en/et desde el primer día',
        objectiveEs: 'Pedir comida o bebida con educación, usar modales (vil / kan) y preguntar precios.',
        cefrBand: 'A0',
        kind: 'lesson',
        estimatedMinutes: 13,
        grammarNoteIds: ['da-gram-gender-def', 'da-gram-modals'],
        keyNodeIds: [
          'da:en',
          'da:et',
          'da:mwe:jeg_vil_gerne_have',
          'da:kaffe',
          'da:maelk',
          'da:te',
          'da:vand',
          'da:koste',
          'da:krone',
          'da:kunne',
        ],
        theoryCards: [
          {
            id: 'u1-3-c1',
            badgeEs: 'Género gramatical',
            titleEs: 'Dos géneros: «en» (~75 %) y «et» (~25 %)',
            bodyEs:
              'El danés no divide en masculino y femenino, sino en común («en», la mayoría) y neutro («et»). No hay una regla fija por terminación: el truco es aprender siempre cada sustantivo junto a su artículo.',
            examples: [
              {
                target: 'en kaffe · en te · en mælk',
                highlight: 'en',
                translationEs: 'un café · un té · una leche (común)',
                audioUrl: courseClip('u13-en-kaffe-en-te'),
              },
              {
                target: 'et brød · et vand · et stykke',
                highlight: 'et',
                translationEs: 'un pan · un agua · un trozo (neutro)',
                audioUrl: courseClip('u13-et-broed-et-vand'),
              },
            ],
            tipEs: 'Si dudas en la calle, apuesta por «en»: acertarás unas 3 de cada 4 veces.',
          },
          {
            id: 'u1-3-c2',
            badgeEs: 'Supervivencia diaria',
            titleEs: 'Modales (vil, kan) + infinitivo SIN «at»',
            bodyEs:
              'Los verbos modales («vil» querer, «kan» poder) son irregulares (no llevan -r) y se combinan directamente con el infinitivo sin «at». La fórmula más útil de Dinamarca para pedir es «Jeg vil gerne have…».',
            examples: [
              {
                target: 'Jeg vil gerne have en kaffe med mælk.',
                highlight: 'vil gerne have',
                translationEs: 'Querría un café con leche.',
                audioUrl: courseClip('u13-jeg-vil-gerne-have-kaffe'),
              },
              {
                target: 'Kan jeg betale med kort?',
                highlight: 'Kan jeg betale',
                translationEs: '¿Puedo pagar con tarjeta?',
                noteEs: '«betale» va en infinitivo (sin -r) porque «kan» ya está conjugado',
                audioUrl: courseClip('u13-kan-jeg-betale-med-kort'),
              },
              {
                target: 'Hvad koster det?',
                highlight: 'Hvad koster',
                translationEs: '¿Cuánto cuesta?',
                audioUrl: clip('da-seed-03-cafe-s4'),
              },
            ],
          },
        ],
        practiceItems: [
          {
            id: 'u1-3-p1',
            kind: 'fill_choice',
            promptEs: 'Elige el artículo correcto para «kaffe» (género común):',
            before: 'Jeg vil gerne have ',
            after: ' kaffe med mælk.',
            translationEs: 'Querría un café con leche.',
            options: ['en', 'et'],
            correctIndex: 0,
            audioText: 'Jeg vil gerne have en kaffe med mælk.',
            audioUrl: courseClip('u13-jeg-vil-gerne-have-kaffe'),
            explanationEs: '«en kaffe» es género común (en).',
          },
          {
            id: 'u1-3-p2',
            kind: 'fill_choice',
            promptEs: 'Elige el artículo correcto para «stykke brød» (et stykke = género neutro):',
            before: 'Ja tak, ',
            after: ' stykke brød.',
            translationEs: 'Sí por favor, un trozo de pan.',
            options: ['en', 'et'],
            correctIndex: 1,
            audioText: 'Ja tak, et stykke brød.',
            audioUrl: clip('da-seed-03-cafe-s3'),
            explanationEs: '«et stykke» y «et brød» son neutros (et).',
          },
          {
            id: 'u1-3-p3',
            kind: 'fill_choice',
            promptEs: 'Tras el modal «Kan», el segundo verbo va en infinitivo (sin -r):',
            before: 'Kan jeg ',
            after: ' med kort?',
            translationEs: '¿Puedo pagar con tarjeta?',
            options: ['betaler', 'betale', 'at betale'],
            correctIndex: 1,
            audioText: 'Kan jeg betale med kort?',
            audioUrl: courseClip('u13-kan-jeg-betale-med-kort'),
            explanationEs: 'Modal («Kan») + infinitivo sin «at» ni «-r» («betale»).',
          },
          {
            id: 'u1-3-p4',
            kind: 'build_sentence',
            promptEs: 'Construye la petición: «Querría un té, por favor».',
            translationEs: 'Querría un té, por favor.',
            tokens: ['Jeg', 'vil', 'gerne', 'have', 'en', 'te,', 'tak'],
            audioText: 'Jeg vil gerne have en te, tak.',
            audioUrl: courseClip('u13-jeg-vil-gerne-have-te'),
            explanationEs: '«Jeg vil gerne have… + tak» es la fórmula natural y educada en cualquier cafetería.',
          },
          {
            id: 'u1-3-p5',
            kind: 'build_sentence',
            promptEs: 'Pregunta el precio: «¿Cuánto cuesta?»',
            translationEs: '¿Cuánto cuesta?',
            tokens: ['Hvad', 'koster', 'det?'],
            audioText: 'Hvad koster det?',
            audioUrl: clip('da-seed-03-cafe-s4'),
            explanationEs: 'Interrogativo (Hvad) + verbo (koster) + sujeto (det).',
          },
        ],
        dialogueContentId: 'da-seed-03-cafe',
        production: {
          promptEs: 'Pide algo en una cafetería usando «Jeg vil gerne have…» y pregunta cuánto cuesta o si puedes pagar con tarjeta.',
          placeholderEs: 'Ej. Hej! Jeg vil gerne have en kaffe med mælk. Hvad koster det?',
          starterFrames: [
            'Hej! Jeg vil gerne have ___, tak.',
            'Hvad koster det?',
            'Kan jeg betale med kort?',
          ],
          wordBank: ['Hej!', 'Jeg vil gerne have', 'en kaffe', 'en te', 'et vand', 'med mælk', 'et stykke brød', 'Hvad koster det?', 'tak'],
        },
      },
      {
        id: 'da-u1-4-panaderia-definido',
        moduleId: 'da-mod-1',
        order: 4,
        code: '1.4',
        vocabularyExtras: [
          term('to rundstykker', 'dos panecillos'),
          term('Ellers tak.', 'Nada más, gracias.'),
          term('Kan jeg betale med kort?', '¿Puedo pagar con tarjeta?', courseClip('u13-kan-jeg-betale-med-kort')),
        ],
        titleEs: 'En la panadería: «el / la» va pegado al final',
        subtitleEs: 'Artículo definido (-en / -et), compuestos y precios reales',
        objectiveEs: 'Entender y formar sustantivos definidos (-en/-et), leer compuestos daneses y desenvolverte en una tienda.',
        cefrBand: 'A0',
        kind: 'lesson',
        estimatedMinutes: 13,
        grammarNoteIds: ['da-gram-gender-def', 'da-gram-compounds'],
        keyNodeIds: [
          'da:bager',
          'da:koe',
          'da:mwe:hvad_skulle_det_vaere',
          'da:rugbroed',
          'da:rundstykke',
          'da:betale',
          'da:kort',
          'da:loerdag',
        ],
        theoryCards: [
          {
            id: 'u1-4-c1',
            badgeEs: 'Artículo definido',
            titleEs: 'Para decir «el / la», el artículo se pega al FINAL',
            bodyEs:
              'En danés no se pone una palabra delante para decir «la cola» o «el pan». Simplemente coges «en» o «et» y lo pegas detrás del sustantivo (si ya acaba en «-e», solo añades «-n» o «-t»).',
            pointsEs: [
              { label: 'en kø → køen', detailEs: 'una cola → la cola' },
              { label: 'en bager → bageren', detailEs: 'un panadero → el panadero / la panadería' },
              { label: 'et hjørne → hjørnet', detailEs: 'una esquina → la esquina (acaba en -e, solo +t)' },
              { label: 'et kort → kortet', detailEs: 'una tarjeta → la tarjeta' },
            ],
            examples: [
              {
                target: 'Der er mange mennesker i køen.',
                highlight: 'køen',
                translationEs: 'Hay mucha gente en la cola.',
                audioUrl: clip('da-seed-02-bageren-s3'),
              },
              {
                target: 'Mikkel går til bageren på hjørnet.',
                highlight: 'bageren',
                translationEs: 'Mikkel va a la panadería de la esquina.',
                audioUrl: clip('da-seed-02-bageren-s2'),
              },
            ],
          },
          {
            id: 'u1-4-c2',
            badgeEs: 'Vocabulario inteligente',
            titleEs: 'Palabras compuestas: léelas de atrás hacia delante',
            bodyEs:
              'El danés pega palabras para crear conceptos nuevos. La última pieza te dice qué ES la cosa y qué género tiene (en/et):',
            examples: [
              {
                target: 'rug + et brød = et rugbrød',
                highlight: 'rugbrød',
                translationEs: 'centeno + pan = pan de centeno (neutro, «et»)',
                audioUrl: clip('da-rugbroed'),
              },
              {
                target: 'rund + et stykke = et rundstykke',
                highlight: 'rundstykke',
                translationEs: 'redondo + pieza = panecillo / bollo (neutro, «et»)',
                audioUrl: clip('da-rundstykke'),
              },
            ],
            tipEs: 'En tiendas oirás siempre «Hvad skulle det være?» (suena casi «va sku de væ?»): «¿Qué le pongo?».',
          },
        ],
        practiceItems: [
          {
            id: 'u1-4-p1',
            kind: 'fill_choice',
            promptEs: '«en kø» es «una cola». ¿Cómo se dice «en LA cola»?',
            before: 'Der er mange mennesker i ',
            after: '.',
            translationEs: 'Hay mucha gente en la cola.',
            options: ['en kø', 'køen', 'køet'],
            correctIndex: 1,
            audioText: 'Der er mange mennesker i køen.',
            audioUrl: clip('da-seed-02-bageren-s3'),
            explanationEs: 'Como es «en kø», el artículo definido se pega detrás: «køen».',
          },
          {
            id: 'u1-4-p2',
            kind: 'fill_choice',
            promptEs: '«et hjørne» acaba en -e. ¿Cómo es «en LA esquina»?',
            before: 'Bageren er på ',
            after: '.',
            translationEs: 'La panadería está en la esquina.',
            options: ['hjørnen', 'hjørnet', 'et hjørne'],
            correctIndex: 1,
            audioText: 'Bageren er på hjørnet.',
            audioUrl: courseClip('u14-bageren-paa-hjoernet'),
            explanationEs: '«et hjørne» es neutro y ya acaba en «-e», así que solo añade «-t»: «hjørnet».',
          },
          {
            id: 'u1-4-p3',
            kind: 'fill_choice',
            promptEs: '«et rugbrød» termina en «brød» (et brød). ¿Qué artículo lleva?',
            before: '',
            after: ' rugbrød og to rundstykker, tak.',
            translationEs: 'Un pan de centeno y dos panecillos, por favor.',
            options: ['En', 'Et'],
            correctIndex: 1,
            audioText: 'Et rugbrød og to rundstykker, tak.',
            audioUrl: clip('da-seed-02-bageren-s5'),
            explanationEs: 'En compuestos, la última palabra manda el género: «et brød» → «et rugbrød».',
          },
          {
            id: 'u1-4-p4',
            kind: 'listen_choose',
            promptEs: 'Escucha esta pregunta típica del dependiente:',
            audioText: 'Hvad skulle det være?',
            audioUrl: clip('da-mwe-hvad_skulle_det_vaere'),
            options: [
              { label: 'Hvad skulle det være?', sublabelEs: '¿Qué le pongo / qué desea?' },
              { label: 'Hvad koster det?', sublabelEs: '¿Cuánto cuesta?' },
              { label: 'Hvor kommer du fra?', sublabelEs: '¿De dónde vienes?' },
            ],
            correctIndex: 0,
            explanationEs: '«Hvad skulle det være?» es la fórmula estándar al atenderte en panaderías y tiendas.',
          },
          {
            id: 'u1-4-p5',
            kind: 'build_sentence',
            promptEs: 'Ordena la pregunta en caja: «¿Puedo pagar con tarjeta?»',
            translationEs: '¿Puedo pagar con tarjeta?',
            tokens: ['Kan', 'jeg', 'betale', 'med', 'kort?'],
            audioText: 'Kan jeg betale med kort?',
            audioUrl: courseClip('u13-kan-jeg-betale-med-kort'),
            explanationEs: 'Pregunta sí/no con modal: «Kan» (1) + «jeg» (sujeto) + «betale» (infinitivo).',
          },
        ],
        dialogueContentId: 'da-seed-02-bageren',
        production: {
          promptEs: 'Estás en la panadería: pide pan de centeno o panecillos y pregunta si puedes pagar con tarjeta.',
          placeholderEs: 'Ej. Et rugbrød og to rundstykker, tak. Kan jeg betale med kort?',
          starterFrames: [
            'Hej! Et rugbrød og ___, tak.',
            'Jeg vil gerne have ___.',
            'Ellers tak. Kan jeg betale med kort?',
          ],
          wordBank: ['Et rugbrød', 'to rundstykker', 'og', 'tak', 'Ellers tak.', 'Kan jeg betale med kort?', 'God dag!'],
        },
      },
    ],
  },

  // ==========================================================================
  // MODULE 2 · TU DÍA A DÍA EN COPENHAGUE (Puente a A1 con V2 y compuestos)
  // ==========================================================================
  {
    id: 'da-mod-2',
    order: 2,
    code: 'M2',
    titleEs: 'Moverte y hablar de tu día',
    subtitleEs: 'Transporte, preposiciones, la regla V2 y expresiones cotidianas con partículas danesas.',
    cefrBand: 'A1',
    units: [
      {
        id: 'da-u2-1-metro',
        moduleId: 'da-mod-2',
        order: 1,
        code: '2.1',
        vocabularyExtras: [
          term('Jeg skal til', 'tengo que ir a'),
          term('kommer om', 'llega dentro de'),
          term('i byen', 'en la ciudad'),
          term('Nørreport', 'estación de Copenhague', danishCourseTokenAudioUrl('Nørreport')),
        ],
        titleEs: 'En metro por la ciudad («skal» y «om»)',
        subtitleEs: 'Ir a un sitio con «skal til…» y hablar de minutos',
        objectiveEs: 'Decir adónde vas en metro o tren, cuándo llega y usar definidos en contexto.',
        cefrBand: 'A1',
        kind: 'lesson',
        estimatedMinutes: 10,
        grammarNoteIds: ['da-gram-modals', 'da-gram-particles'],
        keyNodeIds: ['da:metro', 'da:tog', 'da:minut', 'da:skulle', 'da:om', 'da:nu', 'da:her', 'da:tre'],
        theoryCards: [
          {
            id: 'u2-1-c1',
            badgeEs: 'Expresión de movimiento',
            titleEs: '«Jeg skal til…» sin verbo de movimiento',
            bodyEs:
              'En danés es muy natural decir adónde vas solo con el modal «skal» + «til» (sin necesidad de añadir «ir»): «Jeg skal til Nørreport nu». Y para «dentro de X minutos» se usa «om».',
            examples: [
              {
                target: 'Jeg skal til Nørreport nu.',
                highlight: 'skal til',
                translationEs: 'Voy / tengo que ir a Nørreport ahora.',
                audioUrl: clip('da-seed-04-metro-s2'),
              },
              {
                target: 'Toget kommer om to minutter.',
                highlight: 'om to minutter',
                translationEs: 'El tren llega en dos minutos.',
                audioUrl: clip('da-seed-04-metro-s3'),
              },
            ],
          },
        ],
        practiceItems: [
          {
            id: 'u2-1-p1',
            kind: 'fill_choice',
            promptEs: '«et tog» es «un tren». Completa «EL tren llega en dos minutos»:',
            before: '',
            after: ' kommer om to minutter.',
            translationEs: 'El tren llega en dos minutos.',
            options: ['Togen', 'Toget', 'Et tog'],
            correctIndex: 1,
            audioText: 'Toget kommer om to minutter.',
            audioUrl: clip('da-seed-04-metro-s3'),
            explanationEs: '«et tog» es neutro → definido «Toget».',
          },
          {
            id: 'u2-1-p2',
            kind: 'fill_choice',
            promptEs: '¿Qué preposición significa «dentro de» (tiempo futuro)?',
            before: 'Toget kommer ',
            after: ' tre minutter.',
            translationEs: 'El tren llega dentro de tres minutos.',
            options: ['i', 'på', 'om'],
            correctIndex: 2,
            audioText: 'Toget kommer om tre minutter.',
            audioUrl: courseClip('u21-toget-om-tre-minutter'),
            explanationEs: 'Para tiempo futuro («dentro de X minutos») se usa «om».',
          },
          {
            id: 'u2-1-p3',
            kind: 'build_sentence',
            promptEs: 'Ordena: «Tengo que ir a Nørreport ahora».',
            translationEs: 'Tengo que ir a Nørreport ahora.',
            tokens: ['Jeg', 'skal', 'til', 'Nørreport', 'nu'],
            audioText: 'Jeg skal til Nørreport nu.',
            audioUrl: clip('da-seed-04-metro-s2'),
            explanationEs: '«skal til + lugar» expresa destino directo sin verbo extra.',
          },
        ],
        dialogueContentId: 'da-seed-04-metro',
        production: {
          promptEs: 'Di en danés adónde vas hoy en metro o tren y en cuántos minutos llega.',
          placeholderEs: 'Ej. Jeg skal til Nørreport nu. Toget kommer om to minutter.',
          starterFrames: [
            'Jeg skal til ___ nu.',
            'Toget kommer om ___ minutter.',
            'Der er mange mennesker i toget i dag.',
          ],
          wordBank: ['Jeg skal til', 'metroen', 'Toget', 'kommer om', 'to', 'tre', 'minutter', 'i byen', 'i dag'],
        },
      },
      {
        id: 'da-u2-2-v2-cykel',
        moduleId: 'da-mod-2',
        order: 2,
        code: '2.2',
        vocabularyExtras: [
          term('cykler jeg', 'voy en bici (verbo antes del sujeto)'),
          term('drikker jeg', 'bebo (verbo antes del sujeto)'),
          term('bor jeg', 'vivo (verbo antes del sujeto)'),
          term('er vejret', 'está el tiempo (verbo antes del sujeto)'),
          term('i regnvejr', 'bajo la lluvia'),
          term('i byen', 'en la ciudad'),
        ],
        titleEs: 'La regla V2: en bici bajo la lluvia',
        subtitleEs: 'El verbo conjugado SIEMPRE en 2.ª posición',
        objectiveEs: 'Aplicar la inversión V2 al empezar una frase por tiempo o lugar («I dag cykler jeg»).',
        cefrBand: 'A1',
        kind: 'lesson',
        estimatedMinutes: 12,
        grammarNoteIds: ['da-gram-v2', 'da-gram-compounds'],
        keyNodeIds: ['da:cykel', 'da:regn', 'da:vejr', 'da:regnvejr', 'da:ofte', 'da:mwe:i_dag', 'da:mwe:det_gaar_nok'],
        theoryCards: [
          {
            id: 'u2-2-c1',
            badgeEs: 'La regla reina',
            titleEs: 'Regla V2: si empiezas por tiempo o lugar, el sujeto salta DETRÁS del verbo',
            bodyEs:
              'En oraciones principales danesas, el verbo conjugado SIEMPRE ocupa el bloque 2. Si el bloque 1 es «I dag» (hoy) o «Her» (aquí), el sujeto tiene que pasar al bloque 3:',
            pointsEs: [
              { label: 'Orden normal', detailEs: '[1] Jeg  [2] cykler  [3] i dag.' },
              { label: 'Empezando por «I dag»', detailEs: '[1] I dag  [2] cykler  [3] jeg. (NO «I dag jeg cykler»)' },
            ],
            examples: [
              {
                target: 'I dag cykler jeg i regnvejr.',
                highlight: 'cykler jeg',
                translationEs: 'Hoy voy en bici bajo la lluvia.',
                audioUrl: clip('da-seed-05-cykel-s3'),
              },
              {
                target: 'Her regner det ofte om morgenen.',
                highlight: 'regner det',
                translationEs: 'Aquí llueve a menudo por la mañana.',
                audioUrl: clip('da-seed-05-cykel-s2'),
              },
              {
                target: 'I dag er vejret ikke godt.',
                highlight: 'er vejret',
                translationEs: 'Hoy el tiempo no es bueno.',
                audioUrl: clip('da-seed-05-cykel-s1'),
              },
            ],
          },
        ],
        practiceItems: [
          {
            id: 'u2-2-p1',
            kind: 'build_sentence',
            promptEs: 'Aplica V2 empezando por «I dag» (Hoy voy en bici bajo la lluvia):',
            translationEs: 'Hoy voy en bici bajo la lluvia.',
            anchorPrefix: ['I dag'],
            tokens: ['cykler', 'jeg', 'i', 'regnvejr'],
            audioText: 'I dag cykler jeg i regnvejr.',
            audioUrl: clip('da-seed-05-cykel-s3'),
            explanationEs: '«I dag» ocupa la posición 1, así que el verbo «cykler» va en 2.ª y «jeg» pasa detrás.',
          },
          {
            id: 'u2-2-p2',
            kind: 'build_sentence',
            promptEs: 'Aplica V2 empezando por «Her» (Aquí llueve a menudo):',
            translationEs: 'Aquí llueve a menudo.',
            anchorPrefix: ['Her'],
            tokens: ['regner', 'det', 'ofte'],
            audioText: 'Her regner det ofte.',
            audioUrl: courseClip('u22-her-regner-det-ofte'),
            explanationEs: '«Her» (1) + «regner» (2) + «det» (3): el verbo nunca se mueve de la 2.ª posición.',
          },
          {
            id: 'u2-2-p3',
            kind: 'fill_choice',
            promptEs: 'Elige la continuación que respeta la regla V2:',
            before: 'I dag ',
            after: ' ikke godt.',
            translationEs: 'Hoy el tiempo no es bueno.',
            options: ['vejret er', 'er vejret', 'er det vejret'],
            correctIndex: 1,
            audioText: 'I dag er vejret ikke godt.',
            audioUrl: clip('da-seed-05-cykel-s1'),
            explanationEs: 'Tras «I dag» (posición 1), el verbo «er» va en 2.ª posición y el sujeto «vejret» en 3.ª.',
          },
        ],
        dialogueContentId: 'da-seed-05-cykel',
        production: {
          promptEs: 'Escribe una frase empezando por «I dag…» o «Her…» aplicando la regla V2 (verbo en 2.ª posición).',
          placeholderEs: 'Ej. I dag cykler jeg i byen.',
          starterFrames: [
            'I dag cykler jeg ___.',
            'I dag drikker jeg ___.',
            'Her regner det ___.',
          ],
          wordBank: ['I dag', 'Her', 'cykler jeg', 'drikker jeg', 'bor jeg', 'er vejret', 'ofte', 'i regnvejr', 'i byen'],
        },
      },
    ],
  },
];

/** Extra audio clips introduced by course theory/practice cards that are not already node/sentence clips. */
export function collectDanishCourseAudioClips(): { url: string; text: string }[] {
  const seen = new Map<string, string>();
  const prefix = '/audio/da/a0-v1/course-';

  for (const mod of DANISH_COURSE_MODULES) {
    for (const unit of mod.units) {
      for (const term of unit.vocabularyExtras ?? []) {
        if (term.audioUrl?.startsWith(prefix)) seen.set(term.audioUrl, term.target);
      }
      for (const card of unit.theoryCards) {
        for (const ex of card.examples) {
          if (ex.audioUrl?.startsWith(prefix) && !seen.has(ex.audioUrl)) {
            seen.set(ex.audioUrl, ex.target.replace(/\s*·\s*/g, ', '));
          }
        }
      }
      for (const item of unit.practiceItems) {
        if (item.kind === 'build_sentence') {
          for (const token of item.tokens) {
            const url = danishCourseTokenAudioUrl(token);
            if (url.startsWith(prefix)) seen.set(url, spokenToken(token));
          }
        }
        if (item.audioUrl?.startsWith(prefix) && !seen.has(item.audioUrl)) {
          seen.set(item.audioUrl, item.audioText.replace(/\s*·\s*/g, ', '));
        }
      }
    }
  }

  return [...seen.entries()].map(([url, text]) => ({ url, text }));
}
