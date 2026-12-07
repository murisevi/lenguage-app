# Aprender danés: resumen del plan de siguientes pasos

Fecha: 2026-11-16. Documento completo con tablas, hoja de ruta y fuentes: https://claude.ai/artifact/AJfzfJMFYEBMebJLGMF4TU
Investigación previa: ver `01-investigacion-inicial-resumen.md`.

## Idea central

El siguiente paso no es programar, es reducir riesgo: cerrar las decisiones abiertas y comprobar con un danés nativo que la IA y la voz sintética dan la talla. Cada fase termina en una puerta que hay que cruzar antes de empezar la siguiente.

## Fases y puertas

1. **Decidir (≈1 semana).** Puerta: ocho decisiones cerradas.
2. **Probar la tecnología (≈2 semanas).** Puerta: un nativo aprueba textos y voces.
3. **Núcleo: contenido base + construcción (≈6 semanas).** Puerta: la sesión completa funciona en el móvil.
4. **Usarlo el propio usuario (4 semanas, 20 min al día).** Puerta: cuatro semanas seguidas activas y mejora en el test de escucha.
5. **Ampliar.** Laboratorio de escucha, producción oral y escrita, y de cinco a diez estudiantes externos.

El estudio de mercado y competencia corre en paralelo desde la primera semana. Las duraciones son orientativas.

## Decisiones con opción por defecto (pendientes de confirmar por el usuario)

| Decisión | Opción por defecto |
| --- | --- |
| Para quién | Para el propio usuario primero, abierta a otros después |
| Nivel objetivo | B2 (Prøve i Dansk 3) |
| Nivel de partida | Desde cero |
| Tiempo diario | 20 a 30 minutos |
| Plataforma | Web instalable en el móvil |
| Quién construye | El usuario con un asistente de programación con IA |
| Idioma de las explicaciones | Español, con apoyo en el inglés |
| Variedad de danés | Estándar de Copenhague, con otras voces para la escucha |

## Pruebas técnicas previas (paso 2)

- Texto danés generado a nivel: 20 historias limitadas a 300 palabras; ≥95 % dentro de la lista y sin danés raro según un nativo. Los modelos escriben por defecto a nivel casi nativo; hay que limitar por lista y elegir entre candidatos.
- Voz sintética: mismas frases en varias voces (ElevenLabs y Azure tienen voces danesas); al menos dos deben sonar a habla real.
- Sincronía audio-texto: ElevenLabs devuelve tiempos por carácter.
- Reconocimiento de voz: modelos abiertos daneses (Røst v3, ~11,6 % de error de palabra con nativos); sin datos con estudiantes. Probar con la voz del usuario.
- Evaluación de pronunciación: Azure lista da-DK; calidad para stød y d blanda sin verificar.
- Plataforma: notificaciones en web instalada en iOS desde 16.4; probar en el móvil del usuario.

## Contenido base a construir

No se encontró lista de vocabulario danés graduada por MCER. Hay que crear: lista maestra por frecuencia en tramos de 300 palabras, mapa de sonidos con pares mínimos, mapa gramatical con notas breves en español, sílabo por situaciones alineado con Danskuddannelse, cadena de producción de historias con revisión nativa, y reserva de audio auténtico. Primera entrega estimada: 300 palabras, 10 contrastes, 10 notas, 30 historias.

## Alcance de la primera versión

Entra: prueba de nivel inicial, sesión diaria (pares mínimos, repaso con ts-fsrs/FSRS v6, historia con audio, respuesta escrita, relectura), guardar palabra al toque, panel de progreso, exportación de datos. Regla: registrar cada exposición desde el primer día.
No entra: cuentas de terceros, pagos, ligas, conversación por voz, nota de pronunciación, app nativa.

## Validación

- Ronda 1 (usuario): medición de partida con exámenes oficiales publicados (DIALANG ya no está disponible), test de escucha mensual, registro automático y diario de fricción.
- Ronda 2 (5 a 10 estudiantes): observar primera sesión, retención a cuatro semanas, pregunta de Sean Ellis.

## Mercado y competencia

- 66.253 personas en la enseñanza oficial de danés para adultos extranjeros en 2024 (62.235 en 2023); 26 % de Ucrania. Mercado pequeño, situado en Dinamarca y que ya va a clase.
- Competidores: Duolingo danés (69 unidades, techo aproximado A2 según un competidor), DanishClass101 (itinerario de pronunciación), Erla (app de danés con IA, 12,99 $/mes), Clozemaster y LingQ (generalistas).
- Hueco: ninguna anuncia modelo del aprendiz, entrenamiento perceptivo ni contenido ajustado al vocabulario del usuario.

## Costes estimados (un usuario, precio de tarifa)

Voz 12-24 $/mes, texto unos 8 $/mes, revisor nativo 120-200 $/mes durante la creación de contenido. La revisión nativa es la partida mayor y la que no conviene recortar.

## Acciones inmediatas propuestas

1. Confirmar o cambiar las ocho decisiones.
2. Usar Erla y Duolingo danés una semana, anotando qué hace volver.
3. Encontrar a un danés nativo que dedique una hora a juzgar textos y voces.
