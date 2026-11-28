// The floating download menu: a small view of the app's own, laid over the web page like a drop-down.
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'

const WIDTH = 440
const MAX_HEIGHT = 520
const MARGIN = 8

export interface MediaMenu {
  /** Opens the menu with its right top corner here, or closes it when it is open. */
  toggle(right: number, top: number): void
  close(): void
  /** The menu's page while it is open, else null. */
  contents(): WebContents | null
}

export interface MediaMenuOptions {
  preload: string
  load(contents: WebContents): void
  onClose(): void
}

export function createMediaMenu(window: BrowserWindow, options: MediaMenuOptions): MediaMenu {
  let view: WebContentsView | null = null

  function close(): void {
    const open = view
    if (open === null) return
    view = null
    if (window.isDestroyed()) return
    window.contentView.removeChildView(open)
    open.webContents.close()
    options.onClose()
  }

  function open(right: number, top: number): void {
    const [width, height] = window.getContentSize()
    const next = new WebContentsView({
      webPreferences: { preload: options.preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    next.setBackgroundColor('#202020')
    const wide = Math.min(WIDTH, width - 2 * MARGIN)
    next.setBounds({
      x: Math.max(Math.min(right, width - MARGIN) - wide, MARGIN),
      y: Math.max(top, 0),
      width: wide,
      height: Math.max(Math.min(MAX_HEIGHT, height - top - MARGIN), 160),
    })
    view = next
    // The app's own page: it must never go anywhere else.
    next.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    next.webContents.on('will-navigate', (event) => event.preventDefault())
    next.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key !== 'Escape') return
      event.preventDefault()
      // Later: the view must not be closed while it is still handing out this key.
      setImmediate(close)
    })
    window.contentView.addChildView(next)
    options.load(next.webContents)
  }

  window.on('resize', close)

  return {
    toggle(right, top) {
      if (view === null) open(right, top)
      else close()
    },
    close,
    contents: () => view?.webContents ?? null,
  }
}
