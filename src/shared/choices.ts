/** The seconds a song may play before "previous" restarts it; 0 means never restart. */
export const RESTART_CHOICES = [0, 2, 3, 5, 10] as const
export const DEFAULT_RESTART_AFTER = 3

/** The themes in the order the settings page lists them; the first is the default. */
export const THEME_NAMES = ['classic', 'pro'] as const

/** How many songs may be downloaded at the same time; the others wait in the list. */
export const DOWNLOADS_AT_ONCE_CHOICES = [1, 2, 3, 4, 5] as const
export const DEFAULT_DOWNLOADS_AT_ONCE = 3
