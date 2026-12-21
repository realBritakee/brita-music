import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageMenuItems, type PageMenuActions, type PageMenuTarget } from '../src/main/pageMenu.ts'

const nothing: PageMenuTarget = {
  linkURL: '', srcURL: '', mediaType: 'none', selectionText: '', isEditable: false, formControlType: 'none',
  editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
}

function menu(target: Partial<PageMenuTarget>, extra: Partial<PageMenuActions> = {}) {
  const done: string[] = []
  const note = (name: string) => (value = '') => { done.push(`${name} ${value}`.trim()) }
  const items = pageMenuItems({ ...nothing, ...target }, {
    canOpenTab: true, canGoBack: true, canGoForward: false,
    openTab: note('open'), collect: note('collect'), copyText: note('text'), search: note('search'), edit: note('edit'),
    back: () => note('back')(), forward: () => note('forward')(), reload: () => note('reload')(),
    ...extra,
  })
  return { items, labels: items.map((item) => item.label ?? '-'), done, press: (label: string) => items.find((item) => item.label === label)?.click?.() }
}

test('the bare page offers only its moves', () => {
  const { labels, items } = menu({})
  assert.deepEqual(labels, ['Back', 'Forward', 'Reload'])
  assert.equal(items[1].enabled, false)
})

test('a link can be opened and copied; only a YouTube link can be collected', () => {
  assert.deepEqual(menu({ linkURL: 'https://example.com/a' }).labels, ['Open in new tab', 'Copy link address', '-', 'Back', 'Forward', 'Reload'])
  const shown = menu({ linkURL: 'https://youtu.be/dQw4w9WgXcQ' })
  assert.deepEqual(shown.labels.slice(0, 3), ['Open in new tab', 'Collect link', 'Copy link address'])
  for (const label of ['Open in new tab', 'Collect link', 'Copy link address']) shown.press(label)
  assert.deepEqual(shown.done, ['open https://youtu.be/dQw4w9WgXcQ', 'collect https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'text https://youtu.be/dQw4w9WgXcQ'])
})

test('a link that is no web page is not offered', () => {
  for (const linkURL of ['javascript:alert(1)', 'file:///C:/a.txt', 'mailto:a@example.com']) {
    assert.deepEqual(menu({ linkURL }).labels, ['Back', 'Forward', 'Reload'])
  }
})

test('marked text can be copied and searched; the label is short and keeps its "&"', () => {
  const shown = menu({ selectionText: '  Tom & Jerry\nand a very long tail of words ' })
  assert.deepEqual(shown.labels.slice(0, 2), ['Copy', 'Search for “Tom && Jerry and a very long ta…”'])
  shown.press(shown.labels[1])
  assert.deepEqual(shown.done, ['search Tom & Jerry\nand a very long tail of words'])
})

test('a text field offers the edit commands Chromium allows', () => {
  const shown = menu({ isEditable: true, editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } })
  assert.deepEqual(shown.labels.slice(0, 4), ['Cut', 'Copy', 'Paste', 'Select all'])
  assert.deepEqual(shown.items.slice(0, 4).map((item) => item.enabled), [false, false, true, true])
  shown.press('Paste')
  assert.deepEqual(shown.done, ['edit paste'])
})

test('marked text of a password field is never offered to the search', () => {
  const shown = menu({ isEditable: true, formControlType: 'input-password', selectionText: 'secret' })
  assert.equal(shown.labels.some((label) => label.startsWith('Search')), false)
})

test('a picture gives its address, a picture held inside the page does not', () => {
  assert.equal(menu({ mediaType: 'image', srcURL: 'https://example.com/p.png' }).labels[0], 'Copy picture address')
  assert.equal(menu({ mediaType: 'image', srcURL: 'data:image/png;base64,AAAA' }).labels[0], 'Back')
})

test('with all tabs open no new one is offered', () => {
  const { items } = menu({ linkURL: 'https://example.com/a', selectionText: 'x' }, { canOpenTab: false })
  assert.equal(items[0].enabled, false)
  assert.equal(items.find((item) => item.label?.startsWith('Search'))?.enabled, false)
})
