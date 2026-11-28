// Saves one found media file. It is written beside its place as a ".part" file and renamed when it is whole.
// Nothing is ever overwritten.
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'

export interface FileRequest {
  url: string
  /** The address of the page's site, sent along because many servers ask for it. */
  referer: string
  folder: string
  /** Without extension; already safe for Windows. */
  name: string
  ext: string
}

export interface FileProgress {
  received: number
  total: number | null
  /** Bytes per second, and seconds still to go; null while unknown. */
  speed: number | null
  eta: number | null
}

export type FileOutcome = { status: 'done'; file: string; already: boolean } | { status: 'failed'; message: string }

export interface FileTransfer {
  /** Null when it was stopped. */
  ended: Promise<FileOutcome | null>
  stop(): void
}

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>

export const FILE_MESSAGES = {
  refused: 'The website refused to hand out this file. Open its page again and try once more.',
  broken: 'The download broke off. Check the connection and try again.',
  folder: 'The file could not be written to the folder.',
}

const REPORT_EVERY_MS = 250

async function sizeOfFile(file: string): Promise<number | null> {
  try {
    return (await stat(file)).size
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** The place for the file: the first free name, or the file that is there already when it has the same size. */
async function target(request: FileRequest, total: number | null): Promise<{ file: string; already: boolean }> {
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? '' : ` (${number})`
    const file = path.join(request.folder, `${request.name}${suffix}.${request.ext}`)
    const size = await sizeOfFile(file)
    if (size === null) return { file, already: false }
    if (size === total) return { file, already: true }
  }
}

/** Counts the bytes on their way to the disk and reports them a few times a second. */
function meter(total: number | null, report: (progress: FileProgress) => void): Transform {
  const began = Date.now()
  let received = 0
  let told = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length
      const now = Date.now()
      if (now - told >= REPORT_EVERY_MS) {
        told = now
        const seconds = (now - began) / 1000
        const speed = seconds > 0 ? received / seconds : null
        report({ received, total, speed, eta: speed !== null && total !== null ? Math.max(total - received, 0) / speed : null })
      }
      done(null, chunk)
    },
  })
}

async function save(fetcher: Fetcher, request: FileRequest, signal: AbortSignal, report: (progress: FileProgress) => void): Promise<FileOutcome> {
  const response = await fetcher(request.url, { headers: { Referer: request.referer }, signal })
  if (!response.ok || response.body === null) return { status: 'failed', message: FILE_MESSAGES.refused }
  // A web page instead of the file is a refusal too (a login or an error page).
  if ((response.headers.get('content-type') ?? '').startsWith('text/')) return { status: 'failed', message: FILE_MESSAGES.refused }
  const length = Number(response.headers.get('content-length') ?? '')
  const total = response.headers.has('content-length') && Number.isFinite(length) ? length : null

  await mkdir(request.folder, { recursive: true })
  const place = await target(request, total)
  if (place.already) {
    await response.body.cancel()
    return { status: 'done', ...place }
  }
  const part = `${place.file}.part`
  try {
    await pipeline(Readable.fromWeb(response.body as ReadableStream), meter(total, report), createWriteStream(part), { signal })
    if (total !== null && (await sizeOfFile(part)) !== total && !response.headers.has('content-encoding')) return { status: 'failed', message: FILE_MESSAGES.broken }
    // The name is looked up again: another download may have taken it meanwhile.
    const last = await target(request, null)
    await rename(part, last.file)
    return { status: 'done', file: last.file, already: false }
  } finally {
    await rm(part, { force: true })
  }
}

export function startFileDownload(fetcher: Fetcher, request: FileRequest, report: (progress: FileProgress) => void): FileTransfer {
  const abort = new AbortController()
  const ended = save(fetcher, request, abort.signal, report)
    .then((outcome) => (abort.signal.aborted ? null : outcome))
    .catch((error: NodeJS.ErrnoException): FileOutcome | null => {
      if (abort.signal.aborted) return null
      console.error('A file download failed', error)
      const disk = ['EACCES', 'EPERM', 'ENOSPC', 'ENOENT', 'EBUSY'].includes(error.code ?? '')
      return { status: 'failed', message: disk ? FILE_MESSAGES.folder : FILE_MESSAGES.broken }
    })
  return { ended, stop: () => abort.abort() }
}
