// Text-to-model, entirely in the browser: an open-weight model (WebLLM on WebGPU) writes kit code, the
// sandbox runs it, and build.js turns the result into meshes. No server, no account, no API key: the
// weights download once from Hugging Face's public CDN and stay in the browser's cache.
import { messagesFor, repairMessage, extractCode } from './prompt.js'
import { runSandbox } from './sandbox.js'
import { buildModel, skyView, titleOf } from './build.js'

export const MODELS = [
  { id: 'Qwen2.5-Coder-3B-Instruct', label: 'Qwen2.5 Coder 3B', size: '≈ 1.8 GB', note: 'recommended' },
  { id: 'Qwen2.5-Coder-7B-Instruct', label: 'Qwen2.5 Coder 7B', size: '≈ 4.5 GB', note: 'best results, strong GPU' },
  { id: 'Qwen3.5-4B', label: 'Qwen3.5 4B', size: '≈ 2.5 GB', note: 'newer, general purpose' },
  { id: 'Qwen2.5-Coder-1.5B-Instruct', label: 'Qwen2.5 Coder 1.5B', size: '≈ 1 GB', note: 'fastest, simpler shapes' },
]
export const DEFAULT_MODEL = MODELS[0].id
const CONTEXT = 8192
const MAX_REPAIRS = 2

let webllm = null
let engine = null
let loadedId = null
let quant = null

/** null when this browser can run the models, otherwise the reason it can't. */
export async function unsupportedReason() {
  if (!navigator.gpu) return 'This browser has no WebGPU. Use a recent Chrome, Edge or Brave on desktop.'
  const adapter = await navigator.gpu.requestAdapter().catch(() => null)
  if (!adapter) return 'WebGPU is turned off or the GPU is blocked in this browser.'
  quant = adapter.features.has('shader-f16') ? 'q4f16_1' : 'q4f32_1'
  return null
}

const fullId = (id) => `${id}-${quant ?? 'q4f16_1'}-MLC`

/** True when the model's weights are already in this browser (no download needed). */
export async function isDownloaded(id) {
  webllm ??= await import('@mlc-ai/web-llm')
  if (!quant) await unsupportedReason()
  return webllm.hasModelInCache(fullId(id)).catch(() => false)
}

async function load(id, onProgress) {
  const reason = quant ? null : await unsupportedReason()
  if (reason) throw new Error(reason)
  webllm ??= await import('@mlc-ai/web-llm')
  const modelId = fullId(id)
  if (engine && loadedId === modelId) return engine
  const progress = (r) => onProgress?.({ progress: r.progress, text: r.text })
  const chatOpts = { context_window_size: CONTEXT }
  if (engine) {
    engine.setInitProgressCallback(progress)
    await engine.reload(modelId, chatOpts)
  } else {
    const worker = new Worker(new URL('./llm.worker.js', import.meta.url), { type: 'module' })
    engine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, { initProgressCallback: progress }, chatOpts)
  }
  loadedId = modelId
  return engine
}

/** Stop the current generation (the model finishes its current token). */
export function stopGenerating() {
  engine?.interruptGenerate()
}

async function complete(eng, messages, onText) {
  const stream = await eng.chat.completions.create({
    messages,
    stream: true,
    temperature: 0.25,
    top_p: 0.9,
    max_tokens: 2600,
    ...(loadedId?.startsWith('Qwen3') ? { extra_body: { enable_thinking: false } } : {}),
  })
  let text = ''
  for await (const chunk of stream) {
    text += chunk.choices[0]?.delta?.content ?? ''
    onText?.(text)
  }
  return text
}

/**
 * Writes and runs code for `request`. Calls onStage('loading' | 'writing' | 'fixing' | 'building', info),
 * onProgress({ progress, text }) while the model loads and onText(code so far) while it writes.
 * Resolves to { code, result, attempts } or throws with the last error.
 */
export async function generateCode(request, { model = DEFAULT_MODEL, onStage, onProgress, onText } = {}) {
  onStage?.('loading')
  const eng = await load(model, onProgress)
  await eng.resetChat()
  const messages = messagesFor(request.trim().slice(0, 600))
  let lastError = null
  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    onStage?.(attempt ? 'fixing' : 'writing', { attempt, error: lastError })
    const reply = await complete(eng, messages, (t) => onText?.(extractCode(t)))
    const code = extractCode(reply)
    if (!code) throw new Error('The model replied without code: try rewording the prompt')
    onStage?.('building')
    const run = await runSandbox(code)
    if (run.ok) return { code, result: run.result, attempts: attempt + 1 }
    lastError = run.error + (run.line ? ` (line ${run.line})` : '')
    messages.push({ role: 'assistant', content: reply }, { role: 'user', content: repairMessage(run.error, run.line) })
  }
  throw new Error(`The model's code kept failing: ${lastError}`)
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

if (import.meta.env.DEV) window.formaAI = { generateCode, buildFromCode, placeModel, isDownloaded, unsupportedReason }
