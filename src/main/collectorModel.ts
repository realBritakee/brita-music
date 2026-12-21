// Rules of the link collector. Plain functions, so they can be tested without Electron or the helper.
import type { SeriesPlace, CollectorAction, CollectorEntry, DownloadFormat, FoundFile, MediaKind, PlaylistPlace, StreamKind } from '../shared/types.ts'
import { isAllowedAddress } from '../shared/address.ts'
import { DEFAULT_FORMAT, isFormat } from '../shared/formats.ts'
import { safeFileName } from './mediaModel.ts'
import { lastError, playlistId, playlistLink, SONG_MESSAGES, videoLink } from './songDownloadModel.ts'
import { ownFolderName } from '../shared/folderName.ts'
import { kindOf } from '../shared/formats.ts'

/** The most entries the collector keeps; links beyond that are not added. */
export const MAX_ENTRIES = 500

/** Addresses of YouTube in a text, with or without "https://" in front. */
const YOUTUBE_IN_TEXT = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\/[^\s<>"'`]+/gi

/**
 * Every YouTube video and playlist named in a text (one link, a list, a whole copied page), clean, each once, in order.
 * A video opened inside a playlist counts as the playlist; inside a Mix, as the video.
 */
export function linksIn(text: unknown): string[] {
  if (typeof text !== 'string') return []
  const found: string[] = []
  for (const match of text.slice(0, 200000).matchAll(YOUTUBE_IN_TEXT)) {
    const raw = /^https?:\/\//i.test(match[0]) ? match[0] : `https://${match[0]}`
    const link = playlistLink(raw) ?? videoLink(raw)
    if (link !== null && !found.includes(link)) found.push(link)
  }
  return found
}

/** True for a clean playlist address (an entry that still has to be read and expanded into its songs). */
export function isPlaylist(link: string): boolean {
  return playlistLink(link) === link
}

/** The 11-letter id of a clean video address. */
function videoId(link: string): string {
  return new URL(link).searchParams.get('v') ?? ''
}

/** YouTube's own small picture of a video (320 x 180). The address is built from the id, never taken from a page. */
export function pictureAddress(link: string): string {
  return `https://i.ytimg.com/vi/${videoId(link)}/mqdefault.jpg`
}

export const INFO_TAG = 'BRITA-INFO'

/**
 * The helper's arguments for reading title and length without saving anything (`--print` implies `--simulate`,
 * checked in yt-dlp's help 2026-12-18). The title comes last, because it may hold the separator.
 */
export function infoArgs(link: string): string[] {
  return [
    '--ignore-config', '--no-playlist', '--no-warnings', '--no-cache-dir',
    '--encoding', 'utf-8',
    '--print', `${INFO_TAG}|%(duration)s|%(title)s`,
    '--', link,
  ]
}

/** Reads the line `infoArgs` asks for; null for any other line. A length the helper does not know is null. */
export function parseInfoLine(line: string): { title: string; duration: number | null } | null {
  const clean = line.replace(/\r$/, '')
  if (!clean.startsWith(`${INFO_TAG}|`)) return null
  const rest = clean.slice(INFO_TAG.length + 1)
  const cut = rest.indexOf('|')
  if (cut < 0) return null
  const seconds = Number(rest.slice(0, cut))
  const title = rest.slice(cut + 1).trim()
  return { title, duration: rest.slice(0, cut).trim() !== '' && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null }
}

export const LIST_TAG = 'BRITA-LIST'
export const ITEM_TAG = 'BRITA-ITEM'

/**
 * The helper's arguments for reading a playlist without saving anything: only its list (`--flat-playlist`, one
 * request per hundred songs), at most as many songs as the collector holds. Each song prints a line of the playlist
 * and a line of its own (checked on the real helper 2026-12-19). Titles come last, because they may hold the separator.
 */
export function listArgs(link: string): string[] {
  return [
    '--ignore-config', '--flat-playlist', '--no-warnings', '--no-cache-dir',
    '--encoding', 'utf-8',
    '--playlist-end', String(MAX_ENTRIES),
    '--print', `${LIST_TAG}|%(playlist_count)s|%(playlist_title)s`,
    '--print', `${ITEM_TAG}|%(playlist_index)s|%(id)s|%(duration)s|%(title)s`,
    '--', link,
  ]
}

export interface PlaylistSong {
  position: number
  link: string
  title: string
  duration: number | null
}

export interface PlaylistInfo {
  title: string
  total: number
  songs: PlaylistSong[]
}

/** Songs a playlist lists but nobody can play any more. */
const GONE_TITLES = new Set(['[private video]', '[deleted video]'])

const wholeOrNull = (text: string): number | null => {
  const value = Number(text)
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

/** One song line of `listArgs`, or null if it is not one or the song is gone. */
function parseItemLine(rest: string): PlaylistSong | null {
  const [position, id, duration, ...title] = rest.split('|')
  const link = videoLink(`https://www.youtube.com/watch?v=${id ?? ''}`)
  const place = wholeOrNull(position ?? '')
  const name = title.join('|').trim()
  if (link === null || place === null || place < 1 || GONE_TITLES.has(name.toLowerCase())) return null
  return { position: place, link, title: name, duration: wholeOrNull(duration ?? '') }
}

/** Reads what `listArgs` printed: the playlist's title and size, and its songs in order, each once. Null without a playlist line. */
export function parseListOutput(stdout: string): PlaylistInfo | null {
  let head: { title: string; total: number | null } | null = null
  const songs: PlaylistSong[] = []
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith(`${LIST_TAG}|`) && head === null) {
      const rest = line.slice(LIST_TAG.length + 1)
      const cut = rest.indexOf('|')
      if (cut >= 0) head = { total: wholeOrNull(rest.slice(0, cut)), title: rest.slice(cut + 1).trim() }
    } else if (line.startsWith(`${ITEM_TAG}|`)) {
      const song = parseItemLine(line.slice(ITEM_TAG.length + 1))
      if (song !== null && !songs.some((known) => known.link === song.link)) songs.push(song)
    }
  }
  if (head === null) return null
  songs.sort((a, b) => a.position - b.position)
  const last = songs[songs.length - 1]?.position ?? 0
  return { title: head.title === '' || head.title === 'NA' ? 'YouTube playlist' : head.title, total: Math.max(head.total ?? 0, last), songs }
}

export const COLLECTOR_MESSAGES = {
  noInfo: 'Title and length could not be read. It can still be started.',
  noHelper: 'Get the downloader first; then title and length are read.',
  noLinks: 'The clipboard holds no YouTube video or playlist links. Copy one or more links and try again.',
  noList: 'This playlist could not be read. Is it private, or was it removed?',
  emptyList: 'This playlist holds no songs that can be saved.',
  listWaits: 'A playlist is still being read. Start it once its songs are listed.',
  full: `The link collector holds ${MAX_ENTRIES} links at most. Start or remove some first.`,
} as const

/** Plain words for a failed reading of title and length. */
export function infoProblem(stderr: string): string {
  const error = lastError(stderr) ?? stderr
  if (/sign in|confirm your age|not a bot|log in|login required/i.test(error)) return SONG_MESSAGES.ageOrLogin
  if (/private video|unavailable|has been removed|available in your country|blocked it|copyright|terminated/i.test(error)) return SONG_MESSAGES.unavailable
  return COLLECTOR_MESSAGES.noInfo
}

export function newEntry(link: string, title: string | null, format: DownloadFormat = DEFAULT_FORMAT): CollectorEntry {
  return { link, title, duration: null, picture: null, format, state: 'reading', message: null }
}

const isPicture = (value: unknown): value is string => typeof value === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length < 300000

/** The group of a playlist song, as the expansion made it: the songs of one playlist share it. */
export function placeIn(list: string, title: string, position: number, total: number): PlaylistPlace {
  return { id: playlistId(list), title, position, total }
}

const isWhole = (value: unknown, least: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= 100000

/** A stored playlist place, checked; null if it is not one. */
function sanitizePlace(value: unknown): PlaylistPlace | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || playlistLink(`https://www.youtube.com/playlist?list=${raw.id}`) === null) return null
  if (typeof raw.title !== 'string' || !isWhole(raw.position, 1) || !isWhole(raw.total, 1)) return null
  return { id: raw.id, title: raw.title.slice(0, 300), position: raw.position, total: Math.max(raw.total, raw.position) }
}

/** A stored address: a clean video, or a clean playlist that waits to be read. */
const storedLink = (value: unknown): string | null => videoLink(value) ?? (typeof value === 'string' && isPlaylist(value) ? value : null)

/** The stored format; a list of 0.4.17 or older names only song or video, which were saved as M4A and MP4. */
function storedFormat(raw: Record<string, unknown>): DownloadFormat {
  if (isFormat(raw.format)) return raw.format
  return raw.kind === 'video' ? 'mp4' : DEFAULT_FORMAT
}

/** The longest file address kept; longer ones are not real media addresses. */
const MAX_FILE_ADDRESS = 4000
/** File types a found file can have (see `mediaModel.ts`). */
const FILE_TYPES = new Set(['mp4', 'webm', 'mp3', 'm4a'])

/** True for the address of a found file: any web address of a sane length. */
export function isFileAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_FILE_ADDRESS && isAllowedAddress(value)
}

/** A media file found in the Browser as a collector entry: ready at once, named by its file name, saved as it is. */
export function fileEntry(url: string, name: string, picture: string | null, file: FoundFile): CollectorEntry {
  return {
    link: url,
    title: safeFileName(name) || file.kind,
    duration: null,
    picture: isPicture(picture) ? picture : null,
    format: file.kind === 'video' ? 'mp4' : DEFAULT_FORMAT,
    state: 'ready',
    message: null,
    file,
  }
}

const isKind = (value: unknown): value is MediaKind => value === 'video' || value === 'audio'

/** A stored found file, checked; null if it is not one. */
function sanitizeFile(raw: Record<string, unknown>): CollectorEntry | null {
  const file = typeof raw.file === 'object' && raw.file !== null ? (raw.file as Record<string, unknown>) : null
  if (file === null || !isFileAddress(raw.link) || !isAllowedAddress(file.referer)) return null
  if (typeof file.ext !== 'string' || !FILE_TYPES.has(file.ext) || !isKind(file.kind)) return null
  const size = typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0 ? Math.round(file.size) : null
  const name = typeof raw.title === 'string' ? raw.title : ''
  const stream: { stream?: StreamKind } = file.stream === 'hls' || file.stream === 'dash' ? { stream: file.stream } : {}
  return fileEntry(raw.link, name, typeof raw.picture === 'string' ? raw.picture : null, { referer: file.referer as string, ext: file.ext, kind: file.kind, size, ...stream })
}

/** A stored season place, checked; null if it is not one. */
function sanitizeSeries(value: unknown): SeriesPlace | null {
  if (typeof value !== 'object' || value === null) return null
  const { show, season } = value as Record<string, unknown>
  const clean = ownFolderName(show)
  return clean === null || !isWhole(season, 0) || season > 99 ? null : { show: clean, season }
}

/** One stored entry with its own folder, season and name, if it had them. */
function sanitizeEntry(value: unknown): CollectorEntry | null {
  const entry = sanitizeKind(value)
  if (entry === null) return null
  const raw = value as Record<string, unknown>
  const folder = ownFolderName(raw.folder)
  const series = sanitizeSeries(raw.series)
  const named = raw.named === true && entry.title !== null
  return { ...entry, ...(folder === null ? {} : { folder }), ...(series === null ? {} : { series }), ...(named ? { named: true as const } : {}) }
}

/** Entries "Fix names" looks at: single videos with a title. A playlist's songs keep the playlist's order and names. */
export function canTidy(entry: CollectorEntry): boolean {
  const kind = entry.file === undefined ? kindOf(entry.format) : entry.file.kind
  return kind === 'video' && entry.title !== null && entry.list === undefined && !isPlaylist(entry.link)
}

/** What the page says when some names were not clear; null when all were. */
export function tidyMessage(unclear: number, asked: number): string | null {
  if (asked > 0 && unclear === 0) return null
  if (unclear === asked) return 'No series or film name was recognised. Use the pencil to name them yourself.'
  return `Not clear, so left as they are: ${unclear} of ${asked} names. Use the pencil to name them yourself.`
}

/** One stored entry, checked; null if it is not one. An entry that was being read is read again. */
function sanitizeKind(value: unknown): CollectorEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (raw.file !== undefined) return sanitizeFile(raw)
  const link = storedLink(raw.link)
  if (link === null) return null
  const place = isPlaylist(link) ? null : sanitizePlace(raw.list)
  const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title.slice(0, 300) : null
  const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0 ? Math.round(raw.duration) : null
  const state = raw.state === 'ready' || raw.state === 'problem' ? raw.state : 'reading'
  return {
    link,
    title,
    duration,
    picture: isPicture(raw.picture) ? raw.picture : null,
    format: storedFormat(raw),
    state,
    message: state === 'problem' && typeof raw.message === 'string' ? raw.message.slice(0, 300) : null,
    ...(place === null ? {} : { list: place }),
  }
}

/** The stored collector list, checked: wrong entries and repeated links are dropped. */
export function sanitizeCollector(data: unknown): CollectorEntry[] {
  const raw = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).entries : null
  if (!Array.isArray(raw)) return []
  const entries: CollectorEntry[] = []
  for (const value of raw) {
    const entry = sanitizeEntry(value)
    if (entry !== null && !entries.some((known) => known.link === entry.link)) entries.push(entry)
    if (entries.length >= MAX_ENTRIES) break
  }
  return entries
}

/**
 * A list of links sent by the page, checked: clean video and playlist addresses and addresses of found files, each
 * once. They only name entries; nothing that is not in the collector is ever started from them.
 */
export function sanitizeLinks(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const links: string[] = []
  for (const item of value.slice(0, MAX_ENTRIES)) {
    // A YouTube address must be clean; any other one can only be a found file.
    const file = isFileAddress(item) && videoLink(item) === null && playlistLink(item) === null
    const link = storedLink(item) ?? (file ? item : null)
    if (link !== null && link === item && !links.includes(link)) links.push(link)
  }
  return links
}

/** An action sent by the page, checked; null if it is not one. */
export function sanitizeCollectorAction(value: unknown): CollectorAction | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (raw.type === 'paste') return { type: 'paste' }
  const links = sanitizeLinks(raw.links)
  if (raw.type === 'remove' || raw.type === 'start' || raw.type === 'tidy') return { type: raw.type, links }
  if (raw.type === 'rename' && typeof raw.name === 'string') return { type: 'rename', links: links.slice(0, 1), name: raw.name.slice(0, 300) }
  if (raw.type === 'format' && isFormat(raw.format)) return { type: 'format', links, format: raw.format }
  // The name is made safe when it is set; an empty one takes the folder off.
  if (raw.type === 'folder' && typeof raw.name === 'string') return { type: 'folder', links, name: raw.name.slice(0, 300) }
  return null
}
