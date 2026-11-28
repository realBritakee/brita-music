// Which text is a web address. Used by the address bar (main process) and the start page setting.

/**
 * True when the browser may show this address: any web page (http or https). Files on the PC, scripts and the
 * app's own addresses are refused, so a web page can never lead the view to them.
 */
export function isAllowedAddress(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i
const HOST_AND_PORT = /^[^\s/:]+:\d+(\/|$)/
const LOOKS_LIKE_HOST = /^(localhost|\d{1,3}(\.\d{1,3}){3}|[^\s/]+\.[^\s/]+)(:\d+)?([/?#].*)?$/i

/**
 * Reads typed text (already trimmed) as a web address; https is added when missing. Null when it names something
 * that is not a web page, undefined when it is just words.
 */
export function typedWebAddress(typed: string): string | null | undefined {
  if (HAS_SCHEME.test(typed) && !HOST_AND_PORT.test(typed)) return isAllowedAddress(typed) ? new URL(typed).href : null
  if (/\s/.test(typed) || !LOOKS_LIKE_HOST.test(typed)) return undefined
  const candidate = `https://${typed}`
  return isAllowedAddress(candidate) ? new URL(candidate).href : null
}

/** The start page as typed in the settings: '' for the standard one, a full address, or null when it is neither. */
export function startPageFrom(text: string): string | null {
  const typed = text.trim()
  if (typed === '') return ''
  return typedWebAddress(typed) ?? null
}
