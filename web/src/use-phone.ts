import { useSyncExternalStore } from 'react'

const narrow = matchMedia('(width < 40rem)')

/** Whether the screen is as narrow as a phone. For small differences, use `max-sm:` instead. */
export const usePhone = () =>
  useSyncExternalStore(
    (listener) => {
      narrow.addEventListener('change', listener)
      return () => narrow.removeEventListener('change', listener)
    },
    () => narrow.matches,
  )
