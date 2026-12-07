# Aprender danés: resumen de la investigación inicial

Fecha: 2026-11-14. Documento completo con tablas, cifras y fuentes: https://claude.ai/artifact/7CdwUhTJj1aaiRx9YbydqB

## Tesis

La app que mejor encaja con la evidencia no es un Duolingo en danés. Es un sistema que equilibra cuatro tipos de práctica sobre un único modelo de lo que sabe el usuario, con el oído como prioridad.

## Conclusiones de la investigación

1. **Equilibrio, no técnica única.** Marco de las cuatro hebras de Paul Nation: input centrado en el significado, output centrado en el significado, estudio deliberado y fluidez, a partes iguales. Las apps actuales cubren casi solo una.
2. **Técnicas con evidencia sólida:** repetición espaciada (efecto medio-alto, 48 experimentos), recuperación activa (g 0,50-0,63), lectura y escucha extensivas a nivel (d ≈ 0,37-0,46), gramática explícita breve (d 1,13 frente a 0,54 implícita, con matices de medición), vídeo y audio con texto en la lengua meta (efecto grande), entrenamiento perceptivo de alta variabilidad o HVPT (g 0,67 frente a control).
3. **Cobertura léxica:** se comprende bien conociendo entre el 95 % y el 98 % de las palabras de un texto. La app debe saber qué conoce el usuario y servir contenido en esa franja.
4. **No respaldado:** aprender solo con input (versión fuerte de Krashen), solo con tarjetas, o hablar sin base previa.
5. **El danés se pierde por el oído.** 30 vocales distintas contando el stød, consonantes que suenan como vocales (d blanda), cerca del 25 % de sílabas sin articular en habla real, escritura conservadora. La gramática es comparativamente sencilla. El danés como segunda lengua está poco estudiado y la pronunciación es lo que menos se trabaja en clase.
6. **La adherencia decide.** Las apps educativas retienen cerca del 2 % a 30 días. En Duolingo funcionó cuidar la retención de usuarios actuales, rachas, ligas y notificaciones medidas; copiar mecánicas sin entenderlas falló. Riesgos: el efecto novedad se agota y la competición genera ansiedad. Un hábito tarda de media 66 días y fallar un día no lo rompe.
7. **IA generativa:** hace viables historias a la medida del vocabulario y conversación con objetivo. Evidencia prometedora y todavía escasa. Las tareas con objetivo rinden más que la charla libre; voz con texto más que solo voz.

## Principios de diseño acordados como punto de partida

1. Un solo modelo del aprendiz (estado de memoria por palabra, sonido y estructura) que todas las actividades leen y actualizan. Algoritmo candidato: FSRS (código abierto).
2. Cuatro hebras equilibradas por semana.
3. El oído primero: cada palabra se oye antes de verse; todo texto lleva audio, en versión cuidada y natural.
4. Contenido al 95-98 % de cobertura.
5. Recuperar siempre; producir cada vez más.
6. Gramática explícita, breve y en el momento.
7. Dosis diaria de percepción (pares mínimos, varias voces).
8. Hablar con un objetivo (misiones), con voz y texto.
9. Progreso honesto: palabras conocidas, horas comprendidas, cobertura de textos reales.
10. Hábito que perdona: meta semanal en minutos.

## Propuesta por fases

1. Núcleo: modelo del aprendiz, historias con audio a medida, guardar al toque, repaso con FSRS.
2. Laboratorio de escucha: pares mínimos, dictado, doble velocidad. Es el diferencial.
3. Producción: diario corregido y misiones de voz.
4. Capa de hábito y apertura a otros usuarios.

Enfoque recomendado: herramienta personal primero, con arquitectura pensada para abrirla después.

## Recursos para el danés

Den Danske Ordbog (ordnet.dk), DanNet (wordnet.dk), listas de frecuencia de OpenSubtitles y Leipzig, CoRal y modelos Røst para reconocimiento de voz (la licencia prohíbe síntesis de voz), CoRal TTS (CC0), exámenes oficiales Prøve i Dansk 1-3 y Studieprøven como hitos externos (A2 a C1).

## Decisiones abiertas

- Nivel actual de danés y otros idiomas del usuario.
- Objetivo: vivir en Dinamarca, examen concreto o interés personal.
- Tiempo diario realista.
- Herramienta personal o producto para otros desde el inicio.
- Plataforma (web, móvil) y quién programa.
- Presupuesto mensual para IA y voz.
- Idioma de la interfaz.
