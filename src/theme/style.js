import { useSyncExternalStore } from 'react'
import { useMorphInteractions } from '@shivashirsath/morphkit/react'

// Forma's interface style. Default: "clay3d", Forma's own blend of morphkit's Clay and 3D morphs
// (theme/clay3d.css). Picking any single morphkit morph switches to "morph" mode and uses that morph.
const KEY = 'forma-style'
const listeners = new Set()
const read = () => (localStorage.getItem(KEY) === 'morph' ? 'morph' : 'clay3d')
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const write = (style) => {
  localStorage.setItem(KEY, style)
  listeners.forEach((fn) => fn())
}

export const STYLE_OPTIONS = [
  ['clay3d', 'Clay 3D'],
  ['clay', 'Clay'],
  ['3d', '3D'],
]

/** Wraps morphkit's useMorph() result: attributes to spread on the app root, plus the chooser. */
export function useInterfaceStyle(theme) {
  const style = useSyncExternalStore(subscribe, read)
  const combined = style === 'clay3d'
  useMorphInteractions(combined ? '3d' : null) // the 3D pointer tilt
  return {
    combined,
    attrs: combined ? { ...theme.attrs, 'data-morph': 'clay3d' } : theme.attrs,
    value: combined ? 'clay3d' : theme.morph,
    choose(morph) {
      if (morph === 'clay3d') return write('clay3d')
      write('morph')
      theme.setMorph(morph)
    },
  }
}
