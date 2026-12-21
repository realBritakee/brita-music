// Holds the bookmarks, pinned tabs and history of the Browser page and keeps them in the app's data folder.
import type { SavedPage, Visit } from '../shared/types.ts'
import { loadBrowserPages, loadVisits, saveBrowserPages, saveVisits } from './persist.ts'
import { addVisit, moveBookmark, removeBookmark,renameBookmark, retitleVisit, toggleBookmark } from './savedPagesModel.ts'

export interface SavedPages {
  bookmarks(): SavedPage[]
  /** Adds or removes the bookmark of this page. */
  toggle(url: string, title: string): void
  remove(url: string): void
  /** Gives the bookmark of this address a new name. */
  rename(url: string, title: string): void
  /** Takes the bookmark of this address to another place, counted from 0. */
  move(url: string, to: number): void
  /** The pinned tabs, left to right, as they were saved last. */
  pinned(): SavedPage[]
  setPinned(list: SavedPage[]): void
  /** Newest first. */
  history(): Visit[]
  visit(url: string, title: string): void
  retitle(url: string, title: string): void
  clearHistory(): void
  /** Resolves when everything changed so far is written. */
  saved(): Promise<void>
}

/** Writes one file at a time; changes made while a write waits go out together with it. */
function writer(write: () => Promise<void>, what: string): { soon(): void; done(): Promise<void> } {
  let chain = Promise.resolve()
  let waiting = false
  return {
    soon() {
      if (waiting) return
      waiting = true
      chain = chain
        .then(() => {
          waiting = false
          return write()
        })
        .catch((error: unknown) => console.error(`Could not save ${what}`, error))
    },
    done: () => chain,
  }
}

export async function openSavedPages(pagesFile: string, visitsFile: string, now: () => number = Date.now): Promise<SavedPages> {
  let { bookmarks, pinned } = await loadBrowserPages(pagesFile)
  let visits = await loadVisits(visitsFile)
  const pages = writer(() => saveBrowserPages(pagesFile, { bookmarks, pinned }), 'the bookmarks')
  const history = writer(() => saveVisits(visitsFile, visits), 'the browser history')

  function setBookmarks(next: SavedPage[]): void {
    if (next === bookmarks) return
    bookmarks = next
    pages.soon()
  }

  function setVisits(next: Visit[]): void {
    if (next === visits) return
    visits = next
    history.soon()
  }

  return {
    bookmarks: () => bookmarks,
    toggle: (url, title) => setBookmarks(toggleBookmark(bookmarks, url, title)),
    remove: (url) => setBookmarks(removeBookmark(bookmarks, url)),
    rename: (url, title) => setBookmarks(renameBookmark(bookmarks, url, title)),
    move: (url, to) => setBookmarks(moveBookmark(bookmarks, url, to)),
    pinned: () => pinned,
    setPinned(list) {
      pinned = list
      pages.soon()
    },
    history: () => visits,
    visit: (url, title) => setVisits(addVisit(visits, url, title, now())),
    retitle: (url, title) => setVisits(retitleVisit(visits, url, title)),
    clearHistory: () => setVisits([]),
    saved: async () => {
      await Promise.all([pages.done(), history.done()])
    },
  }
}
