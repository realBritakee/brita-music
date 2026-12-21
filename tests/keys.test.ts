import assert from 'node:assert/strict'
import test from 'node:test'
import { nextZoom, reopenPlace, sanitizeFindAction, tabAtPlace } from '../src/main/browserModel.ts'
import { keyAction, mayRepeat, worksEverywhere, type KeyPress } from '../src/main/keys.ts'

/** 'Ctrl+Shift+T' as Electron reports it. */
function press(text: string): KeyPress {
  const parts = text.split('+')
  const held = (name: string) => parts.slice(0, -1).includes(name)
  return { type: 'keyDown', key: parts.at(-1) ?? '', control: held('Ctrl'), shift: held('Shift'), alt: held('Alt'), meta: held('Win') }
}
const typeOf = (text: string) => keyAction(press(text))?.type ?? null

test('every standard key of the plan does its job', () => {
  const wanted: Record<string, string> = {
    'Ctrl+t': 'new-tab', 'Ctrl+w': 'close', 'Ctrl+F4': 'close', 'Ctrl+Shift+T': 'reopen',
    'Ctrl+Tab': 'next-tab', 'Ctrl+Shift+Tab': 'previous-tab',
    'Ctrl+l': 'address', 'Alt+d': 'address', F6: 'address',
    'Ctrl+r': 'reload', F5: 'reload', 'Ctrl+Shift+R': 'reload-fresh', 'Ctrl+F5': 'reload-fresh',
    'Alt+ArrowLeft': 'back', 'Alt+ArrowRight': 'forward',
    'Ctrl+d': 'bookmark', 'Ctrl+h': 'history', 'Ctrl+j': 'downloads', F11: 'full-screen',
    'Ctrl+f': 'find', F3: 'find-next', 'Ctrl+g': 'find-next', 'Shift+F3': 'find-previous', 'Ctrl+Shift+G': 'find-previous',
    'Ctrl+-': 'zoom-out', 'Ctrl+0': 'zoom-reset', 'Ctrl+=': 'zoom-in',
  }
  for (const [keys, type] of Object.entries(wanted)) assert.equal(typeOf(keys), type, keys)
  assert.equal(typeOf('Ctrl+T'), 'new-tab', 'with Caps Lock on')
  // press() splits at '+', so the plus key itself is written out here.
  assert.equal(keyAction({ ...press('Ctrl+x'), key: '+' })?.type, 'zoom-in')
  assert.equal(keyAction({ ...press('Ctrl+Shift+x'), key: '+' })?.type, 'zoom-in', 'the plus of an American keyboard')
})

test('Ctrl+1 to Ctrl+9 name a place', () => {
  assert.deepEqual(keyAction(press('Ctrl+1')), { type: 'tab', place: 1 })
  assert.deepEqual(keyAction(press('Ctrl+9')), { type: 'tab', place: 9 })
  assert.equal(typeOf('1'), null)
})

test('typing, editing and other keys are left alone', () => {
  for (const keys of ['t', 'w', 'T', 'Tab', 'Shift+Tab', 'ArrowLeft', 'Ctrl+ArrowLeft', 'Ctrl+c', 'Ctrl+v', 'Ctrl+a', 'Ctrl+z', 'f', '-', '0', 'Alt+F4', 'Alt+Shift+F3', 'Ctrl+Shift+W', 'Escape']) {
    assert.equal(typeOf(keys), null, keys)
  }
  assert.equal(typeOf('Ctrl+Alt+t'), null, 'AltGr types characters')
  assert.equal(typeOf('Win+d'), null)
  assert.equal(typeOf('constructor'), null)
  assert.equal(keyAction({ ...press('Ctrl+t'), type: 'keyUp' }), null, 'letting go does nothing')
})

test('only stepping repeats, and only closing and full screen work outside the Browser', () => {
  const action = (keys: string) => keyAction(press(keys)) ?? assert.fail(keys)
  assert.equal(mayRepeat(action('Ctrl+Tab')), true)
  assert.equal(mayRepeat(action('F3')), true)
  assert.equal(mayRepeat(action('Ctrl+-')), true)
  assert.equal(mayRepeat(action('Ctrl+f')), false)
  assert.equal(mayRepeat(action('Ctrl+w')), false)
  assert.equal(worksEverywhere(action('Ctrl+w')), true)
  assert.equal(worksEverywhere(action('F11')), true)
  assert.equal(worksEverywhere(action('Ctrl+t')), false)
  assert.equal(worksEverywhere(action('Ctrl+f')), false, 'the Library keeps its own search')
})

test('Ctrl+9 shows the last tab, a missing place none', () => {
  assert.equal(tabAtPlace([4, 7, 9], 1), 4)
  assert.equal(tabAtPlace([4, 7, 9], 3), 9)
  assert.equal(tabAtPlace([4, 7, 9], 4), null)
  assert.equal(tabAtPlace([4, 7, 9], 9), 9)
  assert.equal(tabAtPlace([], 9), null)
})

test('a closed tab comes back at its old place, never among the pinned tabs', () => {
  const tab = (id: number, pinned = false) => ({ id, opener: null, pinned })
  assert.equal(reopenPlace([tab(1), tab(2), tab(3)], 1), 1)
  assert.equal(reopenPlace([tab(1), tab(2)], 8), 2, 'fewer tabs now: the end')
  assert.equal(reopenPlace([tab(1, true), tab(2, true), tab(3)], 0), 2)
})

test('zoom steps through the sizes of Chrome and stays at the ends', () => {
  assert.equal(nextZoom(100, 'zoom-in'), 110)
  assert.equal(nextZoom(100, 'zoom-out'), 90)
  assert.equal(nextZoom(120, 'zoom-in'), 125, 'a size between two steps goes to the next one')
  assert.equal(nextZoom(120, 'zoom-out'), 110)
  assert.equal(nextZoom(500, 'zoom-in'), 500)
  assert.equal(nextZoom(25, 'zoom-out'), 25)
  assert.equal(nextZoom(175, 'zoom-reset'), 100)
})

test('the find bar may only ask for what it can do', () => {
  assert.deepEqual(sanitizeFindAction({ type: 'text', text: 'goku' }), { type: 'text', text: 'goku' })
  assert.deepEqual(sanitizeFindAction({ type: 'next', text: 'x' }), { type: 'next' })
  const long = sanitizeFindAction({ type: 'text', text: 'x'.repeat(900) })
  assert.equal(long?.type === 'text' && long.text.length, 500)
  for (const value of [null, 'next', { type: 'text' }, { type: 'text', text: 5 }, { type: 'open' }]) assert.equal(sanitizeFindAction(value), null)
})
