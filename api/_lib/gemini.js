// Gemini API (free tier) over plain REST with streaming (server-sent events): no SDK. The key stays on
// the server (GEMINI_API_KEY). Models are tried in order: one that is overloaded (503), out of quota
// (429), silent for too long, cut off or empty hands over to the next one.

const BASE = process.env.GEMINI_API_BASE ?? 'https://generativelanguage.googleapis.com/v1beta'
// Flash-Lite first: on the free tier it answers in seconds while bigger models often queue for a minute
// or more, or are overloaded.
export const MODELS = (process.env.GEMINI_MODELS ?? 'gemini-3.5-flash-lite,gemini-4-hydrogen,gemini-3.5-flash')
  .split(',').map((m) => m.trim()).filter(Boolean)

/** How long a model may stay silent before its first text, and between chunks after that. */
const FIRST_TEXT_MS = +(process.env.GEMINI_FIRST_TEXT_MS ?? 45_000)
const STALL_MS = 25_000
/** Stop trying more models once this much of the function's time is gone (Vercel allows 300 s). */
const BUDGET_MS = 240_000

// Lowest thinking each model accepts: Gemini 4 models start at LOW, Flash-Lite at MINIMAL.
const thinkingFor = (model) => (/lite/.test(model) ? (process.env.GEMINI_LITE_THINKING ?? 'MINIMAL') : 'LOW')

export class GeminiError extends Error {
  constructor(message, { status = 502, kind = 'failed' } = {}) {
    super(message)
    this.status = status
    this.kind = kind // failed | busy | quota | timeout | empty | setup
  }
}

/** Streams one model's reply. Calls onText(delta) per chunk; resolves to { text, finish }. */
async function stream(model, { system, turns, maxTokens, onText, deadline, last }) {
  const ctrl = new AbortController()
  // The last model in the chain may use all the time that is left: there is nobody to hand over to.
  const firstWait = last ? deadline - Date.now() : Math.min(FIRST_TEXT_MS, deadline - Date.now())
  let timer = setTimeout(() => ctrl.abort('first'), firstWait)
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(() => ctrl.abort('stall'), STALL_MS)
  }
  try {
    const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
        generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: thinkingFor(model) } },
      }),
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)
      const kind = res.status === 429 ? 'quota' : [500, 503, 504].includes(res.status) ? 'busy' : 'failed'
      throw new GeminiError(`Gemini ${model}: HTTP ${res.status} ${detail}`, { status: res.status, kind })
    }
    let text = ''
    let finish = null
    let buf = ''
    const dec = new TextDecoder()
    // Gemini separates events with CRLF CRLF; drop the CRs so one blank line ends an event.
    // When a model is overloaded midway, Gemini ends the stream with a bare JSON error (no "data:").
    const take = (event) => {
      const line = event.split('\n').find((l) => l.startsWith('data:'))
      let data
      try {
        data = JSON.parse(line ? line.slice(5).trim() : event)
      } catch {
        return
      }
      if (data.error) {
        const code = data.error.code
        const kind = code === 429 ? 'quota' : [500, 503, 504].includes(code) ? 'busy' : 'failed'
        throw new GeminiError(`Gemini ${model} stopped midway: ${code} ${data.error.message ?? ''}`.trim(), { status: code || 502, kind })
      }
      const cand = data.candidates?.[0]
      const delta = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
      finish = cand?.finishReason ?? data.promptFeedback?.blockReason ?? finish
      if (delta) {
        arm()
        text += delta
        onText?.(delta)
      }
    }
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true }).replace(/\r/g, '')
      let cut
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        take(buf.slice(0, cut))
        buf = buf.slice(cut + 2)
      }
    }
    if (buf.trim()) take(buf)
    if (!text.trim()) throw new GeminiError(`Gemini ${model} returned no code (${finish ?? 'empty reply'})`, { kind: 'empty' })
    if (!finish) throw new GeminiError(`Gemini ${model} stopped midway without finishing`, { kind: 'busy' })
    return { text, finish }
  } catch (err) {
    if (err instanceof GeminiError) throw err
    if (ctrl.signal.aborted) {
      const why = ctrl.signal.reason === 'stall' ? 'stopped mid-reply' : 'took too long to start'
      throw new GeminiError(`Gemini ${model} ${why}`, { kind: 'timeout', status: 504 })
    }
    throw new GeminiError(`Gemini ${model}: ${err.message}`, { kind: 'failed' })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Streams a reply from the first model that answers. onModel(model) fires when a model starts, so the
 * caller can discard text from a model that failed midway. Resolves to { text, model, finish, tried }.
 */
export async function generate({ system, turns, maxTokens = 12000, onText, onModel }) {
  if (!process.env.GEMINI_API_KEY) throw new GeminiError('The AI is not set up: GEMINI_API_KEY is missing on the server', { status: 503, kind: 'setup' })
  const deadline = Date.now() + BUDGET_MS
  const tried = []
  let last
  // A model that was busy, cut off or empty gets one more try (it usually works a moment later); one
  // that timed out or is out of quota hands straight over to the next model.
  const attempts = MODELS.flatMap((model) => [model, model])
  for (const [i, model] of attempts.entries()) {
    if (Date.now() > deadline - 5_000) break
    if (i % 2 === 1) {
      if (!['busy', 'empty'].includes(tried.at(-1)?.kind)) continue
      await new Promise((r) => setTimeout(r, 1500)) // let a demand spike pass
    }
    onModel?.(model)
    try {
      const out = await stream(model, { system, turns, maxTokens, onText, deadline, last: model === MODELS.at(-1) })
      return { ...out, model, tried }
    } catch (err) {
      console.error(err.message)
      tried.push({ model, kind: err.kind })
      last = err
      if (err.kind === 'setup') break
    }
  }
  last.tried = tried
  throw last
}
