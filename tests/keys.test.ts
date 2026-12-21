import assert from 'node:assert/strict'
import test from 'node:test'
import { reopenPlace, tabAtPlace } from '../src/main/browserModel.ts'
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
  }
  for (const [keys, type] of Object.entries(wanted)) assert.equal(typeOf(keys), type, keys)
  assert.equal(typeOf('Ctrl+T'), 'new-tab', 'with Caps Lock on')
})

test('Ctrl+1 to Ctrl+9 name a place, 0 does not', () => {
  assert.deepEqual(keyAction(press('Ctrl+1')), { type: 'tab', place: 1 })
  assert.deepEqual(keyAction(press('Ctrl+9')), { type: 'tab', place: 9 })
  assert.equal(typeOf('Ctrl+0'), null)
  assert.equal(typeOf('1'), null)
})

test('typing, editing and other keys are left alone', () => {
  for (const keys of ['t', 'w', 'T', 'Tab', 'Shift+Tab', 'ArrowLeft', 'Ctrl+ArrowLeft', 'Ctrl+c', 'Ctrl+v', 'Ctrl+a', 'Ctrl+z', 'Ctrl+f', 'Alt+F4', 'Ctrl+Shift+W', 'Escape']) {
    assert.equal(typeOf(keys), null, keys)
  }
  assert.equal(typeOf('Ctrl+Alt+t'), null, 'AltGr types characters')
  assert.equal(typeOf('Win+d'), null)
  assert.equal(typeOf('constructor'), null)
  assert.equal(keyAction({ ...press('Ctrl+t'), type: 'keyUp' }), null, 'letting go does nothing')
})

test('only stepping through the tabs repeats, and only closing and full screen work outside the Browser', () => {
  const action = (keys: string) => keyAction(press(keys)) ?? assert.fail(keys)
  assert.equal(mayRepeat(action('Ctrl+Tab')), true)
  assert.equal(mayRepeat(action('Ctrl+w')), false)
  assert.equal(worksEverywhere(action('Ctrl+w')), true)
  assert.equal(worksEverywhere(action('F11')), true)
  assert.equal(worksEverywhere(action('Ctrl+t')), false)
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
