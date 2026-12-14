// Digital clay: brush-based vertex sculpting accelerated by a BVH, with X symmetry, undo per stroke,
// subdivision for more detail, and shape keys (morph targets) recorded from sculpted states.
import * as THREE from 'three/webgpu'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { GeometryCommand, SwapGeometryCommand } from './history.js'
import { findMesh } from './Editor.js'

export const BRUSHES = {
  clay: { label: 'Clay', key: '1', hint: 'Builds up flat layers of clay' },
  draw: { label: 'Draw', key: '2', hint: 'Pushes the surface out along its normal' },
  inflate: { label: 'Inflate', key: '3', hint: 'Swells the surface outward' },
  smooth: { label: 'Smooth', key: '4', hint: 'Relaxes bumps (hold Shift with any brush)' },
  flatten: { label: 'Flatten', key: '5', hint: 'Presses the surface onto a plane' },
  pinch: { label: 'Pinch', key: '6', hint: 'Pulls vertices together into a crease' },
  grab: { label: 'Grab', key: '7', hint: 'Drags a region of clay' },
}

const _v = new THREE.Vector3()
const _n = new THREE.Vector3()
const _c = new THREE.Vector3()
const _sphere = new THREE.Sphere()

function matcapTexture() {
  const s = 256
  const c = document.createElement('canvas')
  c.width = c.height = s
  const g = c.getContext('2d')
  g.fillStyle = '#2a1d17'
  g.fillRect(0, 0, s, s)
  const base = g.createRadialGradient(s * 0.42, s * 0.36, s * 0.02, s * 0.5, s * 0.5, s * 0.52)
  base.addColorStop(0, '#fff1e3')
  base.addColorStop(0.18, '#e9c3a6')
  base.addColorStop(0.55, '#b9846a')
  base.addColorStop(0.85, '#6d4637')
  base.addColorStop(1, '#3a251d')
  g.fillStyle = base
  g.beginPath()
  g.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2)
  g.fill()
  // cool rim light from below-right, like a studio bounce card
  const rim = g.createRadialGradient(s * 0.75, s * 0.8, s * 0.3, s * 0.5, s * 0.5, s * 0.5)
  rim.addColorStop(0, 'rgba(160,190,230,0)')
  rim.addColorStop(1, 'rgba(160,190,230,0.35)')
  g.fillStyle = rim
  g.beginPath()
  g.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2)
  g.fill()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export class Sculptor {
  constructor(editor) {
    this.editor = editor
    this.settings = { brush: 'clay', radius: 0.18, strength: 0.5, symmetry: true, invert: false, matcap: true }
    this.mesh = null
    this.stroke = null
    this.shapeKey = null
    this.ray = new THREE.Raycaster()
    this.ray.firstHitOnly = true
    this.adjacency = new WeakMap()
    this.stamp = new Uint32Array(0)
    this.stampId = 0
    this.list = []
    this.matcap = new THREE.MeshMatcapMaterial({ matcap: matcapTexture() })

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }),
    )
    ring.renderOrder = 999
    ring.visible = false
    this.cursor = ring
    editor.helpers.add(ring)
  }

  set(patch) {
    Object.assign(this.settings, patch)
    if ('matcap' in patch && this.mesh) this.mesh.material = patch.matcap ? this.matcap : this.savedMaterial
    this.editor.emit()
  }

  enter(object) {
    const mesh = findMesh(object)
    if (!mesh) return this.editor.setStatus('Sculpt needs a mesh: add a Clay Ball or select a model')
    if (this.mesh === mesh) return
    this.exit()
    this.mesh = mesh
    this.prepare(mesh)
    this.savedMaterial = mesh.material
    if (this.settings.matcap) mesh.material = this.matcap
    this.editor.setStatus(`Sculpting ${mesh.name || 'mesh'}: ${mesh.geometry.attributes.position.count.toLocaleString()} vertices`)
  }

  exit() {
    if (!this.mesh) return
    if (this.shapeKey) this.cancelShapeKey()
    this.mesh.material = this.savedMaterial
    this.mesh = null
    this.cursor.visible = false
    this.editor.controls.enabled = true
  }

  /** Welded, indexed, BVH-backed geometry: required so strokes don't tear seams. */
  prepare(mesh) {
    const g = mesh.geometry
    if (g.userData.sculptReady) {
      if (!g.boundsTree) g.computeBoundsTree()
      return
    }
    const src = new THREE.BufferGeometry()
    src.setAttribute('position', g.attributes.position.clone())
    if (g.index) src.setIndex(g.index.clone())
    if (g.morphAttributes.position) src.morphAttributes.position = g.morphAttributes.position.map((a) => a.clone())
    const welded = mergeVertices(src, 1e-5)
    welded.computeVertexNormals()
    welded.computeBoundsTree()
    welded.userData.sculptReady = true
    this.editor.history.push(new SwapGeometryCommand(mesh, g, welded, 'Prepare for sculpt'))
    mesh.geometry = welded
    mesh.updateMorphTargets()
  }

  neighbors(g) {
    let adj = this.adjacency.get(g)
    if (adj) return adj
    const n = g.attributes.position.count
    const idx = g.index.array
    const counts = new Uint32Array(n + 1)
    for (let i = 0; i < idx.length; i++) counts[idx[i] + 1] += 2
    for (let i = 0; i < n; i++) counts[i + 1] += counts[i]
    const fill = counts.slice(0, n)
    const list = new Uint32Array(counts[n])
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2]
      list[fill[a]++] = b; list[fill[a]++] = c
      list[fill[b]++] = c; list[fill[b]++] = a
      list[fill[c]++] = a; list[fill[c]++] = b
    }
    adj = { offsets: counts, list }
    this.adjacency.set(g, adj)
    return adj
  }

  // ---------- picking ----------
  hit(e) {
    if (!this.mesh) return null
    this.ray.setFromCamera(this.editor.ndc(e), this.editor.camera)
    return this.ray.intersectObject(this.mesh, false)[0] ?? null
  }

  localRadius() {
    const s = this.mesh.getWorldScale(_v)
    return this.settings.radius / Math.max(s.x, s.y, s.z)
  }

  showCursor(hit) {
    if (!hit) return (this.cursor.visible = false)
    const n = hit.face.normal.clone().transformDirection(this.mesh.matrixWorld)
    this.cursor.position.copy(hit.point).addScaledVector(n, 0.002)
    this.cursor.lookAt(_v.copy(hit.point).add(n))
    this.cursor.scale.setScalar(this.settings.radius)
    this.cursor.material.color.set(this.settings.invert ? 0x8ecbff : 0xffffff)
    this.cursor.visible = true
  }

  // ---------- strokes ----------
  pointerDown(e) {
    const hit = this.hit(e)
    if (!hit) return
    e.target.setPointerCapture?.(e.pointerId)
    this.editor.controls.enabled = false
    const g = this.mesh.geometry
    const local = this.mesh.worldToLocal(hit.point.clone())
    this.stroke = { before: g.attributes.position.array.slice(), last: local, mods: e }
    if (this.brushFor(e) === 'grab') this.startGrab(hit, local)
    else this.applyAt(local, e)
  }

  pointerMove(e) {
    if (!this.mesh) return
    if (this.stroke?.grab) return this.moveGrab(e)
    const hit = this.hit(e)
    this.showCursor(hit)
    if (!this.stroke || !hit) return
    const local = this.mesh.worldToLocal(hit.point.clone())
    const r = this.localRadius()
    const spacing = r * 0.22
    const dist = local.distanceTo(this.stroke.last)
    if (dist < spacing) return
    const steps = Math.min(Math.floor(dist / spacing), 24)
    for (let i = 1; i <= steps; i++) this.dab(_c.lerpVectors(this.stroke.last, local, i / steps).clone(), e, false)
    this.stroke.last = local
    this.commitFrame()
  }

  pointerUp() {
    if (!this.stroke) return
    const g = this.mesh.geometry
    g.computeBoundingBox()
    g.computeBoundingSphere()
    this.editor.history.push(new GeometryCommand(this.mesh, this.stroke.before, g.attributes.position.array.slice(), `${BRUSHES[this.settings.brush].label} stroke`))
    this.stroke = null
    this.editor.controls.enabled = true
  }

  brushFor(e) {
    return e.shiftKey ? 'smooth' : this.settings.brush
  }

  applyAt(local, e) {
    this.dab(local, e, false)
    this.commitFrame()
  }

  commitFrame() {
    const g = this.mesh.geometry
    g.attributes.position.needsUpdate = true
    g.computeVertexNormals()
    g.boundsTree.refit()
  }

  gather(p, r) {
    const g = this.mesh.geometry
    const pos = g.attributes.position.array
    const idx = g.index.array
    if (this.stamp.length < g.attributes.position.count) this.stamp = new Uint32Array(g.attributes.position.count)
    const id = ++this.stampId
    const list = this.list
    list.length = 0
    const r2 = r * r
    _sphere.set(p, r)
    g.boundsTree.shapecast({
      intersectsBounds: (box) => _sphere.intersectsBox(box),
      intersectsTriangle: (_tri, ti) => {
        for (let k = 0; k < 3; k++) {
          const v = idx[ti * 3 + k]
          if (this.stamp[v] === id) continue
          this.stamp[v] = id
          const dx = pos[v * 3] - p.x, dy = pos[v * 3 + 1] - p.y, dz = pos[v * 3 + 2] - p.z
          if (dx * dx + dy * dy + dz * dz < r2) list.push(v)
        }
        return false
      },
    })
    return list
  }

  dab(p, e, mirrored) {
    const brush = this.brushFor(e)
    const s = this.settings
    const g = this.mesh.geometry
    const pos = g.attributes.position.array
    const nor = g.attributes.normal.array
    const r = this.localRadius()
    const sign = (s.invert ? -1 : 1) * (e.ctrlKey || e.altKey || e.metaKey ? -1 : 1)
    const verts = this.gather(p, r)
    if (!verts.length) return

    // Area normal and centre, weighted by falloff.
    _n.set(0, 0, 0)
    _c.set(0, 0, 0)
    let wsum = 0
    const weights = new Float32Array(verts.length)
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]
      const d = Math.hypot(pos[v * 3] - p.x, pos[v * 3 + 1] - p.y, pos[v * 3 + 2] - p.z) / r
      const w = (1 - d * d) ** 2
      weights[i] = w
      _n.x += nor[v * 3] * w; _n.y += nor[v * 3 + 1] * w; _n.z += nor[v * 3 + 2] * w
      _c.x += pos[v * 3] * w; _c.y += pos[v * 3 + 1] * w; _c.z += pos[v * 3 + 2] * w
      wsum += w
    }
    if (wsum === 0) return
    _n.normalize()
    _c.divideScalar(wsum)
    const k = s.strength
    const nx = _n.x, ny = _n.y, nz = _n.z

    if (brush === 'smooth') {
      const { offsets, list } = this.neighbors(g)
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]
        let ax = 0, ay = 0, az = 0
        const a = offsets[v], b = offsets[v + 1]
        for (let j = a; j < b; j++) {
          const u = list[j]
          ax += pos[u * 3]; ay += pos[u * 3 + 1]; az += pos[u * 3 + 2]
        }
        const cnt = b - a
        if (!cnt) continue
        const t = Math.min(1, weights[i] * (0.25 + k * 0.75))
        pos[v * 3] += (ax / cnt - pos[v * 3]) * t
        pos[v * 3 + 1] += (ay / cnt - pos[v * 3 + 1]) * t
        pos[v * 3 + 2] += (az / cnt - pos[v * 3 + 2]) * t
      }
    } else {
      const amount = r * 0.05 * k * sign
      const cx = _c.x, cy = _c.y, cz = _c.z
      // Clay: a plane slightly above the stroke that the surface rises up to, giving flat layered build-up.
      const plane = cx * nx + cy * ny + cz * nz + r * 0.16 * sign
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i]
        const w = weights[i]
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]
        switch (brush) {
          case 'draw':
            pos[v * 3] += nx * amount * w; pos[v * 3 + 1] += ny * amount * w; pos[v * 3 + 2] += nz * amount * w
            break
          case 'clay': {
            const dist = plane - (x * nx + y * ny + z * nz)
            if (dist * sign <= 0) break
            const m = Math.min(Math.abs(dist), Math.abs(amount) * 1.6) * Math.sign(dist) * w
            pos[v * 3] += nx * m; pos[v * 3 + 1] += ny * m; pos[v * 3 + 2] += nz * m
            break
          }
          case 'inflate':
            pos[v * 3] += nor[v * 3] * amount * w
            pos[v * 3 + 1] += nor[v * 3 + 1] * amount * w
            pos[v * 3 + 2] += nor[v * 3 + 2] * amount * w
            break
          case 'flatten': {
            const d = (x - cx) * nx + (y - cy) * ny + (z - cz) * nz
            const m = d * w * 0.35 * k
            pos[v * 3] -= nx * m; pos[v * 3 + 1] -= ny * m; pos[v * 3 + 2] -= nz * m
            break
          }
          case 'pinch': {
            let dx = p.x - x, dy = p.y - y, dz = p.z - z
            const along = dx * nx + dy * ny + dz * nz
            dx -= nx * along; dy -= ny * along; dz -= nz * along
            const m = 0.12 * k * w * sign
            pos[v * 3] += dx * m; pos[v * 3 + 1] += dy * m; pos[v * 3 + 2] += dz * m
            break
          }
        }
      }
    }

    if (s.symmetry && !mirrored && Math.abs(p.x) > 1e-4) this.dab(new THREE.Vector3(-p.x, p.y, p.z), e, true)
  }

  // ---------- grab ----------
  startGrab(hit, local) {
    const g = this.mesh.geometry
    const pos = g.attributes.position.array
    const r = this.localRadius()
    const take = (p) => {
      const verts = [...this.gather(p, r)]
      const w = verts.map((v) => {
        const d = Math.hypot(pos[v * 3] - p.x, pos[v * 3 + 1] - p.y, pos[v * 3 + 2] - p.z) / r
        return (1 - d * d) ** 2
      })
      return { verts, w, orig: verts.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]) }
    }
    const sets = [take(local)]
    if (this.settings.symmetry && Math.abs(local.x) > r * 0.5) sets.push({ ...take(new THREE.Vector3(-local.x, local.y, local.z)), mirror: true })
    const normal = this.editor.camera.getWorldDirection(new THREE.Vector3()).negate()
    this.stroke.grab = { sets, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point), start: local.clone() }
  }

  moveGrab(e) {
    const { sets, plane, start } = this.stroke.grab
    this.ray.setFromCamera(this.editor.ndc(e), this.editor.camera)
    const world = this.ray.ray.intersectPlane(plane, new THREE.Vector3())
    if (!world) return
    const delta = this.mesh.worldToLocal(world).sub(start)
    const pos = this.mesh.geometry.attributes.position.array
    const k = 0.4 + this.settings.strength * 0.6
    for (const set of sets) {
      const dx = set.mirror ? -delta.x : delta.x
      set.verts.forEach((v, i) => {
        const w = set.w[i] * k
        pos[v * 3] = set.orig[i][0] + dx * w
        pos[v * 3 + 1] = set.orig[i][1] + delta.y * w
        pos[v * 3 + 2] = set.orig[i][2] + delta.z * w
      })
    }
    this.commitFrame()
  }

  // ---------- topology ----------
  subdivide() {
    const mesh = this.mesh
    if (!mesh) return
    const g = mesh.geometry
    const tris = g.index.count / 3
    if (tris * 4 > 2_000_000) return this.editor.setStatus('Already at the 2M triangle limit')
    const pos = g.attributes.position.array
    const idx = g.index.array
    const n = g.attributes.position.count
    const out = Array.from(pos)
    const edges = new Map()
    const mid = (a, b) => {
      const key = a < b ? a * n + b : b * n + a
      let m = edges.get(key)
      if (m === undefined) {
        m = out.length / 3
        out.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2)
        edges.set(key, m)
      }
      return m
    }
    const index = new Uint32Array(idx.length * 4)
    let o = 0
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2]
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
      index.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o)
      o += 12
    }
    const next = new THREE.BufferGeometry()
    next.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
    next.setIndex(new THREE.BufferAttribute(index, 1))
    next.computeVertexNormals()
    next.computeBoundsTree()
    next.userData.sculptReady = true
    this.editor.history.execute(new SwapGeometryCommand(mesh, g, next, 'Subdivide'))
    this.editor.setStatus(`Subdivided: ${next.attributes.position.count.toLocaleString()} vertices, ${(index.length / 3).toLocaleString()} triangles`)
  }

  // ---------- shape keys (morph targets) ----------
  startShapeKey() {
    if (!this.mesh) return
    this.shapeKey = { base: this.mesh.geometry.attributes.position.array.slice() }
    this.editor.setStatus('Recording shape key: sculpt the new shape, then Save shape key')
    this.editor.emit()
  }

  saveShapeKey(name) {
    if (!this.mesh || !this.shapeKey) return
    const mesh = this.mesh
    const g = mesh.geometry
    const target = g.attributes.position.array.slice()
    const tmp = new THREE.BufferGeometry()
    tmp.setAttribute('position', new THREE.Float32BufferAttribute(target, 3))
    tmp.setIndex(g.index)
    tmp.computeVertexNormals()

    const next = g.clone()
    next.attributes.position.array.set(this.shapeKey.base)
    next.computeVertexNormals()
    next.computeBoundsTree()
    next.userData.sculptReady = true
    next.morphTargetsRelative = false
    const morphPos = new THREE.Float32BufferAttribute(target, 3)
    morphPos.name = name || `Key ${(g.morphAttributes.position?.length ?? 0) + 1}`
    next.morphAttributes.position = [...(g.morphAttributes.position ?? []), morphPos]
    next.morphAttributes.normal = [...(g.morphAttributes.normal ?? []), tmp.attributes.normal.clone()]
    if (next.morphAttributes.normal.length !== next.morphAttributes.position.length) delete next.morphAttributes.normal

    this.shapeKey = null
    this.editor.history.execute(new SwapGeometryCommand(mesh, g, next, 'Save shape key'))
    mesh.morphTargetInfluences[mesh.morphTargetInfluences.length - 1] = 0
    this.editor.setStatus(`Saved shape key "${morphPos.name}": blend it with its slider`)
  }

  cancelShapeKey() {
    if (!this.mesh || !this.shapeKey) return
    const g = this.mesh.geometry
    g.attributes.position.array.set(this.shapeKey.base)
    this.commitFrame()
    this.shapeKey = null
    this.editor.emit()
  }

  key(e) {
    const k = e.key
    const brush = Object.entries(BRUSHES).find(([, b]) => b.key === k)
    if (brush) return this.set({ brush: brush[0] })
    if (k === '[') this.set({ radius: Math.max(0.01, this.settings.radius / 1.15) })
    if (k === ']') this.set({ radius: Math.min(3, this.settings.radius * 1.15) })
    if (k.toLowerCase() === 'x') this.set({ symmetry: !this.settings.symmetry })
    if (k.toLowerCase() === 'f') this.editor.focus()
  }
}

