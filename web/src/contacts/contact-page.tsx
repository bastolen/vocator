import {
  ArrowsMergeIcon,
  ChartLineUpIcon,
  DotsThreeIcon,
  FlowArrowIcon,
  PaperPlaneTiltIcon,
  ProhibitIcon,
  TrashIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useState, type ComponentType } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';

import { api, ApiError, useApi, useUser, type ContactPartProps } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  ChoiceField,
  Content,
  DeleteDialog,
  Details,
  Empty,
  IconButton,
  Menu,
  Notice,
  Page,
  Section,
  Stack,
  TagField,
  Tabs,
  toast,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import { campaignWords } from '../campaigns/words.ts';
import { ShownValue } from '../fields/field-value.tsx';
import {
  fillGroups,
  standardFields,
  useGroupTitle,
  useStandardTitle,
  type StandardName,
} from '../fields/groups.ts';
import type { ContactField } from '../fields/use-fields.ts';
import { fieldWords } from '../fields/words.ts';
import { lastAddress } from '../list-address.ts';
import { PartFrame, usePluginParts } from '../plugin-parts.tsx';
import { ContactScores, LeaveOutOfScores, saveLeftOut } from '../scores/contact-scores.tsx';
import { scoreWords } from '../scores/words.ts';
import { ContactSegments } from '../segments/contact-segments.tsx';
import { sure } from '../sure.ts';
import { useWide } from '../use-phone.ts';
import { useQuickTask } from '../use-task.ts';
import { words } from '../words.ts';
import { AddToCampaign } from './add-to-campaign.tsx';
import { Tags } from './columns.tsx';
import { ContactForm } from './contact-form.tsx';
import { contactableWords } from './contactable-words.ts';
import { Contactable, StoppedNotice } from './contactable.tsx';
import { MergeWith } from './merge-with.tsx';
import { Planned } from './planned.tsx';
import { SendEmail } from './send-email.tsx';
import { sentWords } from './sent-words.ts';
import { ContactTimeline } from './timeline.tsx';
import {
  forPlugins,
  hasName,
  useAboutContacts,
  useNameOf,
  type AboutContacts,
  type OneContact,
} from './use-contacts.ts';
import { VocatorId } from './vocator-id.tsx';
import { contactWords } from './words.ts';

export function ContactPage({ canEmail }: { canEmail: boolean }) {
  const { id } = useParams();
  return <LoadedContact key={id} id={sure(id)} canEmail={canEmail} />;
}

function LoadedContact({ id, canEmail }: { id: string; canEmail: boolean }) {
  const text = useWords(contactWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const { error, ...contact } = useApi<OneContact>(`/contacts/${id}`);
  // It was merged into another one, and old links still have this id.
  if (contact.data && contact.data.id !== id) {
    return <Navigate replace to={`/contacts/${contact.data.id}`} />;
  }
  if (contact.data) {
    return <Person contact={contact.data} reload={contact.reload} canEmail={canEmail} />;
  }
  // An address that is not one of a contact is refused as wrong input.
  const isGone = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <Page title={isGone ? text.gone : own.contacts} back={lastAddress('/contacts')}>
      {isGone ? (
        <Empty
          dot="look"
          icon={UsersIcon}
          title={text.gone}
          action={
            <Button onClick={() => navigate(lastAddress('/contacts'))}>{text.toContacts}</Button>
          }
        >
          {text.goneText}
        </Empty>
      ) : (
        <Content {...contact} kind="text">
          {() => null}
        </Content>
      )}
    </Page>
  );
}

/** What one card gets. A card of a plugin gets the first two. */
interface CardProps extends ContactPartProps {
  contact: OneContact;
  about?: AboutContacts;
  change: (json: object) => Promise<void>;
}

/** The cards of Vocator next to the details. Those of plugins come after them, in the same way. */
const ownCards: { id: 'tags' | 'owner'; Part: ComponentType<CardProps> }[] = [
  { id: 'tags', Part: TagsCard },
  { id: 'owner', Part: OwnerCard },
];

/** The page of one contact: the timeline, the details, and what plugins add to it. */
function Person({
  contact,
  reload,
  canEmail,
}: {
  contact: OneContact;
  reload: () => void;
  canEmail: boolean;
}) {
  const text = useWords(contactWords);
  const sent = useWords(sentWords);
  const stops = useWords(contactableWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const quickly = useQuickTask();
  const { may } = useUser();
  const name = useNameOf()(contact);
  const campaign = useWords(campaignWords);
  const scores = useWords(scoreWords);
  const about = useAboutContacts();
  const cards = usePluginParts('contact.card');
  const tabs = usePluginParts('contact.tab');
  const actions = usePluginParts('contact.action');
  const [tab, setTab] = useState('overview');
  const [open, setOpen] = useState<string>();
  const close = () => setOpen(undefined);
  const isWide = useWide();
  const isolated = `\u2068${name}\u2069`;

  const change = (json: object) =>
    quickly(async () => {
      const { visible } = await api<{ visible: boolean }>(`/contacts/${contact.id}`, {
        ...{ method: 'PATCH', json },
      });
      if (visible) {
        reload();
        return about.reload();
      }
      toast({ title: text.handedOver(isolated) });
      void navigate(lastAddress('/contacts'));
    });

  const isAnonymous = !contact.email && !contact.externalId;
  const mayStart = !isAnonymous && may('campaigns.view') && may('campaigns.run');
  const mayMerge = isAnonymous && contact.mayEdit && contact.mayDelete;
  const hasScores = may('scores.view') && !isAnonymous;
  const mayLeaveOut = hasScores && contact.mayEdit;
  const letIn = () =>
    quickly(async () => {
      await saveLeftOut(contact, false);
      toast({ title: scores.letInTitle });
      reload();
    });
  const items = [
    ...(mayMerge
      ? [
          {
            ...{ label: text.mergeWith, icon: ArrowsMergeIcon },
            onSelect: () => setOpen('merge'),
          },
        ]
      : []),
    ...(mayStart
      ? [
          {
            ...{ label: campaign.addPerson, icon: FlowArrowIcon },
            onSelect: () => setOpen('campaign'),
          },
        ]
      : []),
    ...actions.map(({ id, title, code }) => ({
      ...{ label: title, icon: code?.icon as Icon | undefined, disabled: !code },
      onSelect: () => setOpen(id),
    })),
    ...(mayLeaveOut
      ? [
          contact.leftOutOfScoresAt
            ? { label: scores.letIn, icon: ChartLineUpIcon, onSelect: letIn }
            : {
                ...{ label: scores.leaveOut, icon: ProhibitIcon },
                onSelect: () => setOpen('scores'),
              },
        ]
      : []),
    ...((mayStart || mayMerge || mayLeaveOut || actions.length) && contact.mayDelete
      ? (['divider'] as const)
      : []),
    ...(contact.mayDelete
      ? [
          {
            ...{ label: text.deleteVisits, icon: TrashIcon },
            onSelect: () => setOpen('visits'),
          },
          {
            ...{ label: text.deleteContact, icon: TrashIcon, danger: true },
            onSelect: () => setOpen('delete'),
          },
        ]
      : []),
  ];
  const parts = { contact, reload };
  const forPlugin = { contact: forPlugins(contact, about.data?.fields), reload };
  const action = actions.find(({ id }) => id === open);
  const timeline = <ContactTimeline key="timeline" contact={contact} fields={about.data?.fields} />;
  const scoresPart = hasScores && (
    <ContactScores
      // Starts again when someone is left out of scores, or no longer.
      key={`scores ${contact.leftOutOfScoresAt}`}
      contact={contact}
      name={isolated}
      onChanged={reload}
    />
  );
  const overview = (
    <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
      {/* In one column the timeline comes last, because it can be long. The keyboard and a screen
          reader follow the same order. */}
      {isWide ? (
        <Stack gap="large">
          {scoresPart}
          {timeline}
        </Stack>
      ) : (
        scoresPart
      )}
      <Stack key="details" gap="large">
        <FieldTabs contact={contact} about={about.data} />
        <Planned {...{ contact, forPlugin }} name={isolated} onChanged={reload} />
        {ownCards.map(({ id, Part }) => (
          <Section key={id} title={text[id]}>
            <Part {...parts} about={about.data} change={change} />
          </Section>
        ))}
        {/* An anonymous contact gets no emails, and is never in a segment. */}
        {!isAnonymous && (
          <Section title={stops.emails}>
            <Contactable contact={contact} name={isolated} reload={reload} />
          </Section>
        )}
        {!isAnonymous && may('segments.view') && (
          <Section title={own.segments}>
            <ContactSegments contact={contact} onChanged={reload} />
          </Section>
        )}
        {cards.map((part) => (
          <Section key={part.id} title={part.title}>
            <PartFrame part={part} retryOn={contact}>
              {part.code && <part.code.Part {...forPlugin} />}
            </PartFrame>
          </Section>
        ))}
      </Stack>
      {!isWide && timeline}
    </div>
  );
  return (
    <Page
      title={name}
      intro={
        <>
          {hasName(contact) && contact.email && <bdi>{contact.email}</bdi>}
          <VocatorId id={contact.id} />
        </>
      }
      back={lastAddress('/contacts')}
      before={<Avatar name={name} size={64} />}
      actions={
        <>
          {!isAnonymous && may('emails.send') && (
            <Button kind="second" icon={PaperPlaneTiltIcon} onClick={() => setOpen('email')}>
              {sent.sendEmail}
            </Button>
          )}
          {contact.mayEdit && (
            <Button kind="second" onClick={() => setOpen('edit')}>
              {text.edit}
            </Button>
          )}
          {items.length > 0 && (
            <Menu
              align="end"
              items={items}
              trigger={(open) => (
                <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolated)} />
              )}
            />
          )}
        </>
      }
    >
      {isAnonymous && <Notice title={text.isAnonymous}>{text.isAnonymousText}</Notice>}
      <StoppedNotice contact={contact} />
      {tabs.length ? (
        <Tabs
          label={text.parts}
          value={tab}
          onChange={setTab}
          tabs={[{ id: 'overview', title: text.overview }, ...tabs]}
        >
          {tab === 'overview'
            ? overview
            : tabs.map(
                (part) =>
                  part.id === tab && (
                    <PartFrame key={part.id} part={part} retryOn={contact}>
                      {part.code && <part.code.Part {...forPlugin} />}
                    </PartFrame>
                  ),
              )}
        </Tabs>
      ) : (
        overview
      )}
      {open === 'edit' && (
        <ContactForm
          contact={contact}
          onClose={close}
          onSaved={() => {
            close();
            reload();
            toast({ title: own.saved });
          }}
        />
      )}
      {open === 'email' && (
        <SendEmail
          contact={contact}
          name={isolated}
          canEmail={canEmail}
          onClose={close}
          onSent={() => {
            close();
            reload();
          }}
        />
      )}
      {open === 'campaign' && (
        <AddToCampaign
          contact={contact.id}
          name={isolated}
          onClose={close}
          onAdded={() => {
            close();
            reload();
          }}
        />
      )}
      {open === 'merge' && <MergeWith contact={contact} name={isolated} onClose={close} />}
      {open === 'scores' && (
        <LeaveOutOfScores
          contact={contact}
          name={isolated}
          onClose={close}
          onDone={() => {
            close();
            reload();
          }}
        />
      )}
      {open === 'visits' && (
        <DeleteVisits
          contact={contact}
          name={isolated}
          onClose={close}
          onDeleted={() => {
            close();
            reload();
            toast({ title: text.visitsDeleted });
          }}
        />
      )}
      {open === 'delete' && (
        <DeleteContact
          contact={contact}
          name={isolated}
          onClose={close}
          onDeleted={() => {
            toast({ title: own.deleted(isolated) });
            void navigate(lastAddress('/contacts'));
          }}
        />
      )}
      {action?.code && (
        <PartFrame part={action} retryOn={contact}>
          <action.code.Dialog {...forPlugin} onClose={close} />
        </PartFrame>
      )}
    </Page>
  );
}

/** A custom field on the page. Someone sees that a sensitive one exists, but not what is in it. */
const customLine = (field: ContactField, contact: OneContact, about: AboutContacts) => ({
  name: field.title,
  value: <CustomValue field={field} contact={contact} about={about} />,
});

function CustomValue({
  field,
  contact,
  about,
}: {
  field: ContactField;
  contact: OneContact;
  about: AboutContacts;
}) {
  const text = useWords(fieldWords);
  const value = contact.fields[field.name];
  if (field.sensitive && !about.maySeeSensitive) {
    return (
      <span className="text-text-muted" title={text.hiddenHint}>
        {text.hidden}
      </span>
    );
  }
  if (value === undefined) {
    return <span className="text-text-muted">{text.notSet}</span>;
  }
  return <ShownValue field={field} value={value} />;
}

/** The fields in a tab for each group. With one group there is nothing to choose. */
function FieldTabs({ contact, about }: { contact: OneContact; about?: AboutContacts }) {
  const text = useWords(contactWords);
  const { date } = useLanguage();
  const standardTitle = useStandardTitle();
  const groupTitle = useGroupTitle();
  const [open, setOpen] = useState<string>();
  const facts = [
    {
      name: text.lastActivity,
      value: contact.activeAt
        ? date(contact.activeAt, { dateStyle: 'long', timeStyle: 'short' })
        : text.noActivity,
    },
    { name: text.contactSince, value: date(contact.createdAt, { dateStyle: 'long' }) },
    ...(contact.createdBy ? [{ name: text.addedBy, value: <bdi>{contact.createdBy}</bdi> }] : []),
  ];
  const standardLine = (name: StandardName) => {
    const { key } = standardFields[name];
    const value = contact[key];
    const dir = key === 'firstName' || key === 'lastName' ? undefined : 'ltr';
    return {
      name: standardTitle(name),
      value: value ? (
        <bdi dir={dir}>{value}</bdi>
      ) : (
        <span className="text-text-muted">{text.empty}</span>
      ),
    };
  };
  const groups = fillGroups(about?.groups ?? [], about?.fields ?? []).filter(
    ({ fields }) => fields.length,
  );
  const group = groups.find(({ id }) => id === open) ?? groups[0];
  const details = (
    <Details
      items={[
        ...(group?.fields ?? []).map(({ name, custom }) =>
          custom ? customLine(custom, contact, sure(about)) : standardLine(name),
        ),
        ...(group === groups[0] ? facts : []),
      ]}
    />
  );
  if (groups.length < 2) {
    return <Section title={group ? groupTitle(group) : text.details}>{details}</Section>;
  }
  return (
    <div className="overflow-hidden rounded-card shadow-[0_0_0_1px_var(--color-line)] forced-colors:border">
      <Tabs
        edge
        more
        label={text.details}
        value={sure(group).id}
        onChange={setOpen}
        tabs={groups.map((group) => ({ id: group.id, title: groupTitle(group) }))}
      >
        {/* The lines have their own room above and below. */}
        <div className="-my-2.5">{details}</div>
      </Tabs>
    </div>
  );
}

function TagsCard({ contact, about, change }: CardProps) {
  const text = useWords(contactWords);
  const { tags } = contact;
  // What someone just changed shows at once, and not only after the server has it.
  const [now, setNow] = useState({ from: tags, tags });
  const shown = now.from === tags ? now.tags : tags;
  if (!contact.mayEdit) {
    if (!tags.length) {
      return <p className="text-text-muted">{text.noTags}</p>;
    }
    return <Tags contact={contact} />;
  }
  return (
    <TagField
      hideLabel
      label={text.tags}
      hint={text.tagsHint}
      values={shown}
      suggestions={about?.tags}
      onChange={(next) => {
        setNow({ from: tags, tags: next });
        void change({
          addTags: next.filter((tag) => !shown.includes(tag)),
          removeTags: shown.filter((tag) => !next.includes(tag)),
        });
      }}
    />
  );
}

function OwnerCard({ contact, about, change }: CardProps) {
  const text = useWords(contactWords);
  const { ownerId, owner } = contact;
  if (!contact.mayEdit) {
    return <p className="text-text-muted">{owner ? <bdi>{owner}</bdi> : text.noOwner}</p>;
  }
  const owners = about?.owners ?? [];
  // Someone who can no longer sign in stays the owner until there is another one.
  const known = !ownerId || owners.some(({ id }) => id === ownerId);
  return (
    <ChoiceField
      hideLabel
      label={text.owner}
      hint={text.ownerHint}
      value={ownerId ?? ''}
      options={[
        { value: '', label: text.noOwner },
        ...[...(known ? [] : [{ id: ownerId, name: sure(owner) }]), ...owners].map(
          ({ id, name }) => ({
            ...{ value: id, label: name },
            before: <Avatar name={name} size={24} />,
          }),
        ),
      ]}
      onChange={(value) => value !== (ownerId ?? '') && void change({ ownerId: value || null })}
    />
  );
}

function DeleteVisits({
  contact,
  name,
  onClose,
  onDeleted,
}: {
  contact: OneContact;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useWords(contactWords);
  const own = useWords(words);
  const quickly = useQuickTask();
  const [busy, setBusy] = useState(false);
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.deleteVisitsQuestion(name)}
      deleteLabel={text.deleteVisits}
      keepLabel={own.cancel}
      onDelete={async () => {
        setBusy(true);
        await quickly(async () => {
          await api(`/contacts/${contact.id}/visits`, { method: 'DELETE' });
          onDeleted();
        });
        setBusy(false);
      }}
    >
      {text.deleteVisitsText}
    </DeleteDialog>
  );
}

function DeleteContact({
  contact,
  name,
  onClose,
  onDeleted,
}: {
  contact: OneContact;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useWords(contactWords);
  const own = useWords(words);
  const stops = useWords(contactableWords);
  const quickly = useQuickTask();
  const [busy, setBusy] = useState(false);
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(name)}
      deleteLabel={text.deleteContact}
      keepLabel={own.cancel}
      onDelete={async () => {
        setBusy(true);
        await quickly(async () => {
          await api(`/contacts/${contact.id}`, { method: 'DELETE' });
          onDeleted();
        });
        setBusy(false);
      }}
    >
      {text.deleteText}
      {(contact.unsubscribedAt || contact.blockedAt) && <p className="mt-3">{stops.deleteText}</p>}
    </DeleteDialog>
  );
}
