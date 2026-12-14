import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// One tooltip for the whole app: any element with data-tip="text" gets it on hover or keyboard focus.
// It is drawn at the top level (position: fixed), so scrolling panels and the viewport never clip it.
export function Tooltips() {
  const [tip, setTip] = useState(null) // { text, x, y, below }
  const timer = useRef(0)
  const current = useRef(null)
  const bubble = useRef(null)

  // keep the whole bubble inside the window: measure it, then nudge it in from the edges
  useLayoutEffect(() => {
    const el = bubble.current
    if (!el || !tip) return
    const w = el.offsetWidth
    const x = Math.min(Math.max(tip.x, w / 2 + 8), window.innerWidth - w / 2 - 8)
    el.style.left = `${x}px`
    el.style.visibility = 'visible'
  }, [tip])

  useEffect(() => {
    const hide = () => {
      clearTimeout(timer.current)
      current.current = null
      setTip(null)
    }
    const show = (el) => {
      if (el === current.current) return
      hide()
      current.current = el
      timer.current = setTimeout(() => {
        if (!el.isConnected) return
        const r = el.getBoundingClientRect()
        const below = r.top < 56 // no room above (top bar): show it underneath
        setTip({ text: el.dataset.tip, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below })
      }, 280)
    }
    const over = (e) => {
      const el = e.target.closest?.('[data-tip]')
      if (el && el.dataset.tip) show(el)
      else if (current.current) hide()
    }
    const focus = (e) => {
      const el = e.target.closest?.('[data-tip]')
      if (el && el.dataset.tip && e.target.matches(':focus-visible')) show(el)
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', hide)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer.current)
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  if (!tip) return null
  return (
    <div ref={bubble} className={`tooltip${tip.below ? ' tooltip--below' : ''}`} role="tooltip" style={{ left: tip.x, top: tip.y, visibility: 'hidden' }}>
      {tip.text}
    </div>
  )
}
