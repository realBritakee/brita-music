// The standard keys of a browser. Plain functions, so they can be tested without Electron.

/** The part of Electron's key press this needs. */
export interface KeyPress {
  type: string
  key: string
  control: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}

export type SimpleKey =
  | 'new-tab' | 'close' | 'reopen' | 'next-tab' | 'previous-tab'
  | 'address' | 'back' | 'forward' | 'reload' | 'reload-fresh'
  | 'bookmark' | 'history' | 'downloads' | 'full-screen'
  | 'find' | 'find-next' | 'find-previous' | 'zoom-in' | 'zoom-out' | 'zoom-reset'

/** `tab` shows the tab at this place, counted from 1; 9 is always the last one. */
export type KeyAction = { type: SimpleKey } | { type: 'tab'; place: number }

const PLAIN: Readonly<Record<string, SimpleKey>> = { f3: 'find-next', f5: 'reload', f6: 'address', f11: 'full-screen' }
const SHIFT: Readonly<Record<string, SimpleKey>> = { f3: 'find-previous' }
const ALT: Readonly<Record<string, SimpleKey>> = { arrowleft: 'back', arrowright: 'forward', d: 'address' }
const CTRL: Readonly<Record<string, SimpleKey>> = {
  t: 'new-tab', w: 'close', f4: 'close', tab: 'next-tab', l: 'address', r: 'reload', f5: 'reload-fresh', d: 'bookmark', h: 'history', j: 'downloads',
  f: 'find', g: 'find-next', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', 0: 'zoom-reset',
}
const CTRL_SHIFT: Readonly<Record<string, SimpleKey>> = { t: 'reopen', tab: 'previous-tab', r: 'reload-fresh', g: 'find-previous', '+': 'zoom-in' }

/** The keys that go with the held-down modifiers. Ctrl+Alt is AltGr on a German keyboard: it types characters. */
function keysFor({ control, shift, alt, meta }: KeyPress): Readonly<Record<string, SimpleKey>> {
  if (meta || (control && alt)) return {}
  if (control) return shift ? CTRL_SHIFT : CTRL
  if (shift) return alt ? {} : SHIFT
  return alt ? ALT : PLAIN
}

/** What a key press asks for, or null when it is not one of the standard keys. */
export function keyAction(press: KeyPress): KeyAction | null {
  if (press.type !== 'keyDown') return null
  const key = press.key.toLowerCase()
  const keys = keysFor(press)
  if (keys === CTRL && /^[1-9]$/.test(key)) return { type: 'tab', place: Number(key) }
  return Object.hasOwn(keys, key) ? { type: keys[key] } : null
}

const REPEATING: readonly KeyAction['type'][] = ['next-tab', 'previous-tab', 'find-next', 'find-previous', 'zoom-in', 'zoom-out']

/** A key held down repeats. Only stepping through tabs, matches and sizes may; closing or opening must not run on. */
export function mayRepeat(action: KeyAction): boolean {
  return REPEATING.includes(action.type)
}

/** Outside the Browser page only these two do something. */
export function worksEverywhere(action: KeyAction): boolean {
  return action.type === 'close' || action.type === 'full-screen'
}
