// Finds words in the shown web page (Ctrl+F). Chromium does the search; this holds the words and the count.
import type { WebContents } from 'electron'
import type { FindState } from '../shared/types.ts'

export interface PageFind {
  /** Opens the search in this page with the words looked for last. */
  open(contents: WebContents): void
  /** Looks for other words. */
  look(text: string): void
  /** Goes to the next or the previous match. False when no search is open. */
  step(forward: boolean): boolean
  end(): void
  /** Ends the search when another page is shown than the one it is in. */
  follow(shown: WebContents | null): void
  /** Hears the results of this page and ends the search when it goes to another address. */
  watch(contents: WebContents): void
}

export function createPageFind(report: (state: FindState | null) => void): PageFind {
  let page: WebContents | null = null
  let state: FindState = { text: '', matches: 0, current: 0 }
  /** The number of the newest search; answers to older ones come late and are left out. */
  let request = 0

  function look(text: string): void {
    if (page === null || page.isDestroyed()) return
    state = { text, matches: 0, current: 0 }
    if (text === '') page.stopFindInPage('clearSelection')
    else request = page.findInPage(text, { findNext: true })
    report(state)
  }

  function end(): void {
    const left = page
    if (left === null) return
    page = null
    if (!left.isDestroyed()) left.stopFindInPage('keepSelection')
    report(null)
  }

  return {
    open(contents) {
      if (page === contents) return
      end()
      page = contents
      look(state.text)
    },
    look,
    step(forward) {
      if (page === null || page.isDestroyed()) return false
      if (state.text !== '') request = page.findInPage(state.text, { findNext: false, forward })
      return true
    },
    end,
    follow(shown) {
      if (page !== null && page !== shown) end()
    },
    watch(contents) {
      contents.on('found-in-page', (_event, result) => {
        if (contents !== page || result.requestId !== request || state.text === '') return
        state = { ...state, matches: result.matches, current: result.activeMatchOrdinal }
        report(state)
      })
      contents.on('did-navigate', () => { if (contents === page) end() })
    },
  }
}
