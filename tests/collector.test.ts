// The link collector: finding links in text, reading title and length, keeping the list, starting entries.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCollector, type CollectorDeps } from '../src/main/collector.ts'
import { COLLECTOR_MESSAGES, infoArgs, INFO_TAG, linksIn, MAX_ENTRIES, parseInfoLine, pictureAddress, sanitizeCollector, sanitizeLinks } from '../src/main/collectorModel.ts'
import { SONG_MESSAGES } from '../src/main/songDownloadModel.ts'
import { createAutoCollect } from '../src/main/autoCollect.ts'
import { createSources } from '../src/main/sources.ts'
import { collectorTotal, entryInfo } from '../src/renderer/src/collectorText.ts'
import type { CollectorEntry, DownloadKind } from '../src/shared/types.ts'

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
    { link: link(1), title: 'One', duration: 60, picture: PICTURE, kind: 'video', state: 'ready', message: null },
    { link: link(3), title: null, duration: null, picture: null, kind: 'audio', state: 'reading', message: null },
  ])
  assert.deepEqual(sanitizeCollector(null), [])
  assert.deepEqual(sanitizeLinks([link(1), link(1), `${link(2)}&t=1`, 5, '--exec']), [link(1)])
})

interface Rig {
  deps: CollectorDeps
  saved: CollectorEntry[][]
  reports: CollectorEntry[][]
  runs: string[]
  started: Array<{ link: string; kind: DownloadKind; title: string | null }>
  over: { helper: string | null; refuse: string | null; answer: (link: string) => { code: number; stdout: string; stderr: string } }
}

function rig(stored: CollectorEntry[] = []): Rig {
  const r: Rig = {
    saved: [],
    reports: [],
    runs: [],
    started: [],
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
      start: (target, kind, title) => {
        if (r.over.refuse !== null) return r.over.refuse
        r.started.push({ link: target, kind, title })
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
  assert.deepEqual(collector.list()[0], { link: link(1), title: 'Title 1', duration: 61, picture: PICTURE, kind: 'audio', state: 'ready', message: null })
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

test('kinds, remove and start: started entries leave the collector in its order, refused ones stay with the reason', async () => {
  const ready = (n: number): CollectorEntry => ({ link: link(n), title: `T${n}`, duration: 1, picture: null, kind: 'audio', state: 'ready', message: null })
  const r = rig([ready(1), ready(2), ready(3), ready(4)])
  const collector = createCollector(r.deps)
  await collector.ready
  assert.equal(collector.list().length, 4, 'the stored list is back after a restart')
  collector.setKind([link(2)], 'video')
  collector.remove([link(4)])
  assert.equal(collector.start([link(3), link(1), link(2)]), null)
  assert.deepEqual(r.started, [{ link: link(1), kind: 'audio', title: 'T1' }, { link: link(2), kind: 'video', title: 'T2' }, { link: link(3), kind: 'audio', title: 'T3' }])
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
  const auto = createAutoCollect((one) => got.push(one))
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

test('the page words: length and kind per row, totals at the top', () => {
  const entry: CollectorEntry = { link: link(1), title: 'T', duration: 61, picture: null, kind: 'video', state: 'ready', message: null }
  assert.equal(entryInfo(entry), '1:01 · Music video (MP4)')
  assert.equal(entryInfo({ ...entry, state: 'reading', duration: null, kind: 'audio' }), 'Reading title and length · Song (M4A)')
  assert.equal(entryInfo({ ...entry, state: 'problem', duration: null, message: 'Gone.' }), 'Music video (MP4) · Gone.')
  assert.equal(collectorTotal([]), 'Links wait here until you start them.')
  assert.equal(collectorTotal([entry, { ...entry, kind: 'audio', state: 'reading' }]), '2 links · 1 as songs · 1 as videos · 1 being read')
})
