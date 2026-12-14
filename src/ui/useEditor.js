import { useSyncExternalStore } from 'react'
import { editor } from '../engine/Editor.js'

/** Re-render whenever the editor emits. */
export function useEditor() {
  useSyncExternalStore(editor.subscribe, editor.getVersion)
  return editor
}
