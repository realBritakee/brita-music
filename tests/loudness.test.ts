import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLoudness, gainFor, parseLoudness, sanitizeLoudness, TARGET_LUFS, type LoudMap, type LoudnessDeps } from '../src/main/loudness.ts'

const SUMMARY = `[Parsed_ebur128_0 @ 000] Summary:

  Integrated loudness:
    I:          -8.0 LUFS
    Threshold: -18.1 LUFS

  Loudness range:
    LRA:         3.1 LU
`

function deps(over: Partial<LoudnessDeps> = {}): LoudnessDeps {
  return {
    load: async () => ({}),
    save: async () => {},
    stamp: async () => ({ size: 10, mtimeMs: 1 }),
    tagGain: async () => null,
    ffmpeg: () => 'ffmpeg.exe',
    run: async () => SUMMARY,
    songs: () => [],
    ...over,
  }
}

const near = (value: number, wanted: number): void => assert.ok(Math.abs(value - wanted) < 0.001, `${value} is not ${wanted}`)

test('loudness: the summary of ffmpeg is read', () => {
  assert.equal(parseLoudness(SUMMARY), -8)
  assert.equal(parseLoudness('nothing here'), null)
})

test('loudness: a loud song is turned down, a quiet one stays as it is', () => {
  near(gainFor(TARGET_LUFS + 6), 10 ** (-6 / 20))
  assert.equal(gainFor(TARGET_LUFS), 1)
  assert.equal(gainFor(-30), 1)
})

test('loudness: a ReplayGain tag is used and ffmpeg is not started', async () => {
  let runs = 0
  const loudness = createLoudness(deps({ tagGain: async () => -10, run: async () => { runs++; return SUMMARY } }))
  near(await loudness.gain('C:\\m\\a.mp3'), gainFor(-8))
  assert.equal(runs, 0)
})

test('loudness: a song is measured once, and again only when the file changes', async () => {
  let runs = 0
  let size = 10
  const loudness = createLoudness(deps({ stamp: async () => ({ size, mtimeMs: 1 }), run: async () => { runs++; return SUMMARY } }))
  await Promise.all([loudness.gain('C:\\m\\a.mp3'), loudness.gain('C:\\m\\A.mp3')])
  near(await loudness.gain('C:\\m\\a.mp3'), gainFor(-8))
  assert.equal(runs, 1)
  size = 11
  await loudness.gain('C:\\m\\a.mp3')
  assert.equal(runs, 2)
})

test('loudness: without ffmpeg or after a failure the volume stays', async () => {
  assert.equal(await createLoudness(deps({ ffmpeg: () => null })).gain('C:\\m\\a.mp3'), 1)
  let runs = 0
  const broken = createLoudness(deps({ run: async () => { runs++; throw new Error('broken') } }))
  assert.equal(await broken.gain('C:\\m\\a.mp3'), 1)
  assert.equal(await broken.gain('C:\\m\\a.mp3'), 1)
  assert.equal(runs, 1)
})

test('loudness: switched on, the whole library is measured one song at a time', async () => {
  const measured: string[] = []
  let running = 0
  let most = 0
  const run: LoudnessDeps['run'] = async (_exe, args) => {
    most = Math.max(most, ++running)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running--
    measured.push(args[3])
    return SUMMARY
  }
  const loudness = createLoudness(deps({ run, songs: () => ['a', 'b', 'c'] }))
  loudness.setEnabled(true)
  loudness.wake()
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.deepEqual(measured, ['a', 'b', 'c'])
  assert.equal(most, 1)
})

/** An ffmpeg that takes a moment, and what it was asked to do. */
function slowRun() {
  const seen = { measured: [] as string[], most: 0 }
  let running = 0
  const run: LoudnessDeps['run'] = async (_exe, args) => {
    seen.measured.push(args[3])
    seen.most = Math.max(seen.most, ++running)
    // Far longer than the asking below takes, also with the coarse timers of Windows.
    await new Promise((resolve) => setTimeout(resolve, 200))
    running--
    return SUMMARY
  }
  return { seen, run }
}

/** Long enough for an asked song to reach its turn. */
const moment = (): Promise<void> => new Promise((resolve) => setImmediate(() => setImmediate(resolve)))

test('loudness: quick skipping measures one song at a time and leaves out the skipped ones', async () => {
  const { seen, run } = slowRun()
  const loudness = createLoudness(deps({ run }))
  const asked: Promise<number>[] = []
  for (const file of ['a', 'b', 'c', 'd']) {
    asked.push(loudness.gain(file))
    await moment()
  }
  const gains = await Promise.all(asked)
  assert.equal(seen.most, 1)
  assert.deepEqual(seen.measured, ['a', 'd'])
  assert.deepEqual(gains.slice(1, 3), [1, 1], 'a skipped song is not waited for')
  near(gains[3], gainFor(-8))
})

test('loudness: the playing song goes before the next one and before the rest of the library', async () => {
  const { seen, run } = slowRun()
  const loudness = createLoudness(deps({ run, songs: () => ['l1', 'l2'] }))
  loudness.setEnabled(true)
  await moment()
  const next = loudness.gain('next', true)
  await moment()
  const playing = loudness.gain('playing')
  await Promise.all([next, playing])
  await new Promise((resolve) => setTimeout(resolve, 500))
  assert.equal(seen.most, 1)
  assert.deepEqual(seen.measured, ['l1', 'playing', 'next', 'l2'])
})

test('loudness: a song looked at ahead of time keeps its turn when it starts to play', async () => {
  const { seen, run } = slowRun()
  const loudness = createLoudness(deps({ run }))
  const first = loudness.gain('a')
  await moment()
  const ahead = loudness.gain('b', true)
  await moment()
  const playing = loudness.gain('b')
  const after = loudness.gain('c', true)
  near(await playing, gainFor(-8))
  await Promise.all([first, ahead, after])
  assert.deepEqual(seen.measured, ['a', 'b', 'c'])
  assert.equal(seen.most, 1)
})

test('loudness: only whole entries of the saved file are kept', () => {
  const good: LoudMap = { 'c:\\a.mp3': { size: 1, mtimeMs: 2, lufs: -9 } }
  assert.deepEqual(sanitizeLoudness({ songs: { ...good, 'c:\\b.mp3': { size: 1 }, 'c:\\c.mp3': null } }), good)
  assert.deepEqual(sanitizeLoudness('nonsense'), {})
})
