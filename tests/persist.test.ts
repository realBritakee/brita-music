import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { loadFavorites, saveFavorites } from '../src/main/persist.ts'

const realRename = fs.rename

/** Makes the first `failures` renames fail with `code`, as Windows does while another program holds the file. */
function failingRename(t: TestContext, code: string, failures: number): () => number {
  const mocked = t.mock.method(fs, 'rename', async (from: string, to: string) => {
    if (mocked.mock.callCount() < failures) throw Object.assign(new Error(`${code}: rename`), { code })
    await realRename(from, to)
  })
  // The app imports `rename` by name; this hands that import the mock, and afterwards the real one again.
  syncBuiltinESMExports()
  t.after(() => {
    mocked.mock.restore()
    syncBuiltinESMExports()
  })
  return () => mocked.mock.callCount()
}

async function temporaryFile(t: TestContext): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'brita-persist-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  return path.join(folder, 'favorites.json')
}

for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
  test(`a save whose rename fails with ${code} is tried again and is not lost`, async (t) => {
    const file = await temporaryFile(t)
    const calls = failingRename(t, code, 2)
    await saveFavorites(file, ['a.mp3'])
    assert.equal(calls(), 3)
    assert.deepEqual(await loadFavorites(file), ['a.mp3'])
  })
}

test('a rename that keeps failing is given up after six tries, and the error reaches the caller', async (t) => {
  const file = await temporaryFile(t)
  const calls = failingRename(t, 'EPERM', Infinity)
  await assert.rejects(saveFavorites(file, ['a.mp3']), { code: 'EPERM' })
  assert.equal(calls(), 6)
})

test('any other rename error is not tried again', async (t) => {
  const file = await temporaryFile(t)
  const calls = failingRename(t, 'ENOSPC', Infinity)
  await assert.rejects(saveFavorites(file, ['a.mp3']), { code: 'ENOSPC' })
  assert.equal(calls(), 1)
})
