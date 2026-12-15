// Gemini API (free tier) over plain REST: no SDK. The key stays on the server (GEMINI_API_KEY).
// Models are tried in order; a busy or out-of-quota model falls through to the next one.

const BASE = process.env.GEMINI_API_BASE ?? 'https://generativelanguage.googleapis.com/v1beta'
export const MODELS = (process.env.GEMINI_MODELS ?? 'gemini-4-hydrogen,gemini-3.5-flash-lite')
  .split(',').map((m) => m.trim()).filter(Boolean)

// Lowest thinking each model accepts: Gemini 4 models start at LOW, Flash-Lite at MINIMAL.
const thinkingFor = (model) => (/^gemini-4/.test(model) ? 'LOW' : /lite/.test(model) ? 'MINIMAL' : 'LOW')

export class GeminiError extends Error {
  constructor(message, { status = 502, quota = false, setup = false } = {}) {
    super(message)
    this.status = status
    this.quota = quota
    this.setup = setup
  }
}

async function call(model, { system, turns, maxTokens }) {
  const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
      generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: thinkingFor(model) } },
    }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    const err = new GeminiError(`Gemini ${model}: HTTP ${res.status} ${detail.slice(0, 300)}`, { status: res.status })
    err.retryNext = [404, 429, 500, 503].includes(res.status)
    err.quota = res.status === 429
    throw err
  }
  const data = await res.json()
  const cand = data.candidates?.[0]
  const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
  if (!text.trim()) {
    const why = data.promptFeedback?.blockReason ?? cand?.finishReason ?? 'no text'
    const err = new GeminiError(`Gemini ${model} returned no code (${why})`)
    err.retryNext = why === 'MAX_TOKENS'
    throw err
  }
  return { text, model, finish: cand?.finishReason, usage: data.usageMetadata }
}

/** Generates with the first model that answers. `turns` is [{ role: 'user' | 'assistant', content }]. */
export async function generate({ system, turns, maxTokens = 12000 }) {
  if (!process.env.GEMINI_API_KEY) throw new GeminiError('The AI is not set up: GEMINI_API_KEY is missing on the server', { status: 503, setup: true })
  let last
  for (const model of MODELS) {
    try {
      return await call(model, { system, turns, maxTokens })
    } catch (err) {
      last = err
      if (!err.retryNext) break
    }
  }
  throw last
}
