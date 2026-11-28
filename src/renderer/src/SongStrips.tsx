// The rows of the download menu for the song of a YouTube video, and for the helper program that saves it.
import type { DownloaderState, SongDownloadState } from '../../shared/types'
import { helperInstalled, helperStripShown } from './downloaderText'
import { useMainState } from './useMainState'

const HELPER_NOT_READ: DownloaderState = { kind: 'missing' }
const SONG_NOT_READ: SongDownloadState = { kind: 'idle', canSave: false }

const readHelper = () => window.brita.downloaderState()
const followHelper = (listener: (state: DownloaderState) => void) => window.brita.onDownloader(listener)
const readSong = () => window.brita.songDownloadState()
const followSong = (listener: (state: SongDownloadState) => void) => window.brita.onSongDownload(listener)

export const useHelper = () => useMainState(HELPER_NOT_READ, readHelper, followHelper, 'the downloader state')
export const useSong = () => useMainState(SONG_NOT_READ, readSong, followSong, 'the song download state')

/** Saves the song of the video on the shown page into the playlist Downloads. */
export function SongStrip({ helper }: { helper: DownloaderState }) {
  const song = useSong()
  if (!helperInstalled(helper)) return null

  const working = song.kind === 'working'
  // This video is in the list already, so pressing again would add nothing.
  const listed = working || song.kind === 'waiting'
  // The main process decides whether the page shows a video. After a result the button stays usable; the main process checks again when it is pressed.
  const onVideo = song.kind !== 'idle' || song.canSave
  const percent = song.kind === 'working' ? song.percent : null
  const text = (): string => {
    if (song.kind === 'waiting') return 'Waiting for its turn. The Downloads page shows the list.'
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
      <button type="button" className="btn btn-primary" disabled={listed || !onVideo || helper.kind !== 'ready'} onClick={start}>
        Download this song
      </button>
    </div>
  )
}

/** Shown only while the helper program that saves songs is missing or broken. It updates itself. */
export function HelperStrip({ helper }: { helper: DownloaderState }) {
  if (!helperStripShown(helper)) return null
  const working = helper.kind === 'working'
  const text = (): string => {
    if (helper.kind === 'working') return 'Getting the downloader…'
    if (helper.kind === 'error') return helper.message
    return 'To save songs, Brita Music needs a small helper program, the downloader. It is fetched once from its official page.'
  }
  const get = () => {
    window.brita.getDownloader().catch((error: unknown) => console.error('Getting the downloader failed', error))
  }

  return (
    <div className="dl-helper" role="status">
      <p className={`dl-helper-text${helper.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      <button type="button" className="btn btn-secondary" disabled={working} onClick={get}>
        Get the downloader
      </button>
    </div>
  )
}
