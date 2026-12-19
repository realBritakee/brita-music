import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FILE_MESSAGES, startFileDownload, type Fetcher, type FileOutcome } from '../src/main/fileDownload.ts'
import { createSongDownload, type SongDownloadDeps } from '../src/main/songDownload.ts'
import { sanitizeMediaAction } from '../src/main/mediaActions.ts'
import { createMediaList } from '../src/main/mediaList.ts'
import { createPageCard, type ShownPage } from '../src/main/mediaPage.ts'
import type { MediaPageCard } from '../src/shared/types.ts'
import { mediaFrom, mediaKey, MIN_MEDIA_BYTES, safeFileName, type FoundMedia } from '../src/main/mediaModel.ts'

const BIG = String(MIN_MEDIA_BYTES * 4)
const answer = (url: string, headers: Record<string, string>, statusCode = 200) => mediaFrom({ url, statusCode, headers })

test('video and audio files are found by their type', () => {
  assert.deepEqual(answer('https://a.example/x/stream?id=1#t=5', { 'Content-Type': 'video/mp4', 'Content-Length': BIG }), { url: 'https://a.example/x/stream?id=1', kind: 'video', ext: 'mp4', size: Number(BIG), serverName: null })
  assert.equal(answer('https://a.example/s', { 'content-type': 'audio/mpeg; charset=x', 'content-length': BIG })?.ext, 'mp3')
  assert.equal(answer('https://a.example/film.webm', { 'content-type': 'application/octet-stream', 'content-length': BIG })?.kind, 'video')
})

test('a part answer reports the size of the whole file', () => {
  assert.equal(answer('https://a.example/a.mp4', { 'content-type': 'video/mp4', 'content-length': '100', 'content-range': `bytes 0-99/${BIG}` }, 206)?.size, Number(BIG))
})

test('of a repeated header the first one counts', () => {
  const twice = answer('https://a.example/a', { 'content-type': 'video/mp4\ntext/html', 'content-length': `${BIG}\n${BIG}` })
  assert.deepEqual([twice?.ext, twice?.size], ['mp4', Number(BIG)])
})

test('pieces of streams, small files, pages and other addresses are not listed', () => {
  assert.equal(answer('https://a.example/seg1.ts', { 'content-type': 'video/mp2t', 'content-length': BIG }), null)
  assert.equal(answer('https://a.example/list.m3u8', { 'content-type': 'application/vnd.apple.mpegurl' }), null)
  assert.equal(answer('https://rr1.googlevideo.com/videoplayback', { 'content-type': 'video/mp4', 'content-length': BIG }), null)
  assert.equal(answer('https://a.example/ad.mp4', { 'content-type': 'video/mp4', 'content-length': '2000' }), null)
  assert.equal(answer('https://a.example/a.mp4', { 'content-type': 'text/html', 'content-length': BIG }), null)
  assert.equal(answer('https://a.example/a.mp4', { 'content-type': 'video/mp4' }, 404), null)
  assert.equal(answer('file:///C:/a.mp4', { 'content-type': 'video/mp4' }), null)
})

test('names are made safe for Windows', () => {
  assert.equal(safeFileName('Doctor Who - S4:E2 - "Pompeji" <2008>?'), 'Doctor Who - S4 E2 - Pompeji 2008')
  assert.equal(safeFileName('..\\..\\evil. '), '.. .. evil')
  assert.equal(safeFileName('CON'), 'CON file')
  assert.equal(safeFileName(' /// '), '')
  assert.equal(answer('https://a.example/d', { 'content-type': 'video/mp4', 'content-disposition': "attachment; filename*=UTF-8''Gr%C3%BC%C3%9Fe.mp4" })?.serverName, 'Grüße')
})

const found = (url: string, size: number | null = 900000): FoundMedia => ({ url, kind: 'video', ext: 'mp4', size, serverName: null })

test('the list keeps files by tab, once each, until it is cleared', () => {
  let changes = 0
  const list = createMediaList(() => { changes++ })
  const one = list.add(found('https://a.example/v?token=1'), { tabId: 1, url: 'https://a.example/1', title: 'Episode 1' })
  assert.equal(list.add(found('https://a.example/v?token=2'), { tabId: 1, url: 'https://a.example/1', title: 'Episode 1' }), null)
  assert.equal(list.get(one!)?.url, 'https://a.example/v?token=2')
  list.add(found('https://a.example/w', 700000), { tabId: 2, url: 'https://a.example/2', title: 'Episode 2' })
  // The same tab on its next page: the earlier file stays.
  list.add(found('https://a.example/x', 800000), { tabId: 1, url: 'https://a.example/3', title: 'Episode 1' })
  assert.deepEqual(list.groups().map((group) => [group.title, group.items.map((item) => item.name)]), [['Episode 1', ['Episode 1', 'Episode 1 (2)']], ['Episode 2', ['Episode 2']]])
  assert.equal(changes, 3)
  assert.equal(list.pictureOf(1), null)
  list.setThumbnail(one!, 'data:image/jpeg;base64,AA')
  assert.equal(list.pictureOf(1), 'data:image/jpeg;base64,AA', 'a tab shows the picture of its found file')
  assert.equal(list.pictureOf(2), null)
  list.clear()
  assert.deepEqual(list.groups(), [])
})

test('a late page title names the file, unless the person renamed it', () => {
  const list = createMediaList(() => undefined)
  const page = { tabId: 1, url: 'https://a.example/1', title: '' }
  const first = list.add(found('https://a.example/a', 600000), page)!
  const second = list.add(found('https://a.example/b', 700000), page)!
  list.rename(second, 'My: name?')
  list.rename(second, '   ')
  list.retitle(1, page.url, 'The real title')
  assert.equal(list.get(first)?.name, 'The real title')
  assert.equal(list.get(second)?.name, 'My name')
  assert.equal(mediaKey({ url: 'https://a.example/a?x=1', size: null }), 'https://a.example/a?x=1')
})

test('the menu head names the shown page and shows its picture, a YouTube video its own picture fetched once', async () => {
  let page: ShownPage | null = null
  let tabPicture: string | null = null
  const fetched: string[] = []
  const reports: MediaPageCard[] = []
  const card = createPageCard({
    shown: () => page,
    tabPicture: () => tabPicture,
    fetchPicture: async (address) => {
      fetched.push(address)
      return 'data:image/jpeg;base64,YT'
    },
    report: (next) => reports.push(next),
  })
  assert.deepEqual(card.card(), { title: 'Browser', picture: null })
  page = { tabId: 1, url: 'https://site.example/ep1', title: 'Episode 1' }
  assert.deepEqual(card.card(), { title: 'Episode 1', picture: null })
  tabPicture = 'data:image/jpeg;base64,EP'
  card.refresh()
  card.refresh()
  assert.deepEqual(reports, [{ title: 'Episode 1', picture: 'data:image/jpeg;base64,EP' }], 'the menu hears only of a change')
  tabPicture = null
  page = { tabId: 2, url: 'https://www.youtube.com/watch?v=bbbbbbbbbb1', title: '(3) My song - YouTube' }
  card.refresh()
  await new Promise((resolve) => setTimeout(resolve, 10))
  card.card()
  assert.deepEqual(fetched, ['https://i.ytimg.com/vi/bbbbbbbbbb1/mqdefault.jpg'])
  assert.deepEqual(reports.at(-1), { title: 'My song', picture: 'data:image/jpeg;base64,YT' })
})

test('only well-formed menu requests are accepted', () => {
  assert.deepEqual(sanitizeMediaAction({ type: 'collect', id: 2, url: 'file:///x' }), { type: 'collect', id: 2 })
  assert.deepEqual(sanitizeMediaAction({ type: 'rename', id: 2, name: 'x' }), { type: 'rename', id: 2, name: 'x' })
  assert.deepEqual(sanitizeMediaAction({ type: 'collect-all' }), { type: 'collect-all' })
  assert.deepEqual(sanitizeMediaAction({ type: 'collect-page', url: 'https://evil.example' }), { type: 'collect-page' })
  assert.equal(sanitizeMediaAction({ type: 'download', id: 2 }), null, 'found files are no longer saved from the menu itself')
  assert.equal(sanitizeMediaAction({ type: 'download-all' }), null)
  assert.equal(sanitizeMediaAction({ type: 'rename', id: 2 }), null)
  assert.equal(sanitizeMediaAction({ type: 'copy', id: '2' }), null)
  assert.equal(sanitizeMediaAction({ type: 'open', id: 2 }), null)
  assert.equal(sanitizeMediaAction(null), null)
})

test('found files share the download list and its places', async () => {
  const running: Array<{ folder: string; end(outcome: FileOutcome | null): void }> = []
  const deps: SongDownloadDeps = {
    helper: () => null,
    ffmpeg: () => null,
    currentUrl: () => '',
    pageTitle: () => '',
    musicFolder: () => null,
    videoFolder: () => null,
    tempFolder: path.join(os.tmpdir(), 'brita-media-none'),
    start: () => { throw new Error('no helper is needed for a file') },
    report: () => undefined,
    reportList: () => undefined,
    saved: () => undefined,
    remember: () => undefined,
    sourceOf: () => null,
    replaceFile: async () => undefined,
    startFile: (request) => {
      let end: (outcome: FileOutcome | null) => void = () => undefined
      const ended = new Promise<FileOutcome | null>((resolve) => { end = resolve })
      running.push({ folder: request.folder, end })
      return { ended, stop: () => end(null) }
    },
  }
  const downloads = createSongDownload(deps)
  downloads.setLimit(1)
  const request = (url: string, folder: string | null) => ({ url, referer: 'https://a.example/', name: 'Film', ext: 'mp4', folder })
  const first = downloads.addFile(request('https://a.example/1', 'C:\\Videos'))
  const second = downloads.addFile(request('https://a.example/2', 'C:\\Videos'))
  // A sound file has no place without a music folder.
  await downloads.addFile(request('https://a.example/3', null))
  assert.deepEqual(downloads.list().map((item) => item.status), ['downloading', 'waiting', 'failed'])
  running[0].end({ status: 'done', file: 'C:\\Videos\\Film.mp4', already: false })
  await first
  assert.deepEqual(downloads.list().map((item) => item.status), ['done', 'downloading', 'failed'])
  assert.equal(downloads.fileOf(downloads.list()[0].id), 'C:\\Videos\\Film.mp4')
  downloads.cancel(downloads.list()[1].id)
  await second
  assert.deepEqual(downloads.list().map((item) => item.status), ['done', 'failed'])
})

const BODY = Buffer.alloc(300000, 7)

async function site(): Promise<{ url: string; referers: string[]; close(): void }> {
  const referers: string[] = []
  const server = http.createServer((request, response) => {
    referers.push(request.headers.referer ?? '')
    if (request.url === '/no') {
      response.writeHead(403)
      response.end()
      return
    }
    if (request.url === '/page') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end('<p>log in</p>')
      return
    }
    response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': BODY.length })
    if (request.url === '/slow') response.write(BODY.subarray(0, 1000))
    else response.end(BODY)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, referers, close: () => { server.closeAllConnections(); server.close() } }
}

const fetcher: Fetcher = (url, init) => fetch(url, init)

test('a file is saved whole, never over another one', async () => {
  const server = await site()
  const folder = await mkdtemp(path.join(os.tmpdir(), 'brita-media-'))
  try {
    const request = { url: `${server.url}/v`, referer: `${server.url}/`, folder: path.join(folder, 'new'), name: 'Film', ext: 'mp4' }
    const first = await startFileDownload(fetcher, request, () => undefined).ended
    assert.deepEqual(first, { status: 'done', file: path.join(folder, 'new', 'Film.mp4'), already: false })
    assert.equal((await readFile(path.join(folder, 'new', 'Film.mp4'))).length, BODY.length)
    assert.equal(server.referers[0], `${server.url}/`)
    // The same file again: nothing is written.
    assert.deepEqual(await startFileDownload(fetcher, request, () => undefined).ended, { status: 'done', file: path.join(folder, 'new', 'Film.mp4'), already: true })
    // Another file under that name gets a number.
    await writeFile(path.join(folder, 'new', 'Film.mp4'), 'other')
    const third = await startFileDownload(fetcher, request, () => undefined).ended
    assert.equal(third?.status === 'done' && path.basename(third.file), 'Film (2).mp4')
    assert.equal(await readFile(path.join(folder, 'new', 'Film.mp4'), 'utf8'), 'other')
    assert.deepEqual((await readdir(path.join(folder, 'new'))).sort(), ['Film (2).mp4', 'Film.mp4'])
  } finally {
    server.close()
    await rm(folder, { recursive: true, force: true })
  }
})

test('a refusal says why, and a stopped download leaves nothing', async () => {
  const server = await site()
  const folder = await mkdtemp(path.join(os.tmpdir(), 'brita-media-'))
  try {
    const request = (route: string) => ({ url: `${server.url}${route}`, referer: `${server.url}/`, folder, name: 'Film', ext: 'mp4' })
    for (const route of ['/no', '/page']) {
      assert.deepEqual(await startFileDownload(fetcher, request(route), () => undefined).ended, { status: 'failed', message: FILE_MESSAGES.refused })
    }
    const slow = startFileDownload(fetcher, request('/slow'), () => undefined)
    await new Promise((resolve) => setTimeout(resolve, 200))
    slow.stop()
    assert.equal(await slow.ended, null)
    assert.deepEqual(await readdir(folder), [])
  } finally {
    server.close()
    await rm(folder, { recursive: true, force: true })
  }
})
