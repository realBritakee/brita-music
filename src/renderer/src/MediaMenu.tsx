// The floating download menu of the Browser page. It is its own small page and never loads the music code.
import { Copy, Download, FileAudio, FileVideo, Pencil, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { DownloadItem, MediaGroup, MediaItem } from '../../shared/types'
import { formatBytes } from './downloadsText'
import { FfmpegStrip, HelperStrip, SongStrip, useFfmpeg, useHelper } from './SongStrips'
import { useMainState } from './useMainState'

const NO_GROUPS: MediaGroup[] = []
const NO_DOWNLOADS: DownloadItem[] = []
const readMedia = () => window.brita.mediaList()
const followMedia = (listener: (groups: MediaGroup[]) => void) => window.brita.onMedia(listener)
const readDownloads = () => window.brita.downloadsList()
const followDownloads = (listener: (items: DownloadItem[]) => void) => window.brita.onDownloads(listener)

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

function Entry({ item, downloads }: { item: MediaItem; downloads: DownloadItem[] }) {
  const [renaming, setRenaming] = useState(false)
  const status = progressText(item, downloads)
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
        <span className="media-info">{[item.ext.toUpperCase(), item.size === null ? '' : formatBytes(item.size), status].filter(Boolean).join(' · ')}</span>
        <div className="media-actions">
          <button type="button" className="media-icon media-pencil" aria-label={`Rename ${item.name}`} title="Rename" onClick={() => setRenaming(true)}>
            <Pencil className="i" aria-hidden />
          </button>
          <button type="button" className="media-icon media-copy" aria-label={`Copy the address of ${item.name}`} title="Copy URL" onClick={() => window.brita.mediaAction({ type: 'copy', id: item.id })}>
            <Copy className="i" aria-hidden />
          </button>
          <button type="button" className="btn btn-primary btn-small media-save" onClick={() => window.brita.mediaAction({ type: 'download', id: item.id })}>
            Download
          </button>
        </div>
      </div>
    </li>
  )
}

export function MediaMenu() {
  const groups = useMainState(NO_GROUPS, readMedia, followMedia, 'the found media')
  const downloads = useMainState(NO_DOWNLOADS, readDownloads, followDownloads, 'the downloads')
  const helper = useHelper()
  const ffmpeg = useFfmpeg()
  const empty = groups.length === 0

  return (
    <main className="media">
      <header className="media-head">
        <h1>Download</h1>
        <button type="button" className="media-icon media-close" aria-label="Close" title="Close (Esc)" onClick={() => window.brita.closeMediaMenu()}>
          <X className="i" aria-hidden />
        </button>
      </header>
      <div className="media-body">
        <HelperStrip helper={helper} />
        <FfmpegStrip helper={helper} ffmpeg={ffmpeg} />
        <SongStrip helper={helper} ffmpeg={ffmpeg} />
        {empty && <p className="media-empty">No video or audio file found yet. Start the video on the page. Streams sent in pieces are not found yet.</p>}
        {groups.map((group) => (
          <section key={group.tabId} className="media-group" aria-label={group.title}>
            <h2 title={group.title}>{group.title}</h2>
            <ul>{group.items.map((item) => <Entry key={item.id} item={item} downloads={downloads} />)}</ul>
          </section>
        ))}
      </div>
      <footer className="media-foot">
        <button type="button" className="btn btn-secondary btn-small media-clear" disabled={empty} onClick={() => window.brita.mediaAction({ type: 'clear' })}>
          <Trash2 className="i" aria-hidden />
          Clear list
        </button>
        <button type="button" className="btn btn-primary btn-small media-all" disabled={empty} onClick={() => window.brita.mediaAction({ type: 'download-all' })}>
          <Download className="i" aria-hidden />
          Download all
        </button>
      </footer>
    </main>
  )
}
