// The floating download menu of the Browser page. It is its own small page and never loads the music code.
import { Check, Copy, FileAudio, FileVideo, Globe, ListPlus, Lock, Pencil, SearchX, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { CollectorEntry, DownloadItem, MediaGroup, MediaItem, MediaPageCard } from '../../shared/types'
import { foundTypeName } from '../../shared/formats'
import { formatBytes } from './downloadsText'
import { FfmpegStrip, HelperStrip, SongStrip, useFfmpeg, useHelper } from './SongStrips'
import { useMainState } from './useMainState'

const NO_GROUPS: MediaGroup[] = []
const NO_DOWNLOADS: DownloadItem[] = []
const NO_ENTRIES: CollectorEntry[] = []
const NO_PAGE: MediaPageCard = { title: '', picture: null }
const readMedia = () => window.brita.mediaList()
const followMedia = (listener: (groups: MediaGroup[]) => void) => window.brita.onMedia(listener)
const readDownloads = () => window.brita.downloadsList()
const followDownloads = (listener: (items: DownloadItem[]) => void) => window.brita.onDownloads(listener)
const readCollector = () => window.brita.collectorList()
const followCollector = (listener: (entries: CollectorEntry[]) => void) => window.brita.onCollector(listener)
const readPage = () => window.brita.mediaPage()
const followPage = (listener: (card: MediaPageCard) => void) => window.brita.onMediaPage(listener)

/** What the Downloads list says about this file, or '' while it is not in it. */
function progressText(item: MediaItem, downloads: DownloadItem[]): string {
  // The list knows a file by its name with extension; a taken name gets a number, which is matched too.
  const job = downloads.find((entry) => entry.name === `${item.name}.${item.ext}`)
  if (job === undefined) return ''
  if (job.status === 'waiting') return 'Waiting'
  if (job.status === 'failed') return job.message ?? 'Failed'
  if (job.status === 'done') return job.already ? 'Already saved' : 'Saved'
  return job.total !== null && job.total > 0 ? `${Math.floor(((job.received ?? 0) / job.total) * 100)}%` : 'Downloading'
}

function NameField({ item, onDone }: { item: MediaItem; onDone(): void }) {
  const [name, setName] = useState(item.name)
  const save = (event?: FormEvent) => {
    event?.preventDefault()
    window.brita.mediaAction({ type: 'rename', id: item.id, name })
    onDone()
  }
  return (
    <form className="media-rename" onSubmit={save}>
      <input aria-label="File name" value={name} autoFocus spellCheck={false} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setName(event.target.value)} onBlur={() => save()} />
    </form>
  )
}

/** One found file: picture, name, type and size, and "Add to collector" (or a mark that it waits there). */
function Entry({ item, downloads, collected }: { item: MediaItem; downloads: DownloadItem[]; collected: boolean }) {
  const [renaming, setRenaming] = useState(false)
  const status = progressText(item, downloads) || (collected ? 'In the link collector' : '')
  const Icon = item.kind === 'video' ? FileVideo : FileAudio
  return (
    <li className="media-item">
      <span className="media-thumb">
        {item.thumbnail === null ? <Icon className="i" aria-hidden /> : <img src={item.thumbnail} alt="" />}
      </span>
      <div className="media-main">
        {renaming
          ? <NameField item={item} onDone={() => setRenaming(false)} />
          : <span className="media-name" title={item.url}>{item.name}.{item.ext}</span>}
        <span className="media-info">{[foundTypeName(item.ext, item.stream), item.size === null ? '' : formatBytes(item.size), status].filter(Boolean).join(' · ')}</span>
        <div className="media-actions">
          <button type="button" className="media-icon media-pencil" aria-label={`Rename ${item.name}`} title="Rename" onClick={() => setRenaming(true)}>
            <Pencil className="i" aria-hidden />
          </button>
          <button type="button" className="media-icon media-copy" aria-label={`Copy the address of ${item.name}`} title="Copy URL" onClick={() => window.brita.mediaAction({ type: 'copy', id: item.id })}>
            <Copy className="i" aria-hidden />
          </button>
          <button
            type="button"
            className={`btn btn-small media-collect ${collected ? 'btn-secondary' : 'btn-primary'}`}
            disabled={collected}
            title={collected ? 'It waits in the link collector; start it there.' : 'Put it into the link collector; it is saved from there.'}
            onClick={() => window.brita.mediaAction({ type: 'collect', id: item.id })}
          >
            {collected ? <Check className="i" aria-hidden /> : <ListPlus className="i" aria-hidden />}
            {collected ? 'Collected' : 'Add to collector'}
          </button>
        </div>
      </div>
    </li>
  )
}

/** The page the Browser shows: its picture and title. */
function PageHead({ card }: { card: MediaPageCard }) {
  return (
    <header className="media-head">
      <span className="media-page-pic">{card.picture === null ? <Globe className="i" aria-hidden /> : <img src={card.picture} alt="" />}</span>
      <div className="media-page-text">
        <h1>Download</h1>
        <span className="media-page-title" title={card.title}>{card.title || 'Browser'}</span>
      </div>
      <button type="button" className="media-icon media-close" aria-label="Close" title="Close (Esc)" onClick={() => window.brita.closeMediaMenu()}>
        <X className="i" aria-hidden />
      </button>
    </header>
  )
}

function EmptyState() {
  return (
    <div className="media-empty">
      <SearchX className="i" aria-hidden />
      <p>No video or audio file waits here. Start the video on the page; what it loads shows up here.</p>
    </div>
  )
}

/** The shown page asked for a copy protection key: nothing of it is listed or saved. */
function ProtectedState() {
  return (
    <div className="media-empty media-protected" role="status">
      <Lock className="i" aria-hidden />
      <strong>Protected, cannot be saved</strong>
      <p>This page locks its video or music with copy protection (DRM). A saved file would not play, so nothing of it is listed.</p>
    </div>
  )
}

export function MediaMenu() {
  const groups = useMainState(NO_GROUPS, readMedia, followMedia, 'the found media')
  const downloads = useMainState(NO_DOWNLOADS, readDownloads, followDownloads, 'the downloads')
  const collected = useMainState(NO_ENTRIES, readCollector, followCollector, 'the link collector')
  const card = useMainState(NO_PAGE, readPage, followPage, 'the shown page')
  const helper = useHelper()
  const ffmpeg = useFfmpeg()
  const waiting = new Set(collected.map((entry) => entry.link))
  const items = groups.flatMap((group) => group.items)
  const empty = items.length === 0
  const allCollected = !empty && items.every((item) => waiting.has(item.url))

  return (
    <main className="media">
      <PageHead card={card} />
      <div className="media-body">
        <HelperStrip helper={helper} />
        <FfmpegStrip helper={helper} ffmpeg={ffmpeg} />
        <SongStrip helper={helper} ffmpeg={ffmpeg} onCollect={(format) => window.brita.mediaAction({ type: 'collect-page', format })} />
        {card.protected === true && <ProtectedState />}
        {empty && card.protected !== true && <EmptyState />}
        {groups.map((group) => (
          <section key={group.tabId} className="media-group" aria-label={group.title}>
            <h2 title={group.title}>{group.title}</h2>
            <ul>{group.items.map((item) => <Entry key={item.id} item={item} downloads={downloads} collected={waiting.has(item.url)} />)}</ul>
          </section>
        ))}
      </div>
      <footer className="media-foot">
        <button type="button" className="btn btn-secondary btn-small media-clear" disabled={empty} onClick={() => window.brita.mediaAction({ type: 'clear' })}>
          <Trash2 className="i" aria-hidden />
          Clear list
        </button>
        <button type="button" className="btn btn-primary btn-small media-all" disabled={empty || allCollected} onClick={() => window.brita.mediaAction({ type: 'collect-all' })}>
          <ListPlus className="i" aria-hidden />
          Add all to collector
        </button>
      </footer>
    </main>
  )
}
