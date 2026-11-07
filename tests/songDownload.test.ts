import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSongDownload, type SongDownloadDeps } from '../src/main/songDownload.ts'
import { downloadArgs, failureMessage, FILE_TAG, parseOutputLine, PROGRESS_TAG, SONG_MESSAGES, songName, TITLE_TAG, videoLink } from '../src/main/songDownloadModel.ts'
import type { SongDownloadState } from '../src/shared/types.ts'

const ID = 'jNQXAC9IVRw'
const LINK = `https://www.youtube.com/watch?v=${ID}`

test('videoLink accepts one video in every usual form and rebuilds a clean address', () => {
  assert.equal(videoLink(LINK), LINK)
  assert.equal(videoLink(`https://youtube.com/watch?v=${ID}&list=PLabc&t=42s&index=3`), LINK)
  assert.equal(videoLink(`https://m.youtube.com/watch?v=${ID}`), LINK)
  assert.equal(videoLink(`https://music.youtube.com/watch?v=${ID}`), LINK)
  assert.equal(videoLink(`https://youtu.be/${ID}?si=xyz`), LINK)
  assert.equal(videoLink(`https://www.youtube.com/shorts/${ID}`), LINK)
  assert.equal(videoLink(`https://www.youtube.com/live/${ID}?feature=share`), LINK)
})

test('videoLink refuses everything that is not one YouTube video', () => {
  const refused = [
    'https://www.youtube.com/', 'https://www.youtube.com/results?search_query=cats', 'https://www.youtube.com/playlist?list=PLabc',
    'https://www.youtube.com/@someone', 'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${ID}extra`, `https://youtube.com.evil.example/watch?v=${ID}`, `https://evil.example/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`, `file:///C:/watch?v=${ID}`, `javascript:alert('${ID}')`, `ftp://youtube.com/watch?v=${ID}`,
    '--exec', '-o', '', 'not a link', `https://youtu.be/`, `https://youtu.be/${ID}x`,
  ]
  for (const address of refused) assert.equal(videoLink(address), null, address)
  for (const value of [undefined, null, 42, {}, []]) assert.equal(videoLink(value), null)
})

test('downloadArgs is a fixed list: one video, M4A audio, never overwriting, the link last after "--"', () => {
  const args = downloadArgs('C:\\Music\\Downloads', 'C:\\Data\\tmp', LINK)
  assert.equal(args[args.length - 1], LINK)
  assert.equal(args[args.length - 2], '--')
  for (const wanted of ['--ignore-config', '--no-playlist', '--no-overwrites', '--windows-filenames']) assert.ok(args.includes(wanted), wanted)
  assert.equal(args[args.indexOf('-f') + 1], 'bestaudio[ext=m4a]')
  assert.equal(args[args.indexOf('--encoding') + 1], 'utf-8')
  assert.ok(args.includes('home:C:\\Music\\Downloads') && args.includes('temp:C:\\Data\\tmp'))
  assert.equal(args[args.indexOf('-o') + 1], '%(title)s.%(ext)s')
  assert.ok(!args.includes('-x') && !args.includes('--yes-playlist') && !args.includes('--force-overwrites'))
  // Only the link is a free value, and it is a rebuilt, checked address.
  assert.equal(args.filter((arg) => arg.includes('youtube.com')).length, 1)
})

test('parseOutputLine reads progress, title and file lines and ignores the rest', () => {
  assert.deepEqual(parseOutputLine(`${TITLE_TAG}|Me at the zoo\r`), { kind: 'title', title: 'Me at the zoo' })
  assert.deepEqual(parseOutputLine(`${TITLE_TAG}|A | B | C`), { kind: 'title', title: 'A | B | C' })
  assert.deepEqual(parseOutputLine(`${FILE_TAG}|C:\\Music\\Downloads\\Me at the zoo.m4a`), { kind: 'file', file: 'C:\\Music\\Downloads\\Me at the zoo.m4a' })
  assert.equal(parseOutputLine(`${FILE_TAG}|`), null)
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|150|300|NA`), { kind: 'progress', percent: 50 })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|150|NA|600`), { kind: 'progress', percent: 25 })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|NA|NA|NA`), { kind: 'progress', percent: null })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|10|0|NA`), { kind: 'progress', percent: null })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|400|300|NA`), { kind: 'progress', percent: 99 })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|finished|300|300|NA`), { kind: 'progress', percent: 100 })
  for (const other of ['[download] 50%', 'WARNING: something', '', 'BRITA-OTHER|1']) assert.equal(parseOutputLine(other), null)
})

test('failureMessage turns the helper\'s last error into plain words', () => {
  const error = (text: string) => `WARNING: x\nERROR: [youtube] ${ID}: ${text}\n`
  assert.equal(failureMessage(error('Requested format is not available. Use --list-formats')), SONG_MESSAGES.noM4a)
  assert.equal(failureMessage(error('Sign in to confirm you\u2019re not a bot')), SONG_MESSAGES.ageOrLogin)
  assert.equal(failureMessage(error('Sign in to confirm your age')), SONG_MESSAGES.ageOrLogin)
  assert.equal(failureMessage(error('Private video. Sign in if you\'ve been granted access')), SONG_MESSAGES.ageOrLogin)
  assert.equal(failureMessage(error('Video unavailable')), SONG_MESSAGES.unavailable)
  assert.equal(failureMessage(error('The uploader has not made this video available in your country')), SONG_MESSAGES.unavailable)
  assert.equal(failureMessage('ERROR: unable to download video data: HTTP Error 403: Forbidden'), SONG_MESSAGES.blocked)
  assert.equal(failureMessage('ERROR: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>'), SONG_MESSAGES.network)
  assert.equal(failureMessage('ERROR: something nobody has seen before'), SONG_MESSAGES.generic)
  assert.equal(failureMessage(''), SONG_MESSAGES.generic)
})

test('songName drops the folder and the ending', () => {
  assert.equal(songName('C:\\Music\\Downloads\\Me at the zoo.m4a'), 'Me at the zoo')
  assert.equal(songName('C:/Music/Downloads/Artist - Song (live).m4a'), 'Artist - Song (live)')
  assert.equal(songName('plain'), 'plain')
})

// ---------- the runner ----------

interface Rig {
  music: string
  downloads: string
  deps: SongDownloadDeps
  states: SongDownloadState[]
  starts: Array<{ exe: string; args: readonly string[] }>
  saved: { count: number }
  /** What the stand-in helper does when started. */
  script: { lines: string[]; code: number; stderr: string; throws: boolean; pause: Promise<void> | null }
  over: { url: string; helper: string | null; folder: string | null }
}

async function rig(): Promise<Rig> {
  const root = await mkdtemp(path.join(tmpdir(), 'brita-song-'))
  const music = path.join(root, 'Music')
  await mkdir(music)
  const states: SongDownloadState[] = []
  const starts: Rig['starts'] = []
  const saved = { count: 0 }
  const script: Rig['script'] = { lines: [], code: 0, stderr: '', throws: false, pause: null }
  const over: Rig['over'] = { url: LINK, helper: 'C:\\data\\yt-dlp.exe', folder: music }
  const deps: SongDownloadDeps = {
    helper: () => over.helper,
    currentUrl: () => over.url,
    musicFolder: () => over.folder,
    tempFolder: path.join(root, 'tmp'),
    start: async (exe, args, onLine) => {
      starts.push({ exe, args })
      if (script.throws) throw new Error('cannot start')
      for (const line of script.lines) onLine(line)
      if (script.pause !== null) await script.pause
      return { code: script.code, stderr: script.stderr }
    },
    report: (state) => states.push(state),
    saved: () => { saved.count += 1 },
  }
  return { music, downloads: path.join(music, 'Downloads'), deps, states, starts, saved, script, over }
}

const last = (r: Rig) => r.states[r.states.length - 1]

test('a saved song reports title and progress, ends done, and asks the library to look again', async () => {
  const r = await rig()
  const file = path.join(r.downloads, 'Me at the zoo.m4a')
  r.script.lines = [`${TITLE_TAG}|Me at the zoo`, `${PROGRESS_TAG}|downloading|100|400|NA`, `${PROGRESS_TAG}|finished|400|400|NA`, `${FILE_TAG}|${file}`]
  await createSongDownload(r.deps).download()
  const working = r.states.filter((state) => state.kind === 'working')
  assert.deepEqual(working[0], { kind: 'working', title: null, percent: null })
  assert.ok(working.some((state) => state.kind === 'working' && state.title === 'Me at the zoo' && state.percent === 25))
  assert.deepEqual(last(r), { kind: 'done', name: 'Me at the zoo', already: false })
  assert.equal(r.saved.count, 1)
  assert.equal(r.starts.length, 1)
  assert.equal(r.starts[0].exe, 'C:\\data\\yt-dlp.exe')
  assert.deepEqual(r.starts[0].args, downloadArgs(r.downloads, r.deps.tempFolder, LINK))
  assert.ok(await import('node:fs').then((fs) => fs.statSync(r.downloads).isDirectory()), 'the Downloads folder was made')
})

test('a song that is in Downloads already is reported, not saved again, and the library is not disturbed', async () => {
  const r = await rig()
  await mkdir(r.downloads)
  await writeFile(path.join(r.downloads, 'Me at the zoo.m4a'), 'x')
  r.script.lines = [`${FILE_TAG}|${path.join(r.downloads, 'Me at the zoo.m4a')}`]
  await createSongDownload(r.deps).download()
  assert.deepEqual(last(r), { kind: 'done', name: 'Me at the zoo', already: true })
  assert.equal(r.saved.count, 0)
})

test('the helper is started only for a checked video link, with the page address rebuilt', async () => {
  const r = await rig()
  r.over.url = `https://www.youtube.com/watch?v=${ID}&list=PLabc&t=9s`
  r.script.lines = [`${FILE_TAG}|${path.join(r.downloads, 'A.m4a')}`]
  await createSongDownload(r.deps).download()
  assert.equal(r.starts[0].args[r.starts[0].args.length - 1], LINK)

  for (const bad of ['https://www.youtube.com/results?search_query=cats', 'https://evil.example/watch?v=' + ID, '', 'file:///C:/x']) {
    const s = await rig()
    s.over.url = bad
    await createSongDownload(s.deps).download()
    assert.equal(s.starts.length, 0, bad)
    assert.deepEqual(last(s), { kind: 'error', message: SONG_MESSAGES.notAVideo })
  }
})

test('each missing condition gives a plain message and starts nothing', async () => {
  const noHelper = await rig()
  noHelper.over.helper = null
  await createSongDownload(noHelper.deps).download()
  assert.deepEqual(last(noHelper), { kind: 'error', message: SONG_MESSAGES.noHelper })
  assert.equal(noHelper.starts.length, 0)

  const noFolder = await rig()
  noFolder.over.folder = null
  await createSongDownload(noFolder.deps).download()
  assert.deepEqual(last(noFolder), { kind: 'error', message: SONG_MESSAGES.noMusicFolder })

  const gone = await rig()
  gone.over.folder = path.join(gone.music, 'not-there')
  await createSongDownload(gone.deps).download()
  assert.deepEqual(last(gone), { kind: 'error', message: SONG_MESSAGES.folderGone })
  assert.equal(gone.starts.length, 0)
  assert.ok(await import('node:fs').then((fs) => !fs.existsSync(gone.over.folder as string)), 'a missing music folder is not created')
})

test('a failed run shows the reason in plain words and leaves no "done"', async () => {
  const r = await rig()
  r.script.code = 1
  r.script.stderr = `ERROR: [youtube] ${ID}: Video unavailable\n`
  await createSongDownload(r.deps).download()
  assert.deepEqual(last(r), { kind: 'error', message: SONG_MESSAGES.unavailable })
  assert.equal(r.saved.count, 0)
})

test('a helper that cannot start, or ends fine without a file, gives a message', async () => {
  const a = await rig()
  a.script.throws = true
  await createSongDownload(a.deps).download()
  assert.deepEqual(last(a), { kind: 'error', message: SONG_MESSAGES.noStart })

  const b = await rig()
  await createSongDownload(b.deps).download()
  assert.deepEqual(last(b), { kind: 'error', message: SONG_MESSAGES.noFile })
})

test('only one download runs at a time, and a page change never clears a running one', async () => {
  const r = await rig()
  let release: () => void = () => undefined
  r.script.pause = new Promise<void>((resolve) => { release = resolve })
  r.script.lines = [`${FILE_TAG}|${path.join(r.downloads, 'A.m4a')}`]
  const songs = createSongDownload(r.deps)
  const first = songs.download()
  const second = songs.download()
  await second
  while (songs.state().kind !== 'working') await new Promise((resolve) => setTimeout(resolve, 5))
  r.over.url = 'https://www.youtube.com/'
  songs.pageChanged()
  assert.equal(songs.state().kind, 'working')
  release()
  await first
  assert.equal(r.starts.length, 1)
  assert.equal(songs.state().kind, 'done')
  songs.pageChanged()
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: false })
})

test('pageChanged tells whether a video is shown and clears an old message only for a new address', async () => {
  const r = await rig()
  const songs = createSongDownload(r.deps)
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: false })
  songs.pageChanged()
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: true })
  r.script.code = 1
  await songs.download()
  assert.equal(songs.state().kind, 'error')
  songs.pageChanged()
  assert.equal(songs.state().kind, 'error', 'the same address keeps the message')
  r.over.url = 'https://www.youtube.com/results?search_query=cats'
  songs.pageChanged()
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: false })
  r.over.url = `https://youtu.be/${ID}`
  songs.pageChanged()
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: true })
})
