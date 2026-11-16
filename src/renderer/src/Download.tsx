import { ArrowLeft, ArrowRight, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { BrowserState, DownloaderState, SongDownloadState } from '../../shared/types'

const NOT_STARTED: BrowserState = { url: '', canGoBack: false, canGoForward: false, loading: false }

const HELPER_NOT_READ: DownloaderState = { kind: 'missing' }
const SONG_NOT_READ: SongDownloadState = { kind: 'idle', canSave: false }

/** Keeps a value that the main process owns: reads it once, then follows its changes. */
function useMainState<T>(initial: T, read: () => Promise<T>, follow: (listener: (value: T) => void) => () => void, what: string): T {
  const [value, setValue] = useState<T>(initial)
  useEffect(() => {
    let alive = true
    read().then((now) => { if (alive) setValue(now) }).catch((error: unknown) => console.error(`Could not read ${what}`, error))
    const stop = follow(setValue)
    return () => {
      alive = false
      stop()
    }
  }, [read, follow, what])
  return value
}

const readHelper = () => window.brita.downloaderState()
const followHelper = (listener: (state: DownloaderState) => void) => window.brita.onDownloader(listener)
const readSong = () => window.brita.songDownloadState()
const followSong = (listener: (state: SongDownloadState) => void) => window.brita.onSongDownload(listener)

/** The strip under the helper strip: saves the song of the video on the page into the playlist Downloads. */
function SongStrip({ helper }: { helper: DownloaderState }) {
  const song = useMainState(SONG_NOT_READ, readSong, followSong, 'the song download state')
  const helperThere = helper.kind === 'ready' || (helper.kind === 'error' && helper.version !== null)
  if (!helperThere) return null

  const working = song.kind === 'working'
  // The main process decides whether the page shows a video. After a result the button stays usable; the main process checks again when it is pressed.
  const onVideo = song.kind !== 'idle' || song.canSave
  const percent = song.kind === 'working' ? song.percent : null
  const text = (): string => {
    if (song.kind === 'working') return `Saving ${song.title === null ? 'the song' : `"${song.title}"`}${percent === null ? '…' : `… ${percent}%`}`
    if (song.kind === 'done') return song.already ? `"${song.name}" is already in the playlist Downloads.` : `Saved "${song.name}" to the playlist Downloads.`
    if (song.kind === 'error') return song.message
    return onVideo ? 'Save the sound of this video as an M4A song in the playlist Downloads.' : 'Open a single YouTube video to save its song.'
  }
  const start = () => {
    window.brita.downloadSong().catch((error: unknown) => console.error('Saving the song failed', error))
  }

  return (
    <div className="dl-helper dl-song" role="status">
      <p className={`dl-helper-text${song.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      {working && <div className="dl-bar" aria-hidden><div className="dl-bar-fill" style={{ width: `${percent ?? 0}%` }} /></div>}
      <button type="button" className="btn btn-primary" disabled={working || !onVideo || helper.kind !== 'ready'} onClick={start}>
        Download this song
      </button>
    </div>
  )
}

/** The strip above the browser: the small helper program that saves songs, fetched once on a click. */
function HelperStrip({ helper }: { helper: DownloaderState }) {
  const working = helper.kind === 'working'
  const version = helper.kind === 'ready' ? helper.version : helper.kind === 'error' ? helper.version : null
  const text = (): string => {
    if (helper.kind === 'working') return helper.what === 'download' ? 'Getting the downloader…' : 'Updating the downloader…'
    if (helper.kind === 'ready') return `Downloader ready, version ${helper.version}.${helper.note === undefined ? '' : ` ${helper.note}`}`
    if (helper.kind === 'error') return helper.message
    return 'To save songs, Brita Music needs a small helper program, the downloader. It is fetched once from its official page.'
  }
  const act = () => {
    const call = version === null ? window.brita.getDownloader() : window.brita.updateDownloader()
    call.catch((error: unknown) => console.error('The downloader action failed', error))
  }

  return (
    <div className="dl-helper" role="status">
      <p className={`dl-helper-text${helper.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      <button type="button" className="btn btn-secondary" disabled={working} onClick={act}>
        {version === null ? 'Get the downloader' : 'Update downloader'}
      </button>
    </div>
  )
}

/**
 * The Download page: a toolbar and an empty box. The real browser view (youtube.com) is a separate native view
 * that the main window lays over the box, so this page tells it where the box is and hides it when the page closes.
 */
export function DownloadPage() {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<BrowserState>(NOT_STARTED)
  // What the person is typing; null while the bar just shows the page the view is on.
  const [typed, setTyped] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  const helper = useMainState(HELPER_NOT_READ, readHelper, followHelper, 'the downloader state')

  const open = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = typed ?? state.url
    window.brita.goBrowser(text).then((ok) => {
      setRefused(!ok)
      if (ok) setTyped(null)
    }).catch((error: unknown) => console.error('Could not open the address', error))
  }

  // A new page replaces what was typed: the bar shows the page the view is on.
  useEffect(() => {
    setTyped(null)
    setRefused(false)
  }, [state.url])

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
    <section className="browse" aria-label="Download">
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
      </div>
      <HelperStrip helper={helper} />
      <SongStrip helper={helper} />
      {refused && <p className="message warn" role="alert">That is not a web address. Use one that starts with http or https, or just type a name.</p>}
      <div className="browse-box" ref={box} />
    </section>
  )
}
