import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { dataFolder } from '../src/main/dataFolder.ts'

const appData = path.join('C:', 'Users', 'someone', 'AppData', 'Roaming')

test('the default folder named after Kira Music becomes the old Brita Music folder', () => {
  assert.equal(dataFolder(path.join(appData, 'Kira Music'), 'Kira Music', appData), path.join(appData, 'Brita Music'))
})

test('the old folder stays the old folder', () => {
  assert.equal(dataFolder(path.join(appData, 'Brita Music'), 'Kira Music', appData), path.join(appData, 'Brita Music'))
})

test('a folder a check set before is kept', () => {
  const own = path.join('C:', 'Temp', 'brita-app-check', 'userData')
  assert.equal(dataFolder(own, 'Kira Music', appData), own)
})
