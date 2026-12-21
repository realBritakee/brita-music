// Takes a screenshot of every page of the built app with generated songs, muted, then quits.
// Run with: npm run build && electron tests/page-shots.cjs <folder for the pictures>
// Uses its own data folder in the temp folder; nothing reaches the internet (test addresses point at closed ports).

const { app, screen } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { makeMp3, makePng } = require('./make-audio.cjs')
const { useStandIns } = require('./quiet.cjs')

// Invisible windows that never take the keyboard, so the PC stays free (BRITA_VISIBLE=1 shows them).
useStandIns()

const out = path.resolve(process.argv.find((arg, index) => index > 1 && !arg.startsWith('-') && !arg.endsWith('.cjs')) ?? 'page-shots')
const base = path.join(os.tmpdir(), 'kira-page-shots')
const music = path.join(base, 'Musik')
const userData = path.join(base, 'userData')

function makeSongs() {
  const lists = {
    Rock: [['Wild Hunt', 'Björk'], ['Night Drive', 'The White Buffalo'], ['Iron Sky', 'Paolo Nutini']],
    Chill: [['Slow Water', 'Nils Frahm'], ['Paper Moon', 'Ólafur Arnalds']],
    'Music Videos': [],
  }
  for (const [list, songs] of Object.entries(lists)) {
    const folder = path.join(music, list)
    fs.mkdirSync(folder, { recursive: true })
    songs.forEach(([title, artist], index) => {
      const picture = index === 0 ? makePng() : undefined
      fs.writeFileSync(path.join(folder, `${title}.mp3`), makeMp3({ title, artist, album: list, picture }))
    })
  }
}

fs.rmSync(base, { recursive: true, force: true })
fs.mkdirSync(userData, { recursive: true })
fs.mkdirSync(out, { recursive: true })
makeSongs()
fs.writeFileSync(path.join(userData, 'folders.json'), JSON.stringify({ folders: [music] }))
// The link collector: three read links and one still waiting for its title.
const picture = `data:image/png;base64,${makePng().toString('base64')}`
const collected = [
  ['dddddddddd1', 'Iron Sky (Live at Abbey Road)', 372, 'audio', picture],
  ['dddddddddd2', 'Night Drive - Official Video', 245, 'video', picture],
  ['dddddddddd3', 'Slow Water', 198, 'audio', null],
].map(([id, title, duration, kind, pic]) => ({ link: `https://www.youtube.com/watch?v=${id}`, title, duration, picture: pic, kind, state: 'ready', message: null }))
fs.writeFileSync(path.join(userData, 'collector.json'), JSON.stringify({ entries: collected }))
// The Videos page: a video folder with folders and (empty, so picture-less) videos.
const videoLib = path.join(base, 'Filme')
for (const name of ['Concerts', 'Live 2025', 'Trailers']) fs.mkdirSync(path.join(videoLib, name), { recursive: true })
for (const name of ['Intro.mp4', 'Making of.mkv', 'Tour diary.webm']) fs.writeFileSync(path.join(videoLib, name), '')
fs.writeFileSync(path.join(userData, 'video-folders.json'), JSON.stringify({ folders: [videoLib] }))
// Step 6h: BRITA_THEME=pro photographs every page in Kira Pro (default: Kira Classic).
if (process.env.BRITA_THEME) fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ theme: process.env.BRITA_THEME }))
app.setPath('userData', userData)
app.setPath('videos', path.join(base, 'Videos'))
process.env.BRITA_TEST_BROWSER_HOME = 'http://127.0.0.1:49999/'
process.env.BRITA_TEST_DOWNLOADER_URL = 'http://127.0.0.1:49999/release'
process.env.BRITA_TEST_FFMPEG_URL = 'http://127.0.0.1:49999/ffmpeg'
process.env.BRITA_TEST_UBLOCK_URL = 'http://127.0.0.1:49999/ublock'

const created = new Promise((resolve) => app.once('browser-window-created', (_event, window) => resolve(window)))
// BRITA_MAIN points it at the packed program (`dist/win-unpacked/resources/app.asar/out/main/index.js`) instead of `out/`.
require(process.env.BRITA_MAIN ?? path.join(__dirname, '../out/main/index.js'))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(page, expression, ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await page(expression)) return true
    await sleep(200)
  }
  return false
}

/** Clicks the first button whose text is exactly this, wherever it sits (sidebar or top navigation). */
function clickButton(text) {
  return `(() => { const b = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === ${JSON.stringify(text)}); if (b) b.click(); return b !== undefined })()`
}

async function shoot(window, name) {
  await sleep(900)
  // A window without focus may hand out an old frame: paint twice and redraw before the shot (seen 2026-12-20).
  await window.webContents.executeJavaScript('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))')
  window.webContents.invalidate()
  await sleep(150)
  fs.writeFileSync(path.join(out, `${name}.png`), (await window.webContents.capturePage()).toPNG())
  console.log(`SHOT  ${name}.png`)
}

async function run(window) {
  window.webContents.setAudioMuted(true)
  window.setIgnoreMouseEvents(true)
  const other = screen.getAllDisplays().find((display) => display.id !== screen.getPrimaryDisplay().id)
  const area = (other ?? screen.getPrimaryDisplay()).workArea
  window.setBounds({ x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(800, area.height) })
  const page = (expression) => window.webContents.executeJavaScript(expression)
  if (!(await waitFor(page, `document.querySelectorAll('.song').length >= 5`, 20000))) throw new Error('the songs did not appear')
  await shoot(window, '1-library')
  await page(`document.querySelector('.song')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await page(`document.querySelector('.song')?.click()`)
  await shoot(window, '2-library-playing')
  await page(clickButton('Rock'))
  await shoot(window, '3-playlist')
  await page(`document.querySelector('button[aria-label="Playing next"]')?.click()`)
  await shoot(window, '3b-queue')
  await page(`document.querySelector('button[aria-label="Playing next"]')?.click()`)
  // The Browser page goes last: a shot taken right after leaving it still showed it (seen 2026-12-20).
  for (const [label, name] of [['Videos', '3c-videos'], ['Collector', '4b-collector'], ['Downloads', '5-downloads'], ['Settings', '6-settings'], ['Browser', '4-browser']]) {
    if (!(await page(clickButton(label)))) console.log(`MISS  no button "${label}"`)
    await shoot(window, name)
    if (label === 'Settings') await shootSettingsSections(window, page)
  }
  await shootMini(page)
}

/** Step 6h-2: one shot of every section of the settings page, and one of a search. */
async function shootSettingsSections(window, page) {
  const titles = await page(`[...document.querySelectorAll('.set-nav-item')].map((item) => item.textContent)`)
  for (const title of titles) {
    await page(`[...document.querySelectorAll('.set-nav-item')].find((item) => item.textContent === ${JSON.stringify(title)}).click()`)
    await shoot(window, `6-settings-${title.toLowerCase()}`)
  }
  await page(`(() => { const box = document.querySelector('.set-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'ads'); box.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await shoot(window, '6-settings-search')
  await page(`(() => { const box = document.querySelector('.set-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })) })()`)
}

/** Opens the mini player and photographs its own window. */
async function shootMini(page) {
  const opened = new Promise((resolve) => app.once('browser-window-created', (_event, mini) => resolve(mini)))
  await page(`document.querySelector('button[aria-label="Mini player"]')?.click()`)
  const mini = await Promise.race([opened, sleep(5000).then(() => null)])
  if (mini === null) return console.log('MISS  the mini player did not open')
  if (mini.webContents.isLoading()) await new Promise((resolve) => mini.webContents.once('did-finish-load', resolve))
  await shoot(mini, '7-mini-player')
}

app.whenReady().then(async () => {
  const window = await created
  if (window.webContents.isLoading()) await new Promise((resolve) => window.webContents.once('did-finish-load', resolve))
  let code = 0
  try {
    await run(window)
  } catch (error) {
    console.error(`FAIL  ${error.message}`)
    code = 1
  }
  app.exit(code)
})
