import { useId, type PointerEvent, type ReactNode } from 'react';

import { Glyph, type Icon } from '@vocator/ui-kit';

export interface TileGroup<Kind> {
  id: string;
  title: string;
  kinds: { type: Kind; name: string; icon: Icon }[];
}

/** The kinds of blocks that someone can add, with a click or by dragging. */
export function Tiles<Kind>({
  groups,
  onAdd,
  onGrab,
}: {
  groups: TileGroup<Kind>[];
  onAdd: (type: Kind) => void;
  onGrab: (event: PointerEvent, what: { type: Kind }, label: string) => void;
}) {
  return groups.map(({ id, title, kinds }) => (
    <Group key={id} title={title}>
      <div className="grid grid-cols-2 gap-2">
        {kinds.map(({ type, name, icon }) => (
          <button
            key={name}
            type="button"
            onClick={() => onAdd(type)}
            onPointerDown={(event) =>
              event.pointerType === 'mouse' && onGrab(event, { type }, name)
            }
            className="flex min-h-[74px] min-w-0 cursor-grab flex-col items-center justify-center gap-2 rounded-control px-1 py-2 text-center text-small font-medium shadow-[0_0_0_1px_var(--color-line)] select-none hover:bg-quiet-hover active:bg-quiet-pressed"
          >
            <Glyph icon={icon} size={22} className="text-link" />
            <span className="max-w-full wrap-anywhere">{name}</span>
          </button>
        ))}
      </div>
    </Group>
  ));
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <h3 id={id} className="text-small font-semibold text-text-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}
