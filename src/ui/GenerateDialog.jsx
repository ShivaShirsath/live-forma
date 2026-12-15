import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Textarea } from '@shivashirsath/morphkit/react'
import { useEditor } from './useEditor.js'
import { Icon } from './icons.jsx'
import { CodeEditor, highlight } from './CodeEditor.jsx'
import { MODELS, DEFAULT_MODEL, unsupportedReason, isDownloaded, generateCode, buildFromCode, placeModel, stopGenerating } from '../ai/generate.js'

const IDEAS = [
  'a kite with a long string tied to a firki, flying in the sky',
  'a wooden park bench under a street lamp',
  'a lighthouse on a rocky island at sunset',
  'a windmill with spinning blades on a hill',
  'a potted cactus on a small table',
]

const STAGES = {
  loading: 'Loading the model…',
  writing: 'Writing the code…',
  fixing: 'The code failed: asking the model to fix it…',
  building: 'Building the model…',
}

const MODEL_KEY = 'forma-ai-model'

/** Text-to-model: a free, on-device AI writes Forma kit code, which is run in a sandbox and added to the scene. */
export function GenerateDialog({ open, onClose }) {
  const ed = useEditor()
  const [prompt, setPrompt] = useState('')
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_KEY) ?? DEFAULT_MODEL)
  const [stage, setStage] = useState(null) // null | loading | writing | fixing | building
  const [progress, setProgress] = useState(null)
  const [code, setCode] = useState('')
  const [note, setNote] = useState(null) // { kind: 'ok' | 'error', text }
  const [unsupported, setUnsupported] = useState(null)
  const [cached, setCached] = useState({})
  const [editing, setEditing] = useState(false)
  const [placed, setPlaced] = useState(null)
  const codeRef = useRef(null)

  useEffect(() => {
    if (!open) return
    let live = true
    unsupportedReason().then(async (reason) => {
      if (!live) return
      setUnsupported(reason)
      if (reason) return
      const entries = await Promise.all(MODELS.map(async (m) => [m.id, await isDownloaded(m.id)]))
      if (live) setCached(Object.fromEntries(entries))
    })
    return () => { live = false }
  }, [open, stage])

  useEffect(() => {
    if (codeRef.current) codeRef.current.scrollTop = codeRef.current.scrollHeight
  }, [code])

  const busy = !!stage
  const info = MODELS.find((m) => m.id === model) ?? MODELS[0]

  const choose = (id) => {
    setModel(id)
    localStorage.setItem(MODEL_KEY, id)
  }

  const generate = async () => {
    if (!prompt.trim() || busy) return
    setNote(null)
    setCode('')
    setProgress(null)
    try {
      const out = await generateCode(prompt, {
        model,
        onStage: (s) => setStage(s),
        onProgress: setProgress,
        onText: setCode,
      })
      setCode(out.code)
      const built = await buildFromCode(out.code, { prompt, model: info.label })
      const obj = await placeModel(ed, built)
      setPlaced(obj)
      setNote({
        kind: 'ok',
        text: `Added “${obj.name}”: ${built.meshes} parts${built.moving ? `, ${built.moving} moving (press Play to see them move)` : ''}.`
          + (out.attempts > 1 ? ` The model fixed its own code ${out.attempts - 1}×.` : ''),
      })
      ed.setStatus(`Generated ${obj.name}`)
    } catch (err) {
      console.error(err)
      setNote({ kind: 'error', text: err.message })
    } finally {
      setStage(null)
    }
  }

  const rebuild = async (next) => {
    try {
      const built = await buildFromCode(next, { prompt, model: info.label })
      const obj = await placeModel(ed, built, { replace: placed?.parent ? placed : null })
      setPlaced(obj)
      setCode(next)
      setEditing(false)
      setNote({ kind: 'ok', text: `Rebuilt “${obj.name}” from your code: ${built.meshes} parts.` })
    } catch (err) {
      setNote({ kind: 'error', text: `Your code failed: ${err.message}` })
    }
  }

  return (
    <>
      <Dialog open={open && !editing} onClose={() => !busy && onClose()} className="gen-dialog">
        <header className="gen__head">
          <h2 className="mk-heading"><Icon name="sparkle" /> Generate a model</h2>
          <p className="mk-muted">
            Describe something and a free AI writes the code that builds it. The AI runs on your own GPU: no account,
            no API key, no limits. The model downloads once, then works offline.
          </p>
        </header>

        {unsupported ? <p className="gen__note gen__note--error">{unsupported}</p> : <>
          <Textarea rows={3} value={prompt} disabled={busy} aria-label="Describe the model"
            placeholder="e.g. a kite with a long string tied to a firki, flying in the sky"
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate() }} />
          <div className="gen__ideas">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className="mk-chip" disabled={busy} onClick={() => setPrompt(idea)}>{idea}</button>
            ))}
          </div>

          <div className="gen__row">
            <label className="gen__model">
              <span className="mk-muted">AI model</span>
              <select className="mk-input" value={model} disabled={busy} onChange={(e) => choose(e.target.value)}>
                {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.note}</option>)}
              </select>
            </label>
            <span className="mk-muted gen__size">{cached[model] ? '✓ Downloaded' : `${info.size} download, once`}</span>
            {busy
              ? <Button onClick={() => stopGenerating()} disabled={stage === 'loading'}><Icon name="stop" /> Stop</Button>
              : <Button primary onClick={generate} disabled={!prompt.trim()} data-tip="Generate (Ctrl/⌘+Enter)"><Icon name="sparkle" /> Generate</Button>}
          </div>

          {stage && (
            <div className="gen__status" role="status">
              <span>{STAGES[stage]}</span>
              {stage === 'loading' && progress && <>
                <progress max={1} value={progress.progress} />
                <small className="mk-muted">{progress.text}</small>
              </>}
            </div>
          )}

          {code && <pre ref={codeRef} className="gen__code code-peek" dangerouslySetInnerHTML={{ __html: highlight(code) }} />}
          {note && <p className={`gen__note gen__note--${note.kind}`}>{note.text}</p>}
        </>}

        <div className="dialog-actions">
          {code && !busy && <Button onClick={() => setEditing(true)} data-tip="Edit the code and rebuild the model"><Icon name="code" /> Edit code</Button>}
          <Button onClick={onClose} disabled={busy}>Close</Button>
        </div>
      </Dialog>

      <CodeEditor open={editing} title={placed?.name ?? 'Generated model'} source="Forma kit code" code={code}
        hint="Tab indents · Ctrl/⌘+S rebuilds the model" saveLabel="Rebuild"
        onClose={() => setEditing(false)} onSave={rebuild} />
    </>
  )
}
