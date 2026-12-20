// Which answers of a web page are video or audio files worth listing, and what they are called. Plain functions.
import { isAllowedAddress } from '../shared/address.ts'
import type { MediaKind, StreamKind } from '../shared/types.ts'

/** Smaller files are previews, clicks and ads. A file whose size is unknown is listed. */
export const MIN_MEDIA_BYTES = 500 * 1024

const MAX_NAME = 150

export interface MediaAnswer {
  url: string
  statusCode: number
  headers: Record<string, string[] | string> | undefined
  /** What asked for it, as Chromium's debugger names it (`Media`, `XHR`, `Fetch`, `Document`...); unknown when missing. */
  resourceType?: string
}

export interface FoundMedia {
  url: string
  kind: MediaKind
  /** Without the dot. */
  ext: string
  size: number | null
  /** The file name the server suggests, without extension, or null. */
  serverName: string | null
  /** Set for the list of a stream in pieces. */
  stream?: StreamKind
}

/** The lists of streams in pieces, by type. Many servers send them as plain text or XML; their ending names them then. */
const STREAM_TYPES = new Map<string, StreamKind>([
  ['application/vnd.apple.mpegurl', 'hls'],
  ['application/x-mpegurl', 'hls'],
  ['audio/mpegurl', 'hls'],
  ['audio/x-mpegurl', 'hls'],
  ['application/dash+xml', 'dash'],
])
const STREAM_ENDINGS = new Map<string, StreamKind>([['m3u8', 'hls'], ['mpd', 'dash']])

/**
 * A player that plays a stream in pieces fetches each piece with a script (`XHR` or `Fetch`), and the pieces often
 * look like whole MP4 files of 1-3 MB (seen on Wikimedia Commons 2026-12-19). A file played as it is comes as `Media`.
 */
const PIECE_LOADERS = new Set(['XHR', 'Fetch'])

const TYPES: Record<string, [MediaKind, string]> = {
  'video/mp4': ['video', 'mp4'],
  'video/webm': ['video', 'webm'],
  'audio/mpeg': ['audio', 'mp3'],
  'audio/mp3': ['audio', 'mp3'],
  'audio/mp4': ['audio', 'm4a'],
  'audio/x-m4a': ['audio', 'm4a'],
  'audio/webm': ['audio', 'webm'],
}

const EXTENSIONS: Record<string, MediaKind> = { mp4: 'video', webm: 'video', mp3: 'audio', m4a: 'audio' }

/** Servers that give no real type for a file they only want saved. */
const UNTYPED = ['', 'application/octet-stream', 'binary/octet-stream', 'application/force-download']

function header(headers: MediaAnswer['headers'], name: string): string {
  for (const [key, value] of Object.entries(headers ?? {})) {
    // A repeated header comes as a list, or from the debugger as one text with a line each. The first counts.
    if (key.toLowerCase() === name) return Array.isArray(value) ? value[0] ?? '' : value.split('\n')[0]
  }
  return ''
}

function extensionOf(pathname: string): string {
  return /\.([a-z0-9]{2,4})$/i.exec(pathname)?.[1].toLowerCase() ?? ''
}

/** The whole file's size: a part answer names it after the slash, else the length of the answer is it. */
function sizeOf(answer: MediaAnswer): number | null {
  const whole = /\/(\d+)\s*$/.exec(header(answer.headers, 'content-range'))?.[1]
  const text = answer.statusCode === 206 ? whole : header(answer.headers, 'content-length')
  const size = Number(text)
  return text !== undefined && text !== '' && Number.isFinite(size) ? size : null
}

/** A Windows file name without extension made from any text; '' when nothing usable is left. */
export function safeFileName(text: string): string {
  const cleaned = text.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? `${cleaned} file` : cleaned
}

function serverName(headers: MediaAnswer['headers']): string | null {
  const disposition = header(headers, 'content-disposition')
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1]
  let name = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1]
  if (encoded !== undefined) {
    try {
      name = decodeURIComponent(encoded)
    } catch {
      // A wrongly encoded name: the plain one, or none, is used.
    }
  }
  const safe = safeFileName((name ?? '').replace(/\.[a-z0-9]{2,4}$/i, ''))
  return safe === '' ? null : safe
}

/** The kind of stream list this answer is, or null. A web page is never one, whatever its address ends with. */
function streamOf(type: string, ext: string): StreamKind | null {
  const byType = STREAM_TYPES.get(type)
  if (byType !== undefined) return byType
  if (type.startsWith('text/html')) return null
  return STREAM_ENDINGS.get(ext) ?? null
}

/**
 * The media file this answer delivers, or null. A stream in pieces (HLS, DASH) is found by its list, saved later as
 * one MP4; its pieces are left out, and so is YouTube's own video server, which only ever sends pieces.
 */
export function mediaFrom(answer: MediaAnswer): FoundMedia | null {
  if (!isAllowedAddress(answer.url) || (answer.statusCode !== 200 && answer.statusCode !== 206)) return null
  const url = new URL(answer.url)
  if (url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com')) return null

  const type = header(answer.headers, 'content-type').split(';')[0].trim().toLowerCase()
  const ext = extensionOf(url.pathname)
  url.hash = ''
  const stream = streamOf(type, ext)
  if (stream !== null) return { url: url.href, kind: 'video', ext: 'mp4', size: null, serverName: null, stream }
  if (answer.resourceType !== undefined && PIECE_LOADERS.has(answer.resourceType)) return null
  const known = TYPES[type] ?? (UNTYPED.includes(type) && ext in EXTENSIONS ? [EXTENSIONS[ext], ext] : undefined)
  if (known === undefined) return null
  const size = sizeOf(answer)
  if (size !== null && size < MIN_MEDIA_BYTES) return null
  return { url: url.href, kind: known[0], ext: known[1], size, serverName: serverName(answer.headers) }
}

/** The one key system that locks nothing: a page may use it for tests, and its media can still be saved. */
const OPEN_KEY_SYSTEM = 'org.w3.clearkey'

/**
 * True when a page asked for a copy protection key system (Widevine, PlayReady, FairPlay...): its media are
 * encrypted, and a saved file would not play.
 */
export function isProtectedKeySystem(keySystem: string): boolean {
  const name = keySystem.trim().toLowerCase()
  return name !== '' && name !== OPEN_KEY_SYSTEM
}

/** Two answers with the same key are the same file, even when the address carries a new access token. */
export function mediaKey(found: Pick<FoundMedia, 'url' | 'size'>): string {
  if (found.size === null) return found.url
  const url = new URL(found.url)
  return `${url.origin}${url.pathname} ${found.size}`
}
