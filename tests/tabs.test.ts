import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeAfterClose, neighbourTab, newTabPlace, sanitizeTabAction } from '../src/main/browserModel.ts'

test('a tab a page opens goes beside its page, behind the tabs that page opened before', () => {
  const tab = (id: number, opener: number | null = null, pinned = false) => ({ id, opener, pinned })
  const tabs = [tab(1, null, true), tab(2), tab(3), tab(4)]
  assert.equal(newTabPlace(tabs, 2), 2, 'right after the tab it came from')
  assert.equal(newTabPlace([tab(1, null, true), tab(2), tab(5, 2), tab(6, 2), tab(3)], 2), 4, 'behind episode 1 and 2 opened from there before')
  assert.equal(newTabPlace(tabs, 4), 4, 'from the last tab: at the end')
  assert.equal(newTabPlace(tabs, null), 4, 'a new empty tab (Ctrl+T, +) goes to the end')
  assert.equal(newTabPlace(tabs, 99), 4, 'an opener that is closed already: the end')
  assert.equal(newTabPlace([tab(1, null, true), tab(2, null, true), tab(3)], 1), 2, 'never among the pinned tabs')
})

test('closing a tab keeps the shown one, or moves to the neighbour', () => {
  assert.equal(activeAfterClose([1, 2, 3], 1, 3), 3)
  assert.equal(activeAfterClose([1, 2, 3], 2, 2), 3)
  assert.equal(activeAfterClose([1, 2, 3], 3, 3), 2)
  assert.equal(activeAfterClose([1], 1, 1), null)
})

test('Ctrl+Tab goes round the tabs in both directions', () => {
  assert.equal(neighbourTab([1, 2, 3], 3, 1), 1)
  assert.equal(neighbourTab([1, 2, 3], 1, -1), 3)
  assert.equal(neighbourTab([5], 5, 1), 5)
})

test('only well-formed tab requests are accepted', () => {
  assert.deepEqual(sanitizeTabAction({ type: 'new', url: 'file:///x' }), { type: 'new' })
  assert.deepEqual(sanitizeTabAction({ type: 'close', id: 2 }), { type: 'close', id: 2 })
  assert.deepEqual(sanitizeTabAction({ type: 'mute', id: 2 }), { type: 'mute', id: 2 })
  assert.equal(sanitizeTabAction({ type: 'select', id: '2' }), null)
  assert.equal(sanitizeTabAction({ type: 'open', id: 1 }), null)
  assert.equal(sanitizeTabAction(null), null)
})
