import { useDeferredValue, useState } from 'react';

import { ChoiceField } from '@vocator/ui-kit';

import { useNameOf, useSearch } from './use-contacts.ts';

/** Finds one contact by what someone types. The server searches, because there can be very many. */
export function ContactChoice({
  value,
  onChange,
  ...frame
}: {
  label: string;
  hint?: string;
  placeholder?: string;
  value?: { id: string; name: string };
  onChange: (contact: { id: string; name: string }) => void;
}) {
  const nameOf = useNameOf();
  const [query, setQuery] = useState('');
  const { data } = useSearch({
    ...{ query: useDeferredValue(query), sort: 'activity', down: true, page: 1, anonymous: false },
  });
  const options = (data?.contacts ?? []).map((contact) => {
    const label = nameOf(contact);
    return {
      value: contact.id,
      label,
      detail: contact.email === label ? undefined : (contact.email ?? undefined),
    };
  });
  return (
    <ChoiceField
      {...frame}
      options={options}
      value={value?.id ?? ''}
      chosen={value && { value: value.id, label: value.name }}
      onSearch={setQuery}
      onChange={(id) => {
        const option = options.find(({ value }) => value === id);
        if (option) {
          onChange({ id, name: option.label });
        }
      }}
    />
  );
}
