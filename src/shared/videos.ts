/** Video files the player plays with picture. They live in music folders next to the songs. */
export const VIDEO_EXTENSIONS = new Set(['mp4', 'webm'])

/** True for a song whose file has a picture (an MP4 or WebM music video). `ext` is lower case, without the dot. */
export function isVideoExt(ext: string): boolean {
  return VIDEO_EXTENSIONS.has(ext.toLowerCase())
}
