import { useEffect, useState } from 'react'

/** Keeps a value that the main process owns: reads it once, then follows its changes. */
export function useMainState<T>(initial: T, read: () => Promise<T>, follow: (listener: (value: T) => void) => () => void, what: string): T {
  const [value, setValue] = useState<T>(initial)
  useEffect(() => {
    let alive = true
    read().then((now) => { if (alive) setValue(now) }).catch((error: unknown) => console.error(`Could not read ${what}`, error))
    const stop = follow(setValue)
    return () => {
      alive = false
      stop()
    }
  }, [read, follow, what])
  return value
}
