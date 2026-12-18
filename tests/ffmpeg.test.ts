import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { sha256 } from '../src/main/downloaderModel.ts'
import { createFfmpeg, extractWithTar, type FfmpegDeps } from '../src/main/ffmpeg.ts'
import { ffmpegUrl, FFMPEG_EXE, FFMPEG_MESSAGES, FFMPEG_SUMS, FFMPEG_ZIP, parseFfmpegVersion } from '../src/main/ffmpegModel.ts'
import type { FfmpegState } from '../src/shared/types.ts'

const TAR = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
const exists = (file: string) => access(file).then(() => true, () => false)

/** A real zip made with Windows' tar, laid out like the official build: `<top>/bin/ffmpeg.exe` plus a file that must stay behind. */
async function makeZip(withProgram = true): Promise<string> {
  const source = await mkdtemp(path.join(tmpdir(), 'brita-ffzip-'))
  const top = path.join(source, 'ffmpeg-master-latest-win64-gpl')
  await mkdir(path.join(top, 'bin'), { recursive: true })
  if (withProgram) await writeFile(path.join(top, 'bin', FFMPEG_EXE), 'MZ fake ffmpeg')
  await writeFile(path.join(top, 'bin', 'ffplay.exe'), 'MZ fake ffplay')
  await writeFile(path.join(top, 'LICENSE.txt'), 'licence')
  const zip = path.join(source, FFMPEG_ZIP)
  execFileSync(TAR, ['-a', '-cf', zip, '-C', source, 'ffmpeg-master-latest-win64-gpl'])
  return zip
}

interface Rig {
  folder: string
  deps: FfmpegDeps
  states: FfmpegState[]
  urls: string[]
}

async function rig(over: { zip?: string; sums?: string; offline?: boolean; version?: string | Error } = {}): Promise<Rig> {
  const folder = await mkdtemp(path.join(tmpdir(), 'brita-ff-'))
  const zip = over.zip ?? (await makeZip())
  const { readFile } = await import('node:fs/promises')
  const sums = over.sums ?? `${sha256(await readFile(zip))}  ${FFMPEG_ZIP}\n${'0'.repeat(64)}  other.zip\n`
  const states: FfmpegState[] = []
  const urls: string[] = []
  const deps: FfmpegDeps = {
    folder,
    base: 'http://test.local/ff',
    fetchText: async (url) => {
      urls.push(url)
      if (over.offline) throw new Error('offline')
      return sums
    },
    fetchToFile: async (url, file) => {
      urls.push(url)
      if (over.offline) throw new Error('offline')
      await copyFile(zip, file)
    },
    extract: extractWithTar,
    run: async () => {
      if (over.version instanceof Error) throw over.version
      return `ffmpeg version ${over.version ?? 'N-123-gabc'} Copyright (c) 2000-2026\r\n`
    },
    report: (state) => states.push(state),
  }
  return { folder, deps, states, urls }
}

test('parseFfmpegVersion reads the first line and nothing else', () => {
  assert.equal(parseFfmpegVersion('ffmpeg version N-123-gabc Copyright (c) 2000\r\nbuilt with gcc'), 'N-123-gabc')
  assert.equal(parseFfmpegVersion('yt-dlp 2026.12.12'), null)
  assert.equal(parseFfmpegVersion(''), null)
})

test('download fetches checksum file and zip, unpacks only ffmpeg.exe and cleans up', async () => {
  const r = await rig()
  const ffmpeg = createFfmpeg(r.deps)
  await ffmpeg.download()
  assert.deepEqual(r.states, [{ kind: 'working' }, { kind: 'ready', version: 'N-123-gabc' }])
  assert.deepEqual(r.urls, [ffmpegUrl(FFMPEG_SUMS, 'http://test.local/ff'), ffmpegUrl(FFMPEG_ZIP, 'http://test.local/ff')])
  assert.equal(ffmpeg.exePath(), path.join(r.folder, FFMPEG_EXE))
  assert.deepEqual(await readdir(r.folder), [FFMPEG_EXE])
  await rm(r.folder, { recursive: true, force: true })
})

test('a zip whose fingerprint differs is thrown away', async () => {
  const r = await rig({ sums: `${'a'.repeat(64)}  ${FFMPEG_ZIP}\n` })
  const ffmpeg = createFfmpeg(r.deps)
  await ffmpeg.download()
  assert.deepEqual(r.states.at(-1), { kind: 'error', message: FFMPEG_MESSAGES.wrongChecksum })
  assert.equal(ffmpeg.exePath(), null)
  assert.deepEqual(await readdir(r.folder), [])
  await rm(r.folder, { recursive: true, force: true })
})

test('a checksum file without the zip is refused', async () => {
  const r = await rig({ sums: `${'a'.repeat(64)}  other.zip\n` })
  await createFfmpeg(r.deps).download()
  assert.deepEqual(r.states.at(-1), { kind: 'error', message: FFMPEG_MESSAGES.wrongChecksum })
  await rm(r.folder, { recursive: true, force: true })
})

test('offline gives the offline message and keeps nothing', async () => {
  const r = await rig({ offline: true })
  await createFfmpeg(r.deps).download()
  assert.deepEqual(r.states.at(-1), { kind: 'error', message: FFMPEG_MESSAGES.offline })
  assert.deepEqual(await readdir(r.folder), [])
  await rm(r.folder, { recursive: true, force: true })
})

test('a zip without ffmpeg.exe inside is refused', async () => {
  const r = await rig({ zip: await makeZip(false) })
  await createFfmpeg(r.deps).download()
  assert.deepEqual(r.states.at(-1), { kind: 'error', message: FFMPEG_MESSAGES.noExtract })
  assert.deepEqual(await readdir(r.folder), [])
  await rm(r.folder, { recursive: true, force: true })
})

test('a program that reports no version is removed', async () => {
  const r = await rig({ version: new Error('does not start') })
  const ffmpeg = createFfmpeg(r.deps)
  await ffmpeg.download()
  assert.deepEqual(r.states.at(-1), { kind: 'error', message: FFMPEG_MESSAGES.noVersion })
  assert.equal(await exists(path.join(r.folder, FFMPEG_EXE)), false)
  assert.equal(ffmpeg.exePath(), null)
  await rm(r.folder, { recursive: true, force: true })
})

test('find: missing, ready and broken', async () => {
  const r = await rig()
  const ffmpeg = createFfmpeg(r.deps)
  await ffmpeg.find()
  assert.deepEqual(ffmpeg.state(), { kind: 'missing' })
  await writeFile(path.join(r.folder, FFMPEG_EXE), 'MZ')
  await ffmpeg.find()
  assert.deepEqual(ffmpeg.state(), { kind: 'ready', version: 'N-123-gabc' })
  const broken = createFfmpeg({ ...r.deps, run: async () => 'not ffmpeg' })
  await broken.find()
  assert.deepEqual(broken.state(), { kind: 'error', message: FFMPEG_MESSAGES.broken })
  await rm(r.folder, { recursive: true, force: true })
})

test('download does nothing when ffmpeg is already ready', async () => {
  const r = await rig()
  const ffmpeg = createFfmpeg(r.deps)
  await ffmpeg.download()
  const before = r.urls.length
  await ffmpeg.download()
  assert.equal(r.urls.length, before)
  await rm(r.folder, { recursive: true, force: true })
})
