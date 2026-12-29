import type { ApiError } from '@vocator/plugin-kit/screen';
import { useUser } from '@vocator/plugin-kit/screen';
import {
  Checkbox,
  DateField,
  Field,
  Notice,
  NumberField,
  Radios,
  Section,
  Switch,
  RowsField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { PermissionParts, type Group } from '../settings/roles-page.tsx';
import { words } from '../words.ts';
import { managesUsers, useAppWords, type Access, type App, type AppRole } from './apps.ts';
import { appWords } from './words.ts';

/** What someone fills in. A number is a text while they type it. */
export interface Draft {
  name: string;
  access: Access;
  /** Only for an app that works for users, as is what is after it. */
  hasSecret: boolean;
  returnAddresses: string[];
  permissions: string[];
  /** The IDs of the roles that it can give. */
  roles: string[];
  perMinute: string;
  /** Empty when it has none. */
  lastDay: string;
  /** Whether it only works from some addresses. */
  limited: boolean;
  addresses: string[];
}

export const emptyDraft: Draft = {
  ...{ access: 'key', hasSecret: true, returnAddresses: [] },
  ...{ name: '', permissions: [], roles: [], perMinute: '6000', lastDay: '' },
  ...{ limited: false, addresses: [] },
};

export const toDraft = (app: App): Draft => ({
  ...{ name: app.name, permissions: app.permissions, perMinute: String(app.perMinute) },
  ...{
    access: app.access,
    hasSecret: app.hasSecret,
    returnAddresses: app.returnAddresses,
  },
  roles: app.roles.map(({ id }) => id),
  ...{ lastDay: app.lastDay ?? '', limited: Boolean(app.addresses?.length) },
  addresses: app.addresses ?? [],
});

/** Without the empty rows. */
const filled = (rows: string[]) => rows.map((row) => row.trim()).filter(Boolean);

/** Only an administrator sends addresses, because nobody else sees them. */
export const toJson = (draft: Draft, isAdmin: boolean) => ({
  ...{ name: draft.name, permissions: draft.permissions, perMinute: Number(draft.perMinute) },
  roles: managesUsers(draft.permissions) ? draft.roles : [],
  lastDay: draft.lastDay || null,
  returnAddresses: draft.access === 'user' ? filled(draft.returnAddresses) : [],
  ...(isAdmin && { addresses: draft.limited ? filled(draft.addresses) : [] }),
});

export const isSameDraft = (one: Draft, other: Draft) =>
  JSON.stringify(sorted(one)) === JSON.stringify(sorted(other));

const sorted = ({ permissions, roles, ...draft }: Draft) => ({
  ...{ ...draft, permissions: permissions.toSorted(), roles: roles.toSorted() },
  ...{ addresses: filled(draft.addresses), returnAddresses: filled(draft.returnAddresses) },
});

/** What nobody can change later. */
export const toNewJson = (draft: Draft, isAdmin: boolean) => ({
  ...{ ...toJson(draft, isAdmin), access: draft.access },
  hasSecret: draft.access !== 'user' || draft.hasSecret,
});

const missesReturn = ({ access, returnAddresses }: Draft) =>
  access === 'user' && !filled(returnAddresses).length;
const missesAddress = (draft: Draft) => draft.limited && !filled(draft.addresses).length;

/** A switch that is on without an address would let the app work from everywhere. */
export const misses = (draft: Draft) => missesAddress(draft) || missesReturn(draft);

/**
 * The fields of an app: its name, what it may do and its limits. Used for a new one and in the
 * settings.
 */
export function AppFields({
  draft,
  groups,
  roles,
  today,
  isNew,
  tried,
  error,
  problem,
  onChange,
}: {
  draft: Draft;
  groups: Group[];
  roles: AppRole[];
  today: string;
  isNew?: boolean;
  /** Someone tried to save, so what is missing shows. */
  tried: boolean;
  error?: ApiError;
  /** The words of the error. */
  problem?: string;
  onChange: (draft: Draft) => void;
}) {
  const text = useAppWords(draft.access);
  const common = useWords(words);
  const { admin } = useUser();
  const { locale } = useLanguage();
  const list = new Intl.ListFormat(locale, { type: 'unit' });
  const chosen = roles.filter(({ id }) => draft.roles.includes(id));
  const set = (change: Partial<Draft>) => onChange({ ...draft, ...change });
  /** The error goes to the field that it is about. */
  const of = (...codes: string[]) => (codes.includes(error?.code ?? '') ? problem : undefined);
  return (
    <div className="flex max-w-[760px] flex-col gap-8">
      <Field
        label={text.name}
        hint={text.nameHint}
        height={44}
        autoFocus={isNew}
        autoComplete="off"
        maxLength={100}
        required
        value={draft.name}
        error={of('app-name-taken')}
        onChange={(event) => set({ name: event.target.value })}
      />
      {isNew && <Way {...{ draft, set }} />}
      {draft.access === 'user' && (
        <RowsField
          required
          label={text.returnAddresses}
          hint={text.returnAddressesHint}
          rowLabel={text.returnAddress}
          addLabel={text.addReturnAddress}
          rows={draft.returnAddresses}
          error={
            of('app-return', 'app-return-missing') ??
            (tried && missesReturn(draft) ? common.errors['app-return-missing'] : undefined)
          }
          onChange={(returnAddresses) => set({ returnAddresses })}
        />
      )}
      {isNew && draft.access === 'user' && (
        <Checkbox
          label={text.keepsSecret}
          hint={text.keepsSecretHint}
          checked={draft.hasSecret}
          onChange={({ target }) => set({ hasSecret: target.checked })}
        />
      )}
      <Section
        title={text.permissions}
        intro={draft.access === 'user' ? text.permissionsForUser : text.permissionsText}
      >
        <PermissionParts
          groups={groups}
          permissions={Object.fromEntries(draft.permissions.map((key) => [key, 'all' as const]))}
          lockedText={text.notYours}
          more={
            managesUsers(draft.permissions)
              ? {
                  users: {
                    summary: text.rolesShort(list.format(chosen.map(({ name }) => name))),
                    content: (
                      <RoleChoice
                        {...{ roles, chosen: draft.roles }}
                        onChange={(roles) => set({ roles })}
                      />
                    ),
                  },
                }
              : undefined
          }
          onChange={(key, reach) =>
            set({
              permissions: reach
                ? [...draft.permissions, key]
                : draft.permissions.filter((one) => one !== key),
            })
          }
        />
      </Section>
      <Section title={text.limits}>
        <div className="flex flex-col gap-5">
          <div className="max-w-[320px]">
            <DateField
              anyYear
              canClear
              label={text.lastDay}
              hint={text.lastDayHint}
              value={draft.lastDay}
              min={today}
              today={today}
              error={of('day-past')}
              onChange={(lastDay) => set({ lastDay })}
            />
          </div>
          <NumberField
            label={text.perMinute}
            hint={text.perMinuteHint}
            unit={text.perMinuteUnit}
            min={1}
            max={1_000_000}
            step={1}
            required
            value={draft.perMinute}
            onChange={(event) => set({ perMinute: event.target.value })}
          />
          {admin && (
            <Switch
              label={text.onlyFrom}
              hint={text.onlyFromHint}
              on={draft.limited}
              onChange={(limited) => set({ limited })}
            />
          )}
          {admin && draft.limited && (
            <RowsField
              required
              label={text.addresses}
              hint={text.addressesHint}
              rowLabel={text.ipRow}
              addLabel={text.addIpRow}
              rows={draft.addresses}
              error={
                of('bad-address', 'range-start') ??
                (tried && missesAddress(draft) ? text.noAddress : undefined)
              }
              onChange={(addresses) => set({ addresses })}
            />
          )}
        </div>
      </Section>
    </div>
  );
}

/** A key or OAuth. Nobody can change it later. */
function Way({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) {
  const text = useWords(appWords);
  return (
    <Section title={text.connection} intro={text.connectionText}>
      <div className="flex flex-col gap-5">
        <Radios
          label={text.way}
          value={draft.access === 'key' ? 'key' : 'oauth'}
          onChange={(way) => set({ access: way === 'key' ? 'key' : 'user' })}
          options={[
            { value: 'key', label: text.wayKey, detail: text.wayKeyDetail },
            { value: 'oauth', label: text.wayOauth, detail: text.wayOauthDetail },
          ]}
        />
        {draft.access !== 'key' && (
          <Radios
            label={text.worksFor}
            value={draft.access}
            onChange={(access) => set({ access })}
            options={[
              { value: 'user', label: text.forUser, detail: text.forUserDetail },
              { value: 'system', label: text.forSystem, detail: text.forSystemDetail },
            ]}
          />
        )}
      </div>
    </Section>
  );
}

/** Which roles an app can give, for one that may change or delete users. */
function RoleChoice({
  roles,
  chosen,
  onChange,
}: {
  roles: AppRole[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const text = useWords(appWords);
  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-4">
      <div>
        <h4 className="font-semibold">{text.roles}</h4>
        <p className="text-text-muted">{text.rolesText}</p>
      </div>
      <div role="group" aria-label={text.roles} className="flex flex-col gap-1">
        {roles.map(({ id, name, description, mayGive }) => (
          <Checkbox
            key={id}
            label={name}
            hint={[description, !mayGive && text.roleTooHigh].filter(Boolean).join(' ')}
            disabled={!mayGive}
            checked={chosen.includes(id)}
            onChange={({ target }) =>
              onChange(target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))
            }
          />
        ))}
      </div>
      {!chosen.length && (
        <Notice tone="info" title={roles.length ? text.noRoles : text.noRolesYet} />
      )}
    </div>
  );
}

/** The errors that a field shows itself. */
export const fieldErrors = [
  ...['app-name-taken', 'day-past', 'bad-address', 'range-start'],
  ...['app-return', 'app-return-missing'],
];
