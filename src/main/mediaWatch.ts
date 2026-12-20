// Watches what the browser's pages load, and puts the video and audio files among it into the list.
import { nativeImage, type Session, type WebContents } from 'electron'
import { isAllowedAddress } from '../shared/address.ts'
import type { MediaList } from './mediaList.ts'
import { isProtectedKeySystem, mediaFrom, type MediaAnswer } from './mediaModel.ts'

const MAX_PICTURE_BYTES = 3 * 1024 * 1024
const PICTURE_WIDTH = 160
/** What Chromium's debugger says when its tab is gone. */
const TAB_CLOSED = 'target closed'
/** Targets with a page of their own; workers cannot ask for a copy protection key. */
const PAGE_TARGETS = new Set(['page', 'iframe'])
/** The start of the console line the hook writes; the rest is the key system's name. */
const KEY_MARK = 'kira-key-system:'

/**
 * Runs in each page and frame before its own scripts: when it asks for a key system (EME), the name of the key
 * system goes out as a console line, which the app hears from every frame. The request itself goes on unchanged.
 * A debugger binding was tried first: it reached the page but never a frame of another site (2026-12-20).
 */
const KEY_HOOK = `(() => {
  const ask = globalThis.Navigator && Navigator.prototype.requestMediaKeySystemAccess
  if (typeof ask !== 'function') return
  // Taken now: a page that silences its console later does not silence this.
  const tell = console.debug.bind(console)
  Navigator.prototype.requestMediaKeySystemAccess = function (keySystem, configs) {
    tell(${JSON.stringify(KEY_MARK)} + String(keySystem))
    return ask.call(this, keySystem, configs)
  }
})()`

/** The picture the page names for its video: the poster of the player, else its preview picture. */
// The preview picture is often written without the site's address, so it is completed with the page's own.
const PAGE_PICTURE = "(() => { const found = document.querySelector('video[poster]')?.poster || document.querySelector('meta[property=\"og:image\"]')?.content; return found ? new URL(found, document.baseURI).href : '' })()"

/** A small copy of the page's picture as a data address, or null. Only PNG and JPEG can be read. */
async function thumbnail(ses: Session, contents: WebContents): Promise<string | null> {
  const address = await contents.executeJavaScript(PAGE_PICTURE)
  if (!isAllowedAddress(address)) return null
  const response = await ses.fetch(address)
  if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_PICTURE_BYTES) return null
  const bytes = Buffer.from(await response.arrayBuffer())
  const picture = bytes.length > MAX_PICTURE_BYTES ? null : nativeImage.createFromBuffer(bytes)
  if (picture === null || picture.isEmpty()) return null
  return `data:image/jpeg;base64,${picture.resize({ width: PICTURE_WIDTH }).toJPEG(70).toString('base64')}`
}

function noteAnswer(contents: WebContents, tabId: number, list: MediaList, answer: MediaAnswer): void {
  if (contents.isDestroyed()) return
  const found = mediaFrom(answer)
  if (found === null) return
  const id = list.add(found, { tabId, url: contents.getURL(), title: contents.getTitle() })
  if (id === null) return
  thumbnail(contents.session, contents)
    .then((picture) => { if (picture !== null) list.setThumbnail(id, picture) })
    .catch((error: unknown) => console.error('Could not make the picture of a found file', error))
}

/** Sends one debugger command to the page, or to the frame or worker named by `sessionId`. */
function command(contents: WebContents, method: string, params: object, sessionId?: string): void {
  contents.debugger.sendCommand(method, params, sessionId).catch((error: unknown) => {
    // A tab closed before it loaded anything has nothing left to watch.
    const closed = error instanceof Error && error.message.startsWith(TAB_CLOSED)
    if (!closed && !contents.isDestroyed()) console.warn(`Could not watch a page for media (${method})`, error)
  })
}

/**
 * Asks for the network events of a page and of everything it embeds. Frames from other sites and workers are
 * targets of their own, so each one is asked too. They are not paused for this: pausing froze the page.
 */
function listen(contents: WebContents, sessionId?: string, targetType = 'page'): void {
  // The buffers are for reading answers' contents, which is never done here.
  command(contents, 'Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, sessionId)
  command(contents, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId)
  if (!PAGE_TARGETS.has(targetType)) return
  // Without this a frame of another site never runs the hook (seen 2026-12-20).
  command(contents, 'Page.enable', {}, sessionId)
  // A frame is not paused at its start, so it may already run: the hook then goes into it at once as well.
  command(contents, 'Page.addScriptToEvaluateOnNewDocument', { source: KEY_HOOK, runImmediately: true }, sessionId)
}

/** A console line of a page or frame: the hook's one, for a copy protection key system, marks the tab's page. */
function noteConsole(contents: WebContents, tabId: number, list: MediaList, message: string): void {
  if (!message.startsWith(KEY_MARK) || contents.isDestroyed()) return
  if (!isProtectedKeySystem(message.slice(KEY_MARK.length))) return
  list.markProtected({ tabId, url: contents.getURL() })
}

/**
 * Watches one tab through Chromium's debugger; call it before the tab loads anything. The session's request
 * hooks are not used: an extension blocker only works while the app registers none of its own.
 */
export function watchMedia(contents: WebContents, tabId: number, list: MediaList): void {
  contents.debugger.attach('1.3')
  contents.debugger.on('message', (_event, method, params) => {
    if (method === 'Target.attachedToTarget') listen(contents, params.sessionId, params.targetInfo?.type)
    if (method !== 'Network.responseReceived') return
    const { url, status, headers } = params.response
    noteAnswer(contents, tabId, list, { url, statusCode: status, headers, resourceType: params.type })
  })
  contents.on('console-message', (details) => noteConsole(contents, tabId, list, details.message))
  contents.debugger.on('detach', (_event, reason) => {
    // Every closed tab ends this way; any other reason means a tab is open and no longer watched.
    if (reason !== TAB_CLOSED) console.warn('Stopped watching a tab for media', reason)
  })
  listen(contents)
}
