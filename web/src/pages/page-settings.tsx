import { useMemo, useState } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Field,
  Section,
  SelectField,
  Stack,
  Switch,
  TextArea,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  pageLanguages,
  type PageContent,
  type PageLanguage,
} from '../../../server/src/page-content.ts';
import { CategoryField } from '../categories/tools.tsx';
import { PictureField } from '../pictures/picture-field.tsx';
import { AddressDialog, PageLink } from './address.tsx';
import { pageWords } from './words.ts';

/** Everything about a page that is not on the page itself. */
export function PageSettings({
  page: { id, address, publicUrl, hasTagCode },
  published,
  content: { title, description, language, picture, hidden, untracked, untagged },
  errorOf,
  onChange,
  onMoved,
}: {
  page: { id: string; address: string; publicUrl: string; hasTagCode: boolean };
  published: boolean;
  content: PageContent;
  errorOf: (at: string) => string | undefined;
  onChange: (change: Partial<PageContent>) => void;
  onMoved: () => void;
}) {
  const text = useWords(pageWords);
  const { locale } = useLanguage();
  const mayEdit = useUser().may('pages.edit');
  const [moving, setMoving] = useState(false);
  const languages = useMemo(() => {
    const names = new Intl.DisplayNames(locale, { type: 'language' });
    return pageLanguages
      .map((value) => ({ value, label: capital(names.of(value) ?? value, locale) }))
      .toSorted((one, other) => one.label.localeCompare(other.label, locale));
  }, [locale]);
  return (
    <Stack gap="large" className="max-w-2xl">
      <Section title={text.settings}>
        <Stack className="gap-5!">
          <Field
            name="title"
            label={text.title}
            hint={text.titleHint}
            error={errorOf('title')}
            autoComplete="off"
            maxLength={200}
            value={title}
            onChange={({ target }) => onChange({ title: target.value })}
          />
          <div role="group" aria-label={text.address} className="flex flex-col gap-1.5">
            <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
              {text.address}
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <PageLink url={published && `${publicUrl}/${address}`} address={address} />
              {mayEdit && (
                <Button type="button" kind="second" size="small" onClick={() => setMoving(true)}>
                  {text.changeAddress}
                </Button>
              )}
            </div>
          </div>
          <SelectField
            label={text.language}
            hint={text.languageHint}
            options={languages}
            value={language}
            onChange={(language) => onChange({ language: language as PageLanguage })}
          />
          <CategoryField kind="pages" id={id} />
        </Stack>
      </Section>
      <Section title={text.sharing}>
        <Stack className="gap-5!">
          <TextArea
            name="description"
            label={text.description}
            hint={text.descriptionHint}
            rows={3}
            maxLength={500}
            value={description}
            onChange={({ target }) => onChange({ description: target.value })}
          />
          <div data-name="picture" tabIndex={-1} className="flex flex-col gap-1.5 outline-none">
            {/* Social media get no words with it, so there is no alt text to write. */}
            <PictureField
              background
              label={text.picture}
              value={picture ? { picture } : undefined}
              error={errorOf('picture')}
              onChange={(chosen) => onChange({ picture: chosen?.picture })}
            />
            <p className="text-small text-text-muted">{text.pictureHint}</p>
            {picture && errorOf('picture') && (
              <p className="text-small text-danger">{errorOf('picture')}</p>
            )}
          </div>
          <Switch
            label={text.hidden}
            hint={text.hiddenHint}
            on={Boolean(hidden)}
            onChange={(on) => onChange({ hidden: on || undefined })}
          />
        </Stack>
      </Section>
      <Section title={text.tracking}>
        <Switch
          label={text.loadsTracking}
          hint={text.loadsTrackingHint}
          on={!untracked}
          onChange={(on) => onChange({ untracked: on ? undefined : true })}
        />
        {(hasTagCode || untagged) && (
          <Switch
            label={text.loadsTags}
            hint={text.loadsTagsHint}
            on={!untagged}
            onChange={(on) => onChange({ untagged: on ? undefined : true })}
          />
        )}
      </Section>
      {moving && (
        <AddressDialog
          {...{ id, address, published }}
          onClose={() => setMoving(false)}
          onDone={() => {
            setMoving(false);
            onMoved();
          }}
        />
      )}
    </Stack>
  );
}

/** Some languages write the name of a language with a small letter, but a list starts with a capital. */
const capital = (name: string, locale: string) =>
  name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
