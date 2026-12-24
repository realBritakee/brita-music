// The playlist of the page the Browser shows: when it is read, what the download menu is told, and collecting it whole.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCollector } from '../src/main/collector.ts'
import { COLLECTOR_MESSAGES, ITEM_TAG, LIST_TAG, MAX_ENTRIES, type PlaylistInfo } from '../src/main/collectorModel.ts'
import { sanitizeMediaAction, sanitizePlaylistAction } from '../src/main/mediaActions.ts'
import { createShownPlaylist } from '../src/main/shownPlaylist.ts'
import { playlistCount, playlistText } from '../src/renderer/src/playlistText.ts'
import type { ShownPlaylistState } from '../src/shared/types.ts'

const video = (n: number) => `https://www.youtube.com/watch?v=bbbbbbbbbb${n}`
const LIST_A = 'https://www.youtube.com/playlist?list=PLaaaaaaaaaaaaaaaa'
const LIST_B = 'https://www.youtube.com/playlist?list=PLbbbbbbbbbbbbbbbb'
const inList = (n: number, list: string) => `${video(n)}&list=${new URL(list).searchParams.get('list')}`
const output = (title: string) => `${LIST_TAG}|3|${title}\n${ITEM_TAG}|01|bbbbbbbbbb1|60|One\n${LIST_TAG}|3|${title}\n${ITEM_TAG}|03|bbbbbbbbbb3|60|Three\n`
const settle = () => new Promise((resolve) => setImmediate(resolve))

function rig() {
  const r = {
    helper: 'yt-dlp.exe' as string | null,
    runs: [] as string[],
    reports: [] as ShownPlaylistState[],
    answers: [] as Array<(result: { code: number; stdout: string; stderr: string }) => void>,
  }
  const shown = createShownPlaylist({
    helper: () => r.helper,
    run: (_exe, args) => new Promise((resolve) => {
      r.runs.push(args[args.length - 1])
      r.answers.push(resolve)
    }),
    report: (state) => r.reports.push(state),
  })
  return { r, shown }
}

test('a video inside a playlist has its playlist read once, also when the next song plays', async () => {
  const { r, shown } = rig()
  shown.pageShown(video(1))
  assert.deepEqual([shown.state(), r.runs], [{ kind: 'none' }, []])
  shown.pageShown(inList(1, LIST_A))
  shown.pageShown(inList(1, LIST_A))
  assert.deepEqual(shown.state(), { kind: 'reading' })
  assert.equal(shown.current(), null)
  r.answers[0]({ code: 0, stdout: output('Mine'), stderr: '' })
  await settle()
  assert.deepEqual(r.reports.at(-1), { kind: 'ready', title: 'Mine', songs: 2, total: 3 })
  shown.pageShown(inList(3, LIST_A))
  assert.deepEqual(r.runs, [LIST_A])
  assert.deepEqual(shown.current()?.info.songs.map((song) => [song.position, song.link]), [[1, video(1)], [3, video(3)]])
  shown.pageShown(video(1))
  assert.deepEqual([shown.state(), shown.current()], [{ kind: 'none' }, null])
})

test('a late answer for a playlist that was left is not shown', async () => {
  const { r, shown } = rig()
  shown.pageShown(inList(1, LIST_A))
  shown.pageShown(inList(1, LIST_B))
  r.answers[0]({ code: 0, stdout: output('Old'), stderr: '' })
  await settle()
  assert.deepEqual(shown.state(), { kind: 'reading' })
  r.answers[1]({ code: 0, stdout: output('New'), stderr: '' })
  await settle()
  assert.equal(shown.current()?.info.title, 'New')
})

test('an unreadable playlist says why and is tried again on its next page; without the downloader it waits', async () => {
  const { r, shown } = rig()
  r.helper = null
  shown.pageShown(inList(1, LIST_A))
  assert.equal(r.runs.length, 0)
  r.helper = 'yt-dlp.exe'
  shown.helperReady()
  r.answers[0]({ code: 1, stdout: '', stderr: 'ERROR: not there' })
  await settle()
  assert.deepEqual(shown.state(), { kind: 'problem', message: COLLECTOR_MESSAGES.noList })
  shown.pageShown(inList(1, LIST_A))
  assert.equal(r.runs.length, 1, 'the same page alone is no new try')
  shown.pageShown(inList(3, LIST_A))
  assert.equal(r.runs.length, 2)
})

const info = (count: number): PlaylistInfo => ({
  title: 'Mine',
  total: count,
  songs: Array.from({ length: count }, (_, at) => ({ position: at + 1, link: `https://www.youtube.com/watch?v=c${String(at + 1).padStart(10, '0')}`, title: `Song ${at + 1}`, duration: 60 })),
})

function emptyCollector() {
  return createCollector({
    load: async () => [], save: async () => {}, helper: () => null, run: async () => ({ code: 1, stdout: '', stderr: '' }),
    picture: async () => null, report: () => {}, start: () => null, startFile: () => null,
  })
}

test('a read playlist is collected as one group in its format; missing songs join the group; a full collector says so', async () => {
  const collector = emptyCollector()
  await collector.ready
  assert.equal(collector.addPlaylist(LIST_A, info(3), 'mp3'), null)
  collector.add([video(9)], null, 'mp4')
  assert.deepEqual(collector.list().map((entry) => [entry.title, entry.format, entry.list?.position]), [['Song 1', 'mp3', 1], ['Song 2', 'mp3', 2], ['Song 3', 'mp3', 3], [null, 'mp4', undefined]])
  collector.remove([info(3).songs[1].link])
  assert.equal(collector.addPlaylist(LIST_A, info(3), 'mp3'), null)
  assert.deepEqual(collector.list().map((entry) => entry.title), ['Song 1', 'Song 3', 'Song 2', null], 'nothing twice, the group stays together')
  assert.equal(collector.addPlaylist(LIST_B, info(MAX_ENTRIES), 'm4a'), COLLECTOR_MESSAGES.full)
  assert.equal(collector.list().length, MAX_ENTRIES)
})

test('requests of the download menu are checked', () => {
  assert.deepEqual(sanitizePlaylistAction({ type: 'download', format: 'mp3', link: 'https://evil.example' }), { type: 'download', format: 'mp3' })
  assert.deepEqual([sanitizePlaylistAction({ type: 'download', format: 'exe' }), sanitizePlaylistAction({ type: 'remove', format: 'mp3' }), sanitizePlaylistAction(null)], [null, null, null])
  assert.deepEqual(sanitizeMediaAction({ type: 'collect-page', format: 'mp4' }), { type: 'collect-page', format: 'mp4' })
})

test('the menu names the playlist and how many songs can be saved', () => {
  const all: ShownPlaylistState = { kind: 'ready', title: 'Mine', songs: 16, total: 16 }
  assert.equal(playlistCount(all), '16 songs')
  assert.equal(playlistCount({ ...all, songs: 1 }), '1 song of 16')
  assert.equal(playlistCount({ kind: 'reading' }), '')
  assert.match(playlistText(all, null), /"Mine"/)
  assert.match(playlistText(all, 'download'), /download list/)
})
