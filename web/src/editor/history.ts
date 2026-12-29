import { useInsertionEffect, useRef, useState, type KeyboardEvent } from 'react';

/**
 * The steps that Undo goes back. Typing in one block is one step, until someone waits a moment.
 * `value` is everything that Undo can change.
 */
export function useHistory<Block, Made extends { blocks: Block[] }>(
  value: Made & { blocks: Block[] },
  onChange: (made: Made) => void,
) {
  const steps = useRef({ past: [] as Made[], future: [] as Made[], typing: '', at: 0 });
  const [can, setCan] = useState({ undo: false, redo: false });
  const now = useRef(value.blocks);
  const all = useRef<Made>(value);
  useInsertionEffect(() => {
    now.current = value.blocks;
    all.current = value;
  });
  /** Says whether there is something to go back to, after the steps changed. */
  function count() {
    const { past, future } = steps.current;
    setCan({ undo: past.length > 0, redo: future.length > 0 });
  }
  function put(next: Made) {
    now.current = next.blocks;
    all.current = next;
    onChange(next);
    count();
  }
  function save(change: Partial<Made>, typing: string) {
    const { current } = steps;
    if (!typing || typing !== current.typing || Date.now() - current.at > 1000) {
      current.past = [...current.past, all.current].slice(-100);
    }
    Object.assign(current, { future: [], typing, at: Date.now() });
    put({ ...all.current, ...change });
  }
  function go(from: 'past' | 'future', to: 'past' | 'future') {
    const { current } = steps;
    const next = current[from].pop();
    if (!next) {
      return false;
    }
    current[to].push(all.current);
    current.typing = '';
    put(next);
    return true;
  }
  return {
    /** The newest blocks, also between two draws. */
    now,
    /** The newest of everything. */
    all,
    set(next: Block[], typing = '') {
      if (next !== now.current) {
        save({ blocks: next } as Partial<Made>, typing);
      }
    },
    /** Changes something else than the blocks. The same `typing` within a moment is one step. */
    save,
    /** For what belongs to an earlier step, such as a picture that is there now. No step itself. */
    amend(change: (blocks: Block[]) => Block[]) {
      const { current } = steps;
      const inAll = (all: Made[]) => all.map((one) => ({ ...one, blocks: change(one.blocks) }));
      put({ ...all.current, blocks: change(now.current) });
      Object.assign(current, { past: inAll(current.past), future: inAll(current.future) });
      // Without what it was about, the last step can be nothing.
      const last = current.past.at(-1);
      if (last && JSON.stringify(last) === JSON.stringify(all.current)) {
        current.past.pop();
        count();
      }
    },
    undo: () => go('past', 'future'),
    redo: () => go('future', 'past'),
    canUndo: can.undo,
    canRedo: can.redo,
  };
}

/** Whether someone presses the keys of Undo or Redo. */
export function stepOf(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>) {
  const key = event.key.toLowerCase();
  if (!(event.metaKey || event.ctrlKey) || (key !== 'z' && key !== 'y')) {
    return;
  }
  return key === 'y' || event.shiftKey ? 'redo' : 'undo';
}
