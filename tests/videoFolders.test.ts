// Step 3b: video folders, the Videos page listing, the filter that keeps their files out of the songs, and stills.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { serveSong } from '../src/main/media.ts'
import { buildLibrary, scanFolder, withoutVideoFolders } from '../src/main/scan.ts'
import { createStills, stillArgs, stillName, STILL_AT } from '../src/main/stills.ts'
import { listVideoFolder, trailOf, VIDEO_MESSAGES } from '../src/main/videoFolders.ts'
import { videoFolderWhere } from '../src/main/songDownloadModel.ts'

let base: string
const at = (relative: string) => path.join(base, relative)

async function put(relative: string, body = 'x'): Promise<void> {
  await mkdir(path.dirname(at(relative)), { recursive: true })
  await writeFile(at(relative), body)
}

before(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'brita-videos-'))
  await put('Videos/loose 10.mp4')
  await put('Videos/loose 2.mkv')
  await put('Videos/notes.txt')
  await put('Videos/clip.M4V')
  await put('Videos/Films/Film b.webm')
  await put('Videos/Films/Film a.mkv')
  await put('Videos/Films/Deeper/inside.mp4')
  await put('Videos/Only Folders/Sub/deep.mp4')
  await put('Videos/$RECYCLE.BIN/gone.mp4')
  await put('Music/Rock/song.mp3')
  await put('Music/Music Videos/clip.mp4')
  await put('Music/Music Videos/Live/live.mp4')
  await put('Music/loose.mp3')
})

after(async () => {
  await rm(base, { recursive: true, force: true })
})

test('a video folder lists its subfolders and its videos by name, numbers in order; other files and the recycle bin are left out', async () => {
  const listing = await listVideoFolder(at('Videos'), [at('Videos')])
  assert.equal(listing.problem, null)
  assert.deepEqual(listing.folders.map((tile) => tile.name), ['Films', 'Only Folders'])
  assert.deepEqual(listing.videos.map((video) => video.title), ['clip', 'loose 2', 'loose 10'])
  assert.deepEqual(listing.videos.map((video) => video.ext), ['m4v', 'mkv', 'mp4'])
  assert.ok(listing.videos.every((video) => video.playlist === null && video.artist === ''))
})

test('a folder tile carries the first video directly inside it as its picture, or none', async () => {
  const listing = await listVideoFolder(at('Videos'), [at('Videos')])
  assert.equal(listing.folders[0].picture, at('Videos/Films/Film a.mkv'))
  assert.equal(listing.folders[1].picture, null, 'a folder with only folders inside has no picture')
})

test('a subfolder lists with the path back to its video folder', async () => {
  const listing = await listVideoFolder(at('Videos/Films/Deeper'), [at('Music'), at('Videos')])
  assert.deepEqual(listing.trail.map((tile) => [tile.name, tile.path]), [['Videos', at('Videos')], ['Films', at('Videos/Films')], ['Deeper', at('Videos/Films/Deeper')]])
  assert.deepEqual(trailOf(at('Videos'), at('Videos')).map((tile) => tile.name), ['Videos'])
})

test('a folder outside every video folder is not read, a missing one says so in plain words', async () => {
  const outside = await listVideoFolder(at('Music'), [at('Videos')])
  assert.equal(outside.problem, VIDEO_MESSAGES.outside)
  assert.deepEqual(outside.videos, [])
  const missing = await listVideoFolder(at('Videos/Gone'), [at('Videos')])
  assert.equal(missing.problem, VIDEO_MESSAGES.unreadable)
  assert.equal(missing.trail.length, 2)
})

test('videos inside a video folder are neither songs nor playlists, the rest of the music folder stays', async () => {
  const scan = await scanFolder(at('Music'))
  const filtered = withoutVideoFolders(scan, [at('music/music videos')])
  const library = buildLibrary([filtered])
  assert.deepEqual(library.playlists.map((playlist) => playlist.name), ['Rock'])
  assert.deepEqual(library.songs.map((song) => path.basename(song.path)).sort(), ['loose.mp3', 'song.mp3'])
  assert.equal(withoutVideoFolders(scan, []), scan, 'without video folders nothing changes')
  assert.equal(withoutVideoFolders(scan, [at('Music')]).songs.length, 0, 'a music folder that is also a video folder lists nothing')
  const deeper = buildLibrary([withoutVideoFolders(scan, [at('Music/Music Videos/Live')])])
  assert.deepEqual(deeper.songs.filter((song) => song.playlist === 'music videos').map((song) => path.basename(song.path)), ['clip.mp4'], 'only the part inside the video folder goes')
})

test('the media server plays videos from video folders, MKV and M4V too, and nothing else from there', async () => {
  const ask = (file: string, videos: string[]) => serveSong(new Request(`http://media/${encodeURIComponent(file)}`), () => [at('Music')], () => videos)
  const mkv = await ask(at('Videos/loose 2.mkv'), [at('Videos')])
  assert.equal(mkv.status, 200)
  assert.equal(mkv.headers.get('Content-Type'), 'video/x-matroska')
  assert.equal((await ask(at('Videos/clip.M4V'), [at('Videos')])).headers.get('Content-Type'), 'video/mp4')
  assert.equal((await ask(at('Videos/notes.txt'), [at('Videos')])).status, 403, 'a text file is not served')
  assert.equal((await ask(at('Videos/loose 2.mkv'), [])).status, 403, 'a forgotten video folder is closed')
  assert.equal((await ask(at('Music/Rock/song.mp3'), [])).status, 200, 'music folders work as before')
})

test('the still is one JPEG picture taken at a fixed time, and its name changes with the file', () => {
  assert.deepEqual(stillArgs('C:\\v\\a.mkv', 'C:\\s\\x.part.jpg', 20), ['-hide_banner', '-loglevel', 'error', '-ss', '20', '-i', 'C:\\v\\a.mkv', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', '-y', 'C:\\s\\x.part.jpg'])
  assert.equal(stillName('C:\\V\\A.mkv', 10, 5), stillName('c:\\v\\a.mkv', 10, 5), 'the case of the path does not matter')
  assert.notEqual(stillName('C:\\v\\a.mkv', 10, 5), stillName('C:\\v\\a.mkv', 11, 5))
  assert.match(stillName('C:\\v\\a.mkv', 10, 5), /^[0-9a-f]{40}\.jpg$/)
})

test('stills are made once with ffmpeg, kept, and a short video gets the picture from its start', async () => {
  const folder = at('stills')
  const calls: string[][] = []
  const stills = createStills({
    folder,
    ffmpeg: () => 'C:\\ff\\ffmpeg.exe',
    run: async (_exe, args) => {
      calls.push([...args])
      // The stand-in writes a picture only from the start, like ffmpeg for a video shorter than the first time.
      if (args[args.indexOf('-ss') + 1] === '0') await writeFile(args[args.length - 1], 'jpeg')
    },
  })
  const file = at('Videos/loose 10.mp4')
  const [one, two] = await Promise.all([stills.get(file), stills.get(file)])
  assert.equal(Buffer.from(one!.data).toString(), 'jpeg')
  assert.equal(two?.type, 'image/jpeg')
  assert.deepEqual(calls.map((args) => args[args.indexOf('-ss') + 1]), STILL_AT.map(String), 'one try per time, for both asks together')
  assert.deepEqual((await readdir(folder)).filter((name) => name.endsWith('.jpg')).length, 1, 'one kept picture, no unfinished one')
  assert.ok((await stills.get(file)) !== null)
  assert.equal(calls.length, STILL_AT.length, 'a kept picture is not made again')
})

test('without ffmpeg or for a video ffmpeg cannot read, there is no still, and a failed one is not tried again', async () => {
  let tries = 0
  const none = createStills({ folder: at('stills-none'), ffmpeg: () => null, run: async () => { tries++ } })
  assert.equal(await none.get(at('Videos/clip.M4V')), null)
  assert.equal(tries, 0)
  const broken = createStills({ folder: at('stills-broken'), ffmpeg: () => 'ffmpeg.exe', run: async () => { tries++; throw new Error('not a video') } })
  assert.equal(await broken.get(at('Videos/clip.M4V')), null)
  assert.equal(await broken.get(at('Videos/clip.M4V')), null)
  assert.equal(tries, STILL_AT.length)
  assert.ok(!existsSync(at('stills-none')))
})

test('the Downloads texts name a video folder by its last part', () => {
  assert.equal(videoFolderWhere('D:\\Benutzer\\Britakee\\Videos'), 'the folder “Videos\\Downloads”')
  assert.equal(videoFolderWhere('E:\\'), 'the folder “E:\\Downloads”')
})
