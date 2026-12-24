// "Auto collect": while it is on, every video and playlist page the Browser opens goes into the link collector (nothing is downloaded).
import { playlistLink, videoLink } from './songDownloadModel.ts'

/** What a shown address offers: a video (also one played inside a playlist), or a playlist's own page. */
function linkOf(address: string): string | null {
  const video = videoLink(address)
  if (video !== null) return video
  return /^https?:\/\/[^/]+\/playlist\?/i.test(address) ? playlistLink(address) : null
}

export interface AutoCollect {
  /** Switches it on or off; switching on also collects the video shown right now. */
  setEnabled(on: boolean, address: string): void
  /** The Browser shows an address (it may report the same one many times while a page loads). */
  pageShown(address: string): void
}

/** `add` gives plain words when a link did not fit; `tell` shows them, once until a link fits again. */
export function createAutoCollect(add: (link: string) => string | null, tell: (message: string) => void): AutoCollect {
  let on = false
  let told = false
  /** The video collected last, so a page that reports itself again is not collected again (also after it was started). */
  let last: string | null = null

  function pageShown(address: string): void {
    if (!on) return
    const link = linkOf(address)
    if (link === last) return
    last = link
    if (link === null) return
    const refusal = add(link)
    if (refusal !== null && !told) tell(refusal)
    told = refusal !== null
  }

  return {
    setEnabled(next, address) {
      if (next === on) return
      on = next
      last = null
      told = false
      pageShown(address)
    },
    pageShown,
  }
}
