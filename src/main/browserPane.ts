import { clipboard, Menu, session,WebContentsView, type BrowserWindow, type Session } from 'electron'
import { activeAfterClose, isAllowedAddress, MAX_CLOSED_TABS, MAX_TABS, neighbourTab, newTabPlace, nextZoom, reopenPlace, resolveTypedAddress, searchAddress, tabAtPlace,type Bounds, type ZoomStep } from './browserModel.ts'
import type { MediaList } from './mediaList.ts'
import { watchMedia } from './mediaWatch.ts'
import { createPageFind } from './pageFind.ts'
import { pageMenuItems } from './pageMenu.ts'
import type { SavedPages } from './savedPages.ts'
import { MAX_PINNED, pageTitle } from './savedPagesModel.ts'
import type { BookmarkAction, BrowserState, BrowserTabAction, FindAction, FindState, SavedPage } from '../shared/types.ts'

export interface BrowserPane {
  /** Shows the shown tab at this place in the window, and opens the first tabs the first time. */
  place(bounds: Bounds): void
  /** Hides the view. A playing video keeps playing; the player bar controls it. */
  hide(): void
  back(): void
  forward(): void
  /** `fresh` loads everything from the site again instead of from the memory. */
  reload(fresh?: boolean): void
  /** Opens a typed address (or searches YouTube for typed words) in the shown tab. False when the text cannot be opened. */
  go(text: string): boolean
  /** Opens, shows, closes, pins or unpins a tab. Closing the last one opens a fresh start page; a pinned tab stays. */
  tab(action: BrowserTabAction): void
  /** Closes the shown tab; a pinned one stays. */
  closeShown(): void
  /** Brings back the tab closed last, with its earlier pages, where it was. */
  reopen(): void
  /** Forgets the closed tabs. */
  forgetClosed(): void
  /** Shows the next or the previous tab. */
  step(step: 1 | -1): void
  /** Shows the tab at this place, counted from 1; 9 is the last one. */
  showPlace(place: number): void
  /** Adds or removes a bookmark. */
  bookmark(action: BookmarkAction): void
  /** Bookmarks the shown page; one that is a bookmark already stays. */
  saveBookmark(): void
  /** Opens the search in the shown page. */
  openFind(): void
  /** Goes to the next or the previous match. False when no search is open. */
  stepFind(forward: boolean): boolean
  /** What the find bar asks for. */
  find(action: FindAction): void
  /** Shows the page larger, smaller or in its normal size. Chromium keeps the size per site, also over a restart. */
  zoom(step: ZoomStep): void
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
  /** The search in the page changed; null when it ended. */
  onFind(state: FindState | null): void
  /** The person clicked into a web page. */
  onPageClick(): void
  /** "Collect link" of the right-click menu. */
  onCollect(link: string): void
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
  /** Silenced by the speaker on the tab. The player bar leaves such a tab alone, and it may play on beside everything. */
  muted: boolean
}

/** A closed tab: its pages, the one it showed, and its place among the tabs. */
interface ClosedTab {
  entries: Electron.NavigationEntry[]
  index: number
  at: number
}

/** The browser's own session (the name is from the first version, which only showed YouTube). */
export const BROWSER_PARTITION = 'persist:youtube'

// Muted previews do not count: only a video or sound that can be heard takes over the player bar.
const IS_HEARD = "[...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.muted && m.volume > 0)"
const PAUSE_ALL = "document.querySelectorAll('video, audio').forEach((m) => m.pause())"
const LEAVE_FULL_SCREEN = 'document.fullscreenElement === null ? undefined : document.exitFullscreen()'

/** The views live in their own session: no cookies or storage are shared with the app, and the only permission granted is full screen (a video's own button). */
function lockSession(ses: Session): void {
  ses.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'fullscreen'))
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
  /** Set while the web page should get the keyboard as soon as it shows again. */
  let focusWhenShown = false
  let closed: ClosedTab[] = []
  /** The tab whose page fills the screen by itself (a video's own button), or 0. */
  let pageFull = 0

  const find = (id: number): Tab | undefined => tabs.find((tab) => tab.id === id && !tab.view.webContents.isDestroyed())
  const shown = (): Tab | undefined => find(active)
  const pageFind = createPageFind((state) => { if (!window.isDestroyed()) options.onFind(state) })
  const zoomOf = (contents: Electron.WebContents): number => Math.round(contents.getZoomFactor() * 100)

  function state(): BrowserState {
    const tab = shown()
    const list = tabs.map((t) => ({ id: t.id, title: t.title, pinned: t.pinned !== null, sound: soundOf(t) }))
    const shared = { tabs: list, activeTab: active, bookmarks: options.pages.bookmarks() }
    if (tab === undefined) return { url: '', canGoBack: false, canGoForward: false, loading: false, zoom: 100, ...shared }
    const history = tab.view.webContents.navigationHistory
    return { url: tab.view.webContents.getURL(), canGoBack: history.canGoBack(), canGoForward: history.canGoForward(), loading: tab.loading, zoom: zoomOf(tab.view.webContents), ...shared }
  }

  /** What the tab's speaker shows; null when there is none. */
  function soundOf(tab: Tab): 'playing' | 'muted' | null {
    if (tab.muted) return 'muted'
    return !tab.view.webContents.isDestroyed() && tab.view.webContents.isCurrentlyAudible() ? 'playing' : null
  }

  function toggleMute(id: number): void {
    const tab = find(id)
    if (tab === undefined) return
    tab.muted = !tab.muted
    tab.view.webContents.setAudioMuted(tab.muted)
    if (tab.muted && heard === id) heard = 0
    // A video that can be heard again takes over, so two never sound together.
    if (!tab.muted && tab.pending === null) {
      takeOver(tab).catch((error: unknown) => console.error('Could not hand the player bar to a tab', error))
    }
    publish()
  }

  function publish(): void {
    if (!window.isDestroyed()) options.onState(state())
  }

  /** Where the shown page goes: into its box, or over the whole window in full screen (F11). */
  function shownBounds(): Bounds | null {
    if (!window.isFullScreen()) return bounds
    const [width, height] = window.getContentSize()
    return { x: 0, y: 0, width, height }
  }

  function showActive(): void {
    if (window.isDestroyed()) return
    pageFind.follow(shown()?.view.webContents ?? null)
    const place = shownBounds()
    for (const tab of tabs) {
      const on = visible && tab.id === active
      if (on && place !== null) tab.view.setBounds(place)
      tab.view.setVisible(on)
    }
    // Another tab or another page of the app is shown now: the page that filled the screen does not any more.
    if (pageFull !== 0 && !(visible && pageFull === active)) window.setFullScreen(false)
  }

  /** The window is no longer full (Escape, F11, another tab), so the page must not think it still is. */
  function leftFullScreen(): void {
    const tab = find(pageFull)
    pageFull = 0
    showActive()
    tab?.view.webContents.executeJavaScript(LEAVE_FULL_SCREEN).catch((error: unknown) => console.error('Could not end the full screen of a page', error))
  }

  /** Gives the shown page the keyboard, but never takes it from another program. */
  function focusPage(): void {
    focusWhenShown = !visible
    if (visible && window.isFocused()) shown()?.view.webContents.focus()
  }

  async function takeOver(tab: Tab): Promise<void> {
    if (tab.muted || !(await tab.view.webContents.executeJavaScript(IS_HEARD))) return
    // Muted while the page was asked: it must not take the bar.
    if (tab.muted) return
    heard = tab.id
    // Two tabs never sound together, like music and video.
    for (const other of tabs) {
      // A tab that never loaded has nothing to pause, and asking it would wait for ever.
      if (other.id !== tab.id && !other.muted && other.pending === null && !other.view.webContents.isDestroyed()) await other.view.webContents.executeJavaScript(PAUSE_ALL)
    }
  }

  function zoom(contents: Electron.WebContents, step: ZoomStep): void {
    contents.setZoomFactor(nextZoom(zoomOf(contents), step) / 100)
    publish()
  }

  function showPageMenu(tab: Tab, params: Electron.ContextMenuParams): void {
    const contents = tab.view.webContents
    const history = contents.navigationHistory
    const items = pageMenuItems(params, {
      canOpenTab: tabs.length < MAX_TABS,
      canGoBack: history.canGoBack(),
      canGoForward: history.canGoForward(),
      // In the background, as in every browser: the page at hand stays.
      openTab: (url) => openTab(url, false, tab.id),
      collect: options.onCollect,
      copyText: (text) => { clipboard.writeText(text).catch((error: unknown) => console.error('Could not copy from the page', error)) },
      search: (words) => openTab(searchAddress(words), true, tab.id),
      edit: (command) => contents[command](),
      back: () => history.goBack(),
      forward: () => history.goForward(),
      reload: () => contents.reload(),
    })
    Menu.buildFromTemplate(items).popup({ window })
  }

  function wire(tab: Tab): void {
    const contents = tab.view.webContents
    pageFind.watch(contents)
    // Ctrl and the mouse wheel: Electron only reports it.
    contents.on('zoom-changed', (_event, direction) => zoom(contents, direction === 'in' ? 'zoom-in' : 'zoom-out'))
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
      options.media.visited(tab.id)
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
    contents.on('context-menu', (_event, params) => showPageMenu(tab, params))
    contents.on('enter-html-full-screen',() => { pageFull = tab.id })
    contents.on('leave-html-full-screen', () => { if (pageFull === tab.id) pageFull = 0 })
    contents.on('audio-state-changed', () => publish())
    contents.on('media-started-playing', () => {
      takeOver(tab).catch((error: unknown) => console.error('Could not hand the player bar to a tab', error))
    })
  }

  function load(contents: Electron.WebContents, url: string): void {
    contents.loadURL(url).catch((error: unknown) => console.error('Could not open a page in the browser', error))
  }

  const tabPlaces = () => tabs.map((t) => ({ id: t.id, opener: t.opener, pinned: t.pinned !== null }))

  /** A new view in the tab list (at the end, beside the tab that opened it, or at `at`); it loads nothing yet. */
  function createTab(title: string, pinned: SavedPage | null, opener: number | null = null, at = newTabPlace(tabPlaces(), opener)): Tab {
    if (!locked) {
      lockSession(session.fromPartition(BROWSER_PARTITION))
      locked = true
    }
    const view = new WebContentsView({
      // A page that loads must not take the keyboard from the address bar or a search box; focusPage hands it over.
      webPreferences: { partition: BROWSER_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, focusOnNavigation: false },
    })
    const tab: Tab = { id: nextId++, view, title, loading: false, pinned, pending: pinned?.url ?? null, opener, muted: false }
    tabs.splice(at, 0, tab)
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
    if (show) focusPage()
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
    focusPage()
    publish()
  }

  /** Notes a tab that is about to close, so it can come back. */
  function rememberClosed(tab: Tab): void {
    const history = tab.view.webContents.navigationHistory
    const url = addressOf(tab)
    if (!isAllowedAddress(url)) return
    const entries = history.getAllEntries()
    const known = entries.length > 0
    closed.push({ entries: known ? entries : [{ url, title: tab.title }], index: known ? history.getActiveIndex() : 0, at: tabs.indexOf(tab) })
    closed = closed.slice(-MAX_CLOSED_TABS)
  }

  function reopen(): void {
    if (tabs.length >= MAX_TABS || window.isDestroyed()) return
    const last = closed.pop()
    if (last === undefined) return
    const tab = createTab(last.entries[last.index]?.title || 'New tab', null, null, reopenPlace(tabPlaces(), last.at))
    active = tab.id
    showActive()
    tab.view.webContents.navigationHistory.restore({ entries: last.entries, index: last.index })
      .catch((error: unknown) => console.error('Could not bring back a closed tab', error))
    focusPage()
    publish()
  }

  function closeTab(id: number): void {
    const tab = find(id)
    if (tab === undefined || tab.pinned !== null) return
    const next = activeAfterClose(tabs.map((t) => t.id), id, active)
    rememberClosed(tab)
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

  function runFindAction(action: FindAction): void {
    if (action.type === 'text') pageFind.look(action.text)
    else if (action.type === 'close') {
      pageFind.end()
      focusPage()
    } else pageFind.step(action.type === 'next')
  }

  function runTabAction(action: BrowserTabAction): void {
    if (action.type === 'new') openTab(options.home(), true)
    else if (action.type === 'select') selectTab(action.id)
    else if (action.type === 'close') closeTab(action.id)
    else if (action.type === 'menu') showTabMenu(action.id)
    else if (action.type === 'mute') toggleMute(action.id)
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
    else if (action.type === 'move') options.pages.move(action.url, action.to)
    else if (contents !== undefined) options.pages.toggle(contents.getURL(), contents.getTitle())
    publish()
  }

  window.on('enter-full-screen', showActive)
  window.on('leave-full-screen', leftFullScreen)
  window.on('resize', () => { if (window.isFullScreen()) showActive() })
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
      if (focusWhenShown) focusPage()
      publish()
    },
    hide() {
      // A video keeps playing: the player bar controls it from every page.
      visible = false
      focusWhenShown = false
      pageFind.end()
      showActive()
    },
    back() {
      const history = shown()?.view.webContents.navigationHistory
      if (history?.canGoBack()) history.goBack()
      focusPage()
    },
    forward() {
      const history = shown()?.view.webContents.navigationHistory
      if (history?.canGoForward()) history.goForward()
      focusPage()
    },
    reload(fresh = false) {
      const contents = shown()?.view.webContents
      if (fresh) contents?.reloadIgnoringCache()
      else contents?.reload()
      focusPage()
    },
    go(text) {
      const address = resolveTypedAddress(text)
      const tab = shown()
      if (address === null || tab === undefined) return false
      load(tab.view.webContents, address)
      focusPage()
      return true
    },
    tab: runTabAction,
    closeShown: () => closeTab(active),
    reopen,
    forgetClosed() {
      closed = []
    },
    step: (step) => selectTab(neighbourTab(tabs.map((tab) => tab.id), active, step)),
    showPlace(place) {
      const id = tabAtPlace(tabs.map((tab) => tab.id), place)
      if (id !== null) selectTab(id)
    },
    bookmark: runBookmarkAction,
    saveBookmark() {
      const url = shown()?.view.webContents.getURL()
      if (url !== undefined && !options.pages.bookmarks().some((page) => page.url === url)) runBookmarkAction({ type: 'toggle' })
    },
    openFind() {
      const contents = shown()?.view.webContents
      if (contents !== undefined) pageFind.open(contents)
    },
    stepFind: pageFind.step,
    find: runFindAction,
    zoom(step) {
      const contents = shown()?.view.webContents
      if (visible && contents !== undefined) zoom(contents, step)
    },
    state,
    isVisible: () => visible && shown() !== undefined,
    contents() {
      const tab = find(heard) ?? shown()
      return tab === undefined || tab.muted ? null : tab.view.webContents
    },
  }
}
