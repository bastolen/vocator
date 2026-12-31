import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';

import type { z } from 'zod';

import { emails } from '@vocator/emails';

import { record } from './activity.ts';
import { createAuth, Email, Name, Password } from './auth.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import { createMail, openMailSettings, type Mail } from './mail.ts';
import { createVault } from './secrets.ts';
import { createSettings } from './settings.ts';
import { openDatabase } from './start.ts';
import { openTestMode } from './test-mode.ts';
import { makeAdmin } from './users.ts';

const help = `${describe('admin:create')}
It asks for everything that you do not give as an option.

Options:
  --email <address>  Email address of the administrator. For someone who already uses Vocator,
                     this changes their role and password.
  --name <name>      Name of the administrator, only for someone new
  -p, --password     Ask for the password. It cannot be an option itself, because your terminal
                     remembers what you type there.
  --link             Do not ask for a password, but make a link to choose one. It is also sent by
                     email when Vocator can do that.
  -h, --help         Show this text

Examples:
  admin:create
  admin:create --email you@example.com --name "Your Name" -p
  admin:create --email you@example.com --name "Your Name" --link`;

/** The command `admin:create`. */
export async function createAdmin(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      password: { type: 'boolean', short: 'p' },
      link: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    return console.log(help);
  }
  if (values.password && values.link) {
    throw new Error('Choose one: --password or --link.');
  }
  // Before the first question, so nobody answers them for nothing.
  if (!values.link && !process.stdin.isTTY) {
    throw new Error(
      'There is no terminal to type a password in. Add --link to get a link instead.',
    );
  }

  const email = await find('email', values.email, 'Email address: ', Email);
  const db = await openDatabase();
  try {
    const known = await db
      .selectFrom('users')
      .select('name')
      .where('email', '=', email)
      .executeTakeFirst();
    if (known) {
      console.log(`${known.name} already uses Vocator.`);
    }
    const name = known?.name ?? (await find('name', values.name, 'Name: ', Name));
    const password = values.link ? undefined : await askPassword();

    const settings = createSettings(db, createVault(config.secret), config.env);
    const mail = createMail(openMailSettings(settings, db), openTestMode(settings));
    const auth = createAuth({ ...config, db, mail });
    const id = await makeAdmin(db, email, name);
    if (password) {
      await auth.setPassword({ id, name }, password);
      return console.log(`\n${name} is an administrator and can sign in at ${config.publicUrl}`);
    }
    await record(db, { kind: 'password.link', subject: { id, name } });
    const link = await auth.createPasswordLink(id);
    console.log(
      `\n${name} is an administrator. This link to choose a password works once, within 48 hours:\n\n${link}\n`,
    );
    await send(email, name, link, mail);
  } finally {
    await db.destroy();
  }
}

/** Sends the link too, when there is a mail server. */
async function send(to: string, name: string, link: string, mail: Mail) {
  if (!(await mail.canSend())) {
    return;
  }
  try {
    await mail.send({
      to,
      always: true,
      ...(await emails().newPassword({ name, link, hours: 48 })),
    });
    console.log(`It is also on its way to ${to}.`);
  } catch (error) {
    console.log(`Sending it to ${to} did not work: ${(error as Error).message}`);
  }
}

/** The value of an option, or the answer to a question when it was not given. */
async function find(
  option: string,
  given: string | undefined,
  question: string,
  schema: z.ZodType<string>,
) {
  if (given !== undefined) {
    const { data } = schema.safeParse(given);
    if (!data) {
      throw new Error(`"${given}" does not work for --${option}.`);
    }
    return data;
  }
  if (!process.stdin.isTTY) {
    throw new Error(`Add --${option}. See admin:create --help.`);
  }
  for (;;) {
    const { data } = schema.safeParse(await ask(question));
    if (data) {
      return data;
    }
    console.log('That does not work. Try again, or press Ctrl+C to stop.');
  }
}

async function askPassword() {
  for (;;) {
    const password = await ask('Password, at least 12 characters: ', { hidden: true });
    if (!Password.safeParse(password).success) {
      console.log('Use at least 12 characters, and no more than 128.');
    } else if (password !== (await ask('The same password again: ', { hidden: true }))) {
      console.log('Those two are not the same. Try again.');
    } else {
      return password;
    }
  }
}

/** Asks one question in the terminal. A hidden answer does not show while someone types it. */
async function ask(question: string, { hidden = false } = {}) {
  const nowhere = new Writable({ write: (_text, _encoding, done) => done() });
  const terminal = createInterface({
    input: process.stdin,
    output: hidden ? nowhere : process.stdout,
    terminal: true,
    historySize: 0,
  });
  // Ctrl+C and Ctrl+D stop without making anyone an administrator.
  const stop = () => process.exit(1);
  terminal.once('close', stop);
  if (hidden) {
    process.stdout.write(question);
  }
  const answer = await terminal.question(hidden ? '' : question);
  if (hidden) {
    process.stdout.write('\n');
  }
  terminal.off('close', stop).close();
  return answer;
}
