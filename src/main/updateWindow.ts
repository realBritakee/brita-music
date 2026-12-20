import { BrowserWindow, screen } from 'electron'

/** Inner size of the update window: room for the version line, the bar and two buttons. */
const SIZE = { width: 420, height: 196 }

export interface UpdateWindowOptions {
  preload: string
  /** Loads the update window's page. */
  load(window: BrowserWindow): void
  /** The main window, so the update window opens in its middle (or on the main screen when it is hidden). */
  anchor(): BrowserWindow | null
  /** Closing the window (its own Cancel or the title bar's X) stops a running download. */
  onClose(): void
}

export interface UpdateWindow {
  /** Opens the window, or brings it forward if it is open. */
  open(): void
  close(): void
  isOpen(): boolean
}

function centreIn(anchor: BrowserWindow | null): { x: number; y: number } {
  const shown = anchor !== null && !anchor.isDestroyed() && anchor.isVisible() && !anchor.isMinimized()
  const area = shown ? anchor.getBounds() : screen.getPrimaryDisplay().workArea
  return {
    x: Math.round(area.x + (area.width - SIZE.width) / 2),
    y: Math.round(area.y + (area.height - SIZE.height) / 2),
  }
}

/** The small "Updating Kira Music" window of an automatic update. It shows what the update check reports. */
export function createUpdateWindow(options: UpdateWindowOptions): UpdateWindow {
  let window: BrowserWindow | null = null
  const isOpen = () => window !== null && !window.isDestroyed()

  const create = (): BrowserWindow => {
    const created = new BrowserWindow({
      ...SIZE,
      ...centreIn(options.anchor()),
      useContentSize: true,
      resizable: false,
      maximizable: false,
      minimizable: true,
      fullscreenable: false,
      show: false,
      backgroundColor: '#16171a',
      title: 'Updating Kira Music',
      autoHideMenuBar: true,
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
    created.once('ready-to-show', () => { if (!created.isDestroyed()) created.show() })
    created.on('close', () => options.onClose())
    created.on('closed', () => { if (window === created) window = null })
    options.load(created)
    return created
  }

  return {
    open() {
      if (isOpen() && window !== null) {
        window.show()
        window.focus()
        return
      }
      window = create()
    },
    close() {
      if (window !== null && !window.isDestroyed()) window.close()
    },
    isOpen,
  }
}
