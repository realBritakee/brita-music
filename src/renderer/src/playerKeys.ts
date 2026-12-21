/** What a key press on the app's own pages does to the player. */
export type PlayerKey = 'next' | 'previous' | 'louder' | 'quieter' | 'forward' | 'back' | 'mute' | 'favorite'

export const SEEK_SECONDS = 5
export const VOLUME_STEP = 0.05

export interface KeyPress {
  key: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  /** True while the key is held down and repeats. */
  repeat: boolean
}

const WITH_CTRL: Record<string, PlayerKey> = { ArrowRight: 'next', ArrowLeft: 'previous', ArrowUp: 'louder', ArrowDown: 'quieter' }
const ALONE: Record<string, PlayerKey> = { ArrowRight: 'forward', ArrowLeft: 'back', m: 'mute', f: 'favorite' }
/** Holding these down goes on; the others act once per press. */
const REPEATS: ReadonlySet<PlayerKey> = new Set(['louder', 'quieter', 'forward', 'back'])

/** The player action of a key press, or null when the key is not one of the player's. */
export function playerKey(press: KeyPress): PlayerKey | null {
  if (press.shiftKey || press.altKey) return null
  const name = press.key.length === 1 ? press.key.toLowerCase() : press.key
  const table = press.ctrlKey ? WITH_CTRL : ALONE
  if (!Object.hasOwn(table, name)) return null
  const action = table[name]
  return press.repeat && !REPEATS.has(action) ? null : action
}
