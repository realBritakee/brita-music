// The words of the download menu for the playlist of the shown page.
import type { PlaylistAction, ShownPlaylistState } from '../../shared/types'

const songs = (count: number): string => (count === 1 ? '1 song' : `${count} songs`)

/** "16 songs", or "14 songs of 16" when some cannot be saved; '' while the playlist is not read. */
export function playlistCount(list: ShownPlaylistState): string {
  if (list.kind !== 'ready') return ''
  return list.songs < list.total ? `${songs(list.songs)} of ${list.total}` : songs(list.songs)
}

/** The line above the buttons; `done` is what the person did with this playlist last. */
export function playlistText(list: ShownPlaylistState, done: PlaylistAction['type'] | null): string {
  if (list.kind === 'none') return ''
  if (list.kind === 'reading') return 'Reading the playlist…'
  if (list.kind === 'problem') return list.message
  if (done === 'download') return `"${list.title}" is in the download list. The Downloads page shows how far it is.`
  if (done === 'collect') return `"${list.title}" waits in the link collector.`
  return `Save "${list.title}" into a folder of its name, numbered in its order.`
}
