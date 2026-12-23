import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * How high something can be to end at the bottom of the window. It is empty on a phone, in a low
 * window and when someone zooms in a lot. The page then scrolls as usual, so everything stays in reach.
 */
export function useRoom({ least, below }: { least: number; below: number }) {
  const element = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<number>()
  function measure() {
    if (!element.current) return
    const top = element.current.getBoundingClientRect().top + scrollY
    const left = Math.floor(innerHeight - top - below)
    setRoom(left >= least && matchMedia('(min-width: 640px)').matches ? left : undefined)
  }
  // Something above it can come or go with every draw, such as a notice.
  useLayoutEffect(measure)
  useEffect(() => {
    const watch = new ResizeObserver(measure)
    watch.observe(document.body)
    addEventListener('resize', measure)
    return () => {
      watch.disconnect()
      removeEventListener('resize', measure)
    }
  }, [])
  return { element, room }
}
