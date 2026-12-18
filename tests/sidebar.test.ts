import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldedAfter } from '../src/renderer/src/sidebar.ts'

test('opening the Browser folds the sidebar', () => {
  assert.equal(foldedAfter('library', 'download', false), true)
  assert.equal(foldedAfter('settings', 'download', false), true)
})

test('coming back to the library opens it again', () => {
  assert.equal(foldedAfter('download', 'library', true), false)
  assert.equal(foldedAfter('transfers', 'library', true), false)
})

test('other pages keep the choice', () => {
  assert.equal(foldedAfter('library', 'settings', true), true)
  assert.equal(foldedAfter('download', 'transfers', true), true)
  assert.equal(foldedAfter('library', 'transfers', false), false)
})

test('staying on the same page keeps the choice made with the button', () => {
  assert.equal(foldedAfter('library', 'library', true), true)
  assert.equal(foldedAfter('download', 'download', false), false)
})
