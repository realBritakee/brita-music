// Which answers of a web page are video or audio files worth listing, and what they are called. Plain functions.
import { isAllowedAddress } from '../shared/address.ts'
import type { MediaKind } from '../shared/types.ts'

/** Smaller files are previews, clicks and ads. A file whose size is unknown is listed. */
export const MIN_MEDIA_BYTES = 500 * 1024

const MAX_NAME = 150

export interface MediaAnswer {
  url: string
  statusCode: number
  headers: Record<string, string[] | string> | undefined
}

export interface FoundMedia {
  url: string
  kind: MediaKind
  /** Without the dot. */
  ext: string
  size: number | null
  /** The file name the server suggests, without extension, or null. */
  serverName: string | null
}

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

/**
 * The media file this answer delivers, or null. Streams made of pieces (HLS, DASH) are left out, and so is
 * YouTube's own video server, which only ever sends pieces.
 */
export function mediaFrom(answer: MediaAnswer): FoundMedia | null {
  if (!isAllowedAddress(answer.url) || (answer.statusCode !== 200 && answer.statusCode !== 206)) return null
  const url = new URL(answer.url)
  if (url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com')) return null

  const type = header(answer.headers, 'content-type').split(';')[0].trim().toLowerCase()
  const ext = extensionOf(url.pathname)
  const known = TYPES[type] ?? (UNTYPED.includes(type) && ext in EXTENSIONS ? [EXTENSIONS[ext], ext] : undefined)
  if (known === undefined) return null
  const size = sizeOf(answer)
  if (size !== null && size < MIN_MEDIA_BYTES) return null
  url.hash = ''
  return { url: url.href, kind: known[0], ext: known[1], size, serverName: serverName(answer.headers) }
}

/** Two answers with the same key are the same file, even when the address carries a new access token. */
export function mediaKey(found: Pick<FoundMedia, 'url' | 'size'>): string {
  if (found.size === null) return found.url
  const url = new URL(found.url)
  return `${url.origin}${url.pathname} ${found.size}`
}
