import { app, net, session, webContents, type WebContents } from 'electron'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { BROWSER_PARTITION } from './browserPane.ts'
import { createBlocker, installUblock, type Blocker } from './ublock.ts'
import { navigationScript, UBLOCK, type NavigationEvent, type Release } from './ublockModel.ts'
import type { AdblockState } from '../shared/types.ts'

const FETCH_TIMEOUT_MS = 120000
const UNPACK_TIMEOUT_MS = 60000

export interface Ublock {
  blocker: Blocker
  /** Tells uBlock where a tab of the browser goes; call it before the tab loads anything. */
  watchTab(contents: WebContents): void
}

/** Only a development run (never the installed program) may take the extension from a test address. */
function release(): Release {
  const url = app.isPackaged ? undefined : process.env['BRITA_TEST_UBLOCK_URL']
  if (!url) return UBLOCK
  return { ...UBLOCK, url, sha256: process.env['BRITA_TEST_UBLOCK_SHA'] || UBLOCK.sha256 }
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

/** Windows brings its own unpacker. */
function unpack(zip: string, into: string): Promise<void> {
  const tar = path.join(process.env['SystemRoot'] ?? 'C:/Windows', 'System32', 'tar.exe')
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', zip, '-C', into], { windowsHide: true, timeout: UNPACK_TIMEOUT_MS }, (error) => (error === null ? resolve() : reject(error)))
  })
}

/** Connects uBlock Origin to the data folder and to the session of the Browser page. */
export function startUblock(shim: string, report: (state: AdblockState) => void): Ublock {
  let extensionId: string | null = null
  const extensions = () => session.fromPartition(BROWSER_PARTITION).extensions
  const wanted = release()

  const blocker = createBlocker({
    version: wanted.version,
    install: () => installUblock({ folder: path.join(app.getPath('userData'), 'ublock'), shim, release: wanted, fetchBytes, unpack }),
    async load(folder) {
      extensionId = (await extensions().loadExtension(folder)).id
    },
    unload() {
      if (extensionId !== null) extensions().removeExtension(extensionId)
      extensionId = null
    },
    report,
  })

  function backgroundPage(): WebContents | undefined {
    if (extensionId === null) return undefined
    const address = `chrome-extension://${extensionId}/`
    return webContents.getAllWebContents().find((contents) => contents.getType() === 'backgroundPage' && contents.getURL().startsWith(address))
  }

  function tell(event: NavigationEvent, tabId: number, url: string): void {
    backgroundPage()
      ?.executeJavaScript(navigationScript(event, tabId, url))
      .catch((error: unknown) => console.error('Could not tell uBlock about a page', error))
  }

  return {
    blocker,
    // Electron has no chrome.webNavigation, which uBlock needs to act on a page.
    watchTab(contents) {
      const tabId = contents.id
      contents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) tell('onBeforeNavigate', tabId, details.url)
      })
      contents.on('did-navigate', (_event, url) => tell('onCommitted', tabId, url))
    },
  }
}
