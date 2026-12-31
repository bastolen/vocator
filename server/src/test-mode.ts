import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';

import type { Settings } from './settings.ts';
import { mostTestAddresses, readTestAddress } from './test-addresses.ts';

const OnOff = z.enum(['on', 'off'], 'has to be on or off');

/** Email addresses and domains with a comma or a new line between them. */
export const TestAddresses = z.string().transform((text, context) => {
  const list = new Set<string>();
  for (const typed of text.split(/[\n,]/).filter((typed) => typed.trim())) {
    const row = readTestAddress(typed);
    if (row) {
      list.add(row);
    } else {
      context.addIssue({
        code: 'custom',
        message: 'has to be email addresses or domains, such as ada@example.com or *.example.com',
      });
    }
  }
  if (list.size > mostTestAddresses) {
    context.addIssue({ code: 'custom', message: `can have at most ${mostTestAddresses} rows` });
  }
  return [...list];
});

export interface TestState {
  isOn: boolean;
  /** Who can get email. Without any, nobody can. */
  addresses: string[];
  /** Whether campaigns and plugins still send data to other systems. */
  sendsData: boolean;
}

/** With test mode, only addresses that an administrator allows get email. */
export function openTestMode(settings: Settings) {
  const group = settings({
    name: 'test-mode',
    settings: {
      on: { env: 'TEST_MODE', rule: OnOff },
      addresses: { env: 'TEST_MODE_ADDRESSES', rule: TestAddresses, without: '' },
      data: { env: 'TEST_MODE_SEND_DATA', rule: OnOff, without: 'off' },
    },
  });
  async function current(): Promise<TestState> {
    const { values, broken } = group.env ? { values: group.env } : await group.saved();
    // Rather no email at all than one to a real person.
    if (broken) {
      return { isOn: true, addresses: [], sendsData: false };
    }
    const { on = 'off', addresses = [], data = 'off' } = values ?? {};
    return { isOn: on === 'on', addresses, sendsData: data === 'on' };
  }
  return {
    ...{ ...group, current },
    /** The list that counts now, or nothing when everyone can get email. */
    async list() {
      const { isOn, addresses } = await current();
      return isOn ? addresses : undefined;
    },
  };
}
export type TestMode = ReturnType<typeof openTestMode>;

/** The same as `isTestAddress`, for an email address in the database. */
export function isTestAddressIn(email: RawBuilder<unknown>, list: string[]) {
  const domain = sql`split_part(lower(${email}), '@', -1)`;
  const below = list.filter((row) => row.startsWith('*.')).map((row) => row.slice(1));
  const exact = list.filter((row) => !row.startsWith('*.'));
  return sql<boolean>`(
    lower(${email}) = any(${exact}::text[]) or ${domain} = any(${exact}::text[])
    or exists (
      select from unnest(${below}::text[]) as below (suffix)
      where right(${domain}, length(suffix)) = suffix and length(${domain}) > length(suffix)
    )
  )`;
}
