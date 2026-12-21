import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDeck, type DeckElement } from '../src/renderer/src/deck.ts'

function fake() {
  const listeners = new Map<string, Array<() => void>>()
  return {
    src: '', preload: '', hidden: false as boolean, volume: 1, muted: false as boolean, readyState: 0, error: null as unknown, paused: false as boolean,
    addEventListener(type: string, listener: () => void) { listeners.set(type, [...(listeners.get(type) ?? []), listener]) },
    removeAttribute() { this.src = '' },
    load() { this.readyState = 0 },
    pause() { this.paused = true },
    fire(type: string) { for (const listener of listeners.get(type) ?? []) listener() },
  } satisfies DeckElement & Record<string, unknown>
}

test('a prepared song takes over with the same volume, and the old element lets go of its file', () => {
  const first = fake()
  const second = fake()
  const deck = createDeck(first, second)
  assert.equal(second.hidden, true)
  first.src = 'a'
  first.volume = 0.3
  first.muted = true
  deck.prepare('b')
  second.readyState = 4
  assert.equal(deck.takeOver('b'), true)
  assert.equal(deck.current(), second)
  assert.deepEqual([second.hidden, second.volume, second.muted], [false, 0.3, true])
  assert.deepEqual([first.hidden, first.paused, first.src], [true, true, ''])
  assert.equal(deck.holds('b'), false)
})

test('another song, a song still loading or a broken one is not taken over', () => {
  const first = fake()
  const second = fake()
  const deck = createDeck(first, second)
  deck.prepare('b')
  second.readyState = 4
  assert.equal(deck.takeOver('c'), false)
  second.readyState = 1
  assert.equal(deck.takeOver('b'), false)
  second.readyState = 4
  second.error = {}
  assert.equal(deck.takeOver('b'), false)
  assert.equal(deck.current(), first)
  deck.drop()
  assert.equal(second.src, '')
})

test('only the element in use is heard', () => {
  const first = fake()
  const second = fake()
  const deck = createDeck(first, second)
  let heard = 0
  deck.on('ended', () => { heard++ })
  second.fire('ended')
  assert.equal(heard, 0)
  first.fire('ended')
  assert.equal(heard, 1)
})
