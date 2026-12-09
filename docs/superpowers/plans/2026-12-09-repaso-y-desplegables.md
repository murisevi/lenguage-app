# Rediseño de Repaso y desplegables — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que Repaso tenga una acción principal clara y que ningún selector de la app use el `<select>` nativo.

**Architecture:** Una función pura en core calcula el próximo repaso. Dos componentes web nuevos sustituyen los cuatro `<select>`. `ChoiceChips` cubre las listas cortas, que quedan a la vista. `GroupedSelect` es el desplegable propio: bajo el botón en escritorio y como hoja inferior en el móvil, solo con CSS. La lógica de datos de Repaso vive en `vocabulary.ts` para poder probarla sin navegador.

**Tech Stack:** React 19, TanStack Router, Tailwind 4, `bun:test`, Playwright (Python, vía `uv`) para la comprobación en Chrome.

**Spec:** `docs/superpowers/specs/2026-12-09-repaso-y-desplegables-design.md`

## Global Constraints

- Textos de la interfaz en español; código en inglés.
- Tokens de color existentes (`--ink`, `--warm`, `--bg`, `--surface`, `--border`, `--muted`, `--strand-*`); sin dependencias nuevas.
- Objetivos táctiles de 44 px como mínimo (`min-h-11`).
- Ronda de práctica libre: 8 palabras (`ROUND_SIZE`).

## Review Focus

- Un título de unidad muy largo en una opción no rompe la fila: se recorta con `truncate` y el título completo queda en `title`.
- Con el desplegable abierto, pulsar Tab lo cierra sin perder la selección ni dejar la capa abierta.
- Si un enlace con `?unit=` apunta a una unidad inexistente, la opción «Todas las unidades» aparece seleccionada.
- Si la opción elegida en Repaso desaparece (no debería), el ámbito vuelve a «Todo lo estudiado».
- Si la única tarjeta futura vence hoy más tarde, se muestra «hoy más tarde».

---

### Task 1: Previsión del próximo repaso (core)

**Files:** Modify `packages/core/src/planner/session.ts`; Test `packages/core/tests/qa-revision.test.ts` (nuevo `describe`).

**Interfaces — Produces:** `getNextReviewForecast(projection: LearnerProjection, now: Date, timeZoneOffsetMinutes?: number): { dayKey: string; count: number } | null`

- [ ] Prueba: las tarjetas que ya vencieron no cuentan, las marcadas como conocidas tampoco, y `count` agrupa todas las tarjetas futuras del día local de la más próxima. Sin tarjetas futuras, devuelve `null`.
- [ ] Implementación: recorrer `projection.cards`, saltar `explicitKnownOverride` y `dueAt <= now`, y agrupar por `toLocalDayKey(dueMs, offset)`.
- [ ] Ejecutar `bun test packages/core/tests` y comprobar que pasan.

### Task 2: Datos de Repaso y Vocabulario (web/state)

**Files:** Modify `apps/web/src/state/vocabulary.ts`; Test `apps/web/tests/vocabulary.test.ts`.

**Interfaces — Produces:**
- `VocabularyGroup` gana `module: CourseModule`.
- `practiceScopes(studied): PracticeScope[]` con `PracticeScope = { value: string; code: string; label: string; words: VocabularyWord[] }`. El orden es: `''` / «Todo» / «Todo lo estudiado», luego cada unidad completada (código y título de la unidad), y por último `'saved'` / «★» / «Guardadas», solo si hay palabras guardadas.
- `formatNextReview(dayKey: string, now: Date): string` devuelve «hoy más tarde», «mañana», «el jueves» (si cae en menos de 7 días) o «el 18 de diciembre».
- `reviewRounds(due: number): number` devuelve `Math.ceil(due / 8)`.

- [ ] Pruebas de `practiceScopes` (orden, recuentos y omisión de «Guardadas»), de `formatNextReview` (los cuatro casos) y de `reviewRounds(13) === 2`.
- [ ] Implementar y ejecutar `bun test apps/web/tests`.

### Task 3: `ChoiceChips` y selectores cortos (Lector y Hoy)

**Files:** Create `apps/web/src/components/ChoiceChips.tsx`; Modify `apps/web/src/pages/ReaderPage.tsx:487-503`, `apps/web/src/pages/TodayPage.tsx` (tipo de actividad).

**Interfaces — Produces:** `ChoiceChips<T extends string>({ legend, value, options: { value: T; label: string; code?: string; count?: number; title?: string }[], onChange, variant?: 'chips' | 'segmented', disabled?: boolean })`. Es un `fieldset` con `legend` y radios ocultos (`sr-only peer`), igual que `PlaybackSpeedControl`. La opción elegida se pinta con `--ink`.

- [ ] Lector: `variant="segmented"`, con las opciones «Ritmo normal» y «Ritmo cuidado».
- [ ] Hoy: chips «Escuchar», «Leer», «Hablar» y «Clase». Debajo, la descripción de la opción elegida (`text-xs text-[var(--muted)]`):
  - Escuchar: «Pódcast, radio, DRTV · cuenta como Comprender»
  - Leer: «DR Ligetil, carteles, la calle · cuenta como Comprender»
  - Hablar: «Con nativos o amigos · cuenta como Producir»
  - Clase: «Clase o estudio formal · cuenta como Estudiar»
- [ ] Ejecutar `bun run --cwd apps/web typecheck`.

### Task 4: `GroupedSelect` y Vocabulario

**Files:** Create `apps/web/src/components/GroupedSelect.tsx`; Modify `apps/web/src/pages/VocabularyPage.tsx`.

**Interfaces — Produces:** `GroupedSelect({ label, value, groups: { label?: string; options: { value: string; code: string; label: string; count?: number; done?: boolean }[] }[], onChange })`.

- Patrón WAI-ARIA *select-only combobox*:
  - Botón con `role="combobox"`, `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls` y `aria-activedescendant`. El foco se queda en el botón.
  - Teclado: ↑ y ↓ abren la lista y mueven la opción activa; Inicio y Fin van al principio y al final; Intro y Espacio eligen y cierran; Escape cierra; Tab elige la opción activa y cierra.
  - Un clic fuera cierra la lista.
- Estilo:
  - Botón: `h-12 rounded-xl`, con borde negro de 2 px cuando está abierto.
  - Lista: `rounded-[20px]` y sombra. En escritorio se coloca con `md:absolute`; en el móvil es una hoja fija abajo con fondo oscurecido (`md:hidden`).
  - La opción elegida lleva `--warm` y la activa `--bg`. Las unidades completadas llevan un icono `CheckCircle2` en `--strand-study`.
- Vocabulario: agrupar por módulo, con la cabecera «{code} · {titleEs}». La primera opción es «Todas las unidades», con el total de palabras sin repetir. Se mantiene la navegación `?unit=`.

- [ ] Implementar, ejecutar `typecheck` y comprobar a mano en Chrome.

### Task 5: Pantalla Repaso

**Files:** Modify `apps/web/src/pages/ReviewPage.tsx` (solo `ReviewPage`; `FreePractice` no cambia).

**Interfaces — Consumes:** Task 1, Task 2 y `ChoiceChips`.

- [ ] Cabecera:
  - Título «Repaso».
  - Debajo, «N palabras estudiadas · M unidades completadas · K guardadas». Se omiten las partes que valgan 0, salvo la de palabras.
- [ ] Con tarjetas pendientes, la tarjeta protagonista (`bg-[var(--strand-fluency)] border-2 border-[var(--ink)] rounded-[28px]`):
  - La etiqueta «Toca hoy» y el número grande.
  - El texto «tarjetas pendientes · en R rondas de hasta 8». Con una sola ronda: «en 1 ronda de hasta 8».
  - El enlace principal «Empezar repaso» a `/review/pending`.
- [ ] Sin tarjetas pendientes, la tarjeta «Estás al día» con «Próximo repaso: {formatNextReview} · C tarjeta(s)». Si la previsión es `null`, se omite esa línea.
- [ ] Práctica libre:
  - `ChoiceChips`, con la leyenda «Qué quieres practicar».
  - El botón «Practicar N palabras». Su estilo es principal cuando no hay pendientes y con contorno cuando los hay.
  - Debajo, «Ronda de 8 palabras al azar de las T». Si T ≤ 8: «Todas las T palabras, en orden aleatorio».
- [ ] Herramientas: dos tarjetas enlazadas, «Vocabulario» («Consulta las palabras de las {n} unidades, con audio») y «Oído» («Distingue sonidos que se parecen»).

### Task 6: Verificación completa y commit

- [ ] Ejecutar `bun run test`, `bun run typecheck` y `bun run build`, todos en verde.
- [ ] Reescribir la comprobación de Playwright (Chrome, viewports de 390 y 1280 px):
  - Abrir el desplegable con el teclado y con un clic.
  - Elegir una unidad y comprobar que aparece `?unit=`.
  - Pulsar Escape y comprobar que el foco vuelve al botón.
  - Elegir un ámbito en los botones de Repaso y completar una ronda.
  - Comprobar «Estás al día» con la previsión.
  - Comprobar el segmentado del Lector y los botones de Hoy.
- [ ] Hacer commit del spec, el plan y el código.
