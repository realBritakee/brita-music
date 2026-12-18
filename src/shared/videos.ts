/** Music videos that music folders list next to the songs. */
export const MUSIC_VIDEO_EXTENSIONS = new Set(['mp4', 'webm'])

/** Every video file the player plays with picture: music videos, and what the Videos page lists from video folders. */
export const VIDEO_EXTENSIONS = new Set([...MUSIC_VIDEO_EXTENSIONS, 'mkv', 'm4v'])

/** True for a file the player shows with picture. `ext` is lower case, without the dot. */
export function isVideoExt(ext: string): boolean {
  return VIDEO_EXTENSIONS.has(ext.toLowerCase())
}
