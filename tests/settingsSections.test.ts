import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restoredPreferences, searchSettings, SECTIONS, SETTING_INDEX } from '../src/renderer/src/settingsSections.ts'
import type { Preferences } from '../src/shared/types.ts'

const DEFAULTS: Preferences = { startPlaying: false, restartAfter: 3, shuffleAtStart: 'remember', repeatAtStart: 'remember', closeToTray: false, adBlock: true, downloadsAtOnce: 3, downloadMessage: true, homePage: '', autoCollect: false, autoUpdate: false, theme: 'classic', equalLoudness: false }

test('the sections come in the order of the section list, About last', () => {
  assert.deepEqual(SECTIONS.map((section) => section.title), ['General', 'Library', 'Player', 'Downloads', 'Browser', 'Updates', 'About'])
})

test('every choice on the page is restored by exactly one section (Auto collect lives in the Browser only)', () => {
  const restored = SECTIONS.flatMap((section) => section.restores)
  assert.deepEqual([...restored].sort(), Object.keys(DEFAULTS).filter((key) => key !== 'autoCollect').sort())
})

test('every setting in the search belongs to a section and has its own id', () => {
  const ids = SETTING_INDEX.map((entry) => entry.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const entry of SETTING_INDEX) assert.ok(SECTIONS.some((section) => section.id === entry.section), entry.id)
})

test('the search finds a setting by a word of its name, in any case', () => {
  assert.deepEqual(searchSettings('ADS').map((entry) => entry.id), ['setting-adblock'])
  assert.deepEqual(searchSettings('theme').map((entry) => entry.id), ['setting-theme'])
})

test('the search finds by the line and by the section title', () => {
  assert.ok(searchSettings('tray').some((entry) => entry.id === 'setting-close'))
  assert.deepEqual(searchSettings('player shuffle').map((entry) => entry.id), ['setting-shuffle'])
})

test('every word must match; an empty search finds nothing', () => {
  assert.deepEqual(searchSettings('shuffle tray'), [])
  assert.deepEqual(searchSettings('   '), [])
  assert.deepEqual(searchSettings('nothing like this'), [])
})

test('restoring sets back only the named choices', () => {
  const changed: Preferences = { ...DEFAULTS, startPlaying: true, restartAfter: 0, theme: 'pro', adBlock: false }
  const back = restoredPreferences(changed, DEFAULTS, ['startPlaying', 'restartAfter'])
  assert.equal(back.startPlaying, false)
  assert.equal(back.restartAfter, 3)
  assert.equal(back.theme, 'pro')
  assert.equal(back.adBlock, false)
  assert.equal(changed.startPlaying, true, 'the old preferences are not changed')
})
