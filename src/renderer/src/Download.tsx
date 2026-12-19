import { ArrowLeft, ArrowRight, Check, Download, History as HistoryIcon, ListPlus, RotateCw, Star } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import type { BrowserState, MediaGroup } from '../../shared/types'
import { BookmarkBar, HistoryList, TabBar } from './BrowserBars'
import { useSong } from './SongStrips'
import { useMainState } from './useMainState'

const NOT_STARTED: BrowserState = { url: '', canGoBack: false, canGoForward: false, loading: false, tabs: [], activeTab: 0, bookmarks: [] }

const NO_GROUPS: MediaGroup[] = []
const readMedia = () => window.brita.mediaList()
const followMedia = (listener: (groups: MediaGroup[]) => void) => window.brita.onMedia(listener)

/** Opens the floating download menu under this button. The number says how many things can be saved. */
function DownloadButton() {
  const groups = useMainState(NO_GROUPS, readMedia, followMedia, 'the found media')
  const song = useSong()
  const onVideo = song.kind !== 'idle' || song.canSave
  const count = groups.reduce((sum, group) => sum + group.items.length, onVideo ? 1 : 0)
  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    window.brita.toggleMediaMenu({ right: Math.round(rect.right), top: Math.round(rect.bottom) + 6 })
  }
  return (
    <button type="button" className={`browse-btn media-button${count > 0 ? ' on' : ''}`} aria-label="Download menu" title={count > 0 ? `Download (${count} found)` : 'Download'} onClick={toggle}>
      <Download className="i" aria-hidden />
      {count > 0 && <span className="media-count">{count}</span>}
    </button>
  )
}

/** "Collect": puts the video the Browser shows into the link collector, without downloading it. */
function CollectButton({ url, onMessage }: { url: string; onMessage: (message: string | null) => void }) {
  const song = useSong()
  const onVideo = song.kind !== 'idle' || song.canSave
  const [collected, setCollected] = useState('')
  const done = collected !== '' && collected === url
  const collect = () => {
    window.brita.collect({ type: 'page' }).then((message) => {
      onMessage(message)
      if (message === null) setCollected(url)
    }).catch((error: unknown) => console.error('Could not collect the page', error))
  }
  const label = done ? 'In the link collector' : 'Collect: put this video into the link collector'
  return (
    <button type="button" className={`browse-btn collect-button${done ? ' on' : ''}`} aria-label="Collect" title={label} disabled={!onVideo} onClick={collect}>
      {done ? <Check className="i" aria-hidden /> : <ListPlus className="i" aria-hidden />}
    </button>
  )
}

/** A click anywhere else on the page closes the download menu. */
function closeMenuOutside(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('.media-button') === null) window.brita.closeMediaMenu()
}

/**
 * The empty box the real browser view lies over. The view is a separate native view of the main window, so this
 * tells it where the box is, and hides it when the box goes away (another page, or the history list).
 */
function ViewBox() {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = box.current
    if (element === null) return undefined
    const place = () => {
      const rect = element.getBoundingClientRect()
      window.brita.placeBrowser({ x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.brita.hideBrowser()
    }
  }, [])

  return <div className="browse-box" ref={box} />
}

/** The star beside the address: filled while the shown page is a bookmark. */
function StarButton({ state }: { state: BrowserState }) {
  const saved = state.bookmarks.some((page) => page.url === state.url)
  const label = saved ? 'Remove bookmark' : 'Bookmark this page'
  return (
    <button type="button" className={`browse-btn star${saved ? ' on' : ''}`} aria-label={label} aria-pressed={saved} title={label} disabled={!/^https?:/.test(state.url)} onClick={() => window.brita.bookmarkBrowser({ type: 'toggle' })}>
      <Star className="i" aria-hidden />
    </button>
  )
}

/** The Browser page: tabs, a toolbar, the bookmarks and, below them, the web page or the history. */
export function DownloadPage() {
  const [state, setState] = useState<BrowserState>(NOT_STARTED)
  const [history, setHistory] = useState(false)
  // What the person is typing; null while the bar just shows the page the view is on.
  const [typed, setTyped] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  const [collectMessage, setCollectMessage] = useState<string | null>(null)

  const open = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = typed ?? state.url
    window.brita.goBrowser(text).then((ok) => {
      setRefused(!ok)
      if (!ok) return
      setTyped(null)
      setHistory(false)
    }).catch((error: unknown) => console.error('Could not open the address', error))
  }

  // A new page replaces what was typed: the bar shows the page the view is on.
  useEffect(() => {
    setTyped(null)
    setRefused(false)
    setCollectMessage(null)
  }, [state.url])

  // A bookmark or a history entry opens in the shown tab, and the web page comes back.
  const openSaved = (url: string) => {
    setHistory(false)
    window.brita.goBrowser(url).catch((error: unknown) => console.error('Could not open the page', error))
  }

  useEffect(() => {
    let alive = true
    window.brita.browserState().then((now) => { if (alive) setState(now) }).catch((error: unknown) => console.error('Could not read the browser state', error))
    const stop = window.brita.onBrowser(setState)
    return () => {
      alive = false
      stop()
    }
  }, [])

  return (
    <section className="browse" aria-label="Browser" onMouseDown={closeMenuOutside}>
      <TabBar state={state} onPick={() => setHistory(false)} />
      <div className="browse-bar">
        <button type="button" className="browse-btn" aria-label="Back" title="Back" disabled={!state.canGoBack} onClick={() => window.brita.moveBrowser('back')}>
          <ArrowLeft className="i" aria-hidden />
        </button>
        <button type="button" className="browse-btn" aria-label="Forward" title="Forward" disabled={!state.canGoForward} onClick={() => window.brita.moveBrowser('forward')}>
          <ArrowRight className="i" aria-hidden />
        </button>
        <button type="button" className="browse-btn" aria-label="Reload" title="Reload" onClick={() => window.brita.moveBrowser('reload')}>
          <RotateCw className={`i${state.loading ? ' spin' : ''}`} aria-hidden />
        </button>
        <form className="browse-form" onSubmit={open}>
          <input
            className="browse-address"
            type="text"
            aria-label="Address"
            aria-invalid={refused ? 'true' : undefined}
            value={typed ?? state.url}
            placeholder="Type a web address or words to search on YouTube"
            spellCheck={false}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => { setTyped(event.target.value); setRefused(false) }}
            onBlur={() => { setTyped(null); setRefused(false) }}
          />
        </form>
        <StarButton state={state} />
        <button type="button" className={`browse-btn${history ? ' on' : ''}`} aria-label="History" aria-pressed={history} title="History" onClick={() => setHistory(!history)}>
          <HistoryIcon className="i" aria-hidden />
        </button>
        <CollectButton url={state.url} onMessage={setCollectMessage} />
        <DownloadButton />
      </div>
      <BookmarkBar bookmarks={state.bookmarks} onOpen={openSaved} />
      {refused && <p className="message warn" role="alert">That is not a web address. Use one that starts with http or https, or just type a name.</p>}
      {collectMessage !== null && <p className="message warn collect-message" role="alert">{collectMessage}</p>}
      {history ? <HistoryList onOpen={openSaved} /> : <ViewBox />}
    </section>
  )
}
