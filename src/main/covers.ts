import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isVideoExt } from '../shared/videos.ts'
import { locateSong } from './media.ts'
import { loadMusicMetadata } from './tags.ts'

export interface Cover {
  data: Uint8Array
  type: string
}

const FOLDER_IMAGE = /^(cover|folder|front|album|albumart|poster)\.(jpe?g|png|webp)$/i
const IMAGE_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const KEEP_COVERS = 300

const remembered = new Map<string, Cover | null>()

async function embeddedCover(filePath: string): Promise<Cover | null> {
  try {
    const { parseFile, selectCover } = await loadMusicMetadata()
    const meta = await parseFile(filePath)
    const picture = selectCover(meta.common.picture)
    return picture ? { data: picture.data, type: picture.format } : null
  } catch {
    return null
  }
}

async function folderCover(filePath: string): Promise<Cover | null> {
  const dir = path.dirname(filePath)
  try {
    const name = (await readdir(dir)).find((entry) => FOLDER_IMAGE.test(entry))
    if (name === undefined) return null
    const ext = path.extname(name).slice(1).toLowerCase()
    return { data: await readFile(path.join(dir, name)), type: IMAGE_TYPES[ext] }
  } catch {
    return null
  }
}

/** Makes a picture of a video when it has none of its own (a still, see `stills.ts`). */
export type StillMaker = (filePath: string) => Promise<Cover | null>

/**
 * The picture inside the song file, or else a cover image lying in the same folder; for a video without either, a
 * still from `still`. A video without any picture is not remembered, so it gets one once ffmpeg is there.
 */
export async function findCover(filePath: string, still?: StillMaker): Promise<Cover | null> {
  const key = filePath.toLowerCase()
  if (remembered.has(key)) return remembered.get(key) ?? null

  const ext = path.extname(filePath).slice(1).toLowerCase()
  // The tag reader may walk through a whole MKV (often a film of several GB), so its own picture is not looked for.
  const own = ext === 'mkv' ? null : await embeddedCover(filePath)
  let cover = own ?? (await folderCover(filePath))
  const video = isVideoExt(ext)
  if (cover === null && video && still !== undefined) cover = await still(filePath)
  if (cover === null && video) return null
  if (remembered.size >= KEEP_COVERS) remembered.delete(remembered.keys().next().value!)
  remembered.set(key, cover)
  return cover
}

export async function serveCover(request: Request, folders: () => string[], videoFolders: () => string[] = () => [], still?: StillMaker): Promise<Response> {
  const located = await locateSong(request, folders(), videoFolders())
  if (located instanceof Response) return located
  const cover = await findCover(located.filePath, still)
  if (cover === null) return new Response('No cover', { status: 404 })
  return new Response(cover.data as BodyInit, {
    status: 200,
    headers: { 'Content-Type': cover.type, 'Cache-Control': 'private, max-age=300' },
  })
}
