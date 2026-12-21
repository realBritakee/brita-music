// Rules for the Browser page's view. Plain functions, so they can be tested without Electron.
import { isAllowedAddress, typedWebAddress } from '../shared/address.ts'
import type { BrowserTabAction, FindAction } from '../shared/types.ts'

export { isAllowedAddress }

export const HOME_URL = 'https://www.youtube.com/'

/** A rectangle in window coordinates, in whole pixels. */
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

const MAX_SIZE = 20000

/**
 * What the address bar does with typed text. A web address opens as it is (https is added when missing); anything
 * else is searched on YouTube. Null when the text is empty or points to something that is not a web page.
 */
export function resolveTypedAddress(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const typed = text.trim()
  if (typed === '') return null
  const address = typedWebAddress(typed)
  return address === undefined ? searchAddress(typed) : address
}

/** The page that searches YouTube for these words. */
export function searchAddress(words: string): string {
  return `${HOME_URL}results?search_query=${encodeURIComponent(words)}`
}

/** More tabs than this cost too much memory; further pop-ups open in the tab at hand. Was 12 until Chris needed more (2026-12-19). */
export const MAX_TABS = 30

/** What `newTabPlace` needs to know of a tab. `opener` is the tab a page opened it from, or null. */
export interface TabPlace {
  id: number
  opener: number | null
  pinned: boolean
}

/**
 * Where a tab a page opened goes, as in Chrome: right after the tab it came from, behind the tabs that tab opened
 * before (so episode 1, 2, 3 stay in order), never among the pinned tabs. Without an opener: at the end.
 */
export function newTabPlace(tabs: readonly TabPlace[], opener: number | null): number {
  const at = tabs.findIndex((tab) => tab.id === opener)
  if (at === -1) return tabs.length
  let place = at + 1
  while (place < tabs.length && tabs[place].opener === opener) place++
  return Math.max(place, tabs.filter((tab) => tab.pinned).length)
}

/** So many closed tabs can be brought back (Ctrl+Shift+T), until the app ends. */
export const MAX_CLOSED_TABS = 10

/** Where a closed tab comes back: at its old place, but never among the pinned tabs. */
export function reopenPlace(tabs: readonly TabPlace[], at: number): number {
  return Math.min(Math.max(at, tabs.filter((tab) => tab.pinned).length), tabs.length)
}

/** The tab Ctrl+1 to Ctrl+9 shows, as in Chrome: 9 is the last one, however many there are. */
export function tabAtPlace(ids: readonly number[], place: number): number | null {
  return (place === 9 ? ids.at(-1) : ids[place - 1]) ?? null
}

/** The tab that is shown after `closing` is gone: the one that was shown, else the right neighbour, else the left one. */
export function activeAfterClose(ids: readonly number[], closing: number, active: number): number | null {
  const left = ids.filter((id) => id !== closing)
  if (left.length === 0) return null
  if (closing !== active) return active
  return left[Math.min(ids.indexOf(closing), left.length - 1)] ?? null
}

/** The tab before or after the shown one, going round at the ends. */
export function neighbourTab(ids: readonly number[], active: number, step: 1 | -1): number {
  const at = ids.indexOf(active)
  return ids[(at + step + ids.length) % ids.length] ?? active
}

export type ZoomStep = 'zoom-in' | 'zoom-out' | 'zoom-reset'

/** The sizes of a page in percent, as in Chrome. */
const ZOOM_SIZES: readonly number[] = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]

/** The next size from `percent`; at the ends it stays. */
export function nextZoom(percent: number, step: ZoomStep): number {
  if (step === 'zoom-reset') return 100
  if (step === 'zoom-in') return ZOOM_SIZES.find((size) => size > percent) ?? 500
  return ZOOM_SIZES.findLast((size) => size < percent) ?? 25
}

const MAX_FIND = 500

/** Reads a request of the find bar from the screen's message; null when it is not usable. */
export function sanitizeFindAction(value: unknown): FindAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, text } = value as Record<string, unknown>
  if (type === 'next' || type === 'previous' || type === 'close') return { type }
  if (type === 'text' && typeof text === 'string') return { type, text: text.slice(0, MAX_FIND) }
  return null
}

const TAB_ACTIONS = ['select', 'close', 'pin', 'unpin', 'menu', 'mute'] as const

/** Reads a tab request from the screen's message; null when it is not usable. */
export function sanitizeTabAction(value: unknown): BrowserTabAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, id } = value as Record<string, unknown>
  if (type === 'new') return { type }
  const known = TAB_ACTIONS.find((name) => name === type)
  if (known !== undefined && typeof id === 'number' && Number.isInteger(id)) return { type: known, id }
  return null
}

/** Reads a rectangle from the screen's message; null when it is not usable. */
export function sanitizeBounds(value: unknown): Bounds | null {
  if (typeof value !== 'object' || value === null) return null
  const { x, y, width, height } = value as Record<string, unknown>
  const numbers = [x, y, width, height]
  if (!numbers.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  const [px, py, pw, ph] = (numbers as number[]).map((n) => Math.round(n))
  if (px < 0 || py < 0 || pw <= 0 || ph <= 0 || pw > MAX_SIZE || ph > MAX_SIZE) return null
  return { x: px, y: py, width: pw, height: ph }
}
