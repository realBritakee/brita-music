import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { UpdateState } from '../../shared/types'

/** The update check's state, as the main process reports it. This page never downloads anything itself. */
function useUpdateState(): UpdateState {
  const [state, setState] = useState<UpdateState>({ kind: 'idle' })
  useEffect(() => {
    let pushed = false
    const stop = window.brita.onUpdate((next) => {
      pushed = true
      setState(next)
    })
    // A state that arrived while the answer was on its way is newer than the answer.
    window.brita.updateState().then(
      (first) => { if (!pushed) setState(first) },
      (error: unknown) => console.error('Could not read the update state', error),
    )
    return stop
  }, [])
  return state
}

/** The one line under the logo. */
function lineFor(state: UpdateState): string {
  switch (state.kind) {
    case 'downloading': return 'Updating Kira Music...'
    case 'ready': return 'Installing Kira Music...'
    default: return 'Looking for updates...'
  }
}

function percentOf(state: UpdateState): number {
  if (state.kind === 'downloading') return state.percent
  if (state.kind === 'ready') return 100
  return 0
}

/** The K logo of the app icon, drawn as an outline. */
function LogoOutline() {
  return (
    <svg className="start-logo" viewBox="0 0 512 512" aria-hidden="true">
      <rect x="16" y="16" width="480" height="480" rx="76" />
      <path d="M175 128 L240 128 L219 226 L330 128 L397 128 L290 236 L352 383 L284 383 L235 281 L203 310 L187 383 L123 383 Z" />
    </svg>
  )
}

const cross = () => void window.brita.cancelUpdate()

/** The start screen of an automatic update: logo, one line, the progress bar and a cross to skip it. */
export function UpdateWindow() {
  const state = useUpdateState()
  const percent = percentOf(state)
  return (
    <main className="start">
      <button type="button" className="start-close" aria-label="Skip the update and open Kira Music" title="Skip the update" onClick={cross}>
        <X size={18} strokeWidth={2} />
      </button>
      <LogoOutline />
      <p className="start-line" role="status">{lineFor(state)}</p>
      <div className="start-bar" role="progressbar" aria-label="Update progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="start-fill" style={{ width: `${percent}%` }} />
      </div>
    </main>
  )
}
