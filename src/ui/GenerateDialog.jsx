import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Textarea } from '@shivashirsath/morphkit/react'
import { useEditor } from './useEditor.js'
import { Icon } from './icons.jsx'
import { CodeEditor, highlight } from './CodeEditor.jsx'
import { generateCode, buildFromCode, placeModel, getCredits } from '../ai/generate.js'

const IDEAS = [
  'a kite with a long string tied to a firki, flying in the sky',
  'a wooden park bench under a street lamp',
  'a lighthouse on a rocky island at sunset',
  'a windmill with spinning blades on a hill',
  'a potted cactus on a small table',
]

const STAGES = {
  writing: 'Gemini is writing the code',
  fixing: 'The code failed: Gemini is fixing it (free)',
  building: 'Building the model',
}
const MODEL_NAMES = { 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite', 'gemini-4-hydrogen': 'Gemini 4 Hydrogen', 'gemini-3.5-flash': 'Gemini 3.5 Flash' }

const hours = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h` : `${Math.max(1, Math.ceil(s / 60))} min`)

/** Text-to-model: Gemini writes Forma kit code, which runs in a sandbox and is added to the scene. */
export function GenerateDialog({ open, onClose }) {
  const ed = useEditor()
  const [prompt, setPrompt] = useState('')
  const [stage, setStage] = useState(null) // null | writing | fixing | building
  const [model, setModel] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [code, setCode] = useState('')
  const [note, setNote] = useState(null) // { kind: 'ok' | 'error', text }
  const [credits, setCredits] = useState(undefined) // undefined: loading, null: service unreachable
  const [editing, setEditing] = useState(false)
  const [placed, setPlaced] = useState(null)
  const abort = useRef(null)

  useEffect(() => {
    if (open) getCredits().then(setCredits)
  }, [open])

  const busy = !!stage
  useEffect(() => {
    if (!busy) return
    const t0 = Date.now()
    setElapsed(0)
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000)
    return () => clearInterval(id)
  }, [busy])
  const empty = credits && credits.remaining <= 0

  const generate = async () => {
    if (!prompt.trim() || busy || empty) return
    setNote(null)
    setCode('')
    abort.current = new AbortController()
    try {
      const out = await generateCode(prompt, {
        signal: abort.current.signal,
        onStage: (s, info) => { setStage(s); if (info?.model) setModel(info.model) },
        onCredits: setCredits,
        onText: setCode,
      })
      const built = await buildFromCode(out.code, { prompt, model: out.model })
      const obj = await placeModel(ed, built)
      setPlaced(obj)
      setNote({
        kind: 'ok',
        text: `Added “${obj.name}”: ${built.meshes} parts${built.moving ? `, ${built.moving} moving (press Play to see them move)` : ''}.`
          + (out.attempts > 1 ? ` Gemini fixed its own code ${out.attempts - 1}×.` : ''),
      })
      ed.setStatus(`Generated ${obj.name}`)
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error(err)
        setNote({ kind: 'error', text: err.message })
        if (err.credits) setCredits(err.credits)
      }
    } finally {
      setStage(null)
      setModel(null)
      abort.current = null
    }
  }

  const rebuild = async (next) => {
    try {
      const built = await buildFromCode(next, { prompt, model: placed?.userData.generated?.model })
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
            Describe something and Google’s Gemini AI writes the code that builds it. Free: no account or key needed.
            The code runs safely in your browser and you can edit it afterwards.
          </p>
        </header>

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
          <span className="mk-muted gen__credits" data-tip="Each visitor gets free generations every day. Fix-ups of failed code are free.">
            {credits === undefined ? 'Checking credits…'
              : credits === null ? 'AI service unreachable'
              : <><b>{credits.remaining}</b> of {credits.limit} free generations left today{credits.remaining < credits.limit ? ` · refills in ${hours(credits.resetsIn)}` : ''}</>}
          </span>
          {busy
            ? <Button onClick={() => abort.current?.abort()}><Icon name="stop" /> Stop</Button>
            : <Button primary onClick={generate} disabled={!prompt.trim() || empty} data-tip="Generate (Ctrl/⌘+Enter)"><Icon name="sparkle" /> Generate</Button>}
        </div>

        {stage && (
          <div className="gen__status" role="status">
            <span className="gen__spinner" aria-hidden="true" />
            <span>{STAGES[stage]}{model && stage !== 'building' ? ` with ${MODEL_NAMES[model] ?? model}` : ''}…</span>
            <span className="mk-muted gen__elapsed">{elapsed} s{elapsed >= 20 && !code ? ' · Google’s free models can be slow when busy' : ''}</span>
          </div>
        )}
        {code && <pre className="gen__code code-peek" dangerouslySetInnerHTML={{ __html: highlight(code) }} />}
        {note && <p className={`gen__note gen__note--${note.kind}`}>{note.text}</p>}
        <p className="mk-muted gen__fine">Prompts are sent to Google’s Gemini API (free tier), which may use them to improve Google’s products.</p>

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
