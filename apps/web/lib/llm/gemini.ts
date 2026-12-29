/**
 * Minimal client for the Gemini Generative Language API (Google AI Studio free
 * tier — https://ai.google.dev), matching the REST shape directly rather than
 * pulling in the SDK for one call site. Server-only: reads `GEMINI_API_KEY` from
 * the environment, never from a client bundle.
 *
 * This is a placeholder for the real Phase 5 pipeline (`report/narrative.py` in
 * the worker, per docs/IMPLEMENTATION_PLAN.md §5.4) — used here only to preview
 * LLM-written narration over mock data before real data sources are wired up.
 */

const GEMINI_MODEL = 'gemini-flash-latest';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

export class GeminiError extends Error {}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

export interface GenerateOptions {
  timeoutMs?: number;
  /** The model "thinks" before answering (billed as output tokens) — leave headroom. */
  maxOutputTokens?: number;
}

export function hasGeminiKey(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

/**
 * Calls generateContent with a single user-turn prompt; returns the concatenated text.
 * The free tier is genuinely flaky under load (observed: 503 "high demand" and bare
 * connection timeouts, both transient) — one retry after a short backoff recovers most
 * of those without meaningfully hurting the cases that were going to fail anyway.
 */
export async function generateText(prompt: string, opts: GenerateOptions = {}): Promise<string> {
  try {
    return await callGemini(prompt, opts);
  } catch (err) {
    // Never retry a quota error — it cannot succeed, and a retry just spends a second
    // request against an already-exhausted daily/per-minute limit for nothing.
    if (err instanceof GeminiError && /\b429\b/.test(err.message)) throw err;
    // Retry once, capped short — a 503 "high demand" response comes back fast, so a
    // short retry window catches it without doubling the worst-case page latency.
    await new Promise((r) => setTimeout(r, 1000));
    return callGemini(prompt, { ...opts, timeoutMs: Math.min(opts.timeoutMs ?? 9000, 12000) });
  }
}

async function callGemini(prompt: string, opts: GenerateOptions): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError('GEMINI_API_KEY is not set');

  const timeoutMs = opts.timeoutMs ?? 9000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: opts.maxOutputTokens ?? 800,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new GeminiError(`Gemini ${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as GeminiResponse;
    if (data.promptFeedback?.blockReason) {
      throw new GeminiError(`Gemini blocked the prompt: ${data.promptFeedback.blockReason}`);
    }
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) throw new GeminiError('Gemini returned an empty response');
    return text.trim();
  } catch (err) {
    if (err instanceof GeminiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GeminiError(`Gemini request timed out after ${timeoutMs}ms`);
    }
    throw new GeminiError(`Gemini request failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}
