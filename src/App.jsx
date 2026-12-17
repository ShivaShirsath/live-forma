import { useEffect, useRef, useState } from 'react'
import { useMorph } from '@shivashirsath/morphkit/react'
import { Spinner } from '@shivashirsath/morphkit/react'
import { AssistantProvider } from '@shivashirsath/assistant'
import { editor } from './engine/Editor.js'
import { loadSample } from './engine/samples.js'
import { importFiles, autosave, readAutosave, loadProject } from './engine/io.js'
import { useEditor } from './ui/useEditor.js'
import { TopBar } from './ui/TopBar.jsx'
import { AddPanel, Outliner, SculptPanel, RenderPanel, PlayPanel } from './ui/SidePanels.jsx'
import { Properties } from './ui/Properties.jsx'
import { ViewportOverlay } from './ui/ViewportOverlay.jsx'
import { Tooltips } from './ui/Tooltips.jsx'
import { useInterfaceStyle } from './theme/style.js'
import { enterFullscreen, exitFullscreen, isFullscreen, setWantsFullscreen } from './ui/playView.js'
import { AssistantBridge } from './ui/AssistantBridge.jsx'

export default function App() {
  const theme = useMorph({ initial: { morph: 'clay', scheme: 'dark' }, storageKey: 'forma-theme' })
  const ui = useInterfaceStyle(theme)
  const ed = useEditor()
  const viewport = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [showEditor, setShowEditor] = useState(false) // while playing: editor panels hidden unless asked for
  const [fullscreen, setFullscreen] = useState(false)
  const playing = ed.mode === 'play'

  useEffect(() => {
    const sync = () => setFullscreen(isFullscreen())
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  // Leaving play leaves fullscreen too. Wait a moment: a game restart passes through the editor for one frame.
  useEffect(() => {
    if (playing) return
    setShowEditor(false)
    const t = setTimeout(() => editor.mode !== 'play' && exitFullscreen(), 250)
    return () => clearTimeout(t)
  }, [playing])
  const toggleFullscreen = () => {
    setWantsFullscreen(!fullscreen)
    fullscreen ? exitFullscreen() : enterFullscreen()
  }

  useEffect(() => {
    if (editor.mounted) return
    editor.mounted = true
    const params = new URLSearchParams(location.search)
    ;(async () => {
      try {
        await editor.mount(viewport.current)
        const sample = params.get('sample')
        const saved = !sample && !params.has('fresh') ? await readAutosave().catch(() => null) : null
        if (saved) {
          try {
            await loadProject(editor, saved)
            editor.setStatus('Restored your last session')
          } catch {
            await loadSample(editor, 'blank')
          }
        } else await loadSample(editor, sample ?? 'blank')
        const mode = params.get('mode')
        if (mode) await editor.setMode(mode)
        setReady(true)
        window.__formaReady = true
      } catch (err) {
        console.error(err)
        setError(err)
      }
    })()
    const timer = setInterval(() => {
      if (editor.mode === 'model' || editor.mode === 'sculpt') autosave(editor).catch(() => {})
    }, 15000)
    return () => clearInterval(timer)
  }, [])

  const onDrop = async (e) => {
    e.preventDefault()
    setDragging(false)
    if (!e.dataTransfer.files.length) return
    try {
      if (ed.mode !== 'model') await ed.setMode('model')
      await importFiles(ed, e.dataTransfer.files)
    } catch (err) {
      ed.setStatus(`⚠ ${err.message}`)
    }
  }

  const right = ed.mode === 'sculpt' ? <SculptPanel /> : ed.mode === 'render' ? <><RenderPanel />{ed.selected && <Properties />}</>
    : ed.mode === 'play' ? <PlayPanel /> : <Properties />

  return (
    <AssistantProvider
      projectId="live-forma"
      projectName="Live Forma"
      projectDescription="Browser 3D studio for modeling, sculpting in clay, path-traced rendering, and Rapier physics games."
      apiKey={import.meta.env.VITE_GEMINI_API_KEY || ''}
    >
      <div className="forma mk-app" {...ui.attrs} data-mode={ed.mode} data-immersive={playing && !showEditor ? '' : undefined}>
        <TopBar theme={theme} ui={ui} />
        <aside className="left mk-surface">
          <AddPanel />
          <Outliner />
        </aside>
        <main className={`viewport${dragging ? ' is-dragging' : ''}`} ref={viewport}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
          onDrop={onDrop}>
          {ready && <ViewportOverlay immersive={!showEditor} onToggleEditor={() => setShowEditor(!showEditor)}
            fullscreen={fullscreen} onToggleFullscreen={toggleFullscreen} />}
          {!ready && !error && <div className="boot"><Spinner /> Starting renderer…</div>}
          {error && <div className="boot boot--error">Could not start the 3D renderer: {error.message}</div>}
          {dragging && <div className="drop-hint">Drop models or scans: glTF, OBJ, FBX, STL, PLY, USDZ, splats…</div>}
        </main>
        <aside className="right mk-surface">{right}</aside>
        <footer className="statusbar">
          <span className="statusbar__msg">{ed.status}</span>
          <span className="mk-muted">{ed.backend ?? ''}</span>
          <span className="mk-muted hide-sm">
            {ed.mode === 'model' && 'Click select · G/R/S move/rotate/scale · F frame · X delete · Ctrl+Z undo · drop files to import'}
            {ed.mode === 'sculpt' && '1–7 brushes · [ ] radius · Ctrl subtract · Shift smooth · X mirror'}
            {ed.mode === 'render' && 'Orbit to re-render · Save PNG when it looks clean'}
            {ed.mode === 'play' && 'Esc stops the game'}
          </span>
        </footer>
        <Tooltips />
        <AssistantBridge theme={theme} ui={ui} />
      </div>
    </AssistantProvider>
  )
}
