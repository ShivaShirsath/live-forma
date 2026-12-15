// POST /api/generate  { prompt }                          → stream (costs 1 credit)
// POST /api/generate  { prompt, job, previous, error }    → stream (a free fix-up)
// GET  /api/generate                                      → { credits }
//
// A POST answers with newline-delimited JSON, one event per line, so the page can show the code while
// Gemini writes it and nothing waits on one long silent request:
//   { "type": "model", "model": "..." }      a model started: discard any text from an earlier one
//   { "type": "text", "text": "..." }        more of the reply
//   { "type": "done", "reply", "model", "job", "credits" }
//   { "type": "error", "error", "credits" }
// Errors found before streaming starts (bad input, no credits) are plain JSON with an HTTP error status.
import { messagesFor, repairMessage, SYSTEM_PROMPT } from '../src/ai/prompt.js'
import { generate } from './_lib/gemini.js'
import { charge, status, openJob, useRepair, FREE_REPAIRS } from './_lib/credits.js'

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
})

export function clientIp(request) {
  const h = request.headers
  return (h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0] ?? 'unknown').trim()
}

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')

/** What to tell the visitor when every model failed. */
function explain(err) {
  if (err.kind === 'setup') return err.message
  const kinds = new Set((err.tried ?? []).map((t) => t.kind))
  if (kinds.has('quota') && kinds.size === 1) return 'Gemini’s free quota is used up for the moment: wait a minute and try again.'
  if ([...kinds].every((k) => k === 'busy' || k === 'quota' || k === 'timeout')) {
    return 'Google’s free Gemini models are overloaded right now. Wait a minute and try again.'
  }
  return 'Gemini couldn’t write this one. Try again, or describe it more simply.'
}

export async function GET(request) {
  return json({ credits: await status(clientIp(request)) })
}

export async function POST(request) {
  const ip = clientIp(request)
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Send JSON: { "prompt": "..." }' }, 400)
  }
  const prompt = clip(body.prompt, 600).trim()
  if (prompt.length < 3) return json({ error: 'Describe what to build' }, 400)

  // A fix-up of this visitor's own job is free; anything else costs a credit.
  const repair = body.job && body.previous && body.error ? await useRepair(ip, body.job) : false
  if (body.job && !repair) return json({ error: `This fix-up is no longer valid (at most ${FREE_REPAIRS} per generation): generate again`, credits: await status(ip) }, 409)
  let refund = null
  if (!repair) {
    const c = await charge(ip)
    if (!c.ok) {
      const error = c.reason === 'site'
        ? 'The site has used all of today’s free AI generations. Try again tomorrow.'
        : 'You have used all of today’s free generations. They refill at midnight UTC.'
      return json({ error, credits: await status(ip) }, 429)
    }
    refund = c.refund
  }

  const turns = messagesFor(prompt).filter((m) => m.role !== 'system')
  if (repair) {
    turns.push({ role: 'assistant', content: '```js\n' + clip(body.previous, 16000) + '\n```' })
    turns.push({ role: 'user', content: repairMessage(clip(body.error, 600), Number.isInteger(body.line) ? body.line : null) })
  }

  const enc = new TextEncoder()
  const out = new ReadableStream({
    async start(ctrl) {
      const send = (event) => ctrl.enqueue(enc.encode(JSON.stringify(event) + '\n'))
      try {
        const r = await generate({
          system: SYSTEM_PROMPT,
          turns,
          onModel: (model) => send({ type: 'model', model }),
          onText: (text) => send({ type: 'text', text }),
        })
        const job = repair ? body.job : await openJob(ip)
        send({ type: 'done', reply: r.text, model: r.model, job, credits: await status(ip) })
      } catch (err) {
        await refund?.()
        console.error('generate failed:', err.message, JSON.stringify(err.tried ?? []))
        send({ type: 'error', error: explain(err), credits: await status(ip).catch(() => null) })
      } finally {
        ctrl.close()
      }
    },
  })
  return new Response(out, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
  })
}
