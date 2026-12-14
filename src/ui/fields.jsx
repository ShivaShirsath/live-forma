import { useEffect, useRef, useState } from 'react'
import { Input, Range, Toggle, Select } from '@shivashirsath/morphkit/react'

/** Number box that doesn't fight the user while they type. */
export function Num({ value, onChange, step = 0.1, min, max, label, digits = 3 }) {
  const [text, setText] = useState(fmt(value, digits))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(fmt(value, digits))
  }, [value, digits])
  return (
    <label className="num">
      {label && <span className="num__label">{label}</span>}
      <Input
        type="number"
        step={step}
        min={min}
        max={max}
        value={text}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false
          setText(fmt(value, digits))
        }}
        onChange={(e) => {
          setText(e.target.value)
          const n = parseFloat(e.target.value)
          if (Number.isFinite(n)) onChange(n)
        }}
      />
    </label>
  )
}

function fmt(v, digits) {
  if (!Number.isFinite(v)) return ''
  return String(Math.round(v * 10 ** digits) / 10 ** digits)
}

export function Vec3({ label, value, onChange, step = 0.1, digits }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <div className="vec3">
        {['x', 'y', 'z'].map((k, i) => (
          <Num key={k} label={k.toUpperCase()} value={value[i]} step={step} digits={digits}
            onChange={(n) => onChange(Object.assign([...value], { [i]: n }))} />
        ))}
      </div>
    </div>
  )
}

export function Slider({ label, value, min = 0, max = 1, step = 0.01, onChange, suffix = '' }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <div className="slider">
        <Range min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
        <output>{Number(value).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}{suffix}</output>
      </div>
    </div>
  )
}

export function Color({ label, value, onChange }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <label className="mk-input swatch" data-tip="Click to pick a colour">
        <span className="swatch__chip" style={{ background: value }} />
        <span className="swatch__hex">{String(value).toUpperCase()}</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      </label>
    </div>
  )
}

export function Switch({ label, checked, onChange }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <Toggle checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </div>
  )
}

export function Choice({ label, value, options, onChange }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => {
          const [v, t] = Array.isArray(o) ? o : [o, o]
          return <option key={v} value={v}>{t}</option>
        })}
      </Select>
    </div>
  )
}

export function Section({ title, children, actions, open = true }) {
  return (
    <details className="section" open={open}>
      <summary>
        <span>{title}</span>
        {actions && <span className="section__actions" onClick={(e) => e.preventDefault()}>{actions}</span>}
      </summary>
      <div className="section__body">{children}</div>
    </details>
  )
}
