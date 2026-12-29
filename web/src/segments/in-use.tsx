import { Button, Dialog, List, ListItem, useWords } from '@vocator/ui-kit';

import { segmentWords } from './words.ts';

/** Instead of the question whether to delete something: the segments that have a rule about it. */
export function InUse({
  name,
  segments,
  onClose,
}: {
  name: string;
  /** Empty when someone may not see segments. Then it only says that there are some. */
  segments: { id: string; name: string }[];
  onClose: () => void;
}) {
  const text = useWords(segmentWords);
  return (
    <Dialog
      open
      onClose={onClose}
      title={text.inUseTitle(name)}
      intro={segments.length ? text.inUse : text.inUseHidden}
      actions={<Button onClick={onClose}>{text.close}</Button>}
    >
      {segments.length > 0 && (
        <List>
          {segments.map(({ id, name }) => (
            <ListItem key={id} title={name} to={`/segments/${id}`} />
          ))}
        </List>
      )}
    </Dialog>
  );
}
