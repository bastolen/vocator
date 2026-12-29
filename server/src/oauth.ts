import { oauthProvider } from '@better-auth/oauth-provider';
import { jwt } from 'better-auth/plugins';
import express, { Router, type Request, type Response } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { endTokens, hashKey, hashToken, makeToken } from './app-keys.ts';
import type { Auth } from './auth.ts';
import { fail } from './errors.ts';
import type { PermissionGroup } from './permissions.ts';
import { sure } from './sure.ts';
import { addressHeader, isSafe } from './visitor.ts';

/** The columns of tokens and permissions that only Better Auth uses are left out. */
declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Who allowed which app to act for them. */
    oauthConsents: {
      id: Generated<string>;
      clientId: string;
      userId: string;
      createdAt: Generated<Date>;
      updatedAt: Generated<Date>;
      lastUsedAt: Date | null;
    };
    oauthRefreshTokens: {
      token: string;
      clientId: string;
      userId: string;
      expiresAt: Date;
      revoked: Date | null;
    };
    oauthAccessTokens: {
      token: string;
      clientId: string;
      userId: string | null;
      refreshId: string | null;
      expiresAt: Date;
    };
  }
}

const hour = 60 * 60;
const day = 24 * hour;

/** For so many days without use, an app that acts for a user stays connected. */
export const idleDays = 30;

/** `api` is everything that the app may do, and `offline_access` lets it renew a token. */
const scopes = ['api', 'offline_access'];

/** The page where people allow an app. Apps send people to it, so it never moves. */
const page = '/auth/connect';
const issuerOf = (publicUrl: string) => new URL(publicUrl).origin;

/** What Better Auth needs to be a server for OAuth. The apps come from the view `oauth_clients`. */
export function oauthParts(db: Kysely<Database>, publicUrl: string) {
  // Only its issuer is used: without a `resource`, every token is a text that says nothing.
  const issuer = jwt({ disableSettingJwtHeader: true, jwt: { issuer: issuerOf(publicUrl) } });
  const provider = oauthProvider({
    // Nobody gets to the first one, because `connectRouter` needs a login.
    loginPage: '/auth/login',
    consentPage: page,
    scopes,
    accessTokenExpiresIn: hour,
    m2mAccessTokenExpiresIn: hour,
    refreshTokenExpiresIn: idleDays * day,
    codeExpiresIn: 10 * 60,
    generateOpaqueAccessToken: () => makeToken('access'),
    generateRefreshToken: () => makeToken('refresh'),
    storeTokens: { hash: async (token) => hashToken(token) },
    storeClientSecret: {
      // Nothing asks for this, because Vocator makes the secrets itself.
      hash: async () => {
        throw new Error('Use giveKey for a new secret.');
      },
      verify: async (secret, appId) => isSecretOf(db, secret, appId),
    },
    rateLimit: { token: { window: 60, max: 300 }, revoke: { window: 60, max: 300 } },
    schema: {
      oauthClient: { modelName: 'oauthClients' },
      oauthConsent: { modelName: 'oauthConsents' },
      oauthRefreshToken: { modelName: 'oauthRefreshTokens' },
      oauthAccessToken: { modelName: 'oauthAccessTokens' },
    },
    silenceWarnings: { oauthAuthServerConfig: true },
  });
  // Better Auth would miss these tables. They are for parts that Vocator does not open, and the view
  // only has the columns that it uses.
  const { oauthClient, oauthResource, oauthClientResource, oauthClientAssertion } = provider.schema;
  for (const table of [
    ...[oauthClient, oauthResource, oauthClientResource, oauthClientAssertion],
    ...Object.values(issuer.schema),
  ]) {
    Object.assign(table, { disableMigration: true });
  }
  return [issuer, provider] as const;
}

/** Also right for the old one, as long as it still works after a new one was made. */
async function isSecretOf(db: Kysely<Database>, secret: string, appId: string) {
  const found = await db
    .selectFrom('appKeys')
    .select('appId')
    .where('hash', '=', hashKey(secret) ?? '')
    .where('appId', '=', appId)
    .where((row) => row.or([row('stopsAt', 'is', null), row('stopsAt', '>', new Date())]))
    .executeTakeFirst();
  return Boolean(found);
}

const Query = z.object({ query: z.string().max(10_000) });
const Answer = Query.extend({ allow: z.boolean() });
const OneApp = z.object({ id: z.uuid() });

interface Options {
  db: Kysely<Database>;
  auth: Auth;
  allow: PluginContext['allow'];
  groups: PermissionGroup[];
  publicUrl: string;
}

/** The routes for the page where people allow an app, at `/auth/api/connect`. */
export function connectRouter({ db, auth, allow, groups, publicUrl }: Options) {
  const router = Router();

  // What the page has to show, or where to go when there is nothing to ask.
  router.post('/', allow('signed-in'), async (request, response) => {
    const asked = readAsked(Query.parse(request.body).query);
    const app = await db
      .selectFrom('apps')
      .select(['id', 'name', 'permissions', 'hasSecret'])
      .where(sql<boolean>`id::text = ${asked.client_id}`)
      .where('access', '=', 'user')
      .executeTakeFirst();
    if (!app) {
      throw fail(404, 'This app does not exist.', 'connect-no-app');
    }
    // Without a secret, another program can pretend to be this app. So a person always looks.
    if (!app.hasSecret) {
      asked.prompt = 'consent';
    }
    const url = new URL(await auth.oauth.authorize(asked, request), publicUrl);
    if (url.pathname === '/auth/login') {
      throw fail(401, 'Log in first.', 'log-in');
    }
    if (url.origin !== issuerOf(publicUrl)) {
      return void response.json({ url: url.href });
    }
    if (url.pathname !== page) {
      throw explain(url.searchParams.get('error'));
    }
    const known = new Set(Object.keys(app.permissions));
    response.json({
      app: { id: app.id, name: app.name },
      returnTo: nameOfPlace(asked.redirect_uri),
      groups: groups
        .map(({ permissions, ...group }) => ({
          ...group,
          permissions: permissions
            .filter(({ key }) => known.has(key))
            .map(({ needs, api, ...permission }) => ({
              ...{ ...permission, mayYou: request.user.may(permission.key) },
            })),
        }))
        .filter(({ permissions }) => permissions.length),
      // Better Auth signed it, so nobody can change it before the answer.
      query: url.search.slice(1),
    });
  });

  router.post('/answer', allow('signed-in'), async (request, response) => {
    const { query, allow } = Answer.parse(request.body);
    const { user, ip: address } = request;
    const url = new URL(await auth.oauth.answer(query, allow, request), publicUrl);
    if (url.origin === issuerOf(publicUrl)) {
      throw explain(url.searchParams.get('error'));
    }
    if (allow && url.searchParams.has('code')) {
      const id = sure(new URLSearchParams(query).get('client_id'));
      const app = await db
        .selectFrom('apps')
        .select('name')
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
      const subject = { id, name: app.name };
      await record(db, { kind: 'app.connected', userId: user.id, subject, address });
    }
    response.json({ url: url.href });
  });

  // The apps that act for this person.
  router.get('/apps', allow('signed-in'), async ({ user }, response) => {
    response.json(await connections(db).where('userId', '=', user.id).execute());
  });

  router.delete('/apps/:id', allow('signed-in'), async (request, response) => {
    const { id } = OneApp.parse(request.params);
    await disconnect(db, id, request.user.id, request);
    response.json({ id });
  });

  return router;
}

/** The users that an app acts for, and the apps that act for a user. */
export const connections = (db: Kysely<Database>) =>
  db
    .selectFrom('oauthConsents')
    .innerJoin('apps', 'apps.id', 'clientId')
    .innerJoin('users', 'users.id', 'userId')
    .select(['apps.id as appId', 'apps.name as app', 'users.id as userId', 'users.name as user'])
    .select(['oauthConsents.createdAt as since', 'oauthConsents.lastUsedAt'])
    .orderBy('apps.name')
    .orderBy('users.name');

/** Stops an app from acting for a user, right away. */
export function disconnect(
  db: Kysely<Database>,
  appId: string,
  userId: string,
  by: { user: User; ip?: string },
) {
  return db.transaction().execute(async (transaction) => {
    const [found] = await connections(transaction)
      .where('apps.id', '=', appId)
      .where('users.id', '=', userId)
      .execute();
    if (!found) {
      return;
    }
    await endTokens(transaction, appId, userId);
    for (const table of ['oauthRefreshTokens', 'oauthConsents'] as const) {
      await transaction
        .deleteFrom(table)
        .where('clientId', '=', appId)
        .where('userId', '=', userId)
        .execute();
    }
    await record(transaction, {
      ...{ kind: 'app.disconnected', userId: by.user.id, address: by.ip },
      subject: { id: appId, name: found.app },
      ...(userId !== by.user.id && { details: { user: found.user } }),
    });
  });
}

/** Deletes tokens that ended, and connections that nobody used for so long that they ended too. */
export async function forgetTokens(db: Kysely<Database>) {
  // An access token stays for a day, so an app hears that it ended and not that it is wrong.
  const yesterday = new Date(Date.now() - day * 1000);
  await db.deleteFrom('oauthAccessTokens').where('expiresAt', '<', yesterday).execute();
  await db.deleteFrom('oauthRefreshTokens').where('expiresAt', '<', new Date()).execute();
  await sql`
    delete from oauth_consents as consent
    where greatest(updated_at, last_used_at) < now() - ${idleDays} * interval '1 day'
      and not exists (select from oauth_refresh_tokens as token
        where token.client_id = consent.client_id and token.user_id = consent.user_id
          and revoked is null)`.execute(db);
}

const single = (name: string) => z.string(`Send "${name}" once.`).max(2000).optional();
const TokenRequest = z.object(
  Object.fromEntries(
    [
      ...['grant_type', 'code', 'code_verifier', 'redirect_uri', 'refresh_token', 'scope'],
      ...['client_id', 'client_secret', 'token', 'token_type_hint'],
    ].map((name) => [name, single(name)]),
  ),
);

/** Where apps get, renew and stop their tokens, at `/api/oauth`. */
export function tokenRouter({ db, auth, publicUrl }: Pick<Options, 'db' | 'auth' | 'publicUrl'>) {
  const router = Router();
  router.use(express.urlencoded({ extended: false, limit: '20kb' }));

  const pass = (what: 'token' | 'revoke') => async (request: Request, response: Response) => {
    response.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    const no = (description: string) =>
      void response.status(400).json({ error: 'invalid_request', error_description: description });
    if (!isSafe(request, publicUrl)) {
      return no('Use the https address.');
    }
    if (!request.is('application/x-www-form-urlencoded')) {
      return no('Send a form, with the header "Content-Type: application/x-www-form-urlencoded".');
    }
    const parsed = TokenRequest.safeParse(request.body);
    if (!parsed.success) {
      return no(sure(parsed.error.issues[0]).message);
    }
    const { client_secret: secret, ...sent } = parsed.data;
    let authorization = request.get('Authorization');
    if (secret) {
      if (authorization) {
        return no('Send the secret in one way only.');
      }
      // The secret can come in the form or in the header. Better Auth wants one way for each app.
      const id = encodeURIComponent(sent.client_id ?? '');
      const pair = Buffer.from(`${id}:${encodeURIComponent(secret)}`);
      authorization = `Basic ${pair.toString('base64')}`;
      delete sent.client_id;
    }
    if (what === 'revoke') {
      if (!sent.token) {
        return no('Send the token.');
      }
      // Better Auth looks further for a text that is not one of its tokens.
      if (!/^voc_(access|refresh)_\w{40}$/.test(sent.token)) {
        sent.token = makeToken('access');
      }
      sent.token_type_hint = sent.token.startsWith('voc_access') ? 'access_token' : 'refresh_token';
    }
    const connection = what === 'revoke' ? await findConnection(db, sent.token) : undefined;
    const answer = await auth.oauth.send(what, sent, {
      ...(authorization && { authorization }),
      ...(request.ip && { [addressHeader]: request.ip }),
    });
    const text = (await answer.text()) || '{}';
    // A token that is gone already is fine, as in RFC 7009.
    if (what === 'revoke' && answer.status === 400 && !text.includes('_client"')) {
      return void response.json({});
    }
    // The other app took the connection away, so nobody has to do that here too.
    if (connection && answer.ok) {
      await forgetConnection(db, connection);
    }
    const challenge = answer.headers.get('www-authenticate');
    if (challenge) {
      response.set('WWW-Authenticate', challenge);
    }
    const wait = answer.headers.get('x-retry-after');
    if (wait) {
      response.set('Retry-After', wait);
    }
    response.status(answer.status).type('json').send(text);
  };

  router.post('/token', pass('token'));
  router.post('/revoke', pass('revoke'));
  router.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });
  return router;
}

/** Whose refresh token this is. */
const findConnection = (db: Kysely<Database>, token = '') =>
  db
    .selectFrom('oauthRefreshTokens')
    .select(['clientId', 'userId'])
    .where('token', '=', hashToken(token))
    .executeTakeFirst();

/** Only when nothing is left of it, because someone can connect an app in two places. */
const forgetConnection = (
  db: Kysely<Database>,
  { clientId, userId }: { clientId: string; userId: string },
) =>
  sql`
    delete from oauth_consents where client_id = ${clientId} and user_id = ${userId}
      and not exists (select from oauth_refresh_tokens as token
        where token.client_id = ${clientId} and token.user_id = ${userId}
          and revoked is null and expires_at > now())`.execute(db);

/** Tells tools where everything is, as in RFC 8414. */
export const oauthPlaces = (publicUrl: string) => ({
  issuer: issuerOf(publicUrl),
  authorization_endpoint: `${publicUrl}${page}`,
  token_endpoint: `${publicUrl}/api/oauth/token`,
  revocation_endpoint: `${publicUrl}/api/oauth/revoke`,
  scopes_supported: scopes,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
  revocation_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
  authorization_response_iss_parameter_supported: true,
  service_documentation: 'https://docs.vocator.app/api/oauth/',
});

const parts = ['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'prompt'] as const;
const proofs = ['code_challenge', 'code_challenge_method'] as const;

/** What an app asked for. The rest is of parts of OAuth that Vocator does not have. */
function readAsked(query: string) {
  const sent = new URLSearchParams(query);
  const asked: Record<string, string> = {};
  for (const name of [...parts, ...proofs]) {
    const [value, more] = sent.getAll(name);
    if (more !== undefined) {
      throw explain('invalid_request');
    }
    if (value) {
      asked[name] = value;
    }
  }
  if (asked.prompt !== 'consent' && asked.prompt !== 'none') {
    delete asked.prompt;
  }
  if (!asked.client_id || !asked.redirect_uri) {
    throw explain('invalid_request');
  }
  return asked as typeof asked & { client_id: string; redirect_uri: string };
}

/** The site that someone goes back to. An app on a phone has a scheme of its own, without a site. */
export function nameOfPlace(address: string) {
  const { protocol, host } = new URL(address);
  return /^https?:$/.test(protocol) ? host : address;
}

/**
 * What is wrong with an address where an app wants people to go back to. Only this computer can do
 * without https. A scheme of an app has a dot, so it is never one such as `javascript:`.
 */
export function isReturnAddress(address: string) {
  if (!URL.canParse(address) || /[#*\s]/.test(address)) {
    return false;
  }
  const { protocol, hostname, username, password } = new URL(address);
  if (username || password) {
    return false;
  }
  if (protocol === 'https:') {
    return true;
  }
  if (protocol === 'http:') {
    return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  }
  return /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/.test(protocol);
}

/** Without a safe place to go back to, the page itself has to say what is wrong. */
function explain(error: string | null) {
  if (error === 'client_disabled') {
    return fail(403, 'The end date of this app has passed.', 'connect-expired');
  }
  if (error === 'invalid_redirect') {
    return fail(400, 'This app may not send people back to this address.', 'connect-return');
  }
  return fail(400, 'The app did not ask this in the right way.', 'connect-wrong');
}
