import { parseArgs } from 'node:util';

import { Email } from './auth.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import { createMail, openMailSettings } from './mail.ts';
import { resetSteps } from './second-step.ts';
import { createVault } from './secrets.ts';
import { createNotify } from './security-emails.ts';
import { createSettings } from './settings.ts';
import { openDatabase } from './start.ts';
import { openTestMode } from './test-mode.ts';

const help = `${describe('user:two-step:reset')}
They are signed out everywhere, and sign in with only their password after this. An administrator
then sets up a new second step first.

Options:
  --email <address>  Email address of this person
  -h, --help         Show this text

Example:
  user:two-step:reset --email you@example.com`;

/** The command `user:two-step:reset`. */
export async function resetTwoStep(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { email: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) {
    return console.log(help);
  }
  if (!values.email) {
    throw new Error('Add --email. See user:two-step:reset --help.');
  }
  const { data: email } = Email.safeParse(values.email);
  if (!email) {
    throw new Error(`"${values.email}" does not work for --email.`);
  }
  const db = await openDatabase();
  try {
    const user = await db
      .selectFrom('users')
      .select(['id', 'name', 'email'])
      .where('email', '=', email)
      .executeTakeFirst();
    if (!user) {
      throw new Error(`Nobody uses Vocator with the address ${email}.`);
    }
    const settings = createSettings(db, createVault(config.secret), config.env);
    const mail = createMail(openMailSettings(settings, db), openTestMode(settings));
    await resetSteps(db, user);
    await createNotify({ publicUrl: config.publicUrl, mail })({ to: user }, { kind: 'reset' });
    console.log(`${user.name} can sign in with only a password now, at ${config.publicUrl}`);
  } finally {
    await db.destroy();
  }
}
