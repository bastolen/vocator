import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express, { Router, type RequestHandler } from 'express';
import { afterAll, afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { checkAnswers, refuseOpenRoutes } from './guards.ts';
import { adminOnly, createAllow, createUser } from './permissions.ts';
import { createTestDatabase } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const permission = (key: string, owned: boolean) => ({
  ...{ key, owned, title: key, titles: {} },
  description: key,
  descriptions: {},
});
const permissions = [permission('notes.view', true), permission('notes.send', false)];
const allow = createAllow([{ id: 'notes', title: 'Notes', titles: {}, plugin: true, permissions }]);
const answer: RequestHandler = (_request, response) => void response.json(['secret']);

const log = vi.spyOn(console, 'error');
beforeEach(() => void log.mockImplementation(() => {}));
afterEach(() => void log.mockReset());

/** Sends a request to a router, as someone who is signed in. */
async function ask(router: Router, path = '/', { admin = false, method = 'GET' } = {}) {
  const may: Permissions = { 'notes.view': 'own', 'notes.send': 'all' };
  const app = express();
  app.use((request, _response, next) => {
    const id = crypto.randomUUID();
    const person = { id, name: 'Ada', email: 'ada@example.com', roleId: id, role: 'Writer' };
    request.user = createUser({ ...person, admin, permissions: may });
    next();
  });
  app.use(checkAnswers, router);
  const server = app.listen(0, '127.0.0.1');
  onTestFinished(() => void server.close());
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method });
  return { status: response.status, headers: response.headers, body: await response.text() };
}

test.each<[string, (router: Router) => void, string]>([
  ['a route', (router) => router.get('/list', answer), 'GET /list'],
  [
    'one method',
    (router) => router.route('/a').get(allow('notes.send'), answer).post(answer),
    'POST /a',
  ],
  ['every method', (router) => router.all('/a', answer), 'ALL /a'],
  [
    'a guard after the handler',
    (router) => router.get('/a', answer, allow('notes.send')),
    'GET /a',
  ],
  [
    'a guard that comes later',
    (router) => router.get('/a', answer).use(allow('notes.send')),
    'GET /a',
  ],
  ['a router inside', (router) => router.use('/in', Router().put('/a', answer)), 'PUT /a'],
  [
    'a guard for another path',
    (router) => router.use('/x', allow('notes.send')).use('/in', Router().get('/a', answer)),
    'GET /a',
  ],
])('a feature does not start with an open route: %s', (_name, add, route) => {
  const router = Router();
  add(router);
  expect(() => refuseOpenRoutes(router)).toThrow(route);
});

test('a feature starts when every route says who may use it', () => {
  const router = Router();
  router.get('/a', allow('notes.view'), answer);
  router.post('/a', allow('signed-in'), answer);
  router.route('/b').all(adminOnly).get(answer).post(answer);
  router.use('/admin', adminOnly, Router().get('/', answer));
  router.use(express.json());
  router.use(allow('notes.send'));
  router.get('/c', answer);
  router.use('/d', Router().get('/', answer));
  expect(() => refuseOpenRoutes(router)).not.toThrow();
});

test('an answer without a guard is held back, also outside a route', async () => {
  const hidden = Router().use((_request, response) => {
    response.set({
      'Cache-Control': 'public, max-age=60',
      ETag: '"1"',
      'Content-Disposition': 'attachment; filename=secret.csv',
    });
    response.json(['secret']);
  });
  const { status, body, headers } = await ask(hidden, '/', { admin: true });
  expect(status).toBe(500);
  expect(JSON.parse(body)).toMatchObject({ code: 'server-error' });
  expect(headers.get('etag')).toBeNull();
  expect(headers.get('cache-control')).toBe('no-store');
  expect(headers.get('content-disposition')).toBeNull();
  expect(log.mock.calls.join()).toContain('without allow');
});

test('an answer after an owned permission needs a query with its reach', async () => {
  const users = (limit: 'none' | 'unused' | 'other' | 'used') =>
    Router().get('/', allow('notes.view'), async ({ user }, response) => {
      let query = db.selectFrom('users').select('id');
      if (limit === 'unused') {
        user.reach('notes.view', 'id');
      }
      if (limit === 'other') {
        query = query.where(user.reach('notes.send', 'id'));
      }
      if (limit === 'used') {
        query = query.where(user.reach('notes.view', 'id'));
      }
      response.json(await query.execute());
    });
  for (const limit of ['none', 'unused', 'other'] as const) {
    // Administrators may see everything, but whoever makes the list has to notice it too.
    expect((await ask(users(limit), '/', { admin: true })).status, limit).toBe(500);
    expect((await ask(users(limit))).status, limit).toBe(500);
  }
  expect(log.mock.calls.join()).toContain("request.user.reach('notes.view', …)");
  expect(await ask(users('used'))).toMatchObject({ status: 200, body: '[]' });
});

test('a route can say that its answer has nothing of others in it', async () => {
  const make = Router().post('/', allow('notes.view', { reach: false }), answer);
  expect((await ask(make, '/', { method: 'POST' })).status).toBe(200);
  expect((await ask(Router().get('/', allow('signed-in'), answer))).status).toBe(200);
});

test('files and answers in parts are held back too, and Vocator keeps running', async () => {
  const file: RequestHandler = (_request, response) =>
    response.sendFile(import.meta.filename, { dotfiles: 'allow' });
  const parts: RequestHandler = (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.write('secret');
    response.end('secret');
  };
  const early: RequestHandler = (_request, response) => {
    response.flushHeaders();
    response.end('secret');
  };
  for (const handler of [file, parts, early]) {
    const held = await ask(Router().get('/', allow('notes.view'), handler));
    expect(held.status).toBe(500);
    expect(held.body).not.toContain('secret');
    // The same answer goes through when it is allowed.
    expect((await ask(Router().get('/', allow('signed-in'), handler))).status).toBe(200);
  }
});

test('refusals and mistakes keep their own answer', async () => {
  const missing = Router().get('/', allow('notes.view'), (_request, response) => {
    response.status(404).json({ code: 'no-note' });
  });
  expect(await ask(missing)).toMatchObject({ status: 404, body: '{"code":"no-note"}' });
  expect((await ask(Router().get('/', adminOnly, answer))).status).toBe(403);
  expect(log).not.toHaveBeenCalledWith(expect.stringContaining('without'));
});
