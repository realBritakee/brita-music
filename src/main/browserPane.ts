import { Menu, session, WebContentsView, type BrowserWindow, type Session } from 'electron'
import { activeAfterClose, isAllowedAddress, MAX_TABS, neighbourTab, newTabPlace, resolveTypedAddress, type Bounds } from './browserModel.ts'
import type { MediaList } from './mediaList.ts'
import { watchMedia } from './mediaWatch.ts'
import type { SavedPages } from './savedPages.ts'
import { MAX_PINNED, pageTitle } from './savedPagesModel.ts'
import type { BookmarkAction, BrowserState, BrowserTabAction, SavedPage } from '../shared/types.ts'

export interface BrowserPane {
  /** Shows the shown tab at this place in the window, and opens the first tabs the first time. */
  place(bounds: Bounds): void
  /** Hides the view. A playing video keeps playing; the player bar controls it. */
  hide(): void
  back(): void
  forward(): void
  reload(): void
  /** Opens a typed address (or searches YouTube for typed words) in the shown tab. False when the text cannot be opened. */
  go(text: string): boolean
  /** Opens, shows, closes, pins or unpins a tab. Closing the last one opens a fresh start page; a pinned tab stays. */
  tab(action: BrowserTabAction): void
  /** Adds or removes a bookmark. */
  bookmark(action: BookmarkAction): void
  /** The shown tab's page, the list of tabs and the bookmarks. */
  state(): BrowserState
  isVisible(): boolean
  /** The page the player bar controls: the tab whose video or sound started last, else the shown tab. Null before the first show. */
  contents(): Electron.WebContents | null
}

export interface BrowserPaneOptions {
  /** The address a new tab opens. */
  home(): string
  /** Bookmarks, pinned tabs and history. */
  pages: SavedPages
  /** The video and audio files the pages load. */
  media: MediaList
  /** A new tab, before it loads anything. */
  onTab(contents: Electron.WebContents): void
  onState(state: BrowserState): void
  /** The person clicked into a web page. */
  onPageClick(): void
}

interface Tab {
  id: number
  view: WebContentsView
  title: string
  loading: boolean
  /** The page this tab is pinned to, or null for an ordinary tab. */
  pinned: SavedPage | null
  /** The address still to be loaded: a pinned tab loads its page when it is shown the first time. */
  pending: string | null
  /** The tab whose page opened this one, or null. */
  opener: number | null
}

/** The browser's own session (the name is from the first version, which only showed YouTube). */
export const BROWSER_PARTITION = 'persist:youtube'

// Muted previews do not count: only a video or sound that can be heard takes over the player bar.
const IS_HEARD = "[...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.muted && m.volume > 0)"
const PAUSE_ALL = "document.querySelectorAll('video, audio').forEach((m) => m.pause())"

/** The views live in their own session: no cookies or storage are shared with the app, and no permission is ever granted. */
function lockSession(ses: Session): void {
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  // These pages only browse. Downloads are done by the app itself, never by a page.
  ses.on('will-download', (event) => event.preventDefault())
}

/** Real browser views inside the main window, one per tab. They may open any web page, but nothing else. */
export function createBrowserPane(window: BrowserWindow, options: BrowserPaneOptions): BrowserPane {
  let tabs: Tab[] = []
  let active = 0
  let heard = 0
  let nextId = 1
  let bounds: Bounds | null = null
  let visible = false
  let locked = false

  const find = (id: number): Tab | undefined => tabs.find((tab) => tab.id === id && !tab.view.webContents.isDestroyed())
  const shown = (): Tab | undefined => find(active)

  function state(): BrowserState {
    const tab = shown()
    const list = tabs.map(({ id, title, pinned }) => ({ id, title, pinned: pinned !== null }))
    const shared = { tabs: list, activeTab: active, bookmarks: options.pages.bookmarks() }
    if (tab === undefined) return { url: '', canGoBack: false, canGoForward: false, loading: false, ...shared }
    const history = tab.view.webContents.navigationHistory
    return { url: tab.view.webContents.getURL(), canGoBack: history.canGoBack(), canGoForward: history.canGoForward(), loading: tab.loading, ...shared }
  }

  function publish(): void {
    if (!window.isDestroyed()) options.onState(state())
  }

  function showActive(): void {
    for (const tab of tabs) {
      const on = visible && tab.id === active
      if (on && bounds !== null) tab.view.setBounds(bounds)
      tab.view.setVisible(on)
    }
  }

  async function takeOver(tab: Tab): Promise<void> {
    if (!(await tab.view.webContents.executeJavaScript(IS_HEARD))) return
    heard = tab.id
    // Two tabs never play together, like music and video.
    for (const other of tabs) {
      // A tab that never loaded has nothing to pause, and asking it would wait for ever.
      if (other.id !== tab.id && other.pending === null && !other.view.webContents.isDestroyed()) await other.view.webContents.executeJavaScript(PAUSE_ALL)
    }
  }

  function wire(tab: Tab): void {
    const contents = tab.view.webContents
    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (!isAllowedAddress(url)) return { action: 'deny' }
      // Later, not inside the handler: Electron is still answering the page.
      setImmediate(() => {
        if (tabs.length < MAX_TABS) openTab(url, disposition !== 'background-tab', tab.id)
        else load(contents, url)
      })
      return { action: 'deny' }
    })
    const guard = (event: Electron.Event, url: string): void => {
      if (!isAllowedAddress(url)) event.preventDefault()
    }
    contents.on('will-navigate', (details) => guard(details, details.url))
    contents.on('will-redirect', (details) => guard(details, details.url))
    contents.on('did-start-loading', () => { tab.loading = true; publish() })
    contents.on('did-stop-loading', () => { tab.loading = false; publish() })
    // The title of a new page is not known yet; page-title-updated brings it.
    contents.on('did-navigate', (_event, url) => {
      options.pages.visit(url, '')
      publish()
    })
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) options.pages.visit(url, contents.getTitle())
      publish()
    })
    contents.on('page-title-updated', (_event, title) => {
      tab.title = title
      options.pages.retitle(contents.getURL(), title)
      options.media.retitle(tab.id, contents.getURL(), title)
      publish()
    })
    // A click into the page. Focus alone would not do: a page that only loads takes it too.
    contents.on('input-event', (_event, input) => {
      if (input.type === 'mouseDown') options.onPageClick()
    })
    contents.on('media-started-playing', () => {
      takeOver(tab).catch((error: unknown) => console.error('Could not hand the player bar to a tab', error))
    })
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !input.control || input.alt) return
      const key = input.key.toLowerCase()
      if (key === 't') openTab(options.home(), true)
      else if (key === 'w') closeTab(tab.id)
      else if (key === 'tab') selectTab(neighbourTab(tabs.map((t) => t.id), active, input.shift ? -1 : 1))
      else return
      event.preventDefault()
    })
  }

  function load(contents: Electron.WebContents, url: string): void {
    contents.loadURL(url).catch((error: unknown) => console.error('Could not open a page in the browser', error))
  }

  /** A new view in the tab list (at the end, or beside the tab that opened it); it loads nothing yet. */
  function createTab(title: string, pinned: SavedPage | null, opener: number | null = null): Tab {
    if (!locked) {
      lockSession(session.fromPartition(BROWSER_PARTITION))
      locked = true
    }
    const view = new WebContentsView({
      webPreferences: { partition: BROWSER_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    const tab: Tab = { id: nextId++, view, title, loading: false, pinned, pending: pinned?.url ?? null, opener }
    const places = tabs.map((t) => ({ id: t.id, opener: t.opener, pinned: t.pinned !== null }))
    tabs.splice(newTabPlace(places, opener), 0, tab)
    watchMedia(view.webContents, tab.id, options.media)
    options.onTab(view.webContents)
    wire(tab)
    window.contentView.addChildView(view)
    // A tab opened in the background still needs a real size, or its page lays out as if it had none.
    if (bounds !== null) view.setBounds(bounds)
    return tab
  }

  function openTab(url: string, show: boolean, opener: number | null = null): void {
    if (tabs.length >= MAX_TABS || window.isDestroyed()) return
    const tab = createTab('New tab', null, opener)
    if (show) active = tab.id
    showActive()
    load(tab.view.webContents, url)
    publish()
  }

  /** The first look at the page: the pinned tabs come back, and a start page is shown beside them. */
  function openFirstTabs(): void {
    for (const page of options.pages.pinned()) createTab(page.title, page)
    openTab(options.home(), true)
  }

  function selectTab(id: number): void {
    const tab = find(id)
    if (tab === undefined) return
    active = id
    showActive()
    if (tab.pending !== null) {
      load(tab.view.webContents, tab.pending)
      tab.pending = null
    }
    publish()
  }

  function closeTab(id: number): void {
    const tab = find(id)
    if (tab === undefined || tab.pinned !== null) return
    const next = activeAfterClose(tabs.map((t) => t.id), id, active)
    tabs = tabs.filter((t) => t !== tab)
    window.contentView.removeChildView(tab.view)
    tab.view.webContents.close()
    if (heard === id) heard = 0
    if (next === null) {
      openTab(options.home(), true)
      return
    }
    selectTab(next)
  }

  const addressOf = (tab: Tab): string => tab.pending ?? tab.view.webContents.getURL()
  const pinnedPages = (): SavedPage[] => tabs.flatMap((tab) => (tab.pinned === null ? [] : [tab.pinned]))
  const canPin = (tab: Tab): boolean => tab.pinned === null && pinnedPages().length < MAX_PINNED && isAllowedAddress(addressOf(tab))

  /** Pins to the address at hand, or unpins. The tab moves to the border between pinned and ordinary tabs. */
  function setPinned(id: number, pin: boolean): void {
    const tab = find(id)
    if (tab === undefined || (pin ? !canPin(tab) : tab.pinned === null)) return
    const url = addressOf(tab)
    tab.pinned = pin ? { url, title: pageTitle(tab.title, url) } : null
    const others = tabs.filter((t) => t !== tab)
    others.splice(others.filter((t) => t.pinned !== null).length, 0, tab)
    tabs = others
    options.pages.setPinned(pinnedPages())
    publish()
  }

  function showTabMenu(id: number): void {
    const tab = find(id)
    if (tab === undefined) return
    const pinItem = tab.pinned === null
      ? { label: 'Pin tab', enabled: canPin(tab), click: () => setPinned(id, true) }
      : { label: 'Unpin tab', click: () => setPinned(id, false) }
    Menu.buildFromTemplate([pinItem, { label: 'Close tab', enabled: tab.pinned === null, click: () => closeTab(id) }]).popup({ window })
  }

  function runTabAction(action: BrowserTabAction): void {
    if (action.type === 'new') openTab(options.home(), true)
    else if (action.type === 'select') selectTab(action.id)
    else if (action.type === 'close') closeTab(action.id)
    else if (action.type === 'menu') showTabMenu(action.id)
    else setPinned(action.id, action.type === 'pin')
  }

  /** "Rename" asks the screen to open the bookmark's name field; the new name comes back as a `rename` action. */
  function showBookmarkMenu(url: string): void {
    if (!options.pages.bookmarks().some((page) => page.url === url)) return
    Menu.buildFromTemplate([
      { label: 'Rename', click: () => { if (!window.isDestroyed()) window.webContents.send('browser:bookmark-edit', url) } },
      { label: 'Remove bookmark', click: () => runBookmarkAction({ type: 'remove', url }) },
    ]).popup({ window })
  }

  function runBookmarkAction(action: BookmarkAction): void {
    if (action.type === 'menu') return showBookmarkMenu(action.url)
    const contents = shown()?.view.webContents
    if (action.type === 'remove') options.pages.remove(action.url)
    else if (action.type === 'rename') options.pages.rename(action.url, action.title)
    else if (contents !== undefined) options.pages.toggle(contents.getURL(), contents.getTitle())
    publish()
  }

  window.once('closed', () => {
    for (const tab of tabs) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    }
    tabs = []
  })

  return {
    place(next) {
      bounds = next
      visible = true
      if (tabs.length === 0) openFirstTabs()
      showActive()
      publish()
    },
    hide() {
      // A video keeps playing: the player bar controls it from every page.
      visible = false
      showActive()
    },
    back() {
      const history = shown()?.view.webContents.navigationHistory
      if (history?.canGoBack()) history.goBack()
    },
    forward() {
      const history = shown()?.view.webContents.navigationHistory
      if (history?.canGoForward()) history.goForward()
    },
    reload() {
      shown()?.view.webContents.reload()
    },
    go(text) {
      const address = resolveTypedAddress(text)
      const tab = shown()
      if (address === null || tab === undefined) return false
      load(tab.view.webContents, address)
      return true
    },
    tab: runTabAction,
    bookmark: runBookmarkAction,
    state,
    isVisible: () => visible && shown() !== undefined,
    contents: () => (find(heard) ?? shown())?.view.webContents ?? null,
  }
}
