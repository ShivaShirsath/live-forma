import { useSyncExternalStore } from 'react'
import { useEditor } from './useEditor.js'
import { Icon } from './icons.jsx'
import { BRUSHES } from '../engine/Sculptor.js'

export function ViewportOverlay({ immersive, onToggleEditor, fullscreen, onToggleFullscreen }) {
  const ed = useEditor()
  return (
    <>
      {ed.mode === 'model' && (
        <div className="vp-tools mk-surface">
          {[['translate', 'move', 'Move (G)'], ['rotate', 'rotate', 'Rotate (R)'], ['scale', 'scale', 'Scale (S)']].map(([t, icon, tip]) => (
            <button key={t} className={`vp-btn${ed.tool === t ? ' is-active' : ''}`} onClick={() => ed.setTool(t)} data-tip={tip} aria-label={tip}>
              <Icon name={icon} size={18} />
            </button>
          ))}
          <span className="vp-sep" />
          <button className="vp-btn" onClick={() => ed.focus()} data-tip="Frame selection (F)" aria-label="Frame"><Icon name="frame" size={18} /></button>
          <button className={`vp-btn${ed.view.grid ? ' is-active' : ''}`} onClick={() => ed.applyView({ grid: !ed.view.grid })} data-tip="Grid" aria-label="Grid"><Icon name="grid" size={18} /></button>
        </div>
      )}
      {ed.mode === 'sculpt' && (
        <div className="vp-tools mk-surface">
          {Object.entries(BRUSHES).map(([k, b]) => (
            <button key={k} className={`vp-btn vp-btn--text${ed.sculptor.settings.brush === k ? ' is-active' : ''}`}
              onClick={() => ed.sculptor.set({ brush: k })} data-tip={`${b.hint} (${b.key})`}>{b.label}</button>
          ))}
          <span className="vp-sep" />
          <button className={`vp-btn${ed.sculptor.settings.symmetry ? ' is-active' : ''}`} onClick={() => ed.sculptor.set({ symmetry: !ed.sculptor.settings.symmetry })} data-tip="Mirror X" aria-label="Mirror X"><Icon name="sym" size={18} /></button>
        </div>
      )}
      {ed.mode === 'render' && ed.pathRender.supported && (
        <div className="vp-badge mk-surface">{ed.pathRender.samples} spp</div>
      )}
      {ed.mode === 'play' && <GameHud player={ed.player} />}
      {ed.mode === 'play' && (
        <div className="play-bar mk-surface" role="toolbar" aria-label="Game">
          <button className="vp-btn play-bar__stop" onClick={() => ed.setMode('model')} data-tip="Stop and return to the editor (Esc)" aria-label="Stop">
            <Icon name="stop" size={16} /> <span>Stop</span>
          </button>
          <button className={`vp-btn${fullscreen ? ' is-active' : ''}`} onClick={onToggleFullscreen}
            data-tip={fullscreen ? 'Leave fullscreen' : 'Fullscreen'} aria-label={fullscreen ? 'Leave fullscreen' : 'Fullscreen'}>
            <Icon name={fullscreen ? 'shrink' : 'fullscreen'} size={16} />
          </button>
          <button className={`vp-btn${immersive ? '' : ' is-active'}`} onClick={onToggleEditor}
            data-tip={immersive ? 'Show the editor panels' : 'Hide the editor panels'} aria-label="Toggle editor panels">
            <Icon name="panels" size={16} />
          </button>
        </div>
      )}
    </>
  )
}

const SLOTS = ['top', 'tl', 'tr', 'bl', 'br', 'center', 'bottom']

/** Game HUD: scripts fill slots with api.ui(slot, html). Subscribes on its own so 60 fps HUD updates
 *  re-render only this component, not the whole editor. */
function GameHud({ player }) {
  useSyncExternalStore(player.subscribeHud, player.getHudVersion)
  return (
    <div className="game-hud">
      {SLOTS.map((slot) => player.ui[slot] ? (
        <div key={slot} className={`game-hud__slot game-hud__slot--${slot}`} dangerouslySetInnerHTML={{ __html: player.ui[slot] }} />
      ) : null)}
    </div>
  )
}
