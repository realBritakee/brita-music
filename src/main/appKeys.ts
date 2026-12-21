// Runs the standard keys (keys.ts) for the main window, the web pages and the download menu, wherever the focus is.
import type { BrowserWindow, WebContents } from 'electron'
import type { BrowserPane } from './browserPane.ts'
import { keyAction, mayRepeat, worksEverywhere, type KeyAction } from './keys.ts'
import type { BrowserCommand } from '../shared/types.ts'

export interface AppKeysHost {
  window: BrowserWindow
  browser(): BrowserPane | null
  /** True while the Browser page is open (also while its history list covers the web page). */
  onBrowserPage(): boolean
  /** Asks the screen for something only it can do. */
  tell(command: BrowserCommand): void
  closeMenu(): void
}

export interface AppKeys {
  /** Takes the standard keys pressed in this page. */
  listen(contents: WebContents): void
}

export function createAppKeys(host: AppKeysHost): AppKeys {
  const { window } = host

  /** The app's own bars are needed: a page over the whole screen would hide them, and the page must not keep the keyboard. */
  function showBars(command: BrowserCommand): void {
    if (window.isFullScreen() && command !== 'downloads') window.setFullScreen(false)
    window.webContents.focus()
    host.tell(command)
  }

  function runInTabs(action: KeyAction, browser: BrowserPane): void {
    if (action.type === 'tab') browser.showPlace(action.place)
    else if (action.type === 'close') browser.closeShown()
    else if (action.type === 'reopen') browser.reopen()
    else if (action.type === 'next-tab') browser.step(1)
    else if (action.type === 'previous-tab') browser.step(-1)
    else if (action.type === 'back') browser.back()
    else if (action.type === 'forward') browser.forward()
    else browser.reload(action.type === 'reload-fresh')
    // The history list goes, so the web page is seen.
    host.tell('page')
  }

  function openFind(browser: BrowserPane): void {
    browser.openFind()
    showBars('find')
  }

  function runOnBrowserPage(action: KeyAction, browser: BrowserPane): void {
    host.closeMenu()
    if (action.type === 'bookmark') browser.saveBookmark()
    else if (action.type === 'zoom-in' || action.type === 'zoom-out' || action.type === 'zoom-reset') browser.zoom(action.type)
    else if (action.type === 'find') openFind(browser)
    else if (action.type === 'find-next' || action.type === 'find-previous') {
      if (!browser.stepFind(action.type === 'find-next')) openFind(browser)
    }
    else if (action.type === 'address' || action.type === 'history' || action.type === 'downloads') showBars(action.type)
    else if (action.type === 'new-tab') {
      const before = browser.state().activeTab
      browser.tab({ type: 'new' })
      // With the most tabs open already none was added, and the shown page keeps its address.
      showBars(browser.state().activeTab === before ? 'address' : 'new-tab')
    } else runInTabs(action, browser)
  }

  function run(action: KeyAction): void {
    if (window.isDestroyed()) return
    if (action.type === 'full-screen') {
      window.setFullScreen(!window.isFullScreen())
      return
    }
    const browser = host.browser()
    if (host.onBrowserPage() && browser !== null) runOnBrowserPage(action, browser)
    else if (action.type === 'close') window.close()
  }

  return {
    listen(contents) {
      contents.on('before-input-event', (event, input) => {
        const action = keyAction(input)
        if (action === null || (!host.onBrowserPage() && !worksEverywhere(action))) return
        event.preventDefault()
        if (input.isAutoRepeat && !mayRepeat(action)) return
        // Later: a page must not be closed while it is still handing out this key.
        setImmediate(() => run(action))
      })
    },
  }
}
