import { EnvelopeSimpleIcon, ProhibitIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  Dialog,
  Glyph,
  Notice,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { contactableWords } from './contactable-words.ts';
import type { OneContact } from './use-contacts.ts';

export type Way = 'unsubscribed' | 'subscribed' | 'blocked' | 'unblocked';

/** At the top of the page, when Vocator stopped the emails to this person by itself. */
export function StoppedNotice({ contact }: { contact: OneContact }) {
  const text = useWords(contactableWords);
  const { date } = useLanguage();
  const { unsubscribedAt, unsubscribedCause, unsubscribedWith, bouncedAt, bouncedReason } = contact;
  const at = bouncedAt ?? unsubscribedAt;
  if (!at || (!bouncedAt && unsubscribedCause !== 'spam')) {
    return null;
  }
  const day = date(at, { dateStyle: 'long' });
  return (
    <Notice
      tone="bad"
      title={`${bouncedAt ? text.stopped[bouncedReason ?? 'unknown'] : text.stoppedBySpam}.`}
    >
      {unsubscribedCause && unsubscribedWith
        ? text.sinceWith(day, `\u2068${unsubscribedWith}\u2069`)
        : text.since(day)}
      {'. '}
      {bouncedAt ? text.stoppedText : text.stoppedBySpamText}
    </Notice>
  );
}

/** Which emails this person gets, and the buttons to change that. */
export function Contactable({
  contact,
  name,
  reload,
}: {
  contact: OneContact;
  name: string;
  reload: () => void;
}) {
  const text = useWords(contactableWords);
  const { date } = useLanguage();
  const [way, setWay] = useState<Way>();
  const { unsubscribedAt, unsubscribedWith, blockedAt, blockedReason, bouncedAt } = contact;
  const unsubscribedReason =
    contact.unsubscribedReason ??
    (contact.unsubscribedCause && text.causes[contact.unsubscribedCause]);
  const day = (at: string) => date(at, { dateStyle: 'long' });
  const ways: Way[] = blockedAt
    ? ['unblocked']
    : [unsubscribedAt ? 'subscribed' : 'unsubscribed', 'blocked'];
  return (
    <div className="flex flex-col items-start gap-3">
      {blockedAt && (
        <Said
          title={text.blocked}
          detail={text.blockedText}
          since={text.since(day(blockedAt))}
          reason={blockedReason}
        />
      )}
      {unsubscribedAt && (
        <Said
          title={text.unsubscribed}
          detail={blockedAt ? undefined : bouncedAt ? text.bouncedText : text.unsubscribedText}
          since={
            unsubscribedWith
              ? text.sinceWith(day(unsubscribedAt), `\u2068${unsubscribedWith}\u2069`)
              : text.since(day(unsubscribedAt))
          }
          reason={unsubscribedReason}
        />
      )}
      {!blockedAt && !unsubscribedAt && (
        <p className="flex items-center gap-2">
          <Glyph icon={EnvelopeSimpleIcon} size={16} className="text-text-muted" />
          {text.getsAll}
        </p>
      )}
      {contact.mayEdit && (
        <div className="flex flex-wrap gap-2">
          {ways.map((way) => (
            <Button key={way} kind="second" size="small" onClick={() => setWay(way)}>
              {text.actions[way]}
            </Button>
          ))}
        </div>
      )}
      {way && (
        <Change
          {...{ way, contact, name }}
          onClose={() => setWay(undefined)}
          onDone={() => {
            setWay(undefined);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Said({
  title,
  detail,
  since,
  reason,
}: {
  title: string;
  detail?: string;
  since: string;
  reason: string | null;
}) {
  const text = useWords(contactableWords);
  return (
    <div className="flex gap-2">
      <Glyph icon={ProhibitIcon} size={16} className="mt-1 shrink-0 text-text-muted" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {detail && <p>{detail}</p>}
        <p className="text-small text-text-muted">{since}</p>
        {reason && (
          <p className="text-small wrap-anywhere text-text-muted">
            {text.reason}: <bdi>{reason}</bdi>
          </p>
        )}
      </div>
    </div>
  );
}

/** Asks why, before it changes which emails someone gets. */
function Change({
  way,
  contact,
  name,
  onClose,
  onDone,
}: {
  way: Way;
  contact: OneContact;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(contactableWords);
  const own = useWords(words);
  const [reason, setReason] = useState('');
  const [empty, setEmpty] = useState(false);
  const { busy, run, problem } = useTask();
  const isNeeded = way === 'subscribed' || way === 'blocked';
  const save = async () => {
    if (isNeeded && !reason.trim()) {
      return setEmpty(true);
    }
    const json = { way, reason };
    if (!(await run(() => api(`/contacts/${contact.id}/contactable`, { json })))) {
      return;
    }
    toast({ title: own.saved });
    onDone();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.questions[way](name)}
      intro={text.details[way]}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.actions[way]}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      <TextArea
        autoFocus
        name="reason"
        rows={3}
        maxLength={500}
        label={isNeeded ? text.reason : text.reasonOptional}
        hint={text.reasonHints[way]}
        value={reason}
        error={empty && !reason.trim() ? text.reasonEmpty : undefined}
        onChange={({ target }) => setReason(target.value)}
      />
    </Dialog>
  );
}
