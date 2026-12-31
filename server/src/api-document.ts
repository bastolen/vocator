import type { ApiSchema, Unchecked } from '@vocator/plugin-kit/server';

import { changes, permissionsOf, statusOf, type KnownRequest } from './api-calls.ts';
import { apiErrors, type ApiErrorCode } from './api-errors.ts';
import type { ContactField } from './contact-fields.ts';
import type { FieldType } from './field-types.ts';
import type { PermissionGroup } from './permissions.ts';
import { sure } from './sure.ts';

type Json = Record<string, Unchecked>;

interface About {
  groups: PermissionGroup[];
  /** Of this Vocator. The documentation on the website does not have one. */
  publicUrl?: string;
  /** The contact fields that people made. The documentation on the website has none. */
  fields?: ContactField[];
}

/** Describes all requests as OpenAPI 3.1, from the same schemas that check them. */
export function describeApi(requests: KnownRequest[], { groups, publicUrl, fields }: About) {
  const paths: Record<string, Json> = {};
  for (const request of requests) {
    paths[request.path] ??= {};
    sure(paths[request.path])[request.method.toLowerCase()] = describeRequest(request, groups);
  }
  const document = {
    openapi: '3.1.0',
    info: {
      title: 'Vocator API',
      version: '1',
      description: 'For apps with a key. Every address starts with /api/v1.',
      license: { name: 'GPL-3.0-or-later', identifier: 'GPL-3.0-or-later' },
    },
    servers: [{ url: `${publicUrl ?? 'https://vocator.example.com'}/api/v1` }],
    security: [{ key: [] }],
    tags: [...new Set(requests.map(tagOf))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        key: {
          ...{ type: 'http', scheme: 'bearer' },
          description: 'The key of an app, which starts with voc_.',
        },
      },
      schemas: {
        Problem: {
          type: 'object',
          description: 'An error, as in RFC 9457.',
          properties: {
            type: { type: 'string', description: 'The address of the explanation.' },
            title: { type: 'string' },
            status: { type: 'integer' },
            code: { type: 'string', description: 'Never changes, so an app can look at it.' },
            detail: { type: 'string', description: 'What went wrong, in English.' },
            errors: {
              type: 'array',
              description: 'The fields that are not right.',
              items: {
                type: 'object',
                properties: { field: { type: 'string' }, message: { type: 'string' } },
                required: ['field', 'message'],
              },
            },
          },
          required: ['type', 'title', 'status', 'code', 'detail'],
        },
        ...(fields && { ContactFields: describeFields(fields) }),
      },
    },
  };
  return withFields(document, Boolean(fields)) as typeof document;
}

/** Puts the fields of this Vocator where a request says that they are. */
function withFields(part: unknown, known: boolean): unknown {
  if (Array.isArray(part)) {
    return part.map((one) => withFields(one, known));
  }
  if (typeof part !== 'object' || !part) {
    return part;
  }
  const { 'x-contact-fields': isHere, ...rest } = part as Json;
  if (isHere && known) {
    return { $ref: '#/components/schemas/ContactFields', description: rest.description };
  }
  return Object.fromEntries(
    Object.entries(rest).map(([key, value]) => [key, withFields(value, known)]),
  );
}

const jsonTypes: Record<FieldType, Json> = {
  ...{ text: { type: 'string' }, 'long-text': { type: 'string' }, number: { type: 'number' } },
  date: { type: 'string', format: 'date' },
  'date-time': { type: 'string', format: 'date-time' },
  ...{ 'yes-no': { type: 'boolean' }, choice: { type: 'string' }, choices: { type: 'array' } },
  email: { type: 'string', format: 'email' },
  ...{ phone: { type: 'string' }, url: { type: 'string', format: 'uri' } },
};

const describeFields = (fields: ContactField[]) => ({
  type: 'object',
  description: 'The contact fields of this Vocator. `null` clears one.',
  properties: Object.fromEntries(
    fields.map(({ name, title, description, type, options, sensitive, least, most, maxLength }) => {
      const { type: json, ...rest } = sure(jsonTypes[type]);
      const values = options.map(({ value }) => value);
      const about = [
        description,
        sensitive && 'Sensitive: only for apps that may see these fields.',
      ];
      return [
        name,
        {
          ...{ type: [json, 'null'], ...rest, title },
          ...(about.some(Boolean) && { description: about.filter(Boolean).join(' ') }),
          ...(type === 'choice' && { enum: [...values, null] }),
          ...(type === 'choices' && { items: { type: 'string', enum: values } }),
          ...(typeof least === 'number' && { minimum: least }),
          ...(typeof most === 'number' && { maximum: most }),
          ...(typeof maxLength === 'number' && { maxLength }),
        },
      ];
    }),
  ),
  additionalProperties: false,
});

/** Plugins each have their own part, and Vocator has one for each kind of thing. */
const tagOf = ({ path, plugin }: KnownRequest) => {
  if (plugin) {
    return plugin.title;
  }
  const [, first = ''] = path.split('/');
  return titles[first] ?? 'General';
};
const titles: Record<string, string> = {
  ...{ contacts: 'Contacts', tags: 'Contacts' },
  ...{ 'contact-fields': 'Contact fields', 'contact-field-groups': 'Contact fields' },
  ...{ segments: 'Segments', 'segment-subjects': 'Segments' },
  'duplicate-rules': 'Duplicate rules',
  ...{ 'sent-emails': 'Emails', broadcasts: 'Broadcasts' },
  ...{ emails: 'Emails', patterns: 'Emails', themes: 'Emails', imports: 'Imports' },
  pages: 'Landing pages',
  files: 'Library',
  categories: 'Categories',
  ...{ users: 'Users', roles: 'Users', activity: 'Activity' },
};

/** One request as OpenAPI describes it, with the errors that it can give. */
function describeRequest(request: KnownRequest, groups: PermissionGroup[]) {
  const { key, title, description, params, query, body, answer } = request;
  const permissions = permissionsOf(request);
  const status = statusOf(request);
  const isChange = changes(request);
  const problem = (codes: ApiErrorCode[]) => ({
    description: codes.map((code) => `\`${code}\`: ${apiErrors[code].title}.`).join(' '),
    content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
  });
  const errors: ApiErrorCode[] = [
    ...(['key-missing', 'key-unknown', 'app-expired', 'https-needed', 'address-refused'] as const),
    ...(permissions.length ? (['not-allowed'] as const) : []),
    ...(params ? (['not-found'] as const) : []),
    ...(body ? (['bad-json', 'too-large', 'not-json'] as const) : []),
    ...(query || body ? (['check-input'] as const) : []),
    ...(isChange ? (['idempotency-key', 'idempotency-key-used'] as const) : []),
    ...(['too-many-requests', 'too-many-wrong-keys', 'server-error'] as const),
  ];
  const byStatus = Map.groupBy(errors, (code) => apiErrors[code].status);
  return {
    operationId: key,
    summary: title,
    description: [description, permissionLine(permissions, groups)].filter(Boolean).join('\n\n'),
    tags: [tagOf(request)],
    ...(permissions.length > 0 && {
      'x-permission': permissions.length > 1 ? permissions : permissions[0],
    }),
    parameters: [
      ...parametersOf('path', params),
      ...parametersOf('query', query),
      ...(isChange
        ? [
            {
              ...{
                name: 'Idempotency-Key',
                in: 'header',
                schema: { type: 'string', maxLength: 200 },
              },
              description:
                'A code that you make up for this change. Send the same one again when you are not sure that it arrived. Within 24 hours, Vocator then gives the first answer again and does nothing twice.',
            },
          ]
        : []),
    ],
    ...(body && {
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: schemaOf(body, 'input'),
            ...exampleOf(request.example?.body),
          },
        },
      },
    }),
    responses: {
      [status]: answer
        ? {
            description: 'It worked.',
            content: {
              'application/json': {
                schema: schemaOf(answer, 'output'),
                ...exampleOf(request.example?.answer),
              },
            },
          }
        : { description: 'It worked. There is no answer.' },
      ...Object.fromEntries([...byStatus].map(([status, codes]) => [status, problem(codes)])),
    },
  };
}

const exampleOf = (example: unknown) => (example === undefined ? {} : { example });

function permissionLine(wanted: string[], groups: PermissionGroup[]) {
  if (!wanted.length) {
    return 'Every app may do this.';
  }
  const names = wanted.map((permission) => {
    const group = sure(
      groups.find(({ permissions }) => permissions.some(({ key }) => key === permission)),
    );
    const { title } = sure(group.permissions.find(({ key }) => key === permission));
    return `**${title}** for **${group.title}** (\`${permission}\`)`;
  });
  return `The app needs ${names.join(' and ')}.`;
}

/** OpenAPI wants each value in an address on its own. */
function parametersOf(place: 'path' | 'query', schema?: ApiSchema) {
  if (!schema) {
    return [];
  }
  const { properties = {}, required = [] } = schemaOf(schema, 'input');
  return Object.entries(properties as Record<string, Json>).map(
    ([name, { description, ...schema }]) => ({
      ...{ name, in: place, required: place === 'path' || required.includes(name) },
      ...(description && { description }),
      schema,
    }),
  );
}

function schemaOf(schema: ApiSchema, side: 'input' | 'output') {
  const { $schema, ...rest } = schema['~standard'].jsonSchema[side]({ target: 'draft-2020-12' });
  return simple(rest) as Json;
}

/** Without the long patterns for a date or an ID, because their format says it already. */
function simple(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(simple);
  }
  if (typeof schema !== 'object' || !schema) {
    return schema;
  }
  const { pattern, ...rest } = schema as Json;
  const kept = typeof pattern === 'string' && typeof rest.format === 'string' ? rest : schema;
  return Object.fromEntries(Object.entries(kept).map(([key, value]) => [key, simple(value)]));
}
