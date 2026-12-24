// The rows of the download menu for the song of a YouTube video, and for the helper program that saves it.
import { Check, Download, ListPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DownloaderState, DownloadFormat, FfmpegState, SongDownloadState } from '../../shared/types'
import { DEFAULT_FORMAT, isFormat, needsFfmpeg } from '../../shared/formats'
import { helperInstalled, helperStripShown } from './downloaderText'
import { FormatSelect } from './FormatSelect'
import { PlaylistChoice, PlaylistRows, useShownPlaylist } from './PlaylistStrip'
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

/**
 * Saves the video on the shown page as a song or a video, in the format picked beside the button, or puts it into
 * the link collector. Inside a playlist the person can choose the whole playlist instead.
 */
export function SongStrip({ helper, ffmpeg, onCollect }: { helper: DownloaderState; ffmpeg: FfmpegState; onCollect(format: DownloadFormat): void }) {
  const song = useSong()
  const list = useShownPlaylist()
  const [wholePicked, pickWhole] = useState(false)
  const [format, pickFormat] = useLastFormat()
  const [collected, setCollected] = useState(false)
  // A new page or a new result of the download means a new video may be shown.
  useEffect(() => setCollected(false), [song])
  // Outside a playlist the choice starts over.
  useEffect(() => { if (list.kind === 'none') pickWhole(false) }, [list])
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
      const place = song.where ?? `the playlist ${song.video === true ? 'Music Videos' : 'Downloads'}`
      return song.already ? `"${song.name}" is already in ${place}.` : `Saved "${song.name}" to ${place}.`
    }
    if (song.kind === 'error') return song.message
    return onVideo ? 'Save this video as a song (M4A, MP3, OPUS, OGG) or as a video (MP4, MKV, WebM). Pick the type beside the button.' : 'Open a single YouTube video to save its song.'
  }
  const start = () => {
    window.brita.downloadSong(format).catch((error: unknown) => console.error('Saving the download failed', error))
  }
  const noFfmpeg = needsFfmpeg(format) && ffmpeg.kind !== 'ready'
  const blocked = listed || !onVideo || helper.kind !== 'ready' || noFfmpeg
  const whole = list.kind !== 'none' && (wholePicked || !onVideo)
  const choice = <PlaylistChoice list={list} whole={whole} onVideo={onVideo} onPick={pickWhole} />

  if (whole) {
    return (
      <div className="dl-helper dl-song" role="status">
        {choice}
        <PlaylistRows list={list} ffmpeg={ffmpeg} helperReady={helper.kind === 'ready'} format={format} pickFormat={pickFormat} />
      </div>
    )
  }

  return (
    <div className="dl-helper dl-song" role="status">
      {choice}
      <p className={`dl-helper-text${song.kind === 'error' ? ' warn' : ''}`}>{text()}</p>
      {working && <div className="dl-bar" aria-hidden><div className="dl-bar-fill" style={{ width: `${percent ?? 0}%` }} /></div>}
      <div className="dl-song-actions">
        <button type="button" className="btn btn-primary dl-song-start" disabled={blocked} title={noFfmpeg ? `Get ffmpeg first; it makes ${format.toUpperCase()}` : undefined} onClick={start}>
          <Download className="i" aria-hidden />
          Download
        </button>
        <FormatSelect value={format} label="Save as" className="dl-song-format" onPick={pickFormat} />
        <button
          type="button"
          className="btn btn-secondary dl-song-collect"
          disabled={!onVideo || collected}
          title="Put this video into the link collector; it is saved from there."
          onClick={() => { onCollect(format); setCollected(true) }}
        >
          {collected ? <Check className="i" aria-hidden /> : <ListPlus className="i" aria-hidden />}
          {collected ? 'Collected' : 'Collect'}
        </button>
      </div>
    </div>
  )
}

const FORMAT_KEY = 'kira-music.download-format'

/** The format chosen last in the download menu (kept on this PC), else M4A. */
function useLastFormat(): [DownloadFormat, (format: DownloadFormat) => void] {
  const [format, setFormat] = useState<DownloadFormat>(() => {
    const kept = window.localStorage.getItem(FORMAT_KEY)
    return isFormat(kept) ? kept : DEFAULT_FORMAT
  })
  const pick = (next: DownloadFormat) => {
    setFormat(next)
    window.localStorage.setItem(FORMAT_KEY, next)
  }
  return [format, pick]
}

/** Shown while ffmpeg, which music videos need, is missing or broken. Only after the downloader itself is there. */
export function FfmpegStrip({ helper, ffmpeg }: { helper: DownloaderState; ffmpeg: FfmpegState }) {
  if (!helperInstalled(helper) || ffmpeg.kind === 'ready') return null
  const working = ffmpeg.kind === 'working'
  const text = (): string => {
    if (ffmpeg.kind === 'working') return 'Getting ffmpeg… it is about 200 MB, this takes a moment.'
    if (ffmpeg.kind === 'error') return ffmpeg.message
    return 'To save music videos, Kira Music needs ffmpeg (about 200 MB). It is fetched once from its official page.'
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
    return 'To save songs, Kira Music needs a small helper program, the downloader. It is fetched once from its official page.'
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
