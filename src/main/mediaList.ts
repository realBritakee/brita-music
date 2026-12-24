// The media files found in the Browser page, kept by tab until the person clears the list or the app closes.
import type { MediaGroup, MediaItem } from '../shared/types.ts'
import { mediaKey, safeFileName, type FoundMedia } from './mediaModel.ts'

/** A page that loads endless files must not fill the memory. */
const MAX_ENTRIES = 300
/** Protected pages remembered; past this the oldest is forgotten (its tab then lists files again until it asks again). */
const MAX_PROTECTED = 100

export interface MediaPage {
  tabId: number
  url: string
  title: string
}

export interface MediaEntry extends MediaItem {
  tabId: number
  /** The page the file was found on. */
  pageUrl: string
  key: string
  /** The person typed the name, or the server gave it, so a late page title does not replace it. */
  fixedName: boolean
}

/** A file that went into the link collector. `again`: its tab went to a page since, so the file is listed when it loads again. */
interface CollectedEntry extends MediaEntry {
  again: boolean
}

export interface MediaList {
  /** Adds a file, or refreshes the address of one that is listed already. Returns the new entry's id, or null. */
  add(found: FoundMedia, page: MediaPage): number | null
  /** A page told its title after its files were found. */
  retitle(tabId: number, pageUrl: string, title: string): void
  rename(id: number, name: string): void
  /**
   * The page asked for a copy protection key: its files are encrypted. Its listed files are taken out, and it lists
   * nothing more. Kept when the person clears the list, since the page is still protected.
   */
  markProtected(page: Pick<MediaPage, 'tabId' | 'url'>): void
  isProtected(tabId: number, pageUrl: string): boolean
  setThumbnail(id: number, thumbnail: string): void
  /** The picture of the newest file found in this tab that has one, or null. */
  pictureOf(tabId: number): string | null
  get(id: number): MediaEntry | undefined
  all(): MediaEntry[]
  count(): number
  /** Takes files off the list that went into the link collector; the page still playing them does not list them again. */
  collect(ids: number[]): void
  /** A tab went to a page (or loaded it anew): files collected from it before are listed when they load again. */
  visited(tabId: number): void
  clear(): void
  /** The entries grouped by tab, in the order the tabs first delivered something. */
  groups(): MediaGroup[]
}

export function createMediaList(onChange: () => void): MediaList {
  let entries: MediaEntry[] = []
  let collected: CollectedEntry[] = []
  let titles = new Map<number, string>()
  let nextId = 1
  const protectedPages = new Set<string>()
  const pageKey = (tabId: number, pageUrl: string): string => `${tabId} ${pageUrl}`

  /** The wanted name, or with a number behind it when another entry has it already. */
  function freeName(wanted: string, ext: string, except: number): string {
    const taken = new Set([...entries, ...collected].filter((entry) => entry.ext === ext && entry.id !== except).map((entry) => entry.name.toLowerCase()))
    let name = wanted
    for (let number = 2; taken.has(name.toLowerCase()); number++) name = `${wanted} (${number})`
    return name
  }

  const find = (id: number): MediaEntry | undefined => entries.find((entry) => entry.id === id)
  const pageName = (title: string, kind: string): string => safeFileName(title) || kind

  /**
   * A page's stream is listed once: its first list names all qualities (HLS), and the lists of single qualities the
   * player fetches after it are parts of the same video.
   */
  const hasStream = (page: MediaPage): boolean =>
    [...entries, ...collected.filter((entry) => !entry.again)].some((entry) => entry.stream !== undefined && entry.tabId === page.tabId && entry.pageUrl === page.url)

  function add(found: FoundMedia, page: MediaPage): number | null {
    const key = mediaKey(found)
    const listed = entries.find((entry) => entry.key === key)
    if (listed !== undefined) {
      // A newer address carries a newer access token.
      listed.url = found.url
      return null
    }
    if (collected.some((entry) => entry.key === key && entry.tabId === page.tabId && !entry.again)) return null
    if (protectedPages.has(pageKey(page.tabId, page.url))) return null
    if (entries.length >= MAX_ENTRIES || (found.stream !== undefined && hasStream(page))) return null
    collected = collected.filter((entry) => entry.key !== key)
    const id = nextId++
    titles.set(page.tabId, page.title)
    entries.push({
      id,
      key,
      kind: found.kind,
      ext: found.ext,
      url: found.url,
      size: found.size,
      name: freeName(found.serverName ?? pageName(page.title, found.kind), found.ext, id),
      thumbnail: null,
      tabId: page.tabId,
      pageUrl: page.url,
      fixedName: found.serverName !== null,
      ...(found.stream === undefined ? {} : { stream: found.stream }),
    })
    onChange()
    return id
  }

  function markProtected({ tabId, url }: Pick<MediaPage, 'tabId' | 'url'>): void {
    const key = pageKey(tabId, url)
    if (protectedPages.has(key)) return
    if (protectedPages.size >= MAX_PROTECTED) protectedPages.delete(protectedPages.values().next().value as string)
    protectedPages.add(key)
    entries = entries.filter((entry) => entry.tabId !== tabId || entry.pageUrl !== url)
    onChange()
  }

  return {
    add,
    retitle(tabId, pageUrl, title) {
      const mine = entries.filter((entry) => entry.tabId === tabId && entry.pageUrl === pageUrl)
      if (mine.length === 0 || title.trim() === '') return
      titles.set(tabId, title)
      for (const entry of mine) {
        if (!entry.fixedName) entry.name = freeName(pageName(title, entry.kind), entry.ext, entry.id)
      }
      onChange()
    },
    rename(id, name) {
      const entry = find(id)
      const safe = safeFileName(name)
      if (entry === undefined || safe === '') return
      entry.name = freeName(safe, entry.ext, id)
      entry.fixedName = true
      onChange()
    },
    markProtected,
    isProtected: (tabId, pageUrl) => protectedPages.has(pageKey(tabId, pageUrl)),
    setThumbnail(id, thumbnail) {
      const entry = find(id)
      if (entry === undefined) return
      entry.thumbnail = thumbnail
      onChange()
    },
    pictureOf(tabId) {
      return [...collected, ...entries].findLast((entry) => entry.tabId === tabId && entry.thumbnail !== null)?.thumbnail ?? null
    },
    get: find,
    all: () => [...entries],
    count: () => entries.length,
    collect(ids) {
      const taken = entries.filter((entry) => ids.includes(entry.id))
      if (taken.length === 0) return
      entries = entries.filter((entry) => !ids.includes(entry.id))
      collected = [...collected, ...taken.map((entry) => ({ ...entry, again: false }))].slice(-MAX_ENTRIES)
      onChange()
    },
    visited(tabId) {
      for (const entry of collected) if (entry.tabId === tabId) entry.again = true
    },
    clear() {
      entries = []
      titles = new Map()
      onChange()
    },
    groups() {
      const groups = new Map<number, MediaGroup>()
      for (const { id, kind, ext, url, size, name, thumbnail, tabId, stream } of entries) {
        const group = groups.get(tabId) ?? { tabId, title: titles.get(tabId) || 'Tab', items: [] }
        group.items.push({ id, kind, ext, url, size, name, thumbnail, ...(stream === undefined ? {} : { stream }) })
        groups.set(tabId, group)
      }
      return [...groups.values()]
    },
  }
}
