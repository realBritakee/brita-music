// The rows around the browser view: tabs, bookmarks and the history list.
import { Pencil, Pin, Plus, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent,type MouseEvent } from 'react'
import type { BrowserState, SavedPage, Visit } from '../../shared/types'

const MIDDLE_BUTTON = 1

/** Without this a middle press would start scrolling with the mouse. */
function stopMiddleScroll(event: MouseEvent) {
  if (event.button === MIDDLE_BUTTON) event.preventDefault()
}

/**
 * The open tabs and a button for a new one. Pinned tabs are small, come first and have no close button.
 * A middle click closes a tab (a pinned one stays); a right-click opens the menu with "Pin tab" or "Unpin tab".
 */
export function TabBar({ state, onPick }: { state: BrowserState; onPick(): void }) {
  const menu = (id: number) => (event: MouseEvent) => {
    event.preventDefault()
    window.brita.tabBrowser({ type: 'menu', id })
  }
  const middleClick = (id: number) => (event: MouseEvent) => {
    if (event.button === MIDDLE_BUTTON) window.brita.tabBrowser({ type: 'close', id })
  }
  return (
    <div className="tab-bar">
      {state.tabs.map((tab) => (
        <div key={tab.id} className={`tab${tab.pinned ? ' pinned' : ''}${tab.id === state.activeTab ? ' on' : ''}`} onContextMenu={menu(tab.id)} onMouseDown={stopMiddleScroll} onAuxClick={middleClick(tab.id)}>
          <button
            type="button"
            className="tab-title"
            aria-current={tab.id === state.activeTab ? 'page' : undefined}
            title={`${tab.title} (right-click to ${tab.pinned ? 'unpin' : 'pin'})`}
            onClick={() => { onPick(); window.brita.tabBrowser({ type: 'select', id: tab.id }) }}
          >
            {tab.pinned && <Pin className="i tab-pin" aria-hidden />}
            {tab.title}
          </button>
          {tab.sound !== null && (
            <button type="button" className="tab-sound" aria-label={`${tab.sound === 'muted' ? 'Unmute' : 'Mute'} tab ${tab.title}`} title={tab.sound === 'muted' ? 'Turn sound on' : 'Mute tab'} onClick={() => window.brita.tabBrowser({ type: 'mute', id: tab.id })}>
              {tab.sound === 'muted' ? <VolumeX className="i" aria-hidden /> : <Volume2 className="i" aria-hidden />}
            </button>
          )}
          {!tab.pinned && (
            <button type="button" className="tab-close" aria-label={`Close tab ${tab.title}`} title="Close tab (Ctrl+W)" onClick={() => window.brita.tabBrowser({ type: 'close', id: tab.id })}>
              <X className="i" aria-hidden />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="tab-new" aria-label="New tab" title="New tab (Ctrl+T)" onClick={() => { onPick(); window.brita.tabBrowser({ type: 'new' }) }}>
        <Plus className="i" aria-hidden />
      </button>
    </div>
  )
}

/** A bookmark's name as a field. Enter or leaving the field keeps the new name; Escape keeps the old one. */
function BookmarkName({ page, onDone }: { page: SavedPage; onDone(): void }) {
  const [name, setName] = useState(page.title)
  const finished = useRef(false)

  const finish = (keep: boolean) => {
    if (finished.current) return
    finished.current = true
    if (keep) window.brita.bookmarkBrowser({ type: 'rename', url: page.url, title: name })
    onDone()
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    finish(event.key === 'Enter')
  }

  return (
    <input
      className="bm-name"
      aria-label={`New name for bookmark ${page.title}`}
      title={page.url}
      value={name}
      maxLength={200}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setName(event.target.value)}
      onKeyDown={onKey}
      onBlur={() => finish(true)}
    />
  )
}

/**
 * The bookmarks under the address bar. It is not there while there are none.
 * A right-click opens the menu with "Rename" and "Remove bookmark"; the pencil renames too.
 */
export function BookmarkBar({ bookmarks, onOpen }: { bookmarks: SavedPage[]; onOpen(url: string): void }) {
  const [editing, setEditing] = useState<string | null>(null)
  useEffect(() => window.brita.onBookmarkEdit(setEditing), [])
  // The bookmark being dragged, and the one the mouse is over with it.
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const endDrag = () => {
    setDragged(null)
    setOver(null)
  }

  const dragging = (url: string, index: number) => ({
    draggable: editing !== url,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', url)
      setDragged(url)
    },
    onDragOver: (event: DragEvent) => {
      if (dragged === null) return
      event.preventDefault()
      setOver(url)
    },
    onDrop: (event: DragEvent) => {
      if (dragged === null) return
      event.preventDefault()
      window.brita.bookmarkBrowser({ type: 'move', url: dragged, to: index })
      endDrag()
    },
    onDragEnd: endDrag,
  })

  const menu = (url: string) => (event: MouseEvent) => {
    event.preventDefault()
    window.brita.bookmarkBrowser({ type: 'menu', url })
  }

  if (bookmarks.length === 0) return null
  return (
    <div className="bm-bar" role="group" aria-label="Bookmarks">
      {bookmarks.map((page, index) => (
        <div key={page.url} {...dragging(page.url, index)} className={`bm${editing === page.url ? ' editing' : ''}${over === page.url && dragged !== page.url ? ' drop-on' : ''}`}onContextMenu={editing === page.url ? undefined : menu(page.url)}>
          {editing === page.url ? (
            <BookmarkName page={page} onDone={() => setEditing(null)} />
          ) : (
            <>
              <button type="button" className="bm-open" title={`${page.title}\n${page.url}\n(right-click to rename)`} onClick={() => onOpen(page.url)}>
                {page.title}
              </button>
              <button type="button" className="bm-edit" aria-label={`Rename bookmark ${page.title}`} title="Rename bookmark" onClick={() => setEditing(page.url)}>
                <Pencil className="i" aria-hidden />
              </button>
              <button type="button" className="bm-remove" aria-label={`Remove bookmark ${page.title}`} title="Remove bookmark" onClick={() => window.brita.bookmarkBrowser({ type: 'remove', url: page.url })}>
                <X className="i" aria-hidden />
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  )
}

const visitedAt = (at: number): string => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** The visited pages, newest first. It takes the place of the web page while it is open. */
export function HistoryList({ onOpen }: { onOpen(url: string): void }) {
  const [visits, setVisits] = useState<Visit[] | null>(null)

  useEffect(() => {
    let alive = true
    window.brita.browserHistory().then((list) => { if (alive) setVisits(list) }).catch((error: unknown) => console.error('Could not read the history', error))
    return () => { alive = false }
  }, [])

  const clear = () => {
    window.brita.clearBrowserHistory().then(() => setVisits([])).catch((error: unknown) => console.error('Could not clear the history', error))
  }

  return (
    <div className="history" role="region" aria-label="History">
      <div className="history-head">
        <h2>History</h2>
        <button type="button" className="btn btn-secondary btn-small history-clear" disabled={visits === null || visits.length === 0} onClick={clear}>
          <Trash2 className="i" aria-hidden />
          Clear history
        </button>
      </div>
      {visits?.length === 0 && <p className="muted history-empty">No pages visited yet.</p>}
      <ul className="history-list">
        {visits?.map((visit) => (
          <li key={visit.url}>
            <button type="button" className="history-item" onClick={() => onOpen(visit.url)}>
              <span className="history-title">{visit.title}</span>
              <span className="history-url">{visit.url}</span>
              <span className="history-time">{visitedAt(visit.at)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
