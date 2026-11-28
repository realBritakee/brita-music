import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBlocker, installUblock } from '../src/main/ublock.ts'
import { hasFingerprint, navigationScript, patchBackgroundPage, SHIM_NAME, UBLOCK, UNPACKED_NAME } from '../src/main/ublockModel.ts'

type Context = { after(fn: () => unknown): void }

const PAGE = '<body>\n<script src="js/vapi.js"></script>\n<script src="js/start.js"></script>\n</body>'
const sha = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')

/** A stand-in release: the "zip" is just the version number, and "unpacking" writes the folder it would hold. */
async function setup(t: Context) {
  const folder = await mkdtemp(path.join(tmpdir(), 'brita-ublock-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const net = { fetches: 0, broken: false, serves: '1.0' }
  const options = {
    folder,
    shim: '// stand-ins',
    release: { version: '1.0', url: 'https://example.com/u.zip', sha256: sha(Buffer.from('1.0')) },
    fetchBytes: async () => {
      net.fetches++
      if (net.broken) throw new Error('offline')
      return new Uint8Array(Buffer.from(net.serves))
    },
    unpack: async (zip: string, into: string) => {
      const unpacked = path.join(into, UNPACKED_NAME)
      await mkdir(unpacked, { recursive: true })
      await writeFile(path.join(unpacked, 'manifest.json'), JSON.stringify({ version: await readFile(zip, 'utf8') }))
      await writeFile(path.join(unpacked, 'background.html'), PAGE)
    },
  }
  const read = (name: string) => readFile(path.join(folder, 'extension', name), 'utf8')
  return { folder, net, options, read }
}

test('the release is a fixed version with a full fingerprint from the official place', () => {
  assert.match(UBLOCK.url, /^https:\/\/github\.com\/gorhill\/uBlock\/releases\/download\//)
  assert.ok(UBLOCK.url.includes(UBLOCK.version))
  assert.match(UBLOCK.sha256, /^[0-9a-f]{64}$/)
})

test('only the exact file passes the fingerprint check', () => {
  assert.equal(hasFingerprint(Buffer.from('abc'), sha(Buffer.from('abc'))), true)
  assert.equal(hasFingerprint(Buffer.from('abd'), sha(Buffer.from('abc'))), false)
})

test('the stand-ins become the first script of the background page, once', () => {
  const patched = patchBackgroundPage(PAGE)
  assert.ok(patched.indexOf(SHIM_NAME) < patched.indexOf('js/vapi.js'))
  assert.equal(patchBackgroundPage(patched), patched)
  assert.throws(() => patchBackgroundPage('<body></body>'))
})

test('the line that hands over a page keeps odd addresses as plain text', () => {
  const script = navigationScript('onCommitted', 7, 'https://example.com/"); alert(1); ("')
  const calls: unknown[][] = []
  new Function('self', script)({ britaNavigation: (...args: unknown[]) => calls.push(args) })
  assert.deepEqual(calls, [['onCommitted', { tabId: 7, frameId: 0, parentFrameId: -1, url: 'https://example.com/"); alert(1); ("', transitionQualifiers: [] }]])
})

/** Runs the stand-in script as uBlock's background page would, with the little Chrome that Electron has. */
async function runShim() {
  const executed: unknown[][] = []
  const chrome: Record<string, any> = { tabs: { executeScript: (...args: unknown[]) => { executed.push(args) } } }
  const self: Record<string, any> = { chrome }
  new Function('self', await readFile(new URL('../src/main/ublockShim.js', import.meta.url), 'utf8'))(self)
  return { self, chrome, executed }
}

test('page changes handed in by the app reach the listeners of uBlock', async () => {
  const { self, chrome } = await runShim()
  const seen: unknown[] = []
  chrome.webNavigation.onCommitted.addListener((details: unknown) => seen.push(details))
  new Function('self', navigationScript('onCommitted', 3, 'https://example.com/'))(self)
  new Function('self', navigationScript('onBeforeNavigate', 3, 'https://example.com/'))(self)
  assert.equal(seen.length, 1)
})

test('missing Chrome functions answer without doing anything', async () => {
  const { chrome } = await runShim()
  assert.doesNotThrow(() => chrome.contextMenus.onClicked.addListener(() => assert.fail('never called')))
  assert.ok(chrome.windows instanceof Object)
  await new Promise<void>((resolve) => chrome.browserAction.setBadgeText({ text: '1' }, () => resolve()))
})

test('the stand-in for insertCSS adds a style sheet in the right frame, removeCSS takes it away', async () => {
  const { chrome, executed } = await runShim()
  const done = () => {}
  chrome.tabs.insertCSS(5, { code: '.ad{display:none!important}', frameId: 2, cssOrigin: 'user' }, done)
  chrome.tabs.removeCSS(5, { code: '.ad{display:none!important}' }, done)
  const [added, removed] = executed as [number, { code: string }, () => void][]
  assert.equal(added[0], 5)
  assert.deepEqual({ ...added[1], code: '' }, { code: '', runAt: 'document_start', frameId: 2 })
  assert.equal(added[2], done)

  const styles: { textContent: string; remove(): void }[] = []
  const document = {
    querySelectorAll: () => styles,
    createElement: () => {
      const style = { textContent: '', remove: () => { styles.splice(styles.indexOf(style), 1) } }
      return style
    },
    documentElement: { append: (style: (typeof styles)[number]) => styles.push(style) },
  }
  const inPage = (code: string) => new Function('document', code)(document)
  inPage(added[1].code)
  inPage(added[1].code)
  assert.deepEqual(styles.map((style) => style.textContent), ['.ad{display:none!important}'])
  inPage(removed[1].code)
  assert.deepEqual(styles, [])
})

test('the first start fetches, unpacks and patches; the next one fetches nothing', async (t) => {
  const { folder, net, options, read } = await setup(t)
  assert.equal(await installUblock(options), path.join(folder, 'extension'))
  assert.equal(await read(SHIM_NAME), '// stand-ins')
  assert.ok((await read('background.html')).includes(SHIM_NAME))
  assert.deepEqual(await readdir(folder), ['extension'])

  await installUblock({ ...options, shim: '// newer stand-ins' })
  assert.equal(net.fetches, 1)
  assert.equal(await read(SHIM_NAME), '// newer stand-ins')
})

test('another version in the app replaces the installed one', async (t) => {
  const { net, options, read } = await setup(t)
  await installUblock(options)
  net.serves = '2.0'
  await installUblock({ ...options, release: { ...options.release, version: '2.0', sha256: sha(Buffer.from('2.0')) } })
  assert.equal(JSON.parse(await read('manifest.json')).version, '2.0')
})

test('a wrong file is refused and nothing of it is kept', async (t) => {
  const { folder, net, options } = await setup(t)
  net.serves = 'something else'
  await assert.rejects(installUblock(options), /not the expected file/)
  assert.deepEqual(await readdir(folder), [])
})

test('without a connection the message says so', async (t) => {
  const { net, options } = await setup(t)
  net.broken = true
  await assert.rejects(installUblock(options), /internet connection/)
})

/** A blocker whose install can be held back and made to fail. */
function blockerSetup() {
  const log: string[] = []
  const net = { broken: false, gate: Promise.resolve() }
  const blocker = createBlocker({
    version: '1.0',
    install: async () => {
      log.push('install')
      await net.gate
      if (net.broken) throw new Error('boom')
      return 'folder'
    },
    load: async (folder) => { log.push(`load ${folder}`) },
    unload: () => log.push('unload'),
    report: () => {},
  })
  return { blocker, log, net }
}

test('switching on gets and starts uBlock, switching off stops it', async () => {
  const { blocker, log } = blockerSetup()
  await blocker.setEnabled(true)
  assert.deepEqual(blocker.state(), { enabled: true, blocking: true, working: false, version: '1.0', problem: null })
  await blocker.setEnabled(true)
  await blocker.setEnabled(false)
  assert.equal(blocker.state().blocking, false)
  await blocker.setEnabled(true)
  assert.deepEqual(log, ['install', 'load folder', 'unload', 'install', 'load folder'])
})

test('switched off while it is still fetching, it is never started', async () => {
  const { blocker, log, net } = blockerSetup()
  let release = () => {}
  net.gate = new Promise((resolve) => { release = resolve })
  const started = blocker.setEnabled(true)
  assert.equal(blocker.state().working, true)
  await blocker.setEnabled(false)
  release()
  await started
  assert.deepEqual(log, ['install'])
  assert.equal(blocker.state().blocking, false)
})

test('a failure is told in plain words, and "Try again" clears it', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { blocker, net } = blockerSetup()
  net.broken = true
  await blocker.setEnabled(true)
  assert.match(blocker.state().problem ?? '', /could not be started/)
  assert.equal(blocker.state().blocking, false)
  net.broken = false
  await blocker.retry()
  assert.equal(blocker.state().problem, null)
  assert.equal(blocker.state().blocking, true)
})
