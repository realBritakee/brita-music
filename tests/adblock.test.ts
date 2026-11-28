import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAdblock } from '../src/main/adblock.ts'
import { listAddress, listsAreOld, LISTS_MAX_AGE_MS, LISTS_PREFIX } from '../src/main/adblockModel.ts'

const DAY = 24 * 60 * 60 * 1000

/** Stand-in rules: just a name. "fetch" hands out new ones, "attach" and "detach" are written down. */
async function setup(t: { after(fn: () => unknown): void }, saved?: { name: string; daysOld: number }) {
  const folder = await mkdtemp(path.join(tmpdir(), 'brita-adblock-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'engine.bin')
  if (saved !== undefined) {
    await writeFile(file, saved.name)
    const when = new Date(Date.now() - saved.daysOld * DAY)
    await utimes(file, when, when)
  }
  const log: string[] = []
  const net = { fetches: 0, broken: false, gate: Promise.resolve() }
  const adblock = createAdblock<string>({
    file,
    fetchLists: async () => {
      net.fetches++
      await net.gate
      if (net.broken) throw new Error('offline')
      return `fresh ${net.fetches}`
    },
    load: (data) => {
      const name = new TextDecoder().decode(data)
      if (name === 'damaged') throw new Error('cannot read these rules')
      return name
    },
    save: (engine) => new TextEncoder().encode(engine),
    attach: (engine) => log.push(`attach ${engine}`),
    detach: (engine) => log.push(`detach ${engine}`),
    now: () => Date.now(),
    report: () => {},
  })
  return { adblock, file, log, net }
}

test('lists are old after seven days, and when their date lies in the future', () => {
  assert.equal(listsAreOld(1000, 1000 + LISTS_MAX_AGE_MS), false)
  assert.equal(listsAreOld(1000, 1001 + LISTS_MAX_AGE_MS), true)
  assert.equal(listsAreOld(5000, 1000), true)
})

test('only list addresses go to a test server, and only when one is named', () => {
  assert.equal(listAddress(`${LISTS_PREFIX}/easylist/easylist.txt`, undefined), `${LISTS_PREFIX}/easylist/easylist.txt`)
  assert.equal(listAddress(`${LISTS_PREFIX}/easylist/easylist.txt`, 'http://127.0.0.1:1'), 'http://127.0.0.1:1/easylist/easylist.txt')
  assert.equal(listAddress('https://example.com/x.txt', 'http://127.0.0.1:1'), 'https://example.com/x.txt')
})

test('the first start fetches the lists, blocks and saves them', async (t) => {
  const { adblock, file, log, net } = await setup(t)
  await adblock.setEnabled(true)
  assert.equal(net.fetches, 1)
  assert.deepEqual(log, ['attach fresh 1'])
  assert.equal(await readFile(file, 'utf8'), 'fresh 1')
  assert.equal(adblock.state().blocking, true)
  assert.equal(adblock.state().problem, null)
  assert.notEqual(adblock.state().updatedAt, null)
})

test('saved lists younger than seven days are used without fetching', async (t) => {
  const { adblock, log, net } = await setup(t, { name: 'saved', daysOld: 6 })
  await adblock.setEnabled(true)
  assert.equal(net.fetches, 0)
  assert.deepEqual(log, ['attach saved'])
})

test('older lists block at once and are then replaced by new ones', async (t) => {
  const { adblock, log, net } = await setup(t, { name: 'saved', daysOld: 8 })
  await adblock.setEnabled(true)
  assert.equal(net.fetches, 1)
  assert.deepEqual(log, ['attach saved', 'detach saved', 'attach fresh 1'])
})

test('damaged saved lists are fetched again', async (t) => {
  const { adblock, log, net } = await setup(t, { name: 'damaged', daysOld: 0 })
  t.mock.method(console, 'error', () => {})
  await adblock.setEnabled(true)
  assert.equal(net.fetches, 1)
  assert.deepEqual(log, ['attach fresh 1'])
})

test('without internet and without saved lists nothing blocks, and it says so', async (t) => {
  const { adblock, log, net } = await setup(t)
  t.mock.method(console, 'error', () => {})
  net.broken = true
  await adblock.setEnabled(true)
  assert.deepEqual(log, [])
  assert.equal(adblock.state().blocking, false)
  assert.match(adblock.state().problem ?? '', /Nothing is blocked/)
  net.broken = false
  await adblock.update()
  assert.deepEqual(log, ['attach fresh 2'])
  assert.equal(adblock.state().problem, null)
})

test('a failed update keeps the old lists blocking', async (t) => {
  const { adblock, file, log, net } = await setup(t, { name: 'saved', daysOld: 1 })
  t.mock.method(console, 'error', () => {})
  await adblock.setEnabled(true)
  net.broken = true
  await adblock.update()
  assert.deepEqual(log, ['attach saved'])
  assert.match(adblock.state().problem ?? '', /old ones are still used/)
  assert.equal(await readFile(file, 'utf8'), 'saved')
})

test('switching off stops blocking, switching on blocks again with the same lists', async (t) => {
  const { adblock, log, net } = await setup(t, { name: 'saved', daysOld: 1 })
  await adblock.setEnabled(true)
  await adblock.setEnabled(false)
  assert.equal(adblock.state().blocking, false)
  await adblock.setEnabled(true)
  assert.deepEqual(log, ['attach saved', 'detach saved', 'attach saved'])
  assert.equal(net.fetches, 0)
})

test('while it is off nothing is read or fetched, also not on request', async (t) => {
  const { adblock, log, net } = await setup(t)
  await adblock.setEnabled(false)
  await adblock.update()
  assert.equal(net.fetches, 0)
  assert.deepEqual(log, [])
})

test('switching off during a fetch means the new lists do not block', async (t) => {
  const { adblock, log, net } = await setup(t)
  let release = () => {}
  net.gate = new Promise<void>((resolve) => { release = resolve })
  const loading = adblock.setEnabled(true)
  await adblock.setEnabled(false)
  release()
  await loading
  assert.deepEqual(log, [])
  assert.equal(adblock.state().working, false)
})

test('a second request while one is running starts no second fetch', async (t) => {
  const { adblock, net } = await setup(t)
  let release = () => {}
  net.gate = new Promise<void>((resolve) => { release = resolve })
  const first = adblock.setEnabled(true)
  const second = adblock.update()
  release()
  await Promise.all([first, second])
  assert.equal(net.fetches, 1)
})
