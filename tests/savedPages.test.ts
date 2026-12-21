import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { sanitizeTabAction } from '../src/main/browserModel.ts'
import { sanitizeSettings } from '../src/main/persist.ts'
import { openSavedPages } from '../src/main/savedPages.ts'
import { addVisit, MAX_BOOKMARKS, MAX_PINNED, MAX_VISITS, moveBookmark, renameBookmark,retitleVisit, sanitizeBookmarkAction, sanitizePages, sanitizeVisits, toggleBookmark } from '../src/main/savedPagesModel.ts'
import { startPageFrom } from '../src/shared/address.ts'

const A = 'https://example.com/a'
const B = 'https://example.com/b'

test('the star adds a page and takes it away again', () => {
  const one = toggleBookmark([], A, 'Page A')
  assert.deepEqual(one, [{ url: A, title: 'Page A' }])
  assert.deepEqual(toggleBookmark(one, B, '  ').map((page) => page.title), ['Page A', 'example.com'])
  assert.deepEqual(toggleBookmark(one, A, 'Other title'), [])
})

test('only web pages become bookmarks, and the list has an end', () => {
  assert.deepEqual(toggleBookmark([], 'file:///C:/x', 'x'), [])
  assert.deepEqual(toggleBookmark([], '', ''), [])
  const full = Array.from({ length: MAX_BOOKMARKS }, (_, i) => ({ url: `https://example.com/${i}`, title: String(i) }))
  assert.equal(toggleBookmark(full, A, 'A'), full)
})

test('a bookmark takes a new name and keeps its address', () => {
  const list = [{ url: A, title: 'Page A' }, { url: B, title: 'Page B' }]
  assert.deepEqual(renameBookmark(list, B, '  Music videos  '), [{ url: A, title: 'Page A' }, { url: B, title: 'Music videos' }])
  assert.equal(renameBookmark(list, B, '   '), list, 'an empty name keeps the old one')
  assert.equal(renameBookmark(list, B, 'Page B'), list, 'the same name changes nothing')
  assert.equal(renameBookmark(list, 'https://example.com/c', 'C'), list, 'an unknown page changes nothing')
  assert.equal(renameBookmark(list, A, 'x'.repeat(500))[0].title.length, 200)
})

test('the history lists each address once, newest first', () => {
  const list = addVisit(addVisit(addVisit([], A, 'A', 1), B, 'B', 2), A, 'A again', 3)
  assert.deepEqual(list, [{ url: A, title: 'A again', at: 3 }, { url: B, title: 'B', at: 2 }])
  assert.equal(addVisit(list, 'data:text/html,x', 'x', 4), list)
  let long = list
  for (let i = 0; i < MAX_VISITS + 5; i++) long = addVisit(long, `https://example.com/${i}`, '', i)
  assert.equal(long.length, MAX_VISITS)
})

test('a late title goes to its own entry', () => {
  const list = addVisit(addVisit([], A, '', 1), B, '', 2)
  assert.deepEqual(retitleVisit(list, A, 'Page A').map((visit) => visit.title), ['example.com', 'Page A'])
  assert.equal(retitleVisit(list, A, '  '), list)
  assert.equal(retitleVisit(list, 'https://example.com/none', 'x'), list)
})

test('damaged saved files give only usable entries', () => {
  assert.deepEqual(sanitizePages([null, { url: 'file:///x' }, { url: A }, { url: A, title: 'twice' }], 5), [{ url: A, title: 'example.com' }])
  assert.equal(sanitizePages('nonsense', 5).length, 0)
  const many = Array.from({ length: 30 }, (_, i) => ({ url: `https://example.com/${i}` }))
  assert.equal(sanitizePages(many, MAX_PINNED).length, MAX_PINNED)
  assert.deepEqual(sanitizeVisits([{ url: A, at: 'yesterday' }, { url: B, at: 5, title: 'B' }]), [{ url: B, title: 'B', at: 5 }])
})

test('a dragged bookmark takes its new place, the others close the gap', () => {
  const list = ['a', 'b', 'c'].map((name) => ({ url: `https://example.com/${name}`, title: name }))
  const order = (next: typeof list) => next.map((page) => page.title).join('')
  assert.equal(order(moveBookmark(list, list[0].url, 2)), 'bca')
  assert.equal(order(moveBookmark(list, list[2].url, 0)), 'cab')
  assert.equal(moveBookmark(list, list[1].url, 1), list)
  assert.equal(moveBookmark(list, list[1].url, 3), list)
  assert.equal(moveBookmark(list, 'https://example.com/x', 0), list)
})

test('only well-formed bookmark and pin requests are accepted', () => {
  assert.deepEqual(sanitizeBookmarkAction({ type: 'move', url: A, to: 1 }), { type: 'move', url: A, to: 1 })
  assert.equal(sanitizeBookmarkAction({ type: 'move', url: A, to: '1' }), null)
  assert.deepEqual(sanitizeBookmarkAction({ type: 'toggle', url: 'file:///x' }), { type: 'toggle' })
  assert.deepEqual(sanitizeBookmarkAction({ type: 'remove', url: A }), { type: 'remove', url: A })
  assert.equal(sanitizeBookmarkAction({ type: 'remove' }), null)
  assert.equal(sanitizeBookmarkAction(null), null)
  assert.deepEqual(sanitizeBookmarkAction({ type: 'menu', url: A }), { type: 'menu', url: A })
  assert.deepEqual(sanitizeBookmarkAction({ type: 'rename', url: A, title: 'Mine' }), { type: 'rename', url: A, title: 'Mine' })
  assert.equal(sanitizeBookmarkAction({ type: 'rename', url: A }), null)
  assert.equal(sanitizeBookmarkAction({ type: 'rename', url: 5, title: 'Mine' }), null)
  for (const type of ['pin', 'unpin', 'menu']) assert.deepEqual(sanitizeTabAction({ type, id: 3 }), { type, id: 3 })
  assert.equal(sanitizeTabAction({ type: 'pin' }), null)
})

test('the start page is empty or a web address', () => {
  assert.equal(startPageFrom('   '), '')
  assert.equal(startPageFrom('example.com'), 'https://example.com/')
  assert.equal(startPageFrom('http://localhost:8096/web'), 'http://localhost:8096/web')
  assert.equal(startPageFrom('the white buffalo'), null)
  assert.equal(startPageFrom('file:///C:/x'), null)
  assert.equal(sanitizeSettings({ homePage: 'javascript:alert(1)' }).homePage, '')
  assert.equal(sanitizeSettings({ homePage: 5 }).homePage, '')
  assert.equal(sanitizeSettings({}).homePage, '')
})

test('bookmarks, pinned tabs and history are still there after opening the files again', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'brita-pages-'))
  try {
    const files = [path.join(folder, 'browser.json'), path.join(folder, 'visits.json')] as const
    const first = await openSavedPages(...files, () => 100)
    first.toggle(A, 'Page A')
    first.setPinned([{ url: B, title: 'Page B' }])
    first.visit(A, '')
    first.retitle(A, 'Page A')
    first.rename(A, 'My page')
    await first.saved()

    const second = await openSavedPages(...files)
    assert.deepEqual(second.bookmarks(), [{ url: A, title: 'My page' }])
    assert.deepEqual(second.pinned(), [{ url: B, title: 'Page B' }])
    assert.deepEqual(second.history(), [{ url: A, title: 'Page A', at: 100 }])

    second.remove(A)
    second.clearHistory()
    await second.saved()
    assert.deepEqual(JSON.parse(await readFile(files[0], 'utf8')).bookmarks, [])
    assert.deepEqual(JSON.parse(await readFile(files[1], 'utf8')).visits, [])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('a damaged file starts empty', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'brita-pages-'))
  try {
    const file = path.join(folder, 'browser.json')
    await writeFile(file, '{ not json', 'utf8')
    const pages = await openSavedPages(file, path.join(folder, 'visits.json'))
    assert.deepEqual([pages.bookmarks(), pages.pinned(), pages.history()], [[], [], []])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
