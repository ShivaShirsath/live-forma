// POST /api/generate  { prompt }                          → { code, job, credits }   (costs 1 credit)
// POST /api/generate  { prompt, job, previous, error }    → { code, job, credits }   (a free fix-up)
// GET  /api/generate                                      → { credits }
// Gemini writes Forma kit code; the browser runs it in its sandbox and asks for a fix-up when it fails.
import { messagesFor, repairMessage, SYSTEM_PROMPT } from '../src/ai/prompt.js'
import { generate, GeminiError } from './_lib/gemini.js'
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

  try {
    const out = await generate({ system: SYSTEM_PROMPT, turns })
    const job = repair ? body.job : await openJob(ip)
    return json({ reply: out.text, model: out.model, job, credits: await status(ip) })
  } catch (err) {
    await refund?.()
    console.error(err)
    const quota = !!err.quota
    return json({
      error: quota ? 'Gemini’s free quota is busy right now: wait a minute and try again.'
        : err.setup ? err.message : 'The AI service failed to answer: try again.',
      credits: await status(ip),
    }, quota ? 429 : err.setup ? 503 : err instanceof GeminiError ? 502 : 500)
  }
}
