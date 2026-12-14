// ─────────────────────────────────────────────────────────────────────────────
// PLAYER CAR  ·  Forma GP
// Real vehicle physics: a Rapier ray-cast vehicle (4 suspended wheels with
// tyre grip), rear-wheel drive, brakes, handbrake drifts, aero drag and
// downforce. Also the chase camera, engine/tyre sound and the speedometer.
// The car Group's +z is forward; the 3D model inside it supplies the wheels.
// ─────────────────────────────────────────────────────────────────────────────

// ---- tuning: change these and press Play again ----
const MASS = 1250                // kg
const ENGINE_FORCE = 5600        // N per rear wheel at low speed
const TOP_SPEED = 74             // m/s (≈ 266 km/h)
const BRAKE = 34                 // brake impulse per wheel
const MAX_STEER = 0.5            // rad at walking pace, less at speed
const GRIP_FRONT = 2.9           // tyre friction-slip
const GRIP_REAR = 2.7
const SUSPENSION = { rest: 0.3, stiffness: 32, compression: 3.4, relaxation: 5, travel: 0.26 }
const WHEEL_RADIUS = 0.36
const DRAG = 0.36                // aero drag  (N per (m/s)²)
const DOWNFORCE = 1.1            // aero grip  (N per (m/s)²)
const GEAR_TOP = [0, 14, 24, 35, 47, 60, 76] // m/s at the top of gears 1–6

const WHEELS = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] // 0,1 steer · 2,3 driven

let car, body, vehicle, track, race
const wheels = []                // { node, base: Quaternion, connY }
let steer = 0, spin = 0
let hint, wraps = -1, lastIndex   // lap bookkeeping: grid is just behind the line
let offRoad = false, wrongTimer = 0, flipTimer = 0, stuckTimer = 0
let camMode = 0
const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), yaw: 0, ready: false }
let sound = null

function start(api) {
  car = api.object
  track = api.state.track
  race = api.state.race
  const R = api.RAPIER
  const q = car.quaternion

  // Chassis: one box collider. Lowering the centre of mass keeps the car flat in fast corners.
  body = api.createBody(
    R.RigidBodyDesc.dynamic()
      .setTranslation(car.position.x, car.position.y + 0.1, car.position.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setAngularDamping(0.9)
      .setLinearDamping(0.02),
    // Rounded box: slides along walls and other cars instead of catching on its sharp corners.
    // Almost no friction or bounce on the bodywork: scraping a wall costs a little speed, not a spin.
    R.ColliderDesc.roundCuboid(0.84, 0.22, 2.07, 0.08)
      .setTranslation(0, 0.66, 0)
      .setFriction(0.02)
      .setRestitution(0)
      .setFrictionCombineRule(R.CoefficientCombineRule.Min)
      .setRestitutionCombineRule(R.CoefficientCombineRule.Min)
      .setMassProperties(MASS, { x: 0, y: 0.32, z: 0.05 }, { x: 2200, y: 2400, z: 480 }, { w: 1, x: 0, y: 0, z: 0 }),
  )

  vehicle = api.world.createVehicleController(body)
  vehicle.indexUpAxis = 1
  vehicle.setIndexForwardAxis = 2 // +z is forward

  car.updateMatrixWorld(true)
  WHEELS.forEach((name, i) => {
    const node = car.getObjectByName(name)
    const p = car.worldToLocal(node.getWorldPosition(new THREE.Vector3()))
    const sag = 9.81 / (4 * SUSPENSION.stiffness)            // static compression under the car's weight
    const connY = p.y + SUSPENSION.rest - sag                // where the spring is mounted on the chassis
    vehicle.addWheel({ x: p.x, y: connY, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SUSPENSION.rest, WHEEL_RADIUS)
    vehicle.setWheelSuspensionStiffness(i, SUSPENSION.stiffness)
    vehicle.setWheelSuspensionCompression(i, SUSPENSION.compression)
    vehicle.setWheelSuspensionRelaxation(i, SUSPENSION.relaxation)
    vehicle.setWheelMaxSuspensionTravel(i, SUSPENSION.travel)
    vehicle.setWheelMaxSuspensionForce(i, 40000)
    vehicle.setWheelFrictionSlip(i, i < 2 ? GRIP_FRONT : GRIP_REAR)
    vehicle.setWheelSideFrictionStiffness(i, 1)
    wheels.push({ node, base: node.quaternion.clone(), baseY: node.position.y, connY, restY: p.y })
  })

  api.camera.orbit(false)
  sound = createSound()
}

// Runs right before every 60 Hz physics step: inputs → wheel forces → vehicle update.
function fixedUpdate(api, dt) {
  const k = api.input
  const throttle = k.down('KeyW') || k.down('ArrowUp') ? 1 : 0
  const brakeKey = k.down('KeyS') || k.down('ArrowDown') ? 1 : 0
  const steerIn = (k.down('KeyA') || k.down('ArrowLeft') ? 1 : 0) - (k.down('KeyD') || k.down('ArrowRight') ? 1 : 0)
  const handbrake = k.down('Space')
  const speed = vehicle.currentVehicleSpeed() // m/s, + forward
  const canDrive = race.phase !== 'grid'

  // Steering: full lock when slow, progressively less at speed, smoothed like a real rack.
  const lock = MAX_STEER / (1 + Math.abs(speed) / 20)
  steer += (steerIn * lock - steer) * Math.min(1, dt * (steerIn ? 7 : 10))
  vehicle.setWheelSteering(0, steer)
  vehicle.setWheelSteering(1, steer)

  // Engine, brakes, reverse.
  let force = 0, brake = 0
  if (!canDrive) brake = BRAKE
  else {
    if (throttle && speed > -1) force = ENGINE_FORCE * Math.max(0, 1 - speed / TOP_SPEED)
    if (throttle && speed < -1) brake = BRAKE
    if (brakeKey) {
      if (speed > 1.5) brake = BRAKE
      else force = -ENGINE_FORCE * 0.6 * (speed > -14 ? 1 : 0) // reverse gear
    }
    if (!throttle && !brakeKey) brake = 1.2 // engine braking
  }
  if (offRoad) force *= 0.55
  vehicle.setWheelEngineForce(2, force)
  vehicle.setWheelEngineForce(3, force)
  for (let i = 0; i < 4; i++) vehicle.setWheelBrake(i, brake * (i < 2 ? 1 : 0.8))

  // Handbrake: lock the rear and let it slide.
  vehicle.setWheelBrake(2, handbrake ? BRAKE * 1.6 : brake * 0.8)
  vehicle.setWheelBrake(3, handbrake ? BRAKE * 1.6 : brake * 0.8)
  const rearGrip = (handbrake ? 1.1 : GRIP_REAR) * (offRoad ? 0.7 : 1)
  vehicle.setWheelFrictionSlip(2, rearGrip)
  vehicle.setWheelFrictionSlip(3, rearGrip)
  vehicle.setWheelFrictionSlip(0, GRIP_FRONT * (offRoad ? 0.7 : 1))
  vehicle.setWheelFrictionSlip(1, GRIP_FRONT * (offRoad ? 0.7 : 1))

  // Aerodynamics: drag against the motion, downforce pressing the car into the road.
  const v = body.linvel()
  const sp = Math.hypot(v.x, v.y, v.z)
  const drag = DRAG * (offRoad ? 4 : 1)
  body.resetForces(true)
  body.addForce({ x: -v.x * sp * drag, y: -v.y * sp * drag - DOWNFORCE * sp * sp, z: -v.z * sp * drag }, true)

  vehicle.updateVehicle(dt)
}

function update(api) {
  const dt = api.dt
  const speed = vehicle.currentVehicleSpeed()

  // ---- wheels: spin, steer and follow the suspension ----
  spin -= (speed * dt) / WHEEL_RADIUS
  const qSteer = new THREE.Quaternion()
  const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spin)
  wheels.forEach((w, i) => {
    qSteer.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i < 2 ? vehicle.wheelSteering(i) : 0)
    w.node.quaternion.copy(qSteer).multiply(w.base).multiply(qSpin)
    const len = vehicle.wheelSuspensionLength(i)
    if (len != null) w.node.position.y = w.baseY + (w.connY - len - w.restY)
  })

  // ---- where are we on the track? (laps, wrong way, off road) ----
  const loc = track.locate(car.position, hint)
  if (lastIndex != null) {
    if (lastIndex > track.N * 0.8 && loc.i < track.N * 0.2) wraps++
    if (lastIndex < track.N * 0.2 && loc.i > track.N * 0.8) wraps--
  }
  lastIndex = hint = loc.i
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion)
  offRoad = Math.abs(loc.lateral) > track.width / 2 + 1.3
  race.report('You', wraps * track.length + loc.s, { color: '#ff3b30', lateral: loc.lateral, speed })

  const backwards = forward.dot(loc.tangent) < -0.3 && speed > 4
  wrongTimer = backwards ? wrongTimer + dt : 0
  race.wrongWay = wrongTimer > 0.8

  // ---- reset: T, or automatically when on the roof or wedged against a wall ----
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion)
  flipTimer = up.y < 0.3 ? flipTimer + dt : 0
  const pushing = api.input.down('KeyW') || api.input.down('ArrowUp') || api.input.down('KeyS') || api.input.down('ArrowDown')
  stuckTimer = race.phase === 'racing' && pushing && Math.abs(speed) < 1.5 ? stuckTimer + dt : 0
  if (api.input.pressed('KeyT') || flipTimer > 1.5 || stuckTimer > 3) resetOnTrack(loc)

  if (api.input.pressed('KeyC')) camMode = (camMode + 1) % 3
  if (api.input.pressed('KeyM') && sound) sound.muted = !sound.muted

  updateCamera(api, speed, forward)
  updateSound(speed, loc)
  drawSpeedo(api, speed)
}

function resetOnTrack(loc) {
  const { position, yaw } = track.pose(loc.s, 0)
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
  body.setTranslation({ x: position.x, y: 0.6, z: position.z }, true)
  body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true)
  body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  flipTimer = stuckTimer = 0
}

// ─────────────────────────────── camera ───────────────────────────────

function updateCamera(api, speed, forward) {
  const camera = api.camera.object
  const dt = api.dt
  const heading = Math.atan2(forward.x, forward.z)
  if (!cam.ready) { cam.yaw = heading; cam.ready = true }
  // Swing the camera round behind the car with a little lag, so turns feel weighty.
  let d = heading - cam.yaw
  d = Math.atan2(Math.sin(d), Math.cos(d))
  cam.yaw += d * Math.min(1, dt * 5)
  const back = new THREE.Vector3(Math.sin(cam.yaw), 0, Math.cos(cam.yaw))

  let pos, look
  if (camMode === 2) {          // bonnet cam
    pos = car.localToWorld(new THREE.Vector3(0, 1.05, 0.9))
    look = car.localToWorld(new THREE.Vector3(0, 0.9, 12))
    cam.pos.copy(pos)
  } else {                      // chase / far chase
    const dist = camMode === 0 ? 6.4 : 10.5
    const height = camMode === 0 ? 2.1 : 3.6
    pos = car.position.clone().addScaledVector(back, -dist).setY(car.position.y + height)
    look = car.position.clone().addScaledVector(back, 4).setY(car.position.y + 0.9)
    if (cam.pos.lengthSq() === 0) cam.pos.copy(pos)
    cam.pos.lerp(pos, 1 - Math.exp(-dt * 9))
  }
  cam.look.lerp(look, cam.look.lengthSq() === 0 ? 1 : 1 - Math.exp(-dt * 12))
  camera.position.copy(cam.pos)
  camera.lookAt(cam.look)
  // Widen the field of view with speed for a sense of pace.
  camera.fov = 56 + Math.min(22, Math.abs(speed) * 0.3)
  camera.updateProjectionMatrix()
}

// ─────────────────────────────── sound ───────────────────────────────
// A small engine synth (two detuned oscillators through a filter) and filtered
// noise for tyre squeal. No audio files needed.

function createSound() {
  try {
    const ctx = new AudioContext()
    const master = ctx.createGain()
    master.gain.value = 0.22
    master.connect(ctx.destination)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    filter.Q.value = 4
    const engineGain = ctx.createGain()
    engineGain.gain.value = 0.5
    filter.connect(engineGain).connect(master)
    const osc1 = ctx.createOscillator(), osc2 = ctx.createOscillator()
    osc1.type = 'sawtooth'
    osc2.type = 'square'
    osc1.connect(filter)
    osc2.connect(filter)
    osc1.start()
    osc2.start()

    const noise = ctx.createBufferSource()
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    noise.buffer = buf
    noise.loop = true
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 2400
    band.Q.value = 3
    const skidGain = ctx.createGain()
    skidGain.gain.value = 0
    noise.connect(band).connect(skidGain).connect(master)
    noise.start()
    return { ctx, master, osc1, osc2, filter, skidGain, muted: false }
  } catch {
    return null
  }
}

function gearFor(speed) {
  const s = Math.abs(speed)
  let g = 1
  while (g < GEAR_TOP.length - 1 && s > GEAR_TOP[g]) g++
  const low = g > 1 ? GEAR_TOP[g - 1] * 0.55 : 0
  const rpm = 1000 + 7000 * Math.min(1, Math.max(0, (s - low) / (GEAR_TOP[g] - low)))
  return { gear: speed < -0.5 ? 'R' : g, rpm }
}

function updateSound(speed, loc) {
  if (!sound) return
  const { rpm } = gearFor(speed)
  const t = sound.ctx.currentTime
  const f = 28 + rpm / 60 * 1.6
  sound.osc1.frequency.setTargetAtTime(f, t, 0.03)
  sound.osc2.frequency.setTargetAtTime(f * 0.501, t, 0.03)
  sound.filter.frequency.setTargetAtTime(500 + rpm * 0.25, t, 0.05)
  // Tyre squeal from sideways sliding.
  const v = body.linvel()
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion)
  const slide = Math.abs(v.x * right.x + v.z * right.z)
  sound.skidGain.gain.setTargetAtTime(slide > 3.5 && !offRoad ? Math.min(0.35, (slide - 3.5) * 0.06) : 0, t, 0.05)
  sound.master.gain.setTargetAtTime(sound.muted ? 0 : 0.22, t, 0.05)
}

function onStop() {
  sound?.ctx.close()
  sound = null
}

// ─────────────────────────────── speedometer ───────────────────────────────

function drawSpeedo(api, speed) {
  const kmh = Math.round(Math.abs(speed) * 3.6)
  const { gear, rpm } = gearFor(speed)
  // 240° rev-counter arc, red line from 7 000 rpm.
  const a0 = 150, sweep = 240
  const ang = a0 + sweep * Math.min(1, rpm / 8000)
  const arc = (from, to, r) => {
    const p = (deg) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)]
    const [x1, y1] = p(from), [x2, y2] = p(to)
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
  }
  api.ui('br', `
    <div class="g-panel g-speedo">
      <svg viewBox="0 0 200 200">
        <path d="${arc(a0, a0 + sweep, 84)}" stroke="rgba(255,255,255,.14)" stroke-width="12" fill="none" stroke-linecap="round"/>
        <path d="${arc(a0 + sweep * 0.875, a0 + sweep, 84)}" stroke="#ff3b30" stroke-width="12" fill="none" stroke-linecap="round" opacity=".7"/>
        <path d="${arc(a0, Math.max(a0 + 0.5, ang), 84)}" stroke="${rpm > 7000 ? '#ff3b30' : '#7cf2c6'}" stroke-width="12" fill="none" stroke-linecap="round"/>
        <text x="100" y="108" text-anchor="middle" class="g-speed">${kmh}</text>
        <text x="100" y="134" text-anchor="middle" class="g-unit">km/h</text>
        <text x="100" y="176" text-anchor="middle" class="g-gear">${gear}</text>
      </svg>
      ${offRoad ? '<div class="g-chip">OFF TRACK</div>' : ''}
    </div>`)
}
