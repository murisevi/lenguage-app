import type { ExamTask } from '@lenguage/core';

export const DANISH_EXAM_TASKS: ExamTask[] = [
  {
    id: 'da-exam-pd1-form',
    skill: 'writing',
    titleEs: 'Ficha de inscripción en un curso (estilo PD1)',
    instructionsEs:
      'Completa en danés la inscripción para un club deportivo o biblioteca municipal. Incluye tu nombre, dónde vives, qué días puedes ir y una frase sencilla explicando por qué quieres apuntarte.',
    material: [
      'Tilmelding til aftenkursus i Nørrebro:',
      '• Navn og bydel (nombre y barrio)',
      '• Hvilke dage kan du komme? (qué días puedes venir)',
      '• Skriv 2–3 korte sætninger om hvorfor du vil deltage (2–3 frases sobre por qué quieres participar)',
    ].join('\n'),
    rubric: [
      { id: 'info', labelEs: 'Responde a todos los puntos pedidos en la ficha' },
      { id: 'v2', labelEs: 'Orden de palabras claro (verbo en 2.ª posición tras tiempo o lugar)' },
      { id: 'spelling', labelEs: 'Ortografía danesa reconocible (æ, ø, å y puntuación)' },
    ],
    officialSampleUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-1-og-krav-til-at-bestaa/',
  },
  {
    id: 'da-exam-pd1-notice',
    skill: 'reading',
    titleEs: 'Leer un aviso de horario y cambio (estilo PD1)',
    instructionsEs:
      'Lee el aviso en danés y resume en 2–3 frases (en danés o español) cuándo cierra la biblioteca, dónde devolver los libros mientras tanto y a qué hora reabre el lunes.',
    material: [
      'MEDDELELSE · Nørrebro Bibliotek',
      'Kære brugere. På grund af reparation er biblioteket lukket lørdag den 14. november.',
      'Du kan aflevere bøger i postkassen ved indgangen på hjørnet hele weekenden.',
      'Vi åbner igen mandag klokken 09:30. God weekend!',
    ].join('\n'),
    rubric: [
      { id: 'when_closed', labelEs: 'Identifica el día exacto de cierre (sábado 14 de noviembre)' },
      { id: 'return_books', labelEs: 'Identifica dónde devolver libros (buzón en la entrada de la esquina)' },
      { id: 'reopen', labelEs: 'Identifica la hora de reapertura (lunes a las 09:30)' },
    ],
    officialSampleUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-1-og-krav-til-at-bestaa/',
  },
  {
    id: 'da-exam-pd1-topic',
    skill: 'speaking',
    titleEs: 'Conversación sobre un tema conocido (estilo PD1/PD2 oral)',
    instructionsEs:
      'Prepara un guion breve en danés (4–5 frases) y dilo en voz alta sin leerlo entero sobre un tema cotidiano: cómo es un sábado normal para ti en tu barrio.',
    material: [
      'Tema: En almindelig lørdag i min bydel',
      'Puntos guía:',
      '1. Hvornår står du op, og hvad spiser eller drikker du?',
      '2. Hvor går du hen (bageren, supermarkedet, parken, metroen)?',
      '3. Hvad kan du godt lide ved weekenden?',
    ].join('\n'),
    rubric: [
      { id: 'structure', labelEs: 'Cubre los 3 puntos con frases completas' },
      { id: 'delivery', labelEs: 'Pude decirlo en voz alta sin leer palabra por palabra' },
      { id: 'clarity', labelEs: 'Ritmo natural y conectores sencillos (og, men, så)' },
    ],
    officialSampleUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-2-og-krav-til-at-bestaa/',
  },
];
