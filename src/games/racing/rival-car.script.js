// ─────────────────────────────────────────────────────────────────────────────
// RIVAL CAR (AI)  ·  Forma GP
// A real physics car built exactly like yours (Rapier ray-cast vehicle, same
// mass, suspension and tyres), driven by an AI instead of the keyboard.
// Every physics step it:
//   1. finds itself on the track,
//   2. picks a target speed: the slowest corner within braking distance,
//   3. picks a lane: the racing line, or beside a slower car to pass it,
//   4. steers at a point ahead in that lane (pure pursuit),
//   5. uses throttle and brake to hold the target speed.
// Because it is a real body, contact works both ways: hit it and it gets
// pushed (and may spin), and it pushes you just as hard as you push it.
// Per-car settings live in the object's userData.ai: { skill, color }.
// ─────────────────────────────────────────────────────────────────────────────

// ---- the car: same numbers as the player car ----
const MASS = 1250
const ENGINE_FORCE = 5600
const TOP_SPEED = 74
const BRAKE = 34
const MAX_STEER = 0.5
const GRIP = 2.9
const SUSPENSION = { rest: 0.3, stiffness: 32, compression: 3.4, relaxation: 5, travel: 0.26 }
const WHEEL_RADIUS = 0.36
const WHEELBASE = 2.65
const DRAG = 0.36
const DOWNFORCE = 1.1

// ---- the driver ----
const BRAKING = 11          // m/s² the AI plans its braking with (well under the car's limit, so it is never late)
const LANE_LIMIT = 4.6      // m from the centre line it will use

let car, body, vehicle, track, race, ai
const wheels = []
let steer = 0, spin = 0
let aiHint, lane = 0, laneTarget = 0
let hint, wraps = -1, lastIndex   // lap bookkeeping, as for the player (the grid is behind the line)
let stuckTimer = 0, flipTimer = 0, resets = 0
const q = new THREE.Quaternion()
const tmp = new THREE.Vector3()

function start(api) {
  car = api.object
  ai = car.userData.ai ?? { skill: 0.9, color: '#3b82f6' }
  track = api.state.track
  race = api.state.race
  const R = api.RAPIER
  const rot = car.quaternion

  body = api.createBody(
    R.RigidBodyDesc.dynamic()
      .setTranslation(car.position.x, car.position.y + 0.1, car.position.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setCcdEnabled(true)
      .setAngularDamping(0.9)
      .setLinearDamping(0.02),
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
  ;['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach((name, i) => {
    const node = car.getObjectByName(name)
    const p = car.worldToLocal(node.getWorldPosition(new THREE.Vector3()))
    const connY = p.y + SUSPENSION.rest - 9.81 / (4 * SUSPENSION.stiffness)
    vehicle.addWheel({ x: p.x, y: connY, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SUSPENSION.rest, WHEEL_RADIUS)
    vehicle.setWheelSuspensionStiffness(i, SUSPENSION.stiffness)
    vehicle.setWheelSuspensionCompression(i, SUSPENSION.compression)
    vehicle.setWheelSuspensionRelaxation(i, SUSPENSION.relaxation)
    vehicle.setWheelMaxSuspensionTravel(i, SUSPENSION.travel)
    vehicle.setWheelMaxSuspensionForce(i, 40000)
    vehicle.setWheelFrictionSlip(i, GRIP)
    vehicle.setWheelSideFrictionStiffness(i, 1)
    wheels.push({ node, base: node.quaternion.clone(), baseY: node.position.y, connY, restY: p.y })
  })

  lane = laneTarget = track.locate(car.position).lateral
  // A small random personality so every race is a little different.
  ai.pace = ai.skill * (0.985 + Math.random() * 0.03)
}

// Runs right before every 60 Hz physics step: decide, then press the pedals and turn the wheel.
function fixedUpdate(api, dt) {
  const p = body.translation()
  const r = body.rotation()
  q.set(r.x, r.y, r.z, r.w)
  const pos = new THREE.Vector3(p.x, p.y, p.z)
  const speed = vehicle.currentVehicleSpeed()
  const v = Math.max(0, speed)
  const loc = track.locate(pos, aiHint)
  aiHint = loc.i

  let force = 0, brake = 0, wantSteer = 0
  if (race.phase === 'grid') brake = BRAKE
  else {
    // 2. Target speed: the slowest corner within braking distance ahead.
    const lookAhead = 8 + (v * v) / (2 * BRAKING)
    let limit = TOP_SPEED * ai.pace
    for (let d = 0; d <= lookAhead; d += 4) {
      const i = track.pose(loc.s + d).index
      const allowed = Math.sqrt(track.cornerSpeed[i] ** 2 * ai.pace * 0.94 + 2 * BRAKING * d)
      limit = Math.min(limit, allowed)
    }

    // 3. Lane: anyone just ahead in our lane? Pass them, or follow if there is no room yet.
    const me = race.racers[car.name]
    let blocked = null
    for (const other of Object.values(race.racers)) {
      if (!me || other.name === car.name) continue
      const gap = other.progress - me.progress
      if (gap > 0 && gap < 16 && Math.abs((other.lateral ?? 0) - lane) < 2.6) blocked = other
    }
    // In a corner (target speed well under the straight-line top speed) use less of the road and move over slowly.
    const cornering = limit < TOP_SPEED * ai.pace * 0.75
    const room = cornering ? 3.2 : LANE_LIMIT
    if (blocked) {
      const side = (blocked.lateral ?? 0) > 0 ? -1 : 1
      laneTarget = clamp((blocked.lateral ?? 0) + side * 3.4, -room, room)
      // still in their lane: keep a safe gap (about 7 m), closing on them gently
      const gap = blocked.progress - me.progress
      if (Math.abs(loc.lateral - (blocked.lateral ?? 0)) < 2.2) limit = Math.min(limit, Math.max(0, (blocked.speed ?? v) + (gap - 7) * 0.6))
    } else {
      laneTarget *= 1 - dt * 0.25 // drift back to the racing line
    }
    laneTarget = clamp(laneTarget, -room, room)
    const laneSpeed = cornering ? 1.2 : 2.5 // m/s sideways
    lane += clamp(laneTarget - lane, -laneSpeed * dt, laneSpeed * dt)
    if (me?.finished) limit = Math.min(limit, 25) // after the flag, cruise

    // 4. Steering: aim the front wheels at a point ahead in our lane (pure pursuit).
    const look = 6 + v * 0.4
    tmp.copy(track.pose(loc.s + look, lane).position).sub(pos).applyQuaternion(q.clone().invert())
    const alpha = Math.atan2(tmp.x, tmp.z) // angle to the target; + is to the left
    const lock = MAX_STEER / (1 + v / 25)
    wantSteer = Math.atan2(2 * WHEELBASE * Math.sin(alpha), look)

    // Catch slides like a driver would: steer toward where the car is actually going and lift off.
    const lv = body.linvel()
    tmp.set(lv.x, lv.y, lv.z).applyQuaternion(q.clone().invert())
    const slip = v > 5 ? Math.atan2(tmp.x, tmp.z) : 0 // + = sliding to the left
    wantSteer = clamp(wantSteer + slip * 0.7, -lock, lock)
    const sliding = Math.abs(slip) > 0.1

    // 5. Pedals: throttle up to the target speed, brake when too fast.
    const err = limit - v
    if (speed < -0.5) brake = BRAKE // rolling backwards (after a knock): stop first
    else if (err > 0) force = ENGINE_FORCE * Math.min(1, err / 2) * Math.max(0, 1 - v / TOP_SPEED) * (sliding ? 0.3 : 1)
    else if (err < -1.5) brake = BRAKE // clearly too fast: brake hard
    else if (err < -0.5) brake = BRAKE * 0.4
    else brake = 1.2
  }

  steer += (wantSteer - steer) * Math.min(1, dt * 8)
  vehicle.setWheelSteering(0, steer)
  vehicle.setWheelSteering(1, steer)
  vehicle.setWheelEngineForce(2, force)
  vehicle.setWheelEngineForce(3, force)
  for (let i = 0; i < 4; i++) vehicle.setWheelBrake(i, brake * (i < 2 ? 1 : 0.8))

  // Aerodynamics, as for the player.
  const lv = body.linvel()
  const sp = Math.hypot(lv.x, lv.y, lv.z)
  body.resetForces(true)
  body.addForce({ x: -lv.x * sp * DRAG, y: -lv.y * sp * DRAG - DOWNFORCE * sp * sp, z: -lv.z * sp * DRAG }, true)

  vehicle.updateVehicle(dt)
}

function update(api) {
  const dt = api.dt
  const speed = vehicle.currentVehicleSpeed()

  // Wheels: spin, steer and follow the suspension.
  spin -= (speed * dt) / WHEEL_RADIUS
  const qSteer = new THREE.Quaternion()
  const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spin)
  wheels.forEach((w, i) => {
    qSteer.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i < 2 ? vehicle.wheelSteering(i) : 0)
    w.node.quaternion.copy(qSteer).multiply(w.base).multiply(qSpin)
    const len = vehicle.wheelSuspensionLength(i)
    if (len != null) w.node.position.y = w.baseY + (w.connY - len - w.restY)
  })

  // Laps: count crossings of the line, then report the distance driven.
  const loc = track.locate(car.position, hint)
  if (lastIndex != null) {
    if (lastIndex > track.N * 0.8 && loc.i < track.N * 0.2) wraps++
    if (lastIndex < track.N * 0.2 && loc.i > track.N * 0.8) wraps--
  }
  lastIndex = hint = loc.i
  race.report(car.name, wraps * track.length + loc.s, { color: ai.color, lateral: loc.lateral, speed, resets })

  // Recovery, like a marshal: back on track if upside down or wedged.
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion)
  flipTimer = up.y < 0.3 ? flipTimer + dt : 0
  stuckTimer = race.phase === 'racing' && Math.abs(speed) < 1.5 ? stuckTimer + dt : 0
  if (flipTimer > 1.5 || stuckTimer > 2.5) resetOnTrack(loc)
}

function resetOnTrack(loc) {
  const l = clamp(loc.lateral, -LANE_LIMIT, LANE_LIMIT)
  const { position, yaw } = track.pose(loc.s, l)
  const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
  body.setTranslation({ x: position.x, y: 0.6, z: position.z }, true)
  body.setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w }, true)
  body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  lane = laneTarget = l
  flipTimer = stuckTimer = 0
  resets++
}

function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x))
}
