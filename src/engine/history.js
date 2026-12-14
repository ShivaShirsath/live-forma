// Undo/redo as command objects. Each command knows how to do and undo itself.
export class History {
  constructor(editor) {
    this.editor = editor
    this.undos = []
    this.redos = []
  }
  execute(cmd) {
    cmd.do()
    this.push(cmd)
  }
  /** Record a command whose effect has already happened (gizmo drags, sculpt strokes). */
  push(cmd) {
    const last = this.undos.at(-1)
    if (last?.merge?.(cmd)) return this.editor.emit(cmd.kind ?? 'change')
    this.undos.push(cmd)
    if (this.undos.length > 200) this.undos.shift()
    this.redos = []
    this.editor.emit(cmd.kind ?? 'change')
  }
  undo() {
    const cmd = this.undos.pop()
    if (!cmd) return
    cmd.undo()
    this.redos.push(cmd)
    this.editor.setStatus(`Undo: ${cmd.label}`)
    this.editor.emit(cmd.kind ?? 'change')
  }
  redo() {
    const cmd = this.redos.pop()
    if (!cmd) return
    cmd.do()
    this.undos.push(cmd)
    this.editor.setStatus(`Redo: ${cmd.label}`)
    this.editor.emit(cmd.kind ?? 'change')
  }
  clear() {
    this.undos = []
    this.redos = []
  }
}

export class AddCommand {
  kind = 'graph'
  constructor(editor, object, parent) {
    Object.assign(this, { editor, object, parent, label: `Add ${object.name}` })
  }
  do() {
    this.parent.add(this.object)
  }
  undo() {
    if (this.editor.selected === this.object) this.editor.select(null)
    this.object.removeFromParent()
  }
}

export class RemoveCommand {
  kind = 'graph'
  constructor(editor, object) {
    Object.assign(this, { editor, object, parent: object.parent, label: `Delete ${object.name}` })
    this.index = this.parent.children.indexOf(object)
  }
  do() {
    this.object.removeFromParent()
  }
  undo() {
    this.parent.add(this.object)
    // keep outliner order
    const kids = this.parent.children
    kids.splice(kids.indexOf(this.object), 1)
    kids.splice(this.index, 0, this.object)
  }
}

export class TransformCommand {
  kind = 'transform'
  static capture(o) {
    return { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }
  }
  constructor(object, before, after) {
    Object.assign(this, { object, before, after, label: `Transform ${object.name}` })
  }
  apply(t) {
    this.object.position.copy(t.p)
    this.object.quaternion.copy(t.q)
    this.object.scale.copy(t.s)
  }
  do() {
    this.apply(this.after)
  }
  undo() {
    this.apply(this.before)
  }
}

function resolve(target, path) {
  const keys = path.split('.')
  const last = keys.pop()
  let obj = target
  for (const k of keys) obj = obj[k]
  return [obj, last]
}

export class ValueCommand {
  constructor(editor, target, path, value) {
    const [obj, key] = resolve(target, path)
    const old = obj[key]
    Object.assign(this, { editor, target, path, obj, key, value, label: `Set ${path}`, _t: Date.now() })
    this.old = old?.isColor ? old.clone() : old?.isVector3 || old?.isEuler ? old.clone() : old
    this.kind = path.startsWith('material') || this.obj.isMaterial ? 'material'
      : /position|rotation|scale/.test(path) ? 'transform'
      : this.obj.isLight || path.includes('intensity') ? 'lights' : 'change'
  }
  write(v) {
    const cur = this.obj[this.key]
    if (cur?.isColor) cur.set(v)
    else if (cur?.isVector3 || cur?.isEuler) cur.copy(v)
    else this.obj[this.key] = v
    if (this.obj.isMaterial) this.obj.needsUpdate = true
  }
  do() {
    this.write(this.value)
  }
  undo() {
    this.write(this.old)
  }
  // Successive edits of the same field (slider drags) collapse into one undo step.
  merge(next) {
    if (!(next instanceof ValueCommand) || next.obj !== this.obj || next.key !== this.key) return false
    if (Date.now() - this._t > 800) return false
    this.value = next.value
    this._t = Date.now()
    return true
  }
}

export class GeometryCommand {
  kind = 'geometry'
  constructor(mesh, before, after, label = 'Sculpt') {
    Object.assign(this, { mesh, before, after, label })
  }
  write(arr) {
    const g = this.mesh.geometry
    g.attributes.position.array.set(arr)
    g.attributes.position.needsUpdate = true
    g.computeVertexNormals()
    g.boundsTree?.refit()
    g.computeBoundingBox()
    g.computeBoundingSphere()
  }
  do() {
    this.write(this.after)
  }
  undo() {
    this.write(this.before)
  }
}

/** Swap a whole geometry (subdivide, shape keys). */
export class SwapGeometryCommand {
  kind = 'geometry'
  constructor(mesh, before, after, label) {
    Object.assign(this, { mesh, before, after, label })
  }
  do() {
    this.mesh.geometry = this.after
    this.mesh.updateMorphTargets()
  }
  undo() {
    this.mesh.geometry = this.before
    this.mesh.updateMorphTargets()
  }
}
