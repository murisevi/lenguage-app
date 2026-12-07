# Plan de Implementación y Currículo de Arranque (A0 → B2)

> **Regla rectora:** construir en cortes verticales usables y validar las apuestas de alto riesgo (léxico COR, naturalidad del audio danés y alineación forzada) antes de escribir toda la infraestructura.

---

## Fase 0 · Validación técnica exprés (3–5 días)

Objetivo: eliminar incógnitas técnicas reales con 3 scripts pequeños en `services/pipeline/` antes de cerrar esquemas y contratos.

1. **Prueba 0.1 · COR + NST + Cobertura real**
   - Descargar `cor1.5.1.0.tsv` (CC0 desde `ordregister.dk`), `NST Pronunciation Lexicon` (CC0 desde Språkbanken) y frecuencias habladas de OpenSubtitles.
   - Construir un prototipo de normalizador/lematizador y probarlo sobre 3 artículos reales de *DR Ligetil* y 1 transcripción de *Dansk i ørerne*.
   - **Criterio de éxito:** ≥ 96 % de los tokens reales resueltos a `COR ID` + IPA correcta (incluyendo descomposición básica de compuestos).
2. **Prueba 0.2 · Voces danesas + Grabación semilla de HVPT**
   - Generar 15 frases danesas (velocidad cuidada y natural) y 10 pares mínimos (*hun/hund*, *hel/hæl*, *fin/Fyn*, *mad/mat*, etc.) en **ElevenLabs** y **Azure Speech**.
   - Validarlo en 20 minutos con 1–2 amigos daneses en Copenhague: comprobar si el *stød* y la *d* blanda suenan auténticos.
   - **Bonus clave:** grabar directamente con 3–5 amigos daneses un primer lote de 15–20 pares mínimos reales (audio limpio desde el móvil). Con 15 minutos por amigo tienes un banco HVPT superior a cualquier TTS.
3. **Prueba 0.3 · Alineación forzada de audio auténtico**
   - Ejecutar `WhisperX` + `CoRal-project/roest-wav2vec2` (o `syvai/danish-char-aligner`) sobre un clip de 2 minutos de *Dansk i ørerne*.
   - **Criterio de éxito:** marcas de tiempo frase a frase y palabra a palabra con error < 150 ms.

---

## Currículo de Arranque A0 (solución al *cold-start*)

Como partes desde **nivel 0**, las primeras 4 semanas siguen un currículo escalonado en lugar de forzar cobertura 95–98 % sobre 0 palabras:

- **Semanas 1–3 · Bloque A0 (0 → 180 nodos: 130 lemas + 30 chunks + 20 contrastes/números):**
  - **Calibración del oído (4 min/día):** primeros 6 contrastes con voces reales (*stød*, *blødt d* explicado correctamente con punta de lengua tras dientes inferiores, `i/y`, `e/ø`, `æ/a`, consonantes debilitadas) + números 0–20.
  - **12 Micro-diálogos de supervivencia en Copenhague:** saludos, panadería (*Hos bageren*), café, supermercado, transporte/metro, universidad, pedir repetición/ayuda, horarios y precios.
  - Cada micro-diálogo pre-introduce 8–12 nodos clave con audio → escucha sin texto → escucha con texto + traducción ocultable → **shadowing frase a frase**.
  - **Repaso diario:** recuperación activa real (oír frase → recordar significado → revelar y marcar `Again / Good`), nunca opción múltiple. Al superar 5–7 días de estabilidad se desbloquea el ejercicio de **hueco con audio**.
- **Semanas 4–8 · Bloque A1 (180 → 600 nodos):**
  - Entran las **historias graduadas seriadas** (con personajes recurrentes para reciclar vocabulario al 92–96 % sobre nodos conocidos + en aprendizaje).
  - Se activan las **respuestas escritas breves** (1–3 frases sobre la historia) con **feedback LLM inmediato**.
  - Entrenador de números 20–100 (sistema base-20), horas y precios solo por audio.
- **Mes 3+ · Puente A2 → B2 / Prøve i Dansk 3 (600 → 3.000+ nodos):**
  - **Importador de contenido auténtico:** artículos de *DR Ligetil*, episodios de *Dansk i ørerne*, textos de tu máster/trabajo o subtítulos, ordenados por tu cobertura real.
  - Misiones de conversación guiadas (texto primero, voz tras validar ASR con tu propia voz).

---

## Fase 1 · Vertical Slice: Core + Lector + SRS + Sync (2–3 semanas)

**Meta:** estudiar 20 minutos al día en iPhone y PC con datos sincronizados y offline-first.

- Inicializar monorepo (`Bun` workspaces + `packages/core` + `packages/lang-da` + `packages/db` + `apps/web` + `apps/api`).
- Implementar `packages/core`:
  - Esquema del Grafo de Conocimiento (LKG), Event Log y proyecciones.
  - Motor `ts-fsrs` binario con soporte de **repasos implícitos** y tests unitarios exhaustivos.
  - Planificador dinámico de sesión (4 Hebras adaptativas + modo rescate de 2 min).
- Implementar `apps/api` (Hono + Drizzle + Postgres + Auth + Cloudflare R2) con los endpoints `/api/sync/push` y `/api/sync/pull`.
- Implementar `apps/web` (PWA responsive móvil + desktop, Dexie offline-first):
  - Pantallas: **Hoy**, **Sesión** (recuperación activa + hueco con audio), **Biblioteca**, **Lector** (audio sincronizado, texto ocultable, *consultar ≠ fallar*, notas fonéticas verificadas), **Progreso**.
- Cargar el **Bloque A0 inicial** (primeros 6–12 micro-diálogos revisados con un nativo).

**Puerta de salida:** 7 días seguidos haciendo la sesión completa entre iPhone y PC, incluyendo uso offline.

---

## Fase 2 · Laboratorio de Oído y Shadowing (2 semanas)

**Meta:** atacar directamente el mayor cuello de botella del danés.

- Módulo enchufable `Oído` dentro de `packages/lang-da`:
  - **HVPT adaptativo:** pares mínimos con las voces reales grabadas (y selección priorizada de los contrastes con menor acierto/mayor latencia).
  - **Modo Shadowing en el Lector:** reproducción en bucle frase a frase, cambio entre audio cuidado y natural, grabación rápida de voz y comparación directa.
  - **Dictado progresivo:** de completar la palabra reducida a transcribir la frase entera.
  - **Entrenador de números base-20, horas y precios** (generación paramétrica en `lang-da`).

**Puerta de salida:** mejora medible en acierto sobre los 6 primeros contrastes fonéticos tras 2 semanas de uso.

---

## Fase 3 · Producción con Feedback Inmediato + Ingesta de Contenido Real (2–3 semanas)

**Meta:** cerrar el ciclo completo de las 4 Hebras y romper el techo del contenido sintético.

- **Producción escrita con feedback inmediato:** endpoint `/api/feedback/writing` en `apps/api` (corrección concisa en segundos: versión natural, explicación breve del error en español, y detección de estructuras/nodos para reforzar). Si estás offline, se guarda en cola y se corrige automáticamente al reconectar.
- **Tutor contextual en el Lector:** botón opcional «¿Por qué aquí dice X?» que explica una estructura gramatical concreta en contexto sin salir de la frase.
- **Importador de contenido auténtico:** pegar URL/texto (p. ej. *DR Ligetil*) o subir audio + transcripción (*Dansk i ørerne*), ejecutar tokenización COR + alineación forzada (`services/pipeline`), mostrar cobertura real e incorporar al lector.

---

## Fase 4 · Validación Real (4 semanas) → Voz y Segundo Idioma

- **4 semanas de uso diario real** (20–30 min/día) registrando métricas objetivas:
  - Retención real vs. predicha por FSRS (y optimización de pesos FSRS con tu historial).
  - Test mensual de comprensión sobre un audio danés auténtico no visto.
  - Simulacro de *Prøve i Dansk 1* como primer hito externo.
- **Siguientes expansiones (solo tras cruzar la puerta de las 4 semanas):**
  - Probar `CoRal Røst v3` / `ElevenLabs Scribe` con tu voz de estudiante → si funciona bien, activar **misiones orales guiadas** (panadería, médico, universidad, formato oral PD1–PD3).
  - Validar la arquitectura multi-idioma creando un segundo `LanguagePack` ligero.
  - Pulir onboarding, cuentas y despliegue público si decides abrirlo a otros estudiantes.
