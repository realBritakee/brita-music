// The find bar of the Browser page (Ctrl+F): the words, the count, the next and the previous match.
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { FindState } from '../../shared/types'

function countText({ text, matches, current }: FindState): string {
  if (text === '') return ''
  return matches === 0 ? 'No matches' : `${current} of ${matches}`
}

export function FindBar({ state }: { state: FindState }) {
  const [text, setText] = useState(state.text)
  const input = useRef<HTMLInputElement>(null)

  // Ctrl+F while the bar is open: the cursor goes back into it.
  useEffect(() => window.brita.onBrowserCommand((command) => {
    if (command !== 'find') return
    input.current?.focus()
    input.current?.select()
  }), [])

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    if (event.key === 'Escape') window.brita.findBrowser({ type: 'close' })
    else window.brita.findBrowser({ type: event.shiftKey ? 'previous' : 'next' })
  }

  return (
    <div className="find-bar" role="search" aria-label="Find in page">
      <input
        ref={input}
        className="browse-address"
        type="text"
        aria-label="Find in page"
        placeholder="Find in page"
        value={text}
        maxLength={500}
        spellCheck={false}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setText(event.target.value)
          window.brita.findBrowser({ type: 'text', text: event.target.value })
        }}
        onKeyDown={onKey}
      />
      <span className="find-count" role="status">{countText(state)}</span>
      <button type="button" className="browse-btn" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={state.matches === 0} onClick={() => window.brita.findBrowser({ type: 'previous' })}>
        <ChevronUp className="i" aria-hidden />
      </button>
      <button type="button" className="browse-btn" aria-label="Next match" title="Next match (Enter)" disabled={state.matches === 0} onClick={() => window.brita.findBrowser({ type: 'next' })}>
        <ChevronDown className="i" aria-hidden />
      </button>
      <button type="button" className="browse-btn" aria-label="Close find bar" title="Close (Escape)" onClick={() => window.brita.findBrowser({ type: 'close' })}>
        <X className="i" aria-hidden />
      </button>
    </div>
  )
}
