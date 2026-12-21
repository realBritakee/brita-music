// Drives the real built app against a fake update server on this PC (nothing goes to GitHub).
// Run one scenario per start:  electron tests/update-check.cjs newer | same | offline | startnone | start | startcross
//   newer      the server offers version 99.0.0: banner, "Later", download with progress, restart offered
//   same       the server offers the version that runs: no banner at start, "latest version" when asked
//   offline    the server is switched off: no error at start, a plain message when asked
//   With "Install updates automatically" on (Step 6g-2, the start screen before the main window):
//   startnone  the server offers the version that runs: the screen shows briefly, then the app opens, no banner
//   start      the server offers 99.0.0: the screen downloads it and installs it quietly; the old app never opens
//   startcross the same, but the cross during the download: the app opens, nothing is kept or installed
// The restart itself is stubbed: the "installer" is only a file of random bytes and must never run.

const { app, BrowserWindow } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { useStandIns } = require('./quiet.cjs')

// Invisible windows that never take the keyboard, so the PC stays free (BRITA_VISIBLE=1 shows them).
useStandIns()

const SCENARIOS = ['newer', 'same', 'offline', 'startnone', 'start', 'startcross']
const scenario = process.argv.find((arg) => SCENARIOS.includes(arg))
if (scenario === undefined) {
  console.error(`RESULT FAIL: name a scenario: ${SCENARIOS.join(', ')}`)
  process.exit(1)
}

const base = path.join(os.tmpdir(), `brita-update-check-${scenario}`)
fs.rmSync(base, { recursive: true, force: true })
fs.mkdirSync(base, { recursive: true })
app.setPath('userData', path.join(base, 'userData'))
fs.mkdirSync(path.join(base, 'userData'), { recursive: true })
// The ad blocker must not be fetched from the internet in a check: nobody listens on this port.
process.env.BRITA_TEST_UBLOCK_URL = 'http://127.0.0.1:9/ublock.zip'
// The updater keeps its download under LOCALAPPDATA; here that is inside the temporary folder.
process.env.LOCALAPPDATA = path.join(base, 'local')
const cacheDir = path.join(base, 'local', 'brita-music-updater-test')

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

let failures = 0
function report(ok, name, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(page, expression, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await page(expression)) return true
    await sleep(100)
  }
  return false
}

// ---------- the fake update server ----------

const INSTALLER = 'Brita-Music-Setup-99.0.0.exe'
const installer = crypto.randomBytes(1_200_000)
const requested = []
let server = null

function latestYml(version) {
  const sha512 = crypto.createHash('sha512').update(installer).digest('base64')
  return [
    `version: ${version}`,
    'files:',
    `  - url: ${INSTALLER}`,
    `    sha512: ${sha512}`,
    `    size: ${installer.length}`,
    `path: ${INSTALLER}`,
    `sha512: ${sha512}`,
    "releaseDate: '2026-11-05T00:00:00.000Z'",
    '',
  ].join('\n')
}

// The installer arrives slowly, so the progress bar can be seen between 0 and 100.
function sendSlowly(response) {
  response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': installer.length })
  const parts = 12
  const size = Math.ceil(installer.length / parts)
  let sent = 0
  const next = () => {
    // A cancelled download closes the connection; nothing more may be written then.
    if (response.destroyed) return
    if (sent >= installer.length) return response.end()
    response.write(installer.subarray(sent, sent + size))
    sent += size
    setTimeout(next, 350)
  }
  next()
}

function startServer(offeredVersion) {
  return new Promise((resolve) => {
    server = http.createServer((request, response) => {
      const name = decodeURIComponent(new URL(request.url, 'http://x').pathname.slice(1))
      requested.push(name)
      if (name === 'latest.yml') {
        response.writeHead(200, { 'Content-Type': 'text/yaml' })
        return response.end(latestYml(offeredVersion()))
      }
      if (name === INSTALLER) return sendSlowly(response)
      response.writeHead(404)
      response.end()
    })
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

// ---------- reading the window ----------

const bannerText = `(document.querySelector('.update-bar-text span')?.textContent ?? '')`
const hasBanner = `document.querySelector('.update-bar') !== null`
const barButtons = `[...document.querySelectorAll('.update-bar .btn')].map((item) => item.textContent.trim())`
const settingsButtons = `[...document.querySelectorAll('.settings .btn')].map((item) => item.textContent.trim())`
const updateLine = `(document.querySelector('[data-setting="setting-check-updates"] .update-text')?.textContent ?? '')`
const clickIn = (area, label) => `[...document.querySelectorAll('${area} .btn')].find((item) => item.textContent.trim() === ${JSON.stringify(label)}).click()`
const onSettings = `document.querySelector('.settings') !== null`
// Settings sits in the sidebar foot since 0.4.16 (the same selector as the app check's).
const gear = `[...document.querySelectorAll('.s-page')].find((item) => item.textContent === 'Settings')`

// Step 6h-2: the update controls are in the section "Updates" of the settings page.
async function openSettings(page) {
  if (!(await page(onSettings))) await page(`${gear}.click()`)
  await waitFor(page, onSettings, 3000)
  await page(`[...document.querySelectorAll('.set-nav-item')].find((item) => item.textContent === 'Updates').click()`)
  await waitFor(page, `document.getElementById('settings-section')?.textContent === 'Updates'`, 3000)
}
async function closeSettings(page) {
  if (await page(onSettings)) await page(`${gear}.click()`)
  await waitFor(page, `!(${onSettings})`, 3000)
}

// ---------- scenarios ----------

// With BRITA_SCREENSHOT=<folder> the check saves pictures of what the person sees.
async function shoot(name) {
  const folder = process.env.BRITA_SCREENSHOT
  if (!folder) return
  await mainWindow.webContents.executeJavaScript(`document.getElementById('settings-section')?.scrollIntoView({ block: 'center' })`)
  await sleep(200)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, `${name}.png`), (await mainWindow.webContents.capturePage()).toPNG())
}
let mainWindow = null

async function checkNewer(page) {
  const found = await waitFor(page, hasBanner, 15000)
  report(found, 'at start the banner offers the newer version')
  if (!found) return
  report((await page(bannerText)) === 'Version 99.0.0 is available. Download and restart?', 'the banner asks "Version 99.0.0 is available. Download and restart?"', await page(bannerText))
  const buttons = await page(barButtons)
  report(buttons.includes('Update') && buttons.includes('Later') && buttons.length === 2, 'the banner offers Update and Later', buttons.join(', '))
  await sleep(1500)
  await shoot('update-banner')
  report(!requested.includes(INSTALLER) && !fs.existsSync(cacheDir), 'nothing is downloaded before the click', requested.join(', '))

  await page(clickIn('.update-bar', 'Later'))
  await sleep(300)
  report(!(await page(hasBanner)), '"Later" hides the banner')

  await openSettings(page)
  const shown = await page(`({
    panel: [...document.querySelectorAll('.settings h2')].map((item) => item.textContent),
    version: document.querySelector('[data-setting="setting-check-updates"] .set-line')?.textContent ?? '',
    line: ${updateLine},
    buttons: ${settingsButtons},
  })`)
  const expectedVersion = `You have Kira Music ${app.getVersion()}.`
  report(shown.panel.includes('Updates') && shown.version.startsWith(expectedVersion), 'the settings page has an Updates section with the current version', shown.version.slice(0, 60))
  report(shown.line === 'Version 99.0.0 is available. Download and restart?' && shown.buttons.includes('Update') && shown.buttons.includes('Check for updates'), 'after "Later" the settings page still offers Update and Check for updates', `${shown.line} | ${shown.buttons.join(', ')}`)

  await shoot('update-settings-available')
  await page(clickIn('.settings', 'Update'))
  const sawProgress = await waitFor(page, `(() => { const bar = document.querySelector('.update-progress'); return bar !== null && bar.value > 0 && bar.value < 100 })()`, 20000)
  report(sawProgress, 'the download shows progress between 0 and 100', await page(updateLine))
  const ready = await waitFor(page, `${updateLine} === 'Version 99.0.0 is ready. Restart to install it.'`, 30000)
  report(ready, 'when the download is done the page says the version is ready', await page(updateLine))
  await shoot('update-settings-ready')
  const files = fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir, { recursive: true }).map(String) : []
  const kept = files.find((file) => file.endsWith(INSTALLER))
  const size = kept === undefined ? -1 : fs.statSync(path.join(cacheDir, kept)).size
  report(size === installer.length, 'the downloaded file has the size announced by the server', `${size} of ${installer.length}`)
  report((await page(settingsButtons)).includes('Restart now') && (await page(settingsButtons)).includes('Check for updates'), 'Restart now is offered', (await page(settingsButtons)).join(', '))
  const disabled = await page(`[...document.querySelectorAll('.settings .btn')].find((item) => item.textContent.trim() === 'Check for updates').disabled`)
  report(disabled === true, 'Check for updates waits while a version is ready')

  await closeSettings(page)
  await sleep(200)
  report(!(await page(hasBanner)), 'back on the song list the banner stays hidden, because "Later" was pressed for this version')
}

async function checkRestartButton(page) {
  const { autoUpdater } = require('electron-updater')
  let calls = 0
  autoUpdater.quitAndInstall = () => { calls++ }
  await openSettings(page)
  await page(clickIn('.settings', 'Restart now'))
  await sleep(500)
  report(calls === 1, 'Restart now asks the updater to restart and install, once (stubbed, nothing runs)', `${calls} calls`)
}

async function checkSame(page) {
  await sleep(4000)
  report(requested.includes('latest.yml'), 'the app looked at the server at start', requested.join(', '))
  report(!(await page(hasBanner)), 'no banner when the server offers the version that runs')
  await openSettings(page)
  report((await page(updateLine)) === '', 'the settings page says nothing until asked')
  await page(clickIn('.settings', 'Check for updates'))
  const answered = await waitFor(page, `${updateLine} === 'You have the latest version.'`, 8000)
  report(answered, 'asking says "You have the latest version."', await page(updateLine))
  report(!(await page(hasBanner)) && (await page(`document.querySelector('[data-setting="setting-check-updates"] .message.err') === null`)), 'no banner and no error')
}

async function checkOffline(page) {
  await sleep(4000)
  report(!(await page(hasBanner)), 'no banner when the server cannot be reached')
  await openSettings(page)
  report((await page(updateLine)) === '' && (await page(`document.querySelector('[data-setting="setting-check-updates"] .message.err') === null`)), 'no error is shown at start when there is no connection')
  await page(clickIn('.settings', 'Check for updates'))
  const answered = await waitFor(page, `document.querySelector('[data-setting="setting-check-updates"] .message.err') !== null`, 15000)
  const message = await page(`document.querySelector('[data-setting="setting-check-updates"] .message.err')?.textContent ?? ''`)
  report(answered && message === 'Kira Music could not look for updates. Check your internet connection and try again.', 'asking shows a plain message', message)
  report(!/ECONN|ENOTFOUND|net::|Error/.test(message), 'the message holds no technical text')
  const enabled = await page(`[...document.querySelectorAll('.settings .btn')].find((item) => item.textContent.trim() === 'Check for updates').disabled === false`)
  report(enabled, 'the button works again after a failed check')
}

// ---------- the start screen of automatic updates (Step 6g-2) ----------

/** Every window the app opens, in order: with the setting on, the start screen comes first. */
const opened = []
/** When each of them was made, and when Windows really showed it. */
const times = new Map()
app.on('browser-window-created', (_event, window) => {
  opened.push(window)
  const time = { made: Date.now(), shown: null }
  times.set(window, time)
  window.once('show', () => { time.shown = Date.now() })
})
/** Every call of the (stubbed) installer, with its arguments. */
const installs = []

async function waitForWindow(index, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const found = opened[index]
    if (found !== undefined && !found.isDestroyed() && !found.webContents.isLoading() && found.isVisible()) return found
    await sleep(100)
  }
  return undefined
}

const screenLine = `(document.querySelector('.start-line')?.textContent ?? '')`
const screenPercent = `Number(document.querySelector('.start-bar')?.getAttribute('aria-valuenow') ?? -1)`

async function shootWindow(shown, name) {
  const folder = process.env.BRITA_SCREENSHOT
  if (!folder) return
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, `${name}.png`), (await shown.webContents.capturePage()).toPNG())
}

function keptInstaller() {
  const files = fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir, { recursive: true }).map(String) : []
  return files.find((file) => file.endsWith(INSTALLER))
}

async function openStartScreen() {
  const shown = await waitForWindow(0)
  report(shown !== undefined && shown.getTitle() === 'Updating Kira Music', 'at start the start screen opens first', shown?.getTitle())
  if (shown === undefined) return undefined
  const look = (expression) => shown.webContents.executeJavaScript(expression)
  const parts = await look(`({ logo: document.querySelector('.start-logo') !== null, cross: document.querySelector('.start-close') !== null, bar: document.querySelector('.start-bar') !== null, background: getComputedStyle(document.body).backgroundColor })`)
  report(parts.logo && parts.cross && parts.bar && parts.background === 'rgb(0, 0, 0)', 'the screen is black with the logo, the bar and a cross', JSON.stringify(parts))
  return { shown, look }
}

async function waitForDownload(screen) {
  const progress = await waitFor(screen.look, `${screenPercent} > 0 && ${screenPercent} < 100`, 20000)
  report(progress, 'the bar shows the download between 0 and 100 percent', `${await screen.look(screenPercent)} | ${await screen.look(screenLine)}`)
  report((await screen.look(screenLine)) === 'Updating Kira Music...', 'the screen says "Updating Kira Music..."', await screen.look(screenLine))
  await shootWindow(screen.shown, 'start-screen-updating')
}

async function checkStartNone() {
  const screen = await openStartScreen()
  if (screen === undefined) return
  report((await screen.look(screenLine)) === 'Looking for updates...', 'while it looks, the screen says "Looking for updates..."', await screen.look(screenLine))
  await shootWindow(screen.shown, 'start-screen-looking')
  const main = await waitForWindow(1)
  // From the moment the person can see the screen until the main window comes.
  const waited = main === undefined ? 0 : times.get(main).made - times.get(screen.shown).shown
  report(main !== undefined, 'with nothing new the app opens by itself')
  report(waited >= 500 && waited < 6000, 'the screen shows only briefly', `${waited} ms`)
  report(screen.shown.isDestroyed(), 'the start screen is gone')
  report(requested.includes('latest.yml') && !requested.includes(INSTALLER), 'it looked at the server and downloaded nothing', requested.join(', '))
  if (main === undefined) return
  const page = await mainPage(main)
  await sleep(1500)
  report(!(await page(hasBanner)), 'no banner in the app')
}

async function checkStart() {
  const screen = await openStartScreen()
  if (screen === undefined) return
  await waitForDownload(screen)
  const installed = await waitFor(async () => installs.length > 0, true, 30000)
  report(installed && installs.length === 1, 'when the download is done it installs by itself, once (stubbed, nothing runs)', `${installs.length} calls`)
  report(JSON.stringify(installs[0]) === '[true,true]', 'the install is quiet and starts the new version afterwards', JSON.stringify(installs[0]))
  const kept = keptInstaller()
  report(kept !== undefined && fs.statSync(path.join(cacheDir, kept)).size === installer.length, 'the whole installer was downloaded')
  report(opened.length === 1, 'the old version never opened its main window', `${opened.length} windows`)
  await screen.look(`document.querySelector('.start-close').click()`)
  await sleep(1000)
  report(opened.length === 1 && installs.length === 1, 'the cross after the install started changes nothing')
}

async function checkStartCross() {
  const screen = await openStartScreen()
  if (screen === undefined) return
  await waitForDownload(screen)
  await screen.look(`document.querySelector('.start-close').click()`)
  const main = await waitForWindow(1, 5000)
  report(main !== undefined, 'the cross opens the old version')
  report(screen.shown.isDestroyed(), 'the start screen is gone')
  // The rest of the installer would arrive within about four seconds; it must not.
  await sleep(5000)
  report(keptInstaller() === undefined, 'the download stopped and no installer was kept')
  report(installs.length === 0, 'nothing is installed')
  if (main === undefined) return
  const page = await mainPage(main)
  report(!main.isDestroyed() && main.isVisible(), 'the old version keeps running')
  const offered = await waitFor(page, `${bannerText} === 'Version 99.0.0 is available. Download and restart?'`, 5000)
  report(offered, 'the banner still offers the new version', await page(bannerText))
}

// ---------- start ----------

/** Moves the main window out of the way (to a second screen if there is one) and waits for its page. */
async function mainPage(window) {
  mainWindow = window
  window.setIgnoreMouseEvents(true)
  const { screen } = require('electron')
  const primary = screen.getPrimaryDisplay()
  const other = screen.getAllDisplays().find((display) => display.id !== primary.id)
  if (other) {
    const { x, y, width, height } = other.workArea
    window.setBounds({ x, y, width: Math.min(1280, width), height: Math.min(800, height) })
    window.blur()
  }
  if (window.webContents.isLoading()) await new Promise((resolve) => window.webContents.once('did-finish-load', resolve))
  return (expression) => window.webContents.executeJavaScript(expression)
}

async function runStartScreen() {
  if (scenario === 'startnone') await checkStartNone()
  else if (scenario === 'start') await checkStart()
  else await checkStartCross()
}

async function main() {
  const automatic = scenario.startsWith('start')
  if (automatic) {
    fs.writeFileSync(path.join(base, 'userData', 'settings.json'), JSON.stringify({ autoUpdate: true }))
    const { autoUpdater } = require('electron-updater')
    autoUpdater.quitAndInstall = (...args) => { installs.push(args) }
  }
  if (scenario !== 'offline') {
    const port = await startServer(() => (scenario === 'same' || scenario === 'startnone' ? app.getVersion() : '99.0.0'))
    process.env.BRITA_UPDATE_URL = `http://127.0.0.1:${port}/`
  } else {
    // A port nobody listens on: the connection is refused at once.
    process.env.BRITA_UPDATE_URL = 'http://127.0.0.1:9/'
  }
  require(path.join(__dirname, '../out/main/index.js'))
  await app.whenReady()
  if (automatic) {
    try {
      await runStartScreen()
    } catch (error) {
      report(false, 'the check crashed', String(error && error.message ? error.message : error).split(/\r?\n/)[0])
    }
    return
  }
  const window = await waitForWindow(0)
  report(window !== undefined, 'with the setting off the app opens at once')
  if (window === undefined) return
  const page = await mainPage(window)

  try {
    if (scenario === 'newer') {
      await checkNewer(page)
      await checkRestartButton(page)
    } else if (scenario === 'same') await checkSame(page)
    else await checkOffline(page)
  } catch (error) {
    report(false, 'the check crashed', String(error && error.message ? error.message : error).split(/\r?\n/)[0])
  }
}

function finish(code) {
  if (server !== null) server.close()
  try { fs.rmSync(base, { recursive: true, force: true }) } catch { console.log(`NOTE  could not remove ${base}; the next run clears it`) }
  app.exit(code)
}

main().then(() => {
  console.log(failures === 0 ? `RESULT PASS (${scenario})` : `RESULT FAIL (${scenario}): ${failures} checks failed`)
  finish(failures === 0 ? 0 : 1)
}).catch((error) => {
  console.error('RESULT FAIL: the check crashed', error)
  finish(1)
})
