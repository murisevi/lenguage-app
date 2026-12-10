# Mejoras de la investigación del 10 de diciembre · plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Llevar a código todas las medidas de `docs/03-investigacion-de-mejoras.md` que se pueden construir dentro de Klang, en el orden de trabajo que propone la investigación.

**Architecture:** Klang es *event-sourced*. Cada medida nueva añade, si lo necesita, un tipo de evento en `packages/core/src/domain/types.ts` y su esquema Zod en `packages/core/src/contracts/sync.ts`. La proyección (`packages/core/src/srs/engine.ts`) lo agrega y la web lo muestra. Las funciones de decisión (qué hacer hoy, cobertura, misiones, seguimiento de escritura) son puras y viven en `packages/core/src/planner/`. El contenido danés vive en `packages/lang-da/src/`. La web solo orquesta y pinta.

**Tech Stack:** Bun 1.x, TypeScript 5.8, React 19, TanStack Router, Tailwind 4, Dexie/IndexedDB, Hono, Zod, ts-fsrs, `bun:test`, Supertonic 3 (vía `uv`) para el audio sintético.

**Spec:** `docs/03-investigacion-de-mejoras.md`

## Global Constraints

- Textos de interfaz y documentación en español; código, identificadores y comentarios en inglés.
- Los historiales ya guardados se siguen leyendo: ningún campo nuevo de un evento existente es obligatorio y ningún tipo de evento cambia de significado.
- Todo evento nuevo tiene tipo en `types.ts`, esquema en `sync.ts` y caso en la proyección (aunque sea vacío). El servidor acepta lo que valida `LearningEventSchema`.
- Sin dependencias nuevas de npm. El audio nuevo se genera con `bun run scripts/generate-danish-audio.ts`.
- Objetivos táctiles de 44 px (`min-h-11`), tokens de color existentes, sin `<select>` nativos.
- Cada tarea termina con `bun run test` y `bun run typecheck` en verde y un commit propio.
- Una medida que depende de personas, grabaciones humanas o dispositivos físicos se implementa como estructura lista para recibirlos y queda anotada en `docs/ESTADO.md`; no se simula como hecha.

## Review Focus

- Un historial antiguo con una unidad completada (curso + `content_completed` del diálogo en el mismo minuto) suma como máximo la duración de la unidad, no 1,45 veces.
- Un texto importado formado solo por cifras o nombres muestra «sin palabras evaluables» y nunca «fluidez» ni 100 %.
- Una copia portátil con un audio cuyo SHA-256 no coincide se rechaza con un mensaje claro y no escribe nada a medias.
- Dos dispositivos que guardan a la vez el avance de la misma unidad conservan los dos borradores: el más reciente se abre y el otro queda recuperable.
- Una variante reservada para evaluación nunca aparece en la práctica de la misión antes de su día de prueba.

## Fuera de alcance (anotado en `docs/ESTADO.md`)

Grabar voces humanas, revisión por un hablante nativo, licencias de nuevas grabaciones, validación en iPhone físico, pilotos con personas, reconocimiento automático de voz para puntuar, beta multiusuario con cuentas, servicio público y modelo de cobro. Para cada uno se deja la estructura de datos o la herramienta que lo prepara.

---

## Bloque 1 · Las cinco correcciones

### Task 1.1: Minutos de unidad sin doble conteo

**Files:** Modify `packages/core/src/srs/engine.ts`, `packages/core/src/domain/types.ts`, `packages/core/src/contracts/sync.ts`, `apps/web/src/pages/UnitPage.tsx`; Create `apps/web/src/state/activeTime.ts`; Test `packages/core/tests/improvements.test.ts` (nuevo), `apps/web/tests/active-time.test.ts` (nuevo).

**Interfaces — Produces:**
- `CourseUnitCompletedEvent.payload.timing?: 'active'`. Con `timing: 'active'`, `durationMs` es solo el tiempo activo que no se acredita en otro evento.
- `createActiveTimer(now?: () => number): { mark(step: string): void; pause(): void; resume(): void; totalMs(): number; byStep(): Record<string, number> }` — acumula tiempo visible; cada hueco sin interacción se corta a 120 s.

- [ ] Prueba core: unidad legada de 20 min (curso 1 200 000 ms + diálogo 540 000 ms, mismo dispositivo, ≤ 5 s de diferencia) → `activityByDay.minutes === 20` y `study + input === 20`.
- [ ] Prueba core: unidad nueva con `timing: 'active'` (curso 660 000 + diálogo 540 000) → 20 min; y el orden de los eventos no cambia el resultado.
- [ ] Prueba core: un `production_submission` con `contentId` de la unidad en ese intervalo tampoco se suma dos veces en eventos legados.
- [ ] Engine: en `course_unit_completed` legado, restar los minutos ya acreditados por `content_completed`/`production_submission` del mismo dispositivo en los 5 s previos (mínimo 0).
- [ ] UnitPage: el temporizador mide por paso; al terminar, diálogo → `content_completed`, escritura → la propia `production_submission`, resto → curso con `timing: 'active'`.
- [ ] Commit.

### Task 1.2: «Omitida», «practicada» y «demostrada»; meta semanal compartida

**Files:** Modify `types.ts`, `sync.ts`, `engine.ts`, `packages/core/src/planner/course.ts`, `apps/web/src/state/vocabulary.ts`, `apps/web/src/pages/CoursePage.tsx`, `UnitPage.tsx`, `TodayPage.tsx`, `ProgressPage.tsx`; Test `improvements.test.ts`, `apps/web/tests/vocabulary.test.ts`.

**Interfaces — Produces:**
- `outcome: 'completed' | 'skipped' | 'tested_out'`.
- `LearnerProjection.unitOutcomes: Map<string, UnitStatus>` con `UnitStatus = 'skipped' | 'practiced' | 'demonstrated'`; `demonstrated` = `tested_out` o `completed` con `practiceScore >= 0.8`. Un resultado posterior mejor sustituye al anterior; uno peor no.
- `getCourseProgress()` devuelve además `skipped` y `demonstrated` por módulo y en total.
- `studiedVocabulary()` incluye las unidades omitidas o demostradas, marcadas `status`.
- `getWeeklyGoalProgress(projection, now, goal): { activeDays: number; minutes: number; target: number; unit: 'days' | 'minutes'; bySource: Record<'course' | 'review' | 'session' | 'rescue' | 'external' | 'other', number>; met: boolean }` en `packages/core/src/planner/habit.ts` (nuevo).

- [ ] Pruebas: omitida avanza el curso y entra en la práctica libre como «omitida»; `tested_out` cuenta como demostrada; completar una unidad sin sesión suma un día activo a la meta semanal pero no a la racha de sesiones estándar.
- [ ] «Ya lo sé» abre una comprobación de 3 ítems de la propia unidad; con 3/3 se guarda `tested_out`, si no, se ofrece «Hacer la unidad» u «Omitir igualmente».
- [ ] Curso muestra la etiqueta de estado de cada unidad. Hoy muestra la meta semanal con su reparto. Progreso renombra la racha a «Racha de sesiones completas».
- [ ] Commit.

### Task 1.3: Cobertura sin palabras evaluables

**Files:** Modify `packages/core/src/planner/session.ts`, `apps/web/src/components/ImportDialog.tsx`, `apps/web/src/pages/LibraryPage.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:** `ContentCoverageReport.band` admite `'unassessable'`; nuevo campo `figureTokens: number`. Con `totalLexicalTokens === 0`: `knownPct = 0`, `familiarPct = 0`, `band = 'unassessable'`. El planificador no recomienda contenido `unassessable`.

- [ ] Pruebas con «12:30. 14:45.», «Mette Frederiksen.» y «Klokken er 12:30.».
- [ ] Vista previa y Biblioteca muestran «Sin palabras evaluables» y, si hay cifras, el enlace «Practicar horas y precios» a `/ear`.
- [ ] Commit.

### Task 1.4: Hitos oficiales corregidos con fuente y tareas

**Files:** Modify `packages/core/src/contracts/language-pack.ts`, `packages/lang-da/src/pack.ts`, `ProgressPage.tsx`; Test `packages/lang-da/tests/lang-da.test.ts`.

**Interfaces — Produces:** `ProficiencyMilestone` gana `sourceUrl?: string`, `reviewedOn?: string` (ISO), `canDoEs?: string[]`, `vocabularyNoteEs?: string`. Niveles copiados de la ficha oficial verificada (PD1: escrito A1, oral A2+ según la investigación; se reconfirma con la página oficial antes del commit).

- [ ] Prueba: PD1 no contiene «B1»; cada hito oficial tiene `sourceUrl` en `danskogproever.dk` y `reviewedOn`.
- [ ] Progreso enseña nivel por destreza, lista «Podrás…», fuente y fecha, y aclara «el curso actual enseña N palabras».
- [ ] Commit.

### Task 1.5: Copia portátil con audio

**Files:** Modify `apps/web/src/db/localDb.ts`, `ProgressPage.tsx`; Test `apps/web/tests/portable-backup.test.ts` (nuevo).

**Interfaces — Produces:**
- `exportPortableBackup(db?): Promise<Blob>` — JSON `{ format: 'klang-backup-v2', exportedAt, preferences, events, importedContents, media: [{ mediaId, mimeType, bytes, sha256, base64 }] }`.
- `importPortableBackup(text, db?): Promise<ImportBackupReport & { importedMedia: number; rejectedMedia: number }>` — verifica tamaño y SHA-256 de cada audio antes de escribir; v1 sigue funcionando.
- `describeBackup(text): { events: number; contents: number; media: number; totalBytes: number }`.

- [ ] Prueba: exportar un perfil con un episodio y su audio, restaurar en una base vacía sin servidor, y leer el blob y los tiempos de frase intactos. Prueba de audio corrupto rechazado.
- [ ] Progreso: «Copia completa (con audio)» con inventario de tamaño antes de descargar; guarda la fecha de la última copia.
- [ ] Commit.

## Bloque 2 · Misión de panadería con evaluación reservada

### Task 2.1: Modelo y planificador de misiones

**Files:** Create `packages/core/src/planner/missions.ts`; Modify `types.ts`, `sync.ts`, `engine.ts`, `language-pack.ts`, `packages/core/src/index.ts`; Test `improvements.test.ts`.

**Interfaces — Produces:**
- Tipos `Mission { id; titleEs; situationEs; goalEs; voices: MissionVoice[]; variants: MissionVariant[]; schedule: { baseline: string[]; practice: string[]; day7: string[]; day14: string[] } }`, `MissionVoice { id; labelEs; kind: 'synthetic' | 'human'; credit? }`, `MissionVariant { id; voiceId; lines: MissionLine[]; questions: MissionQuestion[] }`, `MissionLine { speaker: 'clerk' | 'customer'; text; translationEs; audioUrl? }`, `MissionQuestion { id; promptEs; options: string[]; correctIndex; skill: 'gist' | 'number' | 'repair' }`.
- `LanguagePack.missions?: Mission[]`.
- Evento `mission_attempt { missionId; variantId; phase: 'baseline' | 'practice' | 'day7' | 'day14'; questionId; correct; replays; usedTranscript; durationMs }`.
- `getMissionState(mission, events, now): { startedOn?: string; phaseDue: 'baseline' | 'practice' | 'day7' | 'day14' | 'done'; nextCheckOn?: string; practiceVariantIds: string[]; results: Record<'baseline' | 'day7' | 'day14', { attempts: number; firstTryCorrect: number }> }`. Las variantes de `day7` y `day14` no se ofrecen en práctica.

- [ ] Pruebas: el día 7 se desbloquea a los 7 días locales de la línea de base; la práctica nunca devuelve variantes reservadas; los resultados cuentan solo el primer intento sin transcripción.
- [ ] Commit.

### Task 2.2: Contenido danés y audio de la misión

**Files:** Create `packages/lang-da/src/missions/bakery.ts`; Modify `pack.ts`, `scripts/generate-danish-audio.ts` y `.py` (parámetro `voice`); audio en `apps/web/public/audio/da/missions/`; `creditos.txt`; Test `lang-da.test.ts`.

- [ ] Diez variantes (2 línea de base, 4 práctica, 2 día 7, 2 día 14), cada una con 3–5 réplicas, un cambio inesperado (producto agotado, sustitución, rectificación del precio) y 2–3 preguntas. Cuatro voces sintéticas distintas (F1, M1, F2, M2); las de evaluación usan voces que no aparecen en la práctica.
- [ ] Prueba: todas las réplicas tienen MP3 existente; las voces de `day7`/`day14` no aparecen en `practice`; cada token tiene nodo, nombre propio o cifra.
- [ ] Commit.

### Task 2.3: Pantalla de misión

**Files:** Create `apps/web/src/pages/MissionPage.tsx`; Modify `router.tsx`, `Layout.tsx` (sin pestaña nueva), `CoursePage.tsx`, `LearnerProvider.tsx` (`recordMissionAttempt`).

- [ ] Primer intento solo con audio; «Ver texto» queda registrado como ayuda; repetición contada. Resumen con línea de base frente a día 7 y día 14 y tamaño de muestra.
- [ ] Commit.

## Bloque 3 · Hoy con una acción principal y reanudación fiable

### Task 3.1: Avance de unidad guardado y sincronizado

**Files:** Modify `types.ts`, `sync.ts`, `engine.ts`, `UnitPage.tsx`, `LearnerProvider.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:** evento `unit_progress_saved { unitId; stepId; practiceIdx; sentenceIdx?; draft?; activeMs }`; `LearnerProjection.unitProgress: Map<string, UnitProgressView>` con `UnitProgressView = { unitId; stepId; practiceIdx; sentenceIdx?; draft?; activeMs; updatedAt; deviceId; otherDraft?: { text: string; deviceId: string; updatedAt: string } }`. Se borra con un `course_unit_completed` posterior.

- [ ] Pruebas: el último avance gana; dos borradores distintos de dispositivos distintos dejan `otherDraft`; completar la unidad limpia el avance.
- [ ] UnitPage guarda al cambiar de paso, al ocultarse la página y cada 20 s con borrador cambiado; al abrir, retoma paso, ítem, frase y borrador, y ofrece «Recuperar el otro borrador».
- [ ] Commit.

### Task 3.2: Acción principal y presupuesto único de tiempo

**Files:** Create `packages/core/src/planner/today.ts`; Modify `TodayPage.tsx`, `index.ts`; Test `improvements.test.ts`.

**Interfaces — Produces:** `recommendTodayAction(input: { pack; projection; events; now; dailyMinutes; context: StudyContext }): TodayPlan` con `StudyContext = 'listen' | 'speak' | 'text_only'` y `TodayPlan = { primary: TodayAction; secondary: TodayAction[]; budget: { course: number; review: number; other: number; total: number } }`, `TodayAction = { kind: 'resume_unit' | 'review' | 'mission_check' | 'next_unit' | 'session' | 'field_followup' | 'writing_followup'; titleEs; reasonEs; minutes; href; search? }`.

- [ ] Pruebas: unidad a medias de ayer → «Retoma …» con los minutos restantes; con 40 tarjetas vencidas, repaso va primero; con `text_only` no se propone una misión de escucha.
- [ ] Hoy: tarjeta principal con duración y motivo, chips de contexto (guardados en el dispositivo) y el reparto del tiempo.
- [ ] Commit.

## Bloque 4 · Primer día y experiencia previa

### Task 4.1: Bienvenida de 90 segundos

**Files:** Create `apps/web/src/pages/WelcomePage.tsx`; Modify `router.tsx`, `TodayPage.tsx`, `types.ts`/`sync.ts` (preferencia sincronizada `learningGoal?: 'live' | 'exam' | 'travel' | 'curious'`).

- [ ] Sin eventos, Hoy lleva a la bienvenida: para qué quieres el danés, si puedes escuchar o hablar ahora, y una primera acción: oír «En kaffe koster 32 kroner» y elegir el precio.
- [ ] Commit.

### Task 4.2: Prueba de nivel opcional

**Files:** Create `packages/core/src/planner/placement.ts`; Modify `CoursePage.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:** `buildPlacementCheck(pack): PlacementItem[]` (un ítem de escucha y uno de lectura por módulo, tomados de sus prácticas) y `placementResult(pack, answers): { moduleId; correct; total; suggest: 'start_here' | 'test_out' }[]`.

- [ ] Pruebas de la sugerencia; los módulos superados se registran como `tested_out` unidad a unidad solo tras confirmar.
- [ ] Commit.

## Bloque 5 · Hábito flexible

### Task 5.1: Meta semanal, semana ligera y recordatorio

**Files:** Modify `habit.ts`, `sync.ts`/`types.ts` (preferencias `weeklyGoalUnit`, `weeklyGoalTarget`), `TodayPage.tsx`, `ProgressPage.tsx`; Create `apps/web/src/state/reminder.ts`; Test `improvements.test.ts`, `apps/web/tests/reminder.test.ts`.

**Interfaces — Produces:** `isLightWeek(projection, now): boolean` (≥ 4 días sin actividad antes de esta semana ⇒ meta a la mitad); `buildReminderIcs(hour: number, minute: number, now: Date): string` (VEVENT diario con `RRULE:FREQ=DAILY` y VALARM).

- [ ] Pruebas de la semana ligera y de un `.ics` válido (CRLF, `DTSTART`, `RRULE`).
- [ ] Commit.

## Bloque 6 · Escritura: corregir, reescribir y transferir

### Task 6.1: Reescritura sin modelo, pistas graduadas y frase diferida

**Files:** Create `packages/core/src/planner/writingFollowUp.ts`, `packages/lang-da/src/production/hints.ts`; Modify `types.ts`, `sync.ts`, `engine.ts`, `WritingPractice.tsx`, `language-pack.ts`, `pack.ts`; Test `improvements.test.ts`, `lang-da.test.ts`.

**Interfaces — Produces:**
- Evento `production_rewrite { submissionId; text; matchesCorrection: boolean; hintsUsed: number }`.
- `production_submission.payload.followUpOf?: string` y `focusKind?: WritingIssueKind`.
- `getWritingFollowUps(projection, events, now): { submissionId; focusKind; promptEs; dueOn; status: 'due' | 'scheduled' | 'done'; recurred?: boolean }[]` — tres días después de una corrección con fallo de `word_order`, `gender` o `inflection`.
- `LanguagePack.writingHints?(kind: WritingIssueKind): string[]` (tres niveles: regla, patrón, ejemplo) y `transferPromptsEs?: Partial<Record<WritingIssueKind, string[]>>`.

- [ ] Pruebas: una corrección con orden V2 crea un seguimiento al cabo de 3 días; si la nueva frase vuelve a fallar en lo mismo, `recurred = true`.
- [ ] WritingPractice: «Reescríbela sin mirar», pista gradual, y la tarea diferida aparece en Hoy.
- [ ] Commit.

## Bloque 7 · Repaso que se explica

### Task 7.1: Motivo, previsión, pista, otro ejemplo y suspensión

**Files:** Create `packages/core/src/planner/reviewInsights.ts`; Modify `types.ts`, `sync.ts`, `engine.ts`, `SessionPage.tsx` (bloque de repaso), `ReviewPage.tsx`, `ProgressPage.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:**
- `recall_review.payload.hinted?: boolean` (aprobado con pista ⇒ `Rating.Hard`).
- Evento `card_suspended { nodeId; skill; suspended: boolean }`; `SrsCardState.suspended?: boolean`; las suspendidas no vencen.
- `explainDue(card, prefs, now): string` («Hace 6 días · recuerdo estimado 82 % (tu objetivo es 85 %)»).
- `forecastReviewLoad(projection, now, days): { dayKey; count; minutes }[]` y `simulateRetentionLoad(projection, retention, days): number` (minutos/día medios).
- `isLeech(card): boolean` (`lapses >= 4`).
- `exampleSentencesFor(nodeId, contents): { text; translationEs; contentId; sentenceId }[]`.

- [ ] Pruebas de cada función y de que una tarjeta suspendida no cuenta como vencida.
- [ ] Commit.

## Bloque 8 · Ficha de palabra conectada y confusiones

### Task 8.1: Frase de origen, forma vista, relacionados y práctica de confusiones

**Files:** Modify `NodeInspectorSheet.tsx`; Create `packages/core/src/planner/nodeContext.ts`, `apps/web/src/components/ConfusablesDrill.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:** `nodeContext(nodeId, events, contents, edges): { firstSeen?: { contentId; sentenceId; text; surface }; related: { nodeId; relation }[]; confusables: NodeId[] }`; `buildConfusableDrill(a, b, contents): { sentence; answer: NodeId; options: NodeId[] }[]`.

- [ ] Prueba con el par `confuses_with` existente del paquete.
- [ ] Commit.

## Bloque 9 · Oído: material reservado, habla continua y mensaje

### Task 9.1: Medición separada para material inédito

**Files:** Modify `types.ts` (`MinimalPairSpeakerClip.reservedForTest?: boolean`, `reviewed?: boolean`), `packages/lang-da/src/phonology/contrasts.ts`, `EarPage.tsx`, `apps/web/src/audio/minimalPairs.ts`; Create `scripts/normalize-recordings.ts`; Test `apps/web/tests/audio.test.ts`.

- [ ] La práctica no usa clips reservados; la medición informa «material practicado» e «inédito» por separado con su número de ensayos. El guion normaliza a −16 LUFS los WAV de una carpeta y escribe la ficha del clip.
- [ ] Commit.

### Task 9.2: Escuchar seguido con pausa, reducciones y preguntas de comprensión

**Files:** Modify `ReaderPage.tsx`, `types.ts` (`ContentSentence.reductionNoteEs?`, `ContentItem.gistQuestions?`), `sync.ts`, `engine.ts`, `packages/lang-da/src/seed/a0-pack.ts`; Test `lang-da.test.ts`, `improvements.test.ts`.

**Interfaces — Produces:** evento `comprehension_check { contentId; questionId; correct; stage: 'audio_only' | 'second_listen' | 'with_text' }`; evento `gist_self_report { contentId; understood: boolean; unaidedPct: number }`; posición guardada por contenido en `localStorage` (`klang.readerPosition.<id>`).

- [ ] Cada diálogo semilla tiene una pregunta que no se resuelve con una palabra suelta y al menos dos notas de reducción. Escuchar seguido admite pausa de 0, 1, 2 o 4 s.
- [ ] Commit.

### Task 9.3: Números en contexto

**Files:** Modify `packages/lang-da/src/numbers/listening.ts`, `NumberListening.tsx`; Test `lang-da.test.ts`.

- [ ] Modo «Compra»: se oyen dos importes, el vendedor rectifica («nej undskyld, det bliver …») y se elige el importe final. Registro de velocidad usada.
- [ ] Commit.

## Bloque 10 · Pronunciación

### Task 10.1: Tomas guardadas por decisión propia

**Files:** Modify `apps/web/src/db/localDb.ts` (tabla `takes`, versión nueva de Dexie), `ReaderPage.tsx`; Create `apps/web/src/components/TakesPanel.tsx`; Test `sync-and-db.test.ts`.

**Interfaces — Produces:** `saveTake({ contentId; sentenceId; blob; focus }): Promise<string>`, `listTakes(sentenceId)`, `deleteTake(id)`. Las tomas no se sincronizan ni se envían; la interfaz lo dice.

- [ ] Comparar la primera toma con la última; elegir un único aspecto por intento (ritmo, *stød*, vocal, *d* blanda) con su guía articulatoria.
- [ ] Commit.

## Bloque 11 · Biblioteca personal y lengua real

### Task 11.1: Colecciones y filtros

**Files:** Modify `types.ts`, `sync.ts`, `engine.ts`, `ReaderPage.tsx`, `LibraryPage.tsx`; Test `improvements.test.ts`.

**Interfaces — Produces:** evento `sentence_saved { collection; contentId; sentenceId; saved: boolean }`; `LearnerProjection.collections: Map<string, { contentId; sentenceId }[]>`. Biblioteca filtra por minutos, colección, disponible sin red y palabras nuevas.

- [ ] Commit.

### Task 11.2: Subtítulos SRT/VTT y lematización

**Files:** Create `packages/core/src/utils/subtitles.ts`, `packages/lang-da/src/lemmatize.ts`; Modify `packages/lang-da/src/import/text.ts`, `ImportDialog.tsx`, `types.ts` (`SentenceTimingSource` + `'subtitles'`); Test `core.test.ts`, `lang-da.test.ts`.

**Interfaces — Produces:** `parseSubtitles(text): { startMs; endMs; text }[]`; `lemmatizeDanish(surface, lexicon): NodeId | undefined` con sufijos `-en -et -ene -erne -er -ede -te -s -t -e`; los tokens inferidos llevan `inferredLemma: true`.

- [ ] Prueba con una muestra anotada de 20 formas y un SRT y un VTT con tiempos.
- [ ] Commit.

### Task 11.3: Disponibilidad sin red y diagnóstico

**Files:** Create `apps/web/src/state/offline.ts`; Modify `CoursePage.tsx`, `LibraryPage.tsx`, `ProgressPage.tsx`, `apps/web/src/sw.ts`; Test `apps/web/tests/offline.test.ts`.

**Interfaces — Produces:** `audioUrlsForUnit(pack, unitId)`, `checkOffline(urls, cache): Promise<{ cached; missing; bytes }>`, `downloadUrls(urls, cache)`. Progreso: panel «Estado del dispositivo» con última copia, eventos y audios pendientes, última sincronización, almacenamiento (`navigator.storage.estimate()`) y botón de almacenamiento persistente.

- [ ] Commit.

## Bloque 12 · Uso fuera de la app

### Task 12.1: «Voy a salir» y registro de lo que pasó

**Files:** Create `packages/lang-da/src/missions/situations.ts`, `apps/web/src/pages/OutingPage.tsx`; Modify `types.ts`, `sync.ts`, `engine.ts`, `today.ts`, `router.tsx`, `language-pack.ts`; Test `improvements.test.ts`.

**Interfaces — Produces:** `LanguagePack.situations?: { id; titleEs; phrases: { text; translationEs }[] }[]`; evento `field_log { situationId; heard?: string; missing?: string; outcome: 'resolved' | 'partial' | 'not_resolved' }`. `recommendTodayAction` propone practicar lo que faltó.

- [ ] Commit.

## Bloque 13 · Preparación de pruebas y profesor o tándem

### Task 13.1: Tareas por destreza, rúbrica y carpeta de evidencias

**Files:** Create `packages/lang-da/src/exam/tasks.ts`, `apps/web/src/pages/ExamPage.tsx`; Modify `types.ts`, `sync.ts`, `engine.ts`, `router.tsx`, `ProgressPage.tsx`; Test `lang-da.test.ts`, `improvements.test.ts`.

**Interfaces — Produces:** `ExamTask { id; skill: 'reading' | 'writing' | 'listening' | 'speaking'; titleEs; instructionsEs; material; rubric: { id; labelEs }[]; officialSampleUrl }`; evento `exam_task_attempt { taskId; responseText?; rubric: Record<string, 0 | 1 | 2> }`. Tres tareas originales: ficha de inscripción, aviso y conversación sobre un tema conocido.

- [ ] Commit.

### Task 13.2: Exportar una tarea a una persona y traer su observación

**Files:** Create `apps/web/src/state/shareTask.ts`; Modify `ExamPage.tsx`, `WritingPractice.tsx`, `types.ts`, `sync.ts`, `engine.ts`, `today.ts`; Test `apps/web/tests/share-task.test.ts`.

**Interfaces — Produces:** `buildShareableTask(...)` → Markdown legible con bloque JSON; `parseObservation(text)`; evento `tutor_observation { taskId; noteEs; from }` que Hoy enseña en la sesión siguiente.

- [ ] Commit.

## Bloque 14 · Contenido nuevo A1

### Task 14.1: Seis situaciones (módulo 4)

**Files:** Modify `packages/lang-da/src/course/curriculum.ts`, `a0-pack.ts` (nodos nuevos), audio generado; Test `lang-da.test.ts` (la prueba de integridad del curso ya cubre medios y nodos).

- [ ] Supermercado, médico, vivienda, estudios, trabajo y citas: cada unidad recicla expresiones de módulos anteriores y termina con una decisión práctica.
- [ ] Commit.

### Task 14.2: Miniserie de tres episodios

**Files:** Modify `a0-pack.ts` (`graded_story`), `types.ts` (`ContentSentence.essentialNodeIds?`), `ReaderPage.tsx`; audio generado; Test `lang-da.test.ts`.

- [ ] Mismos personajes, palabras esenciales etiquetadas, continuidad entre episodios en Biblioteca.
- [ ] Commit.

## Bloque 15 · Accesibilidad, contexto, IA y calidad editorial

### Task 15.1: Tamaño de texto, espaciado, transcripción a demanda y nombres accesibles

**Files:** Modify `styles.css`, `Layout.tsx`, `ProgressPage.tsx`, `apps/web/src/state/displayPrefs.ts` (nuevo), componentes con botones de icono.

- [ ] Ajuste de texto (100 / 115 / 130 %) y espaciado amplio en el dispositivo; todos los botones de solo icono tienen `aria-label`; las marcas de estado tienen texto. Prueba que busca `<button` de solo icono sin `aria-label` en `apps/web/src`.
- [ ] Commit.

### Task 15.2: Privacidad de la corrección y avisos de contenido

**Files:** Modify `WritingPractice.tsx`, `TutorPanel.tsx`, `apps/web/src/state/displayPrefs.ts`, `ReaderPage.tsx`, `types.ts`, `sync.ts`, `engine.ts`; Create `packages/lang-da/src/editorial/clips.ts`; Test `lang-da.test.ts`.

**Interfaces — Produces:** preferencia de dispositivo `correctionMode: 'auto' | 'local_only'`; aviso «Se enviará a … » antes de pedir corrección remota; evento `content_issue_reported { contentId; sentenceId?; kind: 'audio_mismatch' | 'translation' | 'other'; note? }`; ficha `ClipCredit { pattern; speaker; variant; kind; license; consent; reviewed }` con prueba de que cada URL de audio del paquete tiene ficha.

- [ ] Commit.

### Task 15.3: Interrupciones móviles

**Files:** Modify `apps/web/src/audio/playback.ts`, `ReaderPage.tsx`.

- [ ] Pausa al ocultarse la página o cambiar la salida de audio, y «Seguir desde la frase N» al volver.
- [ ] Commit.

## Bloque 16 · Rendimiento, entrega, idiomas y emparejamiento

### Task 16.1: Medición de rendimiento de la proyección

**Files:** Create `scripts/bench-projection.ts`; Test opcional.

- [ ] Historias sintéticas de 1 000, 10 000 y 50 000 eventos; resultado anotado en `docs/ESTADO.md`. Optimizar solo si 50 000 tarda > 500 ms.
- [ ] Commit.

### Task 16.2: Contrato con un segundo idioma de prueba

**Files:** Create `packages/core/tests/fixtures/test-pack.ts`, `packages/core/tests/language-contract.test.ts`; `docs/ESTADO.md` (inventario de supuestos daneses).

- [ ] Una unidad de un idioma ficticio recorre importación, cobertura, repaso, corrección local y misión.
- [ ] Commit.

### Task 16.3: Emparejamiento revocable de dispositivos

**Files:** Modify `apps/api/src/app.ts`, `apps/api/src/store.ts`, `packages/db/src/schema.ts`, `apps/web/src/sync/syncEngine.ts`, `ProgressPage.tsx`; Test `apps/api/tests/pairing.test.ts`.

**Interfaces — Produces:** `POST /api/devices/pair-code` (con el token maestro) → código de 8 caracteres válido 10 min; `POST /api/devices/pair { code, name }` → token de dispositivo; `GET /api/devices`; `DELETE /api/devices/:id`. El token de dispositivo autoriza igual que el maestro hasta que se revoca.

- [ ] Commit.

### Task 16.4: Documentación de estado

**Files:** Modify `docs/ESTADO.md`, `README.md`, `docs/03-investigacion-de-mejoras.md` (anexo «Qué se implementó»).

- [ ] Commit.
