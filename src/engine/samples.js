// Starter scenes: each one shows off one part of Forma.
import * as THREE from 'three/webgpu'
import { createPrimitive, floor, standardMaterial } from './primitives.js'
import { importURL } from './io.js'
import { buildRacingScene } from '../games/racing/track.js'

const PLAYER_SCRIPT = `function start(api) {
  api.state.score = 0
  api.hud('Collect every gem: WASD / arrows to roll, Space to jump')
}

function update(api) {
  const a = api.input.axis()
  const f = 7 * api.dt
  api.impulse(a.x * f, 0, -a.y * f)
  if (api.input.pressed('Space') && Math.abs(api.velocity().y) < 0.08) api.impulse(0, 4.5, 0)
  api.camera.follow(api.object, [0, 6.5, 9])
  if (api.object.position.y < -6) api.restart()
}
`

const GEM_SCRIPT = `function start(api) {
  api.state.total = (api.state.total || 0) + 1
}

function update(api) {
  api.object.rotation.y += api.dt * 2.5
  const player = api.find('Player')
  if (player && player.position.distanceTo(api.object.position) < 0.85) {
    api.destroy()
    api.state.score += 1
    api.hud(api.state.score === api.state.total
      ? 'You collected them all! Press Stop to keep editing'
      : 'Gems: ' + api.state.score + ' / ' + api.state.total)
  }
}
`

function box(name, w, h, d, color, physics = 'static') {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standardMaterial(color, { roughness: 0.7 }))
  m.name = name
  m.castShadow = m.receiveShadow = true
  m.userData.physics = { type: physics, shape: 'box', mass: 1, friction: 0.7, restitution: 0.05 }
  return m
}

function sun(x = -4, y = 9, z = 3, intensity = 2.4) {
  const s = createPrimitive('sun')
  s.name = 'Sun'
  s.position.set(x, y, z)
  s.intensity = intensity
  return s
}

export const SAMPLES = {
  blank: {
    label: 'Blank',
    hint: 'A cube, a floor and a sun',
    async build(ed) {
      const cube = createPrimitive('cube')
      cube.name = 'Cube'
      ed.scene.add(floor(), sun(), cube)
      await ed.applyView({ env: 'studio', showBackground: false, envIntensity: 0.8 })
      ed.camera.position.set(4.6, 3.3, 5.6)
      ed.controls.target.set(0, 0.5, 0)
    },
  },

  sculpt: {
    label: 'Clay sculpt',
    hint: 'A dense clay ball ready for the brushes',
    async build(ed) {
      const clay = createPrimitive('clay')
      clay.name = 'Clay'
      clay.position.y = 1.15
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.4, 64), standardMaterial(0x2f3136, { roughness: 0.35 }))
      stand.name = 'Stand'
      stand.position.y = 0.2
      stand.castShadow = stand.receiveShadow = true
      ed.scene.add(floor(30, 0x6b6e75), sun(-3, 8, 3, 2), stand, clay)
      await ed.applyView({ env: 'studio', showBackground: false, envIntensity: 0.9 })
      ed.camera.position.set(0, 1.6, 4.2)
      ed.controls.target.set(0, 1.1, 0)
      ed.select(clay)
      await ed.setMode('sculpt')
    },
  },

  game: {
    label: 'Roll-a-ball game',
    hint: 'Physics + scripts: press Play',
    async build(ed) {
      const ground = box('Ground', 16, 0.5, 16, 0x5d7a6a)
      ground.position.y = -0.25
      const walls = [
        [0, 0.5, -8, 16.5, 1, 0.5], [0, 0.5, 8, 16.5, 1, 0.5], [-8, 0.5, 0, 0.5, 1, 16.5], [8, 0.5, 0, 0.5, 1, 16.5],
      ].map(([x, y, z, w, h, d], i) => {
        const b = box(`Wall ${i + 1}`, w, h, d, 0xd9d4c7)
        b.position.set(x, y, z)
        return b
      })
      const ramp = box('Ramp', 3, 0.3, 4, 0xe0a458)
      ramp.position.set(4, 0.55, -3)
      ramp.rotation.x = -0.3
      const crates = []
      for (let i = 0; i < 6; i++) {
        const c = box(`Crate ${i + 1}`, 0.6, 0.6, 0.6, 0xb5835a, 'dynamic')
        c.position.set(-4 + (i % 2) * 0.62, 0.3 + Math.floor(i / 2) * 0.62, 3)
        crates.push(c)
      }

      const player = new THREE.Mesh(new THREE.SphereGeometry(0.4, 48, 24), standardMaterial(0x3d7bff, { roughness: 0.25, clearcoat: 1 }))
      player.name = 'Player'
      player.position.set(0, 0.6, 4)
      player.castShadow = true
      player.userData.primitive = 'sphere'
      player.userData.physics = { type: 'dynamic', shape: 'sphere', mass: 1, friction: 0.9, restitution: 0.2 }
      player.userData.script = PLAYER_SCRIPT

      const gemGeo = new THREE.OctahedronGeometry(0.28)
      const gems = []
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const g = new THREE.Mesh(gemGeo, new THREE.MeshPhysicalMaterial({
          color: 0xffd166, emissive: 0xffa400, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.3,
        }))
        g.name = `Gem ${i + 1}`
        g.position.set(Math.cos(a) * 5, 0.7, Math.sin(a) * 5)
        g.castShadow = true
        g.userData.script = GEM_SCRIPT
        gems.push(g)
      }
      ed.scene.add(sun(5, 12, 6, 2.8), ground, ...walls, ramp, ...crates, player, ...gems)
      await ed.applyView({ env: 'outdoor', showBackground: true, backgroundBlur: 0, envIntensity: 0.9 })
      ed.camera.position.set(0, 9, 14)
      ed.controls.target.set(0, 0, 0)
      ed.setStatus('Press Play (top bar) to run the game: WASD to roll, Space to jump')
    },
  },

  racing: {
    label: 'Racing game: Forma GP',
    hint: '3 laps vs 3 AI rivals: press Play',
    build: (ed) => buildRacingScene(ed),
  },

  car: {
    label: 'Car studio',
    hint: 'Real car model for path-traced renders',
    async build(ed) {
      const stage = new THREE.Mesh(
        new THREE.CircleGeometry(14, 96).rotateX(-Math.PI / 2),
        standardMaterial(0x18191c, { roughness: 0.32, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.25 }),
      )
      stage.name = 'Stage'
      stage.receiveShadow = true
      ed.scene.add(stage)
      await ed.applyView({ env: 'studio', showBackground: false, background: '#0d0e10', envIntensity: 1.1, envRotation: 60 })
      const [car] = await importURL(ed, '/samples/sports-car.glb', 'sports-car.glb')
      car.name = 'Sports Car'
      ed.setStatus('Sports car: 358k triangles. Switch to Render for a path-traced image')
      upgradeCarMaterials(car)
      ed.camera.position.set(4.9, 1.35, -5.3)
      ed.controls.target.set(0, 0.5, 0)
      ed.select(car)
    },
  },

  materials: {
    label: 'Material study',
    hint: 'Metal, glass, clay, paint, rubber, light',
    async build(ed) {
      const specs = [
        ['Gold', { color: 0xffc35a, metalness: 1, roughness: 0.18 }],
        ['Chrome', { color: 0xf2f4f7, metalness: 1, roughness: 0.04 }],
        ['Glass', { color: 0xffffff, transmission: 1, roughness: 0, ior: 1.5, thickness: 0.8 }],
        ['Clay', { color: 0xc9a58a, roughness: 0.65, sheen: 0.3 }],
        ['Car paint', { color: 0x9b0f12, metalness: 0.6, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 }],
        ['Rubber', { color: 0x18181a, roughness: 0.9 }],
        ['Neon', { color: 0x111111, emissive: 0x29e6ff, emissiveIntensity: 3 }],
      ]
      specs.forEach(([name, params], i) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 96, 48), new THREE.MeshPhysicalMaterial(params))
        m.name = name
        m.position.set((i - 3) * 1.05, 0.42, 0)
        m.castShadow = m.receiveShadow = true
        ed.scene.add(m)
      })
      ed.scene.add(floor(200, 0xd8d6d2))
      await ed.applyView({ env: 'sunset', showBackground: false, background: '#cfd2d6', envIntensity: 1 })
      ed.camera.position.set(0, 2.6, 9.6)
      ed.controls.target.set(0, 0.3, 0)
    },
  },
}

/** Showroom-grade paint, glass and alloys for the sample car. */
export function upgradeCarMaterials(car) {
  const body = car.getObjectByName('body')
  if (body) body.material = new THREE.MeshPhysicalMaterial({
    color: 0x8a0606, metalness: 0.85, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.02, name: 'Car paint',
  })
  const rim = new THREE.MeshPhysicalMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.22, clearcoat: 0.6, name: 'Alloy' })
  for (const n of ['rim_fl', 'rim_fr', 'rim_rr', 'rim_rl']) {
    const o = car.getObjectByName(n)
    if (o) o.material = rim
  }
  const trim = car.getObjectByName('trim')
  if (trim) trim.material = new THREE.MeshStandardMaterial({ color: 0x111214, metalness: 0.6, roughness: 0.35, name: 'Trim' })
  const glass = car.getObjectByName('glass')
  if (glass) glass.material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0, transmission: 1, thickness: 0.02, ior: 1.5, name: 'Glass',
  })
}

export async function loadSample(ed, key) {
  await ed.setMode('model')
  ed.clear()
  await SAMPLES[key].build(ed)
  ed.history.clear()
  ed.emit('graph')
}
