import { createHash } from 'node:crypto'

export interface Release {
  version: string
  url: string
  /** The fingerprint the fetched file must have. */
  sha256: string
}

/** The one uBlock Origin version the app uses. The stand-ins were tried with this one only. */
export const UBLOCK: Release = {
  version: '1.76.4',
  url: 'https://github.com/gorhill/uBlock/releases/download/1.76.4/uBlock0_1.76.4.chromium.zip',
  sha256: '4b1b27ed82e734d508ae6d255933c334f62f256e8a8aece92724b826828e3d5f',
}

/** The folder inside the release file. */
export const UNPACKED_NAME = 'uBlock0.chromium'
/** The app's own file inside the extension, with stand-ins for what Electron lacks. */
export const SHIM_NAME = 'brita-shim.js'

const SHIM_TAG = `<script src="${SHIM_NAME}"></script>`

export function hasFingerprint(data: Uint8Array, sha256: string): boolean {
  return createHash('sha256').update(data).digest('hex') === sha256.toLowerCase()
}

/** Makes the stand-ins the first script of uBlock's background page. A page patched before stays as it is. */
export function patchBackgroundPage(html: string): string {
  if (html.includes(SHIM_TAG)) return html
  if (!html.includes('<script')) throw new Error('The background page of uBlock has no script to go before')
  return html.replace('<script', `${SHIM_TAG}\n<script`)
}

export type NavigationEvent = 'onBeforeNavigate' | 'onCommitted'

/** The line run in uBlock's background page to tell it about a tab going to another page. */
export function navigationScript(event: NavigationEvent, tabId: number, url: string): string {
  const details = { tabId, frameId: 0, parentFrameId: -1, url, transitionQualifiers: [] }
  return `self.britaNavigation?.(${JSON.stringify(event)}, ${JSON.stringify(details)})`
}
