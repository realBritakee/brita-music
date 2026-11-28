// Watches what the browser's pages load, and puts the video and audio files among it into the list.
import { nativeImage, type Session, type WebContents } from 'electron'
import { isAllowedAddress } from '../shared/address.ts'
import type { MediaList } from './mediaList.ts'
import { mediaFrom } from './mediaModel.ts'

const MAX_PICTURE_BYTES = 3 * 1024 * 1024
const PICTURE_WIDTH = 160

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

/**
 * Listens to the answers of the browser's session. `tabOf` names the tab a page belongs to, or null for
 * anything that is not a tab. The ad blocker uses other hooks of the same session, so both work.
 */
export function watchMedia(ses: Session, list: MediaList, tabOf: (webContentsId: number) => number | null): void {
  ses.webRequest.onResponseStarted((details) => {
    const contents = details.webContents
    if (details.webContentsId === undefined || contents === undefined || contents.isDestroyed()) return
    const tabId = tabOf(details.webContentsId)
    if (tabId === null) return
    const found = mediaFrom({ url: details.url, statusCode: details.statusCode, headers: details.responseHeaders })
    if (found === null) return
    const id = list.add(found, { tabId, url: contents.getURL(), title: contents.getTitle() })
    if (id === null) return
    thumbnail(ses, contents)
      .then((picture) => { if (picture !== null) list.setThumbnail(id, picture) })
      .catch((error: unknown) => console.error('Could not make the picture of a found file', error))
  })
}
