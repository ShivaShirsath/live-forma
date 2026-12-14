// Play mode: Rapier rigid-body physics + per-object JavaScript behaviours, run on the live scene and
// rolled back when you press Stop (like Unity/Godot play-in-editor).
import * as THREE from 'three/webgpu'

// Rapier (physics, WASM) is loaded the first time you press Play.
let RAPIER = null
let rapierReady = null
const ensureRapier = () => (rapierReady ??= import('@dimforge/rapier3d-compat').then(async (m) => {
  RAPIER = m.default
  await RAPIER.init()
}))

export const PHYSICS_DEFAULT = { type: 'none', shape: 'auto', mass: 1, friction: 0.6, restitution: 0.1 }

export const SCRIPT_TEMPLATE = `// Runs in Play mode. Available: api.object, api.dt, api.time, api.input, api.find(name),
// api.impulse(x,y,z), api.velocity(), api.setVelocity(x,y,z), api.destroy(obj), api.spawn(obj, pos),
// api.hud(text), api.ui(slot, html), api.camera.follow(obj, [x,y,z]), api.camera.object,
// api.state (shared by every script), api.restart(), THREE, api.RAPIER, api.world, api.createBody().
// Optional hooks: fixedUpdate(api, step) runs before each 60 Hz physics step; onStop(api) on Stop.

function start(api) {
}

function update(api) {
  // api.object.rotation.y += api.dt
}

function onCollision(api, other) {
}
`

export class Player {
  constructor(editor) {
    this.editor = editor
    this.running = false
    this.hud = ''
    this.camera = editor.camera
    this.keys = new Set()
    this.pressed = new Set()
    this.ui = {}
    this.hudVersion = 0
    this.hudListeners = new Set()
  }

  subscribeHud = (fn) => {
    this.hudListeners.add(fn)
    return () => this.hudListeners.delete(fn)
  }
  getHudVersion = () => this.hudVersion
  setUI(slot, html) {
    const value = html == null ? '' : String(html)
    if ((this.ui[slot] ?? '') === value) return
    this.ui = { ...this.ui, [slot]: value }
    this.hudVersion++
    for (const fn of this.hudListeners) fn()
  }

  key(e, down) {
    if (e.key === 'Escape' && down) return this.editor.setMode('model')
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
    if (down) {
      if (!this.keys.has(e.code)) this.pressed.add(e.code)
      this.keys.add(e.code)
    } else this.keys.delete(e.code)
  }

  resize(aspect) {
    if (this.camera !== this.editor.camera && this.camera.isPerspectiveCamera) {
      this.camera.aspect = aspect
      this.camera.updateProjectionMatrix()
    }
  }

  async start() {
    const ed = this.editor
    await ensureRapier()
    if (ed.mode !== 'play') return
    this.snapshot = []
    ed.scene.traverse((o) => {
      if (!o.userData.isHelper) this.snapshot.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.visible, o.parent])
    })
    this.initial = new Set(ed.content)
    this.editorCam = { p: ed.camera.position.clone(), q: ed.camera.quaternion.clone(), t: ed.controls.target.clone(), fov: ed.camera.fov }
    this.spawned = []
    this.state = {}
    this.hud = ''
    this.ui = {}
    this.hudVersion++
    this.time = 0
    this.acc = 0
    this.keys.clear()
    this.pressed.clear()
    ed.helpers.visible = false

    const gameCam = ed.content.find((o) => o.isCamera && o.userData.gameCamera)
    this.camera = gameCam ?? ed.camera
    ed.controls.enabled = !gameCam
    this.resize(ed.camera.aspect)

    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.events = new RAPIER.EventQueue(true)
    this.bodies = new Map()
    this.colliderOwner = new Map()
    for (const o of ed.content) this.addBody(o)

    this.scripts = []
    ed.scene.traverse((o) => o.userData.script?.trim() && this.addScript(o))

    this.animMixers = []
    for (const o of ed.content) {
      if (!o.animations?.length) continue
      const mixer = new THREE.AnimationMixer(o)
      mixer.clipAction(o.animations[0]).play()
      ed.mixers.set(o, mixer)
      this.animMixers.push(o)
    }

    this.running = true
    for (const s of this.scripts) this.call(s, 'start')
    ed.setStatus('Playing: Esc or Stop to return to the editor')
  }

  stop() {
    const ed = this.editor
    if (!this.running) return
    this.running = false
    for (const s of this.scripts ?? []) this.call(s, 'onStop')
    this.world?.free()
    this.world = null
    for (const o of ed.content) if (!this.initial.has(o)) ed.scene.remove(o)
    for (const [o, p, q, s, visible, parent] of this.snapshot) {
      if (parent && o.parent !== parent) parent.add(o)
      o.position.copy(p)
      o.quaternion.copy(q)
      o.scale.copy(s)
      o.visible = visible
    }
    for (const o of this.animMixers) {
      ed.mixers.get(o)?.stopAllAction()
      ed.mixers.delete(o)
    }
    ed.camera.position.copy(this.editorCam.p)
    ed.camera.quaternion.copy(this.editorCam.q)
    ed.controls.target.copy(this.editorCam.t)
    ed.controls.enabled = true
    ed.helpers.visible = true
    if (this.editorCam.fov) ed.camera.fov = this.editorCam.fov
    ed.camera.updateProjectionMatrix()
    this.camera = ed.camera
    this.hud = ''
    this.setUI('__clear', '')
    this.ui = {}
    this.hudVersion++
    for (const fn of this.hudListeners) fn()
    ed.setStatus('Stopped')
    ed.emit('graph')
  }

  restart() {
    this.editor.setMode('model').then(() => this.editor.setMode('play'))
  }

  // ---------- physics ----------
  addBody(o) {
    const phys = { ...PHYSICS_DEFAULT, ...o.userData.physics }
    if (phys.type === 'none' || o.isLight || o.isCamera) return
    o.updateMatrixWorld(true)
    const desc = phys.type === 'dynamic' ? RAPIER.RigidBodyDesc.dynamic()
      : phys.type === 'kinematic' ? RAPIER.RigidBodyDesc.kinematicPositionBased()
      : RAPIER.RigidBodyDesc.fixed()
    const p = o.getWorldPosition(new THREE.Vector3())
    const q = o.getWorldQuaternion(new THREE.Quaternion())
    desc.setTranslation(p.x, p.y, p.z).setRotation(q)
    if (phys.type === 'dynamic') desc.setCcdEnabled(true)
    const body = this.world.createRigidBody(desc)
    const colliderDesc = this.colliderFor(o, phys)
    if (!colliderDesc) return
    colliderDesc.setFriction(phys.friction).setRestitution(phys.restitution)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
    if (phys.type === 'dynamic') colliderDesc.setMass(Math.max(0.001, phys.mass))
    const collider = this.world.createCollider(colliderDesc, body)
    this.bodies.set(o, body)
    this.colliderOwner.set(collider.handle, o)
  }

  colliderFor(o, phys) {
    // Geometry bounds in the object's own frame, scaled (Rapier bodies don't scale).
    const inv = new THREE.Matrix4().copy(o.matrixWorld).invert()
    const box = new THREE.Box3()
    const verts = []
    o.traverse((m) => {
      if (!m.isMesh || !m.geometry?.attributes.position) return
      const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
      box.union(m.geometry.boundingBox.clone().applyMatrix4(rel))
      if (phys.shape === 'mesh' || phys.shape === 'hull') verts.push({ g: m.geometry, rel })
    })
    if (box.isEmpty()) return null
    const s = o.getWorldScale(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).multiply(s)
    const c = box.getCenter(new THREE.Vector3()).multiply(s)
    let shape = phys.shape
    if (shape === 'auto') {
      const prim = o.userData.primitive
      shape = ['sphere', 'icosphere', 'clay'].includes(prim) ? 'sphere' : prim === 'capsule' ? 'capsule' : 'box'
    }
    let d
    if (shape === 'sphere') d = RAPIER.ColliderDesc.ball(Math.max(size.x, size.y, size.z) / 2)
    else if (shape === 'capsule') d = RAPIER.ColliderDesc.capsule(Math.max(0.001, size.y / 2 - size.x / 2), size.x / 2)
    else if (shape === 'mesh' || shape === 'hull') {
      const pts = []
      const idx = []
      const v = new THREE.Vector3()
      for (const { g, rel } of verts) {
        const base = pts.length / 3
        const pos = g.attributes.position
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(rel).multiply(s)
          pts.push(v.x, v.y, v.z)
        }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i))
        else for (let i = 0; i < pos.count; i++) idx.push(base + i)
      }
      // FIX_INTERNAL_EDGES: contacts use the neighbouring triangles' normals, so things slide smoothly
      // along a mesh instead of catching on the seams between its triangles (it also merges duplicate vertices).
      d = shape === 'hull' ? RAPIER.ColliderDesc.convexHull(new Float32Array(pts))
        : RAPIER.ColliderDesc.trimesh(new Float32Array(pts), new Uint32Array(idx), RAPIER.TriMeshFlags?.FIX_INTERNAL_EDGES)
      return d
    } else d = RAPIER.ColliderDesc.cuboid(Math.max(size.x / 2, 0.005), Math.max(size.y / 2, 0.005), Math.max(size.z / 2, 0.005))
    return d.setTranslation(c.x, c.y, c.z)
  }

  // ---------- scripts ----------
  addScript(o) {
    try {
      const factory = new Function('THREE', `${o.userData.script}
return {
  start: typeof start === 'function' ? start : null,
  update: typeof update === 'function' ? update : null,
  onCollision: typeof onCollision === 'function' ? onCollision : null,
  fixedUpdate: typeof fixedUpdate === 'function' ? fixedUpdate : null,
  onStop: typeof onStop === 'function' ? onStop : null,
};`)
      const fns = factory(THREE)
      const s = { object: o, fns, api: this.makeApi(o) }
      this.scripts.push(s)
      return s
    } catch (err) {
      this.editor.setStatus(`Script error in ${o.name}: ${err.message}`)
    }
  }

  call(s, name, ...args) {
    if (!s.fns[name] || s.dead) return
    try {
      s.fns[name](s.api, ...args)
    } catch (err) {
      s.dead = true
      console.error(err)
      this.editor.setStatus(`Script error in ${s.object.name}.${name}: ${err.message}`)
    }
  }

  makeApi(object) {
    const player = this
    const ed = this.editor
    const vec = (x, y, z) => ({ x, y, z })
    return {
      object,
      scene: ed.scene,
      THREE,
      get dt() { return player.dt },
      get time() { return player.time },
      get state() { return player.state },
      get body() { return player.bodies.get(object) ?? null },
      /** Raw Rapier module and world, for vehicles, joints, ray casts… */
      get RAPIER() { return RAPIER },
      get world() { return player.world },
      /** Create a rigid body that drives this object's transform: createBody(bodyDesc, [colliderDesc, …]). */
      createBody(bodyDesc, colliderDescs = [], target = object) {
        const body = player.world.createRigidBody(bodyDesc)
        for (const d of [colliderDescs].flat()) {
          d.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
          const c = player.world.createCollider(d, body)
          player.colliderOwner.set(c.handle, target)
        }
        player.bodies.set(target, body)
        return body
      },
      /** Put HTML into a HUD slot: 'tl' 'tr' 'bl' 'br' 'top' 'center' 'bottom'. */
      ui: (slot, html) => player.setUI(slot, html),
      input: {
        down: (code) => player.keys.has(code),
        pressed: (code) => player.pressed.has(code),
        axis: () => ({
          x: (player.keys.has('KeyD') || player.keys.has('ArrowRight') ? 1 : 0) - (player.keys.has('KeyA') || player.keys.has('ArrowLeft') ? 1 : 0),
          y: (player.keys.has('KeyW') || player.keys.has('ArrowUp') ? 1 : 0) - (player.keys.has('KeyS') || player.keys.has('ArrowDown') ? 1 : 0),
        }),
      },
      find: (name) => ed.scene.getObjectByName(name) ?? null,
      impulse(x, y, z, target = object) {
        player.bodies.get(target)?.applyImpulse(vec(x, y, z), true)
      },
      torque(x, y, z, target = object) {
        player.bodies.get(target)?.applyTorqueImpulse(vec(x, y, z), true)
      },
      velocity(target = object) {
        const v = player.bodies.get(target)?.linvel()
        return v ? new THREE.Vector3(v.x, v.y, v.z) : new THREE.Vector3()
      },
      setVelocity(x, y, z, target = object) {
        player.bodies.get(target)?.setLinvel(vec(x, y, z), true)
      },
      teleport(x, y, z, target = object) {
        const b = player.bodies.get(target)
        target.position.set(x, y, z)
        if (b) {
          b.setTranslation(vec(x, y, z), true)
          b.setLinvel(vec(0, 0, 0), true)
          b.setAngvel(vec(0, 0, 0), true)
        }
      },
      destroy(target = object) {
        const b = player.bodies.get(target)
        if (b) {
          player.world.removeRigidBody(b)
          player.bodies.delete(target)
        }
        target.visible = false
        for (const s of player.scripts) if (s.object === target) s.dead = true
      },
      spawn(source, position) {
        const src = typeof source === 'string' ? ed.scene.getObjectByName(source) : source
        if (!src) return null
        const copy = src.clone()
        copy.visible = true
        if (position) copy.position.set(position.x ?? position[0], position.y ?? position[1], position.z ?? position[2])
        ed.scene.add(copy)
        copy.updateMatrixWorld(true)
        player.addBody(copy)
        if (copy.userData.script?.trim()) {
          const s = player.addScript(copy)
          if (s) player.call(s, 'start')
        }
        return copy
      },
      hud(text) {
        player.hud = String(text)
        player.setUI('top', `<div class="g-panel g-msg">${String(text).replace(/[<&>]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])}</div>`)
      },
      log: (...a) => console.log(`[${object.name}]`, ...a),
      restart: () => player.restart(),
      camera: {
        follow(target, offset = [0, 4, 8], smooth = 4) {
          const cam = player.camera
          const goal = target.position.clone().add(new THREE.Vector3(...offset))
          cam.position.lerp(goal, 1 - Math.exp(-smooth * player.dt))
          cam.lookAt(target.position)
          if (cam === ed.camera) ed.controls.target.copy(target.position)
        },
        lookAt: (x, y, z) => player.camera.lookAt(x, y, z),
        get object() { return player.camera },
        /** Turn mouse orbiting of the play camera on or off (off when a script drives the camera). */
        orbit: (on) => { ed.controls.enabled = on },
      },
    }
  }

  update(dt) {
    if (!this.running || !this.world) return
    this.dt = dt
    this.time += dt
    const step = 1 / 60
    this.acc += dt
    for (const [o, b] of this.bodies) {
      if (b.isKinematic()) {
        b.setNextKinematicTranslation(o.position)
        b.setNextKinematicRotation(o.quaternion)
      }
    }
    let n = 0
    while (this.acc >= step && n++ < 4) {
      for (const s of this.scripts) if (s.fns.fixedUpdate) this.call(s, 'fixedUpdate', step)
      this.world.step(this.events)
      this.acc -= step
      this.events.drainCollisionEvents((h1, h2, started) => {
        if (!started) return
        const a = this.colliderOwner.get(h1)
        const b = this.colliderOwner.get(h2)
        for (const s of this.scripts) {
          if (s.object === a) this.call(s, 'onCollision', b)
          if (s.object === b) this.call(s, 'onCollision', a)
        }
      })
    }
    if (this.acc > step) this.acc = 0 // too slow to keep up: drop time instead of spiralling
    for (const [o, b] of this.bodies) {
      if (!b.isDynamic()) continue
      const t = b.translation()
      const r = b.rotation()
      o.position.set(t.x, t.y, t.z)
      o.quaternion.set(r.x, r.y, r.z, r.w)
    }
    for (const s of this.scripts) this.call(s, 'update')
    this.pressed.clear()
  }
}
