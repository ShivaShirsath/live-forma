// Small stroke icons (24px grid), drawn for Forma.
const P = {
  sparkle: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
  cube: <><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>,
  sphere: <><circle cx="12" cy="12" r="8.5" /><ellipse cx="12" cy="12" rx="8.5" ry="3.2" /></>,
  icosphere: <><path d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8z" /><path d="M12 3.5 8 14h8zM4.5 8 8 14l-3.5 2M19.5 8 16 14l3.5 2M8 14l4 6.5 4-6.5" /></>,
  cylinder: <><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" /></>,
  cone: <><path d="M12 3 5 18M12 3l7 15" /><ellipse cx="12" cy="18" rx="7" ry="2.5" /></>,
  torus: <><ellipse cx="12" cy="12" rx="9" ry="5.5" /><ellipse cx="12" cy="11.5" rx="3.5" ry="1.6" /></>,
  knot: <path d="M8 6c3-3 8-1 8 3s-8 4-8 8 5 5 8 2M16 6c-3-3-8-1-8 3s8 4 8 8-5 5-8 2" />,
  capsule: <rect x="7" y="3" width="10" height="18" rx="5" />,
  plane: <path d="M3 15 12 9l9 6-9 6z" />,
  clay: <><path d="M5 14c-1-5 3-9 7-9 5 0 8 4 7 9-1 4-4 6-7 6s-6-2-7-6z" /><path d="M9 10c1-1 2-1.5 3.5-1" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  point: <><circle cx="12" cy="10" r="5" /><path d="M10 18h4M10.5 21h3M12 15v3" /></>,
  spot: <><path d="M9 3h6l-1 5h-4z" /><path d="M10 8 4 21h16L14 8" /></>,
  area: <><rect x="4" y="4" width="16" height="10" rx="1" /><path d="M7 17l-1 3M12 17v3M17 17l1 3" /></>,
  camera: <><rect x="3" y="7" width="13" height="10" rx="2" /><path d="m16 11 5-3v8l-5-3" /></>,
  empty: <path d="M12 4v16M4 12h16M7 7l10 10M17 7 7 17" />,
  group: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /><path d="M11 7h4v6" /></>,
  splat: <><circle cx="8" cy="9" r="3" /><circle cx="15" cy="8" r="2" /><circle cx="14" cy="15" r="3.5" /><circle cx="7" cy="16" r="1.5" /></>,
  points: <><circle cx="6" cy="7" r="1" /><circle cx="12" cy="5" r="1" /><circle cx="18" cy="8" r="1" /><circle cx="8" cy="13" r="1" /><circle cx="15" cy="13" r="1" /><circle cx="11" cy="19" r="1" /><circle cx="18" cy="18" r="1" /></>,
  light: <><circle cx="12" cy="10" r="5" /><path d="M10 18h4M10.5 21h3" /></>,
  move: <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />,
  rotate: <><path d="M20 12a8 8 0 1 1-3-6.2" /><path d="M20 4v5h-5" /></>,
  scale: <><rect x="3" y="11" width="10" height="10" rx="1" /><path d="M13 11V5h6v6h-6M19 5l2-2M17 3h4v4" /></>,
  frame: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18M10.6 6.1A9.6 9.6 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.1 3.9M6.5 7.6A17 17 0 0 0 2 12s3.5 6.5 10 6.5c1.6 0 3-.4 4.2-1" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9a5 5 0 0 0 0 10h3" /></>,
  play: <path d="M7 4v16l13-8z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  import: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v3h16v-3" /></>,
  export: <><path d="M12 15V3M7 8l5-5 5 5" /><path d="M4 17v3h16v-3" /></>,
  save: <><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v5h7V3M8 21v-7h8v7" /></>,
  folder: <path d="M3 6h7l2 2h9v11H3z" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>,
  brush: <><path d="M14 4l6 6-8 8H6v-6z" /><path d="M11 7l6 6" /></>,
  render: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 0 0 17" fill="currentColor" stroke="none" opacity=".35" /></>,
  model: <><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /></>,
  sculpt: <path d="M6 20c-1.5-6 2-14 7-15 4 0 6 3 5 6-1 4-5 3-6 6-.6 2 .5 3 .5 3" />,
  game: <><rect x="2.5" y="7" width="19" height="11" rx="5.5" /><path d="M7 11v3M5.5 12.5h3" /><circle cx="15.5" cy="11.5" r="1" fill="currentColor" /><circle cx="17.5" cy="13.5" r="1" fill="currentColor" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z" /><circle cx="7.5" cy="11" r="1.2" /><circle cx="10" cy="7" r="1.2" /><circle cx="15" cy="7.5" r="1.2" /></>,
  grid: <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  sym: <><path d="M12 3v18" strokeDasharray="2 2" /><path d="M9 7 4 12l5 5M15 7l5 5-5 5" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5L5 20" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  panels: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M8 4v16M16 4v16" /></>,
  code: <path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />,
  physics: <><circle cx="14" cy="9" r="5" /><path d="M3 9h4M4 13h4M6 17h12" /><path d="M3 21h18" /></>,
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M4 4l6 6M20 4l-6 6M20 20l-6-6M4 20l6-6" />,
  shrink: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5M4 4l5 5M20 4l-5 5M20 20l-5-5M4 20l5-5" />,
}

export function Icon({ name, size = 16, ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {P[name] ?? P.cube}
    </svg>
  )
}

export function iconFor(o) {
  if (o.isGaussianSplat) return 'splat'
  if (o.isPoints) return 'points'
  if (o.isDirectionalLight) return 'sun'
  if (o.isSpotLight) return 'spot'
  if (o.isPointLight) return 'point'
  if (o.isRectAreaLight) return 'area'
  if (o.isLight) return 'light'
  if (o.isCamera) return 'camera'
  if (o.userData.primitive) return o.userData.primitive
  if (o.isMesh) return 'cube'
  return o.children.length ? 'group' : 'empty'
}
