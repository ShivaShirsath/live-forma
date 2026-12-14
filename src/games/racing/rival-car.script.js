// ─────────────────────────────────────────────────────────────────────────────
// RIVAL CAR (AI)  ·  Forma GP
// Drives the racing line: looks ahead for corners and brakes to a safe
// speed, accelerates out, and changes lane to pass slower cars (and you).
// Its body is kinematic: it moves where this script says and pushes you
// out of the way if you bump into it.
// Per-car settings live in the object's userData.ai: { skill, color }.
// ─────────────────────────────────────────────────────────────────────────────

const TOP_SPEED = 72      // m/s, multiplied by skill
const ACCEL = 7.5         // m/s²
const BRAKING = 16        // m/s²
const WHEEL_RADIUS = 0.36

let car, track, race, ai
let s, v = 0, lane = 0, laneTarget = 0, spin = 0
let wheels = []

function start(api) {
  car = api.object
  ai = car.userData.ai ?? { skill: 0.9, color: '#3b82f6' }
  track = api.state.track
  race = api.state.race
  // Start where the editor put us: distance along the track (just behind the line) and lane.
  const loc = track.locate(car.position)
  s = loc.s - track.length
  lane = laneTarget = loc.lateral
  wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map((n) => {
    const node = car.getObjectByName(n)
    return { node, base: node.quaternion.clone() }
  })
  // Small random personality so every race is a little different.
  ai.pace = ai.skill * (0.985 + Math.random() * 0.03)
}

function update(api) {
  const dt = api.dt
  const racing = race.phase !== 'grid'

  if (racing) {
    // 1. Corner speed: the slowest point in the braking distance ahead of us.
    const lookAhead = 8 + (v * v) / (2 * BRAKING)
    let limit = TOP_SPEED * ai.pace
    for (let d = 0; d <= lookAhead; d += 4) {
      const i = track.pose(s + d).index
      // speed allowed at that point, plus what we can still shed before reaching it
      const allowed = Math.sqrt(track.cornerSpeed[i] ** 2 * ai.pace + 2 * BRAKING * d)
      limit = Math.min(limit, allowed)
    }

    // 2. Traffic: is anyone just ahead in our lane? Pass them or follow.
    const me = race.racers[car.name]
    let blocked = null
    for (const other of Object.values(race.racers)) {
      if (other.name === car.name || !me) continue
      const gap = other.progress - me.progress
      if (gap > 0 && gap < 14 && Math.abs((other.lateral ?? 0) - lane) < 2.6) blocked = other
    }
    if (blocked) {
      const side = (blocked.lateral ?? 0) > 0 ? -1 : 1
      laneTarget = clamp((blocked.lateral ?? 0) + side * 3.4, -4.6, 4.6)
      if (Math.abs(laneTarget - lane) > 1.5) limit = Math.min(limit, Math.max(0, (blocked.speed ?? v) - 0.5))
    } else if (Math.abs(laneTarget) > 0.1) {
      laneTarget *= 1 - dt * 0.25 // drift back to the racing line
    }

    // After the flag, cruise.
    if (race.racers[car.name]?.finished) limit = Math.min(limit, 25)

    v += clamp(limit - v, -BRAKING * dt, ACCEL * dt)
    s += v * dt
    lane += clamp(laneTarget - lane, -3 * dt, 3 * dt)
  }

  // 3. Place the car on the track and lean it into turns.
  const pose = track.pose(s, lane)
  const ahead = track.pose(s + 6, lane)
  let turn = ahead.yaw - pose.yaw
  turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  car.position.copy(pose.position)
  car.rotation.set(0, pose.yaw, clamp(-turn * v * 0.012, -0.05, 0.05))

  // 4. Wheels.
  spin -= (v * dt) / WHEEL_RADIUS
  const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spin)
  const qSteer = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), clamp(turn * 2.2, -0.45, 0.45))
  wheels.forEach((w, i) => {
    w.node.quaternion.copy(i < 2 ? qSteer : new THREE.Quaternion()).multiply(w.base).multiply(qSpin)
  })

  race.report(car.name, s, { color: ai.color, lateral: lane, speed: v })
}

function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x))
}
