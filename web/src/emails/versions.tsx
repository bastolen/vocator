import {
  ArrowCounterClockwiseIcon,
  ColumnsIcon,
  DotsThreeIcon,
  EnvelopeSimpleIcon,
  EyeIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Dialog,
  Empty,
  IconButton,
  List,
  ListItem,
  Menu,
  Notice,
  Stack,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import type { Email, Version } from './draft.ts';
import { emailWords } from './words.ts';

/** Everything that was published, the newest first. */
export function Versions({
  email,
  onOpen,
  onPutBack,
}: {
  email: Email;
  onOpen: (version: string) => void;
  onPutBack: (version: Version) => Promise<unknown>;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const when = useWhen();
  const { number } = useLanguage();
  const navigate = useNavigate();
  const me = useUser();
  const [old, setOld] = useState<Version>();
  const { versions } = email;

  if (!versions.length) {
    return (
      <Empty icon={EnvelopeSimpleIcon} title={text.noVersions}>
        {me.may('emails.edit') && text.noVersionsText}
      </Empty>
    );
  }

  const actions = (version: Version): MenuItem[] => [
    { label: text.open, icon: EyeIcon, onSelect: () => onOpen(version.id) },
    {
      label: text.compareWithDraft,
      icon: ColumnsIcon,
      onSelect: () => navigate(`/emails/${email.id}/compare?one=${version.id}&other=draft`),
    },
    ...(me.may('emails.edit')
      ? [
          {
            label: text.putBack,
            icon: ArrowCounterClockwiseIcon,
            onSelect: () => setOld(version),
          },
        ]
      : []),
  ];
  return (
    <Stack className="max-w-3xl">
      <Button
        kind="second"
        icon={ColumnsIcon}
        to={`/emails/${email.id}/compare`}
        className="self-start"
      >
        {text.compare}
      </Button>
      <List>
        {versions.map((version) => {
          const title = text.version(number(version.number));
          return (
            <ListItem
              key={version.id}
              title={title}
              detail={
                <>
                  {version.note && (
                    <span className="block text-body text-text">
                      <bdi>{version.note}</bdi>
                    </span>
                  )}
                  {text.by(when.moment(version.createdAt), `\u2068${version.maker}\u2069`)}
                </>
              }
              after={
                <Menu
                  align="end"
                  items={actions(version)}
                  trigger={(open) => (
                    <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(title)} />
                  )}
                />
              }
            />
          );
        })}
      </List>
      {old && (
        <PutBack version={old} onClose={() => setOld(undefined)} onPutBack={() => onPutBack(old)} />
      )}
    </Stack>
  );
}

function PutBack({
  version,
  onClose,
  onPutBack,
}: {
  version: Version;
  onClose: () => void;
  onPutBack: () => Promise<unknown>;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { busy, run, problem } = useTask();
  const shown = number(version.number);
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={async () => (await run(onPutBack)) && onClose()}
      title={text.putBackTitle(shown)}
      intro={text.putBackText(shown)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.putBack}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}
