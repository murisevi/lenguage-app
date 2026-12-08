# Revisión QA y de cliente · 8 de diciembre de 2026

Rama: `qa-revision` (creada desde `fase-3`, commit `58b33fe`).

## Cómo se hizo

- Lectura completa del código de `packages/core`, `packages/lang-da`, `apps/api` y `apps/web`.
- Sondas con Bun sobre el paquete danés: palabras sin ficha en los diálogos, enmascarado de huecos, reglas de corrección local y tutor con frases típicas de un alumno A0.
- Recorrido en Chrome 158 con la compilación de producción (`vite preview`) y la API real con SQLite en memoria, en tamaño iPhone (390×844) y escritorio (1366×900): Hoy → Sesión completa → Lector → Biblioteca → Oído → Progreso, más pruebas de doble toque.
- Línea base antes de tocar nada: `bun run typecheck` correcto en los cinco paquetes, `bun run test` 55/55, `bun run build` correcto (252 recursos en precaché).
- La petición a Anthropic de `apps/api/src/ai.ts` se contrastó con la referencia actual de la API: `output_config.format` con `json_schema`, `output_config.effort: 'low'` y `anthropic-version: 2026-10-21` son válidos para `claude-haiku-5-5`. No es un fallo.

Prioridades: **P0** pérdida o bloqueo de datos · **P1** fallo visible para el alumno · **P2** usabilidad y coherencia · **P3** mejora de producto. «Confirmado» indica que se reprodujo en navegador o con una sonda.

---

## P0 · Datos y sincronización

### QA-01 · Un evento inválido bloquea la sincronización para siempre y la app dice «offline»
- **Dónde:** `apps/web/src/sync/syncEngine.ts:248-264` y `:369`; `apps/api/src/app.ts:64-71`; `packages/core/src/contracts/sync.ts`.
- **Qué pasa:** la API valida el lote entero; un solo evento fuera de esquema devuelve 400 para los 500. El cliente captura el error y muestra «offline», así que nunca vuelve a subir nada ni avisa. Vías reales de entrada:
  - la glosa propia no tiene `maxLength` (`NodeInspectorSheet.tsx:237`) y el esquema limita `glossEs` a 300 y `display` a 120;
  - la corrección de un modelo de IA no se recorta: `ModelFeedbackSchema` (`apps/api/src/ai.ts:149-161`) no limita `explanation` (máx. 2000 en el esquema de eventos), `correctedText` (4000), `noteEs` (600) ni `original`/`correction` (400). Una respuesta larga se guarda como `production_feedback` y envenena la cola;
  - **Importar JSON** solo comprueba `eventId` y `kind` (`apps/web/src/db/localDb.ts:177-182`).
- **Propuesta:** validar con `LearningEventSchema` antes de escribir en IndexedDB (`appendEvent`, `enrollNodes`, `completeContentWithImplicitExposures`, importación); recortar en el servidor la salida de la IA a los límites del esquema; que la API acepte los eventos válidos y devuelva los rechazados con su motivo (o que el cliente los aparte en cuarentena) en lugar de rechazar el lote; distinguir en el estado `offline` / `error` / `unauthorized`.
- **Aceptación:** prueba que mete un evento inválido en la cola y comprueba que los demás se suben y que la UI muestra el error con el evento afectado.

### QA-02 · Las preferencias no se sincronizan y cada dispositivo calcula un calendario distinto
- **Dónde:** `apps/web/src/db/localDb.ts:104-114`; `apps/web/src/state/LearnerProvider.tsx:206-209`.
- **Qué pasa:** retención deseada, minutos diarios y nuevos al día viven en `meta` de cada navegador. La proyección FSRS depende de esas preferencias, así que si el iPhone usa 0,90 y el PC 0,85, las mismas tarjetas vencen en días distintos según el dispositivo.
- **Propuesta:** sincronizar las preferencias (por ejemplo un evento `preferences_updated`, gana el más reciente, con esquema Zod y caso en la proyección) y migrar el valor local la primera vez.

### QA-03 · La proyección y el plan se quedan congelados si la app sigue abierta
- **Dónde:** `LearnerProvider.tsx:206-259`; `TodayPage.tsx:54`.
- **Qué pasa:** `projectLearnerState(events, preferences)` se memoiza sin `now`; el plan solo se recalcula al llegar un evento. Una PWA que queda abierta en el iPhone por la noche muestra a la mañana siguiente el plan de ayer, sin tarjetas vencidas, y la fecha de ayer.
- **Propuesta:** un reloj en estado (cada 60 s y en `visibilitychange`/`focus`) que se pase como `now` a la proyección y al plan.

### QA-04 · Un doble toque avanza dos veces (confirmado)
- **Dónde:** `apps/web/src/pages/SessionPage.tsx:391-420` (`submitReview`), `:631-648` («Completar y seguir»), `:741-749` («Terminar sesión»); `ReaderPage.tsx:178-196` y `:501-510`.
- **Qué pasa:** en el recorrido, un doble toque en «Completar y seguir» saltó el bloque **Producir** y llevó directamente a Fluidez. En el repaso, «Bien»/«Otra vez» registra dos repasos de la misma tarjeta y se salta la siguiente. En el Lector, «Marcar como completada» se puede pulsar sin límite y suma minutos cada vez.
- **Propuesta:** guardia de envío en curso (ref) y botones desactivados mientras se guarda; `advanceBlock` idempotente por id de bloque; en el Lector, una sola compleción por visita.

---

## P1 · Fallos visibles para el alumno

### QA-05 · El hueco del repaso de producción se enmascara mal (confirmado)
- **Dónde:** `SessionPage.tsx:422-425`; `packages/lang-da/src/pack.ts:137-143`.
- **Qué pasa:** el hueco se calcula con una regex sin límites de palabra sobre la frase.
  - `da:i` en «Jeg kommer fra Spanien, men jeg bor i København nu.» se muestra como «Jeg kommer fra Span_____en…».
  - La expresión «Jeg vil gerne have…» no aparece literalmente en la frase (lleva «…»), así que no se enmascara y la respuesta queda a la vista; además la respuesta esperada incluye «…», que `normalizeAnswer` no elimina.
- **Propuesta:** enmascarar por posición de token (el token que contiene el nodo, o el tramo de tokens de la expresión), esperar las superficies de esos tokens y quitar «…» en `normalizeAnswer`. Añadir prueba que recorra todos los nodos del paquete.

### QA-06 · Consultar una palabra en el Lector no cuenta como consulta al completar
- **Dónde:** `ReaderPage.tsx:139-176` y `:549-551`.
- **Qué pasa:** `handleTokenClick` registra `node_lookup` pero no añade el nodo a `lookedUpIds`; solo «Añadir al repaso» lo hace. Al completar, las palabras consultadas se registran como entendidas sin ayuda y reciben el refuerzo implícito, que el diseño reserva a las no consultadas.
- **Propuesta:** añadir a `lookedUpIds` el nodo (y sus expresiones) en cada consulta.

### QA-07 · «Nodos nuevos al día» no tiene efecto
- **Dónde:** `packages/core/src/planner/session.ts:283`; `SessionPage.tsx:634-640`; `ReaderPage.tsx:366`; `WritingPractice.tsx:80`.
- **Qué pasa:** `maxNewPerDay` solo se usa para detectar atasco. El bloque Comprender da de alta todas las palabras clave del diálogo (8-9) y el Lector, la corrección y la ficha añaden sin tope. `newEnrolledToday` se calcula y nadie lo usa.
- **Propuesta:** aplicar el tope diario en todas las altas (las sobrantes quedan para el día siguiente o se ofrecen con aviso) y mostrar cuántas quedan hoy.

### QA-08 · «Ya la sé» no saca la palabra del repaso
- **Dónde:** `packages/core/src/srs/engine.ts:336-341`; `planner/session.ts:175-194`.
- **Qué pasa:** la marca cambia el estado a conocida, pero la tarjeta sigue venciendo y apareciendo en el repaso.
- **Propuesta:** excluir de los vencimientos las tarjetas de nodos con `explicitKnownOverride`; al desmarcar, vuelven.

### QA-09 · Palabras de los diálogos semilla sin ficha (confirmado)
- **Dónde:** `packages/lang-da/src/seed/a0-pack.ts`; `ReaderPage.tsx:146-160`; `packages/lang-da/src/grammar/tutor.ts:324-326`.
- **Qué pasa:** «ikke», «om», «land» y «tooghalvtreds» no están en el léxico. Al tocar «ikke» en «På cykel i regnvejr», la ficha dice «Sin significado guardado todavía · palabra de un texto importado», aunque es un diálogo del curso. El tutor responde para «Mikkel» que «no está en el léxico… guarda tu glosa» en lugar de decir que es un nombre propio.
- **Propuesta:** añadir esos nodos con glosa, IPA y audio (el generador `scripts/generate-danish-audio.ts` crea los MP3); para cifras escritas, explicar con el módulo de base 20 (`numbers/base20.ts`); en el tutor, tratar nombres propios como tales. Añadir prueba que falle si una palabra de un diálogo semilla queda sin nodo.

### QA-10 · La ficha del Lector desborda la pantalla del móvil (confirmado)
- **Dónde:** `apps/web/src/components/NodeInspectorSheet.tsx:92`.
- **Qué pasa:** con el tutor abierto, la ficha mide 857 px en una pantalla de 844 y empieza en y = −13: se corta por arriba, no se puede desplazar, tapa toda la lectura y no tiene fondo para cerrarla tocando fuera.
- **Propuesta:** `max-h-[85dvh]` con desplazamiento interno, margen inferior con `env(safe-area-inset-bottom)`, fondo que cierra al tocar, cierre con Escape y deslizar hacia abajo si es sencillo.

### QA-11 · La primera lectura con la voz del dispositivo falla en Chrome
- **Dónde:** `apps/web/src/audio/playback.ts:176-184`.
- **Qué pasa:** `speechSynthesis.getVoices()` devuelve una lista vacía hasta el evento `voiceschanged`; el primer toque en un texto importado muestra «No hay una voz danesa disponible» aunque la haya.
- **Propuesta:** esperar a `voiceschanged` con un tiempo máximo antes de decidir que no hay voz.

### QA-12 · La app instalada en el iPhone no tendrá icono
- **Dónde:** `apps/web/vite.config.ts:281-288`; `apps/web/index.html`; `apps/web/public/` (solo `icon.svg`).
- **Qué pasa:** iOS no usa SVG para la pantalla de inicio y no hay `apple-touch-icon`; Chrome/Android pide PNG de 192 y 512.
- **Propuesta:** generar PNG 180, 192, 512 y una versión *maskable* desde `icon.svg`, enlazar `apple-touch-icon` y declararlos en el manifiesto.

### QA-13 · Un bloque de Oído sin ensayos deja la sesión sin salida
- **Dónde:** `SessionPage.tsx:254`; `planner/session.ts:248-258`.
- **Qué pasa:** si el bloque no tiene ensayos (modo rescate sin contrastes grabados, o un banco vacío), no se pinta nada y no hay botón para seguir.
- **Propuesta:** que el plan no cree bloques vacíos y que la sesión ofrezca «Saltar bloque» si llega uno.

### QA-14 · Importar JSON acepta cualquier cosa
- **Dónde:** `apps/web/src/db/localDb.ts:167-208`; `ProgressPage.tsx:43-57`.
- **Qué pasa:** eventos sin validar (ver QA-01), textos sin `languageId` y preferencias arbitrarias.
- **Propuesta:** validar con Zod, informar de lo que se omitió y por qué.

### QA-15 · Textos o audios que el servidor rechaza quedan pendientes para siempre
- **Dónde:** `syncEngine.ts:266-294`; `LearnerProvider.tsx:191-194`.
- **Qué pasa:** un 400 o 413 al subir un texto importado o un audio no cambia su estado; el contador de pendientes no vuelve a cero y no se explica nada.
- **Propuesta:** marcar el fallo con su motivo, no reintentar errores 4xx y mostrarlo en Progreso.

### QA-16 · Respuestas escritas largas se tratan como «sin conexión»
- **Dónde:** `WritingPractice.tsx:162-173`; `packages/core/src/contracts/sync.ts:238`.
- **Qué pasa:** el servidor rechaza más de 2000 caracteres; el cliente lo muestra como «No hay conexión con el servidor» y la cola lo reintenta en cada reconexión.
- **Propuesta:** `maxLength` con contador y tratar un 4xx como error definitivo con mensaje propio.

### QA-17 · La revisión local dice «Correcto» cuando solo no encontró errores de sus reglas
- **Dónde:** `WritingPractice.tsx:23-25`; `apps/api/src/ai.ts:214-220`.
- **Qué pasa:** el encabezado «Correcto» contradice la explicación («la revisión local solo cubre esas reglas»).
- **Propuesta:** con `local_heuristic` y sin incidencias, mostrar «Sin errores en las reglas revisadas».

### QA-18 · La corrección local tiene huecos y repeticiones (confirmado)
- **Dónde:** `packages/lang-da/src/production/review.ts`; `apps/api/src/ai.ts:214-215`; `packages/core/src/feedback/reinforce.ts`.
- **Qué pasa:**
  - «Hvor du kommer fra?» pasa sin corrección; la pregunta con interrogativo sin inversión es uno de los errores A0 más comunes.
  - La explicación repite palabra por palabra las notas que la lista de incidencias muestra justo debajo.
  - «Para reforzar» incluye palabras que no cambiaron (con «Jeg hedde → Jeg hedder» propone reforzar «jeg»).
- **Propuesta:** regla de inversión tras interrogativo; explicación breve que resuma en vez de duplicar; reforzar solo los tokens que cambian entre original y corrección. Pruebas para cada caso.

### QA-19 · El «día» se cuenta en UTC
- **Dónde:** `packages/core/src/srs/engine.ts:138-144`.
- **Qué pasa:** `newEnrolledToday` usa el día UTC; en España, lo que se estudia entre las 00:00 y la 01:00 (02:00 en verano) cuenta como el día anterior. Afecta al tope de QA-07 y a cualquier cálculo diario.
- **Propuesta:** límites de día locales (pasar el desfase horario o una clave de fecha local a la proyección).

### QA-20 · Al terminar, Hoy ofrece otra sesión completa como si no se hubiera hecho nada (confirmado)
- **Dónde:** `TodayPage.tsx`; `SessionPage.tsx:156-209`.
- **Qué pasa:** tras «Hecho por hoy», Hoy muestra otra sesión de 21 minutos con 8 tarjetas «vencidas» (las recién añadidas). No hay constancia de que la sesión del día se completó, que es justo lo que el plan de validación pide anotar a mano.
- **Propuesta:** registrar la sesión completada (evento o derivado), mostrar en Hoy «Hecho hoy» con minutos y ofrecer «Sesión extra» como opción secundaria.

### QA-21 · La recomendación de la Biblioteca desaparece tras el primer diálogo
- **Dónde:** `apps/web/src/pages/LibraryPage.tsx:294`.
- **Qué pasa:** solo se resalta el elemento 0 si no está leído; al completar el primero no se resalta ninguno.
- **Propuesta:** resaltar el primer elemento no leído (o el que el plan va a usar).

### QA-22 · El contenido A0 se agota y el alumno queda atrapado en A0
- **Dónde:** `planner/session.ts:293-297`; `engine.ts:111-116`; `a0-pack.ts`.
- **Qué pasa:** hay 5 diálogos y 79 nodos. Tras completarlos, el plan repite el primer diálogo cada día. La etapa A1 exige 300 palabras conocidas, más de las que tiene el paquete, así que nunca se sale de A0.
- **Propuesta inmediata:** rotar por el contenido completado hace más tiempo y avisar cuando no queda contenido nuevo, sugiriendo importar.
- **Propuesta de producto (P3, decisión del usuario):** más diálogos e historias graduadas A0-A1 con su audio, y umbrales de etapa coherentes con el tamaño del paquete.

### QA-23 · Las llamadas a la IA pueden tardar más que la espera del cliente
- **Dónde:** `apps/api/src/ai.ts:39` (20 s por proveedor, hasta 3 seguidos); `syncEngine.ts:374` (30 s).
- **Qué pasa:** si el primer proveedor agota su tiempo, el cliente abandona a los 30 s y guarda la respuesta como «sin conexión» mientras el servidor sigue trabajando.
- **Propuesta:** presupuesto total en el servidor por debajo de la espera del cliente (por ejemplo 12 s por proveedor y 25 s en total) y mensaje de «tardando más de lo normal». Revisar los modelos por defecto de Gemini y OpenAI (`gemini-2.5-flash`, `gpt-4o-mini`), que pueden estar desactualizados.

### QA-24 · La API queda abierta a quien conozca la URL
- **Dónde:** `apps/web/src/sync/syncEngine.ts:236`; `apps/api/src/app.ts:41-51`.
- **Qué pasa:** `VITE_API_AUTH_TOKEN` se compila dentro del JavaScript público, así que cualquiera que cargue la PWA lo obtiene. Para usar el iPhone hay que publicar la API por HTTPS; sin token, cualquiera puede gastar las claves de IA y usar el importador de URL. La comparación del token no es de tiempo constante.
- **Propuesta:** límite de peticiones en `/api/feedback`, `/api/tutor` e `/api/import`; exigir token cuando hay claves de IA configuradas; comparar con `timingSafeEqual`; documentar en el README que el token del cliente no es secreto. Cambiar a un emparejamiento por dispositivo es decisión del usuario.

---

## P2 · Usabilidad y coherencia

### QA-25 · Los campos numéricos de Ajustes no dejan escribir
- **Dónde:** `ProgressPage.tsx:195-219`; `TodayPage.tsx:182-187`.
- **Qué pasa:** al escribir «10» en minutos diarios, el primer «1» se convierte en 5 y luego queda «50»; vaciar el campo pone 20; los máximos no se aplican. En «Apuntar minutos», 0 o vacío no hace nada y no avisa.
- **Propuesta:** borrador local y validación al salir del campo o al guardar, con mensaje.

### QA-26 · Textos en inglés y decimales con punto
- **Dónde:** `ProgressPage.tsx:242` (`synced`, `idle`, `offline`), `:59-63` («0.1 h»); `EarPage.tsx:179` («0.0 s»); ruta inexistente (sin `notFoundComponent`, `router.tsx`).
- **Propuesta:** etiquetas en español, `Intl.NumberFormat('es-ES')` y página 404 propia.

### QA-27 · Jerga técnica a la vista del alumno
- **Dónde:** «nodos», «FSRS», «Event Log», «exposición implícita en tu modelo», «chunk», «Ajustes del motor» (`ReaderPage.tsx:194` y `:563`, `NodeInspectorSheet.tsx:125` y `:258`, `ProgressPage.tsx:70-85` y `:191`, `TodayPage.tsx:93`). En Hoy, el bloque Producir dice «Hueco con audio y frase guiada» y en realidad es escritura libre (`planner/session.ts:376-378`).
- **Propuesta:** lenguaje del alumno («palabras», «repaso», «expresión»), descripciones que coincidan con lo que hace cada bloque.

### QA-28 · Salir de la sesión pierde el avance
- **Dónde:** `SessionPage.tsx:223-230`.
- **Qué pasa:** la X sale sin confirmar; al volver (o si iOS recarga la app tras una llamada) la sesión empieza otra vez por Oído.
- **Propuesta:** guardar el bloque y la posición del día y ofrecer «Continuar sesión»; confirmar al salir con trabajo a medias.

### QA-29 · «Ocultar texto» se deshace entero al tocar una frase
- **Dónde:** `ReaderPage.tsx:426-433`.
- **Propuesta:** revelar solo la frase tocada.

### QA-30 · El bloque Comprender muestra siempre la traducción
- **Dónde:** `SessionPage.tsx:598-621`.
- **Qué pasa:** el texto pide «Escucha cada frase primero», pero la traducción está siempre visible y las palabras no se pueden tocar.
- **Propuesta:** traducción tras un toque y palabras consultables como en el Lector.

### QA-31 · Oído: no se puede comparar y el resultado depende solo del color
- **Dónde:** `SessionPage.tsx:279-343`; `EarPage.tsx:131-151`.
- **Qué pasa:** tras responder no hay forma de escuchar cada palabra del par para comparar; en la sesión el acierto o fallo solo se distingue por rojo/verde.
- **Propuesta:** botones «Escuchar hun» / «Escuchar hund» tras responder y texto «Correcto» / «Era «hund»».

### QA-32 · Resumen de sesión pobre y a veces falso
- **Dónde:** `SessionPage.tsx:156-209`.
- **Qué pasa:** muestra «Repaso activo 0/0» aunque no hubo repaso y afirma «sincronizada en segundo plano» también sin red. No dice qué palabras se añadieron, qué se escribió ni los minutos por hebra.
- **Propuesta:** mostrar solo los bloques hechos, el estado real de sincronización y lo aprendido hoy.

### QA-33 · Añadir al repaso una palabra importada sin significado
- **Dónde:** `NodeInspectorSheet.tsx:75-82`.
- **Qué pasa:** la tarjeta luego muestra «Sin significado guardado todavía» como respuesta.
- **Propuesta:** pedir la glosa antes de añadirla.

### QA-34 · Exportar la copia no funciona en el iPhone instalado
- **Dónde:** `ProgressPage.tsx:31-41`.
- **Qué pasa:** `a.download` con un blob no descarga en una PWA de iOS en modo *standalone*.
- **Propuesta:** `navigator.share({ files })` cuando exista y la descarga como alternativa.

### QA-35 · Guardar una importación no maneja errores
- **Dónde:** `ImportDialog.tsx:108-133`.
- **Qué pasa:** si IndexedDB falla (por ejemplo cuota en iOS con un audio de 40 MB), el botón queda ocupado sin mensaje.
- **Propuesta:** `try/catch` con mensaje y restablecer el estado.

### QA-36 · Modales sin accesibilidad básica y un campo prerrellenado
- **Dónde:** `TodayPage.tsx:158-235` (sin `role="dialog"`, sin Escape ni foco), `ImportDialog.tsx` (sin Escape). La fuente aparece rellena con «Dansk i ørerne / calle en Copenhague» (`TodayPage.tsx:33`) y hay que borrarla.
- **Propuesta:** `role="dialog"`, `aria-modal`, Escape, foco inicial y de retorno; usar *placeholder*.

### QA-37 · Detalles del plan diario
- **Dónde:** `planner/session.ts:313` y `:369-382`.
- **Qué pasa:** el bloque Fluidez toma el último texto completado según el orden del paquete, no el más reciente. Con atasco de repasos se quita Comprender pero Producir sigue usando el texto no leído.
- **Propuesta:** usar el completado más reciente y, con atasco, producir sobre un texto ya leído.

### QA-38 · No se pueden borrar ni renombrar textos importados
- **Dónde:** `LibraryPage.tsx`; `apps/api/src/app.ts` (no hay `DELETE`).
- **Propuesta:** borrar (con borrado sincronizado y del audio) y renombrar.

### QA-39 · El importador por URL ignora `<meta charset>`
- **Dónde:** `apps/api/src/importer.ts:421`.
- **Qué pasa:** el juego de caracteres solo se lee de la cabecera HTTP; una página ISO-8859-1 que lo declara en el HTML rompe æ/ø/å.
- **Propuesta:** detectar `<meta charset>` en los primeros bytes.

### QA-40 · Eventos con `deviceId = 'local'`
- **Dónde:** `LearnerProvider.tsx:141`, `:189` y `:263-273`.
- **Qué pasa:** `historyLoaded` no espera al `deviceId`; un evento creado antes de leerlo se guarda con `local`, y la cola de correcciones de ese envío nunca lo reconoce como propio.
- **Propuesta:** incluir el `deviceId` cargado en `historyLoaded`.

---

## P3 · Mejoras de producto

- **QA-41 · Banco de pares mínimos casi vacío.** 1 de 15 pares tiene grabación; 5 de 6 contrastes muestran «Grabación pendiente» y la sesión repite «hun / hund» 12 veces con una sola voz, cuando el entrenamiento perceptivo necesita variedad de voces. **Requiere decisión o acción del usuario:** conseguir grabaciones nativas con licencia, o aceptar voces sintéticas etiquetadas como tales para los contrastes vocálicos mientras tanto.
- **QA-42 · «0 conocidas» durante semanas.** Una palabra cuenta como conocida con 21 días de estabilidad; tras la primera sesión Hoy dice «0 conocidas · 22 en curso». Mostrar niveles intermedios (vista, aprendiendo, aprendida) para que el avance se vea.
- **QA-43 · Hábito.** No hay racha, calendario de días ni recordatorio. El plan de validación pide siete días seguidos y hoy se anotan a mano.
- **QA-44 · Traducción de textos importados.** Las frases importadas no tienen traducción; ofrecer traducción por frase con el proveedor de IA (guardada para usarla sin red).
- **QA-45 · Coherencia de las traducciones semilla.** «Det går nok» se traduce de tres maneras («Seguro que sale bien», «seguro que va bien», «no pasa nada»); el panadero responde «Ja, tak!» a «¿Puedo pagar con tarjeta?», que suena raro.
- **QA-46 · Mayúsculas con significado.** «I» (vosotros) y «De» (usted) van siempre en mayúscula en danés; el tokenizador toma «I» como la preposición «i» y, en textos importados, como nombre propio (`lexicon.ts:255`, `import/text.ts:367-382`).
- **QA-47 · Editor de tiempos.** No compensa el tiempo de reacción al tocar (unos 250 ms), así que las frases empiezan cortadas; no hay ajuste fino por frase (`TimingEditor.tsx:304-312`).
- **QA-48 · Registro de práctica incompleto.** Los ejercicios de números no se guardan y el dictado no suma minutos a ninguna hebra (`NumberListening.tsx`, `engine.ts`). La retención observada incluye los repasos del mismo día y queda inflada (`engine.ts:472`).
- **QA-49 · Rendimiento a largo plazo.** La proyección se recalcula entera con cada evento y cada lectura completada añade unos 30 eventos de exposición; con meses de uso serán decenas de miles en un iPhone. Medir con 50 000 eventos sintéticos y, si hace falta, instantáneas o cálculo incremental. El JavaScript es un bloque de 670 kB y `@tanstack/react-query` está instalado sin usarse.
- **QA-50 · Barra de progreso de la sesión.** El bloque actual siempre aparece al 50 % (`SessionPage.tsx:241`).
- **QA-51 · PostgreSQL.** `listImportedContents` no ordena (SQLite sí, por fecha descendente) (`store.ts:306-314`).
- **QA-52 · Espaciado en el Lector.** En escritorio la puntuación se ve separada de la palabra anterior («Mikkel .»), probablemente por el relleno de los botones de cada palabra. Verificar y ajustar.

---

## Decisiones pendientes del usuario

1. Grabaciones para los contrastes de Oído (QA-41): fuente nativa con licencia o voces sintéticas provisionales.
2. Cuánto contenido A0-A1 nuevo crear y sobre qué temas (QA-22).
3. Cómo se publicará la API para el iPhone y qué nivel de protección hace falta (QA-24).
