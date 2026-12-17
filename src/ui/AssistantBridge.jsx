import { useMemo } from 'react'
import {
  AssistantWidget,
  useAssistantAction,
  useAssistantState,
} from '@shivashirsath/assistant'
import { useEditor } from './useEditor.js'
import { ENVIRONMENTS } from '../engine/Editor.js'
import { PRIMITIVE_LABELS } from '../engine/primitives.js'
import { SAMPLES, loadSample } from '../engine/samples.js'
import { startPlay } from './playView.js'

const MODE_LIST = ['model', 'sculpt', 'render', 'play']
const TOOL_LIST = ['translate', 'rotate', 'scale']

export function AssistantBridge({ theme, ui }) {
  const ed = useEditor()

  const sceneObjects = useMemo(
    () =>
      ed.content.slice(0, 60).map((o) => ({
        name: o.name || o.type,
        type: o.type,
        primitive: o.userData?.primitive || null,
        selected: ed.selected === o,
      })),
    // ed.version increments on graph/selection/transform changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ed.version],
  )

  const selectedSummary = useMemo(() => {
    const s = ed.selected
    if (!s) return null
    return {
      name: s.name || s.type,
      type: s.type,
      position: [s.position.x, s.position.y, s.position.z].map((n) => Number(n.toFixed(3))),
      rotation: [s.rotation.x, s.rotation.y, s.rotation.z].map((n) => Number(n.toFixed(3))),
      scale: [s.scale.x, s.scale.y, s.scale.z].map((n) => Number(n.toFixed(3))),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed.version])

  useAssistantState('formaState', {
    mode: ed.mode,
    tool: ed.tool,
    selected: selectedSummary,
    objects: sceneObjects,
    view: ed.view,
    uiStyle: ui.value,
    colorScheme: theme.scheme,
    availableModes: MODE_LIST,
    availableTools: TOOL_LIST,
    availableSamples: Object.keys(SAMPLES),
    availablePrimitives: Object.keys(PRIMITIVE_LABELS),
    availableEnvironments: Object.keys(ENVIRONMENTS),
  })

  useAssistantAction({
    name: 'forma_set_mode',
    description: 'Switch Forma editor mode (model | sculpt | render | play).',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: { type: 'STRING', description: 'model, sculpt, render, or play' },
      },
      required: ['mode'],
    },
    handler: async ({ mode }) => {
      if (!MODE_LIST.includes(mode)) return { error: `Invalid mode "${mode}".` }
      if (mode === 'play') await startPlay(ed)
      else await ed.setMode(mode)
      return { ok: true, mode: ed.mode }
    },
  })

  useAssistantAction({
    name: 'forma_add_primitive',
    description: 'Add a 3D primitive, light, camera, or empty object to the Forma scene.',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: {
          type: 'STRING',
          description: `Primitive kind: ${Object.keys(PRIMITIVE_LABELS).join(', ')}`,
        },
        name: { type: 'STRING', description: 'Optional custom object name.' },
      },
      required: ['kind'],
    },
    handler: async ({ kind, name }) => {
      if (!PRIMITIVE_LABELS[kind]) return { error: `Unknown primitive "${kind}".` }
      if (ed.mode === 'play') await ed.setMode('model')
      const obj = ed.addPrimitive(kind)
      if (name) {
        obj.name = String(name)
        ed.emit('graph')
      }
      return { ok: true, name: obj.name, kind }
    },
  })

  useAssistantAction({
    name: 'forma_load_sample',
    description: 'Load one of Forma’s starter sample scenes or games.',
    parameters: {
      type: 'OBJECT',
      properties: {
        sample: {
          type: 'STRING',
          description: `Sample key: ${Object.keys(SAMPLES).join(', ')}`,
        },
      },
      required: ['sample'],
    },
    handler: async ({ sample }) => {
      if (!SAMPLES[sample]) return { error: `Unknown sample "${sample}".` }
      await loadSample(ed, sample)
      return { ok: true, sample, label: SAMPLES[sample].label }
    },
  })

  useAssistantAction({
    name: 'forma_select_object',
    description: 'Select an object in the scene by name (or pass empty string to clear selection).',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Object name or partial match.' },
      },
    },
    handler: ({ name }) => {
      if (!name) {
        ed.select(null)
        return { ok: true, selected: null }
      }
      const q = String(name).toLowerCase()
      const match = ed.content.find((o) => (o.name || '').toLowerCase() === q)
        || ed.content.find((o) => (o.name || '').toLowerCase().includes(q))
      if (!match) return { error: `No object matching "${name}" found.` }
      ed.select(match)
      return { ok: true, selected: match.name }
    },
  })

  useAssistantAction({
    name: 'forma_transform_selected',
    description: 'Set transform tool, focus camera, or set position/rotation/scale of the selected object.',
    parameters: {
      type: 'OBJECT',
      properties: {
        tool: { type: 'STRING', description: 'Optional gizmo tool: translate | rotate | scale' },
        focus: { type: 'BOOLEAN', description: 'Frame camera on selected object (or scene).' },
        position: { type: 'ARRAY', items: { type: 'NUMBER' }, description: 'Optional [x, y, z] position.' },
        rotation: { type: 'ARRAY', items: { type: 'NUMBER' }, description: 'Optional [x, y, z] radians.' },
        scale: { type: 'ARRAY', items: { type: 'NUMBER' }, description: 'Optional [x, y, z] scale.' },
      },
    },
    handler: ({ tool, focus, position, rotation, scale }) => {
      if (tool && TOOL_LIST.includes(tool)) ed.setTool(tool)
      const target = ed.selected
      if ((position || rotation || scale) && !target) {
        return { error: 'No object is currently selected.' }
      }
      if (target) {
        if (Array.isArray(position) && position.length === 3) {
          ed.set(target, 'position.x', Number(position[0]))
          ed.set(target, 'position.y', Number(position[1]))
          ed.set(target, 'position.z', Number(position[2]))
        }
        if (Array.isArray(rotation) && rotation.length === 3) {
          ed.set(target, 'rotation.x', Number(rotation[0]))
          ed.set(target, 'rotation.y', Number(rotation[1]))
          ed.set(target, 'rotation.z', Number(rotation[2]))
        }
        if (Array.isArray(scale) && scale.length === 3) {
          ed.set(target, 'scale.x', Number(scale[0]))
          ed.set(target, 'scale.y', Number(scale[1]))
          ed.set(target, 'scale.z', Number(scale[2]))
        }
      }
      if (focus) ed.focus(target)
      return { ok: true, selected: target?.name || null }
    },
  })

  useAssistantAction({
    name: 'forma_delete_selected',
    description: 'Delete the currently selected object from the scene.',
    destructive: true,
    parameters: { type: 'OBJECT', properties: {} },
    handler: () => {
      if (!ed.selected) return { error: 'No object selected.' }
      const name = ed.selected.name
      ed.remove(ed.selected)
      return { ok: true, deleted: name }
    },
  })

  useAssistantAction({
    name: 'forma_set_view',
    description: 'Update viewport lighting environment, background, grid, shadows, or exposure.',
    parameters: {
      type: 'OBJECT',
      properties: {
        env: { type: 'STRING', description: 'studio | sunset | outdoor' },
        showBackground: { type: 'BOOLEAN', description: 'Show HDRI as background.' },
        grid: { type: 'BOOLEAN', description: 'Show viewport grid.' },
        shadows: { type: 'BOOLEAN', description: 'Enable shadows.' },
        exposure: { type: 'NUMBER', description: 'Tone mapping exposure (e.g. 0.5 to 2.5).' },
      },
    },
    handler: async (patch) => {
      const clean = {}
      if (patch.env && ENVIRONMENTS[patch.env]) clean.env = patch.env
      if (typeof patch.showBackground === 'boolean') clean.showBackground = patch.showBackground
      if (typeof patch.grid === 'boolean') clean.grid = patch.grid
      if (typeof patch.shadows === 'boolean') clean.shadows = patch.shadows
      if (typeof patch.exposure === 'number') clean.exposure = patch.exposure
      await ed.applyView(clean)
      return { ok: true, view: ed.view }
    },
  })

  useAssistantAction({
    name: 'forma_set_ui_style',
    description: 'Change Forma’s Morphkit UI style (clay3d or any morph id) and/or light/dark scheme.',
    parameters: {
      type: 'OBJECT',
      properties: {
        style: { type: 'STRING', description: 'clay3d, clay, 3d, glass, neu, metal, holo, etc.' },
        scheme: { type: 'STRING', description: 'light | dark | auto' },
      },
    },
    handler: ({ style, scheme }) => {
      if (style) ui.choose(style)
      if (scheme) theme.setScheme(scheme)
      return { ok: true, style: ui.value, scheme: theme.scheme }
    },
  })

  useAssistantAction({
    name: 'forma_undo_redo',
    description: 'Undo or redo the last scene edit.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'undo | redo' },
      },
      required: ['action'],
    },
    handler: ({ action }) => {
      if (action === 'redo') ed.history.redo()
      else ed.history.undo()
      return { ok: true, action }
    },
  })

  return (
    <AssistantWidget
      title="Forma Assistant"
      suggestions={[
        'Add a torus and switch to Render mode',
        'Load the Forma GP racing sample',
        'Switch interface to dark Glass style',
        'Search the web for PBR roughness vs metalness tips',
      ]}
    />
  )
}
