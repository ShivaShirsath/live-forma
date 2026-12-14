// Render mode: progressive, physically based path tracing (three-gpu-pathtracer, WebGPU).
// Without WebGPU it falls back to the raster renderer with soft shadows and image-based light.

export class PathRender {
  constructor(editor) {
    this.editor = editor
    this.active = false
    this.tracer = null
    this.settings = { maxSamples: 512, bounces: 8, renderScale: 1, filterGlossy: 0.5 }
    this.samples = 0
    this.stage = ''
    this.progress = null
    this.detached = []
  }

  get supported() {
    return this.editor.renderer?.backend?.isWebGPUBackend === true
  }

  async start() {
    const ed = this.editor
    if (!this.supported) {
      ed.setStatus('Path tracing needs WebGPU; showing the raster preview')
      return
    }
    if (!this.tracer) {
      ed.setStatus('Loading path tracer…')
      const { WebGPUPathTracer } = await import('three-gpu-pathtracer/webgpu')
      const t = new WebGPUPathTracer(ed.renderer)
      t.adaptiveFrameBudget = false
      t.addEventListener('progress', (e) => {
        this.stage = e.stage
        this.progress = e.progress
        if (e.samples) this.samples = Math.round(e.samples.avg ?? e.samples.min ?? this.samples)
        this._notify()
      })
      t.addEventListener('complete', () => {
        this.stage = 'complete'
        this._notify(true)
      })
      this.tracer = t
    }
    this.applySettings()
    this.detachUntraceable()
    this.stage = 'building'
    this.samples = 0
    ed.emit()
    try {
      await this.tracer.setScene(ed.scene, ed.camera)
      this.active = ed.mode === 'render'
      if (this.active) ed.setStatus('Path tracing: image refines as samples add up; orbiting restarts it')
      if (!this.active) this.reattach()
    } catch (err) {
      console.error(err)
      this.reattach()
      ed.setStatus(`Path tracer failed: ${err.message}`)
    }
    ed.emit()
  }

  stop() {
    this.active = false
    this.reattach()
    this.stage = ''
  }

  // Helpers (grid, gizmo) and Gaussian splats are not ray-traceable: take them out while tracing.
  detachUntraceable() {
    const ed = this.editor
    this.detached = []
    const out = []
    ed.scene.traverse((o) => {
      if (o.userData.isHelper || o.isGaussianSplat || o.isPoints) out.push(o)
    })
    for (const o of out) {
      if (!o.parent) continue
      this.detached.push([o, o.parent])
      o.parent.remove(o)
    }
  }

  reattach() {
    for (const [o, parent] of this.detached) parent.add(o)
    this.detached = []
  }

  applySettings(patch = {}) {
    Object.assign(this.settings, patch)
    const t = this.tracer
    if (!t) return this.editor.emit()
    t.maxSamples = this.settings.maxSamples
    t.maxBounces = this.settings.bounces
    t.renderScale = this.settings.renderScale
    t.filterGlossyFactor = this.settings.filterGlossy
    if (Object.keys(patch).length) t.reset()
    this.editor.emit()
  }

  cameraMoved() {
    if (this.active) this.tracer.updateCamera()
  }

  /** Scene changed while rendering: push only what changed into the tracer. */
  invalidate(kind) {
    if (!this.active) return
    const t = this.tracer
    if (kind === 'material') t.updateMaterials()
    else if (kind === 'transform') t.updateTransforms()
    else if (kind === 'lights') t.updateLights()
    else if (kind === 'environment') t.updateEnvironment()
    else if (kind === 'graph' || kind === 'geometry') {
      this.reattach()
      this.start()
    }
  }

  renderSample() {
    this.tracer.renderSample()
  }

  _notify(force) {
    const now = performance.now()
    if (!force && now - (this._last ?? 0) < 250) return
    this._last = now
    this.editor.emit('render-progress')
  }
}
