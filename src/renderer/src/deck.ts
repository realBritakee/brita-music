/**
 * Two player elements that take turns: one plays, the other loads the next song ahead of time, so the next song
 * starts without a pause. Only the element in use is shown, and only its events count.
 */

/** What the deck needs from a player element. */
export interface DeckElement {
  src: string
  preload: string
  /** The browser also knows "until-found"; the deck only writes true or false. */
  hidden: boolean | string
  volume: number
  muted: boolean
  readyState: number
  error: unknown
  addEventListener(type: string, listener: () => void): void
  removeAttribute(name: string): void
  load(): void
  pause(): void
}

/** The element's `readyState` from which it can play on at once. */
const HAVE_FUTURE_DATA = 3

/** Makes an element forget its file, so the file is not held open. */
function release(element: DeckElement): void {
  element.removeAttribute('src')
  element.load()
}

export function createDeck<T extends DeckElement>(first: T, second: T) {
  let active = first
  let spare = second
  /** The address the spare element holds, or '' when it holds nothing. */
  let ready = ''
  second.hidden = true

  return {
    all: [first, second] as const,
    current: (): T => active,
    /** Listens to whichever element is in use; what the other one reports is ignored. */
    on(type: string, listener: () => void): void {
      for (const element of [first, second]) {
        element.addEventListener(type, () => {
          if (element === active) listener()
        })
      }
    },
    holds: (url: string): boolean => ready === url,
    /** Loads the next song into the spare element. */
    prepare(url: string): void {
      ready = url
      spare.preload = 'auto'
      spare.src = url
    },
    /** Forgets the prepared song. */
    drop(): void {
      if (ready === '') return
      ready = ''
      release(spare)
    },
    /**
     * Puts the prepared element in use when it holds this address and can play at once. The volume goes with it.
     * False means the caller has to load the song itself.
     */
    takeOver(url: string): boolean {
      if (ready !== url || spare.error !== null || spare.readyState < HAVE_FUTURE_DATA) return false
      const old = active
      active = spare
      spare = old
      ready = ''
      active.volume = old.volume
      active.muted = old.muted
      active.hidden = false
      old.hidden = true
      old.pause()
      release(old)
      return true
    },
  }
}
