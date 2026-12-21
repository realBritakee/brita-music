import { app, BrowserWindow, screen } from 'electron'

/** Size of the start screen: room for the logo, one line and the bar. */
const SIZE = { width: 560, height: 340 }

/** The title the window carries (the taskbar shows it; the update check finds the window by it). */
export const START_SCREEN_TITLE = 'Updating Kira Music'

export interface StartScreenOptions {
  preload: string
  /** Loads the start screen's page. */
  load(window: BrowserWindow): void
  /** The person closed the screen (the page's cross or Alt+F4). The screen stays until `close`. */
  onCross(): void
}

export interface StartScreen {
  open(): void
  /** Resolves once the opened screen is really visible. */
  seen(): Promise<void>
  /** Closes the screen without counting as the person's cross. */
  close(): void
}

function centred(): { x: number; y: number } {
  const area = screen.getPrimaryDisplay().workArea
  return {
    x: Math.round(area.x + (area.width - SIZE.width) / 2),
    y: Math.round(area.y + (area.height - SIZE.height) / 2),
  }
}

/** The black start screen of an automatic update (Step 6g-2). It shows what the update check reports. */
export function createStartScreen(options: StartScreenOptions): StartScreen {
  let window: BrowserWindow | null = null
  let seen: Promise<void> = Promise.resolve()
  let quitting = false
  app.once('before-quit', () => { quitting = true })

  const create = (): BrowserWindow => {
    const created = new BrowserWindow({
      ...SIZE,
      ...centred(),
      useContentSize: true,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: true,
      fullscreenable: false,
      show: false,
      backgroundColor: '#000000',
      title: START_SCREEN_TITLE,
      webPreferences: {
        preload: options.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    created.setMenu(null)
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    created.webContents.on('will-navigate', (event) => event.preventDefault())
    seen = new Promise((resolve) => created.once('show', () => resolve()))
    created.once('ready-to-show', () => { if (!created.isDestroyed()) created.show() })
    // The main window must open before this one goes, or the app would quit with no window left.
    // While the app quits (the installer starts), the window closes as usual.
    created.on('close', (event) => {
      if (quitting) return
      event.preventDefault()
      options.onCross()
    })
    created.on('closed', () => { if (window === created) window = null })
    options.load(created)
    return created
  }

  return {
    open() {
      if (window === null || window.isDestroyed()) window = create()
    },
    seen: () => seen,
    close() {
      // `destroy` skips the "close" event, so this is never taken for the person's cross.
      if (window !== null && !window.isDestroyed()) window.destroy()
      window = null
    },
  }
}
