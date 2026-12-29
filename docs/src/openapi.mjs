import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describeApi } from '../../server/src/api-document.ts';
import { apiTools } from '../../server/src/api-request.ts';
import { coreRequests } from '../../server/src/api-requests.ts';
import { listPermissions } from '../../server/src/permissions.ts';

/**
 * Writes down every request of the API, from the same schemas that Vocator checks them with. The site
 * makes a page of each. It needs no database, and has no requests of plugins.
 */
export async function writeOpenApi() {
  const requests = Object.entries(coreRequests(apiTools({}), async () => ({}))).map(
    ([key, request]) => ({
      ...request,
      key,
    }),
  );
  const file = fileURLToPath(new URL('../.astro/openapi.json', import.meta.url));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(describeApi(requests, { groups: listPermissions([]) })));
  return file;
}
