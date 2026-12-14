// ─────────────────────────────────────────────────────────────────────────────
// RACE MANAGER  ·  Forma GP
// Shared track model for every car, start lights, lap counting and timing,
// race positions, minimap and results screen.
// Attached to the "Race Manager" object. Runs first, so start() here sets up
// api.state.track and api.state.race before the cars use them.
// ─────────────────────────────────────────────────────────────────────────────

const LAPS = 3
const SAMPLES = 1000

let race, track, minimap, hudTimer = 0

function start(api) {
  const data = api.find('Track').userData.track
  const curve = new THREE.CatmullRomCurve3(
    data.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal')
  const length = curve.getLength()
  const N = SAMPLES
  const pts = curve.getSpacedPoints(N).slice(0, N)
  const tangents = pts.map((_, i) => curve.getTangentAt(i / N))

  // Fastest safe speed at each point of the track: v = sqrt(grip * radius).
  // The rivals read this to brake before corners.
  const cornerSpeed = pts.map((p, i) => {
    const a = pts[(i - 8 + N) % N], c = pts[(i + 8) % N]
    return Math.min(90, Math.sqrt(12 * circumradius(a, p, c)))
  })

  track = api.state.track = {
    curve, length, N, pts, tangents, cornerSpeed,
    width: data.width, barrier: data.barrier,

    /** Nearest point on the centre line. Pass `hint` (last index) to search only nearby. */
    locate(pos, hint) {
      let best = 0, bestD = Infinity
      const from = hint == null ? 0 : hint - 40
      const to = hint == null ? N : hint + 40
      for (let k = from; k < to; k++) {
        const i = (k + N) % N
        const dx = pts[i].x - pos.x, dz = pts[i].z - pos.z
        const d = dx * dx + dz * dz
        if (d < bestD) { bestD = d; best = i }
      }
      const t = tangents[best]
      const lateral = (pos.x - pts[best].x) * t.z - (pos.z - pts[best].z) * t.x
      return { i: best, s: (best / N) * length, lateral, tangent: t, point: pts[best] }
    },

    /** Position and heading at distance s along the track, `lateral` metres to the left. */
    pose(s, lateral = 0) {
      const u = (((s % length) + length) % length) / length
      const p = curve.getPointAt(u)
      const t = curve.getTangentAt(u)
      p.x += t.z * lateral
      p.z -= t.x * lateral
      return { position: p, yaw: Math.atan2(t.x, t.z), tangent: t, index: Math.floor(u * N) % N }
    },
  }

  race = api.state.race = {
    phase: 'grid',      // grid → racing → finished
    clock: 0,           // seconds since Play
    time: 0,            // race time since the lights went out
    laps: LAPS,
    racers: {},
    finishOrder: [],
    wrongWay: false,

    /** Cars call this every frame with their total distance driven along the track (metres). */
    report(name, progress, extra = {}) {
      let r = race.racers[name]
      if (!r) r = race.racers[name] = {
        name, progress, maxLap: Math.floor(progress / length), lapStart: 0,
        lastLap: null, bestLap: null, lapTimes: [], finished: false, ...extra,
      }
      Object.assign(r, extra)
      r.progress = progress
      const lap = Math.floor(progress / length)
      if (lap > r.maxLap && race.phase !== 'grid') {      // crossed the line going forward
        if (r.maxLap >= 0) {
          const t = race.time - r.lapStart
          r.lastLap = t
          r.lapTimes.push(t)
          r.bestLap = r.bestLap == null ? t : Math.min(r.bestLap, t)
        }
        r.lapStart = race.time
        r.maxLap = lap
        if (lap >= LAPS && !r.finished) {
          r.finished = true
          r.finishTime = race.time
          race.finishOrder.push(name)
        }
      }
      return r
    },

    /** Racers sorted by position. */
    standings() {
      return Object.values(race.racers).sort((a, b) => {
        const fa = race.finishOrder.indexOf(a.name), fb = race.finishOrder.indexOf(b.name)
        if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb)
        return b.progress - a.progress
      })
    },
  }

  minimap = buildMinimap(pts)
}

function update(api) {
  race.clock += api.dt
  if (race.phase === 'grid' && race.clock >= 4.2) {
    race.phase = 'racing'
    race.time = 0
  } else if (race.phase !== 'grid') {
    race.time += api.dt
  }
  const me = race.racers['You']
  if (race.phase === 'racing' && me?.finished) race.phase = 'finished'

  if (api.input.pressed('KeyR')) return api.restart()

  // Keep the sun's shadow box centred on the player's car.
  const car = api.find('Player Car')
  const sun = api.find('Sun')
  if (car && sun) {
    sun.position.set(car.position.x - 30, 60, car.position.z + 20)
    sun.target.position.copy(car.position)
    sun.target.updateMatrixWorld()
  }

  drawHud(api, me)
}

// ─────────────────────────────── HUD ───────────────────────────────

function drawHud(api, me) {
  const standings = race.standings()
  const pos = standings.findIndex((r) => r.name === 'You') + 1

  // Lap & timing, top-left
  const lap = me ? Math.min(Math.max(me.maxLap + 1, 1), LAPS) : 1
  const current = me && race.phase !== 'grid' ? race.time - me.lapStart : 0
  api.ui('tl', `
    <div class="g-panel">
      <div class="g-label">LAP</div>
      <div class="g-big">${lap}<small>/${LAPS}</small></div>
      <div class="g-row"><span>TIME</span><b>${fmt(race.phase === 'grid' ? 0 : race.time)}</b></div>
      <div class="g-row"><span>LAP</span><b>${fmt(current)}</b></div>
      <div class="g-row"><span>LAST</span><b>${me?.lastLap != null ? fmt(me.lastLap) : '—'}</b></div>
      <div class="g-row"><span>BEST</span><b class="g-accent">${me?.bestLap != null ? fmt(me.bestLap) : '—'}</b></div>
    </div>`)

  // Position + standings, top-right
  api.ui('tr', `
    <div class="g-panel g-right">
      <div class="g-label">POSITION</div>
      <div class="g-big">${pos || '–'}<small>/${standings.length}</small></div>
      <ol class="g-list">${standings.map((r) => `
        <li class="${r.name === 'You' ? 'is-me' : ''}"><i style="background:${r.color}"></i>${r.name}</li>`).join('')}
      </ol>
    </div>`)

  // Minimap, bottom-left (redrawn ~12×/s)
  hudTimer -= api.dt
  if (hudTimer <= 0) {
    hudTimer = 0.08
    const dots = standings.map((r) => {
      const p = track.pose(r.progress).position
      const [x, y] = minimap.project(p)
      return `<circle cx="${x}" cy="${y}" r="${r.name === 'You' ? 7 : 5.5}" fill="${r.color}" stroke="#fff" stroke-width="2"/>`
    }).join('')
    api.ui('bl', `<div class="g-panel g-map"><svg viewBox="0 0 220 220">${minimap.svg}${dots}</svg></div>`)
  }

  // Centre: start lights, GO, wrong way, results
  let center = ''
  if (race.phase === 'grid') {
    const lit = Math.min(5, Math.floor(race.clock / 0.7))
    center = `<div class="g-lights">${[0, 1, 2, 3, 4].map((i) => `<span class="${i < lit ? 'on' : ''}"></span>`).join('')}</div>`
  } else if (race.phase === 'racing' && race.time < 1.2) {
    center = `<div class="g-go">GO!</div>`
  } else if (race.phase === 'racing' && race.wrongWay) {
    center = `<div class="g-warn">WRONG WAY</div>`
  } else if (race.phase === 'racing' && me && me.maxLap === LAPS - 1 && race.time - me.lapStart < 2.5) {
    center = `<div class="g-go g-small">FINAL LAP</div>`
  } else if (race.phase === 'finished') {
    center = results(standings)
  }
  api.ui('center', center)

  api.ui('top', race.clock < 9 && race.phase !== 'finished'
    ? `<div class="g-panel g-keys"><b>W</b>/<b>↑</b> throttle · <b>S</b>/<b>↓</b> brake / reverse · <b>A D</b> steer · <b>Space</b> handbrake ·
       <b>C</b> camera · <b>T</b> reset car · <b>M</b> mute · <b>R</b> restart</div>`
    : '')
}

function results(standings) {
  const winner = standings[0]
  const rows = standings.map((r, i) => {
    const time = r.finished ? (i === 0 ? fmt(r.finishTime) : '+' + fmt(r.finishTime - winner.finishTime)) : `${r.maxLap + 1 > LAPS ? LAPS : r.maxLap + 1}/${LAPS} laps`
    return `<tr class="${r.name === 'You' ? 'is-me' : ''}"><td>${i + 1}</td><td><i style="background:${r.color}"></i>${r.name}</td><td>${time}</td><td>${r.bestLap != null ? fmt(r.bestLap) : '—'}</td></tr>`
  }).join('')
  const me = standings.findIndex((r) => r.name === 'You') + 1
  return `<div class="g-panel g-results">
    <div class="g-label">CHEQUERED FLAG</div>
    <div class="g-title">${me === 1 ? 'You win!' : `You finished P${me}`}</div>
    <table><thead><tr><th>#</th><th>Driver</th><th>Time</th><th>Best lap</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="g-hint">Press <b>R</b> to race again</div>
  </div>`
}

// ─────────────────────────────── helpers ───────────────────────────────

function buildMinimap(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
  }
  const scale = 190 / Math.max(maxX - minX, maxZ - minZ)
  const ox = (220 - (maxX - minX) * scale) / 2, oz = (220 - (maxZ - minZ) * scale) / 2
  // seen from above, turned so the start straight points up the screen
  const project = (p) => [220 - (ox + (p.x - minX) * scale), 220 - (oz + (p.z - minZ) * scale)]
  const d = pts.filter((_, i) => i % 5 === 0).map((p, i) => (i ? 'L' : 'M') + project(p).map((v) => v.toFixed(1)).join(' ')).join('') + 'Z'
  const [sx, sy] = project(pts[0])
  return {
    project,
    svg: `<path d="${d}" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="13" stroke-linejoin="round"/>
          <path d="${d}" fill="none" stroke="#e9ecf2" stroke-width="6" stroke-linejoin="round"/>
          <rect x="${sx - 7}" y="${sy - 2}" width="14" height="4" fill="#111"/>`,
  }
}

function circumradius(a, b, c) {
  const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a)
  const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x))
  return cross < 1e-6 ? 1e6 : (ab * bc * ca) / (2 * cross)
}

function fmt(t) {
  if (t == null || !isFinite(t)) return '—'
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(3).padStart(6, '0')}`
}
