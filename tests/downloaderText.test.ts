import { test } from 'node:test'
import assert from 'node:assert/strict'
import { helperInstalled, helperStripShown } from '../src/renderer/src/downloaderText.ts'

test('a ready helper, also while it updates itself, has no strip of its own and keeps the song strip', () => {
  for (const helper of [{ kind: 'ready', version: '1' }, { kind: 'working', what: 'update' }] as const) {
    assert.equal(helperStripShown(helper), false)
    assert.equal(helperInstalled(helper), true)
  }
})

test('a missing, arriving or broken helper shows its strip and no song strip', () => {
  for (const helper of [{ kind: 'missing' }, { kind: 'working', what: 'download' }, { kind: 'error', message: 'x' }] as const) {
    assert.equal(helperStripShown(helper), true)
    assert.equal(helperInstalled(helper), false)
  }
})
