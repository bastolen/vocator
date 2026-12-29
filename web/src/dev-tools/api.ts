export interface About {
  database: string;
  address: string;
  /** Where the emails arrive. */
  inbox: string;
  branch: string | null;
  /** Who is signed in. */
  user: string | null;
  users: { id: string; name: string; email: string; role: string; admin: boolean }[];
  /** Whether someone made users in this database, so it needs a question before adding something. */
  hasOwnData: boolean;
  tools: { key: string; title: string; description: string; count: number }[];
}

async function ask<T>(path: string, json?: unknown): Promise<T> {
  const response = await fetch(`/dev-tools${path}`, {
    method: json ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: json ? JSON.stringify(json) : undefined,
  });
  const isJson = response.headers.get('content-type')?.includes('json');
  const answer = isJson ? await response.json() : {};
  if (!response.ok || !isJson) {
    throw new Error(answer.message ?? 'The server did not answer. The terminal says more.');
  }
  return answer;
}

export const loadAbout = () => ask<About>('');
export const signIn = (user: string) => ask('/sign-in', { user });
export const addExamples = () => ask('/examples', {});
export const add = (tool: string, count: number, confirmed?: string) =>
  ask<{ added: number }>(`/tools/${tool}`, { count, confirmed });
