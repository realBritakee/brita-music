import { useEffect, useState } from 'react'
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

/** One plain line under the title for each state the window can show. */
function lineFor(state: UpdateState): string {
  switch (state.kind) {
    case 'downloading': return `Downloading version ${state.version}.`
    case 'ready': return `Version ${state.version} is ready. Restart to install it.`
    case 'available': return state.problem ?? `Version ${state.version} is waiting.`
    case 'error': return state.message
    default: return 'Looking for the new version.'
  }
}

const cancel = () => void window.brita.cancelUpdate()

/** The small window of an automatic update: version, progress, Cancel, and Restart once the download is complete. */
export function UpdateWindow() {
  const state = useUpdateState()
  const percent = state.kind === 'downloading' ? state.percent : state.kind === 'ready' ? 100 : 0
  const failed = state.kind === 'error' || (state.kind === 'available' && state.problem !== undefined)
  return (
    <main className="updating">
      <h1>Updating Kira Music</h1>
      <p className={failed ? 'updating-line updating-problem' : 'updating-line'} role="status">{lineFor(state)}</p>
      <div className="updating-bar">
        <progress className="updating-progress" max={100} value={percent} aria-label="Download progress" />
        <span className="updating-percent">{percent} %</span>
      </div>
      <div className="updating-buttons">
        {state.kind === 'available' && state.problem !== undefined && (
          <button type="button" className="btn btn-secondary" onClick={() => void window.brita.downloadUpdate()}>Try again</button>
        )}
        {state.kind === 'ready' && (
          <button type="button" className="btn btn-primary" onClick={() => void window.brita.installUpdate()}>Restart</button>
        )}
        <button type="button" className="btn btn-secondary" onClick={cancel}>Cancel</button>
      </div>
    </main>
  )
}
