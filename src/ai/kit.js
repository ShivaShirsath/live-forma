// The modelling kit the AI writes code against. Plain JavaScript, no three.js: calls build a JSON
// tree of parts, so the code can run in a locked-down Web Worker (sandbox.worker.js). build.js turns
// the tree into meshes on the main thread.

export const LIMITS = { parts: 600, points: 256 }
export const MOTIONS = ['spin', 'sway', 'bob']
export const SKIES = ['day', 'sunset', 'night', 'studio']

const num = (v, d) => (v !== null && v !== '' && Number.isFinite(+v) ? +v : d)
const vec3 = (v, d) => (Array.isArray(v) ? [0, 1, 2].map((i) => num(v[i], d[i])) : typeof v === 'number' ? [v, v, v] : [...d])
const pts = (list, dims, what) => {
  if (!Array.isArray(list)) throw new Error(`${what} needs an array of points`)
  if (list.length > LIMITS.points) throw new Error(`${what}: at most ${LIMITS.points} points`)
  return list.map((p) => {
    const a = Array.isArray(p) ? p : [p?.x, p?.y, p?.z]
    return Array.from({ length: dims }, (_, i) => num(a[i], 0))
  })
}
const isOpts = (v) => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Part)

class Part {
  constructor(kit, geo, o = {}) {
    if (kit.count >= LIMITS.parts) throw new Error(`Too many parts (the limit is ${LIMITS.parts})`)
    kit.count++
    this.kit = kit
    this.geo = geo
    this.name = typeof o.name === 'string' ? o.name.slice(0, 60) : null
    this.pos = vec3(o.at ?? o.position, [0, 0, 0])
    this.rotation = vec3(o.rot ?? o.rotation, [0, 0, 0])
    this.scl = vec3(o.scale, [1, 1, 1])
    this.mat = geo ? {
      color: o.color ?? '#b8bcc4',
      rough: num(o.rough ?? o.roughness, 0.55),
      metal: num(o.metal ?? o.metalness, 0),
      glow: num(o.glow, 0),
      opacity: num(o.opacity, 1),
      double: !!(o.double ?? geo.double),
      flat: !!o.flat,
    } : null
    this.motion = null
    this.children = []
    this.parent = null
    kit.roots.add(this)
  }

  at(x, y, z) {
    this.pos = Array.isArray(x) ? vec3(x, [0, 0, 0]) : [num(x, 0), num(y, 0), num(z, 0)]
    return this
  }

  rot(x, y, z) {
    this.rotation = Array.isArray(x) ? vec3(x, [0, 0, 0]) : [num(x, 0), num(y, 0), num(z, 0)]
    return this
  }

  scale(x, y, z) {
    this.scl = Array.isArray(x) ? vec3(x, [1, 1, 1]) : y === undefined ? vec3(num(x, 1), [1, 1, 1]) : [num(x, 1), num(y, 1), num(z, 1)]
    return this
  }

  color(c) {
    if (this.mat) this.mat.color = c
    for (const ch of this.children) ch.color(c)
    return this
  }

  add(...parts) {
    for (const p of parts.flat(3)) {
      if (!(p instanceof Part) || p === this) continue
      for (let a = this; a; a = a.parent) if (a === p) throw new Error('A part cannot be added inside itself')
      if (p.parent) p.parent.children.splice(p.parent.children.indexOf(p), 1)
      this.kit.roots.delete(p)
      p.parent = this
      this.children.push(p)
    }
    return this
  }

  animate(kind, amount, speed, axis) {
    if (!MOTIONS.includes(kind)) throw new Error(`animate() kind must be one of ${MOTIONS.join(', ')}`)
    const def = { spin: [45, 1, 'y'], sway: [10, 0.5, 'z'], bob: [0.2, 0.5, 'y'] }[kind]
    const ax = ['x', 'y', 'z'].includes(axis) ? axis : def[2]
    this.motion = { kind, amount: num(amount, def[0]), speed: num(speed, def[1]), axis: ax }
    return this
  }

  toJSON() {
    return {
      geo: this.geo, name: this.name, pos: this.pos, rot: this.rotation, scale: this.scl,
      mat: this.mat, motion: this.motion, children: this.children.map((c) => c.toJSON()),
    }
  }
}

/** A fresh kit: `api` holds the functions the generated code sees, `result()` the finished tree. */
export function createKit() {
  const kit = { count: 0, roots: new Set(), settings: { sky: null, ground: null } }
  let seed = 20261215
  const part = (geo, o) => new Part(kit, geo, isOpts(o) ? o : {})

  const api = {
    box: (w = 1, h = 1, d = 1, o) => part({ type: 'box', w: num(w, 1), h: num(h, 1), d: num(d, 1) }, o),
    sphere: (r = 0.5, o) => part({ type: 'sphere', r: num(r, 0.5), half: !!o?.half }, o),
    cylinder: (r = 0.5, h = 1, o) => part({ type: 'cylinder', r: num(r, 0.5), top: num(o?.top, num(r, 0.5)), h: num(h, 1) }, o),
    cone: (r = 0.5, h = 1, o) => part({ type: 'cone', r: num(r, 0.5), h: num(h, 1) }, o),
    torus: (r = 0.5, tube = 0.1, o) => part({ type: 'torus', r: num(r, 0.5), tube: num(tube, 0.1), arc: num(o?.arc, 360) }, o),
    capsule: (r = 0.3, length = 1, o) => part({ type: 'capsule', r: num(r, 0.3), len: num(length, 1) }, o),
    plane: (w = 1, h = 1, o) => part({ type: 'plane', w: num(w, 1), h: num(h, 1), double: true }, o),
    shape: (points, o) => part({ type: 'shape', points: pts(points, 2, 'shape()'), depth: num(o?.depth, 0), bevel: num(o?.bevel, 0), double: !num(o?.depth, 0) }, o),
    lathe: (points, o) => part({ type: 'lathe', points: pts(points, 2, 'lathe()') }, o),
    tube: (points, r = 0.05, o) => part({ type: 'tube', points: pts(points, 3, 'tube()'), r: num(r, 0.05), closed: !!o?.closed }, isOpts(r) ? r : o),
    line: (points, o) => part({ type: 'tube', points: pts(points, 3, 'line()'), r: num(o?.width, 0.016) / 2, closed: false }, o),
    group(name, ...parts) {
      const g = part(null, { name: typeof name === 'string' ? name : 'Group' })
      return g.add(typeof name === 'string' ? parts : [name, ...parts])
    },

    /**
     * Points of a string hanging (or blowing) between two points; droop is a fraction of the length,
     * capped at 0.35. A string between points above the ground never dips below it: it lies on it.
     */
    sag(from, to, droop = 0.15, n = 24) {
      const [a, b] = pts([from, to], 3, 'sag()')
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      const d = Math.min(0.35, Math.max(0, num(droop, 0.15)))
      const floor = Math.min(a[1], b[1]) >= 0 ? 0.005 : -Infinity
      const count = Math.max(2, Math.min(96, Math.round(num(n, 24))))
      return Array.from({ length: count + 1 }, (_, i) => {
        const t = i / count
        const y = a[1] + (b[1] - a[1]) * t - 4 * d * len * t * (1 - t)
        return [a[0] + (b[0] - a[0]) * t, Math.max(floor, y), a[2] + (b[2] - a[2]) * t]
      })
    },
    /** `count` points evenly around a circle of `radius` (in XZ, at height y). */
    ring: (count, radius = 1, y = 0) => Array.from({ length: Math.max(0, Math.min(LIMITS.points, Math.round(num(count, 0)))) }, (_, i) => {
      const a = (i / count) * Math.PI * 2
      return [Math.cos(a) * num(radius, 1), num(y, 0), Math.sin(a) * num(radius, 1)]
    }),
    rand(min = 0, max = 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return num(min, 0) + (seed / 4294967296) * (num(max, 1) - num(min, 0))
    },
    range: (n) => Array.from({ length: Math.max(0, Math.min(LIMITS.parts, Math.round(num(n, 0)))) }, (_, i) => i),
    sky(kind = 'day') {
      kit.settings.sky = SKIES.includes(kind) ? kind : 'day'
    },
    ground(color = '#6f8f55', size = 40) {
      kit.settings.ground = { color, size: Math.min(200, Math.max(2, num(size, 40))) }
    },
  }

  return {
    api,
    result: () => ({ parts: [...kit.roots].map((p) => p.toJSON()), settings: kit.settings, count: kit.count }),
  }
}

export const KIT_NAMES = Object.keys(createKit().api)
