// The words of the link collector page. Plain functions, so they can be tested without a window.
import type { CollectorEntry } from '../../shared/types.ts'
import { formatName, foundTypeName, kindOf } from '../../shared/formats.ts'
import { seasonFolder } from '../../shared/episodeName.ts'
import { formatTime } from './time.ts'
import { formatBytes } from './downloadsText.ts'

/** A playlist link that is not listed yet (its songs replace it once it is read). */
export function isPlaylistEntry(entry: CollectorEntry): boolean {
  return entry.link.startsWith('https://www.youtube.com/playlist?list=')
}

/** Where an entry with a folder of its own goes, as its line says it. */
export function folderInfo(folder: string): string {
  return `into “${folder}”`
}

/** The line under an entry's title: its length and what it is saved as, or why it waits, and its own folder. */
export function entryInfo(entry: CollectorEntry): string {
  const info = kindInfo(entry)
  if (entry.folder !== undefined) return `${info} · ${folderInfo(entry.folder)}`
  // A video saved as sound goes to the music, not into a season.
  if (entry.series === undefined || kindOf(entry.format) !== 'video') return info
  return `${info} · ${folderInfo(`${entry.series.show}\\${seasonFolder(entry.series.season)}`)}`
}

function kindInfo(entry: CollectorEntry): string {
  if (entry.file !== undefined) return foundFileInfo(entry)
  const kind = formatName(entry.format)
  if (entry.state === 'reading' && isPlaylistEntry(entry)) return entry.message ?? `Playlist · reading its songs · ${kind}`
  if (entry.state === 'problem' && isPlaylistEntry(entry)) return `Playlist · ${entry.message ?? ''}`
  if (entry.state === 'reading') return entry.message ?? `Reading title and length · ${kind}`
  const parts = [entry.duration === null ? null : formatTime(entry.duration), kind, entry.state === 'problem' ? entry.message : null]
  return parts.filter((part) => part !== null).join(' · ')
}

/** The site a found file came from, such as `example.com`, or '' when its address cannot be read. */
function siteOf(address: string): string {
  try {
    return new URL(address).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** The line under a found file: its type, size and site; it is saved as it is. */
function foundFileInfo(entry: CollectorEntry): string {
  const file = entry.file
  if (file === undefined) return ''
  const parts = [foundTypeName(file.ext, file.stream), file.size === null ? '' : formatBytes(file.size), siteOf(file.referer), 'found in the Browser']
  return parts.filter(Boolean).join(' · ')
}

/** The line at the top of the page. */
export function collectorTotal(entries: CollectorEntry[]): string {
  if (entries.length === 0) return 'Links wait here until you start them.'
  const videos = entries.filter((entry) => kindOf(entry.format) === 'video').length
  const reading = entries.filter((entry) => entry.state === 'reading').length
  const lists = new Set(entries.map((entry) => entry.list?.id).filter((id) => id !== undefined)).size
  const parts = [
    entries.length === 1 ? '1 link' : `${entries.length} links`,
    lists === 0 ? null : `${lists === 1 ? '1 playlist' : `${lists} playlists`}`,
    `${entries.length - videos} as songs`,
    `${videos} as videos`,
    reading === 0 ? null : `${reading} being read`,
  ]
  return parts.filter((part) => part !== null).join(' · ')
}

/** Entries in the order of the list, with the songs of one playlist together as a group. */
export type CollectorBlock = { type: 'single'; entry: CollectorEntry } | { type: 'group'; id: string; title: string; total: number; entries: CollectorEntry[] }

export function collectorBlocks(entries: CollectorEntry[]): CollectorBlock[] {
  const blocks: CollectorBlock[] = []
  for (const entry of entries) {
    const list = entry.list
    const last = blocks[blocks.length - 1]
    if (list === undefined) blocks.push({ type: 'single', entry })
    else if (last?.type === 'group' && last.id === list.id) last.entries.push(entry)
    else blocks.push({ type: 'group', id: list.id, title: list.title, total: list.total, entries: [entry] })
  }
  return blocks
}

/** The line under a playlist's title: how many of its songs wait, and what they are saved as. */
export function groupInfo(entries: CollectorEntry[], total: number): string {
  const songs = entries.length === 1 ? '1 song' : `${entries.length} songs`
  const count = entries.length < total ? `${songs} of ${total}` : songs
  const formats = new Set(entries.map((entry) => entry.format))
  const videos = entries.filter((entry) => kindOf(entry.format) === 'video').length
  let kind = `${videos} as videos`
  if (formats.size === 1) kind = `as ${formatName(entries[0].format)}s`
  else if (videos === 0) kind = 'as songs'
  else if (videos === entries.length) kind = 'as videos'
  const folders = new Set(entries.map((entry) => entry.folder))
  const shared = folders.size === 1 ? entries[0].folder : null
  let where = 'into folders of their own'
  if (shared === undefined) where = 'saved into a folder of its name'
  else if (shared !== null) where = folderInfo(shared)
  return `Playlist · ${count} · ${kind} · ${where}`
}

/** The folder the entries share, '' when none has one, or null when they differ. */
export function sharedFolder(entries: CollectorEntry[]): string | null {
  const folders = new Set(entries.map((entry) => entry.folder ?? ''))
  return folders.size === 1 ? [...folders][0] : null
}
