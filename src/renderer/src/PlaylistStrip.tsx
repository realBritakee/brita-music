// The download menu's choice between the shown song and its whole YouTube playlist, and the rows for the playlist.
import { Check, Download, ListPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DownloadFormat, FfmpegState, PlaylistAction, ShownPlaylistState } from '../../shared/types'
import { needsFfmpeg } from '../../shared/formats'
import { FormatSelect } from './FormatSelect'
import { playlistCount, playlistText } from './playlistText'
import { useMainState } from './useMainState'

const NO_PLAYLIST: ShownPlaylistState = { kind: 'none' }
const readPlaylist = () => window.brita.shownPlaylist()
const followPlaylist = (listener: (state: ShownPlaylistState) => void) => window.brita.onShownPlaylist(listener)
export const useShownPlaylist = () => useMainState(NO_PLAYLIST, readPlaylist, followPlaylist, 'the shown playlist')

/** "This song" or "Whole playlist". On a playlist's own page there is no song to choose. */
export function PlaylistChoice({ list, whole, onVideo, onPick }: { list: ShownPlaylistState; whole: boolean; onVideo: boolean; onPick(whole: boolean): void }) {
  if (list.kind === 'none') return null
  const count = playlistCount(list)
  return (
    <div className="dl-choice" role="group" aria-label="What to save">
      <button type="button" className={`dl-choice-item dl-choice-song${whole ? '' : ' on'}`} aria-pressed={!whole} disabled={!onVideo} onClick={() => onPick(false)}>This song</button>
      <button type="button" className={`dl-choice-item dl-choice-whole${whole ? ' on' : ''}`} aria-pressed={whole} onClick={() => onPick(true)}>
        Whole playlist{count === '' ? '' : ` · ${count}`}
      </button>
    </div>
  )
}

/** Saves the whole playlist, or puts it into the link collector. */
export function PlaylistRows({ list, ffmpeg, helperReady, format, pickFormat }: { list: ShownPlaylistState; ffmpeg: FfmpegState; helperReady: boolean; format: DownloadFormat; pickFormat(format: DownloadFormat): void }) {
  const [done, setDone] = useState<PlaylistAction['type'] | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  // Another playlist, or another format, can be saved again.
  useEffect(() => {
    setDone(null)
    setRefusal(null)
  }, [list, format])

  const act = async (type: PlaylistAction['type']) => {
    try {
      const message = await window.brita.playlistAction({ type, format })
      setRefusal(message)
      setDone(message === null ? type : null)
    } catch (error) {
      console.error('The playlist could not be handed over', error)
      setRefusal('That did not work. Try again.')
    }
  }
  const noFfmpeg = needsFfmpeg(format) && ffmpeg.kind !== 'ready'
  const ready = list.kind === 'ready'
  const collected = done === 'collect'
  const warn = refusal !== null || list.kind === 'problem'

  return (
    <>
      <p className={`dl-helper-text${warn ? ' warn' : ''}`}>{refusal ?? playlistText(list, done)}</p>
      <div className="dl-song-actions">
        <button type="button" className="btn btn-primary dl-list-start" disabled={!ready || !helperReady || noFfmpeg || done === 'download'} title={noFfmpeg ? `Get ffmpeg first; it makes ${format.toUpperCase()}` : undefined} onClick={() => void act('download')}>
          <Download className="i" aria-hidden />
          Download all
        </button>
        <FormatSelect value={format} label="Save as" className="dl-song-format" onPick={pickFormat} />
        <button type="button" className="btn btn-secondary dl-list-collect" disabled={!ready || collected} title="Put all songs into the link collector; choose and start them there." onClick={() => void act('collect')}>
          {collected ? <Check className="i" aria-hidden /> : <ListPlus className="i" aria-hidden />}
          {collected ? 'Collected' : 'Collect all'}
        </button>
      </div>
    </>
  )
}
