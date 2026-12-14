import { useRef, useState } from 'react'
import { Button, Menu, MenuItem, Dialog, Tabs } from '@shivashirsath/morphkit/react'
import { MorphPicker } from '@shivashirsath/morphkit/react'
import { useEditor } from './useEditor.js'
import { Icon } from './icons.jsx'
import { SAMPLES, loadSample } from '../engine/samples.js'
import { importFiles, exportAs, saveProjectFile, loadProject, download, IMPORT_EXTENSIONS } from '../engine/io.js'

const MODES = [
  ['model', 'Model', 'model'],
  ['sculpt', 'Sculpt', 'sculpt'],
  ['render', 'Render', 'render'],
]

export function TopBar({ theme }) {
  const ed = useEditor()
  const importRef = useRef(null)
  const openRef = useRef(null)
  const [stylesOpen, setStylesOpen] = useState(false)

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
        <Button sm popoverTarget="menu-file" style={{ anchorName: '--menu-file' }}>File</Button>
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

        <Button sm popoverTarget="menu-samples" style={{ anchorName: '--menu-samples' }}>Samples</Button>
        <Menu id="menu-samples" className="dropdown" style={{ positionAnchor: '--menu-samples' }}>
          {Object.entries(SAMPLES).map(([k, s]) => (
            <MenuItem key={k} onClick={run(() => loadSample(ed, k))}>
              <span className="menu-2line"><b>{s.label}</b><small className="mk-muted">{s.hint}</small></span>
            </MenuItem>
          ))}
        </Menu>

        <Button sm icon onClick={() => ed.history.undo()} disabled={!ed.history.undos.length} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></Button>
        <Button sm icon onClick={() => ed.history.redo()} disabled={!ed.history.redos.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" /></Button>
      </nav>

      <div className="modes mk-tabs" role="group" aria-label="Mode">
        {MODES.map(([m, label, icon]) => (
          <button key={m} type="button" className="mk-tab" aria-pressed={ed.mode === m} disabled={ed.mode === 'play'} onClick={run(() => ed.setMode(m))}>
            <Icon name={icon} /> {label}
          </button>
        ))}
      </div>
      <Button sm primary={ed.mode !== 'play'} className="play-btn" onClick={run(() => ed.setMode(ed.mode === 'play' ? 'model' : 'play'))}>
        <Icon name={ed.mode === 'play' ? 'stop' : 'play'} /> {ed.mode === 'play' ? 'Stop' : 'Play'}
      </Button>

      <div className="theme">
        <Tabs label="Interface style" value={['clay', '3d'].includes(theme.morph) ? theme.morph : null}
          options={[['clay', 'Clay'], ['3d', '3D']]} onChange={(m) => theme.setMorph(m)} />
        <Button sm icon onClick={() => theme.setScheme(theme.scheme === 'dark' ? 'light' : 'dark')} title="Light / dark" aria-label="Toggle light or dark">
          {theme.scheme === 'dark' ? '☾' : '☀'}
        </Button>
        <Button sm icon onClick={() => setStylesOpen(true)} title="All interface styles" aria-label="All interface styles"><Icon name="palette" /></Button>
      </div>

      <Dialog open={stylesOpen} onClose={() => setStylesOpen(false)}>
        <h2 className="mk-heading">Interface style</h2>
        <p className="mk-muted">Forma ships with Clay and 3D; every morphkit material works.</p>
        <MorphPicker value={theme} onChange={theme.set} />
        <div className="dialog-actions"><Button onClick={() => setStylesOpen(false)}>Done</Button></div>
      </Dialog>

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
