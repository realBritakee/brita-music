import { readdir } from 'node:fs/promises'
import path from 'node:path'
import type { Song, VideoFolderTile, VideoListing } from '../shared/types.ts'
import { isVideoExt } from '../shared/videos.ts'
import { fileNameDetails, isSameOrInside } from './scan.ts'

const SYSTEM_FOLDERS = new Set(['$recycle.bin', 'system volume information'])
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export const VIDEO_MESSAGES = {
  outside: 'That folder is not inside one of your video folders.',
  unreadable: 'This folder cannot be read right now. Connect its drive, or check that it still exists.',
}

/** True for a video file the Videos page lists (MP4, WebM, MKV, M4V). */
export function isVideoFile(fileName: string): boolean {
  return isVideoExt(path.extname(fileName).slice(1))
}

/** The video folder that holds `target`, or null when it lies in none of them. */
export function rootOf(target: string, roots: string[]): string | null {
  return roots.find((root) => isSameOrInside(target, root)) ?? null
}

function toVideo(filePath: string): Song {
  return { ...fileNameDetails(filePath), path: filePath, ext: path.extname(filePath).slice(1).toLowerCase(), playlist: null }
}

/** The tiles from the video folder down to `folder`: the path shown at the top of the page. */
export function trailOf(root: string, folder: string): VideoFolderTile[] {
  const trail: VideoFolderTile[] = [{ name: path.basename(root) || root, path: root, picture: null }]
  const parts = path.relative(root, folder).split(path.sep).filter((part) => part !== '')
  let at = root
  for (const part of parts) {
    at = path.join(at, part)
    trail.push({ name: part, path: at, picture: null })
  }
  return trail
}

/** The first video directly inside a folder (by name), whose picture stands for the folder; null if there is none. */
async function firstVideoIn(folder: string): Promise<string | null> {
  try {
    const names = (await readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && isVideoFile(entry.name))
      .map((entry) => entry.name)
      .sort(byName.compare)
    return names.length === 0 ? null : path.join(folder, names[0])
  } catch {
    return null
  }
}

/** Reads one folder of a video folder: its subfolders (each with a picture if it holds a video) and its videos, sorted by name. */
export async function listVideoFolder(folder: string, roots: string[]): Promise<VideoListing> {
  const empty = { folder, trail: [], folders: [], videos: [] }
  const root = rootOf(folder, roots)
  if (root === null) return { ...empty, problem: VIDEO_MESSAGES.outside }
  const trail = trailOf(root, folder)
  let entries
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch {
    return { ...empty, trail, problem: VIDEO_MESSAGES.unreadable }
  }
  const folderNames = entries.filter((entry) => entry.isDirectory() && !SYSTEM_FOLDERS.has(entry.name.toLowerCase())).map((entry) => entry.name).sort(byName.compare)
  const videoNames = entries.filter((entry) => entry.isFile() && isVideoFile(entry.name)).map((entry) => entry.name).sort(byName.compare)
  const folders = await Promise.all(folderNames.map(async (name) => {
    const full = path.join(folder, name)
    return { name, path: full, picture: await firstVideoIn(full) }
  }))
  return { folder, trail, folders, videos: videoNames.map((name) => toVideo(path.join(folder, name))), problem: null }
}
