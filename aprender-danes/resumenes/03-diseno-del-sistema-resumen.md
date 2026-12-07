# Aprender danés: resumen de la propuesta de diseño del sistema

Fecha: 2026-11-16, actualizado el 2026-11-17. Documento completo con diagrama, tablas y fuentes: https://claude.ai/artifact/CDrztiAWhStDTxHckTHeEe
Maquetas de pantallas: https://claude.ai/artifact/Y17JQhANTDhxzEJRq63qyQ
Documentos previos: `01-investigacion-inicial-resumen.md` y `02-plan-siguientes-pasos-resumen.md`.

## Cambio de objetivo (decisión del usuario, 2026-11-16)

El proyecto es una herramienta personal: sirve para que el usuario aprenda danés y aprenda a programar construyéndola, con el menor coste posible. No se busca rentabilidad ni usuarios externos. Quedan fuera: cuentas, pagos, ligas, estudio de mercado, pruebas con terceros, app nativa. El usuario quiere tener claro el diseño antes de programar.

## Respuestas del usuario (2026-11-17)

- **Programación:** grado en ingeniería del software y máster en curso en ingeniería de computadores. Los hitos 0 a 3 pueden hacerse como un solo bloque; aprender construyendo pasa a significar elegir qué tecnología nueva practicar.
- **Dispositivos:** iPhone y un ordenador con gráfica integrada. Maquetas a tamaño de iPhone (390 × 844); instalar la app en la pantalla de inicio es obligatorio; audio en AAC o MP3; Røst Chatterbox funciona sin GPU pero más lento, así que va en lotes nocturnos o en un cuaderno con GPU gratuita.
- **Revisión nativa:** vive en Copenhague, rodeado de daneses. La revisión deja de ser el coste principal y sus amigos pueden grabar voces, con su permiso, para pares mínimos y frases. Un modo revisor sería posible, pero el usuario decidió dejarlo fuera por ahora.

## Arquitectura

Dos programas separados que se comunican por archivos:

1. **Taller de contenido** (scripts en el ordenador, se ejecuta a mano unas veces al mes): construye la lista de vocabulario, selecciona frases reales, genera y comprueba historias, sintetiza audio y empaqueta.
2. **Paquete de contenido** (archivos estáticos de solo lectura): `manifiesto`, `lexemas`, `frases`, `historias`, `contrastes`, `notas` y una carpeta de audio con un archivo por frase y voz.
3. **App web instalada en el móvil** (sin servidor, funciona sin red): planifica la sesión, presenta ejercicios, registra cada respuesta y calcula el repaso. Datos en la base del navegador.
4. **Copia de seguridad** (archivo exportado): protege el historial y alimenta al taller con lo que el usuario ya sabe, para fabricar el siguiente paquete a su medida.

La IA y la voz sintética solo se usan al fabricar, nunca durante la sesión. Razones: coste, fiabilidad, revisar antes de estudiar, y dos proyectos pequeños con una frontera clara.

## Modelo del aprendiz

- Entidades del paquete: lexema, frase, historia, contraste (pares mínimos), nota de gramática.
- Entidades de la app: tarjeta (lexema × habilidad, con estado FSRS), evento (cada respuesta o exposición), input externo (minutos fuera de la app).
- **El registro de eventos es la única fuente de verdad**; el estado se recalcula reproduciéndolo. Da copia de seguridad en un archivo, cambio de algoritmo sin pérdida, sincronización por unión de registros y optimización de FSRS con el historial propio.
- Maduración de una palabra: encuentro en historia → comprensión de oído (tarjeta) → producción escrita (tarjeta, se abre a los 7 días de estabilidad) → uso libre (solo se cuenta).
- Puntuación automática: fallo = otra vez; acierto con pista o repitiendo audio = difícil; acierto = bien; acierto inmediato = fácil.
- Conocida = tarjeta de comprensión con más de 21 días de estabilidad. Cobertura de un texto = porcentaje de palabras conocidas.
- Parámetros iniciales: retención deseada 0,90; 8 palabras nuevas al día; cobertura objetivo 95-98 %. Todos configurables.

## Sesión diaria (20 min) y ejercicios

Bloques: oído 3 min, repaso 5 min, historia nueva 7 min, producción 3 min, fluidez 2 min. Reglas: tope de repaso (si hay atasco no entran palabras nuevas), equilibrio semanal entre hebras, modo de 2 minutos, aviso cuando falta contenido a nivel.

Ejercicios: par mínimo, oír y entender, hueco con audio, dictado, números, historia (escuchar, leer, tocar), respuesta escrita (corrección en diferido por lotes en el taller), grabar y comparar, relectura rápida.

## Taller: materia prima y cadena

Recursos: listas de frecuencia (subtítulos y prensa), lematizador danés (spaCy o Lemmy), léxico de pronunciación NST (238.000 entradas, CC0), Wiktionary legible por máquina, Common Voice danés (14.317 clips, 300 hablantes, CC0, no republicable), Tatoeba (texto CC BY).

Cadena: lista maestra en tramos de 300 → pares mínimos extraídos del léxico fonético → frases reales primero → historias generadas con control de cobertura (descartar si más del 5 % queda fuera de la lista) → apoyos → audio por frase y voz → empaquetado → revisión.

## Voz

Base: Azure Speech gratuito (500.000 caracteres al mes, voces Christel y Jeppe). Variedad: Røst v3 Chatterbox (modelo danés abierto, local) y Common Voice. ElevenLabs solo si un nativo juzga las voces base demasiado limpias. El danés real (radio, pódcast) no se aloja: se apuntan los minutos como input externo. Reconocimiento de voz aplazado; opción de partida: grabar y comparar.

## Tecnologías y coste

TypeScript + React + Vite; app instalable; IndexedDB con Dexie; ts-fsrs (FSRS v6); taller en Python; texto por lotes; Cloudflare Pages + Access (acceso privado obligatorio por la licencia de Common Voice). Instalar la app en la pantalla de inicio es obligatorio en iPhone (Safari borra datos de webs no instaladas a los 7 días). Sin sincronización al principio.

Coste: 0 $ al mes de operación; menos de 2 $ por tramo de contenido. La revisión nativa ya no es un coste relevante gracias a los amigos daneses del usuario.

## Pantallas

Hoy, Sesión, Biblioteca, Lector, Oído, Progreso (con ajustes y datos). Principios: audio antes que texto, uso con una mano, tocar una palabra equivale a declarar que no se sabe, sin puntos ni rachas durante la sesión.

## Maquetas (2026-11-17)

- **Estilo elegido:** «C · Fachadas de Copenhague», entre tres direcciones (A funcional nórdico, B radio de noche, C fachadas). Extras propuestos (modo revisor y misiones en la calle): ninguno por ahora, por decisión del usuario.
- **Paleta:** fondo #FBFAF6, tinta #251A15, tinta secundaria #62554F, líneas #E0DED8, ocre claro #FBEEC9. Cada hebra tiene un color de fachada: cobalto #2C56A8 comprender, ladrillo #C74D38 producir, verde azulado #2A9F9A estudiar, ocre #F7C243 fluidez. Contraste: sobre ocre solo tinta; blanco sobre ladrillo y cobalto; tinta sobre verde azulado.
- **Tipografía:** Bricolage Grotesque para títulos, Inter para texto y cifras, Noto Sans para la transcripción fonética.
- **Nueve pantallas de 390 × 844:** Hoy; la sesión en cuatro momentos (par mínimo hun/hund, oír y entender «køen», escribir el hueco «betaler», resumen); Biblioteca; Lector con la ficha de «rugbrød»; Oído; Progreso con datos y ajustes.
- En Hoy, cada hebra es una casa que se llena con los minutos de la semana (35 min por hebra). La barra de la sesión se colorea por hebra y no muestra puntos ni aciertos.
- **Contenido de ejemplo:** historia «Hos bageren» (10 frases), pares mínimos hun/hund, løber/løber, hel/hæl y fin/Fyn, números como tooghalvtreds = 52. El danés debe revisarlo un amigo nativo antes de usarlo como contenido real.

## Hitos (usar cada uno una semana antes del siguiente)

0. Primer paquete a mano (fija el formato)
1. Lector
2. Guardar y repasar (registro de eventos + FSRS)
3. Sesión diaria
4. Taller de verdad (antes: prueba con nativo de texto generado y voces)
5. Oído
6. Progreso e instalación
7. Producción
8. Opcionales: sincronización, reconocimiento de voz, conversación con IA

## Preguntas que siguen abiertas

- Si parte de cero (si no, una prueba de nivel salta el primer tramo).
- Si valen 20 minutos al día y explicaciones en español.
- Si quiere estudiar también en el ordenador desde el principio.
- Qué tecnología quiere practicar construyendo esto.

Siguiente paso propuesto: concretar el formato del paquete (hito 0) a partir de la historia de ejemplo «Hos bageren».
