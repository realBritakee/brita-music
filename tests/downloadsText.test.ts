import assert from 'node:assert/strict'
import test from 'node:test'
import { formatBytes, itemText, percentOfItem, totals, totalText } from '../src/renderer/src/downloadsText.ts'
import type { DownloadItem } from '../src/shared/types.ts'

const item = (over: Partial<DownloadItem> = {}): DownloadItem => ({
  id: 1, name: 'Song', kind: 'audio', status: 'downloading', received: null, total: null, speed: null, eta: null, already: false, message: null, ...over,
})

const MB = 1024 * 1024

test('formatBytes picks a readable unit', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2 KB')
  assert.equal(formatBytes(3.46 * MB), '3.5 MB')
  assert.equal(formatBytes(1.5 * 1024 * MB), '1.50 GB')
})

test('the line of a running entry shows size, percent, speed and time left, as far as they are known', () => {
  const full = item({ received: MB, total: 4 * MB, speed: 512 * 1024, eta: 6 })
  assert.equal(itemText(full), 'Downloading · 1.0 MB of 4.0 MB · 25% · 512 KB/s · 0:06 left')
  assert.equal(itemText(item()), 'Downloading')
  assert.equal(itemText(item({ received: MB })), 'Downloading · 1.0 MB')
})

test('the line of a waiting, failed or finished entry', () => {
  assert.equal(itemText(item({ status: 'waiting' })), 'Waiting')
  assert.equal(itemText(item({ status: 'failed', message: 'No luck.' })), 'Failed. No luck.')
  assert.equal(itemText(item({ status: 'done', total: 2 * MB })), 'Done. 2.0 MB saved to the playlist Downloads.')
  assert.equal(itemText(item({ status: 'done' })), 'Done. Saved to the playlist Downloads.')
  assert.equal(itemText(item({ status: 'done', already: true, total: 5 })), 'Done. It was in the playlist Downloads already.')
  assert.equal(percentOfItem(item({ status: 'done' })), 100)
  assert.equal(percentOfItem(item({ received: 9, total: 9 })), 99)
})

test('the total line adds up what runs', () => {
  const items = [
    item({ id: 1, received: MB, total: 4 * MB, speed: MB }),
    item({ id: 2, received: 3 * MB, total: 4 * MB, speed: MB }),
    item({ id: 3, status: 'waiting' }),
    item({ id: 4, status: 'done', total: 100 * MB, received: 100 * MB }),
  ]
  assert.deepEqual(totals(items), { running: 2, waiting: 1, speed: 2 * MB, percent: 50, left: 2 })
  assert.equal(totalText(items), '2 downloading · 1 waiting · 2.0 MB/s · 50% · 0:02 left')
})

test('the total line leaves out what is unknown and says when nothing runs', () => {
  const unknown = [item({ id: 1, received: MB, total: 4 * MB, speed: MB }), item({ id: 2 })]
  assert.equal(totalText(unknown), '2 downloading · 1.0 MB/s')
  assert.equal(totalText([]), 'Nothing is downloading.')
  assert.equal(totalText([item({ status: 'failed' })]), 'Nothing is downloading.')
})

test('a finished music video names its own playlist', () => {
  assert.equal(itemText(item({ kind: 'video', status: 'done', total: 2 * MB })), 'Done. 2.0 MB saved to the playlist Music Videos.')
  assert.equal(itemText(item({ kind: 'video', status: 'done', already: true })), 'Done. It was in the playlist Music Videos already.')
})
