// Text-to-model: the server (api/generate.js) asks Gemini for Forma kit code, the browser runs that code
// in its sandbox and builds the meshes. When the code fails, the error goes back for a free fix-up.
import { extractCode } from './prompt.js'
import { runSandbox } from './sandbox.js'
import { buildModel, skyView, titleOf } from './build.js'

const ENDPOINT = '/api/generate'

export class GenerateError extends Error {
  constructor(message, credits) {
    super(message)
    this.credits = credits ?? null
  }
}

/**
 * POSTs to the API and reads its stream of events (see api/generate.js). onText(textSoFar) shows the
 * reply as it arrives; onModel(model) when a model starts. Resolves to the final `done` event.
 */
async function post(body, { signal, onText, onModel } = {}) {
  let res
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new GenerateError('Could not reach the AI service: check your connection')
  }
  if (!res.ok || !res.headers.get('content-type')?.includes('ndjson')) {
    const data = await res.json().catch(() => ({}))
    throw new GenerateError(data.error ?? `The AI service answered ${res.status}`, data.credits)
  }
  let text = ''
  let buf = ''
  const dec = new TextDecoder()
  const reader = res.body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let cut
      while ((cut = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, cut).trim()
        buf = buf.slice(cut + 1)
        if (!line) continue
        const ev = JSON.parse(line)
        if (ev.type === 'model') {
          text = ''
          onModel?.(ev.model)
          onText?.('')
        } else if (ev.type === 'text') {
          text += ev.text
          onText?.(text)
        } else if (ev.type === 'done') {
          return ev
        } else if (ev.type === 'error') {
          throw new GenerateError(ev.error, ev.credits)
        }
      }
    }
  } catch (err) {
    if (err instanceof GenerateError || err.name === 'AbortError') throw err
    throw new GenerateError('The connection to the AI service dropped: try again')
  }
  throw new GenerateError('The AI service stopped without an answer: try again')
}

/** { limit, remaining, resetsIn } for this visitor, or null when the AI service isn't reachable. */
export async function getCredits() {
  try {
    const res = await fetch(ENDPOINT, { cache: 'no-store' })
    return res.ok ? (await res.json()).credits : null
  } catch {
    return null
  }
}

/**
 * Asks for code for `request` and runs it, with up to two free fix-ups.
 * onStage('writing' | 'fixing' | 'building', { error, model }), onCredits(credits), onText(code so far).
 * Resolves to { code, result, attempts, model }; throws GenerateError (or AbortError when `signal` aborts).
 */
export async function generateCode(request, { onStage, onCredits, onText, signal } = {}) {
  const prompt = request.trim().slice(0, 600)
  let stage = 'writing'
  const stream = { signal, onText: (t) => onText?.(extractCode(t)), onModel: (model) => onStage?.(stage, { model }) }
  onStage?.(stage, {})
  let data = await post({ prompt }, stream)
  onCredits?.(data.credits)
  for (let attempt = 1; ; attempt++) {
    const code = extractCode(data.reply ?? '')
    onText?.(code)
    if (!code) throw new GenerateError('The AI replied without code: try rewording the prompt', data.credits)
    onStage?.('building', {})
    const run = await runSandbox(code)
    if (run.ok) return { code, result: run.result, attempts: attempt, model: data.model }
    const error = run.error + (run.line ? ` (line ${run.line})` : '')
    stage = 'fixing'
    onStage?.(stage, { error })
    try {
      data = await post({ prompt, job: data.job, previous: code, error: run.error, line: run.line ?? undefined }, stream)
    } catch (err) {
      if (err instanceof GenerateError) throw new GenerateError(`The AI's code kept failing: ${error}`, err.credits)
      throw err
    }
  }
}

/** Runs kit code (generated or hand-edited) and builds it, without adding it to the scene. */
export async function buildFromCode(code, meta = {}) {
  const run = await runSandbox(code)
  if (!run.ok) throw new Error(run.error + (run.line ? ` (line ${run.line})` : ''))
  return buildModel(run.result, { ...meta, code, title: titleOf(code) ?? meta.title })
}

/**
 * Adds a built model to the scene (one undo step), applies its sky and frames it.
 * With `replace`, the new model takes the place of an earlier generated one.
 */
export async function placeModel(ed, built, { replace = null } = {}) {
  const obj = built.object
  if (replace?.parent) {
    obj.position.copy(replace.position)
    obj.quaternion.copy(replace.quaternion)
    obj.scale.copy(replace.scale)
    ed.remove(replace)
  } else {
    obj.position.x = Math.round(ed.controls.target.x)
    obj.position.z = Math.round(ed.controls.target.z)
  }
  if (obj.getObjectByName('Ground')) {
    // The model brings its own ground: hide the scene's floor (undoable) so the two don't overlap.
    const floor = ed.content.find((o) => o.name === 'Floor' && o.isMesh && o.visible)
    if (floor) ed.set(floor, 'visible', false)
  }
  ed.add(obj)
  const view = skyView(built.sky)
  if (view) await ed.applyView(view)
  ed.focus(obj)
  return obj
}

if (import.meta.env.DEV) window.formaAI = { generateCode, buildFromCode, placeModel, getCredits }
