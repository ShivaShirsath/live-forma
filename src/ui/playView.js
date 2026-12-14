// Play mode runs full screen: the editor panels hide (CSS, see [data-immersive]) and, if the browser allows it,
// the page goes into real fullscreen. The fullscreen choice is remembered between sessions.

const KEY = 'forma-play-fullscreen'

export const wantsFullscreen = () => localStorage.getItem(KEY) !== 'off'
export const setWantsFullscreen = (on) => localStorage.setItem(KEY, on ? 'on' : 'off')
export const isFullscreen = () => !!document.fullscreenElement

export async function enterFullscreen() {
  const root = document.documentElement
  if (document.fullscreenElement || !root.requestFullscreen) return
  try {
    await root.requestFullscreen({ navigationUI: 'hide' })
  } catch {
    // not allowed here (no user gesture, iframe without allowfullscreen…): the panels are still hidden
  }
}

export async function exitFullscreen() {
  if (!document.fullscreenElement) return
  try {
    await document.exitFullscreen()
  } catch {}
}

/** Start the game. Call it straight from a click so the browser lets the page go fullscreen. */
export function startPlay(ed) {
  if (wantsFullscreen()) enterFullscreen()
  return ed.setMode('play')
}
