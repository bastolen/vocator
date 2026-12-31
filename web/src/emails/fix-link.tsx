import { useMemo, useState } from 'react';

import {
  api,
  MergeFieldsContext,
  useApi,
  useMergeFields,
  useUser,
  type ApiError,
} from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Content,
  Dialog,
  Notice,
  Radios,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { LinkToFix } from '../../../server/src/email-links.ts';
import type { EmailLink } from '../../../server/src/email-results.ts';
import type { PatternToFix } from '../../../server/src/pattern-fixes.ts';
import { isolate } from '../activity-sentence.ts';
import { Names } from '../patterns/pattern-menu.tsx';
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
  const query = new URLSearchParams({ now: link.now });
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

const ofAddress = ['link-tag', 'link-field', 'link-default', 'link-wrong'];

/** Checks the address and the places first, and then lets the server do it. */
function FixForm({ emailId, link, found, onClose, onFixed }: Props & { found: LinkToFix }) {
  const text = useWords(fixLinkWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const fields = useFields(found.fields);
  const [address, setAddress] = useState(found.old ?? '');
  // The way back is only for the places that someone fixed.
  const [off, setOff] = useState(() =>
    found.old ? found.places.filter(({ wasFixed }) => !wasFixed).map(({ key }) => key) : [],
  );
  const [inDraft, setInDraft] = useState<boolean>();
  /** The synced patterns that change too, once someone agrees to it. */
  const [patterns, setPatterns] = useState<PatternToFix[]>();
  const [wrong, setWrong] = useState<'empty' | 'same' | 'noPlaces' | 'noChoice'>();
  const { busy, run, error, problem, clear } = useTask();

  const { locale } = useLanguage();
  const mayPatterns = useUser().may('patterns.edit');
  const namesOf = (ids: string[]) =>
    new Intl.ListFormat(locale).format(
      found.patterns.filter(({ id }) => ids.includes(id)).map(({ name }) => isolate(name)),
    );
  const open = found.places.filter(({ patterns }) => mayPatterns || !patterns.length);
  // The live version can always change, also when clicks do not go through Vocator.
  const reason = !open.length
    ? {
        title: text.allInPattern,
        children: text.allInPatternText(namesOf(found.patterns.map(({ id }) => id))),
      }
    : !found.followed && !open.some(({ key }) => found.live.includes(key))
      ? { title: text.notFollowed, children: text.notFollowedText }
      : undefined;
  const chosen = open.filter(({ key }) => !off.includes(key));
  const asksDraft = chosen.some(({ key }) => found.draft.includes(key));
  const isOfAddress = ofAddress.includes((error as ApiError | undefined)?.code ?? '');

  const inPatterns = chosen.some(({ patterns }) => patterns.length);

  async function save() {
    const typed = complete(address);
    const mistake = !typed
      ? 'empty'
      : typed === link.now
        ? 'same'
        : !chosen.length
          ? 'noPlaces'
          : asksDraft && inDraft === undefined
            ? 'noChoice'
            : undefined;
    setWrong(mistake);
    clear();
    if (mistake) {
      return;
    }
    if (inPatterns) {
      await run(async () => {
        const json = { now: link.now, places };
        setPatterns(await api<PatternToFix[]>(`/emails/${emailId}/links/patterns`, { json }));
      });
      return;
    }
    await fix([]);
  }

  const places = chosen.map(({ key }) => key);
  async function fix(patterns: { id: string; draft: boolean }[]) {
    const json = {
      ...{ now: link.now, address: complete(address), note: text.note },
      ...{ places, patterns, draft: asksDraft && inDraft },
    };
    if (await run(() => api(`/emails/${emailId}/links/fix`, { json }))) {
      toast({ title: text.fixed });
      onClose();
      onFixed();
    } else {
      // The first step shows what is wrong with the address.
      setPatterns(undefined);
    }
  }

  if (patterns) {
    return <AlsoPatterns patterns={patterns} busy={busy} onClose={onClose} onAgree={fix} />;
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
            <Button busy={busy}>{inPatterns ? text.next : own.save}</Button>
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
                hint={found.old && address === found.old ? text.wasBefore : undefined}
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
                mayPatterns={mayPatterns}
                namesOf={namesOf}
                off={off}
                onChange={setOff}
                error={wrong === 'noPlaces' ? text.noPlaces : undefined}
              />
            )}
            {asksDraft && (
              <div>
                <Radios<'' | 'yes' | 'no'>
                  label={text.inDraft}
                  options={[
                    { value: 'yes', label: text.draftYes, detail: text.draftYesText },
                    { value: 'no', label: text.draftNo, detail: text.draftNoText },
                  ]}
                  value={inDraft === undefined ? '' : inDraft ? 'yes' : 'no'}
                  onChange={(value) => setInDraft(value === 'yes')}
                />
                {wrong === 'noChoice' && <Mistake>{text.noChoice}</Mistake>}
              </div>
            )}
            {found.notFollowed > 0 &&
              (found.followed ? (
                <Notice
                  title={text.someNotFollowed(found.notFollowed, number(found.notFollowed))}
                />
              ) : (
                <Notice title={text.onlyNew}>{text.onlyNewText}</Notice>
              ))}
          </>
        )}
      </Stack>
    </Dialog>
  );
}

/** Every place with this address, to leave out the ones that are right. */
function Places({
  places,
  mayPatterns,
  namesOf,
  off,
  onChange,
  error,
}: {
  places: LinkToFix['places'];
  mayPatterns: boolean;
  namesOf: (patterns: string[]) => string;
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
        {places.map(({ key, patterns }, index) => {
          const isShut = patterns.length > 0 && !mayPatterns;
          const hint = isShut ? text.notInPattern : text.inPattern;
          return (
            <Checkbox
              key={key}
              label={nameOf(index)}
              hint={patterns.length ? hint(namesOf(patterns)) : undefined}
              disabled={isShut}
              checked={!isShut && !off.includes(key)}
              onChange={({ target }) =>
                onChange(target.checked ? off.filter((one) => one !== key) : [...off, key])
              }
            />
          );
        })}
      </div>
      {error && <Mistake>{error}</Mistake>}
    </fieldset>
  );
}

/** Says what else changes with a synced pattern, before anything does. */
function AlsoPatterns({
  patterns,
  busy,
  onClose,
  onAgree,
}: {
  patterns: PatternToFix[];
  busy: boolean;
  onClose: () => void;
  onAgree: (patterns: { id: string; draft: boolean }[]) => Promise<void>;
}) {
  const text = useWords(fixLinkWords);
  const own = useWords(words);
  const mayPages = useUser().may('pages.edit');
  const [inDraft, setInDraft] = useState<Record<string, boolean>>({});
  const [wrong, setWrong] = useState(false);
  const [first] = patterns;
  const isOne = patterns.length === 1;
  const isShut = !mayPages && patterns.some(({ isLive }) => isLive);

  function agree() {
    const isMissing = patterns.some(({ id, draft }) => draft && inDraft[id] === undefined);
    setWrong(isMissing);
    if (!isMissing) {
      void onAgree(patterns.map(({ id }) => ({ id, draft: inDraft[id] ?? false })));
    }
  }

  return (
    <Dialog
      large
      open
      title={first && isOne ? text.fixPattern(isolate(first.name)) : text.fixPatterns}
      intro={text.patternText}
      onClose={onClose}
      onSubmit={() => (isShut ? onClose() : agree())}
      actions={
        isShut ? (
          <Button>{own.close}</Button>
        ) : (
          <>
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button busy={busy}>{text.fixEverywhere}</Button>
          </>
        )
      }
    >
      <Stack>
        {isShut && <Notice title={text.notPages} />}
        {patterns.map(({ id, name, draft, emails, pages }) => (
          <div key={id} className="flex flex-col gap-3">
            {!isOne && <h3 className="font-semibold">{text.patternName(isolate(name))}</h3>}
            {emails.length + pages.length === 0 && <p>{text.changeNothing}</p>}
            {emails.length + pages.length > 0 && <p>{text.changeToo}</p>}
            {emails.length > 0 && (
              <div>
                <p className="text-small font-semibold">{text.emails}</p>
                <Names names={emails} />
              </div>
            )}
            {pages.length > 0 && (
              <div>
                <p className="text-small font-semibold">{text.pages}</p>
                <Names names={pages} />
              </div>
            )}
            {draft && !isShut && (
              <div>
                <Radios<'' | 'yes' | 'no'>
                  label={text.inPatternDraft(isolate(name))}
                  options={[
                    { value: 'yes', label: text.draftYes, detail: text.draftYesText },
                    { value: 'no', label: text.draftNo, detail: text.draftNoText },
                  ]}
                  value={inDraft[id] === undefined ? '' : inDraft[id] ? 'yes' : 'no'}
                  onChange={(value) => setInDraft({ ...inDraft, [id]: value === 'yes' })}
                />
                {wrong && inDraft[id] === undefined && <Mistake>{text.noChoice}</Mistake>}
              </div>
            )}
          </div>
        ))}
      </Stack>
    </Dialog>
  );
}

function Mistake({ children }: { children: string }) {
  return (
    <p role="alert" className="text-small font-semibold text-danger">
      {children}
    </p>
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
