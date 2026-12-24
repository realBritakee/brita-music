// A stand-in for yt-dlp in the app check. The check's "helper" is a copy of node.exe, so the app starts it as
// `node fake-ytdlp.cjs <the helper's real arguments>` (the app allows that script only in a development run).
// BRITA_FAKE_YTDLP picks what it does: "ok" saves a song, "fail" says the video is unavailable, "slow" waits for the gate file first.
// BRITA_FAKE_YTDLP_LOG gets one line with the arguments of every start. It never touches the network.
const fs = require('node:fs')
const path = require('node:path')
const { makeMp3 } = require('./make-audio.cjs')

const args = process.argv.slice(2)
fs.appendFileSync(process.env.BRITA_FAKE_YTDLP_LOG, `${JSON.stringify(args)}\n`)

const mode = process.env.BRITA_FAKE_YTDLP ?? 'ok'
const home = args.find((arg) => arg.startsWith('home:'))?.slice('home:'.length)
// The video the check normally saves keeps its title; any other video gets its own, so several downloads write different files.
const id = (args[args.length - 1] ?? '').split('v=')[1] ?? ''
const title = id === 'jNQXAC9IVRw' ? 'Fake Tune ÄÖ 日本' : `Fake Tune ${id}`
// The check waits for a cancelled helper's process to be gone.
fs.appendFileSync(`${process.env.BRITA_FAKE_YTDLP_LOG}.pids`, `${id} ${process.pid}\n`)

async function main() {
  // The link collector reads a playlist: three songs, the second one gone (as YouTube lists a private video).
  if (args.includes('--flat-playlist')) {
    // This one is as long as the whole collector.
    if ((args[args.length - 1] ?? '').includes('PLffffffffffffffff')) {
      for (let place = 1; place <= 500; place++) process.stdout.write(`BRITA-LIST|500|Fake: Long list\nBRITA-ITEM|${place}|f${String(place).padStart(10, '0')}|60|Long ${place}\n`)
      return
    }
    // A second playlist, so two checks never share a folder.
    if ((args[args.length - 1] ?? '').includes('PLgggggggggggggggg')) {
      for (const [place, video, name] of [[1, 'gggggggggg1', 'First: song'], [2, 'gggggggggg2', '[Private video]'], [3, 'gggggggggg3', 'Third song']]) process.stdout.write(`BRITA-LIST|3|Fake: Night drive?\nBRITA-ITEM|0${place}|${video}|${60 + place}|${name}\n`)
      return
    }
    const lines = [[1, 'dddddddddd1', 'First: song'], [2, 'dddddddddd2', '[Private video]'], [3, 'dddddddddd3', 'Third song']]
    for (const [place, video, name] of lines) process.stdout.write(`BRITA-LIST|3|Fake: Road trip?\nBRITA-ITEM|0${place}|${video}|${60 + place}|${name}\n`)
    return
  }
  // The link collector only asks for title and length; nothing is saved.
  const info = args.find((arg) => arg.startsWith('BRITA-INFO|'))
  if (info !== undefined) {
    process.stdout.write(`BRITA-INFO|61|${title}\n`)
    return
  }
  if (mode === 'fail') {
    process.stderr.write('WARNING: nothing\nERROR: [youtube] jNQXAC9IVRw: Video unavailable\n')
    process.exit(1)
  }
  process.stdout.write(`BRITA-TITLE|${title}\n`)
  process.stdout.write('BRITA-PROGRESS|downloading|400|1000|NA|200|3\n')
  if (mode === 'slow') {
    const gate = process.env.BRITA_FAKE_YTDLP_GATE
    while (!fs.existsSync(gate)) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  process.stdout.write('BRITA-PROGRESS|finished|1000|1000|NA|NA|NA\n')
  // The name follows the app's template, so a playlist song's number is in front of it.
  const template = args[args.indexOf('-o') + 1] ?? '%(title)s.%(ext)s'
  // A stream found in the Browser (the only start with a referer) is saved as MP4 under its page's name.
  const ext = args.includes('--referer') ? 'mp4' : 'm4a'
  const file = path.join(home, template.replace('%(title)s', title).replace('%(ext)s', ext).replace(/%%/g, '%'))
  // The real helper never overwrites: a file that exists stays as it is, and the path is printed all the same.
  if (!fs.existsSync(file)) fs.writeFileSync(file, makeMp3({ title }))
  process.stdout.write(`BRITA-FILE|${file}\n`)
}

main().catch((error) => {
  process.stderr.write(`ERROR: ${error.message}\n`)
  process.exit(2)
})
