// The rows of the download menu for the song of a YouTube video, and for the helper program that saves it.
import type { DownloaderState, FfmpegState, SongDownloadState } from '../../shared/types'
import { helperInstalled, helperStripShown } from './downloaderText'
import { useMainState } from './useMainState'

const HELPER_NOT_READ: DownloaderState = { kind: 'missing' }
const SONG_NOT_READ: SongDownloadState = { kind: 'idle', canSave: false }
const FFMPEG_NOT_READ: FfmpegState = { kind: 'missing' }

const readFfmpeg = () => window.brita.ffmpegState()
const followFfmpeg = (listener: (state: FfmpegState) => void) => window.brita.onFfmpeg(listener)
export const useFfmpeg = () => useMainState(FFMPEG_NOT_READ, readFfmpeg, followFfmpeg, 'the ffmpeg state')

const readHelper = () => window.brita.downloaderState()
const followHelper = (listener: (state: DownloaderState) => void) => window.brita.onDownloader(listener)
const readSong = () => window.brita.songDownloadState()
const followSong = (listener: (state: SongDownloadState) => void) => window.brita.onSongDownload(listener)

export const useHelper = () => useMainState(HELPER_NOT_READ, readHelper, followHelper, 'the downloader state')
export const useSong = () => useMainState(SONG_NOT_READ, readSong, followSong, 'the song download state')

/** Saves the song of the video on the shown page into the playlist Downloads. */
export function SongStrip({ helper, ffmpeg }: { helper: DownloaderState; ffmpeg: FfmpegState }) {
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
    if (song.kind === 'done') {
      const playlist = song.video === true ? 'Music Videos' : 'Downloads'
      return song.already ? `"${song.name}" is already in the playlist ${playlist}.` : `Saved "${song.name}" to the playlist ${playlist}.`
    }
    if (song.kind === 'error') return song.message
    return onVideo ? 'Save the sound of this video as an M4A song, or the picture and sound as an MP4 music video.' : 'Open a single YouTube video to save its song.'
  }
  const start = (kind: 'audio' | 'video') => {
    window.brita.downloadSong(kind).catch((error: unknown) => console.error('Saving the download failed', error))
  }
  const blocked = listed || !onVideo || helper.kind !== 'ready'

  return (
    <div className="dl-helper dl-song" role="status">
      <p className={`dl-helper-text${song.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      {working && <div className="dl-bar" aria-hidden><div className="dl-bar-fill" style={{ width: `${percent ?? 0}%` }} /></div>}
      <button type="button" className="btn btn-primary" disabled={blocked} onClick={() => start('audio')}>
        Download this song
      </button>
      <button type="button" className="btn btn-secondary" disabled={blocked || ffmpeg.kind !== 'ready'} title={ffmpeg.kind === 'ready' ? undefined : 'Get ffmpeg first'} onClick={() => start('video')}>
        Download as music video
      </button>
    </div>
  )
}

/** Shown while ffmpeg, which music videos need, is missing or broken. Only after the downloader itself is there. */
export function FfmpegStrip({ helper, ffmpeg }: { helper: DownloaderState; ffmpeg: FfmpegState }) {
  if (!helperInstalled(helper) || ffmpeg.kind === 'ready') return null
  const working = ffmpeg.kind === 'working'
  const text = (): string => {
    if (ffmpeg.kind === 'working') return 'Getting ffmpeg… it is about 200 MB, this takes a moment.'
    if (ffmpeg.kind === 'error') return ffmpeg.message
    return 'To save music videos, Brita Music needs ffmpeg (about 200 MB). It is fetched once from its official page.'
  }
  const get = () => {
    window.brita.getFfmpeg().catch((error: unknown) => console.error('Getting ffmpeg failed', error))
  }

  return (
    <div className="dl-helper dl-ffmpeg" role="status">
      <p className={`dl-helper-text${ffmpeg.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      <button type="button" className="btn btn-secondary" disabled={working} onClick={get}>
        Get ffmpeg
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
