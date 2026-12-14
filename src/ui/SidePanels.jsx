import { useState } from 'react'
import { Button, Badge, Progress, Input } from '@shivashirsath/morphkit/react'
import { useEditor } from './useEditor.js'
import { Icon, iconFor } from './icons.jsx'
import { Slider, Switch, Choice, Section } from './fields.jsx'
import { PRIMITIVE_LABELS } from '../engine/primitives.js'
import { BRUSHES } from '../engine/Sculptor.js'
import { ENVIRONMENTS } from '../engine/Editor.js'
import { download } from '../engine/io.js'

const MESHES = ['cube', 'sphere', 'icosphere', 'cylinder', 'cone', 'torus', 'knot', 'capsule', 'plane', 'clay']
const LIGHTS = ['sun', 'point', 'spot', 'area', 'camera', 'empty']
const TIPS = {
  sun: 'sun light: parallel rays and sharp shadows, like daylight',
  point: 'point light: shines in every direction, like a bulb',
  spot: 'spot light: a cone of light, like a torch',
  area: 'area light: a soft rectangular panel, like a studio softbox',
  camera: 'camera: sets the exact view for renders and games',
  empty: 'empty: an invisible pivot to group or parent objects',
  clay: 'clay ball: a dense sphere ready for sculpting',
  icosphere: 'ico sphere: an even, triangle-based sphere',
}
const SHORT = { sphere: 'Sphere', icosphere: 'Ico', cylinder: 'Cylinder', knot: 'Knot', capsule: 'Capsule', clay: 'Clay' }

export function AddPanel() {
  const ed = useEditor()
  const disabled = ed.mode === 'play' || ed.mode === 'render'
  const Tile = ({ k }) => (
    <button className="add-tile mk-raised" disabled={disabled} data-tip={`Add ${TIPS[k] ?? PRIMITIVE_LABELS[k].toLowerCase()}`} aria-label={`Add ${PRIMITIVE_LABELS[k]}`} onClick={() => ed.addPrimitive(k)}>
      <Icon name={k} size={20} />
      <span>{SHORT[k] ?? PRIMITIVE_LABELS[k]}</span>
    </button>
  )
  return (
    <div className="panel-block">
      <h3 className="panel-title">Add</h3>
      <div className="add-grid">{MESHES.map((k) => <Tile key={k} k={k} />)}</div>
      <div className="add-grid add-grid--small">{LIGHTS.map((k) => <Tile key={k} k={k} />)}</div>
    </div>
  )
}

export function Outliner() {
  const ed = useEditor()
  const content = ed.scene ? ed.content : []
  return (
    <div className="panel-block outliner">
      <h3 className="panel-title">Scene <Badge>{content.length}</Badge></h3>
      <ul className="tree" role="tree">
        {content.map((o) => <Node key={o.uuid} o={o} depth={0} />)}
      </ul>
      {!content.length && <p className="mk-muted hint">Empty. Add a shape, import a model, or open a sample.</p>}
    </div>
  )
}

function Node({ o, depth }) {
  const ed = useEditor()
  const [open, setOpen] = useState(false)
  const kids = o.children.filter((c) => !c.userData.isHelper)
  const selected = ed.selected === o
  return (
    <li role="treeitem" aria-selected={selected} aria-expanded={kids.length ? open : undefined}>
      <div className={`tree__row${selected ? ' is-selected' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}
        onClick={() => ed.mode !== 'play' && ed.select(o)} onDoubleClick={() => ed.focus(o)}>
        <button className={`tree__toggle${open ? ' is-open' : ''}`} style={{ visibility: kids.length ? 'visible' : 'hidden' }}
          onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label={open ? 'Collapse' : 'Expand'}><Icon name="chevron" size={12} /></button>
        <Icon name={iconFor(o)} size={14} />
        <span className="tree__name">{o.name || o.type}</span>
        {o.userData.physics?.type && o.userData.physics.type !== 'none' && (
          <span className="tree__tag" data-tip={`${o.userData.physics.type[0].toUpperCase() + o.userData.physics.type.slice(1)} physics body`}><Icon name="physics" size={13} /></span>
        )}
        {o.userData.script?.trim() && (
          <button className="tree__tag" data-tip="Has a script: click to read its code" aria-label={`Open the script of ${o.name}`}
            onClick={(e) => { e.stopPropagation(); if (ed.mode === 'play') return; ed.requestCode = o; ed.select(o); ed.emit() }}><Icon name="code" size={13} /></button>
        )}
        <button className="tree__eye" onClick={(e) => { e.stopPropagation(); ed.set(o, 'visible', !o.visible) }}
          data-tip={o.visible ? 'Hide' : 'Show'} aria-label={o.visible ? `Hide ${o.name}` : `Show ${o.name}`}>
          <Icon name={o.visible ? 'eye' : 'eyeOff'} size={13} />
        </button>
      </div>
      {open && kids.length > 0 && (
        <ul role="group">{kids.slice(0, 300).map((c) => <Node key={c.uuid} o={c} depth={depth + 1} />)}</ul>
      )}
    </li>
  )
}

export function SculptPanel() {
  const ed = useEditor()
  const sc = ed.sculptor
  const s = sc.settings
  const mesh = sc.mesh
  const [keyName, setKeyName] = useState('')
  return (
    <div className="props">
      <div className="props__head"><span className="props__icon"><Icon name="sculpt" size={18} /></span><strong>Clay sculpt</strong></div>
      {!mesh ? <p className="mk-muted hint">Select a mesh (or add a Clay Ball) to sculpt it.</p> : (
        <p className="props__info mk-muted">{mesh.name}: {mesh.geometry.attributes.position.count.toLocaleString()} vertices</p>
      )}
      <Section title="Brush">
        <div className="brushes">
          {Object.entries(BRUSHES).map(([k, b]) => (
            <button key={k} className={`brush mk-raised${s.brush === k ? ' is-active' : ''}`} onClick={() => sc.set({ brush: k })} data-tip={`${b.hint} (${b.key})`}>
              <span>{b.label}</span><kbd>{b.key}</kbd>
            </button>
          ))}
        </div>
        <p className="mk-muted hint">{BRUSHES[s.brush].hint}</p>
        <Slider label="Radius" min={0.01} max={1.5} step={0.005} value={s.radius} onChange={(radius) => sc.set({ radius })} />
        <Slider label="Strength" min={0.02} max={1} value={s.strength} onChange={(strength) => sc.set({ strength })} />
        <Switch label="Mirror X" checked={s.symmetry} onChange={(symmetry) => sc.set({ symmetry })} />
        <Switch label="Subtract" checked={s.invert} onChange={(invert) => sc.set({ invert })} />
        <Switch label="Clay matcap" checked={s.matcap} onChange={(matcap) => sc.set({ matcap })} />
      </Section>
      <Section title="Detail">
        <p className="mk-muted hint">More triangles = finer detail. Each step ×4.</p>
        <Button sm disabled={!mesh} onClick={() => sc.subdivide()}>Subdivide</Button>
      </Section>
      <Section title="Shape keys (3D morph)">
        <p className="mk-muted hint">Record a sculpted pose as a morph target you can blend 0–1 (faces, expressions, damage).</p>
        {!sc.shapeKey ? (
          <Button sm disabled={!mesh} onClick={() => sc.startShapeKey()}>Start new shape key</Button>
        ) : <>
          <Input placeholder="Name, e.g. Smile" value={keyName} onChange={(e) => setKeyName(e.target.value)} />
          <div className="props__actions">
            <Button sm primary onClick={() => { sc.saveShapeKey(keyName.trim()); setKeyName('') }}>Save shape key</Button>
            <Button sm onClick={() => sc.cancelShapeKey()}>Cancel</Button>
          </div>
        </>}
        {mesh?.morphTargetInfluences?.length > 0 && Object.entries(mesh.morphTargetDictionary).map(([n, i]) => (
          <Slider key={n} label={n} value={mesh.morphTargetInfluences[i]} onChange={(v) => ed.set(mesh.morphTargetInfluences, String(i), v)} />
        ))}
      </Section>
      <Section title="Keys" open={false}>
        <ul className="keys mk-muted">
          <li><kbd>1</kbd>–<kbd>7</kbd> brushes · <kbd>[</kbd> <kbd>]</kbd> radius</li>
          <li><kbd>Ctrl</kbd>/<kbd>Alt</kbd> drag: subtract · <kbd>Shift</kbd> drag: smooth</li>
          <li><kbd>X</kbd> mirror · <kbd>F</kbd> frame · drag empty space to orbit</li>
          <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undo a stroke</li>
        </ul>
      </Section>
    </div>
  )
}

const SAMPLE_STEPS = [[64, '64'], [256, '256'], [512, '512'], [1024, '1024'], [4096, '4096'], [0, 'Unlimited']]

export function RenderPanel() {
  const ed = useEditor()
  const pr = ed.pathRender
  const st = pr.settings
  const v = ed.view
  const [busy, setBusy] = useState(false)
  const pct = st.maxSamples ? Math.min(100, (pr.samples / st.maxSamples) * 100) : null
  const save = async () => {
    setBusy(true)
    const url = await ed.capture()
    download(url, `forma-render-${pr.samples}spp.png`)
    setBusy(false)
  }
  return (
    <div className="props">
      <div className="props__head"><span className="props__icon"><Icon name="render" size={18} /></span><strong>Render</strong>
        <Badge>{pr.supported ? 'Path traced' : 'Raster'}</Badge></div>
      {pr.supported ? (
        <div className="render-status">
          <div className="render-status__line">
            <span>{stageLabel(pr.stage)}</span>
            <strong>{pr.samples} {st.maxSamples ? `/ ${st.maxSamples}` : ''} spp</strong>
          </div>
          <Progress max={100} value={pct ?? undefined} />
        </div>
      ) : <p className="mk-muted hint">This browser has no WebGPU, so Render uses the real-time renderer. Use Chrome, Edge or Safari 26+ for path tracing.</p>}
      <div className="props__actions">
        <Button primary onClick={save} disabled={busy}><Icon name="image" /> Save PNG</Button>
        {pr.supported && <Button onClick={() => pr.applySettings({})}>Restart</Button>}
      </div>
      {pr.supported && (
        <Section title="Quality">
          <Choice label="Samples" value={String(st.maxSamples)} onChange={(x) => pr.applySettings({ maxSamples: +x })} options={SAMPLE_STEPS.map(([a, b]) => [String(a), b])} />
          <Slider label="Bounces" min={1} max={20} step={1} value={st.bounces} onChange={(bounces) => pr.applySettings({ bounces })} />
          <Slider label="Res. scale" min={0.25} max={1} step={0.05} value={st.renderScale} onChange={(renderScale) => pr.applySettings({ renderScale })} />
          <Slider label="Denoise glossy" min={0} max={1} value={st.filterGlossy} onChange={(filterGlossy) => pr.applySettings({ filterGlossy })} />
        </Section>
      )}
      <Section title="Lighting">
        <Choice label="HDRI" value={v.env} onChange={(env) => ed.applyView({ env })} options={Object.entries(ENVIRONMENTS).map(([k, e]) => [k, e.label])} />
        <Slider label="Strength" min={0} max={3} value={v.envIntensity} onChange={(envIntensity) => ed.applyView({ envIntensity })} />
        <Slider label="Rotation°" min={0} max={360} step={1} value={v.envRotation} onChange={(envRotation) => ed.applyView({ envRotation })} />
        <Slider label="Exposure" min={0.1} max={3} value={v.exposure} onChange={(exposure) => ed.applyView({ exposure })} />
        <Switch label="Show HDRI" checked={v.showBackground} onChange={(showBackground) => ed.applyView({ showBackground })} />
      </Section>
    </div>
  )
}

function stageLabel(s) {
  return { building: 'Building BVH…', compiling: 'Compiling kernels…', rendering: 'Rendering', denoising: 'Denoising', complete: 'Done' }[s] ?? 'Starting…'
}

export function PlayPanel() {
  const ed = useEditor()
  return (
    <div className="props">
      <div className="props__head"><span className="props__icon"><Icon name="game" size={18} /></span><strong>Playing</strong></div>
      <p className="mk-muted hint">Physics and scripts are running. Everything snaps back when you stop.</p>
      <Button primary onClick={() => ed.setMode('model')}><Icon name="stop" /> Stop (Esc)</Button>
      <Section title="How to make a game">
        <ol className="howto mk-muted">
          <li>Give the ground and walls a <b>Static</b> physics body.</li>
          <li>Give things that fall or get pushed a <b>Dynamic</b> body.</li>
          <li>Add a <b>Script</b> to the player: read <code>api.input</code>, call <code>api.impulse()</code>.</li>
          <li>Use <code>api.camera.follow()</code> and <code>api.hud()</code> for a game feel.</li>
          <li>Add a Camera object to set the exact game view.</li>
        </ol>
      </Section>
    </div>
  )
}
