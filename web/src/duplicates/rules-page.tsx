import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Empty,
  IconButton,
  Label,
  List,
  ListItem,
  Menu,
  Notice,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { fieldWords } from '../fields/words.ts';
import { SettingsPage } from '../settings/settings-pages.tsx';
import { useQuickTask, useTask } from '../use-task.ts';
import { WaitsFor } from '../waits-for.tsx';
import { words } from '../words.ts';
import { RuleForm } from './rule-form.tsx';
import { useComparable, useRules, type DuplicateRule } from './use-duplicates.ts';
import { duplicateWords } from './words.ts';

/** The rules that find duplicates, in the order in which Vocator tries them. */
export function DuplicateRulesPage() {
  const text = useWords(duplicateWords);
  const { may } = useUser();
  const { number } = useLanguage();
  const answer = useRules();
  const { reload } = answer;
  const rules = answer.data?.rules ?? [];
  const fields = useComparable(answer.data?.fields);
  const [open, setOpen] = useState<{ kind: 'edit' | 'delete'; id: string } | 'new'>();
  const quickly = useQuickTask();
  const close = () => setOpen(undefined);
  const mayEdit = may('duplicates.edit');
  // Isolated, so a title in another direction does not turn the sentence around it.
  const nameOf = (rule: DuplicateRule) =>
    rule.fields
      .map(
        ({ name }) => `\u2068${fields.find((field) => field.name === name)?.title ?? name}\u2069`,
      )
      .join(' + ');

  const isBusy = rules.some(({ checked, works }) => !checked && works);
  useEffect(() => {
    if (!isBusy) {
      return;
    }
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [isBusy, reload]);

  const move = (rule: DuplicateRule, step: -1 | 1) =>
    quickly(async () => {
      const ids = rules.map(({ id }) => id);
      const place = ids.indexOf(rule.id) + step;
      ids.splice(place, 0, ...ids.splice(place - step, 1));
      await api('/duplicates/rules/order', { method: 'PUT', json: { ids } });
      reload();
      toast({ title: text.moved(nameOf(rule), number(place + 1)) });
    });

  const add = mayEdit && (
    <Button icon={PlusIcon} onClick={() => setOpen('new')}>
      {text.newRule}
    </Button>
  );
  const chosen = typeof open === 'object' ? open : undefined;
  const rule = rules.find(({ id }) => id === chosen?.id);
  return (
    <SettingsPage of="contacts" intro={text.intro} actions={rules.length > 0 && add}>
      <Content {...answer}>
        {({ rules, checking }) =>
          rules.length ? (
            <Stack>
              {isBusy && !checking && (
                <Notice>
                  <WaitsFor command="duplicate:find" />
                </Notice>
              )}
              <p className="text-text-muted">{text.order}</p>
              <List>
                {rules.map((rule, index) => (
                  <RuleLine
                    key={rule.id}
                    rule={rule}
                    name={nameOf(rule)}
                    isChecking={checking}
                    isFirst={!index}
                    isLast={index === rules.length - 1}
                    onMove={(step) => void move(rule, step)}
                    onOpen={(kind) => setOpen({ kind, id: rule.id })}
                  />
                ))}
              </List>
            </Stack>
          ) : (
            <Empty icon={CopyIcon} title={text.none} action={add}>
              {text.noneText}
            </Empty>
          )
        }
      </Content>
      {(open === 'new' || (chosen?.kind === 'edit' && rule)) && (
        <RuleForm
          rule={rule}
          fields={fields}
          onClose={close}
          onSaved={() => {
            close();
            reload();
          }}
        />
      )}
      {chosen?.kind === 'delete' && rule && (
        <DeleteRule rule={rule} name={nameOf(rule)} onClose={close} reload={reload} />
      )}
    </SettingsPage>
  );
}

/** One rule in the list, with what it does and its menu. */
function RuleLine({
  rule,
  name,
  isChecking,
  isFirst,
  isLast,
  onMove,
  onOpen,
}: {
  rule: DuplicateRule;
  name: string;
  /** Whether the command runs that compares the contacts with it. */
  isChecking: boolean;
  isFirst: boolean;
  isLast: boolean;
  onMove: (step: -1 | 1) => void;
  onOpen: (kind: 'edit' | 'delete') => void;
}) {
  const text = useWords(duplicateWords);
  const order = useWords(fieldWords);
  const own = useWords(words);
  const { may } = useUser();
  const items = [
    ...(may('duplicates.edit')
      ? [
          { label: text.edit, icon: PencilSimpleIcon, onSelect: () => onOpen('edit') },
          {
            ...{ label: order.moveUp, icon: ArrowUpIcon, disabled: isFirst },
            onSelect: () => onMove(-1),
          },
          {
            ...{ label: order.moveDown, icon: ArrowDownIcon, disabled: isLast },
            onSelect: () => onMove(1),
          },
        ]
      : []),
    ...(may('duplicates.delete')
      ? [
          {
            ...{ label: text.delete, icon: TrashIcon, danger: true },
            onSelect: () => onOpen('delete'),
          },
        ]
      : []),
  ];
  const isFuzzy = rule.fields.some(({ match }) => match !== 'exact');
  return (
    <ListItem
      title={name}
      detail={
        <>
          {isFuzzy ? text.fuzzy : text.exact} ·{' '}
          {rule.action === 'update' ? text.updates : text.shows}
          {!rule.works && <span className="block">{text.brokenText}</span>}
        </>
      }
      after={
        <span className="flex items-center gap-2">
          {!rule.works ? (
            <Label>{text.broken}</Label>
          ) : (
            !rule.checked && <Label>{isChecking ? text.checking : own.waiting}</Label>
          )}
          {items.length > 0 && (
            <Menu
              align="end"
              items={items}
              trigger={(open) => (
                <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />
              )}
            />
          )}
        </span>
      }
    />
  );
}

function DeleteRule({
  rule,
  name,
  onClose,
  reload,
}: {
  rule: DuplicateRule;
  name: string;
  onClose: () => void;
  reload: () => void;
}) {
  const text = useWords(duplicateWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.deleteTitle(name)}
      deleteLabel={text.delete}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (!(await run(() => api(`/duplicates/rules/${rule.id}`, { method: 'DELETE' })))) {
          return;
        }
        onClose();
        reload();
        toast({ title: text.deleted(name) });
      }}
    >
      {problem ?? text.deleteText}
    </DeleteDialog>
  );
}
