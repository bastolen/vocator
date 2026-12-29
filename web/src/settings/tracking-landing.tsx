import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Field, Section, SettingRows, TextArea, TextLink, useWords } from '@vocator/ui-kit';

import { mostTagCode, readPagesAddress, tagCodeProblem } from '../../../server/src/page-place.ts';
import type { TrackingData } from '../../../server/src/tracking-routes.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { DraftRow } from './draft-row.tsx';
import type { SettingDraft } from './setting-dialog.tsx';
import { trackingWords } from './tracking-words.ts';

const help = 'https://docs.vocator.app/use/website-tracking/#a-tag-manager-on-landing-pages';

type Pages = TrackingData['pages'];

/** The address of landing pages, and the tag manager that needs one of their own. */
export function LandingPages({ pages, reload }: { pages: Pages; reload: () => void }) {
  const text = useWords(trackingWords);
  const { admin } = useUser();
  const { address, tagCode, publicUrl, isApart } = pages;
  return (
    <Section title={text.landingPages} intro={text.landingPagesIntro}>
      <p>
        <TextLink to={help}>{text.landingPagesHow}</TextLink>
      </p>
      <SettingRows>
        <DraftRow
          name={text.pagesAddress}
          value={<bdi dir="ltr">{address.value || publicUrl}</bdi>}
          env={address.inEnv ? 'PAGES_URL' : undefined}
          mayEdit={admin}
          data={pages}
          useDraft={useAddressDraft}
          reload={reload}
        />
        {tagCode && (
          <DraftRow
            name={text.tagManager}
            note={isApart ? undefined : `${text.tagManagerClosed}. ${text.tagManagerClosedText}`}
            value={
              tagCode.value ? (
                <code dir="ltr" className="line-clamp-3 font-mono text-small">
                  {tagCode.value}
                </code>
              ) : (
                text.noTagManager
              )
            }
            env={tagCode.inEnv ? 'PAGES_TAG_MANAGER' : undefined}
            mayEdit={isApart}
            data={tagCode}
            useDraft={useTagCodeDraft}
            reload={reload}
          />
        )}
      </SettingRows>
    </Section>
  );
}

function useAddressDraft({ address, publicUrl }: Pages): SettingDraft {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [typed, setTyped] = useState(address.value);
  const [error, setError] = useState<string>();
  const { busy, run, problem, clear } = useTask();
  return {
    ...{ busy, problem, isSame: typed.trim() === address.value },
    async save() {
      const read = typed.trim() ? readPagesAddress(typed, publicUrl) : { address: '' };
      if (read.problem !== undefined) {
        setError(text.addressProblems[read.problem]);
        return false;
      }
      const json = { value: read.address, version: address.version };
      const reason = { text: text.reasonAddress, action: common.save };
      return run(() => api('/tracking/pages-address', { method: 'PUT', json, reason }));
    },
    fields: (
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
    ),
  };
}

function useTagCodeDraft(tagCode: NonNullable<Pages['tagCode']>): SettingDraft {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [typed, setTyped] = useState(tagCode.value);
  const [error, setError] = useState<string>();
  const { busy, run, problem, clear } = useTask();
  const value = typed.trim();
  return {
    ...{ busy, problem, isSame: value === tagCode.value },
    async save() {
      const wrong = value ? tagCodeProblem(value) : undefined;
      if (wrong) {
        setError(text.tagCodeProblems[wrong]);
        return false;
      }
      const json = { value, version: tagCode.version };
      const reason = { text: text.reasonTagCode, action: common.save };
      return run(() => api('/tracking/tag-manager', { method: 'PUT', json, reason }));
    },
    fields: (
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
    ),
  };
}
