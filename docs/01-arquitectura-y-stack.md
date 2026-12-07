# Arquitectura y Stack Técnico

> **Visión:** Construir el mejor sistema multi-idioma basado en evidencia científica (SLA), empezando por **danés (`da-DK`) desde nivel A0**, diseñado como herramienta personal *local-first* para móvil (iPhone) y ordenador, y preparado estructuralmente para escalar a más idiomas y usuarios sin reescrituras.

---

## 1. Decisiones arquitectónicas clave

| Decisión | Elección | Por qué |
| --- | --- | --- |
| **Alcance del núcleo** | Motor multi-idioma (`Core`) + plugins por idioma (`LanguagePack`) | Evita acoplar esquemas, ejercicios o UI al danés. Añadir otro idioma es implementar una interfaz tipada y un pipeline de datos. |
| **Sincronización y offline** | **Local-first** (`Dexie` / IndexedDB) + sync incremental de **Event Log** contra PostgreSQL | Latencia cero y 100 % usable sin red (metro de Copenhague). Como el historial de aprendizaje es *append-only*, la sincronización iPhone ↔ PC es matemáticamente libre de conflictos (~80 líneas de push/pull idempotente) y evita los problemas de OPFS/COOP-COEP en Safari iOS. |
| **Modelo de memoria** | **Event Sourcing** + `ts-fsrs` (FSRS-6/7), calificación **binaria** (`Again / Good`) + **repasos implícitos** | El log inmutable es la única fuente de verdad. La calificación binaria elimina ruido y fatiga decisoria. Comprender un nodo en lectura/escucha aporta crédito fraccionario de estabilidad para evitar tarjetas redundantes. |
| **Modelo lingüístico** | **Grafo de Conocimiento del Aprendiz (LKG)** (`lemma`, `mwe`, `grammar`, `contrast`) | Modela colocaciones/chunks (*hvad skulle det være?*), compuestos (*rugbrød → rug + brød*), flexiones y contrastes fonéticos, no solo palabras aisladas. |
| **IA y Audio (híbrido)** | Contenido base pre-generado/cacheado + **IA en vivo** para feedback inmediato y explicaciones | Combina coste controlado (~5–12 $/mes en uso personal), fiabilidad offline y feedback correctivo inmediato (respaldado por SLA frente a correcciones diferidas días después). |
| **Preparado para multi-usuario** | `user_id` y `language_id` desde el día 1 + Auth + RLS en PostgreSQL | Coste casi nulo en diseño inicial; evita migraciones dolorosas si decides abrir el producto más adelante. |

---

## 2. Stack óptimo elegido

Todos los runtimes necesarios ya están disponibles en tu entorno local (`Node 22`, `Bun 1.3`, `Python 3.10`, `uv 0.8`, `Docker 27`).

### Frontend (PWA móvil + escritorio)
- **React 19 + TypeScript + Vite + Tailwind CSS v4**
- **Enrutado y estado remoto:** TanStack Router + TanStack Query
- **Almacenamiento local offline:** **Dexie.js** (IndexedDB) + Service Worker (`vite-plugin-pwa`) para cacheo de app shell y pistas de audio.
- **Audio:** Web Audio API / `<audio>` (AAC/MP3 para compatibilidad total en Safari iOS) + MediaRecorder para *shadowing* y *grabar y comparar*.
- **Por qué Vite SPA/PWA y no Next.js:** una app de estudio *local-first* con audio continuo, caché offline y cálculos FSRS en cliente es más rápida, simple y fiable sin SSR/RSC interponiéndose entre IndexedDB y la UI.
- **Diseño responsive real:** móvil con ergonomía de pulgar (iPhone) y layout de dos columnas en escritorio (lector + panel de análisis/escritura). El estilo «Fachadas de Copenhague» de las maquetas se conserva como tema visual del `da-DK` Language Pack, no como identidad rígida de toda la plataforma.

### Backend ligero + Base de datos + Almacenamiento
- **API:** **Hono** (TypeScript) con validación Zod y RPC tipado (`hono/client`). Desplegable en Cloudflare Workers o contenedor ligero (Fly.io / Railway / Docker).
- **Base de datos de registro:** **PostgreSQL** (Supabase o Neon) + **Drizzle ORM** (esquema tipado compartido).
- **Autenticación:** **Better Auth** o **Supabase Auth** (empezando con una única cuenta personal, lista para multi-usuario).
- **Almacenamiento de audio y paquetes:** **Cloudflare R2** (0 $ de egress al servir miles de clips de audio a iPhone y PC).

### Motor de contenido, NLP y audio (Python + `uv`)
- **Gestión:** `uv` (`pyproject.toml` aislado en `services/pipeline`).
- **Léxico y morfología danesa:**
  - **COR (*Det Centrale Ordregister*, `ordregister.dk`, CC0):** `cor1.5.1.0.tsv` + `corext1.0.tsv` como autoridad oficial de lemas, flexiones y categorías gramaticales (`COR.xxxxx.yyy.zz`).
  - **NST Pronunciation Lexicon (Språkbanken, CC0):** 238.000 entradas con transcripción fonética manual (SAMPA → IPA con marcas de *stød*) y descomposición de compuestos.
  - **Listas de frecuencia hablada:** OpenSubtitles (CC BY-SA 4.0) cruzadas con COR.
- **Alineación forzada para contenido auténtico:** `WhisperX` + `CoRal-project/roest-wav2vec2` / `syvai/danish-char-aligner`.

### Proveedores de IA y Voz (estimación personal: ~5–12 $/mes)
- **LLM on-demand (feedback inmediato y tutor contextual):** modelo rápido de baja latencia/coste (p. ej. Gemini Flash / Claude Haiku / GPT-4o-mini) vía interfaz desacoplada (`Vercel AI SDK` o adaptador propio). Coste estimado: < 1 $/mes.
- **LLM batch (generación de diálogos e historias graduadas A0–A2):** modelo de alta calidad en danés (Claude Sonnet / Gemini Pro), siempre cacheado en BD/R2 y verificado automáticamente contra COR.
- **TTS (audio graduado):** **ElevenLabs** (voces danesas más naturales + timestamps por carácter) para diálogos/historias, complementado con **Azure Speech** (SSML `<phoneme>` para control fino) y **grabaciones reales de nativos** (amigos en Copenhague) para los pares mínimos de HVPT.

---

## 3. Estructura del monorepo

```text
lenguage-app/
├── docs/                        # Especificaciones, ADRs y hoja de ruta
├── packages/
│   ├── core/                    # Motor 100 % agnóstico de idioma (TS puro)
│   │   ├── domain/              # Tipos del Grafo (LKG), Eventos, Contenidos
│   │   ├── srs/                 # Wrapper FSRS-6/7, binario + repasos implícitos
│   │   ├── planner/             # Planificador dinámico 4 Hebras + modo A0
│   │   ├── contracts/           # Interfaz LanguagePack y protocolo de sync
│   │   └── tests/               # Tests unitarios del motor y simulaciones FSRS
│   ├── lang-da/                 # Language Pack de Danés (da-DK)
│   │   ├── phonology/           # Contrastes HVPT, guía articulatoria verificada
│   │   ├── numbers/             # Generador y entrenador base-20 / horas / precios
│   │   ├── grammar/             # Notas contrastivas ES/EN -> DA (V2, en/et, partículas)
│   │   ├── milestones/          # Rúbricas Danskuddannelse / Prøve i Dansk 1-3
│   │   └── theme/               # Tema opcional «Fachadas de Copenhague»
│   └── db/                      # Esquema Drizzle compartido (Postgres)
├── apps/
│   ├── web/                     # PWA (React 19 + Vite + Dexie + Tailwind v4)
│   └── api/                     # API Hono (sync, auth, proxy IA, R2 URLs)
├── services/
│   └── pipeline/                # Python (uv): COR, NST, generación, WhisperX/Røst
└── aprender-danes/              # Carpeta de referencia histórica (solo lectura)
```

---

## 4. Modelo de datos (Grafo + Event Sourcing + Multi-idioma)

### A. Catálogo de contenido (compartido por idioma)
- `languages (id, name, script, config_json)` — ej. `da-DK`.
- `knowledge_nodes (id, language_id, kind, canonical_key, display, ipa, gloss_es, gloss_en, frequency_rank, cefr_band, metadata_json)`
  - `kind`: `'lemma' | 'mwe' | 'grammar' | 'contrast'`
  - En danés, `canonical_key` para lemas usa directamente el ID estable de COR (ej. `COR.29645`), lo que elimina ambigüedades por homógrafos.
- `node_edges (source_id, target_id, relation)`
  - `relation`: `'inflection_of' | 'compound_of' | 'contains' | 'confuses_with' | 'requires'`
- `content_items (id, language_id, source_type, title, level_band, audio_url, duration_ms, metadata_json)`
  - `source_type`: `'seed_dialogue' | 'graded_story' | 'imported_article' | 'imported_podcast'`
- `content_sentences (id, content_id, idx, text, translation_es, audio_url, start_ms, end_ms, tokens_json)`
  - `tokens_json`: secuencia de tokens con `surface`, `node_id`, `mwe_ids`, `start_ms`, `end_ms` (permite resaltado sincronizado, cálculo exacto de cobertura y clic en palabras o expresiones completas).
- `minimal_pairs (id, language_id, contrast_node_id, word_a_node_id, word_b_node_id, clips_json)`
  - `clips_json`: múltiples grabaciones por hablante real (`speaker_id`, `audio_url`, `is_native`, `speed`).

### B. Estado del aprendiz (por usuario e idioma)
- `learning_events (event_id, user_id, language_id, device_id, seq_server, created_at, kind, payload_json)`
  - **Única fuente de verdad**, estrictamente *append-only*.
  - `kind`:
    - `'recall_review'` (`node_id`, `skill: 'listening_meaning' | 'production_cloze' | 'dictation'`, `passed: boolean`, `latency_ms`, `replays`)
    - `'implicit_exposure'` (`node_id`, `content_id`, `sentence_id`, `mode: 'listen' | 'read'`, `looked_up: boolean`)
    - `'node_lookup'` (`node_id`, `content_id`, `added_to_srs: boolean`) — **consultar NO penaliza automáticamente**; solo si el usuario marca «Añadir/Reforzar» o falla en recuperación.
    - `'perception_trial'` (`contrast_id`, `pair_id`, `speaker_id`, `correct: boolean`, `latency_ms`)
    - `'production_submission'` (`prompt_id`, `response_text`, `feedback_json`, `duration_ms`)
    - `'fluency_block'` (`content_id`, `activity: 'shadowing' | 'reread'`, `duration_ms`)
    - `'external_input'` (`minutes`, `modality`, `source_label`)
- `srs_cards_projection` (proyección materializada recalculable desde `learning_events`):
  - `(user_id, language_id, node_id, skill)` → estado FSRS (`stability`, `difficulty`, `elapsed_days`, `due_at`, `reps`, `lapses`, `state`).
- `user_preferences` (`user_id, language_id, daily_minutes, desired_retention_receptive, desired_retention_productive, max_new_per_day, explanation_lang`).

---

## 5. Reglas pedagógicas del motor (`packages/core`)

1. **Calificación FSRS limpia y diferenciada por habilidad:**
   - **Recepción auditiva** (oír frase → recuperar significado mentalmente → revelar y confirmar `Again / Good`): retención objetivo `0.85` (evita sobre-repasar vocabulario pasivo).
   - **Producción activa** (hueco con audio / dictado, abierta al superar `7` días de estabilidad receptiva): retención objetivo `0.90`.
   - **Sin opción múltiple para FSRS:** los 4 botones de selección múltiple se eliminan del repaso SRS (solo se usan discriminaciones binarias/de contraste en el laboratorio de oído HVPT).
2. **Repasos implícitos (crédito contextual):**
   - Cuando terminas una historia o diálogo y un `node_id` aparece sin haberlo marcado como desconocido, el motor registra un `implicit_exposure`.
   - Si el nodo tiene tarjeta FSRS activa con recuperabilidad $R \in [0.50, 0.92]$, el encuentro contextual aplica un **empuje fraccionario de estabilidad** (conservador, configurable, p. ej. 25–40 % de un repaso `Good`), reduciendo el volumen de flashcards sin sobreestimar la memoria.
3. **Planificador dinámico de las 4 Hebras:**
   - Calcula tu etapa actual según nodos estables (`A0`: 0–300, `A1`: 300–1.000, `A2–B1`: 1.000–3.000, `B2+`: 3.000+).
   - Ajusta automáticamente los pesos semanales de las 4 hebras y compensa ligeramente la hebra más atrasada al día siguiente.
   - Si hay atasco de repasos vencidos, aplica tope diario y pausa temporalmente la entrada de nodos nuevos.
4. **Protocolo de sincronización *local-first*:**
   - Todo evento se escribe primero en `Dexie` (`synced = 0`) y actualiza la proyección local en milisegundos.
   - En segundo plano (al terminar un ejercicio o recuperar conexión), el cliente ejecuta:
     - `POST /api/sync/push` con los eventos pendientes (idempotente por `event_id` UUIDv7).
     - `GET /api/sync/pull?after_seq=N` para recibir eventos de otros dispositivos.
   - Si llegan eventos remotos fuera de orden cronológico para un mismo `(node_id, skill)`, el cliente reproduce localmente los eventos de esa tarjeta y actualiza su proyección FSRS.

---

## 6. Contrato del plugin `LanguagePack`

Para garantizar que el sistema sea genuinamente multi-idioma desde el primer día, cada idioma exporta una implementación de:

```ts
export interface LanguagePack {
  readonly id: string;                 // 'da-DK'
  readonly name: string;               // 'Dansk'
  readonly specialChars: string[];     // ['æ', 'ø', 'å']
  readonly speechConfig: {
    defaultSpeeds: number[];           // [0.8, 1.0]
    supportsDualRegister: boolean;     // cuidado vs. habla natural
  };
  readonly trainers: LanguageTrainerModule[]; // ej. HVPT stød, números base-20
  readonly milestones: ProficiencyMilestone[]; // PD1, PD2, PD3
  normalizeAnswer(input: string): string;      // tolera oe->ø, ae->æ, aa->å con aviso
  explainOrthography?(node: KnowledgeNode): OrthographyHint[];
}
```

Así, el día que quieras añadir alemán, japonés o francés, el `Core`, el lector, el FSRS, el planificador y la sincronización **no se tocan**.
