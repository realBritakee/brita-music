// Bookmarks, pinned tabs and the history of the Browser page. Plain functions, so they can be tested without Electron.
import { isAllowedAddress } from '../shared/address.ts'
import type { BookmarkAction, SavedPage, Visit } from '../shared/types.ts'
import { MAX_TABS } from './browserModel.ts'

export const MAX_BOOKMARKS = 100
/** One place always stays free, so a new tab can still be opened. */
export const MAX_PINNED = MAX_TABS - 1
export const MAX_VISITS = 500

const MAX_TITLE = 200
const MAX_ADDRESS = 2000

function usableAddress(url: unknown): url is string {
  return typeof url === 'string' && url.length <= MAX_ADDRESS && isAllowedAddress(url)
}

/** The title a page is saved under: its own, else the host name. */
export function pageTitle(title: unknown, url: string): string {
  const text = typeof title === 'string' ? title.trim().slice(0, MAX_TITLE) : ''
  return text === '' ? new URL(url).hostname : text
}

/** Turns whatever was stored into a list of pages: web addresses only, each once, at most `max`. */
export function sanitizePages(data: unknown, max: number): SavedPage[] {
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  const pages: SavedPage[] = []
  for (const item of data) {
    if (pages.length >= max || typeof item !== 'object' || item === null) continue
    const { url, title } = item as Record<string, unknown>
    if (!usableAddress(url) || seen.has(url)) continue
    seen.add(url)
    pages.push({ url, title: pageTitle(title, url) })
  }
  return pages
}

export function sanitizeVisits(data: unknown): Visit[] {
  if (!Array.isArray(data)) return []
  const visits: Visit[] = []
  for (const item of data) {
    if (visits.length >= MAX_VISITS || typeof item !== 'object' || item === null) continue
    const { url, title, at } = item as Record<string, unknown>
    if (!usableAddress(url) || typeof at !== 'number' || !Number.isFinite(at)) continue
    visits.push({ url, title: pageTitle(title, url), at })
  }
  return visits
}

/** The star: removes the page if it is a bookmark, else adds it at the end. A full list stays as it is. */
export function toggleBookmark(list: SavedPage[], url: string, title: string): SavedPage[] {
  if (list.some((page) => page.url === url)) return removeBookmark(list, url)
  if (!usableAddress(url) || list.length >= MAX_BOOKMARKS) return list
  return [...list, { url, title: pageTitle(title, url) }]
}

export function removeBookmark(list: SavedPage[], url: string): SavedPage[] {
  return list.filter((page) => page.url !== url)
}

/** Gives a bookmark the person's own name; the address stays. An empty name, or no change, returns the same list. */
export function renameBookmark(list: SavedPage[], url: string, name: string): SavedPage[] {
  const title = name.trim().slice(0, MAX_TITLE)
  const at = list.findIndex((page) => page.url === url)
  if (at === -1 || title === '' || list[at].title === title) return list
  return list.map((page, index) => (index === at ? { ...page, title } : page))
}

/** Takes a bookmark to another place; the others close the gap. No change returns the same list. */
export function moveBookmark(list: SavedPage[], url: string, to: number): SavedPage[] {
  const from = list.findIndex((page) => page.url === url)
  if (from === -1 || from === to || !Number.isInteger(to) || to < 0 || to >= list.length) return list
  const next = list.filter((_, index) => index !== from)
  next.splice(to, 0, list[from])
  return next
}

/** Puts the page at the top of the history; each address is listed once. */
export function addVisit(list: Visit[], url: string, title: string, at: number): Visit[] {
  if (!usableAddress(url)) return list
  const rest = list.filter((visit) => visit.url !== url)
  return [{ url, title: pageTitle(title, url), at }, ...rest].slice(0, MAX_VISITS)
}

/** A page told its title after it was listed. Returns the same list when nothing changes. */
export function retitleVisit(list: Visit[], url: string, title: string): Visit[] {
  const at = list.findIndex((visit) => visit.url === url)
  if (at === -1 || title.trim() === '') return list
  const next = pageTitle(title, url)
  if (list[at].title === next) return list
  return list.map((visit, index) => (index === at ? { ...visit, title: next } : visit))
}

/** Reads a bookmark request from the screen's message; null when it is not usable. */
export function sanitizeBookmarkAction(value: unknown): BookmarkAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, url, title, to } = value as Record<string, unknown>
  if (type === 'toggle') return { type }
  if (typeof url !== 'string') return null
  if (type === 'remove' || type === 'menu') return { type, url }
  if (type === 'rename' && typeof title === 'string') return { type, url, title }
  if (type === 'move' && typeof to === 'number' && Number.isInteger(to)) return { type, url, to }
  return null
}
