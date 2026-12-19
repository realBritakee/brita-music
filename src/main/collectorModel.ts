// Rules of the link collector. Plain functions, so they can be tested without Electron or the helper.
import type { CollectorAction, CollectorEntry, DownloadKind } from '../shared/types.ts'
import { lastError, SONG_MESSAGES, videoLink } from './songDownloadModel.ts'

/** The most entries the collector keeps; links beyond that are not added. */
export const MAX_ENTRIES = 500

/** Addresses of YouTube in a text, with or without "https://" in front. */
const YOUTUBE_IN_TEXT = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\/[^\s<>"'`]+/gi

/** Every single YouTube video named in a text (one link, a list, a whole copied page), clean, each once, in order. */
export function linksIn(text: unknown): string[] {
  if (typeof text !== 'string') return []
  const found: string[] = []
  for (const match of text.slice(0, 200000).matchAll(YOUTUBE_IN_TEXT)) {
    const raw = /^https?:\/\//i.test(match[0]) ? match[0] : `https://${match[0]}`
    const link = videoLink(raw)
    if (link !== null && !found.includes(link)) found.push(link)
  }
  return found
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

export const COLLECTOR_MESSAGES = {
  noInfo: 'Title and length could not be read. It can still be started.',
  noHelper: 'Get the downloader first; then title and length are read.',
  noLinks: 'The clipboard holds no YouTube video links. Copy one or more links and try again.',
  notAVideo: 'Open a single YouTube video first. Search pages, playlists and other sites cannot be collected yet.',
  full: `The link collector holds ${MAX_ENTRIES} links at most. Start or remove some first.`,
} as const

/** Plain words for a failed reading of title and length. */
export function infoProblem(stderr: string): string {
  const error = lastError(stderr) ?? stderr
  if (/sign in|confirm your age|not a bot|log in|login required/i.test(error)) return SONG_MESSAGES.ageOrLogin
  if (/private video|unavailable|has been removed|available in your country|blocked it|copyright|terminated/i.test(error)) return SONG_MESSAGES.unavailable
  return COLLECTOR_MESSAGES.noInfo
}

export function newEntry(link: string, title: string | null, kind: DownloadKind = 'audio'): CollectorEntry {
  return { link, title, duration: null, picture: null, kind, state: 'reading', message: null }
}

const isPicture = (value: unknown): value is string => typeof value === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length < 300000

/** One stored entry, checked; null if it is not one. An entry that was being read is read again. */
function sanitizeEntry(value: unknown): CollectorEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const link = videoLink(raw.link)
  if (link === null) return null
  const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title.slice(0, 300) : null
  const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0 ? Math.round(raw.duration) : null
  const state = raw.state === 'ready' || raw.state === 'problem' ? raw.state : 'reading'
  return {
    link,
    title,
    duration,
    picture: isPicture(raw.picture) ? raw.picture : null,
    kind: raw.kind === 'video' ? 'video' : 'audio',
    state,
    message: state === 'problem' && typeof raw.message === 'string' ? raw.message.slice(0, 300) : null,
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

/** A list of links sent by the page, checked: only clean video addresses, each once. */
export function sanitizeLinks(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const links: string[] = []
  for (const item of value.slice(0, MAX_ENTRIES)) {
    const link = videoLink(item)
    if (link !== null && link === item && !links.includes(link)) links.push(link)
  }
  return links
}

/** An action sent by the page, checked; null if it is not one. */
export function sanitizeCollectorAction(value: unknown): CollectorAction | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (raw.type === 'page' || raw.type === 'paste') return { type: raw.type }
  const links = sanitizeLinks(raw.links)
  if (raw.type === 'remove' || raw.type === 'start') return { type: raw.type, links }
  if (raw.type === 'kind' && (raw.kind === 'audio' || raw.kind === 'video')) return { type: 'kind', links, kind: raw.kind }
  return null
}
