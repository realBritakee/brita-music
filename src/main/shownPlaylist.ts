// The playlist of the page the Browser shows: read once while it is open, then offered whole in the download menu.
import type { ShownPlaylistState } from '../shared/types.ts'
import type { PlaylistInfo } from './collectorModel.ts'
import { readPlaylistInfo, type RunHelper } from './playlistReader.ts'
import { playlistLink } from './songDownloadModel.ts'

export interface ShownPlaylistDeps {
  /** The full path of the downloader, or null while it is not ready. */
  helper(): string | null
  run: RunHelper
  report(state: ShownPlaylistState): void
}

export interface ShownPlaylist {
  state(): ShownPlaylistState
  /** The Browser shows an address (it may report the same one many times while a page loads). */
  pageShown(address: string): void
  /** The downloader became ready: a playlist that waits for it is read now. */
  helperReady(): void
  /** The playlist shown right now with its songs, or null while there is none or it is not read. */
  current(): { link: string; info: PlaylistInfo } | null
}

export function createShownPlaylist(deps: ShownPlaylistDeps): ShownPlaylist {
  let address = ''
  let link: string | null = null
  /** What reading `link` gave; null while it is not read. */
  let result: PlaylistInfo | string | null = null
  /** The playlist being read right now, so it is not read twice at once. */
  let reading: string | null = null

  function state(): ShownPlaylistState {
    if (link === null) return { kind: 'none' }
    if (result === null) return { kind: 'reading' }
    if (typeof result === 'string') return { kind: 'problem', message: result }
    return { kind: 'ready', title: result.title, songs: result.songs.length, total: result.total }
  }

  async function read(): Promise<void> {
    const exe = deps.helper()
    const wanted = link
    if (exe === null || wanted === null || reading === wanted) return
    reading = wanted
    const answer = await readPlaylistInfo(deps.run, exe, wanted)
    if (reading === wanted) reading = null
    // The person may have moved on to another playlist meanwhile.
    if (link !== wanted) return
    result = answer
    deps.report(state())
  }

  return {
    state,
    pageShown(next) {
      if (next === address) return
      address = next
      const shown = playlistLink(next)
      // The next song of the same playlist needs no new reading, except after a failed one.
      if (shown === link && typeof result !== 'string') return
      link = shown
      result = null
      deps.report(state())
      void read()
    },
    helperReady() {
      if (result === null) void read()
    },
    current: () => (link === null || result === null || typeof result === 'string' ? null : { link, info: result }),
  }
}
