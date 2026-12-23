import { useCallback, useEffect, useState } from 'react'

export { Link } from 'react-router'

export class ApiError extends Error {
  /** Such as 403, when someone may not see this. */
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Calls the Vocator API and returns the JSON answer. Throws an `ApiError` when the request fails. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init)
  const body = await response.json()
  if (!response.ok) throw new ApiError(body.message ?? response.statusText, response.status)
  return body
}

/**
 * Loads something when the screen opens. Hand the result to `Content` from the UI kit, which shows
 * that it is loading, empty, failed or not allowed:
 *
 *   <Content {...useApi<Course[]>('/plugins/courses/courses')}>
 *     {(courses) => <Table rows={courses} … />}
 *   </Content>
 */
export function useApi<T>(path: string) {
  const [answer, setAnswer] = useState<{ path: string; data?: T; error?: unknown }>()
  const [round, setRound] = useState(0)

  useEffect(() => {
    let current = true
    const show = (result: { data?: T; error?: unknown }) => {
      if (current) setAnswer({ path, ...result })
    }
    api<T>(path).then(
      (data) => show({ data }),
      (error) => show({ error }),
    )
    return () => {
      current = false
    }
  }, [path, round])

  const onRetry = useCallback(() => {
    setAnswer(undefined)
    setRound((round) => round + 1)
  }, [])

  // An answer to the path before this one does not count.
  const { data, error } = answer?.path === path ? answer : {}
  return { state: stateOf(data, error), data, onRetry }
}

function stateOf(
  data: unknown,
  error: unknown,
): 'loading' | 'failed' | 'no-access' | 'empty' | 'ready' {
  if (error) return error instanceof ApiError && error.status === 403 ? 'no-access' : 'failed'
  if (data === undefined) return 'loading'
  return Array.isArray(data) && data.length === 0 ? 'empty' : 'ready'
}
