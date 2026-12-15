// Forma editor core: scene, viewport, selection, gizmo, undo history and mode switching.
// The React UI reads `editor` through subscribe()/version and calls its methods; nothing here imports React.
import * as THREE from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js'
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh'
import { History, AddCommand, RemoveCommand, TransformCommand, ValueCommand } from './history.js'
import { Sculptor } from './Sculptor.js'
import { PathRender } from './PathRender.js'
import { Player } from './Player.js'
import { createPrimitive } from './primitives.js'

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree
THREE.Mesh.prototype.raycast = acceleratedRaycast

export const ENVIRONMENTS = {
  studio: { label: 'Studio', url: '/env/studio.hdr' },
  sunset: { label: 'Sunset', url: '/env/sunset.hdr' },
  outdoor: { label: 'Sky', url: '/env/outdoor.hdr' },
}

export class Editor {
  constructor() {
    this.version = 0
    this.listeners = new Set()
    this.mode = 'model' // model | sculpt | render | play
    this.tool = 'translate'
    this.selected = null
    this.status = 'Ready'
    this.history = new History(this)
    this.mixers = new Map()
    this.view = {
      env: 'studio', envIntensity: 1, envRotation: 0, showBackground: false, backgroundBlur: 0.6,
      background: '#25272c', exposure: 1, grid: true, shadows: true,
    }
    this.gpu = typeof navigator !== 'undefined' && !!navigator.gpu
  }

  // ---------- events ----------
  subscribe = (fn) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getVersion = () => this.version
  emit(kind = 'change') {
    this.version++
    if (kind === 'graph') this.syncPickers()
    if (this.mode === 'render') this.pathRender?.invalidate(kind)
    for (const fn of this.listeners) fn(kind)
  }
  setStatus(text) {
    this.status = text
    this.emit('status')
  }

  // ---------- setup ----------
  async mount(container) {
    this.container = container
    const canvas = document.createElement('canvas')
    canvas.className = 'viewport-canvas'
    container.append(canvas)
    this.canvas = canvas

    const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: false })
    await renderer.init()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer = renderer
    this.backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
    THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())

    this.scene = new THREE.Scene()
    this.scene.name = 'Scene'
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000)
    this.camera.position.set(5.5, 3.6, 6.5)

    const controls = new OrbitControls(this.camera, canvas)
    controls.enableDamping = true
    controls.dampingFactor = 0.12
    controls.target.set(0, 0.6, 0)
    controls.addEventListener('change', () => this.pathRender?.cameraMoved())
    this.controls = controls

    // Helpers live in the scene (one renderer pass) but are tagged so save/export/path tracing skip them.
    this.helpers = new THREE.Group()
    this.helpers.name = '__helpers'
    this.helpers.userData.isHelper = true
    this.grid = new THREE.GridHelper(40, 40, 0x6b6f78, 0x3a3d44)
    this.grid.material.transparent = true
    this.grid.material.opacity = 0.55
    this.helpers.add(this.grid)
    this.selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0xffb547)
    this.selectionBox.visible = false
    this.helpers.add(this.selectionBox)
    this.pickers = new THREE.Group()
    this.helpers.add(this.pickers)

    const gizmo = new TransformControls(this.camera, canvas)
    gizmo.addEventListener('dragging-changed', (e) => {
      controls.enabled = !e.value
      if (e.value) this._dragStart = TransformCommand.capture(gizmo.object)
      else if (gizmo.object && this._dragStart) {
        this.history.push(new TransformCommand(gizmo.object, this._dragStart, TransformCommand.capture(gizmo.object)))
        this._dragStart = null
        this.emit('transform')
      }
    })
    gizmo.addEventListener('objectChange', () => this.emit('transform'))
    this.gizmo = gizmo
    this.helpers.add(gizmo.getHelper())
    this.scene.add(this.helpers)

    this.sculptor = new Sculptor(this)
    this.pathRender = new PathRender(this)
    this.player = new Player(this)

    this._bindPointer()
    this._bindKeys()
    new ResizeObserver(() => this.resize()).observe(container)
    this.resize()

    await this.applyView()
    this.clock = new THREE.Timer()
    renderer.setAnimationLoop(() => this.frame())
    this.emit('graph')
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.player?.resize(w / h)
    this.pathRender?.cameraMoved()
  }

  frame() {
    this.clock.update()
    const dt = Math.min(this.clock.getDelta(), 0.1)
    this.controls.update()
    for (const m of this.mixers.values()) m.update(dt)
    if (this.mode === 'play') this.player.update(dt)
    this.updateHelpers()

    if (this.mode === 'render' && this.pathRender.active) this.pathRender.renderSample()
    else this.renderer.render(this.scene, this.mode === 'play' ? this.player.camera : this.camera)

    if (this._capture) {
      const { resolve, type } = this._capture
      this._capture = null
      resolve(this.canvas.toDataURL(type))
    }
  }

  /** PNG of the next frame, taken in the same task as the draw (WebGPU canvases clear after present). */
  capture(type = 'image/png') {
    return new Promise((resolve) => (this._capture = { resolve, type }))
  }

  // ---------- environment / look ----------
  async loadEnv(name) {
    this._envCache ??= {}
    if (!this._envCache[name]) {
      const tex = await new HDRLoader().loadAsync(ENVIRONMENTS[name].url)
      tex.mapping = THREE.EquirectangularReflectionMapping
      this._envCache[name] = tex
    }
    return this._envCache[name]
  }

  async applyView(patch = {}) {
    Object.assign(this.view, patch)
    const v = this.view
    const tex = await this.loadEnv(v.env)
    this.scene.environment = tex
    this.scene.environmentIntensity = v.envIntensity
    this.scene.environmentRotation.y = THREE.MathUtils.degToRad(v.envRotation)
    this.scene.backgroundRotation.y = this.scene.environmentRotation.y
    this.scene.background = v.showBackground ? tex : new THREE.Color(v.background)
    this.scene.backgroundBlurriness = v.showBackground ? v.backgroundBlur : 0
    this.scene.backgroundIntensity = v.envIntensity
    this.renderer.toneMappingExposure = v.exposure
    this.grid.visible = v.grid && this.mode !== 'play'
    this.renderer.shadowMap.enabled = v.shadows
    this.emit('environment')
  }

  // ---------- content ----------
  /** Top-level user objects (everything but the helpers group). */
  get content() {
    return this.scene.children.filter((o) => !o.userData.isHelper)
  }

  add(object, { select = true, parent = this.scene } = {}) {
    this.history.execute(new AddCommand(this, object, parent))
    if (select) this.select(object)
    return object
  }

  addPrimitive(kind) {
    const obj = createPrimitive(kind)
    const t = this.controls.target
    if (!obj.isLight || obj.isPointLight || obj.isSpotLight || obj.isRectAreaLight) obj.position.x += Math.round(t.x)
    return this.add(obj)
  }

  remove(object = this.selected) {
    if (!object || object.userData.isHelper) return
    if (this.selected === object) this.select(null)
    this.history.execute(new RemoveCommand(this, object))
  }

  duplicate(object = this.selected) {
    if (!object) return
    const copy = object.clone()
    copy.traverse((o) => {
      if (o.isMesh) {
        o.geometry = o.geometry.clone()
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone()
      }
    })
    copy.name = object.name.replace(/(\.\d+)?$/, '') + '.' + String(Math.floor(Math.random() * 900) + 100)
    copy.position.x += 0.6
    return this.add(copy, { parent: object.parent })
  }

  /** Undoable `target[path] = value` (path may be dotted, e.g. "position.x" or "material.roughness"). */
  set(target, path, value) {
    if (!target) return
    this.history.execute(new ValueCommand(this, target, path, value))
  }

  select(object) {
    if (object && this.mode === 'sculpt' && object !== this.selected) this.sculptor.exit()
    this.selected = object ?? null
    if (object && this.mode === 'model' && !object.userData.isHelper) this.gizmo.attach(object)
    else this.gizmo.detach()
    if (object && this.mode === 'sculpt') this.sculptor.enter(object)
    this.emit('select')
  }

  setTool(tool) {
    this.tool = tool
    this.gizmo.setMode(tool)
    this.emit()
  }

  /** Frame the selection (or everything). */
  focus(object = this.selected) {
    const box = new THREE.Box3()
    if (object) box.copy(boundsOf(object))
    else for (const o of this.content) if (!o.isLight) box.union(boundsOf(o))
    if (box.isEmpty()) return
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.15
    this.controls.target.copy(sphere.center)
    this.camera.position.copy(sphere.center).addScaledVector(dir, Math.max(dist, 0.5))
    this.camera.near = Math.max(dist / 1000, 0.001)
    this.camera.far = dist * 100 + 100
    this.camera.updateProjectionMatrix()
    this.pathRender?.cameraMoved()
  }

  clear() {
    this.select(null)
    for (const o of this.content) this.scene.remove(o)
    this.mixers.clear()
    this.history.clear()
    this.emit('graph')
  }

  // ---------- modes ----------
  async setMode(mode) {
    if (mode === this.mode) return
    const prev = this.mode
    if (prev === 'sculpt') this.sculptor.exit()
    if (prev === 'render') this.pathRender.stop()
    if (prev === 'play') this.player.stop()

    this.mode = mode
    this.gizmo.detach()
    this.grid.visible = this.view.grid && mode !== 'play' && mode !== 'render'
    if (mode === 'model' && this.selected) this.gizmo.attach(this.selected)
    if (mode === 'sculpt') {
      if (!this.selected || !findMesh(this.selected)) this.selected = this.addPrimitive('clay')
      this.sculptor.enter(this.selected)
    }
    if (mode === 'play') this.player.start()
    if (mode === 'render') await this.pathRender.start()
    this.emit('mode')
  }

  // ---------- helpers ----------
  syncPickers() {
    if (!this.pickers) return
    this.pickers.clear()
    this.scene.traverse((o) => {
      if (!o.isLight || o.parent === this.helpers) return
      const color = o.isDirectionalLight ? 0xffd166 : o.isSpotLight ? 0x7bdff2 : o.isRectAreaLight ? 0xf7aef8 : 0xffffff
      const icon = new THREE.Mesh(
        o.isDirectionalLight ? new THREE.OctahedronGeometry(0.18) : new THREE.SphereGeometry(0.12, 12, 8),
        new THREE.MeshBasicMaterial({ color, wireframe: true }),
      )
      icon.userData.pickTarget = o
      this.pickers.add(icon)
    })
    if (this.selected && !this.selected.parent) this.select(null)
  }

  updateHelpers() {
    for (const icon of this.pickers.children) icon.position.setFromMatrixPosition(icon.userData.pickTarget.matrixWorld)
    this.pickers.visible = this.mode === 'model' || this.mode === 'sculpt'
    const sel = this.selected
    if (sel && sel.parent && this.mode !== 'play' && !sel.isLight) {
      this.selectionBox.box.copy(boundsOf(sel))
      this.selectionBox.visible = !this.selectionBox.box.isEmpty() && this.mode === 'model'
    } else this.selectionBox.visible = false
  }

  // ---------- input ----------
  _bindPointer() {
    const el = this.canvas
    const ray = new THREE.Raycaster()
    let down = null
    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY }
      if (this.mode === 'sculpt' && e.button === 0) this.sculptor.pointerDown(e)
    })
    el.addEventListener('pointermove', (e) => {
      if (this.mode === 'sculpt') this.sculptor.pointerMove(e)
    })
    el.addEventListener('pointerup', (e) => {
      if (this.mode === 'sculpt') this.sculptor.pointerUp(e)
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || e.button !== 0) return
      if (this.mode !== 'model' || this.gizmo.dragging) return
      ray.setFromCamera(this.ndc(e), this.camera)
      const hits = ray.intersectObjects([...this.content, this.pickers], true)
      const hit = hits.find((h) => h.object.visible && (h.object.userData.pickTarget || !isInHelpers(h.object, this.helpers)))
      if (!hit) return this.select(null)
      let target = hit.object.userData.pickTarget ?? hit.object
      // Click selects the top-level object; Alt-click drills into the exact part.
      if (!e.altKey) while (target.parent && target.parent !== this.scene) target = target.parent
      this.select(target)
    })
    el.addEventListener('dblclick', () => this.mode === 'model' && this.focus())
  }

  ndc(e) {
    const r = this.canvas.getBoundingClientRect()
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
  }

  _bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
      if (this.mode === 'play') return this.player.key(e, true)
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return e.shiftKey ? this.history.redo() : this.history.undo()
      }
      if (mod && e.key.toLowerCase() === 'y') return this.history.redo()
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        return this.duplicate()
      }
      if (mod) return
      const k = e.key.toLowerCase()
      if (this.mode === 'sculpt') return this.sculptor.key(e)
      if (k === 'g' || k === 'w') this.setTool('translate')
      if (k === 'r' || k === 'e') this.setTool('rotate')
      if (k === 's') this.setTool('scale')
      if (k === 'f' || k === '.') this.focus()
      if (k === 'delete' || k === 'backspace' || k === 'x') this.remove()
    })
    window.addEventListener('keyup', (e) => this.mode === 'play' && this.player.key(e, false))
  }
}

export function findMesh(object) {
  let mesh = null
  object?.traverse((o) => {
    if (!mesh && o.isMesh && !o.isGaussianSplat) mesh = o
  })
  return mesh
}

export function boundsOf(object) {
  object.updateWorldMatrix(true, true)
  const box = new THREE.Box3()
  object.traverse((o) => {
    if (o.isGaussianSplat) {
      const g = o.splatGeometry
      if (!g.boundingBox) g.computeBoundingBox()
      box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld))
    } else if ((o.isMesh || o.isPoints) && o.geometry && !o.userData.backdrop) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
      box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld))
    }
  })
  return box
}

function isInHelpers(o, helpers) {
  for (let p = o; p; p = p.parent) if (p === helpers) return true
  return false
}

export const editor = new Editor()
if (import.meta.env.DEV) window.forma = editor
