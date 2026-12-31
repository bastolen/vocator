import { useEffect, useState } from 'react';

import { isOffline } from '@vocator/plugin-kit/screen';

import { useNewest } from '../use-newest.ts';

/** A list that grows with the next part each time, because an import can have very many rows. */
export function useRows<Row>(
  load: (before: Row[]) => Promise<{ rows: Row[]; more: boolean }>,
  of: string,
) {
  const [{ rows, more }, setFound] = useState<{ rows?: Row[]; more?: boolean }>({});
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [offline, setOffline] = useState(false);
  async function add(before: Row[]) {
    setState('loading');
    try {
      const found = await load(before);
      setFound({ rows: [...before, ...found.rows], more: found.more });
      setState('ready');
    } catch (error) {
      setOffline(isOffline(error));
      setState('failed');
    }
  }
  const start = useNewest(() => add([]));
  useEffect(() => void start.current(), [of, start]);
  return { rows, more, state, offline, showMore: () => void add(rows ?? []) };
}
