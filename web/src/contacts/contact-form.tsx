import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { api, type Contact } from '@vocator/plugin-kit/screen';
import {
  Button,
  Columns,
  Content,
  Field,
  FormErrors,
  goTo,
  Notice,
  Tabs,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { FieldValue } from '../../../server/src/field-types.ts';
import { ValueField } from '../fields/field-value.tsx';
import {
  fillGroups,
  standardFields,
  useGroupTitle,
  useStandardTitle,
  type ShownField,
  type StandardName,
} from '../fields/groups.ts';
import { fieldWords } from '../fields/words.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { hasName, useAboutContacts, useNameOf } from './use-contacts.ts';
import { contactWords } from './words.ts';

const names = ['firstName', 'lastName', 'email', 'phone', 'externalId'] as const;
type Values = Record<(typeof names)[number], string>;

/** The contacts that may be the same person as the one in the form. */
interface Similar {
  /** The unique fields with a value that another contact has too. */
  used: string[];
  /** Only those that this person may see. */
  contacts: Contact[];
  total: number;
}

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** The main fields and the custom ones, for a new contact or for one that is there. */
export function ContactForm({
  contact,
  asPage,
  back,
  given,
  onClose,
  onSaved,
}: {
  contact?: Contact;
  /** What a new contact starts with. */
  given?: Partial<Values>;
  /** Instead of a dialog. */
  asPage?: boolean;
  back?: string;
  onClose: () => void;
  onSaved: (id: string, values: Values) => void;
}) {
  const text = useWords(contactWords);
  const standardTitle = useStandardTitle();
  const groupTitle = useGroupTitle();
  const own = useWords(words);
  const fields = useWords(fieldWords);
  const [values, setValues] = useState(
    () =>
      ({
        ...Object.fromEntries(names.map((name) => [name, contact?.[name] ?? ''])),
        ...given,
      }) as Values,
  );
  const loading = useAboutContacts();
  const about = loading.data;
  const custom = about?.fields.filter(({ sensitive }) => !sensitive || about.maySeeSensitive) ?? [];
  const [filled, setFilled] = useState<Record<string, FieldValue | null>>({});
  const [wrong, setWrong] = useState<{ round: number; errors: Record<string, string> }>();
  /** Who may be the same person, for the values that someone tried to save. */
  const [similar, setSimilar] = useState<Similar & { values: string }>();
  const { busy, run, error, problem, clear } = useTask();
  const different = names.filter((name) => values[name] !== (contact?.[name] ?? ''));
  const valueOf = (name: string) =>
    name in filled ? sure(filled[name]) : (contact?.fields[name] ?? null);
  const changed = Object.keys(filled).filter(
    (name) => JSON.stringify(filled[name]) !== JSON.stringify(contact?.fields[name] ?? null),
  );
  // Only what is different, so it does not undo what a colleague changed in the meantime.
  const json = {
    ...Object.fromEntries(different.map((name) => [name, values[name]])),
    ...(changed.length && {
      fields: Object.fromEntries(changed.map((name) => [name, filled[name]])),
    }),
  };
  const isWarned = similar?.values === JSON.stringify(json);
  const typed = useKeepTyped(
    different.some(
      (name) => values[name] !== given?.[name] && (values[name].trim() || contact?.[name]),
    ) || changed.length > 0,
  );
  const close = () => typed.close(onClose);

  /** It can stay that way, but nobody becomes anonymous. */
  const isAnonymous = contact && !contact.email && !contact.externalId;

  /** What is wrong with what someone filled in, by the name of the field. */
  function check() {
    const errors: Record<string, string> = {};
    if (values.email.trim() && !isEmail(values.email)) {
      errors.email = text.badEmail;
    } else if (!isAnonymous && !values.email.trim() && !values.externalId.trim()) {
      errors.email = text.needed;
    }
    if (values.phone.trim() && !/\d/.test(values.phone)) {
      errors.phone = text.badPhone;
    }
    for (const { name, required } of custom) {
      const empty = valueOf(name) === null || valueOf(name) === '';
      // A contact from before the field was required can stay as it is.
      if (required && empty && (!contact || changed.includes(name))) {
        errors[`field:${name}`] = fields.isRequired;
      }
    }
    return errors;
  }

  async function save() {
    clear();
    const errors = check();
    if (Object.keys(errors).length) {
      return setWrong((before) => ({ round: (before?.round ?? 0) + 1, errors }));
    }
    setWrong(undefined);
    let id = contact?.id;
    let mustAsk = false;
    const work = async () => {
      // They get the warning once, and can then save it anyway.
      if (Object.keys(json).length && !isWarned) {
        const answer = await api<Similar>('/contacts/similar', { json: { id, ...json } });
        mustAsk = answer.total > 0 || answer.used.length > 0;
        if (mustAsk) {
          return setSimilar({ ...answer, values: JSON.stringify(json) });
        }
      }
      if (id) {
        await api(`/contacts/${id}`, { method: 'PATCH', json });
      } else {
        id = (await api<{ id: string }>('/contacts', { json })).id;
      }
    };
    if (!(await run(work)) || mustAsk) {
      return;
    }
    typed.saved();
    onSaved(sure(id), values);
  }

  const taken = { 'contact-email-taken': 'email', 'external-id-taken': 'externalId' }[
    error?.code ?? ''
  ];
  const field = (name: keyof Values, label: string) => ({
    ...{ name, label, value: values[name], height: 44 as const, autoComplete: 'off' },
    error: wrong?.errors[name] ?? (taken === name ? problem : undefined),
    onChange: (event: { target: { value: string } }) =>
      setValues((before) => ({ ...before, [name]: event.target.value })),
  });
  const groups = fillGroups(about?.groups ?? [], custom).filter(({ fields }) => fields.length);
  const [open, setOpen] = useState<string>();
  const group = groups.find(({ id }) => id === open) ?? groups[0];
  const errorName = ({ name, custom }: ShownField) =>
    custom ? `field:${name}` : standardFields[name].key;
  const groupOf = (error: string) =>
    groups.find(({ fields }) => fields.some((field) => errorName(field) === error))?.id;
  const errors = Object.entries(wrong?.errors ?? {}).map(([field, text]) => ({ field, text }));
  if (problem) {
    errors.push({ field: taken ?? 'email', text: problem });
  }
  const first = groups.find(({ id }) => errors.some(({ field }) => groupOf(field) === id))?.id;
  const groupToOpen = useNewest(first);
  // After every attempt to save, and not while someone goes through the tabs.
  useEffect(() => {
    if (groupToOpen.current) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Only an attempt to save opens it, and after that someone can choose another tab.
      setOpen(groupToOpen.current);
    }
  }, [wrong, problem, groupToOpen]);

  const standard = (name: StandardName) => {
    const { key } = standardFields[name];
    const label = standardTitle(name);
    if (key === 'firstName' || key === 'lastName') {
      return (
        <Field key={key} {...field(key, label)} maxLength={200} autoFocus={key === 'firstName'} />
      );
    }
    if (key === 'phone') {
      return <Field key={key} {...field(key, label)} type="tel" maxLength={50} />;
    }
    return key === 'email' ? (
      <Field
        key={key}
        {...field(key, label)}
        dir="ltr"
        inputMode="email"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={254}
      />
    ) : (
      <Field
        key={key}
        {...field(key, label)}
        hint={text.externalIdHint}
        dir="ltr"
        maxLength={200}
      />
    );
  };
  const inGroup = (fields: ShownField[]) =>
    fields.map(({ name, custom }, index) => {
      if (custom) {
        return (
          <ValueField
            key={custom.id}
            field={custom}
            value={valueOf(name)}
            error={wrong?.errors[`field:${name}`]}
            onChange={(value) => setFilled((before) => ({ ...before, [name]: value }))}
          />
        );
      }
      const isNext = (place: number, other: string) => fields[place]?.name === other;
      // Next to each other, as long as nobody put them apart.
      if (name === 'last_name' && isNext(index - 1, 'first_name')) {
        return null;
      }
      if (name === 'first_name' && isNext(index + 1, 'last_name')) {
        return (
          <Columns key={name} min={200} className="gap-5!">
            {standard('first_name')}
            {standard('last_name')}
          </Columns>
        );
      }
      return standard(name as StandardName);
    });
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      question={typed.question}
      onClose={close}
      onSubmit={save}
      title={contact ? text.editContact : text.newContact}
      intro={text.needed}
      actions={
        <>
          <Button type="button" kind="second" onClick={close}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{isWarned ? text.saveAnyway : contact ? own.save : text.add}</Button>
        </>
      }
    >
      <FormErrors
        key={`${wrong?.round} ${problem}`}
        errors={errors}
        onGo={(field) => {
          flushSync(() => setOpen(groupOf(field)));
          goTo(field);
        }}
      />
      <Content {...loading} kind="form">
        {() =>
          groups.length > 1 ? (
            <Tabs
              more
              label={text.details}
              value={sure(group).id}
              onChange={setOpen}
              tabs={groups.map(({ id, ...group }) => ({
                ...{ id, title: groupTitle(group) },
                errors: errors.filter(({ field }) => groupOf(field) === id).length,
              }))}
            >
              <div className="flex flex-col gap-5">{inGroup(sure(group).fields)}</div>
            </Tabs>
          ) : (
            <div className="flex flex-col gap-5">{inGroup(group?.fields ?? [])}</div>
          )
        }
      </Content>
      <div role="alert" ref={(box) => void (isWarned && box?.scrollIntoView({ block: 'center' }))}>
        {isWarned && (
          <SimilarNotice
            similar={sure(similar)}
            unique={custom
              .filter(({ name }) => sure(similar).used.includes(name))
              .map(({ title }) => title)}
          />
        )}
      </div>
    </FormScreen>
  );
}

function SimilarNotice({ similar, unique }: { similar: Similar; unique: string[] }) {
  const text = useWords(contactWords);
  const { locale, number } = useLanguage();
  const nameOf = useNameOf();
  const { contacts, total } = similar;
  const hidden = total - contacts.length;
  return (
    <Notice stacked tone="wait" title={total ? text.similarTitle : text.usedTitle}>
      {unique.length > 0 && <p>{text.usedText(new Intl.ListFormat(locale).format(unique))}</p>}
      {total > 0 && (
        <ul className="my-1.5 flex flex-col gap-1">
          {contacts.map((contact) => (
            <li key={contact.id} className="wrap-anywhere">
              {/* In a new tab, so what someone typed stays. */}
              <TextLink to={`/contacts/${contact.id}`} target="_blank">
                <bdi>{nameOf(contact)}</bdi>
                <span className="sr-only"> {text.newTab}</span>
              </TextLink>
              {contact.email && hasName(contact) && (
                <>
                  {' '}
                  <bdi>{contact.email}</bdi>
                </>
              )}
            </li>
          ))}
          {hidden > 0 && <li>{text.similarHidden(hidden, number(hidden))}</li>}
        </ul>
      )}
      {total > 0 && <p>{text.similarText}</p>}
    </Notice>
  );
}
