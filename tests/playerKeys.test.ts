import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playerKey, type KeyPress } from '../src/renderer/src/playerKeys.ts'

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, ...more })

test('Ctrl and the arrows change the song and the volume', () => {
  assert.equal(playerKey(press('ArrowRight', { ctrlKey: true })), 'next')
  assert.equal(playerKey(press('ArrowLeft', { ctrlKey: true })), 'previous')
  assert.equal(playerKey(press('ArrowUp', { ctrlKey: true })), 'louder')
  assert.equal(playerKey(press('ArrowDown', { ctrlKey: true })), 'quieter')
})

test('arrows seek, M mutes, F sets the heart', () => {
  assert.equal(playerKey(press('ArrowRight')), 'forward')
  assert.equal(playerKey(press('ArrowLeft')), 'back')
  assert.equal(playerKey(press('M')), 'mute')
  assert.equal(playerKey(press('f')), 'favorite')
})

test('other keys and other modifiers stay free', () => {
  assert.equal(playerKey(press('ArrowUp')), null)
  assert.equal(playerKey(press('f', { ctrlKey: true })), null)
  assert.equal(playerKey(press('ArrowLeft', { altKey: true })), null)
  assert.equal(playerKey(press('m', { shiftKey: true })), null)
  assert.equal(playerKey(press('constructor')), null)
})

test('a held key repeats volume and seeking only', () => {
  assert.equal(playerKey(press('ArrowRight', { repeat: true })), 'forward')
  assert.equal(playerKey(press('ArrowRight', { ctrlKey: true, repeat: true })), null)
  assert.equal(playerKey(press('f', { repeat: true })), null)
})
