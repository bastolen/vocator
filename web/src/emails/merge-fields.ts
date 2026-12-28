import { useApi, type MergeField } from '@vocator/plugin-kit/screen'
import { useLanguage, useWords } from '@vocator/ui-kit'
import { useMemo } from 'react'
import type { MergeSource } from '../../../server/src/merge-sources.ts'
import { useTranslated } from '../fields/use-fields.ts'
import { emailWords } from './words.ts'

/**
 * Everything that an email can fill in, for `MergeFieldsContext`. Someone who comes from a campaign
 * also gets what comes with the start of it. A landing page can use fewer.
 */
export function useMergeSources({
  campaign,
  inPage,
}: { campaign?: string | null; inPage?: boolean } = {}) {
  const { state, data } = useApi<MergeSource[]>(
    inPage
      ? '/merge-sources?for=page'
      : campaign
        ? `/merge-sources?campaign=${encodeURIComponent(campaign)}`
        : '/merge-sources',
  )
  const { valueOf } = useWords(emailWords)
  const { language } = useLanguage()
  const all = useMemo(
    () =>
      data?.flatMap((source) =>
        source.fields.map(({ id, title, titles, form }) => ({
          ...{ id, place: form?.name },
          title: titles[language] ?? title,
          group: source.titles[language] ?? source.title,
          // The fields that Vocator starts with have a name in every language.
          name: source.id === 'contact' ? id.slice('contact:'.length).replace(/\.value$/, '') : '',
        })),
      ),
    [data, language],
  )
  const translated = useTranslated(all)
  const fields = useMemo(
    () =>
      (translated ?? []).map(
        ({ id, title, group, place }): MergeField => ({
          label: id.endsWith('.value') ? valueOf(title) : title,
          ...{ id, group, ...(place && { place }) },
        }),
      ),
    [translated, valueOf],
  )
  return { isLoading: state === 'loading', fields }
}
