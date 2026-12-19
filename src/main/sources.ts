// The links saved files came from, so "Download again" can fetch a song once more. Kept in the app's data folder.
import type { DownloadKind } from '../shared/types.ts'
import { MAX_SOURCES, type Source } from './persist.ts'

export interface Sources {
  ready: Promise<void>
  remember(file: string, link: string, kind: DownloadKind): void
  sourceOf(file: string): { link: string; kind: DownloadKind } | null
}

/** Windows paths: the same file in other letter case is the same file. */
const keyOf = (file: string): string => file.toLowerCase()

export function createSources(load: () => Promise<Source[]>, save: (sources: Source[]) => Promise<void>): Sources {
  const byFile = new Map<string, Source>()
  let writing: Promise<void> = Promise.resolve()

  const ready = load().then(
    (stored) => {
      // Something remembered while the file was read is newer, so it stays.
      for (const source of stored) if (!byFile.has(keyOf(source.file))) byFile.set(keyOf(source.file), source)
    },
    (error: unknown) => console.error('Could not read the saved links', error),
  )

  return {
    ready,
    remember(file, link, kind) {
      const key = keyOf(file)
      byFile.delete(key)
      byFile.set(key, { file, link, kind })
      // The oldest go first once there are too many.
      while (byFile.size > MAX_SOURCES) byFile.delete(byFile.keys().next().value as string)
      const snapshot = [...byFile.values()]
      const previous = writing
      writing = Promise.all([ready, previous]).then(() => save(snapshot)).catch((error: unknown) => console.error('Could not save the saved links', error))
    },
    sourceOf(file) {
      const source = byFile.get(keyOf(file))
      return source === undefined ? null : { link: source.link, kind: source.kind }
    },
  }
}
