import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useNavigate } from 'react-router';

import { IconButton, Menu, useWords } from '@vocator/ui-kit';

import { binWords } from './words.ts';

/** The menu of a list, with the way to what was deleted from it. */
export function BinMenu({ kind }: { kind: string }) {
  const text = useWords(binWords);
  const navigate = useNavigate();
  const onSelect = () => void navigate(`/settings/bin?kind=${encodeURIComponent(kind)}`);
  return (
    <Menu
      align="end"
      items={[{ label: text.open, icon: TrashIcon, onSelect }]}
      trigger={(open) => <IconButton {...open} outlined icon={DotsThreeIcon} label={text.more} />}
    />
  );
}
