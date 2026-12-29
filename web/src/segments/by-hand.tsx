import { DotsThreeIcon } from '@phosphor-icons/react';

import { api } from '@vocator/plugin-kit/screen';
import { IconButton, Menu, toast, useWords } from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useQuickTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Choice } from './use-segments.ts';
import { segmentWords } from './words.ts';

interface Pair {
  segment: { id: string; name: string };
  contact: { id: string; name: string };
}

/** Adds or removes one person by hand, or leaves that to the rules again. */
export function useByHand(onDone: () => void) {
  const text = useWords(segmentWords);
  const quickly = useQuickTask();
  return ({ segment, contact }: Pair, choice: Choice) =>
    quickly(async () => {
      await api(`/segments/${segment.id}/by-hand`, { json: { contactId: contact.id, choice } });
      const [who, where] = [contact.name, segment.name].map((name) => `\u2068${name}\u2069`);
      toast({
        title:
          choice === 'in'
            ? text.personAdded(sure(who), sure(where))
            : choice === 'out'
              ? text.personRemoved(sure(who), sure(where))
              : text.personFollows(sure(who)),
      });
      onDone();
    });
}

/** What someone can choose for one person in one segment. */
export function ByHandMenu({
  included,
  isIn,
  label,
  onDone,
  ...pair
}: Pair & {
  /** What someone chose before, if anything. */
  included: boolean | null;
  isIn: boolean;
  /** Who or what the button is about. */
  label: string;
  onDone: () => void;
}) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const choose = useByHand(onDone);
  return (
    <Menu
      align="end"
      items={[
        ...(included === null
          ? []
          : [{ label: text.followRules, onSelect: () => choose(pair, null) }]),
        isIn
          ? { label: text.remove, onSelect: () => choose(pair, 'out') }
          : { label: text.addAgain, onSelect: () => choose(pair, 'in') },
      ]}
      trigger={(open) => (
        <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(`\u2068${label}\u2069`)} />
      )}
    />
  );
}
