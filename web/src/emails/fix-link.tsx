import { useMemo, useState } from 'react';

import {
  api,
  MergeFieldsContext,
  useApi,
  useMergeFields,
  type ApiError,
} from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Content,
  Dialog,
  Notice,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { LinkToFix } from '../../../server/src/email-links.ts';
import type { EmailLink } from '../../../server/src/email-results.ts';
import { isolate } from '../activity-sentence.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { fixLinkWords } from './fix-link-words.ts';
import { LinkField } from './link-field.tsx';
import { complete } from './link-parts.ts';
import { emailWords } from './words.ts';

interface Props {
  emailId: string;
  link: EmailLink;
  onClose: () => void;
  onFixed: () => void;
}

/** Gives a link in emails that were sent another address. After a fix, it starts with the old one. */
export function FixLink(props: Props) {
  const { emailId, link, onClose } = props;
  const text = useWords(fixLinkWords);
  const own = useWords(words);
  const query = new URLSearchParams({ link: link.link, now: link.now });
  const answer = useApi<LinkToFix>(`/emails/${emailId}/links/fix?${query}`);
  if (answer.data) {
    return <FixForm {...props} found={answer.data} />;
  }
  return (
    <Dialog
      large
      open
      title={text.fix}
      onClose={onClose}
      actions={
        <Button kind="second" onClick={onClose}>
          {own.cancel}
        </Button>
      }
    >
      <Content {...answer} kind="form">
        {() => null}
      </Content>
    </Dialog>
  );
}

const ofAddress = ['link-tag', 'link-field', 'link-wrong'];

/** Checks the address and the places first, and then lets the server do it. */
function FixForm({ emailId, link, found, onClose, onFixed }: Props & { found: LinkToFix }) {
  const text = useWords(fixLinkWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const fields = useFields(found.fields);
  const isFixed = link.now !== link.link;
  const [address, setAddress] = useState(isFixed ? link.link : '');
  const [off, setOff] = useState<string[]>([]);
  const [wrong, setWrong] = useState<'empty' | 'same' | 'noPlaces'>();
  const { busy, run, error, problem, clear } = useTask();

  const open = found.places.filter(({ inPattern }) => !inPattern);
  const reason = !found.followed
    ? { title: text.notFollowed, children: text.notFollowedText }
    : !open.length
      ? { title: text.allInPattern, children: text.allInPatternText }
      : undefined;
  const chosen = open.filter(({ key }) => !off.includes(key));
  const isOfAddress = ofAddress.includes((error as ApiError | undefined)?.code ?? '');

  async function save() {
    const typed = complete(address);
    const mistake = !typed
      ? 'empty'
      : typed === link.now
        ? 'same'
        : !chosen.length
          ? 'noPlaces'
          : undefined;
    setWrong(mistake);
    clear();
    if (mistake) {
      return;
    }
    const json = {
      ...{ link: link.link, now: link.now, address: typed },
      places: chosen.map(({ key }) => key),
    };
    if (await run(() => api(`/emails/${emailId}/links/fix`, { json }))) {
      toast({ title: text.fixed });
      onClose();
      onFixed();
    }
  }

  return (
    <Dialog
      large
      open
      title={text.fix}
      intro={reason ? undefined : text.intro}
      onClose={onClose}
      onSubmit={() => (reason ? onClose() : void save())}
      actions={
        reason ? (
          <Button>{own.close}</Button>
        ) : (
          <>
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button busy={busy}>{own.save}</Button>
          </>
        )
      }
    >
      <Stack>
        {problem && !isOfAddress && <Notice tone="bad" title={problem} />}
        <div>
          <p className="font-semibold">{text.now}</p>
          <bdi dir="ltr" className="wrap-anywhere">
            {link.now}
          </bdi>
          <p className="text-small text-text-muted">
            {found.followed > 0 && text.people(found.people, number(found.people))}
          </p>
        </div>
        {reason ? (
          <Notice {...reason} />
        ) : (
          <>
            <MergeFieldsContext value={fields}>
              <LinkField
                label={text.address}
                hint={isFixed && address === link.link ? text.wasBefore : undefined}
                error={
                  wrong === 'empty' || wrong === 'same'
                    ? text[wrong]
                    : isOfAddress
                      ? problem
                      : undefined
                }
                value={address}
                onChange={setAddress}
                onEnter={() => void save()}
              />
            </MergeFieldsContext>
            {found.places.length > 1 && (
              <Places
                places={found.places}
                off={off}
                onChange={setOff}
                error={wrong === 'noPlaces' ? text.noPlaces : undefined}
              />
            )}
            {found.notFollowed > 0 && (
              <Notice title={text.someNotFollowed(found.notFollowed, number(found.notFollowed))} />
            )}
          </>
        )}
      </Stack>
    </Dialog>
  );
}

/** Every place with this address, to leave out the ones that are right. */
function Places({
  places,
  off,
  onChange,
  error,
}: {
  places: LinkToFix['places'];
  off: string[];
  onChange: (off: string[]) => void;
  error?: string;
}) {
  const text = useWords(fixLinkWords);
  const { number } = useLanguage();
  const names = places.map(({ kind, label }) => text.place(kind, label && isolate(label)));
  /** Two buttons with the same text get a number. */
  const nameOf = (index: number) => {
    const name = names[index] ?? '';
    const nth = names.slice(0, index + 1).filter((one) => one === name).length;
    const isOnly = names.filter((one) => one === name).length === 1;
    return isOnly ? name : text.nth(name, number(nth));
  };
  return (
    <fieldset className="w-full min-w-0">
      <legend className="font-semibold">{text.places}</legend>
      <p className="text-small text-text-muted">{text.placesHint}</p>
      <div className="mt-1 flex flex-col">
        {places.map(({ key, inPattern }, index) => (
          <Checkbox
            key={key}
            label={nameOf(index)}
            hint={inPattern ? text.inPattern : undefined}
            disabled={inPattern}
            checked={!inPattern && !off.includes(key)}
            onChange={({ target }) =>
              onChange(target.checked ? off.filter((one) => one !== key) : [...off, key])
            }
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="text-small font-semibold text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Only the merge tags whose values were kept with what people got. */
function useFields(ids: string[]) {
  const text = useWords(emailWords);
  const all = useMergeFields();
  return useMemo(
    () =>
      ids.map(
        (id) =>
          all.find((field) => field.id === id) ?? {
            ...{ id, label: id.replace(/^\w+:/, ''), group: text.extraData },
          },
      ),
    [ids, all, text],
  );
}
