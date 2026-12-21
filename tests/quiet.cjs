// Lets a check run while the PC is in use: its windows are invisible, let every click through and never take the
// keyboard, and "copy" and "paste" use a clipboard of their own.
// BRITA_VISIBLE=1 brings the real windows back, for the few things only a window in front can prove.
const electron = require('electron')
const Module = require('node:module')

const visible = process.env.BRITA_VISIBLE === '1'

/** A real window of the app that nobody sees and that never comes to the front. */
class QuietWindow extends electron.BrowserWindow {
  // Electron's getAllWindows only counts windows whose class has this name.
  static name = 'BrowserWindow'

  constructor(options = {}) {
    // Made hidden first: a window with `show` would appear before it is invisible.
    super({ ...options, show: false, opacity: 0, focusable: false })
    this.setOpacity(0)
    this.setIgnoreMouseEvents(true)
    this.show = () => this.showInactive()
    this.focus = () => undefined
    this.moveTop = () => undefined
    if (options.show !== false) this.showInactive()
  }
}

/** A clipboard only this check sees, so the person's copied text stays theirs. */
function createClipboard() {
  let text = ''
  return {
    readText: async () => text,
    writeText: async (value) => { text = String(value) },
    clear: () => { text = '' },
  }
}

/** The Windows messages the app asked for; a check never shows one on the person's screen. */
const notices = []
class QuietNotification {
  static isSupported() { return true }
  constructor(options) {
    this.options = options
    this.listeners = {}
  }
  on(event, listener) {
    this.listeners[event] = listener
    return this
  }
  show() { notices.push(this) }
  click() { this.listeners.click?.() }
}

const AppWindow = visible ? electron.BrowserWindow : QuietWindow

/**
 * Electron's own module cannot be changed, so the app is handed a copy of it with these parts in place of the real
 * ones. Call it before the app is loaded.
 */
function useStandIns(parts = {}) {
  const quiet = visible ? {} : { BrowserWindow: QuietWindow, clipboard: createClipboard() }
  const all = { ...quiet, Notification: QuietNotification, ...parts }
  const copy = new Proxy(electron, { get: (target, name) => (name in all ? all[name] : target[name]) })
  const load = Module._load
  Module._load = function (request, ...rest) {
    const loaded = load.call(this, request, ...rest)
    return request === 'electron' && loaded === electron ? copy : loaded
  }
}

module.exports = { AppWindow, notices, useStandIns, visible }
