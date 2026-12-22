# Estado de Klang

Actualizado el 10 de diciembre de 2026.

## Objetivo y punto de partida

Klang es una app personal para aprender danés desde A0 en PC y en iPhone, con progreso local, sincronización entre dispositivos y una arquitectura ampliable a otros idiomas. El objetivo de la primera fase es sostener una sesión diaria de unos 20 minutos.

**La Fase 1 tiene un flujo de estudio funcional. Su validación de uso real sigue abierta.** El usuario probó el audio inicial, pidió sustituir la voz robótica del navegador y confirmó que los nuevos clips mejoraron mucho la escucha. Después pidió un control de velocidad para practicar los pasajes difíciles. Esas dos mejoras ya están integradas.

## Qué hay disponible

- **Aplicación local-first.** Hoy, Sesión, Biblioteca, Lector, Oído y Progreso. La web usa React, Vite, IndexedDB con Dexie y un service worker para la compilación de producción. Hay importación manual de texto danés, consulta de vocabulario, grabación de voz para practicar y copia del progreso en JSON. [Rutas de la aplicación](../apps/web/src/router.tsx) · [Service worker](../apps/web/src/sw.ts)
- **Motor de aprendizaje.** Grafo de vocabulario y gramática, historial de eventos, repaso FSRS con recuperación activa, planificación diaria y modo rescate. El paquete danés contiene cinco diálogos A0, vocabulario y expresiones, notas gramaticales, contrastes fonéticos y números de 0 a 99. [Motor](../packages/core/src/index.ts) · [Paquete danés](../packages/lang-da/src/pack.ts)
- **API.** Hono con SQLite persistente por defecto y PostgreSQL opcional mediante Drizzle. Incluye sincronización idempotente por identificador de evento, intercambio de textos importados y corrección de escritura en `POST /api/feedback/writing`, tutor contextual e importación de artículos y audio, descritos en la [Fase 3](#fase-3--producción-con-feedback-y-contenido-real). Sin credenciales de los proveedores, la corrección y el tutor usan las reglas locales del paquete danés. [Rutas de la API](../apps/api/src/app.ts) · [Configuración de ejemplo](../.env.example)
- **Audio A0.** Supertonic 3 aporta los MP3 de los diálogos, el vocabulario, los números y los componentes de horas y precios. Oído cuenta con la grabación nativa «hun / hund» para practicar el *stød*. Los textos importados sin archivo de audio pueden usar la voz danesa del dispositivo. [Corpus inicial](../packages/lang-da/src/seed/a0-pack.ts) · [Créditos de audio](../apps/web/public/audio/da/creditos.txt)
- **Velocidad.** Lector, ficha de vocabulario, Sesión y Oído comparten el ajuste de 0,7×, 0,8×, 0,9× o 1,0× y lo guardan en cada dispositivo. En los MP3 cambia durante la reproducción y conserva la posición y el tono. La voz del dispositivo toma el ajuste al empezar cada frase o repetición. [Reproductor](../apps/web/src/audio/playback.ts) · [Investigación y decisiones](../README.md#velocidad-de-escucha)

## Evidencia de verificación

- El 7 de diciembre de 2026, `bun run typecheck` pasó en los cinco paquetes y `bun run test` pasó las 16 pruebas. `bun run build` generó la web, el manifiesto y el service worker con 218 recursos en precaché. Vite avisó de un bloque JavaScript minificado de 670 kB.
- La prueba de integración en Windows pasó con dos perfiles Chromium 158, con dos perfiles WebKit 27.2 y con la combinación WebKit móvil y Chromium de escritorio. En cada ejecución se sirvió la compilación de producción con la API real y SQLite en memoria. Los dos perfiles independientes empezaron con el historial vacío.
- En el perfil móvil se cortó la red tras activar la caché y se abrió la app de nuevo. La sesión estándar A0 llegó a **Hecho por hoy** tras el par mínimo, el diálogo, una respuesta escrita guardada localmente y el *shadowing* con MP3. Los 56 eventos pendientes seguían en IndexedDB al cerrar y reabrir sin red. La primera sesión ofreció cuatro bloques y 16 minutos previstos porque todavía no había tarjetas vencidas. La meta de uso del plan ronda los 20 minutos.
- Al reconectar el perfil móvil se enviaron automáticamente los 56 eventos. El perfil de escritorio los recibió con **Progreso → Sincronizar ahora**, mostró el bloque de repaso y añadió 77 eventos en otra sesión, incluidos ocho repasos de las tarjetas incorporadas desde el móvil. Después de sincronizar en ambos sentidos, los dos perfiles y la API tenían los mismos 133 eventos únicos. Repetir la sincronización conservó el total. Un PC que ya está abierto puede usar el botón para recibir cambios de inmediato. [Sincronización en la app](../apps/web/src/state/LearnerProvider.tsx)
- Las pruebas previas de audio comprobaron en Chromium y WebKit la reproducción offline, el cambio de velocidad dentro de un clip, la continuidad entre frases y la persistencia del ajuste. La ejecución del 7 de diciembre verificó además la reproducción de audio dentro de la sesión sin red.
- Chromium también grabó y reprodujo una toma de *shadowing* sin red con un micrófono simulado. Quedan por observar el permiso y el comportamiento del micrófono físico en iOS. [Grabación en la app](../apps/web/src/audio/speechEngine.ts)

## Cierre de la Fase 1 en iPhone y PC

**Puerta abierta.** Faltan siete días consecutivos de uso real con la sesión estándar completa cada día, repartidos entre iPhone y PC e incluyendo al menos una sesión completa sin red en el iPhone. Se conserva el criterio del plan vigente. La propuesta original orienta la prueba hacia el uso desde la pantalla de inicio, el trabajo sin conexión y la conservación del historial. Su piloto de cuatro semanas con medición de escucha corresponde a una validación posterior. [Plan vigente](02-plan-de-implementacion.md) · [Diseño de referencia](../aprender-danes/resumenes/03-diseno-del-sistema-resumen.md) · [Validación de referencia](../aprender-danes/resumenes/02-plan-siguientes-pasos-resumen.md)

1. **Instalación.** Servir la compilación de producción por HTTPS en una dirección accesible desde el iPhone, con un certificado de confianza para iOS y `/api` dirigido a la misma API persistente que usa el PC. Abrir en Safari con red, añadir Klang a la pantalla de inicio y abrirla desde el icono. Anotar modelo, versión de iOS, navegador del PC y URL de la prueba.
2. **Audio y micrófono.** Desde la app instalada, tocar para iniciar un MP3, cambiar la velocidad durante la reproducción y comprobar que la frase continúa. En *shadowing*, conceder permiso, grabar unos segundos y reproducir la toma. Anotar por separado cualquier problema de arranque, continuidad, permiso o reproducción.
3. **Sesión sin red.** Tras preparar la caché, activar modo avión y comprobar que el Wi-Fi está apagado. Cerrar y abrir desde el icono, iniciar **Hoy → Empezar** y terminar todos los bloques ofrecidos hasta **Hecho por hoy**. Comprobar que suenan los clips A0. Abrir **Progreso**, anotar los eventos pendientes y comprobar que siguen ahí después de cerrar y volver a abrir sin red.
4. **Sincronización.** Volver a conectar con Klang abierto y comprobar que los pendientes del iPhone bajan a cero. En el PC, usar **Progreso → Sincronizar ahora** si estaba abierto y verificar un cambio identificable de esa sesión, como las tarjetas añadidas o los repasos. Tras estudiar en el PC, comprobar que el iPhone recibe su progreso. Si hace falta confirmar que una actividad llegó una sola vez, comparar sus identificadores en las copias JSON de ambos.
5. **Semana de uso.** Anotar cada día el dispositivo, la conectividad, si apareció **Hecho por hoy**, los minutos mostrados y el resultado de sincronización. El resumen de sesión es transitorio y el historial guarda eventos por actividad. La anotación diaria deja constancia de que se terminó la sesión estándar. El modo de rescate sirve para mantener el hábito y queda fuera de este recuento. [Resumen de sesión](../apps/web/src/pages/SessionPage.tsx) · [Exportación del historial](../apps/web/src/pages/ProgressPage.tsx)

| Día | Fecha | Dispositivo y conexión | Hecho por hoy y minutos | Evidencia de sincronización e incidencias |
| --- | --- | --- | --- | --- |
| 1 | — | — | — | — |
| 2 | — | — | — | — |
| 3 | — | — | — | — |
| 4 | — | — | — | — |
| 5 | — | — | — | — |
| 6 | — | — | — | — |
| 7 | — | — | — | — |

Al completar el registro, revisar los resultados para cerrar la fase. La implementación de Oído y *shadowing* avanzó con la prueba de uso real en iPhone aún pendiente. [Hoja de ruta](02-plan-de-implementacion.md)

## Fase 2 · Laboratorio de Oído y Shadowing

- **Oído adaptativo.** La práctica y el plan diario priorizan los contrastes nuevos, los de menor acierto y, en caso de empate, los de mayor latencia media. La práctica alterna el locutor cuando hay grabaciones de varias voces. Cada intento registra contraste, par, locutor, acierto y tiempo de respuesta. [Oído](../apps/web/src/pages/EarPage.tsx) · [Planificador](../packages/core/src/planner/session.ts)
- **Dictado y números.** El paquete danés incluye 12 frases con un hueco que puede convertirse en una transcripción completa, y 5 modos de escucha que incluyen horas de reloj y precios en coronas y øre. Los resultados del dictado se guardan y sincronizan entre dispositivos. [Dictados](../packages/lang-da/src/phonology/dictation.ts) · [Ejercicios numéricos](../packages/lang-da/src/numbers/listening.ts)
- **Shadowing.** El Lector ofrece repetición por frase con una pausa entre vueltas, captura de voz y escucha alternada de la toma y el modelo. Las 29 frases semilla tienen una segunda versión sintética de ritmo cuidado. La velocidad de reproducción se puede aplicar a cualquiera de las dos versiones. [Lector](../apps/web/src/pages/ReaderPage.tsx)

Pasaron la comprobación de tipos, 20 pruebas y la compilación con 252 recursos en precaché. En Chromium y WebKit se probaron sin red los pares mínimos, ambos niveles de dictado, horas, precios y el bucle con las dos versiones de audio. Los resultados del dictado llegaron a un segundo perfil tras reconectar. Chromium también grabó y reprodujo una toma con micrófono simulado.

**La salida de la Fase 2 sigue pendiente.** El banco actual contiene una voz nativa para *stød*. Quedan por incorporar voces adicionales para *stød* y grabaciones de los otros cinco contrastes. Cada par requiere sus dos clips del mismo hablante y una autorización o licencia que permita distribuirlos, con la procedencia registrada en los créditos. [Banco de contrastes](../packages/lang-da/src/phonology/contrasts.ts) · [Créditos](../apps/web/public/audio/da/creditos.txt)

**Oído → Medición a 14 días** usa los primeros diez intentos de cada contraste como referencia y reúne diez intentos comparables a partir de dos semanas después, con la misma distribución de pares y locutores. Con el banco completo, registrar el resultado antes y después en los seis contrastes y comprobar también el bucle, los clips A0 y la grabación en el iPhone instalado. [Criterio de salida](02-plan-de-implementacion.md)

## Revisión de la Fase 2

El 8 de diciembre de 2026 se revisó el código de la Fase 2 y se corrigieron estos fallos:

- **Sincronización con historiales largos.** La subida mandaba todos los eventos pendientes en una sola petición, y la API rechaza más de 500. Tras unas nueve sesiones sin red, o al importar una copia JSON, la sincronización quedaba bloqueada. Ahora se envían por lotes. La descarga entregaba como máximo 1000 eventos pero movía el cursor al último evento del servidor, así que un dispositivo nuevo perdía el resto. Ahora la API pagina, el cursor avanza solo hasta el último evento entregado y se guarda por idioma. [Motor de sincronización](../apps/web/src/sync/syncEngine.ts) · [Almacén de la API](../apps/api/src/store.ts)
- **Bloque de Oído de la sesión.** Con un solo par grabado ofrecía un único ensayo para un bloque de 2 a 4 minutos. Ahora prepara tres ensayos por minuto, con un mínimo de seis, y alterna contrastes y voces cuando hay más de una. La palabra objetivo se sortea en cada ensayo. [Ronda de percepción](../apps/web/src/audio/minimalPairs.ts)
- **Pares mínimos mal clasificados.** «men / mænd» estaba en el contraste e/æ, pero las dos palabras tienen [ɛ] y solo difieren en el *stød*: pasa al contraste de *stød* y en e/æ entra «le / læ». «ved / hvid» estaba en *blødt d*, pero las dos terminan en d blanda: se sustituye por «glad / glat». También se quitó una voz sintética sin archivos del par «so / sø». Ninguno de estos pares tenía grabaciones, así que la práctica actual no cambia; cambia la lista de lo que falta grabar. [Banco de contrastes](../packages/lang-da/src/phonology/contrasts.ts)
- **Repaso cortado.** Una palabra de un texto importado añadida al repaso no tenía ficha en el léxico. Cuando le tocaba, la sesión mostraba «Sin tarjetas pendientes» y saltaba el resto del bloque, y las tarjetas nuevas van primero. Ahora esas palabras tienen nodo propio y la sesión omite cualquier tarjeta sin ficha en vez de cortar el bloque.
- **Sesión abierta directamente.** Al recargar la sesión o reabrir la app en esa pantalla, el plan se fijaba antes de leer el historial del dispositivo y salía sin repasos. Ahora espera a que el historial esté cargado. [Sesión](../apps/web/src/pages/SessionPage.tsx)

Sigue pendiente la salida de la Fase 2 descrita arriba: grabaciones nativas de los otros contrastes y la medición a 14 días.

## Fase 3 · Producción con feedback y contenido real

- **Escritura con corrección inmediata.** `POST /api/feedback/writing` devuelve la forma corregida, una alternativa natural, una explicación breve en español, la lista de errores, las notas gramaticales relacionadas y las palabras que conviene reforzar. Esas palabras salen de los fragmentos corregidos y el alumno decide si las añade al repaso. Con `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` u `OPENAI_API_KEY` responde un modelo con salida JSON validada. Sin claves, o si el proveedor falla, responde una revisión local por reglas (orden V2, en/et, presente en -r y æ/ø/å) que la app presenta como tal. La ruta anterior `/api/ai/feedback` sigue respondiendo para las copias instaladas de la versión previa. [Proveedores](../apps/api/src/ai.ts) · [Revisión local](../packages/lang-da/src/production/review.ts) · [Práctica de escritura](../apps/web/src/components/WritingPractice.tsx)
- **Cola sin conexión.** Cada respuesta se guarda primero como evento. Si el servidor no responde, queda pendiente. Al reconectar, el dispositivo que la escribió pide la corrección y la guarda como un evento aparte que se sincroniza con el resto. Si ese dispositivo no vuelve en 24 horas, cualquier otro puede pedirla. Progreso muestra el historial de escritura y los pendientes. [Estado del alumno](../apps/web/src/state/LearnerProvider.tsx)
- **Tutor en el Lector.** Al tocar una palabra, la ficha ofrece «¿Por qué aquí dice X?» con la frase a la vista. `POST /api/tutor/explain` usa el modelo configurado con el análisis local como apoyo. Sin red o sin claves, explica con el paquete danés: V2 en afirmaciones y preguntas, modal + infinitivo, sufijo definido, presente, expresiones fijas, compuestos y partículas. Las respuestas de un modelo se guardan en el dispositivo para consultarlas sin red. [Tutor local](../packages/lang-da/src/grammar/tutor.ts) · [Panel](../apps/web/src/components/TutorPanel.tsx)
- **Importador.** **Biblioteca → Importar danés real** acepta texto pegado, una URL o un audio con su transcripción, y muestra la cobertura antes de guardar. La URL la descarga la API y extrae el artículo. Solo acepta direcciones públicas http o https, revisa cada redirección y corta a los 3 MB o 10 segundos. La división en frases respeta abreviaturas, horas y fechas. Las palabras fuera del léxico cuentan como desconocidas y se marcan en el Lector; los nombres propios y las cifras quedan fuera del cálculo. El alumno puede guardar su propia glosa de una palabra y añadirla al repaso. Los textos importados con la versión anterior se vuelven a etiquetar una vez. [Diálogo de importación](../apps/web/src/components/ImportDialog.tsx) · [Descarga de artículos](../apps/api/src/importer.ts) · [Tokenización](../packages/lang-da/src/import/text.ts)
- **Audio importado.** El episodio se guarda en el dispositivo y en la API, hasta 40 MB. Los demás dispositivos lo descargan una vez y lo conservan para usarlo sin red. Cada frase suena desde su tramo de la grabación. Los tiempos empiezan estimados por la longitud de cada frase. **Lector → Ajustar tiempos** permite corregirlos tocando al empezar cada frase, también a velocidad reducida. [Editor de tiempos](../apps/web/src/components/TimingEditor.tsx)

**Verificación del 8 de diciembre de 2026.** `bun run typecheck` pasó en los cinco paquetes y `bun run test` pasó 55 pruebas. `bun run build` generó el service worker con 252 recursos en precaché y el mismo aviso de Vite sobre el tamaño del bloque JavaScript. Una prueba de navegador con Chrome 158 sobre la compilación de producción y la API con SQLite en memoria, sin claves de IA, superó sus 17 comprobaciones sin errores de consola. Cubrió:

- la importación con vista previa de cobertura, la glosa propia con alta en repaso y los nombres propios fuera de la cobertura;
- el tutor en un diálogo semilla y la corrección inmediata;
- una respuesta escrita sin red y corregida sola al reconectar;
- un audio importado, la reproducción de una frase y el ajuste de tiempos;
- el repaso de la palabra importada con su glosa en una sesión abierta directamente, y 12 ensayos en el bloque de Oído;
- la llegada a un segundo perfil de tamaño móvil del texto, la glosa, los tiempos, el audio y las dos correcciones.

La API también importó `https://example.com/` y rechazó una dirección local. Las pruebas con proveedores simulados comprueban la petición a Anthropic (`claude-haiku-5-5`, versión de API `2026-10-21`, esquema JSON y sin `temperature`) y la vuelta a las reglas locales ante una respuesta inválida. **No se ha hecho ninguna llamada real a Gemini, Anthropic ni OpenAI.**

**Pendiente en la Fase 3.**

1. **COR y alineación forzada.** El plan prevé tokenizar con COR y alinear con WhisperX en `services/pipeline`. Dependen de las pruebas 0.1 y 0.3 de la Fase 0, que siguen sin hacerse. Mientras tanto, la importación usa el léxico A0 y los tiempos se ajustan a mano. [Fase 0](02-plan-de-implementacion.md)
2. **Proveedor real.** Poner una clave en `.env`, escribir varias respuestas A0 y comprobar la calidad y la latencia de la corrección y del tutor. Los modelos por defecto se cambian con `GEMINI_MODEL`, `ANTHROPIC_MODEL` y `OPENAI_MODEL`. [Configuración de ejemplo](../.env.example)
3. **PostgreSQL.** El audio importado usa la tabla nueva `media_files`. Con `DATABASE_URL`, ejecutar `bun run --cwd packages/db db:push` antes de arrancar la API.
4. **iPhone.** Igual que en las fases anteriores, falta probar en el iPhone instalado la importación de audio desde Archivos, el ajuste de tiempos al tacto y la cola de escritura en modo avión.

Límites conocidos: la API comprueba la dirección de una URL al resolverla, pero la descarga la resuelve otra vez, así que no detecta un cambio de DNS entre los dos pasos. Para un servidor personal es suficiente. La copia portátil (`klang-backup-v2`) incluye el audio importado con verificación SHA-256 antes de escribir nada.

## Mejoras de la investigación del 10 de diciembre de 2026

En la rama `mejoras-investigacion` se han implementado los 16 bloques del [plan de mejoras](superpowers/plans/2026-12-10-mejoras-de-la-investigacion.md) derivados de [docs/03-investigacion-de-mejoras.md](03-investigacion-de-mejoras.md):

1. **Bloque 1 (cinco correcciones base).** Minutos activos por unidad sin doble conteo en eventos nuevos y legados; estados de unidad (`omitida`, `practicada`, `demostrada`) con comprobación de 3 ítems en «Ya lo sé» y meta semanal compartida; banda `unassessable` para textos sin palabras evaluables; hitos oficiales corregidos (PD1: A1 escrito / A2+ oral, con enlace a `danskogproever.dk`); y copia portátil `klang-backup-v2` con audio importado verificado por SHA-256.
2. **Bloque 2 (misión «En la panadería»).** Planificador de misiones con material reservado para los días 7 y 14, 10 conversaciones en 4 voces sintéticas (voces de evaluación aisladas de la práctica) y pantalla dedicada `/mission/$missionId`.
3. **Bloque 3 (Hoy y reanudación).** Guardado y sincronización del avance exacto de cada unidad (paso, ejercicio, frase y borrador, conservando borradores concurrentes de otros dispositivos en `otherDraft`), más la acción principal de Hoy con chips de contexto (`listen` / `speak` / `text_only`) y presupuesto único de tiempo.
4. **Bloques 4 y 5 (bienvenida, nivel y hábito flexible).** Bienvenida de 90 segundos (`/welcome`), prueba de nivel opcional (`/placement`), semana ligera automática tras una pausa y exportación de recordatorio diario en `.ics`.
5. **Bloques 6 y 7 (escritura y repaso transparente).** Reescritura de memoria con 3 niveles de pistas graduadas, seguimiento diferido a los 3 días para `word_order`/`gender`/`inflection`, explicación de «¿Por qué ahora?» en repaso, pistas (`Rating.Hard`), cambio de ejemplo, suspensión/reactivación de tarjetas, previsión de 7 días y simulación de carga por retención objetivo.
6. **Bloque 8 (ficha conectada y confusiones).** Frase de origen de la palabra, forma vista, palabras relacionadas y mini-práctica en línea para pares `confuses_with`.
7. **Bloques 9 y 10 (oído, comprensión global y pronunciación local).** Separación entre material practicado e inédito (`reservedForTest`) en Oído y guion `scripts/normalize-recordings.ts` (−16 LUFS); pausa configurable entre frases (0/1/2/4 s), posición guardada, notas de reducción y preguntas de comprensión global en el Lector; modo «Compra» con rectificación de precio; y tabla local `takes` (Dexie v4, nunca sincronizada) para guardar y comparar la primera y última toma por aspecto articulatorio.
8. **Bloque 11 (biblioteca, subtítulos y disponibilidad sin red).** Colecciones de frases (`sentence_saved`) y filtros de biblioteca; parser SRT/VTT (`parseSubtitles`) y lematizador morfológico danés (`lemmatizeDanish`, `inferredLemma`); descarga de audio sin red por unidad en caché `klang-audio-offline-v1` (service worker `CacheFirst` + rangos) y panel «Estado del dispositivo» con estimación de cuota y almacenamiento persistente.
9. **Bloques 12 y 13 («Voy a salir», pruebas y tándem/profesor).** Pantalla `/outing` con hojas de frases rápidas y registro de salidas que alimenta Hoy; `/exam` con tres tareas por destreza, autoevaluación por rúbrica y carpeta de evidencias; y exportación Markdown+JSON + importación de observaciones humanas (`tutor_observation`) visibles en Hoy.
10. **Bloque 14 (contenido A1).** Módulo 4 (`M3`: 6 unidades cotidianas — supermercado, médico, vivienda, estudios, trabajo y citas — con ~55 nodos nuevos y audio generado) y miniserie graduada de 3 episodios («Nøglen i Nørrebro») con palabras esenciales y continuidad.
11. **Bloque 15 (accesibilidad, privacidad e interrupciones).** Tamaño de texto (100/115/130 %) y espaciado amplio en el dispositivo, prueba estática de nombres accesibles en botones de icono, modo «Solo local» para escritura y tutor, avisos de contenido (`content_issue_reported`), ficha editorial de clips (`DANISH_CLIP_CREDITS`) y pausa automática al ocultarse la pestaña o cambiar la salida de audio con botón «Seguir desde la frase N».
12. **Bloque 16 (rendimiento, contrato multiidioma y emparejamiento).**
    - **Benchmark de proyección** (`bun run scripts/bench-projection.ts`, medido el 10/12/2026):
      - `1 000` eventos: **7,5 ms**
      - `10 000` eventos: **56,6 ms**
      - `50 000` eventos: **254,5 ms** (por debajo del umbral de 500 ms; no requiere optimización prematura).
    - **Contrato multiidioma.** Validado en `packages/core/tests/language-contract.test.ts` con un paquete ficticio («Solari») que recorre importación, cobertura, repaso, curso, Hoy, revisión escrita local y misiones sin tocar `lang-da`.
    - **Inventario de supuestos daneses fuera de `packages/core`:**
      - `apps/web/src/state/LearnerProvider.tsx` carga `danishPack` por defecto y el identificador de usuario `personal-default`.
      - `apps/web/src/components/Layout.tsx` muestra la insignia `DA` en la barra lateral.
      - `apps/web/src/pages/EarPage.tsx` enlaza `/audio/da/creditos.txt` y textos de pista en español sobre sonidos daneses.
      - `apps/web/src/components/ImportDialog.tsx` menciona ejemplos daneses (`DR Ligetil`, `Dansk i ørerne`).
      - `apps/api/src/app.ts` registra `DEFAULT_PACKS = { [danishPack.id]: danishPack }`.
    - **Emparejamiento revocable.** `POST /api/devices/pair-code` (solo token maestro, 8 caracteres, 10 min), `POST /api/devices/pair`, `GET /api/devices` y `DELETE /api/devices/:id`, con hashes SHA-256 en SQLite y PostgreSQL (`pairing_codes`, `paired_devices`) y controles en **Progreso**.

13. **Bloque de confianza (22/12/2026).**
    - En «Solo local», las frases que escribe el alumno tampoco se sincronizan, ni siquiera si después cambia de modo. Lo que ya se había enviado sigue en el servidor.
    - Borrar un texto importado lo retira de los demás dispositivos. Si otro dispositivo lo editó después del borrado, gana la edición. Con PostgreSQL hay que ejecutar `db:push` (tabla `deleted_contents`).
    - El importador rechaza direcciones privadas también en sus formas IPv6, y la API sin token solo escucha en `127.0.0.1`.
    - Las opciones de respuesta salen barajadas y el texto de una conversación espera a su última pregunta.
    - Las unidades, los bloques de lectura y fluidez y las sesiones sin nada hecho quedan como omitidos y no cuentan para la racha. Una palabra consultada no cuenta como conocida hasta que se lee sin ayuda o entra en el repaso.

### Pendiente por depender de personas, grabaciones o dispositivos físicos

Estas medidas tienen ya su estructura de datos o herramienta preparada en el repositorio, pero siguen abiertas hasta realizar trabajo fuera del código:

- Grabación de voces humanas nativas adicionales para los 6 contrastes de Oído y las misiones (listo el campo `reservedForTest` y el guion `scripts/normalize-recordings.ts`).
- Revisión lingüística por un hablante nativo del nuevo contenido A1, la miniserie y los precios vigesimales de la misión (`reviewed` en `DANISH_CLIP_CREDITS` y `MinimalPairSpeakerClip`).
- Validación física de una semana en iPhone instalado (PWA, micrófono, modo avión y sincronización real).
- Piloto longitudinal con personas para medir transferencia real en los días 7 y 14.
- Evaluación automática de pronunciación (ASR), cuentas multiusuario y modelo de servicio/cobro (fuera de alcance del uso personal actual).

## Cómo retomar el repositorio

- Desde la raíz, `bun install` y `bun run dev` arrancan la web en `localhost:5173` y la API en `localhost:8787`. Para reproducir las comprobaciones técnicas, usar `bun run typecheck`, `bun run test` y `bun run build`. [README](../README.md)
- El trabajo de las Fases 1 a 3 está en Git, en la rama `fase-3`, hasta que se integre en `master`. Comprobar primero `git status --short` y la rama activa.
- Consultar el [plan](02-plan-de-implementacion.md) y la [arquitectura](01-arquitectura-y-stack.md) para el diseño previsto. Para el comportamiento actual, revisar el código y las pruebas. [La investigación inicial](../aprender-danes/LEEME.md) sirve como referencia y se contrasta con fuentes independientes cuando afecta a una decisión.
