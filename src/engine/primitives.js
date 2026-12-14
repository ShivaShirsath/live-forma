import * as THREE from 'three/webgpu'

let counter = 0
const name = (base) => `${base}${counter++ ? '.' + String(counter).padStart(3, '0') : ''}`

export const CLAY = 0xc9a58a

export function standardMaterial(color = 0xb8bcc4, extra = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0, ...extra })
}

export function clayMaterial() {
  return new THREE.MeshPhysicalMaterial({ color: CLAY, roughness: 0.62, metalness: 0, sheen: 0.25, sheenRoughness: 0.8 })
}

const GEOMETRIES = {
  cube: () => new THREE.BoxGeometry(1, 1, 1, 1, 1, 1),
  sphere: () => new THREE.SphereGeometry(0.5, 64, 32),
  icosphere: () => new THREE.IcosahedronGeometry(0.5, 3),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 64),
  cone: () => new THREE.ConeGeometry(0.5, 1, 64),
  torus: () => new THREE.TorusGeometry(0.4, 0.15, 32, 96),
  knot: () => new THREE.TorusKnotGeometry(0.35, 0.12, 220, 32),
  capsule: () => new THREE.CapsuleGeometry(0.3, 0.6, 12, 32),
  plane: () => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
  // Dense, evenly tessellated ball: the starting lump for sculpting.
  clay: () => new THREE.IcosahedronGeometry(0.75, 48),
}

export const PRIMITIVE_LABELS = {
  cube: 'Cube', sphere: 'UV Sphere', icosphere: 'Ico Sphere', cylinder: 'Cylinder', cone: 'Cone',
  torus: 'Torus', knot: 'Torus Knot', capsule: 'Capsule', plane: 'Plane', clay: 'Clay Ball',
  sun: 'Sun Light', point: 'Point Light', spot: 'Spot Light', area: 'Area Light', camera: 'Camera', empty: 'Empty',
}

export function createPrimitive(kind) {
  if (GEOMETRIES[kind]) {
    const geometry = GEOMETRIES[kind]()
    const mesh = new THREE.Mesh(geometry, kind === 'clay' ? clayMaterial() : standardMaterial())
    mesh.name = name(PRIMITIVE_LABELS[kind])
    mesh.castShadow = mesh.receiveShadow = true
    if (kind !== 'plane') {
      geometry.computeBoundingBox()
      mesh.position.y = -geometry.boundingBox.min.y
    }
    mesh.userData.primitive = kind
    return mesh
  }
  switch (kind) {
    case 'sun': {
      const l = new THREE.DirectionalLight(0xfff4e5, 2.5)
      l.position.set(-4, 8, 2.5)
      l.castShadow = true
      l.shadow.mapSize.set(2048, 2048)
      Object.assign(l.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.5, far: 40 })
      l.shadow.bias = -0.0005
      l.shadow.normalBias = 0.02
      l.name = name('Sun')
      return l
    }
    case 'point': {
      const l = new THREE.PointLight(0xffffff, 20, 0, 2)
      l.position.set(0, 2.5, 1.5)
      l.castShadow = true
      l.name = name('Point Light')
      return l
    }
    case 'spot': {
      const l = new THREE.SpotLight(0xffffff, 60, 0, Math.PI / 6, 0.35, 2)
      l.position.set(2.5, 4, 2.5)
      l.castShadow = true
      l.name = name('Spot Light')
      return l
    }
    case 'area': {
      const l = new THREE.RectAreaLight(0xffffff, 6, 2, 1.2)
      l.position.set(0, 3, 2.5)
      l.lookAt(0, 0.5, 0)
      l.name = name('Area Light')
      return l
    }
    case 'camera': {
      const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 500)
      c.position.set(0, 2, 6)
      c.lookAt(0, 0.5, 0)
      c.name = name('Camera')
      c.userData.gameCamera = true
      return c
    }
    case 'empty': {
      const g = new THREE.Group()
      g.name = name('Empty')
      return g
    }
  }
  throw new Error(`Unknown primitive ${kind}`)
}

export function floor(size = 30, color = 0x8d9096) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    standardMaterial(color, { roughness: 0.85 }),
  )
  m.name = 'Floor'
  m.receiveShadow = true
  return m
}
