// Import (models, point clouds, photogrammetry and Gaussian-splat scans), export, and project files.
import * as THREE from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js'
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js'
import { USDLoader } from 'three/addons/loaders/USDLoader.js'
import { PCDLoader } from 'three/addons/loaders/PCDLoader.js'
import { XYZLoader } from 'three/addons/loaders/XYZLoader.js'
import { GaussianSplatPLYLoader } from 'three/addons/loaders/GaussianSplatPLYLoader.js'
import { SPLATLoader } from 'three/addons/loaders/SPLATLoader.js'
import { SPZLoader } from 'three/addons/loaders/SPZLoader.js'
import { KSPLATLoader } from 'three/addons/loaders/KSPLATLoader.js'
import { GaussianSplat } from 'three/addons/objects/GaussianSplat.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js'
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js'
import { standardMaterial } from './primitives.js'
import { boundsOf } from './Editor.js'

export const IMPORT_EXTENSIONS = [
  'glb', 'gltf', 'obj', 'fbx', 'stl', 'ply', 'dae', '3mf', 'usdz', 'usda', 'usdc', 'usd',
  'pcd', 'xyz', 'splat', 'spz', 'ksplat', 'forma',
]

const draco = new DRACOLoader().setDecoderPath('/draco/')

/** Import dropped/picked files. Companion files (.bin, textures, .mtl) are resolved by name. */
export async function importFiles(editor, fileList, { fit = true } = {}) {
  const files = [...fileList]
  const urls = new Map(files.map((f) => [f.name, URL.createObjectURL(f)]))
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    const name = decodeURIComponent(url.split(/[\\/]/).pop().split('?')[0])
    return urls.get(name) ?? url
  })
  const mains = files.filter((f) => IMPORT_EXTENSIONS.includes(ext(f.name)))
  if (!mains.length) throw new Error('No supported 3D file in the selection')
  const added = []
  try {
    for (const file of mains) {
      if (ext(file.name) === 'forma') {
        await loadProject(editor, await file.text())
        continue
      }
      editor.setStatus(`Importing ${file.name}…`)
      const object = await loadOne(file, urls, manager)
      object.name ||= file.name.replace(/\.[^.]+$/, '')
      object.userData.source = file.name
      prepareImported(object)
      if (fit) fitToGround(object)
      editor.add(object)
      added.push(object)
    }
  } finally {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 10_000)
  }
  if (added.length) {
    editor.focus(added.at(-1))
    const info = describe(added.at(-1))
    editor.setStatus(`Imported ${added.map((o) => o.name).join(', ')}: ${info}`)
  }
  return added
}

export async function importURL(editor, url, name) {
  const res = await fetch(url)
  const blob = await res.blob()
  return importFiles(editor, [new File([blob], name ?? url.split('/').pop())])
}

async function loadOne(file, urls, manager) {
  const e = ext(file.name)
  const url = urls.get(file.name)
  const buffer = () => file.arrayBuffer()

  switch (e) {
    case 'glb':
    case 'gltf': {
      const gltf = await new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
      const root = gltf.scene
      root.animations = gltf.animations
      return root
    }
    case 'obj': {
      const loader = new OBJLoader(manager)
      const mtl = [...urls.keys()].find((n) => ext(n) === 'mtl')
      if (mtl) {
        const materials = await new MTLLoader(manager).loadAsync(urls.get(mtl))
        materials.preload()
        loader.setMaterials(materials)
      }
      return loader.loadAsync(url)
    }
    case 'fbx':
      return new FBXLoader(manager).loadAsync(url)
    case 'stl': {
      const g = new STLLoader().parse(await buffer())
      g.computeVertexNormals()
      const color = g.hasColors ? 0xffffff : 0xb8bcc4
      return new THREE.Mesh(g, standardMaterial(color, { vertexColors: !!g.hasColors }))
    }
    case 'ply': {
      const data = await buffer()
      if (isSplatPLY(data)) return splatObject(new GaussianSplatPLYLoader().parse(data))
      return plyObject(new PLYLoader().parse(data))
    }
    case 'dae':
      return (await new ColladaLoader(manager).loadAsync(url)).scene
    case '3mf':
      return new ThreeMFLoader(manager).loadAsync(url)
    case 'usdz':
    case 'usda':
    case 'usdc':
    case 'usd':
      return new USDLoader(manager).loadAsync(url)
    case 'pcd':
      return pointsObject((await new PCDLoader().loadAsync(url)).geometry)
    case 'xyz':
      return pointsObject(await new XYZLoader().loadAsync(url))
    case 'splat':
      return splatObject(new SPLATLoader().parse(await buffer()))
    case 'ksplat':
      return splatObject(await new KSPLATLoader().parse(await buffer()))
    case 'spz':
      return splatObject(await new SPZLoader().parse(await buffer()))
  }
  throw new Error(`Unsupported file type .${e}`)
}

function isSplatPLY(buffer) {
  const head = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4096)))
  return head.includes('f_dc_0') && head.includes('rot_0')
}

/** PLY: a scanned mesh (faces) or a raw point cloud (no faces). Vertex colours are kept. */
function plyObject(g) {
  const hasColor = !!g.attributes.color
  // PLYLoader returns faces as an index; no index means vertices only.
  if (!g.index || g.index.count === 0) return pointsObject(g)
  if (!g.attributes.normal) g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, standardMaterial(hasColor ? 0xffffff : 0xb8bcc4, { vertexColors: hasColor, roughness: 0.8 }))
  mesh.name = 'Scan'
  return mesh
}

function pointsObject(g) {
  g.computeBoundingSphere()
  const size = Math.max(g.boundingSphere.radius / 600, 0.002)
  const points = new THREE.Points(g, new THREE.PointsMaterial({
    size, vertexColors: !!g.attributes.color, color: g.attributes.color ? 0xffffff : 0xd0d4da,
  }))
  points.name = 'Point Cloud'
  return points
}

function splatObject(geometry) {
  const splat = new GaussianSplat(geometry)
  splat.name = 'Splat Scan'
  // Most capture tools (COLMAP-based) are Y-down; flip upright. Use "Flip upright" in Properties if needed.
  splat.rotation.x = Math.PI
  splat.raycast = splatRaycast
  splat.userData.splat = true
  return splat
}

function splatRaycast(raycaster, intersects) {
  const g = this.splatGeometry
  if (!g.boundingBox) g.computeBoundingBox()
  const inv = new THREE.Matrix4().copy(this.matrixWorld).invert()
  const ray = raycaster.ray.clone().applyMatrix4(inv)
  const p = ray.intersectBox(g.boundingBox, new THREE.Vector3())
  if (!p) return
  p.applyMatrix4(this.matrixWorld)
  intersects.push({ distance: raycaster.ray.origin.distanceTo(p), point: p, object: this })
}

function prepareImported(root) {
  root.traverse((o) => {
    if (o.isMesh && !o.isGaussianSplat) {
      o.castShadow = o.receiveShadow = true
      if ([o.material].flat().some((m) => m?.isMeshPhongMaterial || m?.isMeshLambertMaterial)) convertPhong(o)
    }
  })
}

// FBX/OBJ/DAE often give Phong/Lambert: convert to PBR so they render and path-trace correctly.
function convertPhong(mesh) {
  const conv = (m) => {
    if (!m.isMeshPhongMaterial && !m.isMeshLambertMaterial) return m
    const p = new THREE.MeshPhysicalMaterial({
      name: m.name, color: m.color, map: m.map, normalMap: m.normalMap, emissive: m.emissive, emissiveMap: m.emissiveMap,
      transparent: m.transparent, opacity: m.opacity, side: m.side, vertexColors: m.vertexColors,
      roughness: m.shininess ? Math.max(0.08, 1 - Math.sqrt(m.shininess / 100)) : 0.7, metalness: 0,
    })
    return p
  }
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material)
}

/** Scale wildly-sized imports (mm/cm scans) to about 2 units and stand them on the ground. */
export function fitToGround(object, target = 2) {
  object.updateMatrixWorld(true)
  let box = boundsOf(object)
  if (box.isEmpty()) return
  const size = box.getSize(new THREE.Vector3())
  const max = Math.max(size.x, size.y, size.z)
  if (max > target * 25 || max < target / 25) object.scale.multiplyScalar(target / max)
  object.updateMatrixWorld(true)
  box = boundsOf(object)
  const c = box.getCenter(new THREE.Vector3())
  object.position.x -= c.x
  object.position.z -= c.z
  object.position.y -= box.min.y
}

export function describe(object) {
  let verts = 0, tris = 0, points = 0, splats = 0
  object.traverse((o) => {
    if (o.isGaussianSplat) splats += o.splatGeometry.attributes.position.count
    else if (o.isPoints) points += o.geometry.attributes.position.count
    else if (o.isMesh) {
      const g = o.geometry
      verts += g.attributes.position.count
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3
    }
  })
  const parts = []
  if (tris) parts.push(`${Math.round(tris).toLocaleString()} triangles`)
  if (verts) parts.push(`${verts.toLocaleString()} vertices`)
  if (points) parts.push(`${points.toLocaleString()} points`)
  if (splats) parts.push(`${splats.toLocaleString()} splats`)
  return parts.join(', ') || 'empty'
}

const ext = (name) => name.split('.').pop().toLowerCase()

// ---------- export ----------
function exportable(editor, selectedOnly) {
  if (selectedOnly && editor.selected) return [editor.selected]
  return editor.content.filter((o) => !o.isGaussianSplat)
}

export async function exportAs(editor, format, selectedOnly = false) {
  const objects = exportable(editor, selectedOnly)
  if (!objects.length) throw new Error('Nothing to export')
  const base = selectedOnly && editor.selected ? editor.selected.name : 'scene'
  const group = new THREE.Group()
  // Export without reparenting the live objects.
  const clones = objects.map((o) => o.clone())
  group.add(...clones)
  let blob, name
  switch (format) {
    case 'glb': {
      const animations = objects.flatMap((o) => o.animations ?? [])
      const out = await new GLTFExporter().parseAsync(group, { binary: true, animations, onlyVisible: true })
      blob = new Blob([out], { type: 'model/gltf-binary' })
      name = `${base}.glb`
      break
    }
    case 'obj':
      blob = new Blob([new OBJExporter().parse(group)], { type: 'text/plain' })
      name = `${base}.obj`
      break
    case 'stl':
      blob = new Blob([new STLExporter().parse(group, { binary: true })], { type: 'model/stl' })
      name = `${base}.stl`
      break
    case 'ply':
      blob = await new Promise((r) => new PLYExporter().parse(group, (d) => r(new Blob([d])), { binary: true }))
      name = `${base}.ply`
      break
    case 'usdz':
      blob = new Blob([await new USDZExporter().parseAsync(group)], { type: 'model/vnd.usdz+zip' })
      name = `${base}.usdz`
      break
  }
  download(blob, name)
  return name
}

export function download(blobOrUrl, name) {
  const a = document.createElement('a')
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl)
  a.download = name
  a.click()
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// ---------- project files (.forma) ----------
export function serializeProject(editor) {
  const scene = editor.scene
  const helpers = editor.helpers
  const splats = []
  scene.remove(helpers)
  scene.traverse((o) => o.isGaussianSplat && splats.push([o, o.parent]))
  for (const [o] of splats) o.removeFromParent()
  // Sculptor's matcap swap must not be saved.
  const swapped = editor.sculptor.mesh
  if (swapped) swapped.material = editor.sculptor.savedMaterial
  // Lighting is rebuilt from `view` on load: don't embed the HDR pixels (tens of MB) in the file.
  const { environment, background } = scene
  scene.environment = null
  scene.background = null
  // three.js doesn't serialize morph influences: keep them in userData.
  scene.traverse((o) => {
    if (o.morphTargetInfluences?.length) o.userData.morphInfluences = [...o.morphTargetInfluences]
  })
  try {
    return JSON.stringify({
      app: 'forma',
      version: 1,
      savedAt: new Date().toISOString(),
      camera: { position: editor.camera.position.toArray(), target: editor.controls.target.toArray() },
      view: editor.view,
      scene: scene.toJSON(),
    })
  } finally {
    scene.environment = environment
    scene.background = background
    for (const [o, parent] of splats) parent.add(o)
    scene.add(helpers)
    if (swapped && editor.sculptor.settings.matcap) swapped.material = editor.sculptor.matcap
  }
}

export async function loadProject(editor, text) {
  const data = JSON.parse(text)
  if (data.app !== 'forma') throw new Error('Not a Forma project')
  const loaded = await new THREE.ObjectLoader().parseAsync(data.scene)
  await editor.setMode('model')
  editor.clear()
  for (const o of [...loaded.children]) editor.scene.add(o)
  editor.scene.traverse((o) => {
    if (o.isMesh && o.geometry?.morphAttributes?.position) {
      o.updateMorphTargets()
      o.userData.morphInfluences?.forEach((v, i) => (o.morphTargetInfluences[i] = v))
    }
  })
  if (data.camera) {
    editor.camera.position.fromArray(data.camera.position)
    editor.controls.target.fromArray(data.camera.target)
  }
  if (data.view) await editor.applyView(data.view)
  editor.emit('graph')
}

export function saveProjectFile(editor, name = 'untitled') {
  download(new Blob([serializeProject(editor)], { type: 'application/json' }), `${name}.forma`)
}

// ---------- autosave (IndexedDB) ----------
const DB = 'forma'
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function autosave(editor) {
  const db = await idb()
  const text = serializeProject(editor)
  await new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(text, 'autosave')
    tx.oncomplete = res
    tx.onerror = () => rej(tx.error)
  })
}
export async function readAutosave() {
  const db = await idb()
  return new Promise((res) => {
    const req = db.transaction('kv').objectStore('kv').get('autosave')
    req.onsuccess = () => res(req.result ?? null)
    req.onerror = () => res(null)
  })
}
