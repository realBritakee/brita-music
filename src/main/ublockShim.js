// Brita Music's own file, added to uBlock Origin's background page before uBlock starts.
// Electron lacks some Chrome functions uBlock needs. Most get an empty stand-in. Page navigations are real:
// the app hands them in through `britaNavigation`.
'use strict'
;(() => {
  // A thing that can be called, has any property, and answers a callback with nothing.
  const stub = (name) => {
    const cache = new Map()
    return new Proxy(function () {}, {
      get(target, key) {
        if (key === 'then' || key === Symbol.toPrimitive) return undefined
        if (key in Function.prototype) return Reflect.get(target, key)
        if (!cache.has(key)) cache.set(key, stub(key))
        return cache.get(key)
      },
      apply(_target, _self, args) {
        // A listener is never called: an event that does not exist never happens.
        if (name === 'addListener') return undefined
        const last = args[args.length - 1]
        if (typeof last === 'function') setTimeout(last, 0)
        return Promise.resolve(undefined)
      },
    })
  }

  const listeners = {}
  const event = (name) => {
    listeners[name] = []
    return { addListener: (listener) => listeners[name].push(listener), removeListener: () => undefined, hasListener: () => false }
  }
  self.britaNavigation = (name, details) => {
    for (const listener of listeners[name] ?? []) listener(details)
  }
  const navigation = {
    onBeforeNavigate: event('onBeforeNavigate'),
    onCommitted: event('onCommitted'),
    onCreatedNavigationTarget: event('onCreatedNavigationTarget'),
    onDOMContentLoaded: event('onDOMContentLoaded'),
    onCompleted: event('onCompleted'),
    getFrame: stub('getFrame'),
    getAllFrames: stub('getAllFrames'),
  }

  // Runs inside the page: adds or removes one style sheet.
  const applyStyle = (css, add) => {
    const found = [...document.querySelectorAll('style')].find((style) => style.textContent === css)
    if (!add) found?.remove()
    else if (found === undefined) document.documentElement?.append(Object.assign(document.createElement('style'), { textContent: css }))
  }
  // Electron has tabs.executeScript but no insertCSS or removeCSS, which uBlock uses to hide ad boxes.
  const styler = (tabs, add) => (tabId, details, ...callback) => {
    const { code = '', frameId, allFrames, matchAboutBlank } = details
    const script = `(${applyStyle})(${JSON.stringify(code)}, ${add})`
    const wanted = { code: script, runAt: 'document_start' }
    for (const [name, value] of Object.entries({ frameId, allFrames, matchAboutBlank })) {
      if (value !== undefined) wanted[name] = value
    }
    return tabs.executeScript(tabId, wanted, ...callback)
  }

  // uBlock takes `browser` in place of `chrome` when it exists, so both get the stand-ins.
  // A plain assignment is silently dropped here, so each property is defined.
  const define = (space, name, value) => Object.defineProperty(space, name, { value, configurable: true, enumerable: true, writable: true })
  for (const space of [self.chrome, self.browser]) {
    if (!(space instanceof Object)) continue
    define(space, 'webNavigation', navigation)
    for (const name of ['browserAction', 'privacy', 'contextMenus', 'windows', 'commands', 'notifications', 'permissions']) {
      if (space[name] === undefined) define(space, name, stub(name))
    }
    const tabs = space.tabs
    if (tabs instanceof Object && typeof tabs.executeScript === 'function') {
      if (tabs.insertCSS === undefined) define(tabs, 'insertCSS', styler(tabs, true))
      if (tabs.removeCSS === undefined) define(tabs, 'removeCSS', styler(tabs, false))
    }
  }
})()
