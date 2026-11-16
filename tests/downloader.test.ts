import assert from 'node:assert/strict'
import { access, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDownloader, type DownloaderDeps } from '../src/main/downloader.ts'
import { checksumFor, EXE_NAME, looksLikeProgram, parseVersion, releaseUrl, sha256, SUMS_NAME } from '../src/main/downloaderModel.ts'
import type { DownloaderState } from '../src/shared/types.ts'

function program(extra = 0): Uint8Array {
  const data = new Uint8Array(4096 + extra)
  data[0] = 0x4d
  data[1] = 0x5a
  return data
}

interface Rig {
  folder: string
  deps: DownloaderDeps
  states: DownloaderState[]
  calls: Array<{ exe: string; args: readonly string[] }>
  urls: string[]
}

async function rig(over: { exe?: Uint8Array; sums?: string; fail?: boolean; version?: string | Error; update?: Error } = {}): Promise<Rig> {
  const folder = await mkdtemp(path.join(tmpdir(), 'brita-dl-'))
  const exe = over.exe ?? program()
  const sums = over.sums ?? `${sha256(exe)}  ${EXE_NAME}\n${'0'.repeat(64)}  other.zip\n`
  const states: DownloaderState[] = []
  const calls: Rig['calls'] = []
  const urls: string[] = []
  const deps: DownloaderDeps = {
    folder,
    base: 'http://test.local/release',
    fetchBytes: async (url) => {
      urls.push(url)
      if (over.fail) throw new Error('offline')
      return url.endsWith(SUMS_NAME) ? new TextEncoder().encode(sums) : exe
    },
    run: async (file, args) => {
      calls.push({ exe: file, args })
      if (args[0] === '-U' && over.update) throw over.update
      if (args[0] === '--version') {
        if (over.version instanceof Error) throw over.version
        return `${over.version ?? '2026.03.17'}\r\n`
      }
      return 'updated'
    },
    report: (state) => states.push(state),
  }
  return { folder, deps, states, calls, urls }
}

const exists = (file: string) => access(file).then(() => true, () => false)

test('checksumFor reads GNU-style lines, with a star or two spaces', () => {
  const hash = 'AB'.repeat(32)
  assert.equal(checksumFor(`${hash}  yt-dlp.exe\n`, 'yt-dlp.exe'), hash.toLowerCase())
  assert.equal(checksumFor(`${hash} *yt-dlp.exe\r\n`, 'yt-dlp.exe'), hash.toLowerCase())
  assert.equal(checksumFor(`${hash}  yt-dlp_x86.exe\n`, 'yt-dlp.exe'), null)
  assert.equal(checksumFor('not a checksum line', 'yt-dlp.exe'), null)
})

test('parseVersion accepts a version and nothing else', () => {
  assert.equal(parseVersion('2026.03.17\r\n'), '2026.03.17')
  assert.equal(parseVersion(''), null)
  assert.equal(parseVersion('ERROR: something went wrong'), null)
  assert.equal(parseVersion('a'.repeat(41)), null)
})

test('looksLikeProgram wants the MZ mark and a real size', () => {
  assert.equal(looksLikeProgram(program()), true)
  assert.equal(looksLikeProgram(new Uint8Array(4096)), false)
  assert.equal(looksLikeProgram(program().slice(0, 100)), false)
})

test('releaseUrl joins the base and the file once', () => {
  assert.equal(releaseUrl('yt-dlp.exe'), 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe')
  assert.equal(releaseUrl('x', 'http://a/b//'), 'http://a/b/x')
})

test('find says missing without a file and fetches nothing', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.find()
  assert.deepEqual(d.state(), { kind: 'missing' })
  assert.equal(d.exePath(), null)
  assert.equal(r.urls.length, 0)
})

test('find reports the version of a helper that is already there', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  await writeFile(path.join(r.folder, EXE_NAME), program())
  const d = createDownloader(r.deps)
  await d.find()
  assert.deepEqual(d.state(), { kind: 'ready', version: '2026.03.17' })
  assert.equal(r.urls.length, 0)
  assert.equal(d.exePath(), path.join(r.folder, EXE_NAME))
})

test('download saves a checked helper, tests it and leaves no temporary file', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.deepEqual(d.state(), { kind: 'ready', version: '2026.03.17' })
  assert.deepEqual(r.states.map((s) => s.kind), ['working', 'ready'])
  assert.deepEqual(await readdir(r.folder), [EXE_NAME])
  assert.deepEqual(r.urls, ['http://test.local/release/SHA2-256SUMS', 'http://test.local/release/yt-dlp.exe'])
})

test('download refuses a file whose fingerprint is wrong and keeps nothing', async (t) => {
  const r = await rig({ sums: `${'1'.repeat(64)}  ${EXE_NAME}\n` })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.equal(d.state().kind, 'error')
  assert.match((d.state() as { message: string }).message, /fingerprint/)
  assert.equal(r.calls.length, 0, 'a file that failed the check is never started')
  assert.equal(await exists(path.join(r.folder, EXE_NAME)), false)
})

test('download refuses a checksum file that does not list the helper', async (t) => {
  const r = await rig({ sums: `${'1'.repeat(64)}  other.zip\n` })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.equal(d.state().kind, 'error')
  assert.equal(r.calls.length, 0)
})

test('download refuses a file that is not a program, even with a matching fingerprint', async (t) => {
  const r = await rig({ exe: new Uint8Array(4096).fill(7) })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.equal(d.state().kind, 'error')
  assert.match((d.state() as { message: string }).message, /not a program/)
  assert.equal(r.calls.length, 0)
})

test('download without a connection gives a plain message', async (t) => {
  const r = await rig({ fail: true })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.deepEqual(d.state(), { kind: 'error', message: 'The downloader could not be fetched. Check your internet connection and try again.', version: null })
  assert.deepEqual(await readdir(r.folder), [])
})

test('download removes a helper that does not report a version', async (t) => {
  const r = await rig({ version: new Error('crash') })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  assert.equal(d.state().kind, 'error')
  assert.deepEqual(await readdir(r.folder), [])
})

test('download does nothing when the helper is ready or busy', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await Promise.all([d.download(), d.download()])
  await d.download()
  assert.equal(r.urls.length, 2, 'one fetch of the checksums and one of the helper')
})

test('update runs only -U and then reads the new version', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  r.calls.length = 0
  await d.update()
  assert.deepEqual(r.calls.map((c) => c.args), [['-U'], ['--version']])
  assert.deepEqual(d.state(), { kind: 'ready', version: '2026.03.17', note: 'Already the newest version.' })
})

test('an update that changes the version says so', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  const run = r.deps.run
  r.deps.run = async (file, args) => (args[0] === '--version' && r.calls.some((c) => c.args[0] === '-U') ? '2026.12.01\n' : run(file, args))
  await d.update()
  assert.deepEqual(d.state(), { kind: 'ready', version: '2026.12.01', note: 'Updated from 2026.03.17.' })
})

test('a failed update keeps the old version on offer', async (t) => {
  const r = await rig({ update: new Error('no network') })
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  await d.update()
  assert.equal(d.state().kind, 'error')
  assert.equal((d.state() as { version: string | null }).version, '2026.03.17')
  await d.update()
  assert.equal(r.calls.filter((c) => c.args[0] === '-U').length, 2, 'it can be tried again')
})

test('update does nothing while the helper is missing', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.update()
  assert.deepEqual(d.state(), { kind: 'missing' })
  assert.equal(r.calls.length, 0)
})

test('the helper is only ever started with a fixed argument', async (t) => {
  const r = await rig()
  t.after(() => rm(r.folder, { recursive: true, force: true }))
  const d = createDownloader(r.deps)
  await d.download()
  await d.update()
  await d.find()
  for (const call of r.calls) assert.ok(['--version', '-U'].includes(call.args[0]) && call.args.length === 1, call.args.join(' '))
})
