import { useRef, useState } from 'react'
import { Button, Menu, MenuItem, Dialog, Tabs } from '@shivashirsath/morphkit/react'
import { MorphPicker } from '@shivashirsath/morphkit/react'
import { AssistantSettings } from '@shivashirsath/assistant'
import { useEditor } from './useEditor.js'
import { Icon } from './icons.jsx'
import { startPlay } from './playView.js'
import { STYLE_OPTIONS } from '../theme/style.js'
import { GenerateDialog } from './GenerateDialog.jsx'
import { SAMPLES, loadSample } from '../engine/samples.js'
import { importFiles, exportAs, saveProjectFile, loadProject, download, IMPORT_EXTENSIONS } from '../engine/io.js'

const MODES = [
  ['model', 'Model', 'model', 'Model: add, move and edit objects'],
  ['sculpt', 'Sculpt', 'sculpt', 'Sculpt: shape the selected mesh like clay'],
  ['render', 'Render', 'render', 'Render: path-traced, photo-real image'],
]

export function TopBar({ theme, ui }) {
  const ed = useEditor()
  const importRef = useRef(null)
  const openRef = useRef(null)
  const [stylesOpen, setStylesOpen] = useState(false)
  const [genOpen, setGenOpen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)

  const run = (fn) => async () => {
    document.querySelectorAll('.mk-menu:popover-open').forEach((m) => m.hidePopover())
    try {
      await fn()
    } catch (err) {
      console.error(err)
      ed.setStatus(`⚠ ${err.message}`)
    }
  }

  return (
    <header className="topbar mk-surface">
      <div className="brand">
        <span className="brand__mark" aria-hidden="true" />
        <span className="brand__name">Forma</span>
      </div>

      <nav className="menus">
        <Button sm popoverTarget="menu-file" style={{ anchorName: '--menu-file' }} data-tip="Import, open, save and export">File</Button>
        <Menu id="menu-file" className="dropdown" style={{ positionAnchor: '--menu-file' }}>
          <MenuItem onClick={run(() => importRef.current.click())}><Icon name="import" /> Import model / scan…</MenuItem>
          <MenuItem onClick={run(() => openRef.current.click())}><Icon name="folder" /> Open project…</MenuItem>
          <MenuItem onClick={run(() => saveProjectFile(ed))}><Icon name="save" /> Save project (.forma)</MenuItem>
          <hr className="mk-divider" />
          <MenuItem onClick={run(async () => ed.setStatus(`Exported ${await exportAs(ed, 'glb')}`))}><Icon name="export" /> Export scene .glb</MenuItem>
          <MenuItem onClick={run(async () => ed.setStatus(`Exported ${await exportAs(ed, 'glb', true)}`))} disabled={!ed.selected}><Icon name="export" /> Export selected .glb</MenuItem>
          <MenuItem onClick={run(async () => ed.setStatus(`Exported ${await exportAs(ed, 'obj')}`))}><Icon name="export" /> Export .obj</MenuItem>
          <MenuItem onClick={run(async () => ed.setStatus(`Exported ${await exportAs(ed, 'stl')}`))}><Icon name="export" /> Export .stl (3D print)</MenuItem>
          <MenuItem onClick={run(async () => ed.setStatus(`Exported ${await exportAs(ed, 'usdz')}`))}><Icon name="export" /> Export .usdz (AR)</MenuItem>
          <MenuItem onClick={run(async () => download(await ed.capture(), 'forma-view.png'))}><Icon name="image" /> Save view as PNG</MenuItem>
        </Menu>

        <Button sm popoverTarget="menu-samples" style={{ anchorName: '--menu-samples' }} data-tip="Open a ready-made scene or game">Samples</Button>
        <Menu id="menu-samples" className="dropdown" style={{ positionAnchor: '--menu-samples' }}>
          {Object.entries(SAMPLES).map(([k, s]) => (
            <MenuItem key={k} onClick={run(() => loadSample(ed, k))}>
              <span className="menu-2line"><b>{s.label}</b><small className="mk-muted">{s.hint}</small></span>
            </MenuItem>
          ))}
        </Menu>

        <Button sm onClick={() => setGenOpen(true)} disabled={ed.mode === 'play'} data-tip="Generate a model from a description with Gemini AI (free)"><Icon name="sparkle" /> Generate</Button>

        <Button sm icon onClick={() => ed.history.undo()} disabled={!ed.history.undos.length} data-tip="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></Button>
        <Button sm icon onClick={() => ed.history.redo()} disabled={!ed.history.redos.length} data-tip="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" /></Button>
      </nav>

      <div className="modes mk-tabs" role="group" aria-label="Mode">
        {MODES.map(([m, label, icon, tip]) => (
          <button key={m} type="button" className="mk-tab" aria-pressed={ed.mode === m} disabled={ed.mode === 'play'} data-tip={tip} onClick={run(() => ed.setMode(m))}>
            <Icon name={icon} /> {label}
          </button>
        ))}
      </div>
      <Button sm primary={ed.mode !== 'play'} className="play-btn" onClick={ed.mode === 'play' ? run(() => ed.setMode('model')) : () => startPlay(ed).catch((err) => ed.setStatus(`⚠ ${err.message}`))}
        data-tip={ed.mode === 'play' ? 'Stop and return to the editor (Esc)' : 'Play the scene full screen: physics and scripts run'}>
        <Icon name={ed.mode === 'play' ? 'stop' : 'play'} /> {ed.mode === 'play' ? 'Stop' : 'Play'}
      </Button>

      <div className="theme">
        <div data-tip="Interface style: Clay 3D blends clay and 3D"><Tabs label="Interface style"
          value={STYLE_OPTIONS.some(([v]) => v === ui.value) ? ui.value : null}
          options={STYLE_OPTIONS} onChange={(m) => ui.choose(m)} /></div>
        <Button sm icon onClick={() => theme.setScheme(theme.scheme === 'dark' ? 'light' : 'dark')} data-tip={theme.scheme === 'dark' ? 'Switch to light' : 'Switch to dark'} aria-label="Toggle light or dark">
          <Icon name={theme.scheme === 'dark' ? 'moon' : 'sun'} />
        </Button>
        <Button sm icon onClick={() => setStylesOpen(true)} data-tip="All interface styles" aria-label="All interface styles"><Icon name="palette" /></Button>
        <Button sm onClick={() => setAssistantOpen(true)} data-tip="Configure Gemini AI Assistant for Forma">AI Settings</Button>
      </div>

      <Dialog open={assistantOpen} onClose={() => setAssistantOpen(false)} className="assistant-settings-dialog">
        <AssistantSettings title="Forma AI Assistant Settings" />
        <div className="dialog-actions"><Button onClick={() => setAssistantOpen(false)}>Done</Button></div>
      </Dialog>

      <Dialog open={stylesOpen} onClose={() => setStylesOpen(false)}>
        <h2 className="mk-heading">Interface style</h2>
        <p className="mk-muted">Forma's own style is <b>Clay 3D</b>, a blend of Clay and 3D. Pick any morphkit material below to use it instead.</p>
        <div className="dialog-actions dialog-actions--start">
          <Button sm primary={ui.combined} onClick={() => ui.choose('clay3d')}>{ui.combined ? '✓ ' : ''}Use Clay 3D</Button>
        </div>
        <MorphPicker value={{ ...theme, morph: ui.combined ? null : theme.morph }}
          onChange={(s) => { if (s.morph) ui.choose(s.morph); if (s.scheme) theme.setScheme(s.scheme) }} />
        <div className="dialog-actions"><Button onClick={() => setStylesOpen(false)}>Done</Button></div>
      </Dialog>

      <GenerateDialog open={genOpen} onClose={() => setGenOpen(false)} />

      <input ref={importRef} type="file" hidden multiple accept={[...IMPORT_EXTENSIONS, 'bin', 'mtl', 'png', 'jpg', 'jpeg', 'webp', 'ktx2'].map((e) => '.' + e).join(',')}
        onChange={run(async () => {
          const files = importRef.current.files
          if (files.length) await importFiles(ed, files)
          importRef.current.value = ''
        })} />
      <input ref={openRef} type="file" hidden accept=".forma,.json"
        onChange={run(async () => {
          const f = openRef.current.files[0]
          if (f) await loadProject(ed, await f.text())
          openRef.current.value = ''
          ed.setStatus(`Opened ${f.name}`)
        })} />
    </header>
  )
}
