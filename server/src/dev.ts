/**
 * Vocator for working on it, which `pnpm dev` starts: with its own database, a line for every
 * request, and emails that stay on this computer. Node.js starts it again after a change.
 */
import { join } from 'node:path';
import { styleText } from 'node:util';

import { Router, type RequestHandler } from 'express';

import './development-database.ts';
import { config } from './config.ts';
import { connect } from './database.ts';
import { createDevTools } from './dev-tools/index.ts';
import { place } from './development-place.ts';
import { developmentDatabase, inbox } from './development.ts';
import type { SendMail } from './mail.ts';
import { check } from './settings.ts';
import { smtp } from './smtp.ts';
import { start } from './start.ts';

const time = () => styleText('dim', new Date().toLocaleTimeString('en-GB'));

/** Writes a line such as "10:31:02 POST /auth/api/users 200 in 34 ms, Noor Bakker". */
const log: RequestHandler = (request, response, next) => {
  const began = performance.now();
  const { method, path } = request;
  response.on('finish', () => {
    const { statusCode, locals } = response;
    // Vite serves the screens, and only asks for each one whether to redirect.
    if (statusCode < 300 && !/^\/(auth\/(api|plugin-files)|api)\//.test(path)) {
      return;
    }
    const status = styleText(statusCode < 400 ? 'green' : 'red', String(statusCode));
    const took = Math.round(performance.now() - began);
    const details = [`in ${took} ms`, request.user?.name, locals.problem].filter(Boolean);
    console.log(`${time()} ${method} ${path} ${status} ${details.join(', ')}`);
  });
  next();
};

// Not as a setting from .env, so the page about email can be tried too.
const { SMTP_URL, MAIL_FROM, ...env } = config.env;
const mailpit = check(smtp.settings, { url: SMTP_URL ?? '' });
const sender = { name: 'Vocator', address: 'vocator@localhost', service: { title: 'Mailpit' } };
const sendMail: SendMail = async (mail) => {
  await smtp.send(mailpit, { ...mail, from: sender });
  console.log(`${time()} Email to ${mail.to}: "${mail.subject}". Read it at ${inbox}`);
};

const { cookiePrefix, database } = place;
const db = connect(developmentDatabase);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void db.destroy());
}
const first = Router();
first.use(log, await createDevTools({ ...config, db, cookiePrefix, database, inbox }));

// The page as it is before a build, because Vite makes the real one.
const webDir = join(import.meta.dirname, '../../web');
await start({ log: first, env, sendMail, sender, webDir, cookiePrefix });
