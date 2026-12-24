// The runner of the downloads: one video each, several at once, the others wait.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSongDownload, type SongDownloadDeps } from '../src/main/songDownload.ts'
import { askedPlace, downloadArgs, FILE_TAG, formatArgs, withFileName, PROGRESS_TAG, queueDoneText, type QueueResult, SONG_MESSAGES, TITLE_TAG, videoDownloadArgs } from '../src/main/songDownloadModel.ts'
import { replaceFile } from '../src/main/replaceFile.ts'
import type { DownloadItem, DownloadKind, SongDownloadState } from '../src/shared/types.ts'

const ID = 'jNQXAC9IVRw'
const LINK = `https://www.youtube.com/watch?v=${ID}`

interface Started {
  exe: string
  args: readonly string[]
  /** The unfinished-files folder this run was given. */
  temp: string
  stopped: boolean
  print(line: string): void
  end(code: number, stderr?: string): void
}

interface Rig {
  music: string
  downloads: string
  deps: SongDownloadDeps
  states: SongDownloadState[]
  lists: DownloadItem[][]
  starts: Started[]
  saved: { count: number }
  /** Every "the queue has finished" the runner reported. */
  done: QueueResult[]
  /** What the stand-in helper does when started; with `hold` it waits for the test to end it. */
  script: { lines: string[]; code: number; stderr: string; throws: boolean; hold: boolean }
  over: { url: string; title: string; helper: string | null; ffmpeg: string | null; folder: string | null; videos: string | null }
  /** The links the queue noted for its saved files. */
  sources: Map<string, { link: string; kind: DownloadKind }>
}

async function rig(): Promise<Rig> {
  const root = await mkdtemp(path.join(tmpdir(), 'brita-song-'))
  const music = path.join(root, 'Music')
  await mkdir(music)
  const states: SongDownloadState[] = []
  const lists: DownloadItem[][] = []
  const starts: Started[] = []
  const saved = { count: 0 }
  const done: QueueResult[] = []
  const sources: Rig['sources'] = new Map()
  const script: Rig['script'] = { lines: [], code: 0, stderr: '', throws: false, hold: false }
  const over: Rig['over'] = { url: LINK, title: 'Page title - YouTube', helper: 'C:\\data\\yt-dlp.exe', ffmpeg: 'C:\\data\\ffmpeg.exe', folder: music, videos: null }
  const deps: SongDownloadDeps = {
    helper: () => over.helper,
    ffmpeg: () => over.ffmpeg,
    currentUrl: () => over.url,
    pageTitle: () => over.title,
    musicFolder: () => over.folder,
    videoFolder: () => over.videos,
    tempFolder: path.join(root, 'tmp'),
    start: (exe, args, onLine) => {
      if (script.throws) throw new Error('cannot start')
      let finish: (value: { code: number; stderr: string }) => void = () => undefined
      const ended = new Promise<{ code: number; stderr: string }>((resolve) => { finish = resolve })
      const run: Started = {
        exe,
        args,
        temp: (args.find((arg) => arg.startsWith('temp:')) ?? '').slice('temp:'.length),
        stopped: false,
        print: onLine,
        end: (code, stderr = '') => finish({ code, stderr }),
      }
      starts.push(run)
      for (const line of script.lines) onLine(line)
      if (!script.hold) run.end(script.code, script.stderr)
      return { ended, stop: () => { run.stopped = true; run.end(1, 'stopped') } }
    },
    report: (state) => states.push(state),
    reportList: (items) => lists.push(items),
    saved: () => { saved.count += 1 },
    queueDone: (result) => done.push(result),
    startFile: () => ({ ended: Promise.resolve(null), stop: () => undefined }),
    remember: (file, link, kind) => sources.set(file, { link, kind }),
    sourceOf: (file) => sources.get(file) ?? null,
    replaceFile,
    retryDelays: [],
  }
  return { music, downloads: path.join(music, 'Downloads'), deps, states, lists, starts, saved, done, script, over, sources }
}

const last = (r: Rig) => r.states[r.states.length - 1]
const link = (n: number) => `https://www.youtube.com/watch?v=aaaaaaaaaa${n}`

async function until(condition: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 5000
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Never happened: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Adds the video number `n`, as if the browser showed it. */
function add(r: Rig, songs: ReturnType<typeof createSongDownload>, n: number): Promise<void> {
  r.over.url = link(n)
  return songs.download()
}

const statuses = (songs: ReturnType<typeof createSongDownload>) => songs.list().map((item) => item.status).join(' ')

test('a saved song reports title and progress, ends done, and asks the library to look again', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.download()
  assert.deepEqual(last(r), { kind: 'working', title: null, percent: null })
  assert.equal(songs.list()[0].name, 'Page title', 'before the helper says more, the page title names the entry')
  await until(() => r.starts.length === 1, 'the helper starts')
  const run = r.starts[0]
  run.print(`${TITLE_TAG}|Me at the zoo`)
  run.print(`${PROGRESS_TAG}|downloading|100|400|NA|50|6`)
  assert.deepEqual(last(r), { kind: 'working', title: 'Me at the zoo', percent: 25 })
  assert.deepEqual(songs.list(), [{ id: 1, name: 'Me at the zoo', kind: 'audio', status: 'downloading', received: 100, total: 400, speed: 50, eta: 6, already: false, message: null }])
  run.print(`${PROGRESS_TAG}|finished|400|400|NA|NA|NA`)
  run.print(`${FILE_TAG}|${path.join(r.downloads, 'Me at the zoo.m4a')}`)
  run.end(0)
  await done
  assert.deepEqual(last(r), { kind: 'done', name: 'Me at the zoo', already: false })
  assert.deepEqual(songs.list(), [{ id: 1, name: 'Me at the zoo', kind: 'audio', status: 'done', received: 400, total: 400, speed: null, eta: null, already: false, message: null, again: true }])
  assert.deepEqual(r.lists[r.lists.length - 1], songs.list())
  assert.equal(songs.fileOf(1), path.join(r.downloads, 'Me at the zoo.m4a'))
  assert.equal(r.saved.count, 1)
  assert.equal(run.exe, 'C:\\data\\yt-dlp.exe')
  assert.deepEqual(run.args, downloadArgs(r.downloads, path.join(r.deps.tempFolder, '1'), LINK, 'C:\\data\\ffmpeg.exe'), 'with ffmpeg there, the song gets its cover')
  assert.ok(existsSync(r.downloads), 'the Downloads folder was made')
  assert.ok(!existsSync(run.temp), 'the unfinished-files folder of the run is gone')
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

test('a file the helper could not move out of the unfinished folder counts as already there', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.download()
  await until(() => r.starts.length === 1, 'the helper starts')
  r.starts[0].print(`${FILE_TAG}|${path.join(r.starts[0].temp, 'Same title.m4a')}`)
  r.starts[0].end(0)
  await done
  assert.equal(songs.list()[0].already, true)
  assert.equal(songs.fileOf(1), path.join(r.downloads, 'Same title.m4a'))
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
    const songs = createSongDownload(s.deps)
    await songs.download()
    assert.equal(s.starts.length, 0, bad)
    assert.equal(songs.list().length, 0, bad)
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
  const missing = path.join(gone.music, 'not-there')
  gone.over.folder = missing
  await createSongDownload(gone.deps).download()
  assert.deepEqual(last(gone), { kind: 'error', message: SONG_MESSAGES.folderGone })
  assert.equal(gone.starts.length, 0)
  assert.ok(!existsSync(missing), 'a missing music folder is not created')
})

test('a failed run shows the reason in plain words, and trying again replaces the entry', async () => {
  const r = await rig()
  r.script.code = 1
  r.script.stderr = `ERROR: [youtube] ${ID}: Video unavailable\n`
  const songs = createSongDownload(r.deps)
  await songs.download()
  assert.deepEqual(last(r), { kind: 'error', message: SONG_MESSAGES.unavailable })
  assert.equal(songs.list()[0].status, 'failed')
  assert.equal(songs.list()[0].message, SONG_MESSAGES.unavailable)
  assert.equal(songs.fileOf(1), null)
  assert.equal(r.saved.count, 0)

  await songs.download()
  assert.deepEqual(songs.list().map((item) => item.id), [2])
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

test('the finished queue is reported once, without the cancelled downloads', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const all = [1, 2, 3].map((n) => add(r, songs, n))
  await until(() => r.starts.length === 3, 'three helpers start')
  const run = (n: number) => r.starts.find((entry) => entry.args[entry.args.length - 1] === link(n))!

  run(1).print(`${FILE_TAG}|${path.join(r.downloads, 'One.m4a')}`)
  run(1).end(0)
  await all[0]
  assert.deepEqual(r.done, [], 'others still run')
  run(2).end(1, 'ERROR: Video unavailable')
  await all[1]
  songs.cancel(3)
  await all[2]
  assert.deepEqual(r.done, [{ saved: 1, already: 0, failed: 1 }])
  songs.clearFinished()
  assert.equal(r.done.length, 1, 'nothing new ended, so nothing is told again')
})

test('a queue that was only cancelled is not reported', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const only = add(r, songs, 1)
  await until(() => r.starts.length === 1, 'the helper starts')
  songs.cancel(1)
  await only
  assert.deepEqual(r.done, [])
})

test('the text of the message counts what was saved, already there and failed', () => {
  assert.equal(queueDoneText({ saved: 5, already: 0, failed: 0 }), '5 downloads saved')
  assert.equal(queueDoneText({ saved: 1, already: 2, failed: 1 }), '1 download saved, 2 already there, 1 failed')
  assert.equal(queueDoneText({ saved: 0, already: 0, failed: 1 }), '1 download failed')
})

test('three run at once, the others wait in order, and each has its own unfinished-files folder', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const all = [1, 2, 3, 4, 5].map((n) => add(r, songs, n))
  assert.equal(statuses(songs), 'downloading downloading downloading waiting waiting')
  assert.deepEqual(songs.state(), { kind: 'waiting', title: null })
  await until(() => r.starts.length === 3, 'three helpers start')
  assert.equal(new Set(r.starts.map((run) => run.temp)).size, 3)

  const first = r.starts.find((run) => run.args[run.args.length - 1] === link(1))
  assert.ok(first)
  first.print(`${FILE_TAG}|${path.join(r.downloads, 'One.m4a')}`)
  first.end(0)
  await all[0]
  await until(() => r.starts.length === 4, 'the next one starts')
  assert.equal(r.starts[3].args[r.starts[3].args.length - 1], link(4))
  assert.equal(statuses(songs), 'done downloading downloading downloading waiting')

  songs.clearFinished()
  assert.equal(statuses(songs), 'downloading downloading downloading waiting')
  songs.stopAll()
  const reported = r.states.length + r.lists.length
  await Promise.all(all.slice(1, 4))
  assert.equal(r.starts.length, 4, 'after stopAll nothing new starts')
  assert.equal(r.states.length + r.lists.length, reported, 'while leaving, nothing is reported to the window any more')
})

test('adding a video that is waiting or downloading adds nothing', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  songs.setLimit(1)
  const first = add(r, songs, 1)
  const second = add(r, songs, 2)
  await add(r, songs, 1)
  await add(r, songs, 2)
  assert.equal(statuses(songs), 'downloading waiting')
  songs.cancel(2)
  songs.cancel(1)
  await Promise.all([first, second])
})

test('the limit can change: a higher one starts waiting entries, a lower one stops nothing', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  songs.setLimit(1)
  const all = [1, 2, 3].map((n) => add(r, songs, n))
  assert.equal(statuses(songs), 'downloading waiting waiting')
  songs.setLimit(2)
  assert.equal(statuses(songs), 'downloading downloading waiting')
  songs.setLimit(1)
  assert.equal(statuses(songs), 'downloading downloading waiting')
  await until(() => r.starts.length === 2, 'two helpers start')
  const first = r.starts.find((run) => run.args[run.args.length - 1] === link(1))
  assert.ok(first)
  first.end(1)
  await all[0]
  assert.equal(statuses(songs), 'failed downloading waiting', 'with a limit of 1 the third still waits')
  songs.stopAll()
  await all[1]
})

test('cancel stops a running download, removes a waiting one, and the next one starts', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  songs.setLimit(1)
  const all = [1, 2, 3].map((n) => add(r, songs, n))
  await until(() => r.starts.length === 1, 'the first helper starts')

  songs.cancel(2)
  await all[1]
  assert.deepEqual(songs.list().map((item) => item.id), [1, 3])
  assert.equal(r.starts[0].stopped, false)

  songs.cancel(1)
  await all[0]
  assert.equal(r.starts[0].stopped, true)
  assert.ok(!existsSync(r.starts[0].temp), 'its unfinished files are removed')
  await until(() => r.starts.length === 2, 'the third starts')
  assert.deepEqual(songs.list().map((item) => `${item.id} ${item.status}`), ['3 downloading'])
  assert.equal(r.saved.count, 0)
  r.over.url = link(1)
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: true }, 'a cancelled video can be added again')

  songs.cancel(99)
  songs.cancel(3)
  await all[2]
  assert.deepEqual(songs.list(), [])
})

test('cancel before the helper has started means it never starts', async () => {
  const r = await rig()
  const songs = createSongDownload(r.deps)
  const done = songs.download()
  songs.cancel(1)
  await done
  assert.equal(r.starts.length, 0)
  assert.deepEqual(songs.list(), [])
})

test('the Browser strip follows the video shown and keeps a result only while that address stays', async () => {
  const r = await rig()
  const songs = createSongDownload(r.deps)
  assert.deepEqual(songs.state(), { kind: 'idle', canSave: true })
  songs.pageChanged()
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

test('a music video is saved into Music Videos with the video arguments and ffmpeg, and says so when done', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.download('mp4')
  assert.equal(songs.list()[0].kind, 'video')
  await until(() => r.starts.length === 1, 'the helper starts')
  const run = r.starts[0]
  const videos = path.join(r.music, 'Music Videos')
  assert.deepEqual(run.args, videoDownloadArgs(videos, path.join(r.deps.tempFolder, '1'), LINK, 'C:\\data\\ffmpeg.exe'))
  run.print(`${FILE_TAG}|${path.join(videos, 'Me at the zoo.mp4')}`)
  run.end(0)
  await done
  assert.deepEqual(last(r), { kind: 'done', name: 'Me at the zoo', already: false, video: true })
  assert.ok(existsSync(videos), 'the Music Videos folder was made')
  assert.ok(!existsSync(r.downloads), 'nothing was made in Downloads')
  assert.equal(songs.fileOf(1), path.join(videos, 'Me at the zoo.mp4'))
})

test('with a video folder, a music video goes into its Downloads folder and says so; a song still goes into the music Downloads', async () => {
  const r = await rig()
  const videos = path.join(path.dirname(r.music), 'My Videos')
  await mkdir(videos)
  r.over.videos = videos
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.download('mp4')
  await until(() => r.starts.length === 1, 'the helper starts')
  const run = r.starts[0]
  const home = path.join(videos, 'Downloads')
  assert.deepEqual(run.args, videoDownloadArgs(home, path.join(r.deps.tempFolder, '1'), LINK, 'C:\\data\\ffmpeg.exe'))
  run.print(`${FILE_TAG}|${path.join(home, 'Me at the zoo.mp4')}`)
  run.end(0)
  await done
  assert.ok(existsSync(home), 'the Downloads folder was made in the video folder')
  const where = 'the folder “My Videos\\Downloads”'
  assert.deepEqual(last(r), { kind: 'done', name: 'Me at the zoo', already: false, video: true, where })
  assert.equal(songs.list()[0].where, where)
  assert.ok(!existsSync(path.join(r.music, 'Music Videos')), 'nothing was made in the music folder')
  r.script.hold = false
  await songs.download('m4a')
  assert.deepEqual(r.starts[1].args, downloadArgs(r.downloads, path.join(r.deps.tempFolder, '2'), LINK, 'C:\\data\\ffmpeg.exe'))
  assert.equal(songs.list()[1].where, undefined)
})

test('a music video needs no music folder when a video folder is there; a missing video folder fails in plain words', async () => {
  const r = await rig()
  r.over.folder = null
  r.over.videos = path.join(r.music, 'not there')
  const songs = createSongDownload(r.deps)
  await songs.download('mp4')
  assert.equal(r.starts.length, 0)
  assert.deepEqual(songs.list().map((item) => [item.status, item.message]), [['failed', SONG_MESSAGES.folderGone]])
})

test('a music video without ffmpeg starts nothing and says so; a song still works', async () => {
  const r = await rig()
  r.over.ffmpeg = null
  const songs = createSongDownload(r.deps)
  await songs.download('mp4')
  assert.deepEqual(last(r), { kind: 'error', message: SONG_MESSAGES.noFfmpeg })
  assert.equal(r.starts.length, 0)
  assert.equal(songs.list().length, 0)
  await songs.download('m4a')
  assert.equal(r.starts.length, 1)
  assert.deepEqual(r.starts[0].args, downloadArgs(r.downloads, path.join(r.deps.tempFolder, '1'), LINK), 'without ffmpeg the song is saved without a cover')
})

test('the song and the music video of one video are separate entries and run side by side', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  void songs.download('m4a')
  void songs.download('mp4')
  void songs.download('mp4')
  assert.deepEqual(songs.list().map((item) => item.kind), ['audio', 'video'], 'a second press of the same kind adds nothing')
  await until(() => r.starts.length === 2, 'both start')
  for (const run of r.starts) run.end(1, 'ERROR: Video unavailable')
  await until(() => songs.list().every((item) => item.status === 'failed'), 'both fail')
})

test('a missing video format gets its own words, a missing M4A keeps the old ones', async () => {
  const r = await rig()
  r.script.code = 1
  r.script.stderr = 'ERROR: Requested format is not available. Use --list-formats'
  const songs = createSongDownload(r.deps)
  await songs.download('mp4')
  assert.equal(songs.list()[0].message, SONG_MESSAGES.noVideoFormat)
  await songs.download('m4a')
  assert.equal(songs.list().find((item) => item.kind === 'audio')?.message, SONG_MESSAGES.noM4a)
})

test('a finished entry shows the real size of the saved file, not the last stream the helper counted', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.download('mp4')
  await until(() => r.starts.length === 1, 'the helper starts')
  const file = path.join(r.music, 'Music Videos', 'Clip.mp4')
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, 'x'.repeat(5000))
  r.starts[0].print(`${PROGRESS_TAG}|finished|400|400|NA|NA|NA`)
  r.starts[0].print(`${FILE_TAG}|${file}`)
  r.starts[0].end(0)
  await done
  assert.equal(songs.list()[0].total, 5000)
  assert.equal(songs.list()[0].received, 5000)
})

const homeOf = (run: Started): string => (run.args.find((arg) => arg.startsWith('home:')) ?? '').slice('home:'.length)

/** Lets the held helper run `index` save a file called `name` into the folder it was given, and end. */
async function saveFrom(run: Started, name: string, data: string): Promise<string> {
  const file = path.join(homeOf(run), name)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, data)
  run.print(`${FILE_TAG}|${file}`)
  run.end(0)
  return file
}

test('downloadLink queues a given link with its name, without the browser page, and refuses in plain words', async () => {
  const r = await rig()
  r.script.hold = true
  r.over.url = 'https://www.youtube.com/results?search_query=x'
  const songs = createSongDownload(r.deps)
  assert.equal(songs.downloadLink(link(1), 'm4a', 'Collected title'), null)
  assert.equal(songs.downloadLink(link(1), 'm4a', 'Again'), null, 'a link that is already queued is not added twice')
  assert.deepEqual(songs.list().map((item) => item.name), ['Collected title'])
  await until(() => r.starts.length === 1, 'the helper starts')
  assert.equal(r.starts[0].args[r.starts[0].args.length - 1], link(1))
  r.over.ffmpeg = null
  assert.equal(songs.downloadLink(link(2), 'mp4', null), SONG_MESSAGES.noFfmpeg)
  r.over.helper = null
  assert.equal(songs.downloadLink(link(3), 'm4a', null), SONG_MESSAGES.noHelper)
  r.over.helper = 'C:\\data\\yt-dlp.exe'
  r.over.folder = null
  assert.equal(songs.downloadLink(link(4), 'm4a', null), SONG_MESSAGES.noMusicFolder)
  assert.equal(songs.list().length, 1)
  r.starts[0].end(1, 'stopped')
})

test('Download again saves into a side folder and replaces the old file only when the new one is complete', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const first = songs.download()
  await until(() => r.starts.length === 1, 'the first run starts')
  const old = await saveFrom(r.starts[0], 'Me at the zoo.m4a', 'old')
  await first
  assert.deepEqual(r.sources.get(old), { link: LINK, kind: 'audio' }, 'the link of the saved file is noted')
  assert.equal(songs.list()[0].again, true, 'a finished entry offers Download again')

  // A failed second run leaves the old file as it was.
  assert.equal(songs.redownload({ id: 1 }), null)
  await until(() => r.starts.length === 2, 'the second run starts')
  assert.ok(!homeOf(r.starts[1]).startsWith(r.downloads), 'the new file goes into a side folder, not next to the old one')
  r.starts[1].end(1, 'ERROR: Video unavailable')
  await until(() => songs.list()[0].status === 'failed', 'the second run fails')
  assert.equal(await readFile(old, 'utf8'), 'old')

  // Trying again replaces it once the new file is there; the name stays, so hearts and plays stay.
  const savedBefore = r.saved.count
  assert.equal(songs.redownload({ id: songs.list()[0].id }), null)
  await until(() => r.starts.length === 3, 'the third run starts')
  await saveFrom(r.starts[2], 'Me at the zoo (new title).m4a', 'new')
  await until(() => songs.list()[0].status === 'done', 'the third run ends')
  assert.equal(await readFile(old, 'utf8'), 'new')
  assert.deepEqual(await readdir(r.downloads), ['Me at the zoo.m4a'], 'no second file and no leftover')
  assert.equal(songs.list()[0].replaced, true)
  assert.equal(songs.list()[0].name, 'Me at the zoo')
  assert.equal(r.saved.count, savedBefore + 1, 'the library looks again')
  assert.ok(!existsSync(homeOf(r.starts[2])), 'the side folder is gone')
})

test('Download again of a library file needs its noted link, and a new file of another type is not put in its place', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const file = path.join(r.downloads, 'Song.m4a')
  await mkdir(r.downloads)
  await writeFile(file, 'old')
  assert.equal(songs.redownload({ file }), SONG_MESSAGES.unknownSource)
  r.sources.set(file, { link: LINK, kind: 'audio' })
  assert.equal(songs.redownload({ file }), null)
  await until(() => r.starts.length === 1, 'the run starts')
  await saveFrom(r.starts[0], 'Song.webm', 'new')
  await until(() => songs.list()[0].status === 'failed', 'the run ends')
  assert.equal(songs.list()[0].message, SONG_MESSAGES.otherType)
  assert.equal(await readFile(file, 'utf8'), 'old')
  assert.equal(songs.redownload({ id: 99 }), SONG_MESSAGES.notAgain)
})

test('a download YouTube refuses waits and is tried again, then counts as failed; other errors fail at once', async () => {
  const r = await rig()
  r.deps.retryDelays = [20, 20]
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const done = songs.downloadLink(link(1), 'm4a', 'One')
  assert.equal(done, null)
  await until(() => r.starts.length === 1, 'the first try starts')
  r.starts[0].end(1, 'ERROR: unable to download video data: HTTP Error 403: Forbidden')
  await until(() => songs.list()[0].status === 'waiting', 'it waits')
  assert.equal(songs.list()[0].message, 'YouTube refused it; trying again in 0 s (try 2 of 3).')
  await until(() => r.starts.length === 2, 'the second try starts')
  assert.equal(songs.list()[0].status, 'downloading')
  r.starts[1].end(1, 'ERROR: unable to download video data: HTTP Error 403: Forbidden')
  await until(() => r.starts.length === 3, 'the third try starts')
  r.starts[2].end(1, 'ERROR: unable to download video data: HTTP Error 403: Forbidden')
  await until(() => songs.list()[0].status === 'failed', 'after three refusals it fails')
  assert.equal(songs.list()[0].message, SONG_MESSAGES.blocked)
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(r.starts.length, 3, 'no fourth try')

  // A refusal, then success: saved normally.
  songs.downloadLink(link(2), 'm4a', 'Two')
  await until(() => r.starts.length === 4, 'the next song starts')
  r.starts[3].end(1, 'ERROR: HTTP Error 403: Forbidden')
  await until(() => r.starts.length === 5, 'it is tried again')
  r.starts[4].print(`${FILE_TAG}|${path.join(r.downloads, 'Two.m4a')}`)
  r.starts[4].end(0)
  await until(() => songs.list()[1].status === 'done', 'the second try saves it')

  // Not a refusal: no new try.
  songs.downloadLink(link(3), 'm4a', 'Three')
  await until(() => r.starts.length === 6, 'the third song starts')
  r.starts[5].end(1, 'ERROR: [youtube] x: Private video')
  await until(() => songs.list()[2].status === 'failed', 'it fails at once')
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(r.starts.length, 6)
})

test('a playlist song goes numbered into a folder named after its playlist; a failed one is tried again there', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const list = { id: 'PLaaaaaaaaaaaaaa', title: 'Road: trip?', position: 7, total: 120 }
  assert.equal(songs.downloadLink(link(1), 'm4a', 'Song 7', list), null)
  await until(() => r.starts.length === 1, 'the helper starts')
  const home = path.join(r.music, 'Road trip')
  assert.deepEqual(r.starts[0].args, downloadArgs(home, path.join(r.deps.tempFolder, '1'), link(1), 'C:\\data\\ffmpeg.exe', '007 - '))
  assert.ok(r.starts[0].args.includes('007 - %(title)s.%(ext)s'), 'the number is in front of the file name')
  r.starts[0].end(1, 'ERROR: unable to download webpage: timed out')
  await until(() => songs.list()[0].status === 'failed', 'the run fails')
  assert.equal(songs.redownload({ id: 1 }), null)
  await until(() => r.starts.length === 2, 'it starts again')
  assert.deepEqual(r.starts[1].args, downloadArgs(home, path.join(r.deps.tempFolder, '2'), link(1), 'C:\\data\\ffmpeg.exe', '007 - '), 'the same folder and number')
  r.starts[1].print(`${FILE_TAG}|${path.join(home, '007 - Song 7.m4a')}`)
  r.starts[1].end(0)
  await until(() => songs.list()[0].status === 'done', 'it is saved')
  assert.equal(songs.list()[0].where, 'the playlist “Road trip”')
  assert.ok(existsSync(home), 'the playlist folder was made')

  // A music video of a playlist goes into a folder of that name in the video folder.
  const videos = path.join(path.dirname(r.music), 'Videos')
  await mkdir(videos)
  r.over.videos = videos
  assert.equal(songs.downloadLink(link(2), 'mp4', null, { ...list, position: 2, total: 9 }), null)
  await until(() => r.starts.length === 3, 'the video starts')
  assert.deepEqual(r.starts[2].args, videoDownloadArgs(path.join(videos, 'Road trip'), path.join(r.deps.tempFolder, '3'), link(2), 'C:\\data\\ffmpeg.exe', '02 - '))
  r.starts[2].end(0)
})

test('other formats: MP3 goes into Downloads, MKV into Music Videos, each with its own arguments; without ffmpeg they are refused', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const ffmpeg = 'C:\\data\\ffmpeg.exe'
  assert.equal(songs.downloadLink(link(1), 'mp3', 'One'), null)
  assert.equal(songs.downloadLink(link(1), 'mkv', 'One'), null)
  assert.equal(songs.downloadLink(link(1), 'mp3', 'Again'), null, 'the same link and format is not added twice')
  await until(() => r.starts.length === 2, 'both run')
  // Both start at once, in either order.
  const mp3 = r.starts.find((run) => run.args.includes('-x'))
  const mkv = r.starts.find((run) => run.args.includes('mkv'))
  assert.ok(mp3 !== undefined && mkv !== undefined)
  assert.deepEqual(mp3.args, formatArgs('mp3', r.downloads, path.join(r.deps.tempFolder, '1'), link(1), ffmpeg))
  assert.deepEqual(mkv.args, formatArgs('mkv', path.join(r.music, 'Music Videos'), path.join(r.deps.tempFolder, '2'), link(1), ffmpeg))
  assert.deepEqual(songs.list().map((item) => item.kind), ['audio', 'video'])
  await saveFrom(mp3, 'One.mp3', 'sound')
  await until(() => songs.list()[0].status === 'done', 'the MP3 is done')
  assert.deepEqual(r.sources.get(path.join(r.downloads, 'One.mp3')), { link: link(1), kind: 'audio' })
  mkv.end(1, 'stopped')
  r.over.ffmpeg = null
  for (const format of ['mp3', 'opus', 'ogg', 'mkv', 'webm'] as const) assert.equal(songs.downloadLink(link(2), format, null), SONG_MESSAGES.noFfmpeg, format)
  assert.equal(songs.downloadLink(link(2), 'm4a', null), null, 'M4A needs no ffmpeg')
})

test('Download again of an MP3 file fetches an MP3 again', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const file = path.join(r.downloads, 'Song.mp3')
  await mkdir(r.downloads)
  await writeFile(file, 'old')
  r.sources.set(file, { link: LINK, kind: 'audio' })
  assert.equal(songs.redownload({ file }), null)
  await until(() => r.starts.length === 1, 'the run starts')
  assert.equal(r.starts[0].args[r.starts[0].args.indexOf('--audio-format') + 1], 'mp3')
  await saveFrom(r.starts[0], 'Song.mp3', 'new')
  await until(() => songs.list()[0].status === 'done', 'the run ends')
  assert.equal(await readFile(file, 'utf8'), 'new')
})

test('an entry with its own folder goes there, a playlist song keeps its number, and the line names the folder', async () => {
  const r = await rig()
  r.script.hold = true
  const songs = createSongDownload(r.deps)
  const own = { home: path.join(r.music, 'Show'), root: r.music, where: 'the playlist “Show”' }
  const list = { id: 'PLaaaaaaaaaaaaaa', title: 'Road trip', position: 3, total: 12 }
  assert.equal(songs.downloadLink(link(1), 'm4a', 'Song 3', list, own), null)
  await until(() => r.starts.length === 1, 'the helper starts')
  assert.deepEqual(r.starts[0].args, downloadArgs(own.home, path.join(r.deps.tempFolder, '1'), link(1), 'C:\\data\\ffmpeg.exe', '03 - '), 'its own folder wins over the playlist\'s')
  r.starts[0].print(`${FILE_TAG}|${path.join(own.home, '03 - Song 3.m4a')}`)
  r.starts[0].end(0)
  await until(() => songs.list()[0].status === 'done', 'it is saved')
  assert.equal(songs.list()[0].where, 'the playlist “Show”')
  assert.ok(existsSync(own.home), 'the folder was made inside the music folder')
})

test('an episode goes into Downloads, its show and its season; a folder of its own wins; sound has no season', () => {
  const roots = { music: 'M:\\Music', videos: 'V:\\Videos', windowsVideos: 'C:\\Me\\Videos' }
  const series = { show: 'Show', season: 1 }
  assert.deepEqual(askedPlace({ series }, 'video', roots), { home: 'V:\\Videos\\Downloads\\Show\\Season 01', root: 'V:\\Videos', where: 'the folder “Videos\\Downloads\\Show\\Season 01”' })
  assert.deepEqual(askedPlace({ series }, 'video', { ...roots, videos: null }), { home: 'C:\\Me\\Videos\\Brita Music\\Show\\Season 01', root: 'C:\\Me\\Videos', where: 'the folder “Videos\\Brita Music\\Show\\Season 01”' })
  assert.equal(askedPlace({ series }, 'audio', roots), null)
  assert.equal(askedPlace({}, 'video', roots), null)
  const own = askedPlace({ series, folder: 'Mine' }, 'video', roots)
  assert.equal(own !== null && own !== 'missing' && own.home, 'V:\\Videos\\Downloads\\Mine')
  assert.equal(askedPlace({ folder: 'Mine' }, 'audio', { ...roots, music: null }), 'missing')
})

test('the person\'s own name replaces the video\'s title in the file name, with no template sign left in it', () => {
  const plain = formatArgs('mp4', 'h', 't', link(1), 'ffmpeg', '07 - ')
  const named = withFileName(plain, '07 - ', '100% Show S01E01')
  assert.equal(named[named.indexOf('-o') + 1], '07 - 100%% Show S01E01.%(ext)s')
  assert.deepEqual(named.filter((_, at) => at !== named.indexOf('-o') + 1), plain.filter((_, at) => at !== plain.indexOf('-o') + 1))
})

test('a link with the person\'s own name is saved under it, also when a failed one is tried again', async () => {
  const r = await rig()
  r.script.lines = [`${TITLE_TAG}|Uploader's long title`]
  r.script.code = 1
  r.script.stderr = 'ERROR: something'
  const songs = createSongDownload(r.deps)
  assert.equal(songs.downloadLink(link(1), 'mp4', 'Show S01E01', null, null, 'Show S01E01'), null)
  await until(() => songs.list()[0].status === 'failed', 'the first try fails')
  assert.equal(songs.list()[0].name, 'Show S01E01', 'the video\'s title does not replace it')
  assert.equal(songs.redownload({ id: songs.list()[0].id }), null)
  await until(() => r.starts.length === 2, 'the second try starts')
  for (const { args } of r.starts) assert.equal(args[args.indexOf('-o') + 1], 'Show S01E01.%(ext)s')
})
