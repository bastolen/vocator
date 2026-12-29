import type { ApiRequest } from '@vocator/plugin-kit/server';

/** A request with the name of who added it. */
export interface KnownRequest extends ApiRequest {
  /** Such as `app.read`, or `hello:greetings.list` for one of a plugin. */
  key: string;
  /** The whole path, after `/api/v1`. */
  path: string;
  plugin?: { title: string };
}

/** For so many days, people can see what an app asked for. */
export const requestDays = 7;

/** Whether it can change something, so it needs a transaction and can have an Idempotency-Key. */
export const changes = ({ method, onlyReads }: ApiRequest) => method !== 'GET' && !onlyReads;

/** All the permissions that an app needs for it. */
export const permissionsOf = ({ permission }: Pick<ApiRequest, 'permission'>) =>
  permission === null ? [] : [permission].flat();

export const statusOf = (request: ApiRequest) =>
  request.answer
    ? (request.status ?? (request.method === 'POST' && changes(request) ? 201 : 200))
    : 204;
