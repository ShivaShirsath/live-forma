// Builds the "Forma GP" racing scene: circuit, scenery, the player's car, three rivals and the race manager.
// The game logic itself lives in the three *.script.js files next to this one. They are attached to
// scene objects as Forma scripts, so you can read and edit them in the Script panel.
import * as THREE from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import raceManagerScript from './race-manager.script.js?raw'
import playerCarScript from './player-car.script.js?raw'
import rivalCarScript from './rival-car.script.js?raw'

/** Centre line of the circuit (x, z in metres), driven in this order. Start/finish is the first point. */
export const TRACK_POINTS = [
  [0, 0], [0, 120], [18, 175], [70, 200], [125, 180], [145, 125], [115, 80],
  [120, 30], [175, 0], [200, -60], [170, -120], [100, -135], [40, -110], [5, -65],
]
const ROAD_WIDTH = 14
const BARRIER_OFFSET = 11.5 // from the centre line
const SAMPLES = 900

const RIVALS = [
  { name: 'Rival Blue', color: 0x0d3fae, skill: 0.93 },
  { name: 'Rival Yellow', color: 0xe0a100, skill: 0.9 },
  { name: 'Rival Silver', color: 0xb9bcc0, skill: 0.87 },
]

export async function buildRacingScene(ed) {
  const curve = new THREE.CatmullRomCurve3(TRACK_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal')
  const length = curve.getLength()
  const frames = sampleTrack(curve, SAMPLES)

  // ---- race manager first, so its start() runs before the cars' ----
  const manager = new THREE.Group()
  manager.name = 'Race Manager'
  manager.userData.script = raceManagerScript
  manager.userData.scriptSource = 'src/games/racing/race-manager.script.js'
  ed.scene.add(manager)

  // ---- sun: shadows follow the player during the race ----
  const sun = new THREE.DirectionalLight(0xfff1dc, 3)
  sun.name = 'Sun'
  sun.position.set(-30, 60, 20)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 160 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  ed.scene.add(sun)

  // ---- ground ----
  const ground = new THREE.Mesh(new THREE.BoxGeometry(900, 1, 900), new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.95 }))
  ground.name = 'Ground'
  ground.position.set(100, -0.5, 30)
  ground.receiveShadow = true
  ground.userData.physics = { type: 'static', shape: 'box', friction: 0.9, restitution: 0 }
  ed.scene.add(ground)

  // ---- the track: road, curbs, start line (visual only: cars drive on the ground collider) ----
  const track = new THREE.Group()
  track.name = 'Track'
  track.userData.track = { points: TRACK_POINTS, width: ROAD_WIDTH, barrier: BARRIER_OFFSET, length }
  track.add(roadMesh(frames, length), curbMesh(frames, 1), curbMesh(frames, -1), startLine(frames))
  ed.scene.add(track)

  // ---- barriers: exact-mesh static colliders so you can bounce off them ----
  const barriers = barrierMesh(frames)
  // smooth painted concrete: cars scrape along it instead of bouncing off or snagging
  barriers.userData.physics = { type: 'static', shape: 'mesh', friction: 0.02, restitution: 0 }
  ed.scene.add(barriers)

  ed.scene.add(gantry(frames), grandstand(), trees(frames))

  // ---- cars ----
  const model = await loadCar()
  const grid = [10, 19, 28, 37] // metres behind the start line
  RIVALS.forEach((r, i) => {
    const car = makeCar(model, r.color, r.name)
    placeOnGrid(car, curve, length, grid[i], i % 2 ? -3.2 : 3.2)
    car.userData.ai = { skill: r.skill, color: '#' + r.color.toString(16).padStart(6, '0') }
    car.userData.physics = { type: 'kinematic', shape: 'box', friction: 0.4, restitution: 0.2 }
    car.userData.script = rivalCarScript
    car.userData.scriptSource = 'src/games/racing/rival-car.script.js'
    ed.scene.add(car)
  })
  const player = makeCar(model, 0x9e0b0f, 'Player Car')
  placeOnGrid(player, curve, length, grid[3], -3.2)
  player.userData.script = playerCarScript
  player.userData.scriptSource = 'src/games/racing/player-car.script.js'
  ed.scene.add(player)

  await ed.applyView({ env: 'outdoor', showBackground: true, backgroundBlur: 0, envIntensity: 0.9, exposure: 1 })
  ed.camera.position.set(-38, 26, -78)
  ed.controls.target.set(0, 0, -20)
  ed.camera.far = 3000
  ed.camera.updateProjectionMatrix()
  ed.select(player)
  ed.setStatus('Forma GP is ready: press Play to race (W/S drive, A/D steer, Space handbrake). Select a car or the Race Manager to read its code.')
}

// ---------- geometry helpers ----------

function sampleTrack(curve, n) {
  const frames = []
  for (let i = 0; i < n; i++) {
    const u = i / n
    const p = curve.getPointAt(u)
    const t = curve.getTangentAt(u)
    const left = new THREE.Vector3(t.z, 0, -t.x).normalize()
    frames.push({ p, t, left })
  }
  return frames
}

function ribbon(frames, inner, outer, y, { uvScale = 1, closed = true } = {}) {
  const pos = []
  const uv = []
  const idx = []
  const n = frames.length
  let dist = 0
  for (let i = 0; i <= n; i++) {
    const f = frames[i % n]
    if (i > 0) dist += frames[i - 1].p.distanceTo(f.p)
    const a = f.p.clone().addScaledVector(f.left, inner)
    const b = f.p.clone().addScaledVector(f.left, outer)
    pos.push(a.x, y, a.z, b.x, y, b.z)
    uv.push(0, dist / uvScale, 1, dist / uvScale)
    if (i < n || !closed) {
      const k = i * 2
      if (i < n) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function roadMesh(frames) {
  const tex = asphaltTexture()
  const m = new THREE.Mesh(ribbon(frames, ROAD_WIDTH / 2, -ROAD_WIDTH / 2, 0.012, { uvScale: ROAD_WIDTH }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 }))
  // make the inside-out ribbon face up whichever way it was wound
  fixUp(m.geometry)
  m.name = 'Road'
  m.receiveShadow = true
  return m
}

function curbMesh(frames, side) {
  const inner = side * ROAD_WIDTH / 2
  const outer = side * (ROAD_WIDTH / 2 + 1.3)
  const n = frames.length
  const pos = []
  const col = []
  const red = new THREE.Color(0xd12a2a)
  const white = new THREE.Color(0xf2f2f2)
  for (let i = 0; i < n; i++) {
    const f0 = frames[i]
    const f1 = frames[(i + 1) % n]
    const c = Math.floor(i / 2) % 2 ? red : white
    const q = [
      f0.p.clone().addScaledVector(f0.left, inner), f0.p.clone().addScaledVector(f0.left, outer),
      f1.p.clone().addScaledVector(f1.left, inner), f1.p.clone().addScaledVector(f1.left, outer),
    ]
    for (const v of [q[0], q[2], q[1], q[1], q[2], q[3]]) {
      pos.push(v.x, 0.03, v.z)
      col.push(c.r, c.g, c.b)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  fixUp(g)
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }))
  m.name = side > 0 ? 'Curb Left' : 'Curb Right'
  m.receiveShadow = true
  return m
}

/** Flip triangle winding where needed so every face of a flat strip points up (+y). */
function fixUp(g) {
  g.computeVertexNormals()
  const n = g.attributes.normal
  let down = 0
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) down++
  if (down > n.count / 2) {
    if (g.index) {
      const a = g.index.array
      for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]]
    } else {
      const p = g.attributes.position.array
      const c = g.attributes.color?.array
      for (let i = 0; i < p.length; i += 9) {
        for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]]
        if (c) for (let k = 0; k < 3; k++) [c[i + 3 + k], c[i + 6 + k]] = [c[i + 6 + k], c[i + 3 + k]]
      }
    }
    g.computeVertexNormals()
  }
}

function startLine(frames) {
  const f = frames[0]
  const m = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, 1.6), new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7 }))
  m.rotation.set(-Math.PI / 2, 0, Math.atan2(f.t.x, f.t.z) + Math.PI / 2)
  m.position.copy(f.p).setY(0.02)
  m.name = 'Start Line'
  m.receiveShadow = true
  return m
}

function barrierMesh(frames) {
  // A solid wall on each side: the lettered face looks at the track, the back and top are plain.
  const n = frames.length
  const H = 1.1, T = 0.3
  const face = { pos: [], uv: [] }, plain = { pos: [], uv: [] }
  const up = new THREE.Vector3(0, 1, 0)
  // push a quad p0→p1 (bottom edge), raised by h0/h1, wound so its front faces `toward`
  const quad = (buf, a, b, ya, yb, toward, u0, u1) => {
    const A = [a.x, ya[0], a.z], B = [b.x, ya[1], b.z], C = [a.x, yb[0], a.z], D = [b.x, yb[1], b.z]
    const nrm = new THREE.Vector3().subVectors(b, a).cross(up)
    const tri = nrm.dot(toward) >= 0 ? [A, B, C, C, B, D] : [A, C, B, C, D, B]
    const uvs = nrm.dot(toward) >= 0 ? [[u0, 0], [u1, 0], [u0, 1], [u0, 1], [u1, 0], [u1, 1]] : [[u0, 0], [u0, 1], [u1, 0], [u0, 1], [u1, 1], [u1, 0]]
    tri.forEach((v) => buf.pos.push(...v))
    uvs.forEach((v) => buf.uv.push(...v))
  }
  for (const side of [1, -1]) {
    let dist = 0
    for (let i = 0; i < n; i++) {
      const f0 = frames[i], f1 = frames[(i + 1) % n]
      const a = f0.p.clone().addScaledVector(f0.left, side * BARRIER_OFFSET)
      const b = f1.p.clone().addScaledVector(f1.left, side * BARRIER_OFFSET)
      const ao = f0.p.clone().addScaledVector(f0.left, side * (BARRIER_OFFSET + T))
      const bo = f1.p.clone().addScaledVector(f1.left, side * (BARRIER_OFFSET + T))
      const inward = f0.left.clone().multiplyScalar(-side)
      const d = a.distanceTo(b)
      // run the texture the other way on the right-hand wall so its lettering reads left-to-right from the track
      const u0 = (side * dist) / 6, u1 = (side * (dist + d)) / 6
      dist += d
      quad(face, a, b, [0, 0], [H, H], inward, u0, u1)                       // track side: lettering
      quad(plain, ao, bo, [0, 0], [H, H], inward.clone().negate(), 0, 1)     // back: plain
      // top cap
      plain.pos.push(a.x, H, a.z, ao.x, H, ao.z, b.x, H, b.z, b.x, H, b.z, ao.x, H, ao.z, bo.x, H, bo.z)
      plain.uv.push(0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([...face.pos, ...plain.pos], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([...face.uv, ...plain.uv], 2))
  g.addGroup(0, face.pos.length / 3, 0)
  g.addGroup(face.pos.length / 3, plain.pos.length / 3, 1)
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, [
    new THREE.MeshStandardMaterial({ map: barrierTexture(), roughness: 0.6, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.7, side: THREE.DoubleSide }),
  ])
  m.name = 'Barriers'
  m.castShadow = m.receiveShadow = true
  return m
}

function gantry(frames) {
  const f = frames[0]
  const g = new THREE.Group()
  g.name = 'Start Gantry'
  const steel = new THREE.MeshStandardMaterial({ color: 0x2c2f35, metalness: 0.7, roughness: 0.35 })
  const span = BARRIER_OFFSET * 2 + 1
  for (const s of [1, -1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), steel)
    pillar.position.set(s * (span / 2), 3.5, 0)
    pillar.castShadow = true
    g.add(pillar)
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 1.6, 0.35), [
    steel, steel, steel, steel,
    new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.5 }),
    new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.5 }),
  ])
  banner.position.y = 6.6
  banner.castShadow = true
  g.add(banner)
  g.position.copy(f.p)
  g.rotation.y = Math.atan2(f.t.x, f.t.z)
  return g
}

function grandstand() {
  const g = new THREE.Group()
  g.name = 'Grandstand'
  const concrete = new THREE.MeshStandardMaterial({ color: 0xbfc3c9, roughness: 0.9 })
  const crowd = new THREE.MeshStandardMaterial({ map: crowdTexture(), roughness: 0.9 })
  for (let i = 0; i < 6; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 70), [crowd, concrete, concrete, concrete, concrete, concrete])
    step.position.set(-i * 2.2, 0.5 + i, 0)
    step.scale.y = 1 + i
    step.position.y = (1 + i) / 2
    step.castShadow = step.receiveShadow = true
    g.add(step)
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(16, 0.4, 74), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }))
  roof.position.set(-6, 10, 0)
  roof.castShadow = true
  g.add(roof)
  g.position.set(-17, 0, 55)
  return g
}

function trees(frames) {
  const count = 260
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 8), new THREE.MeshStandardMaterial({ color: 0x5b3b25, roughness: 1 }), count)
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 6, 10), new THREE.MeshStandardMaterial({ color: 0x2f6b34, roughness: 0.9 }), count)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s = new THREE.Vector3()
  let placed = 0
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let tries = 0; placed < count && tries < 6000; tries++) {
    const x = -120 + rand() * 440
    const z = -260 + rand() * 560
    let near = Infinity
    for (let i = 0; i < frames.length; i += 6) near = Math.min(near, Math.hypot(frames[i].p.x - x, frames[i].p.z - z))
    if (near < BARRIER_OFFSET + 9) continue
    if (x < -10 && x > -40 && z > 10 && z < 100) continue // grandstand
    const k = 0.7 + rand() * 0.8
    s.set(k, k, k)
    m.compose(new THREE.Vector3(x, 1.2 * k, z), q, s)
    trunk.setMatrixAt(placed, m)
    m.compose(new THREE.Vector3(x, (2.4 + 3) * k, z), q, s)
    crown.setMatrixAt(placed, m)
    placed++
  }
  trunk.count = crown.count = placed
  trunk.castShadow = crown.castShadow = true
  const g = new THREE.Group()
  g.name = 'Trees'
  g.add(trunk, crown)
  return g
}

// ---------- cars ----------

let carModel = null
async function loadCar() {
  if (carModel) return carModel
  const draco = new DRACOLoader().setDecoderPath('/draco/')
  const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync('/samples/sports-car.glb')
  carModel = gltf.scene
  return carModel
}

/** A car is a Group whose +z is "forward": the model inside faces -z, so it is turned around. */
function makeCar(model, color, name) {
  const m = model.clone(true)
  m.rotation.y = Math.PI
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.8, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.03, name: 'Paint' })
  const alloy = new THREE.MeshPhysicalMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.22, name: 'Alloy' })
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x222222, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.55, name: 'Glass' })
  m.getObjectByName('body').material = paint
  for (const n of ['rim_fl', 'rim_fr', 'rim_rr', 'rim_rl']) m.getObjectByName(n).material = alloy
  m.getObjectByName('glass').material = glass
  m.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true
  })
  const car = new THREE.Group()
  car.name = name
  car.add(m)
  return car
}

function placeOnGrid(car, curve, length, behind, lateral) {
  const u = 1 - behind / length
  const p = curve.getPointAt(u)
  const t = curve.getTangentAt(u)
  const left = new THREE.Vector3(t.z, 0, -t.x).normalize()
  car.position.copy(p).addScaledVector(left, lateral)
  car.rotation.y = Math.atan2(t.x, t.z)
}

// ---------- procedural textures ----------

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  if (repeat) t.repeat.set(...repeat)
  return t
}

function noise(g, w, h, base, spread, count, size = 2) {
  g.fillStyle = base
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < count; i++) {
    const v = (Math.random() - 0.5) * spread
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v)})`
    g.fillRect(Math.random() * w, Math.random() * h, size, size)
  }
}

function asphaltTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#3b3d41', 0.22, 26000)
    g.fillStyle = '#f2f2ee'
    g.fillRect(12, 0, 10, h) // edge lines
    g.fillRect(w - 22, 0, 10, h)
    g.fillRect(w / 2 - 4, 0, 8, h * 0.45) // dashed centre line
  })
}

function grassTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    noise(g, w, h, '#4d7a3a', 0.25, 40000, 3)
    g.fillStyle = 'rgba(255,255,255,0.035)'
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 32, h) // mowing stripes
  }, [120, 120])
}

function checkerTexture() {
  return canvasTexture(512, 64, (g, w, h) => {
    const s = 32
    for (let x = 0; x < w; x += s) for (let y = 0; y < h; y += s) {
      g.fillStyle = (x / s + y / s) % 2 ? '#111' : '#f5f5f5'
      g.fillRect(x, y, s, s)
    }
  })
}

function barrierTexture() {
  return canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#f4f5f7'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#1b4fd8'
    g.fillRect(0, 0, w, 14)
    g.fillStyle = '#d12a2a'
    g.fillRect(0, h - 10, w, 10)
    g.fillStyle = '#1b2440'
    g.font = 'bold 26px system-ui, sans-serif'
    g.fillText('FORMA', 70, 46)
  })
}

function bannerTexture() {
  return canvasTexture(1024, 96, (g, w, h) => {
    g.fillStyle = '#121418'
    g.fillRect(0, 0, w, h)
    for (let x = 0; x < 64; x += 16) for (let y = 0; y < h; y += 16) {
      g.fillStyle = (x / 16 + y / 16) % 2 ? '#fff' : '#121418'
      g.fillRect(x, y, 16, 16)
      g.fillRect(w - 64 + x, y, 16, 16)
    }
    g.fillStyle = '#fff'
    g.font = 'bold 58px system-ui, sans-serif'
    g.textAlign = 'center'
    g.fillText('FORMA GRAND PRIX', w / 2, 68)
  })
}

function crowdTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#5a5e66'
    g.fillRect(0, 0, w, h)
    const colors = ['#e94b3c', '#f6c445', '#3c7be9', '#f2f2f2', '#2e2e2e', '#56b96b', '#d96ad1']
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = colors[(Math.random() * colors.length) | 0]
      g.beginPath()
      g.arc(Math.random() * w, Math.random() * h, 3, 0, Math.PI * 2)
      g.fill()
    }
  }, [1, 6])
}
