import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FILE_MESSAGES, startFileDownload, type Fetcher, type FileOutcome } from '../src/main/fileDownload.ts'
import { createSongDownload, type SongDownloadDeps } from '../src/main/songDownload.ts'
import { FILE_TAG, SONG_MESSAGES, streamFailureMessage, TITLE_TAG } from '../src/main/songDownloadModel.ts'
import { sanitizeMediaAction } from '../src/main/mediaActions.ts'
import { createMediaList } from '../src/main/mediaList.ts'
import { createPageCard, type ShownPage } from '../src/main/mediaPage.ts'
import type { MediaPageCard } from '../src/shared/types.ts'
import { isProtectedKeySystem, mediaFrom, mediaKey, MIN_MEDIA_BYTES, safeFileName, type FoundMedia } from '../src/main/mediaModel.ts'

const BIG = String(MIN_MEDIA_BYTES * 4)

/** Waits until `check` holds; fails after two seconds. */
async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 2000) throw new Error('waited too long')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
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
  assert.equal(answer('https://a.example/seg1.m4s', { 'content-type': 'video/iso.segment', 'content-length': BIG }), null)
  assert.equal(answer('https://rr1.googlevideo.com/videoplayback', { 'content-type': 'video/mp4', 'content-length': BIG }), null)
  assert.equal(answer('https://a.example/ad.mp4', { 'content-type': 'video/mp4', 'content-length': '2000' }), null)
  assert.equal(answer('https://a.example/a.mp4', { 'content-type': 'text/html', 'content-length': BIG }), null)
  assert.equal(answer('https://a.example/a.mp4', { 'content-type': 'video/mp4' }, 404), null)
  assert.equal(answer('file:///C:/a.mp4', { 'content-type': 'video/mp4' }), null)
})

test('a stream in pieces is found by its list, and its pieces are not listed', () => {
  const stream = (url: string, type: string) => mediaFrom({ url, statusCode: 200, headers: { 'content-type': type }, resourceType: 'XHR' })
  assert.deepEqual(stream('https://a.example/v/master.m3u8?t=1#x', 'application/vnd.apple.mpegurl'), { url: 'https://a.example/v/master.m3u8?t=1', kind: 'video', ext: 'mp4', size: null, serverName: null, stream: 'hls' })
  assert.equal(stream('https://a.example/v/index', 'application/x-mpegURL')?.stream, 'hls')
  // Wikimedia Commons sends its DASH list as plain XML (2026-12-19); the ending names it.
  assert.equal(stream('https://upload.example/Film.vp9.fmp4.mpd', 'application/xml')?.stream, 'dash')
  assert.equal(stream('https://a.example/manifest', 'application/dash+xml')?.stream, 'dash')
  assert.equal(stream('https://a.example/list.m3u8', 'text/plain')?.stream, 'hls')
  assert.equal(stream('https://a.example/list.m3u8', 'text/html'), null, 'an error page is no list')
  assert.equal(stream('https://rr1.googlevideo.com/list.m3u8', 'application/vnd.apple.mpegurl'), null, 'YouTube has its own button')
  // A piece looks like a whole MP4 file, but a script fetched it.
  const piece = (resourceType: string) => mediaFrom({ url: 'https://a.example/chunk-3-00002.mp4', statusCode: 200, headers: { 'content-type': 'video/mp4', 'content-length': BIG }, resourceType })
  assert.equal(piece('XHR'), null)
  assert.equal(piece('Fetch'), null)
  assert.equal(piece('Media')?.ext, 'mp4', 'a file the page plays as it is is listed')
  assert.equal(piece('Document')?.ext, 'mp4', 'and so is a file opened in a tab')
})

test('a page lists its stream once, a second page its own', () => {
  const list = createMediaList(() => undefined)
  const stream = (url: string): FoundMedia => ({ url, kind: 'video', ext: 'mp4', size: null, serverName: null, stream: 'hls' })
  const page = { tabId: 1, url: 'https://a.example/watch/1', title: 'Film one' }
  const one = list.add(stream('https://cdn.example/master.m3u8'), page)
  assert.notEqual(one, null)
  // The player then fetches the list of one quality: part of the same video.
  assert.equal(list.add(stream('https://cdn.example/1080/index.m3u8'), page), null)
  assert.notEqual(list.add(stream('https://cdn.example/two/master.m3u8'), { ...page, url: 'https://a.example/watch/2', title: 'Film two' }), null)
  assert.deepEqual(list.groups()[0].items.map((item) => [item.name, item.ext, item.stream, item.size]), [['Film one', 'mp4', 'hls', null], ['Film two', 'mp4', 'hls', null]])
  // A plain file of the same page is still listed beside it.
  assert.notEqual(list.add({ url: 'https://a.example/trailer.mp4', kind: 'video', ext: 'mp4', size: 900000, serverName: null }, page), null)
  assert.equal(list.groups()[0].items[2].stream, undefined)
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

test('a collected file leaves the list and stays away while its page plays on; a new visit or another tab lists it again', () => {
  let changes = 0
  const list = createMediaList(() => { changes++ })
  const page = { tabId: 1, url: 'https://a.example/watch/1', title: 'Film' }
  const stream = (url: string): FoundMedia => ({ url, kind: 'video', ext: 'mp4', size: null, serverName: null, stream: 'hls' })
  const one = list.add(stream('https://cdn.example/master.m3u8'), page)!
  const two = list.add(found('https://a.example/trailer.mp4'), page)!
  list.setThumbnail(one, 'data:image/jpeg;base64,AA')
  list.collect([one])
  assert.equal(changes, 4)
  list.collect([one])
  assert.equal(changes, 4, 'collecting it twice changes nothing')
  assert.deepEqual(list.all().map((entry) => entry.id), [two], 'only the collected one is gone')
  assert.equal(list.count(), 1)
  assert.equal(list.pictureOf(1), 'data:image/jpeg;base64,AA', 'the page keeps its picture')
  assert.equal(list.add(stream('https://cdn.example/master.m3u8'), page), null, 'the player asks for its list again')
  assert.equal(list.add(stream('https://cdn.example/1080/index.m3u8'), page), null, 'and for the list of one quality')
  list.clear()
  assert.equal(list.add(stream('https://cdn.example/master.m3u8'), page), null, 'also after "Clear list"')
  list.visited(2)
  assert.equal(list.add(stream('https://cdn.example/master.m3u8'), page), null, 'another tab\'s visit does not count')
  list.visited(1)
  const again = list.add(stream('https://cdn.example/master.m3u8'), page)!
  assert.equal(list.get(again)?.name, 'Film', 'the page loaded anew lists it under its own name')
  list.collect([again])
  assert.notEqual(list.add(stream('https://cdn.example/master.m3u8'), { ...page, tabId: 2 }), null, 'another tab lists it')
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

test('copy protection key systems are told apart from the open one', () => {
  assert.equal(isProtectedKeySystem('com.widevine.alpha'), true)
  assert.equal(isProtectedKeySystem('com.microsoft.playready.recommendation'), true)
  assert.equal(isProtectedKeySystem('com.apple.fps.1_0'), true)
  assert.equal(isProtectedKeySystem(' org.w3.ClearKey '), false, 'Clear Key locks nothing')
  assert.equal(isProtectedKeySystem(''), false)
})

test('a protected page loses its found files and lists nothing more; other pages go on', () => {
  let changes = 0
  const list = createMediaList(() => { changes++ })
  const page = { tabId: 1, url: 'https://films.example/watch/1', title: 'Film' }
  const other = { tabId: 1, url: 'https://films.example/trailers', title: 'Trailers' }
  list.add({ url: 'https://cdn.example/film.mpd', kind: 'video', ext: 'mp4', size: null, serverName: null, stream: 'dash' }, page)
  list.add(found('https://cdn.example/trailer.mp4'), other)
  assert.equal(list.isProtected(1, page.url), false)
  list.markProtected(page)
  list.markProtected(page)
  assert.equal(changes, 3, 'marking twice changes the list once')
  assert.equal(list.isProtected(1, page.url), true)
  assert.equal(list.isProtected(2, page.url), false, 'another tab is not marked')
  assert.deepEqual(list.all().map((entry) => entry.pageUrl), [other.url])
  assert.equal(list.add(found('https://cdn.example/film-part.mp4'), page), null)
  list.clear()
  assert.equal(list.isProtected(1, page.url), true, 'clearing the list keeps the mark')
})

test('the menu head says when the shown page is protected', () => {
  const card = createPageCard({
    shown: () => ({ tabId: 3, url: 'https://films.example/watch/1', title: 'Film' }),
    tabPicture: () => null,
    isProtected: (tabId, url) => tabId === 3 && url === 'https://films.example/watch/1',
    fetchPicture: async () => null,
    report: () => undefined,
  })
  assert.deepEqual(card.card(), { title: 'Film', picture: null, protected: true })
})

test('the menu head names the shown page and shows its picture, a YouTube video its own picture fetched once', async () => {
  let page: ShownPage | null = null
  let tabPicture: string | null = null
  const fetched: string[] = []
  const reports: MediaPageCard[] = []
  const card = createPageCard({
    shown: () => page,
    tabPicture: () => tabPicture,
    isProtected: () => false,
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
    queueDone: () => undefined,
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

test('a found stream is saved by the helper as one MP4, named after its page', async () => {
  const calls: string[][] = []
  const remembered: string[] = []
  let printOut: (line: string) => void = () => undefined
  let end: (result: { code: number | null; stderr: string }) => void = () => undefined
  const deps: SongDownloadDeps = {
    helper: () => 'C:\\yt-dlp.exe',
    ffmpeg: () => null,
    currentUrl: () => '',
    pageTitle: () => '',
    musicFolder: () => null,
    videoFolder: () => null,
    tempFolder: await mkdtemp(path.join(os.tmpdir(), 'brita-stream-')),
    start: (_exe, args, onLine) => {
      calls.push([...args])
      printOut = onLine
      return { ended: new Promise((resolve) => { end = resolve }), stop: () => end({ code: null, stderr: '' }) }
    },
    report: () => undefined,
    reportList: () => undefined,
    saved: () => undefined,
    queueDone: () => undefined,
    remember: (file) => { remembered.push(file) },
    sourceOf: () => null,
    replaceFile: async () => undefined,
    startFile: () => { throw new Error('a stream is not fetched as a file') },
  }
  const downloads = createSongDownload(deps)
  const request = { url: 'https://cdn.example/master.m3u8', referer: 'https://a.example/', name: 'Film 100%', folder: path.join(deps.tempFolder, 'Videos', 'Kira') }
  assert.match(downloads.addStream(request) ?? '', /ffmpeg/, 'the pieces need ffmpeg')
  deps.ffmpeg = () => 'C:\\ffmpeg.exe'
  await mkdir(path.dirname(request.folder), { recursive: true })
  assert.equal(downloads.addStream(request), null)
  assert.equal(downloads.addStream(request), null, 'a second click while it runs adds nothing')
  await until(() => calls.length === 1)
  const args = calls[0]
  const after = (flag: string) => args[args.indexOf(flag) + 1]
  assert.equal(after('--referer'), 'https://a.example/')
  assert.equal(after('-o'), 'Film 100%%.%(ext)s')
  assert.equal(after('--merge-output-format'), 'mp4')
  assert.equal(after('--ffmpeg-location'), 'C:\\ffmpeg.exe')
  assert.equal(args.at(-1), request.url)
  printOut(`${TITLE_TAG}|master`)
  assert.equal(downloads.list()[0].name, 'Film 100%.mp4', 'the list\'s own title does not rename it')
  const file = path.join(request.folder, 'Film 100%.mp4')
  printOut(`${FILE_TAG}|${file}`)
  end({ code: 0, stderr: '' })
  await until(() => downloads.list()[0].status === 'done')
  assert.equal(downloads.fileOf(downloads.list()[0].id), file)
  assert.equal(downloads.list()[0].name, 'Film 100%.mp4', 'saved, it keeps its ending, as found files do')
  assert.equal(downloads.list()[0].again, undefined, 'it cannot be fetched again')
  assert.deepEqual(remembered, [], 'and its address is not kept for that')

  assert.equal(downloads.addStream({ ...request, url: 'https://cdn.example/gone.m3u8' }), null)
  await until(() => calls.length === 2)
  end({ code: 1, stderr: 'ERROR: unable to download video data: HTTP Error 403: Forbidden' })
  await until(() => downloads.list()[1].status === 'failed')
  assert.equal(downloads.list()[1].message, SONG_MESSAGES.streamRefused, 'a refusal says so in plain words, and is not tried again')
  assert.equal(streamFailureMessage('ERROR: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>'), SONG_MESSAGES.streamNetwork)
  assert.equal(streamFailureMessage('ERROR: This video is DRM protected'), SONG_MESSAGES.streamFailed)
  await rm(deps.tempFolder, { recursive: true, force: true })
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
