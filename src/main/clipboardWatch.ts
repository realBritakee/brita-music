// "Collect copied links": while the setting is on, the clipboard is looked at once a second; new video links go to the collector.
import { linksIn } from './collectorModel.ts'

export interface ClipboardWatch {
  setEnabled(on: boolean): void
  /** Looks once (the timer calls this; tests call it directly). */
  look(): Promise<void>
  stop(): void
}

export function createClipboardWatch(read: () => Promise<string>, onLinks: (links: string[]) => void, every = 1000): ClipboardWatch {
  let timer: ReturnType<typeof setInterval> | null = null
  /** What the clipboard held at the last look; null until the first look after switching on. */
  let last: string | null = null
  let looking = false

  async function readSafely(): Promise<string | null> {
    try {
      return await read()
    } catch (error) {
      console.error('Could not read the clipboard', error)
      return null
    }
  }

  async function look(): Promise<void> {
    if (looking) return
    looking = true
    const text = await readSafely()
    looking = false
    if (text === null || timer === null) return
    // The first look only notes what was copied before the switch went on; that is not collected.
    const first = last === null
    if (text === last) return
    last = text
    if (first) return
    const links = linksIn(text)
    if (links.length > 0) onLinks(links)
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer)
    timer = null
    last = null
  }

  return {
    setEnabled(on) {
      if (on === (timer !== null)) return
      if (!on) return stop()
      timer = setInterval(() => void look(), every)
      void look()
    },
    look,
    stop,
  }
}
