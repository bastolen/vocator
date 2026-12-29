import { useState, type FormEvent } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Details,
  Field,
  Form,
  Notice,
  Section,
  TextArea,
  TextLink,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { mostTagCode, readPagesAddress, tagCodeProblem } from '../../../server/src/page-place.ts';
import type { TrackingData } from '../../../server/src/tracking-routes.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { trackingWords } from './tracking-words.ts';

const help = 'https://docs.vocator.app/use/website-tracking/#a-tag-manager-on-landing-pages';

interface Props {
  pages: TrackingData['pages'];
  reload: () => void;
}

/** The address of landing pages, and the tag manager that needs one of their own. */
export function LandingPages({ pages, reload }: Props) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const { admin } = useUser();
  const { address, tagCode, publicUrl } = pages;
  const mayEditAddress = admin && !address.inEnv;
  return (
    <Section title={text.landingPages} intro={text.landingPagesIntro}>
      <p>
        <TextLink to={help}>{text.landingPagesHow}</TextLink>
      </p>
      {address.inEnv && <Notice>{common.fromEnv('PAGES_URL')}</Notice>}
      {mayEditAddress ? (
        <AddressForm key={`address ${address.version}`} pages={pages} reload={reload} />
      ) : (
        <Details
          items={[
            { name: text.pagesAddress, value: <bdi dir="ltr">{address.value || publicUrl}</bdi> },
          ]}
        />
      )}
      {tagCode && (
        <TagManager
          key={`code ${tagCode.version}`}
          pages={pages}
          tagCode={tagCode}
          reload={reload}
        />
      )}
    </Section>
  );
}

function AddressForm({ pages: { address, publicUrl }, reload }: Props) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [typed, setTyped] = useState(address.value);
  const [error, setError] = useState<string>();
  const { busy, run, problem, clear } = useTask();
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const read = typed.trim() ? readPagesAddress(typed, publicUrl) : { address: '' };
    if (read.problem !== undefined) {
      setError(text.addressProblems[read.problem]);
      return;
    }
    const json = { value: read.address, version: address.version };
    const reason = { text: text.reasonAddress, action: common.save };
    if (await run(() => api('/tracking/pages-address', { method: 'PUT', json, reason }))) {
      toast({ title: common.saved });
      reload();
    }
  };
  return (
    <Form onSubmit={save}>
      {problem && <Notice tone="bad" title={problem} />}
      <Field
        name="pages-address"
        label={text.pagesAddress}
        hint={text.pagesAddressHint(new URL(publicUrl).host)}
        error={error}
        placeholder="https://pages.example.com"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        dir="ltr"
        maxLength={300}
        value={typed}
        onChange={({ target }) => {
          clear();
          setError(undefined);
          setTyped(target.value);
        }}
      />
      <div>
        <Button kind="second" busy={busy} disabled={typed.trim() === address.value}>
          {text.saveAddress}
        </Button>
      </div>
    </Form>
  );
}

function TagManager({
  pages: { isApart },
  tagCode,
  reload,
}: Props & { tagCode: NonNullable<Props['pages']['tagCode']> }) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [typed, setTyped] = useState(tagCode.value);
  const [error, setError] = useState<string>();
  const { busy, run, problem, clear } = useTask();
  if (!isApart) {
    return (
      <Notice stacked title={text.tagManagerClosed}>
        {text.tagManagerClosedText}
      </Notice>
    );
  }
  if (tagCode.inEnv) {
    return (
      <>
        <Notice>{common.fromEnv('PAGES_TAG_MANAGER')}</Notice>
        <Code stacked label={text.copyCode}>
          {tagCode.value}
        </Code>
      </>
    );
  }
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const value = typed.trim();
    const wrong = value ? tagCodeProblem(value) : undefined;
    if (wrong) {
      setError(text.tagCodeProblems[wrong]);
      return;
    }
    const json = { value, version: tagCode.version };
    const reason = { text: text.reasonTagCode, action: common.save };
    if (await run(() => api('/tracking/tag-manager', { method: 'PUT', json, reason }))) {
      toast({ title: common.saved });
      reload();
    }
  };
  return (
    <Form onSubmit={save}>
      {problem && <Notice tone="bad" title={problem} />}
      <TextArea
        name="tag-manager"
        label={text.tagManager}
        hint={text.tagManagerHint}
        error={error}
        rows={8}
        autoComplete="off"
        spellCheck={false}
        dir="ltr"
        className="font-mono"
        // Longer than it can be, so nobody saves half of it without a word.
        value={typed.slice(0, mostTagCode * 2)}
        onChange={({ target }) => {
          clear();
          setError(undefined);
          setTyped(target.value);
        }}
      />
      <div>
        <Button kind="second" busy={busy} disabled={typed.trim() === tagCode.value}>
          {text.saveCode}
        </Button>
      </div>
    </Form>
  );
}
