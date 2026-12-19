// "Auto collect": while it is on, every video the Browser opens goes into the link collector (nothing is downloaded).
import { videoLink } from './songDownloadModel.ts'

export interface AutoCollect {
  /** Switches it on or off; switching on also collects the video shown right now. */
  setEnabled(on: boolean, address: string): void
  /** The Browser shows an address (it may report the same one many times while a page loads). */
  pageShown(address: string): void
}

export function createAutoCollect(add: (link: string) => void): AutoCollect {
  let on = false
  /** The video collected last, so a page that reports itself again is not collected again (also after it was started). */
  let last: string | null = null

  function pageShown(address: string): void {
    if (!on) return
    const link = videoLink(address)
    if (link === last) return
    last = link
    if (link !== null) add(link)
  }

  return {
    setEnabled(next, address) {
      if (next === on) return
      on = next
      last = null
      pageShown(address)
    },
    pageShown,
  }
}
