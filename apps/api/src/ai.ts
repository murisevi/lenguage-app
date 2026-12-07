import type { WritingFeedbackRequest, WritingFeedbackResponse } from '@lenguage/core';

/**
 * Immediate corrective feedback provider.
 * Supports Gemini / Anthropic / OpenAI when configured in env; falls back gracefully
 * to a deterministic heuristic helper in offline/local dev without API keys.
 */
export async function generateWritingFeedback(
  req: WritingFeedbackRequest
): Promise<WritingFeedbackResponse> {
  const systemPrompt =
    req.explanationLanguage === 'es'
      ? `Eres un tutor conciso y preciso de ${req.languageId}. Corrige la respuesta del estudiante (nivel principiante) devolviendo SOLO un JSON válido con claves: "correctedText", "naturalAlternative", "explanation". La explicación debe ir en español, máximo 2-3 frases breves, señalando el error clave (orden V2, género en/et, ortografía o naturalidad).`
      : `You are a concise ${req.languageId} tutor. Return ONLY valid JSON with keys: "correctedText", "naturalAlternative", "explanation" (max 2-3 short sentences).`;

  const userPrompt = `Consigna: ${req.prompt}\n${
    req.contextText ? `Contexto: ${req.contextText}\n` : ''
  }Respuesta del estudiante: ${req.learnerResponse}`;

  // 1. Try Gemini Flash if configured
  if (process.env.GEMINI_API_KEY) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
          }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<WritingFeedbackResponse>;
          return {
            correctedText: parsed.correctedText ?? req.learnerResponse,
            naturalAlternative: parsed.naturalAlternative,
            explanation: parsed.explanation ?? 'Corrección generada.',
            provider: 'gemini',
          };
        }
      }
    } catch {
      // Fall through to next provider
    }
  }

  // 2. Try Anthropic if configured
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-haiku-4-5',
          max_tokens: 350,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { content?: { text?: string }[] };
        const raw = data.content?.[0]?.text ?? '';
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Partial<WritingFeedbackResponse>;
          return {
            correctedText: parsed.correctedText ?? req.learnerResponse,
            naturalAlternative: parsed.naturalAlternative,
            explanation: parsed.explanation ?? 'Corrección generada.',
            provider: 'anthropic',
          };
        }
      }
    } catch {
      // Fall through
    }
  }

  // 3. Try OpenAI if configured
  if (process.env.OPENAI_API_KEY) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<WritingFeedbackResponse>;
          return {
            correctedText: parsed.correctedText ?? req.learnerResponse,
            naturalAlternative: parsed.naturalAlternative,
            explanation: parsed.explanation ?? 'Corrección generada.',
            provider: 'openai',
          };
        }
      }
    } catch {
      // Fall through
    }
  }

  // 4. Local heuristic fallback (when running without LLM keys yet)
  const text = req.learnerResponse.trim();
  const hints: string[] = [];

  if (req.languageId === 'da-DK') {
    if (/^i dag\s+jeg\b/i.test(text) || /^her\s+jeg\b/i.test(text)) {
      hints.push(
        'Ojo con la regla V2: al empezar por «I dag» o «Her», el verbo debe ir antes que «jeg» (ej. «I dag cykler jeg»).'
      );
    }
    if (/\b(ae|oe|aa)\b/i.test(text)) {
      hints.push('Recuerda usar las letras danesas æ, ø, å cuando puedas.');
    }
    if (!/[.!?]$/.test(text)) {
      hints.push('Tu respuesta quedó registrada. Añade una clave GEMINI_API_KEY, ANTHROPIC_API_KEY u OPENAI_API_KEY en .env para activar la corrección gramatical por IA en tiempo real.');
    }
  }

  return {
    correctedText: text,
    explanation:
      hints.length > 0
        ? hints.join(' ')
        : 'Respuesta guardada en tu historial de producción. Configura una API key en .env para recibir corrección gramatical instantánea con IA.',
    provider: 'local_heuristic',
  };
}
