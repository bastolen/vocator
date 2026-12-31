import { z } from 'zod';

import type { ApiRequest } from '@vocator/plugin-kit/server';

import { activityRequests } from './api-activity.ts';
import { broadcastRequests } from './api-broadcasts.ts';
import { campaignRequests } from './api-campaigns.ts';
import { categoryRequests } from './api-categories.ts';
import { contactRequests } from './api-contacts.ts';
import { duplicateRuleRequests } from './api-duplicate-rules.ts';
import { emailRequests } from './api-emails.ts';
import { fieldRequests } from './api-fields.ts';
import { fileRequests } from './api-files.ts';
import { formRequests } from './api-forms.ts';
import { importRequests } from './api-imports.ts';
import { pageRequests } from './api-pages.ts';
import { apiRequest, type ApiTools } from './api-request.ts';
import { segmentRequests } from './api-segments.ts';
import { sentEmailRequests } from './api-sent-emails.ts';
import { userRequests } from './api-users.ts';
import { visitRequests } from './api-visits.ts';

const App = z.object({
  id: z.uuid(),
  name: z.string().describe('What people call the app in Vocator.'),
  permissions: z
    .array(z.string())
    .describe('What the app may do. For a user, this is what both of them may do.'),
  user: z
    .object({ id: z.uuid(), name: z.string(), email: z.string() })
    .nullable()
    .describe('The user that the app acts for, with OAuth.'),
  perMinute: z.int().describe('How many requests the app can send in a minute.'),
  expiresAt: z.iso.datetime().nullable().describe('When the app stops working, if it does.'),
  testMode: z
    .boolean()
    .describe(
      'Whether test mode is on. Only addresses that an administrator allows get email then. An app cannot change this.',
    ),
});

/** The requests of Vocator itself. Plugins add theirs with `addApiRequest`, in the same way. */
export const coreRequests = (
  tools: ApiTools,
  describe: () => Promise<object>,
): Record<string, ApiRequest> => ({
  'app.read': apiRequest({
    ...{ method: 'GET', path: '/app', permission: null },
    title: 'Get the app',
    description:
      'Gives the app that the key belongs to, and what it may do. This is a good first request, to see whether the key works.',
    answer: App,
    example: {
      answer: {
        id: '0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10',
        name: 'Webshop',
        permissions: ['contacts.view', 'contacts.edit'],
        user: null,
        perMinute: 6000,
        expiresAt: null,
        testMode: false,
      },
    },
    async run({ app, db }) {
      const { perMinute, expiresAt } = await db
        .selectFrom('apps')
        .select(['perMinute', 'expiresAt'])
        .where('id', '=', app.id)
        .executeTakeFirstOrThrow();
      const { id, name, permissions, user } = app;
      return {
        ...{ id, name, permissions, perMinute, expiresAt: expiresAt?.toISOString() ?? null },
        user: user ? { id: user.id, name: user.name, email: user.email } : null,
        testMode: (await tools.testMode?.current())?.isOn ?? false,
      };
    },
  }),
  'openapi.read': apiRequest({
    ...{ method: 'GET', path: '/openapi.json', permission: null },
    title: 'Get the description of the API',
    description:
      'Gives every request of this Vocator as OpenAPI 3.1, also the ones of its plugins. Tools can make code or documentation from it.',
    answer: z.looseObject({}).describe('An OpenAPI 3.1 document.'),
    run: async () => (await describe()) as Record<string, unknown>,
  }),
  ...contactRequests(tools),
  ...visitRequests(tools),
  ...fieldRequests(tools),
  ...segmentRequests(tools),
  ...campaignRequests(tools),
  ...duplicateRuleRequests(tools),
  ...emailRequests(tools),
  ...sentEmailRequests(tools),
  ...broadcastRequests(tools),
  ...pageRequests(tools),
  ...fileRequests(tools),
  ...categoryRequests(tools),
  ...formRequests(tools),
  ...importRequests(tools),
  ...userRequests(tools),
  ...activityRequests(tools),
});
