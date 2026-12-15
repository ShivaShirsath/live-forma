import { useEffect, useState } from 'react'
import * as THREE from 'three/webgpu'
import { Button, Input, Textarea, Badge } from '@shivashirsath/morphkit/react'
import { useEditor } from './useEditor.js'
import { Vec3, Slider, Color, Switch, Choice, Section, Num } from './fields.jsx'
import { Icon, iconFor } from './icons.jsx'
import { ENVIRONMENTS } from '../engine/Editor.js'
import { describe } from '../engine/io.js'
import { PHYSICS_DEFAULT, SCRIPT_TEMPLATE } from '../engine/Player.js'
import { CodeEditor, highlight } from './CodeEditor.jsx'
import { buildFromCode, placeModel } from '../ai/generate.js'

const DEG = 180 / Math.PI
const hex = (c) => '#' + c.getHexString()

export const MATERIAL_PRESETS = {
  Clay: { color: 0xc9a58a, roughness: 0.62, metalness: 0, sheen: 0.25 },
  Plastic: { color: 0xe8e8ea, roughness: 0.3, metalness: 0, clearcoat: 0.3 },
  Metal: { color: 0xc9ccd1, roughness: 0.25, metalness: 1 },
  Gold: { color: 0xffc35a, roughness: 0.18, metalness: 1 },
  Chrome: { color: 0xf4f6f8, roughness: 0.03, metalness: 1 },
  Glass: { color: 0xffffff, roughness: 0, metalness: 0, transmission: 1, ior: 1.5, thickness: 0.5 },
  Paint: { color: 0x9b0f12, roughness: 0.35, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.03 },
  Rubber: { color: 0x1a1a1c, roughness: 0.92, metalness: 0 },
  Emissive: { color: 0x111111, emissive: 0x29e6ff, emissiveIntensity: 3 },
}

export function Properties() {
  const ed = useEditor()
  const o = ed.selected
  if (!o) return <WorldProps />
  const mats = materialsOf(o)
  return (
    <div className="props">
      <div className="props__head">
        <span className="props__icon" data-tip={typeLabel(o)} aria-hidden="true"><Icon name={iconFor(o)} size={18} /></span>
        <Input key={o.uuid} defaultValue={o.name} aria-label="Name"
          onBlur={(e) => e.target.value !== o.name && ed.set(o, 'name', e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </div>
      <div className="props__actions">
        <Button sm icon onClick={() => ed.focus()} data-tip="Frame: zoom the view to it (F)" aria-label="Frame"><Icon name="frame" /></Button>
        <Button sm icon onClick={() => ed.duplicate()} data-tip="Duplicate (Ctrl+D)" aria-label="Duplicate"><Icon name="copy" /></Button>
        <Button sm icon onClick={() => ed.remove()} data-tip="Delete (X)" aria-label="Delete"><Icon name="trash" /></Button>
        <span className="props__info mk-muted">{typeLabel(o)} · {describe(o)}</span>
      </div>

      <Section title="Transform">
        <Vec3 label="Location" value={o.position.toArray()} onChange={(v) => ed.set(o, 'position', new THREE.Vector3(...v))} />
        <Vec3 label="Rotation°" step={5} digits={1} value={[o.rotation.x * DEG, o.rotation.y * DEG, o.rotation.z * DEG]}
          onChange={(v) => ed.set(o, 'rotation', new THREE.Euler(v[0] / DEG, v[1] / DEG, v[2] / DEG))} />
        <Vec3 label="Scale" value={o.scale.toArray()} onChange={(v) => ed.set(o, 'scale', new THREE.Vector3(...v))} />
        <Switch label="Visible" checked={o.visible} onChange={(v) => ed.set(o, 'visible', v)} />
        {o.isGaussianSplat && (
          <div className="row"><span className="row__label">Scan</span>
            <Button sm onClick={() => ed.set(o, 'rotation', new THREE.Euler(o.rotation.x + Math.PI, o.rotation.y, o.rotation.z))}>Flip upright</Button>
          </div>
        )}
      </Section>

      {o.isLight && <LightProps light={o} />}
      {mats.length > 0 && <MaterialProps object={o} materials={mats} />}
      {o.isPoints && (
        <Section title="Point cloud">
          <Slider label="Point size" min={0.001} max={0.05} step={0.001} value={o.material.size} onChange={(v) => ed.set(o.material, 'size', v)} />
        </Section>
      )}
      {o.userData.generated && <GeneratedProps object={o} />}
      <ShapeKeys object={o} />
      <Animations object={o} />
      {!o.isLight && !o.isCamera && <PhysicsProps object={o} />}
      <ScriptProps object={o} />
    </div>
  )
}

function typeLabel(o) {
  if (o.isGaussianSplat) return 'Gaussian splat scan'
  if (o.isPoints) return 'Point cloud'
  if (o.isLight) return o.type.replace('Light', ' light')
  if (o.isCamera) return 'Camera'
  if (o.isMesh) return 'Mesh'
  return 'Group'
}

function materialsOf(o) {
  const set = new Set()
  o.traverse((m) => {
    if (m.isMesh && !m.isGaussianSplat) for (const mat of [m.material].flat()) if (mat?.isMeshStandardMaterial) set.add(mat)
  })
  return [...set]
}

function LightProps({ light: l }) {
  const ed = useEditor()
  return (
    <Section title="Light">
      <Color label="Color" value={hex(l.color)} onChange={(v) => ed.set(l, 'color', v)} />
      <Slider label="Intensity" min={0} max={l.isDirectionalLight ? 10 : l.isRectAreaLight ? 40 : 200} step={0.1} value={l.intensity}
        onChange={(v) => ed.set(l, 'intensity', v)} />
      {'castShadow' in l && !l.isRectAreaLight && <Switch label="Shadows" checked={l.castShadow} onChange={(v) => ed.set(l, 'castShadow', v)} />}
      {l.isSpotLight && <>
        <Slider label="Cone°" min={1} max={89} step={1} value={l.angle * DEG} onChange={(v) => ed.set(l, 'angle', v / DEG)} />
        <Slider label="Softness" value={l.penumbra} onChange={(v) => ed.set(l, 'penumbra', v)} />
      </>}
      {l.isRectAreaLight && <>
        <Slider label="Width" min={0.1} max={10} step={0.1} value={l.width} onChange={(v) => ed.set(l, 'width', v)} />
        <Slider label="Height" min={0.1} max={10} step={0.1} value={l.height} onChange={(v) => ed.set(l, 'height', v)} />
      </>}
    </Section>
  )
}

function MaterialProps({ object, materials }) {
  const ed = useEditor()
  const [index, setIndex] = useState(0)
  const m = materials[Math.min(index, materials.length - 1)]
  const phys = m.isMeshPhysicalMaterial
  const S = (path) => (v) => ed.set(m, path, v)

  const applyPreset = (name) => {
    const next = new THREE.MeshPhysicalMaterial({ ...MATERIAL_PRESETS[name], name, map: m.map ?? null, normalMap: m.normalMap ?? null })
    object.traverse((mesh) => {
      if (!mesh.isMesh) return
      if (Array.isArray(mesh.material)) {
        const arr = mesh.material.map((x) => (x === m ? next : x))
        if (arr.some((x, i) => x !== mesh.material[i])) ed.set(mesh, 'material', arr)
      } else if (mesh.material === m) ed.set(mesh, 'material', next)
    })
    ed.emit('material')
  }
  const toPhysical = () => {
    const next = new THREE.MeshPhysicalMaterial()
    THREE.MeshStandardMaterial.prototype.copy.call(next, m)
    object.traverse((mesh) => mesh.isMesh && mesh.material === m && ed.set(mesh, 'material', next))
  }

  return (
    <Section title={`Material${materials.length > 1 ? `s (${materials.length})` : ''}`}>
      {materials.length > 1 && (
        <Choice label="Slot" value={String(index)} onChange={(v) => setIndex(+v)}
          options={materials.map((x, i) => [String(i), x.name || `Material ${i + 1}`])} />
      )}
      <div className="presets">
        {Object.keys(MATERIAL_PRESETS).map((p) => (
          <button key={p} className="mk-chip preset" onClick={() => applyPreset(p)}>{p}</button>
        ))}
      </div>
      <Color label="Base color" value={hex(m.color)} onChange={S('color')} />
      <Slider label="Roughness" value={m.roughness} onChange={S('roughness')} />
      <Slider label="Metallic" value={m.metalness} onChange={S('metalness')} />
      {phys ? <>
        <Slider label="Clearcoat" value={m.clearcoat} onChange={S('clearcoat')} />
        {m.clearcoat > 0 && <Slider label="Coat rough." value={m.clearcoatRoughness} onChange={S('clearcoatRoughness')} />}
        <Slider label="Transmission" value={m.transmission} onChange={S('transmission')} />
        {m.transmission > 0 && <>
          <Slider label="IOR" min={1} max={2.4} value={m.ior} onChange={S('ior')} />
          <Slider label="Thickness" min={0} max={5} value={m.thickness} onChange={S('thickness')} />
        </>}
        <Slider label="Sheen" value={m.sheen} onChange={S('sheen')} />
        <Slider label="Iridescence" value={m.iridescence} onChange={S('iridescence')} />
      </> : (
        <div className="row"><span className="row__label" /><Button sm onClick={toPhysical}>Enable glass, coat & sheen</Button></div>
      )}
      <Color label="Emission" value={hex(m.emissive)} onChange={S('emissive')} />
      <Slider label="Emit strength" min={0} max={20} step={0.1} value={m.emissiveIntensity} onChange={S('emissiveIntensity')} />
      <Slider label="Opacity" value={m.opacity} onChange={(v) => {
        ed.set(m, 'transparent', v < 1)
        ed.set(m, 'opacity', v)
      }} />
      <Switch label="Wireframe" checked={m.wireframe} onChange={S('wireframe')} />
      <Switch label="Flat shading" checked={m.flatShading} onChange={S('flatShading')} />
    </Section>
  )
}

/** Morph targets / shape keys: from glTF files or recorded in Sculpt mode. */
function ShapeKeys({ object }) {
  const ed = useEditor()
  const meshes = []
  object.traverse((m) => m.isMesh && m.morphTargetInfluences?.length && meshes.push(m))
  if (!meshes.length) return null
  return (
    <Section title="Shape keys (morphs)">
      {meshes.map((m) => {
        const names = Object.entries(m.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1])
        return names.map(([name, i]) => (
          <Slider key={m.uuid + i} label={name} value={m.morphTargetInfluences[i]}
            onChange={(v) => ed.set(m.morphTargetInfluences, String(i), v)} />
        ))
      })}
    </Section>
  )
}

function Animations({ object }) {
  const ed = useEditor()
  if (!object.animations?.length) return null
  const mixer = ed.mixers.get(object)
  const playing = mixer && mixer._actions.some((a) => a.isRunning())
  const play = (clip) => {
    let mx = ed.mixers.get(object)
    if (!mx) ed.mixers.set(object, (mx = new THREE.AnimationMixer(object)))
    mx.stopAllAction()
    mx.clipAction(clip).play()
    ed.emit()
  }
  return (
    <Section title={`Animation (${object.animations.length})`}>
      {object.animations.map((clip) => (
        <div className="row" key={clip.uuid}>
          <span className="row__label" data-tip={clip.name}>{clip.name || 'Clip'}</span>
          <Button sm onClick={() => play(clip)}><Icon name="play" size={12} /> {clip.duration.toFixed(1)}s</Button>
        </div>
      ))}
      {playing && <Button sm onClick={() => { mixer.stopAllAction(); ed.emit() }}><Icon name="stop" size={12} /> Stop</Button>}
    </Section>
  )
}

function PhysicsProps({ object }) {
  const ed = useEditor()
  const p = { ...PHYSICS_DEFAULT, ...object.userData.physics }
  const set = (patch) => ed.set(object, 'userData.physics', { ...p, ...patch })
  return (
    <Section title="Physics" open={p.type !== 'none'}>
      <Choice label="Body" value={p.type} onChange={(type) => set({ type })}
        options={[['none', 'None'], ['static', 'Static (ground, walls)'], ['dynamic', 'Dynamic (falls, collides)'], ['kinematic', 'Kinematic (moved by script)']]} />
      {p.type !== 'none' && <>
        <Choice label="Collider" value={p.shape} onChange={(shape) => set({ shape })}
          options={[['auto', 'Auto'], ['box', 'Box'], ['sphere', 'Sphere'], ['capsule', 'Capsule'], ['hull', 'Convex hull'], ['mesh', 'Exact mesh (static)']]} />
        {p.type === 'dynamic' && <Num label="Mass kg" value={p.mass} step={0.1} min={0.01} onChange={(mass) => set({ mass })} />}
        <Slider label="Friction" min={0} max={2} value={p.friction} onChange={(friction) => set({ friction })} />
        <Slider label="Bounce" value={p.restitution} onChange={(restitution) => set({ restitution })} />
      </>}
    </Section>
  )
}

function GeneratedProps({ object }) {
  const ed = useEditor()
  const [editing, setEditing] = useState(false)
  const gen = object.userData.generated
  const rebuild = async (code) => {
    try {
      const built = await buildFromCode(code, { prompt: gen.prompt, model: gen.model })
      await placeModel(ed, built, { replace: object })
      ed.setStatus(`Rebuilt ${built.object.name}`)
    } catch (err) {
      ed.setStatus(`⚠ The code failed: ${err.message}`)
    }
  }
  return (
    <Section title="Generated model" actions={<Button sm onClick={() => setEditing(true)} data-tip="Edit the code that builds this model"><Icon name="code" size={12} /> Code</Button>}>
      {gen.prompt && <p className="mk-muted hint">“{gen.prompt}”{gen.model ? ` · ${gen.model}` : ''}</p>}
      <Button sm block onClick={() => setEditing(true)}>Edit code and rebuild</Button>
      <CodeEditor open={editing} title={object.name} source="Forma kit code" code={gen.code}
        hint="Tab indents · Ctrl/⌘+S rebuilds the model" saveLabel="Rebuild"
        onClose={() => setEditing(false)} onSave={(code) => { setEditing(false); rebuild(code) }} />
    </Section>
  )
}

function ScriptProps({ object }) {
  const ed = useEditor()
  const [editing, setEditing] = useState(false)
  // the scene list's {} button asks for this object's code
  useEffect(() => {
    if (ed.requestCode === object) {
      ed.requestCode = null
      setEditing(true)
    }
  })
  const code = object.userData.script ?? ''
  const lines = code ? code.split('\n').length : 0
  return (
    <Section title={`Script${lines ? ` · ${lines} lines` : ''}`} open={!!code} actions={code ? (
      <Button sm onClick={() => setEditing(true)} data-tip="Open the full code editor">Open code</Button>
    ) : (
      <Button sm onClick={() => ed.set(object, 'userData.script', SCRIPT_TEMPLATE)}><Icon name="plus" size={12} /> Add</Button>
    )}>
      {code ? <>
        {object.userData.scriptSource && <p className="mk-muted hint">Source: <code>{object.userData.scriptSource}</code></p>}
        <pre className="code-peek" onClick={() => setEditing(true)} data-tip="Click to open the code editor"
          dangerouslySetInnerHTML={{ __html: highlight(code.split('\n').slice(0, 40).join('\n')) }} />
        <Button sm block onClick={() => setEditing(true)}>Open full code ({lines} lines)</Button>
        <CodeEditor open={editing} title={object.name} source={object.userData.scriptSource} code={code}
          onClose={() => setEditing(false)}
          onSave={(next) => { ed.set(object, 'userData.script', next); ed.setStatus(`Saved script on ${object.name}`) }} />
      </> : <p className="mk-muted hint">Give this object behaviour: movement, input, collisions, scoring.</p>}
    </Section>
  )
}

export function WorldProps() {
  const ed = useEditor()
  const v = ed.view
  const set = (patch) => ed.applyView(patch)
  return (
    <div className="props">
      <div className="props__head"><span className="props__icon"><Icon name="sun" size={18} /></span><strong>World</strong>
        <Badge>{ed.backend ?? '…'}</Badge></div>
      <p className="props__info mk-muted">Nothing selected: scene lighting & look. Click an object to edit it.</p>
      <Section title="Environment light">
        <Choice label="HDRI" value={v.env} onChange={(env) => set({ env })}
          options={Object.entries(ENVIRONMENTS).map(([k, e]) => [k, e.label])} />
        <Slider label="Strength" min={0} max={3} value={v.envIntensity} onChange={(envIntensity) => set({ envIntensity })} />
        <Slider label="Rotation°" min={0} max={360} step={1} value={v.envRotation} onChange={(envRotation) => set({ envRotation })} />
        <Slider label="Exposure" min={0.1} max={3} value={v.exposure} onChange={(exposure) => set({ exposure })} />
      </Section>
      <Section title="Background">
        <Switch label="Show HDRI" checked={v.showBackground} onChange={(showBackground) => set({ showBackground })} />
        {v.showBackground
          ? <Slider label="Blur" value={v.backgroundBlur} onChange={(backgroundBlur) => set({ backgroundBlur })} />
          : <Color label="Color" value={v.background} onChange={(background) => set({ background })} />}
      </Section>
      <Section title="Viewport">
        <Switch label="Grid" checked={v.grid} onChange={(grid) => set({ grid })} />
        <Switch label="Shadows" checked={v.shadows} onChange={(shadows) => set({ shadows })} />
      </Section>
    </div>
  )
}
