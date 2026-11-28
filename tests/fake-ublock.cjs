// A tiny stand-in for uBlock Origin, so the app check never fetches the real one. It blocks two made-up
// scripts, hides one made-up ad box, and writes down the page changes the app hands over.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const FILES = {
  'manifest.json': JSON.stringify({
    manifest_version: 2,
    name: 'Stand-in blocker',
    // The app only keeps an installed extension of the version it expects.
    version: '1.76.4',
    permissions: ['webRequest', 'webRequestBlocking', 'webNavigation', '<all_urls>'],
    background: { page: 'background.html' },
    content_scripts: [{ matches: ['http://*/*'], js: ['hide.js'], run_at: 'document_end' }],
  }),
  'background.html': '<!doctype html><meta charset="utf-8"><body><script src="background.js"></script></body>',
  'background.js': `self.handedOver = []
for (const name of ['onBeforeNavigate', 'onCommitted']) {
  chrome.webNavigation[name].addListener((details) => self.handedOver.push([name, details.tabId, details.url]))
}
chrome.webRequest.onBeforeRequest.addListener(() => ({ cancel: true }), { urls: ['*://*/brita-test-ad.js', '*://*/brita-test-tracker.js'] }, ['blocking'])`,
  'hide.js': "for (const box of document.querySelectorAll('.brita-test-adbox')) box.style.display = 'none'",
}

/** Packs the stand-in like the real release file and serves it. `site.mode = 'broken'` makes the server fail. */
function startFakeUblock(folder, port) {
  const source = path.join(folder, 'uBlock0.chromium')
  fs.mkdirSync(source, { recursive: true })
  for (const [name, text] of Object.entries(FILES)) fs.writeFileSync(path.join(source, name), text)
  const zip = path.join(folder, 'ublock.zip')
  const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe')
  execFileSync(tar, ['-a', '-cf', zip, '-C', folder, 'uBlock0.chromium'])
  const data = fs.readFileSync(zip)

  const site = { mode: 'good', hits: [] }
  site.server = http.createServer((request, response) => {
    site.hits.push(request.url)
    response.writeHead(site.mode === 'broken' ? 500 : 200, { 'Content-Type': 'application/zip' })
    response.end(site.mode === 'broken' ? 'out of order' : data)
  })
  site.server.on('error', (error) => console.error('The blocker test site could not start', error))
  site.server.listen(port, '127.0.0.1')
  site.url = `http://127.0.0.1:${port}/ublock.zip`
  site.sha256 = createHash('sha256').update(data).digest('hex')
  return site
}

module.exports = { startFakeUblock }
