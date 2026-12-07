# Estado de Klang

Actualizado el 7 de diciembre de 2026.

## Objetivo y punto de partida

Klang es una app personal para aprender danés desde A0 en PC y en iPhone, con progreso local, sincronización entre dispositivos y una arquitectura ampliable a otros idiomas. El objetivo de la primera fase es sostener una sesión diaria de unos 20 minutos.

**La Fase 1 tiene un flujo de estudio funcional. Su validación de uso real sigue abierta.** El usuario probó el audio inicial, pidió sustituir la voz robótica del navegador y confirmó que los nuevos clips mejoraron mucho la escucha. Después pidió un control de velocidad para practicar los pasajes difíciles. Esas dos mejoras ya están integradas.

## Qué hay disponible

- **Aplicación local-first.** Hoy, Sesión, Biblioteca, Lector, Oído y Progreso. La web usa React, Vite, IndexedDB con Dexie y un service worker para la compilación de producción. Hay importación manual de texto danés, consulta de vocabulario, grabación de voz para practicar y copia del progreso en JSON. [Rutas de la aplicación](../apps/web/src/router.tsx) · [Service worker](../apps/web/src/sw.ts)
- **Motor de aprendizaje.** Grafo de vocabulario y gramática, historial de eventos, repaso FSRS con recuperación activa, planificación diaria y modo rescate. El paquete danés contiene cinco diálogos A0, vocabulario y expresiones, notas gramaticales, contrastes fonéticos y números de 0 a 99. [Motor](../packages/core/src/index.ts) · [Paquete danés](../packages/lang-da/src/pack.ts)
- **API.** Hono con SQLite persistente por defecto y PostgreSQL opcional mediante Drizzle. Incluye sincronización idempotente por identificador de evento, intercambio de textos importados y corrección de escritura en `POST /api/ai/feedback`. La corrección dispone de una alternativa heurística local cuando faltan credenciales de los proveedores. [Rutas de la API](../apps/api/src/app.ts) · [Configuración de ejemplo](../.env.example)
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

## Cómo retomar el repositorio

- Desde la raíz, `bun install` y `bun run dev` arrancan la web en `localhost:5173` y la API en `localhost:8787`. Para reproducir las comprobaciones técnicas, usar `bun run typecheck`, `bun run test` y `bun run build`. [README](../README.md)
- Al actualizar este documento, gran parte de la implementación está en archivos sin registrar en Git. Continuar desde la misma copia local o partir de un commit que incluya los cambios pertinentes al crear un *worktree*. Comprobar primero `git status --short`.
- Consultar el [plan](02-plan-de-implementacion.md) y la [arquitectura](01-arquitectura-y-stack.md) para el diseño previsto. Para el comportamiento actual, revisar el código y las pruebas. [La investigación inicial](../aprender-danes/LEEME.md) sirve como referencia y se contrasta con fuentes independientes cuando afecta a una decisión.
