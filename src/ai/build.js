// Turns the sandbox's JSON part tree into Forma objects. Every number is clamped here, so a bad tree
// can make an odd model but never a broken scene. Motions become ordinary Forma scripts (Play mode).
import * as THREE from 'three/webgpu'
import { standardMaterial } from '../engine/primitives.js'

const D2R = Math.PI / 180
const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const size = (v, d = 1) => clamp(v, 0.001, 500, d)
const coord = (v) => clamp(v, -1000, 1000, 0)

function color(c) {
  try {
    return new THREE.Color(typeof c === 'number' ? c : String(c).trim().toLowerCase())
  } catch {
    return new THREE.Color(0xb8bcc4)
  }
}

function geometry(g) {
  switch (g.type) {
    case 'box': return new THREE.BoxGeometry(size(g.w), size(g.h), size(g.d))
    case 'sphere': return new THREE.SphereGeometry(size(g.r, 0.5), 48, g.half ? 16 : 32, 0, Math.PI * 2, 0, g.half ? Math.PI / 2 : Math.PI)
    case 'cylinder': return new THREE.CylinderGeometry(clamp(g.top, 0, 500, 0.5), size(g.r, 0.5), size(g.h), 48)
    case 'cone': return new THREE.ConeGeometry(size(g.r, 0.5), size(g.h), 48)
    case 'torus': return new THREE.TorusGeometry(size(g.r, 0.5), size(g.tube, 0.1), 20, 72, clamp(g.arc, 1, 360, 360) * D2R)
    case 'capsule': return new THREE.CapsuleGeometry(size(g.r, 0.3), size(g.len), 8, 24)
    case 'plane': return new THREE.PlaneGeometry(size(g.w), size(g.h))
    case 'shape': {
      if (!g.points || g.points.length < 3) return null
      const shape = new THREE.Shape(g.points.map(([x, y]) => new THREE.Vector2(coord(x), coord(y))))
      const depth = clamp(g.depth, 0, 500, 0)
      if (!depth) return new THREE.ShapeGeometry(shape, 12)
      const bevel = clamp(g.bevel, 0, depth, 0)
      return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 })
        .translate(0, 0, -depth / 2)
    }
    case 'lathe': {
      if (!g.points || g.points.length < 2) return null
      return new THREE.LatheGeometry(g.points.map(([r, y]) => new THREE.Vector2(clamp(r, 0, 500, 0), coord(y))), 48)
    }
    case 'tube': {
      const p = (g.points ?? []).map(([x, y, z]) => new THREE.Vector3(coord(x), coord(y), coord(z)))
      const unique = p.filter((v, i) => i === 0 || v.distanceToSquared(p[i - 1]) > 1e-10)
      if (unique.length < 2) return null
      const curve = new THREE.CatmullRomCurve3(unique, !!g.closed, 'centripetal')
      return new THREE.TubeGeometry(curve, Math.min(400, unique.length * 10), size(g.r, 0.05), 10, !!g.closed)
    }
  }
  return null
}

function material(m) {
  const opacity = clamp(m.opacity, 0.02, 1, 1)
  const glow = clamp(m.glow, 0, 10, 0)
  const c = color(m.color)
  return standardMaterial(c, {
    roughness: clamp(m.rough, 0, 1, 0.55),
    metalness: clamp(m.metal, 0, 1, 0),
    emissive: glow ? c : new THREE.Color(0),
    emissiveIntensity: glow,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    side: m.double ? THREE.DoubleSide : THREE.FrontSide,
    flatShading: !!m.flat,
  })
}

/** A Forma script for a motion. `let base` is per object: every script gets its own scope. */
export function motionScript({ kind, amount, speed, axis }) {
  const amp = clamp(amount, -3600, 3600, 0)
  const hz = clamp(speed, 0, 20, 0.5)
  const ax = ['x', 'y', 'z'].includes(axis) ? axis : 'y'
  if (kind === 'spin') {
    return `// Generated: spins ${amp}° a second around ${ax.toUpperCase()}.
function update(api) {
  api.object.rotation.${ax} += ${(amp * D2R).toFixed(5)} * api.dt
}
`
  }
  if (kind === 'sway') {
    return `// Generated: sways ±${amp}° around ${ax.toUpperCase()}, ${hz} times a second.
let base = 0

function start(api) {
  base = api.object.rotation.${ax}
}

function update(api) {
  api.object.rotation.${ax} = base + ${(amp * D2R).toFixed(5)} * Math.sin(api.time * ${(hz * Math.PI * 2).toFixed(4)})
}
`
  }
  return `// Generated: bobs ±${amp} m along ${ax.toUpperCase()}, ${hz} times a second.
let base = 0

function start(api) {
  base = api.object.position.${ax}
}

function update(api) {
  api.object.position.${ax} = base + ${clamp(amp, -50, 50, 0.2)} * Math.sin(api.time * ${(hz * Math.PI * 2).toFixed(4)})
}
`
}

function node(p, counter) {
  let obj
  const geo = p.geo ? geometry(p.geo) : null
  if (geo) {
    obj = new THREE.Mesh(geo, material(p.mat ?? {}))
    obj.castShadow = obj.receiveShadow = true
    counter.meshes++
  } else {
    obj = new THREE.Group()
  }
  obj.name = p.name || (geo ? cap(p.geo.type) : 'Group')
  obj.position.set(...(p.pos ?? [0, 0, 0]).map(coord))
  obj.rotation.set(...(p.rot ?? [0, 0, 0]).map((a) => clamp(a, -36000, 36000, 0) * D2R))
  obj.scale.set(...(p.scale ?? [1, 1, 1]).map((s) => clamp(s, -500, 500, 1) || 1))
  if (p.motion) {
    obj.userData.script = motionScript(p.motion)
    counter.moving++
  }
  for (const c of p.children ?? []) obj.add(node(c, counter))
  return obj
}

const cap = (s) => s[0].toUpperCase() + s.slice(1)

/** Forma group for a sandbox result; `meta` (prompt, code, model) is kept on it for editing later. */
export function buildModel(result, meta = {}) {
  const counter = { meshes: 0, moving: 0 }
  const root = new THREE.Group()
  root.name = meta.title || 'Generated model'
  for (const p of result.parts) root.add(node(p, counter))
  const ground = result.settings?.ground
  if (ground) {
    const s = clamp(ground.size, 2, 200, 40)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), material({ color: ground.color, rough: 0.95 }))
    floor.name = 'Ground'
    floor.userData.backdrop = true // framing the model ignores its ground
    floor.receiveShadow = true
    floor.position.y = -0.001
    root.add(floor)
  }
  root.userData.generated = { prompt: meta.prompt ?? '', code: meta.code ?? '', model: meta.model ?? '', sky: result.settings?.sky ?? null }
  return { object: root, meshes: counter.meshes, moving: counter.moving, sky: result.settings?.sky ?? null }
}

/** Light and background for a sky() call, as an Editor view patch. */
export function skyView(sky) {
  switch (sky) {
    case 'day': return { env: 'outdoor', showBackground: true, envIntensity: 1, backgroundBlur: 0.15 }
    case 'sunset': return { env: 'sunset', showBackground: true, envIntensity: 1, backgroundBlur: 0.15 }
    case 'night': return { env: 'studio', showBackground: false, envIntensity: 0.25, background: '#0b1020' }
    case 'studio': return { env: 'studio', showBackground: false, envIntensity: 1 }
  }
  return null
}

/** Title from the code's first `// Title:` comment. */
export function titleOf(code) {
  return /^\s*\/\/\s*title\s*:\s*(.+)$/im.exec(code)?.[1]?.trim().slice(0, 60) || null
}
