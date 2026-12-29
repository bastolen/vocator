import { useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';

/** Keeps what is there while other numbers load, so the page does not jump. */
export function useSteady<T>(path: string) {
  const answer = useApi<T>(path);
  const [before, setBefore] = useState<{ data: T }>();
  if (answer.data && answer.data !== before?.data) {
    setBefore({ data: answer.data });
  }
  const data = answer.data ?? (answer.error ? undefined : before?.data);
  return { ...answer, data, ...(data && { state: 'ready' as const }) };
}
