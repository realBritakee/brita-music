// The link collector: finding links in text, reading title and length, keeping the list, starting entries.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCollector, type CollectorDeps } from '../src/main/collector.ts'
import { COLLECTOR_MESSAGES, infoArgs, INFO_TAG, ITEM_TAG, LIST_TAG, linksIn, listArgs, MAX_ENTRIES, parseInfoLine, parseListOutput, pictureAddress, sanitizeCollector, sanitizeCollectorAction, sanitizeLinks } from '../src/main/collectorModel.ts'
import { folderNameFor, ownFolderPlace, placePrefix, playlistLink, SONG_MESSAGES } from '../src/main/songDownloadModel.ts'
import { ownFolderName } from '../src/shared/folderName.ts'
import path from 'node:path'
import { createAutoCollect } from '../src/main/autoCollect.ts'
import { createSources } from '../src/main/sources.ts'
import { collectorBlocks, collectorTotal, entryInfo, groupInfo } from '../src/renderer/src/collectorText.ts'
import type { CollectorEntry, DownloadFormat, PlaylistPlace, SeriesPlace } from '../src/shared/types.ts'

const link = (n: number) => `https://www.youtube.com/watch?v=bbbbbbbbbb${n}`
const PICTURE = 'data:image/jpeg;base64,AAAA'

test('linksIn finds every single video in a text, cleans it and keeps each once', () => {
  const text = [
    'Look: https://www.youtube.com/watch?v=bbbbbbbbbb1&list=PLx&t=3s,',
    'youtu.be/bbbbbbbbbb2?si=abc and music.youtube.com/watch?v=bbbbbbbbbb3',
    '<a href="https://m.youtube.com/watch?v=bbbbbbbbbb1">again</a>',
    'https://www.youtube.com/playlist?list=PLx https://evil.example/watch?v=bbbbbbbbbb4 https://www.youtube.com/results?search_query=a',
  ].join('\n')
  assert.deepEqual(linksIn(text), [link(1), link(2), link(3)])
  assert.deepEqual(linksIn('nothing here'), [])
  assert.deepEqual(linksIn(42), [])
})

test('the info call is a fixed list that saves nothing, and its line is read with titles that hold the separator', () => {
  const args = infoArgs(link(1))
  assert.deepEqual(args.slice(-2), ['--', link(1)])
  assert.ok(args.includes('--no-playlist') && args.includes('--ignore-config') && args.includes('--print'))
  assert.ok(!args.includes('-o') && !args.some((arg) => arg.startsWith('home:')), 'nothing is saved')
  assert.deepEqual(parseInfoLine(`${INFO_TAG}|255|Song | Live\r`), { title: 'Song | Live', duration: 255 })
  assert.deepEqual(parseInfoLine(`${INFO_TAG}|NA|Stream`), { title: 'Stream', duration: null })
  assert.equal(parseInfoLine('[youtube] something'), null)
  assert.equal(pictureAddress(link(1)), 'https://i.ytimg.com/vi/bbbbbbbbbb1/mqdefault.jpg')
})

test('a stored list is checked: wrong entries, foreign links and repeats are dropped, reading starts again', () => {
  const stored = {
    entries: [
      { link: link(1), title: 'One', duration: 60, picture: PICTURE, kind: 'video', state: 'ready', message: null },
      { link: link(1), title: 'Repeat' },
      { link: 'https://evil.example/watch?v=bbbbbbbbbb2' },
      { link: link(3), title: '', picture: 'javascript:alert(1)', kind: 'other', state: 'odd' },
      'nonsense',
    ],
  }
  assert.deepEqual(sanitizeCollector(stored), [
    { link: link(1), title: 'One', duration: 60, picture: PICTURE, format: 'mp4', state: 'ready', message: null },
    { link: link(3), title: null, duration: null, picture: null, format: 'm4a', state: 'reading', message: null },
  ])
  assert.equal(sanitizeCollector({ entries: [{ link: link(1), format: 'opus', kind: 'video' }] })[0].format, 'opus', 'a stored format wins over the old song or video')
  assert.equal(sanitizeCollector({ entries: [{ link: link(1), format: 'exe' }] })[0].format, 'm4a', 'an unknown format is read as M4A')
  assert.deepEqual(sanitizeCollector(null), [])
  assert.deepEqual(sanitizeLinks([link(1), link(1), `${link(2)}&t=1`, 5, '--exec']), [link(1)])
})

interface Rig {
  deps: CollectorDeps
  saved: CollectorEntry[][]
  reports: CollectorEntry[][]
  runs: string[]
  started: Array<{ link: string; format: DownloadFormat; title: string | null; list?: PlaylistPlace; folder?: string; series?: SeriesPlace; named?: true }>
  files: CollectorEntry[]
  over: { helper: string | null; refuse: string | null; answer: (link: string) => { code: number; stdout: string; stderr: string } }
}

function rig(stored: CollectorEntry[] = []): Rig {
  const r: Rig = {
    saved: [],
    reports: [],
    runs: [],
    started: [],
    files: [],
    over: { helper: 'C:\\data\\yt-dlp.exe', refuse: null, answer: (target) => ({ code: 0, stdout: `[info]\n${INFO_TAG}|61|Title ${target.slice(-1)}\n`, stderr: '' }) },
    deps: {
      load: async () => stored,
      save: async (entries) => { r.saved.push(entries) },
      helper: () => r.over.helper,
      run: async (_exe, args) => {
        const target = args[args.length - 1]
        r.runs.push(target)
        return r.over.answer(target)
      },
      picture: async () => PICTURE,
      report: (entries) => r.reports.push(entries),
      start: ({ link: target, format, title, list, folder, series, named }) => {
        if (r.over.refuse !== null) return r.over.refuse
        r.started.push({ link: target, format, title, ...(list === undefined ? {} : { list }), ...(folder === undefined ? {} : { folder }), ...(series === undefined ? {} : { series }), ...(named === undefined ? {} : { named }) })
        return null
      },
      startFile: (entry) => {
        if (r.over.refuse !== null) return r.over.refuse
        r.files.push(entry)
        return null
      },
    },
  }
  return r
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 5000
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Never happened: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

test('added links are read for title, length and picture, kept, and each link only once', async () => {
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  assert.equal(collector.add([link(1)], 'Page title'), null)
  assert.equal(collector.list()[0].title, 'Page title', 'the page title names it until the real one is read')
  collector.add([link(1), link(2), link(3)])
  assert.equal(collector.list().length, 3)
  await until(() => collector.list().every((entry) => entry.state === 'ready'), 'all are read')
  assert.deepEqual(collector.list()[0], { link: link(1), title: 'Title 1', duration: 61, picture: PICTURE, format: 'm4a', state: 'ready', message: null })
  assert.deepEqual(r.runs.sort(), [link(1), link(2), link(3)])
  await until(() => r.saved.length > 0 && r.saved[r.saved.length - 1].every((entry) => entry.state === 'ready'), 'the read list is saved')
})

test('a link that cannot be read says why in plain words and can still be started', async () => {
  const r = rig()
  r.over.answer = () => ({ code: 1, stdout: '', stderr: 'ERROR: [youtube] x: Private video' })
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([link(1)])
  await until(() => collector.list()[0].state === 'problem', 'the reading fails')
  assert.equal(collector.list()[0].message, SONG_MESSAGES.unavailable)
  r.over.answer = () => ({ code: 1, stdout: '', stderr: 'ERROR: something new' })
  collector.add([link(2)])
  await until(() => collector.list()[1].state === 'problem', 'the second reading fails')
  assert.equal(collector.list()[1].message, COLLECTOR_MESSAGES.noInfo)
  assert.equal(collector.start([link(1)]), null)
  assert.equal(r.started.length, 1)
})

test('without the downloader the links wait, and are read once it is there', async () => {
  const r = rig()
  r.over.helper = null
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([link(1)])
  assert.equal(collector.list()[0].message, COLLECTOR_MESSAGES.noHelper)
  assert.equal(r.runs.length, 0)
  r.over.helper = 'C:\\data\\yt-dlp.exe'
  collector.helperReady()
  await until(() => collector.list()[0].state === 'ready', 'it is read')
  assert.equal(collector.list()[0].message, null)
})

test('formats, remove and start: started entries leave the collector in its order, refused ones stay with the reason', async () => {
  const ready = (n: number): CollectorEntry => ({ link: link(n), title: `T${n}`, duration: 1, picture: null, format: 'm4a', state: 'ready', message: null })
  const r = rig([ready(1), ready(2), ready(3), ready(4)])
  const collector = createCollector(r.deps)
  await collector.ready
  assert.equal(collector.list().length, 4, 'the stored list is back after a restart')
  collector.setFormat([link(2)], 'mp3')
  collector.remove([link(4)])
  assert.equal(collector.start([link(3), link(1), link(2)]), null)
  assert.deepEqual(r.started, [{ link: link(1), format: 'm4a', title: 'T1' }, { link: link(2), format: 'mp3', title: 'T2' }, { link: link(3), format: 'm4a', title: 'T3' }])
  assert.deepEqual(collector.list(), [])
  collector.add([link(5)])
  r.over.refuse = SONG_MESSAGES.noFfmpeg
  assert.equal(collector.start([link(5)]), SONG_MESSAGES.noFfmpeg)
  assert.equal(collector.list().length, 1)
})

test('the collector holds at most its limit and says so', async () => {
  const r = rig()
  r.over.helper = null
  const collector = createCollector(r.deps)
  await collector.ready
  const many = Array.from({ length: MAX_ENTRIES + 3 }, (_, n) => `https://www.youtube.com/watch?v=${String(n).padStart(11, 'c')}`)
  assert.equal(collector.add(many), COLLECTOR_MESSAGES.full)
  assert.equal(collector.list().length, MAX_ENTRIES)
})

test('auto collect takes every video the Browser opens while it is on, each visit once', () => {
  const got: string[] = []
  const auto = createAutoCollect((one) => { got.push(one); return null }, () => assert.fail('nothing to tell'))
  auto.pageShown(link(1))
  assert.deepEqual(got, [], 'off: nothing happens')
  auto.setEnabled(true, `${link(1)}&t=5s`)
  assert.deepEqual(got, [link(1)], 'switching on takes the video shown right now')
  auto.pageShown(link(1))
  auto.pageShown(link(1))
  assert.equal(got.length, 1, 'a page that reports itself again (or was started meanwhile) is not taken twice')
  auto.pageShown('https://www.youtube.com/results?search_query=x')
  auto.pageShown(link(2))
  auto.pageShown(link(1))
  assert.deepEqual(got, [link(1), link(2), link(1)], 'search pages are skipped; opening a video again takes it again')
  auto.setEnabled(false, link(3))
  auto.pageShown(link(3))
  assert.equal(got.length, 3, 'off again: nothing more')
})

test('auto collect tells once that the collector is full, and again only after a link fitted in', () => {
  const told: string[] = []
  let refusal: string | null = COLLECTOR_MESSAGES.full
  const auto = createAutoCollect(() => refusal, (message) => told.push(message))
  auto.setEnabled(true, link(1))
  auto.pageShown(link(2))
  assert.deepEqual(told, [COLLECTOR_MESSAGES.full], 'not for every page')
  refusal = null
  auto.pageShown(link(3))
  refusal = COLLECTOR_MESSAGES.full
  auto.pageShown(link(4))
  assert.equal(told.length, 2)
  auto.setEnabled(false, link(4))
  auto.setEnabled(true, link(4))
  assert.equal(told.length, 3, 'switching it on is a new start')
})

test('saved links are found by file in any letter case, and the newest wins', async () => {
  const written: unknown[] = []
  const sources = createSources(async () => [{ file: 'C:\\Music\\Downloads\\A.m4a', link: link(1), kind: 'audio' }], async (list) => { written.push(list) })
  await sources.ready
  assert.deepEqual(sources.sourceOf('c:\\music\\downloads\\a.M4A'), { link: link(1), kind: 'audio' })
  sources.remember('C:\\Music\\Downloads\\A.m4a', link(2), 'video')
  assert.deepEqual(sources.sourceOf('C:\\Music\\Downloads\\A.m4a'), { link: link(2), kind: 'video' })
  assert.equal(sources.sourceOf('C:\\Other.m4a'), null)
  await until(() => written.length === 1, 'the list is saved')
})

const LIST = 'https://www.youtube.com/playlist?list=PLbbbbbbbbbbbbbbbb'

/** What the helper prints for a playlist: a playlist line and a song line per song (as the real one does). */
function listOutput(title: string, total: number, songs: Array<[number, string, string]>): string {
  return songs.map(([position, id, name]) => `${LIST_TAG}|${total}|${title}\n${ITEM_TAG}|${String(position).padStart(2, '0')}|${id}|125|${name}`).join('\n')
}

test('playlist links: a playlist page and a video inside a playlist name it; Mixes and personal lists do not', () => {
  assert.equal(playlistLink('https://music.youtube.com/playlist?list=PLbbbbbbbbbbbbbbbb&si=x'), LIST)
  assert.equal(playlistLink('https://www.youtube.com/watch?v=bbbbbbbbbb1&list=PLbbbbbbbbbbbbbbbb&index=3'), LIST)
  assert.equal(playlistLink('https://www.youtube.com/watch?v=bbbbbbbbbb1&list=RDbbbbbbbbbbb'), null, 'a Mix')
  assert.equal(playlistLink('https://www.youtube.com/playlist?list=WL'), null, 'Watch later')
  assert.equal(playlistLink('https://evil.example/playlist?list=PLbbbbbbbbbbbbbbbb'), null)
  assert.equal(playlistLink('https://www.youtube.com/playlist?list=PL;rm -rf'), null)
  const text = `${LIST}\nhttps://www.youtube.com/watch?v=bbbbbbbbbb1&list=RDbbbbbbbbbbb https://youtu.be/bbbbbbbbbb2?list=PLbbbbbbbbbbbbbbbb`
  assert.deepEqual(linksIn(text), [LIST, link(1), link(2)], 'the Mix video stays a video; youtu.be links stay videos')
  assert.deepEqual(sanitizeLinks([LIST, `${LIST}&x=1`]), [LIST])
  assert.equal(folderNameFor('AC/DC: Best of <Live>?. '), 'AC DC Best of Live')
  assert.equal(folderNameFor('con'), 'YouTube playlist')
  assert.equal(folderNameFor(''), 'YouTube playlist')
  assert.equal(placePrefix(7, 9), '07 - ')
  assert.equal(placePrefix(7, 120), '007 - ')
})

test('a playlist is read once and its songs come in order; gone songs are left out', () => {
  const args = listArgs(LIST)
  assert.deepEqual(args.slice(-2), ['--', LIST])
  assert.ok(args.includes('--flat-playlist') && !args.includes('-o') && !args.some((arg) => arg.startsWith('home:')), 'nothing is saved')
  const out = `[youtube:tab] x\n${listOutput('My | List', 5, [[2, 'bbbbbbbbbb2', 'Two | B'], [1, 'bbbbbbbbbb1', 'One'], [3, 'bbbbbbbbbb3', '[Private video]'], [4, 'bad', 'Bad id']])}\r\n`
  assert.deepEqual(parseListOutput(out), {
    title: 'My | List',
    total: 5,
    songs: [{ position: 1, link: link(1), title: 'One', duration: 125 }, { position: 2, link: link(2), title: 'Two | B', duration: 125 }],
  })
  assert.equal(parseListOutput('nothing'), null)
})

test('a collected playlist expands in its place into its songs; they start into the playlist with their place', async () => {
  const r = rig()
  r.over.answer = (target) => (target === LIST
    ? { code: 0, stdout: listOutput('Road trip', 3, [[1, 'bbbbbbbbbb1', 'One'], [2, 'bbbbbbbbbb2', 'Two'], [3, 'bbbbbbbbbb3', 'Three']]), stderr: '' }
    : { code: 0, stdout: `${INFO_TAG}|61|Title ${target.slice(-1)}\n`, stderr: '' })
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([link(2)])
  await until(() => collector.list()[0].state === 'ready', 'the single link is read')
  collector.add([link(9), LIST])
  assert.equal(collector.list()[2].state, 'reading')
  collector.setFormat([LIST], 'mkv')
  await until(() => collector.list().length === 4 && collector.list().every((entry) => entry.link !== LIST), 'the playlist is expanded')
  const list = collector.list()
  assert.deepEqual(list.map((entry) => entry.link), [link(9), link(1), link(2), link(3)], 'the waiting single song joins the group, in the playlist place')
  assert.deepEqual(list.slice(1).map((entry) => [entry.title, entry.format, entry.state, entry.list?.position]), [['One', 'mkv', 'ready', 1], ['Two', 'mkv', 'ready', 2], ['Three', 'mkv', 'ready', 3]])
  assert.deepEqual(list[1].list, { id: 'PLbbbbbbbbbbbbbbbb', title: 'Road trip', position: 1, total: 3 })
  assert.equal(r.runs.filter((target) => target === LIST).length, 1, 'read once, not song by song')
  await until(() => collector.list()[1].picture === PICTURE, 'the first song gets the group picture')
  assert.equal(collector.list()[2].picture, null)
  assert.equal(collector.start([link(3), link(1)]), null)
  assert.deepEqual(r.started.map((item) => [item.link, item.list?.position]), [[link(1), 1], [link(3), 3]])
  assert.equal(sanitizeCollector({ entries: collector.list() }).length, 2, 'the group survives a restart')
  assert.deepEqual(sanitizeCollector({ entries: collector.list() })[1].list, { id: 'PLbbbbbbbbbbbbbbbb', title: 'Road trip', position: 2, total: 3 })
})

test('a playlist that cannot be read says so and stays; one being read cannot start yet', async () => {
  const r = rig()
  let answer = { code: 1, stdout: '', stderr: 'ERROR: [youtube:tab] PLx: Unable to download API page: HTTP Error 400' }
  r.over.answer = () => answer
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([LIST])
  await until(() => collector.list()[0].state === 'problem', 'the reading fails')
  assert.equal(collector.list()[0].message, COLLECTOR_MESSAGES.noList)
  assert.equal(collector.start([LIST]), null, 'a failed playlist has nothing to start')
  assert.equal(r.started.length, 0)
  answer = { code: 0, stdout: listOutput('Empty', 1, [[1, 'bbbbbbbbbb1', '[Deleted video]']]), stderr: '' }
  collector.remove([LIST])
  r.over.helper = null
  collector.add([LIST])
  assert.equal(collector.start([LIST]), COLLECTOR_MESSAGES.listWaits)
  r.over.helper = 'C:\\data\\yt-dlp.exe'
  collector.helperReady()
  await until(() => collector.list()[0].state === 'problem', 'the empty playlist is read')
  assert.equal(collector.list()[0].message, COLLECTOR_MESSAGES.emptyList)
})

test('auto collect takes a playlist page, but a video played inside a playlist only as the video', () => {
  const got: string[] = []
  const auto = createAutoCollect((one) => { got.push(one); return null }, () => assert.fail('nothing to tell'))
  auto.setEnabled(true, 'https://www.youtube.com/playlist?list=PLbbbbbbbbbbbbbbbb&si=1')
  auto.pageShown('https://www.youtube.com/watch?v=bbbbbbbbbb1&list=PLbbbbbbbbbbbbbbbb')
  assert.deepEqual(got, [LIST, link(1)])
})

test('the page words of a playlist: its rows, header line and groups', () => {
  const song = (n: number, format: DownloadFormat = 'm4a'): CollectorEntry => ({ link: link(n), title: `S${n}`, duration: 60, picture: null, format, state: 'ready', message: null, list: { id: 'PLbbbbbbbbbbbbbbbb', title: 'Road', position: n, total: 5 } })
  const single: CollectorEntry = { link: link(9), title: 'One', duration: 1, picture: null, format: 'm4a', state: 'ready', message: null }
  const waiting: CollectorEntry = { ...single, link: LIST, title: null, state: 'reading' }
  assert.equal(entryInfo(waiting), 'Playlist · reading its songs · M4A song')
  assert.equal(entryInfo({ ...waiting, state: 'problem', message: 'Gone.' }), 'Playlist · Gone.')
  const blocks = collectorBlocks([single, song(1), song(2), waiting])
  assert.deepEqual(blocks.map((block) => (block.type === 'single' ? block.entry.link : block.entries.length)), [link(9), 2, LIST])
  assert.equal(groupInfo([song(1), song(2)], 5), 'Playlist · 2 songs of 5 · as M4A songs · saved into a folder of its name')
  assert.equal(groupInfo([song(1, 'mp4')], 1), 'Playlist · 1 song · as MP4 videos · saved into a folder of its name')
  assert.equal(groupInfo([song(1, 'mp3'), song(2)], 5), 'Playlist · 2 songs of 5 · as songs · saved into a folder of its name')
  assert.equal(groupInfo([song(1, 'mp4'), song(2)], 5), 'Playlist · 2 songs of 5 · 1 as videos · saved into a folder of its name')
  assert.equal(collectorTotal([single, song(1), song(2)]), '3 links · 1 playlist · 3 as songs · 0 as videos')
})

test('the page words: length and kind per row, totals at the top', () => {
  const entry: CollectorEntry = { link: link(1), title: 'T', duration: 61, picture: null, format: 'mp4', state: 'ready', message: null }
  assert.equal(entryInfo(entry), '1:01 · MP4 video')
  assert.equal(entryInfo({ ...entry, state: 'reading', duration: null, format: 'mp3' }), 'Reading title and length · MP3 song')
  assert.equal(entryInfo({ ...entry, state: 'problem', duration: null, message: 'Gone.' }), 'MP4 video · Gone.')
  assert.equal(collectorTotal([]), 'Links wait here until you start them.')
  assert.equal(collectorTotal([entry, { ...entry, format: 'ogg', state: 'reading' }]), '2 links · 1 as songs · 1 as videos · 1 being read')
})

const FILE = 'https://cdn.example/v/ep1.mp4?token=abc'
const foundFile = (url = FILE) => ({ url, name: 'Episode: 1', picture: PICTURE, file: { referer: 'https://site.example/', ext: 'mp4', kind: 'video' as const, size: 921600 } })

test('found files wait in the collector ready, keep their type, are never read by the downloader, and start as files', async () => {
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  assert.equal(collector.addFiles([foundFile(), foundFile()]), null)
  collector.add([link(1)])
  await until(() => collector.list()[1].state === 'ready', 'the video is read')
  const [file] = collector.list()
  assert.deepEqual(file, { link: FILE, title: 'Episode 1', duration: null, picture: PICTURE, format: 'mp4', state: 'ready', message: null, file: { referer: 'https://site.example/', ext: 'mp4', kind: 'video', size: 921600 } })
  assert.deepEqual(r.runs, [link(1)], 'only the YouTube link is read')
  collector.setFormat([FILE, link(1)], 'mp3')
  assert.deepEqual(collector.list().map((entry) => entry.format), ['mp4', 'mp3'], 'a found file is saved as it is')
  assert.equal(collector.start([FILE, link(1)]), null)
  assert.deepEqual(r.files.map((entry) => entry.link), [FILE])
  assert.deepEqual(r.started.map((entry) => entry.link), [link(1)])
  assert.deepEqual(collector.list(), [])
  await until(() => r.saved.at(-1)?.length === 0, 'the empty list is saved')
})

test('a found file that cannot start stays with the reason; stored found files are checked', async () => {
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  collector.addFiles([foundFile()])
  r.over.refuse = 'No music folder.'
  assert.equal(collector.start([FILE]), 'No music folder.')
  assert.equal(collector.list().length, 1)
  const stored = collector.list()[0]
  assert.deepEqual(sanitizeCollector({ entries: [stored] }), [stored], 'a found file survives a restart')
  const bad = [
    { ...stored, link: 'file:///C:/x.mp4' },
    { ...stored, file: { ...stored.file, ext: 'exe' } },
    { ...stored, file: { ...stored.file, referer: 'javascript:1' } },
    { ...stored, file: { ...stored.file, kind: 'other' } },
    { ...stored, file: 'x' },
  ]
  assert.deepEqual(sanitizeCollector({ entries: bad }), [])
  assert.deepEqual(sanitizeLinks([FILE, 'file:///C:/x.mp4', `${link(2)}&t=1`]), [FILE], 'an action may name a found file, never a file of the PC or an unclean YouTube link')
  assert.equal(entryInfo(stored), 'MP4 · 900 KB · site.example · found in the Browser')
})

test('a format action from the page is checked: only the seven formats, only clean links', () => {
  assert.deepEqual(sanitizeCollectorAction({ type: 'format', links: [link(1), 'file:///C:/x', `${link(2)}&t=1`], format: 'mp3' }), { type: 'format', links: [link(1)], format: 'mp3' })
  assert.equal(sanitizeCollectorAction({ type: 'format', links: [link(1)], format: 'exe' }), null)
  assert.equal(sanitizeCollectorAction({ type: 'kind', links: [link(1)], kind: 'video' }), null, 'the old song or video action is gone')
})

test('own folder names are made safe for Windows; unusable ones leave nothing', () => {
  assert.equal(ownFolderName('  Dragonball:  Z Kai?. '), 'Dragonball Z Kai')
  assert.ok(!/[\\/]/.test(ownFolderName('..\\..\\Windows') ?? '/'), 'no way out of the folder')
  assert.equal(ownFolderName('???'), null)
  assert.equal(ownFolderName('con'), null)
  assert.equal(ownFolderName(''), null)
  assert.equal(ownFolderName(5), null)
  assert.equal(ownFolderName('a'.repeat(150))?.length, 100)
})

test('own folders go into Downloads of the first video folder, else Videos\\Brita Music, and sound into the first music folder', () => {
  const roots = { music: 'C:\\Music', videos: 'D:\\Videos', windowsVideos: 'C:\\Users\\me\\Videos' }
  assert.deepEqual(ownFolderPlace('video', 'Show', roots), { home: path.join('D:\\Videos', 'Downloads', 'Show'), root: 'D:\\Videos', where: 'the folder “Videos\\Downloads\\Show”' })
  assert.deepEqual(ownFolderPlace('video', 'Show', { ...roots, videos: null }), { home: path.join('C:\\Users\\me\\Videos', 'Brita Music', 'Show'), root: 'C:\\Users\\me\\Videos', where: 'the folder “Videos\\Brita Music\\Show”' })
  assert.deepEqual(ownFolderPlace('audio', 'Show', roots), { home: path.join('C:\\Music', 'Show'), root: 'C:\\Music', where: 'the playlist “Show”' })
  assert.equal(ownFolderPlace('audio', 'Show', { ...roots, music: null }), null)
})

test('a folder action from the page is checked; set on chosen entries it is kept, shown, carried to a playlist\'s songs and started with', async () => {
  assert.deepEqual(sanitizeCollectorAction({ type: 'folder', links: [link(1)], name: 'Show' }), { type: 'folder', links: [link(1)], name: 'Show' })
  assert.equal(sanitizeCollectorAction({ type: 'folder', links: [link(1)] }), null)
  const r = rig()
  r.over.answer = (target) => (target === LIST
    ? { code: 0, stdout: listOutput('Road trip', 2, [[1, 'bbbbbbbbbb4', 'Four'], [2, 'bbbbbbbbbb5', 'Five']]), stderr: '' }
    : { code: 0, stdout: `${INFO_TAG}|61|Title ${target.slice(-1)}\n`, stderr: '' })
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([link(1), link(2), link(3), LIST])
  collector.setFolder([link(1), link(2), LIST], ' Dragonball: Z Kai ')
  await until(() => collector.list().length === 5 && collector.list().every((entry) => entry.state === 'ready'), 'all are read and the playlist expanded')
  const list = collector.list()
  assert.deepEqual(list.map((entry) => entry.folder), ['Dragonball Z Kai', 'Dragonball Z Kai', undefined, 'Dragonball Z Kai', 'Dragonball Z Kai'], 'reading keeps it; the playlist\'s songs carry it')
  assert.equal(entryInfo(list[0]), '1:01 · M4A song · into “Dragonball Z Kai”')
  assert.equal(groupInfo(list.slice(3), 2), 'Playlist · 2 songs · as M4A songs · into “Dragonball Z Kai”')
  assert.deepEqual(sanitizeCollector({ entries: list }).map((entry) => entry.folder), list.map((entry) => entry.folder), 'kept over a restart')
  assert.equal(sanitizeCollector({ entries: [{ ...list[0], folder: '<>' }] })[0].folder, undefined, 'a stored name that cannot be a folder is dropped')
  const saves = r.saved.length
  collector.setFolder([link(1)], 'Dragonball Z Kai')
  assert.equal(r.saved.length, saves, 'the same folder changes nothing')
  collector.setFolder([link(2)], '   ')
  assert.equal(collector.list()[1].folder, undefined, 'an empty name takes it off')
  assert.equal(collector.start([link(1), link(2), link(4)]), null)
  assert.deepEqual(r.started.map((item) => [item.link, item.folder, item.list?.position]), [[link(1), 'Dragonball Z Kai', undefined], [link(2), undefined, undefined], [link(4), 'Dragonball Z Kai', 1]])
})

test('"Fix names" names episodes and films, says what was not clear, and is kept over a restart', async () => {
  assert.deepEqual(sanitizeCollectorAction({ type: 'tidy', links: [link(1)] }), { type: 'tidy', links: [link(1)] })
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  const found = (n: number, name: string) => ({ url: `https://cdn.example.com/${n}/master.m3u8`, name, picture: null, file: { referer: 'https://example.com/', ext: 'mp4', kind: 'video' as const, size: null, stream: 'hls' as const } })
  const files = [
    found(1, 'Dragonball.Z.Kai.Ep.078.German.AC3.720p.BluRay.x264-AST4u.mp4 ansehen - VOE Content Delivery Network (CDN) & Video Cloud'),
    found(2, 'Alien.Romulus.2024.German.1080p.BluRay.x264-GRP'), found(3, 'Birthday party'),
  ]
  collector.addFiles(files)
  const urls = files.map((file) => file.url)
  assert.equal(collector.tidy(urls), 'Not clear, so left as they are: 1 of 3 names. Use the pencil to name them yourself.')
  const list = collector.list()
  assert.deepEqual(list.map((entry) => entry.title), ['Dragonball Z Kai S01E078', 'Alien Romulus (2024)', 'Birthday party'])
  assert.deepEqual(list.map((entry) => entry.series), [{ show: 'Dragonball Z Kai', season: 1 }, undefined, undefined])
  assert.match(entryInfo(list[0]), /into “Dragonball Z Kai\\Season 01”$/)
  assert.deepEqual(sanitizeCollector({ entries: list }), list, 'kept over a restart')
  assert.equal(sanitizeCollector({ entries: [{ ...list[0], series: { show: '..\\x', season: 1.5 } }] })[0].series, undefined, 'a stored season that is none is dropped')
  assert.equal(collector.tidy([urls[0]]), null, 'a second click changes nothing')
  assert.equal(collector.tidy([urls[2]]), 'No series or film name was recognised. Use the pencil to name them yourself.')
  collector.setFolder([urls[0]], 'Mine')
  assert.match(entryInfo(collector.list()[0]), /into “Mine”$/, 'a folder of its own wins')
})

test('an entry can be renamed; an episode\'s folder follows its name, and a late title does not replace it', async () => {
  assert.deepEqual(sanitizeCollectorAction({ type: 'rename', links: [link(1), link(2)], name: 'New' }), { type: 'rename', links: [link(1)], name: 'New' })
  assert.equal(sanitizeCollectorAction({ type: 'rename', links: [link(1)] }), null)
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  collector.add([link(1)], 'Show Folge 7')
  collector.rename(link(1), ' My: name ')
  await until(() => collector.list()[0].state === 'ready', 'the title is read')
  assert.equal(collector.list()[0].title, 'My name')
  collector.rename(link(1), '  ')
  assert.equal(collector.list()[0].title, 'My name', 'an empty name keeps the old one')
  collector.setFormat([link(1)], 'mp4')
  collector.rename(link(1), 'Show Folge 7')
  assert.equal(collector.list()[0].series, undefined, 'renaming alone gives no folder')
  collector.tidy([link(1)])
  collector.rename(link(1), 'Show S02E01')
  assert.deepEqual(collector.list()[0].series, { show: 'Show', season: 2 })
  assert.equal(collector.start([link(1)]), null)
  assert.deepEqual(r.started, [{ link: link(1), format: 'mp4', title: 'Show S02E01', series: { show: 'Show', season: 2 }, named: true }])
})

test('songs and playlist songs are not touched by "Fix names"', async () => {
  const song: CollectorEntry = { link: link(1), title: 'Show Folge 7', duration: 1, picture: null, format: 'm4a', state: 'ready', message: null }
  const r = rig([song, { ...song, link: link(2), format: 'mp4', list: { id: 'PLabcdefghijk', title: 'L', position: 1, total: 1 } }])
  const collector = createCollector(r.deps)
  await collector.ready
  assert.equal(collector.tidy([link(1), link(2)]), 'No series or film name was recognised. Use the pencil to name them yourself.')
  assert.deepEqual(collector.list().map((entry) => entry.title), ['Show Folge 7', 'Show Folge 7'])
  collector.addFiles([{ url: 'https://cdn.example.com/7.mp4', name: 'Show Folge 8', picture: null, file: { referer: 'https://example.com/', ext: 'mp4', kind: 'video', size: null } }])
  assert.equal(collector.tidy(collector.list().map((entry) => entry.link)), null, 'songs do not count as unclear')
})

test('a found file with its own folder starts with it', async () => {
  const r = rig()
  const collector = createCollector(r.deps)
  await collector.ready
  const url = 'https://cdn.example.com/episode-1.mp4'
  collector.addFiles([{ url, name: 'Episode 1', picture: null, file: { referer: 'https://example.com/', ext: 'mp4', kind: 'video', size: 1000 } }])
  collector.setFolder([url], 'Show')
  assert.equal(collector.start([url]), null)
  assert.equal(r.files[0].folder, 'Show')
})
