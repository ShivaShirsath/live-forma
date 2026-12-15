import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog } from '@shivashirsath/morphkit/react'

const KEYWORDS = 'const|let|var|function|return|if|else|for|while|do|of|in|new|break|continue|switch|case|default|typeof|instanceof|async|await|try|catch|finally|throw'
const TOKEN = new RegExp(
  [
    '(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)', // 1 comment
    '(`(?:\\\\.|[^`\\\\])*`|\'(?:\\\\.|[^\'\\\\\\n])*\'|"(?:\\\\.|[^"\\\\\\n])*")', // 2 string
    `\\b(${KEYWORDS})\\b`, // 3 keyword
    '\\b(true|false|null|undefined|this|Infinity|NaN)\\b', // 4 literal
    '\\b(\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?)\\b', // 5 number
    '\\b(api|THREE|Math)\\b', // 6 globals
    '\\b([A-Za-z_$][\\w$]*)(?=\\s*\\()', // 7 call
  ].join('|'),
  'g',
)
const CLASSES = [null, 'c', 's', 'k', 'l', 'n', 'g', 'f']
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])

/** Tiny JavaScript highlighter: enough to make scripts readable. */
export function highlight(code) {
  let out = ''
  let last = 0
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index))
    const group = m.findIndex((g, i) => i > 0 && g !== undefined)
    out += `<span class="tok-${CLASSES[group]}">${esc(m[0])}</span>`
    last = m.index + m[0].length
  }
  return out + esc(code.slice(last)) + '\n'
}

/** Full-size script editor: line numbers, highlighting, Tab indents, Ctrl/Cmd+S saves. */
export function CodeEditor({ open, title, source, code, onSave, onClose, hint = 'Tab indents · Ctrl/⌘+S saves · runs when you press Play', saveLabel = 'Save' }) {
  const [text, setText] = useState(code)
  const area = useRef(null)
  const pre = useRef(null)
  const gutter = useRef(null)
  useEffect(() => {
    if (open) setText(code)
  }, [open, code])
  const html = useMemo(() => highlight(text), [text])
  const lines = useMemo(() => text.split('\n').length, [text])
  const dirty = text !== code

  const sync = () => {
    pre.current.scrollTop = gutter.current.scrollTop = area.current.scrollTop
    pre.current.scrollLeft = area.current.scrollLeft
  }
  const onKeyDown = (e) => {
    const t = e.currentTarget
    if (e.key === 'Tab') {
      e.preventDefault()
      t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end')
      setText(t.value)
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      onSave(t.value)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <Dialog open={open} onClose={onClose} className="code-dialog">
      <header className="code-dialog__head">
        <div>
          <strong>{title}</strong>
          {source && <span className="mk-muted"> · {source}</span>}
        </div>
        <span className="mk-muted">{lines} lines{dirty ? ' · unsaved' : ''}</span>
      </header>
      <div className="code">
        <div className="code__gutter" ref={gutter} aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
        </div>
        <div className="code__body">
          <pre className="code__pre" ref={pre} aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
          <textarea ref={area} className="code__area" value={text} spellCheck={false} autoCapitalize="off" autoComplete="off"
            onChange={(e) => setText(e.target.value)} onScroll={sync} onKeyDown={onKeyDown} aria-label={`${title} script`} />
        </div>
      </div>
      <footer className="code-dialog__foot">
        <span className="mk-muted">{hint}</span>
        <div className="props__actions">
          <Button onClick={onClose}>Close</Button>
          <Button primary disabled={!dirty} onClick={() => onSave(text)}>{saveLabel}</Button>
        </div>
      </footer>
    </Dialog>
  )
}
