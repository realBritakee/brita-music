import assert from 'node:assert/strict'
import test from 'node:test'
import { FORMATS, formatName, formatOfFile, isFormat, kindOf, needsFfmpeg } from '../src/shared/formats.ts'
import { downloadArgs, failureMessage, FILE_TAG, formatArgs, nameFromPageTitle, parseOutputLine, percentOf, PROGRESS_TAG, SONG_MESSAGES, songName, TITLE_TAG, VIDEO_FORMAT, videoDownloadArgs, videoLink } from '../src/main/songDownloadModel.ts'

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

test('videoDownloadArgs: picture up to 1080p merged to MP4 with the given ffmpeg, otherwise the same safe list', () => {
  const ffmpeg = 'C:\\Data\\ffmpeg.exe'
  const args = videoDownloadArgs('C:\\Music\\Music Videos', 'C:\\Data\\tmp', LINK, ffmpeg)
  assert.equal(args[args.length - 1], LINK)
  assert.equal(args[args.length - 2], '--')
  for (const wanted of ['--ignore-config', '--no-playlist', '--no-overwrites', '--windows-filenames']) assert.ok(args.includes(wanted), wanted)
  assert.equal(args[args.indexOf('-f') + 1], VIDEO_FORMAT)
  assert.equal(args[args.indexOf('--merge-output-format') + 1], 'mp4')
  assert.equal(args[args.indexOf('--ffmpeg-location') + 1], ffmpeg)
  assert.ok(args.includes('home:C:\\Music\\Music Videos') && args.includes('temp:C:\\Data\\tmp'))
  assert.ok(!args.includes('-x') && !args.includes('--yes-playlist') && !args.includes('--force-overwrites'))
  assert.equal(args.filter((arg) => arg.includes('youtube.com')).length, 1)
  // Every choice in the format is capped at 1080p, so a 4K video never comes down.
  for (const part of VIDEO_FORMAT.split('/')) assert.ok(part.includes('height<=1080'), part)
  // Songs stay as they were: no ffmpeg, no merge.
  const song = downloadArgs('h', 't', LINK)
  assert.ok(!song.includes('--ffmpeg-location') && !song.includes('--merge-output-format'))
})

test('the song and the video list differ only in what they choose', () => {
  const choices = ['-f', '--merge-output-format', '--ffmpeg-location', '--convert-thumbnails', '--embed-thumbnail']
  const strip = (args: string[]) => args.filter((arg, i) => !choices.includes(args[i - 1] ?? '') && !choices.includes(arg))
  assert.deepEqual(strip(videoDownloadArgs('h', 't', LINK, 'f.exe')), strip(downloadArgs('h', 't', LINK)))
  assert.deepEqual(strip(downloadArgs('h', 't', LINK, 'f.exe')), strip(downloadArgs('h', 't', LINK)))
})

test('the thumbnail becomes the cover as JPEG: always for a video, for a song only when ffmpeg is there', () => {
  const ffmpeg = 'C:\\Data\\ffmpeg.exe'
  const hasCover = (args: string[]) => args.includes('--embed-thumbnail') && args[args.indexOf('--convert-thumbnails') + 1] === 'jpg'
  assert.ok(hasCover(videoDownloadArgs('h', 't', LINK, ffmpeg)))
  const song = downloadArgs('h', 't', LINK, ffmpeg)
  assert.ok(hasCover(song))
  assert.equal(song[song.indexOf('--ffmpeg-location') + 1], ffmpeg)
  assert.equal(song[song.indexOf('-f') + 1], 'bestaudio[ext=m4a]', 'the sound is still taken as it is, not converted')
  const bare = downloadArgs('h', 't', LINK)
  assert.ok(!bare.includes('--embed-thumbnail') && !bare.includes('--ffmpeg-location'), 'without ffmpeg a song is saved without a cover')
  for (const args of [song, bare]) assert.equal(args[args.length - 1], LINK)
})

test('parseOutputLine reads progress, title and file lines and ignores the rest', () => {
  assert.deepEqual(parseOutputLine(`${TITLE_TAG}|Me at the zoo\r`), { kind: 'title', title: 'Me at the zoo' })
  assert.deepEqual(parseOutputLine(`${TITLE_TAG}|A | B | C`), { kind: 'title', title: 'A | B | C' })
  assert.deepEqual(parseOutputLine(`${FILE_TAG}|C:\\Music\\Downloads\\Me at the zoo.m4a`), { kind: 'file', file: 'C:\\Music\\Downloads\\Me at the zoo.m4a' })
  assert.equal(parseOutputLine(`${FILE_TAG}|`), null)
  const progress = (received: number | null, total: number | null, speed: number | null = null, eta: number | null = null, finished = false) => ({ kind: 'progress', finished, received, total, speed, eta })
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|150|300|NA|2048.5|3`), progress(150, 300, 2048.5, 3))
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|150|NA|600.4|NA|NA`), progress(150, 600))
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|NA|NA|NA|NA|NA`), progress(null, null))
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|downloading|10|0|NA|0|0`), progress(10, null, 0, 0))
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|finished|300|300|NA|999|NA`), progress(300, 300, null, null, true))
  assert.deepEqual(parseOutputLine(`${PROGRESS_TAG}|finished|300|NA|NA|NA|NA`), progress(300, 300, null, null, true))
  assert.ok(downloadArgs('h', 't', LINK).some((arg) => arg.endsWith('|%(progress.speed)s|%(progress.eta)s')))
  for (const other of ['[download] 50%', 'WARNING: something', '', 'BRITA-OTHER|1']) assert.equal(parseOutputLine(other), null)
})

test('percentOf never says 100 before the helper is finished', () => {
  assert.equal(percentOf(150, 300), 50)
  assert.equal(percentOf(400, 300), 99)
  assert.equal(percentOf(300, 300, true), 100)
  assert.equal(percentOf(null, 300), null)
  assert.equal(percentOf(10, null), null)
  assert.equal(percentOf(10, 0), null)
})

test('nameFromPageTitle names an entry before the real title is known', () => {
  assert.equal(nameFromPageTitle('(3) Me at the zoo - YouTube'), 'Me at the zoo')
  assert.equal(nameFromPageTitle('YouTube'), 'YouTube video')
  assert.equal(nameFromPageTitle(''), 'YouTube video')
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

test('formatArgs: M4A and MP4 are the known lists, the other formats convert or join with ffmpeg', () => {
  const ffmpeg = 'C:\\data\\ffmpeg.exe'
  assert.deepEqual(formatArgs('m4a', 'h', 't', LINK, ffmpeg), downloadArgs('h', 't', LINK, ffmpeg))
  assert.deepEqual(formatArgs('mp4', 'h', 't', LINK, ffmpeg), videoDownloadArgs('h', 't', LINK, ffmpeg))
  assert.deepEqual(formatArgs('mp3', 'h', 't', LINK, null), downloadArgs('h', 't', LINK), 'without ffmpeg only M4A can be saved')
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]
  for (const [format, audio] of [['mp3', 'mp3'], ['opus', 'opus'], ['ogg', 'vorbis']] as const) {
    const args = formatArgs(format, 'h', 't', LINK, ffmpeg)
    assert.ok(args.includes('-x') && after(args, '--audio-format') === audio, `${format} is converted to ${audio}`)
    assert.ok(args.includes('--embed-thumbnail'), `${format} gets the cover`)
  }
  for (const format of ['mkv', 'webm'] as const) {
    const args = formatArgs(format, 'h', 't', LINK, ffmpeg)
    assert.equal(after(args, '--merge-output-format'), format)
    assert.ok(!args.includes('--embed-thumbnail') && !args.includes('-x'), `${format} is joined without a cover (it would need ffprobe)`)
    assert.ok(after(args, '-f').includes('height<=1080'), `${format} stays at 1080p at most`)
  }
  for (const format of ['mp3', 'opus', 'ogg', 'mkv', 'webm'] as const) {
    const args = formatArgs(format, 'h', 't', LINK, ffmpeg, '07 - ')
    assert.equal(after(args, '--ffmpeg-location'), ffmpeg)
    assert.deepEqual(args.slice(-2), ['--', LINK], 'the link comes last')
    assert.ok(args.includes('--no-overwrites') && after(args, '-o') === '07 - %(title)s.%(ext)s')
  }
})

test('failureMessage names the format YouTube does not offer', () => {
  const missing = 'ERROR: [youtube] x: Requested format is not available. Use --list-formats'
  assert.equal(failureMessage(missing, 'webm'), SONG_MESSAGES.noWebm)
  assert.equal(failureMessage(missing, 'mkv'), SONG_MESSAGES.noVideoFormat)
  assert.equal(failureMessage(missing, 'mp3'), SONG_MESSAGES.generic)
})

test('the format list: kinds, names, file endings and which formats need ffmpeg', () => {
  assert.deepEqual(FORMATS.map((choice) => choice.format), ['mp4', 'mkv', 'webm', 'm4a', 'mp3', 'opus', 'ogg'])
  assert.equal(kindOf('webm'), 'video')
  assert.equal(kindOf('ogg'), 'audio')
  assert.equal(formatName('mp3'), 'MP3 song')
  assert.equal(formatName('mkv'), 'MKV video')
  assert.equal(formatOfFile('C:\\Music\\Downloads\\A b.OPUS'), 'opus')
  assert.equal(formatOfFile('C:\\Videos\\clip.avi'), null)
  assert.ok(!needsFfmpeg('m4a') && needsFfmpeg('mp3') && needsFfmpeg('mp4'))
  for (const value of ['MP3', 'exe', '', null, 3]) assert.equal(isFormat(value), false, String(value))
})
