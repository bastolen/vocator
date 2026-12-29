import type { Request, RequestHandler, Response, Router } from 'express';

import { sure } from './sure.ts';

/** Every handler that decides who may use a route. */
const guards = new WeakSet<object>();
/** Which guard let a request in, and the permission that its answer has to be limited by, if any. */
const letIn = new WeakMap<Request, { reach?: string }>();
/** The permissions that ended up in a query, for each user of a request. */
const reached = new WeakMap<object, Set<string>>();

/** Makes a handler that keeps a route for some people. `check` throws for everyone else. */
export function guard(check: (request: Request) => void, reach?: string): RequestHandler {
  const handler: RequestHandler = (request, _response, next) => {
    check(request);
    letIn.set(request, { reach });
    next();
  };
  guards.add(handler);
  return handler;
}

/** Remembers that a query only selects the rows that a permission covers. */
export function markReached(user: object, permission: string) {
  reached.set(user, (reached.get(user) ?? new Set()).add(permission));
}

/** Whether a query of this user selected only what the permission covers. */
export const hasReached = (user: object, permission: string) =>
  reached.get(user)?.has(permission) ?? false;

/** The parts of an Express router that say which routes it has. */
interface Layer {
  handle: object & { stack?: Layer[] };
  method?: string;
  rawPath?: unknown;
  slash?: boolean;
  route?: { path: unknown; stack: Layer[] };
}

/** Throws when a route does not say who may use it, so whoever wrote it notices at once. */
export function refuseOpenRoutes(router: Router) {
  const open = findOpenRoutes(router.stack as unknown as Layer[]);
  if (!open.length) {
    return;
  }
  throw new Error(
    `Nothing says who may use ${open.join(', ')}. Put allow('…') first in the route, with a permission, or allow('signed-in') when it is for everyone who is signed in.`,
  );
}

/** The routes that anyone can reach, because no guard comes before them. */
function findOpenRoutes(layers: Layer[]): string[] {
  const open: string[] = [];
  // A guard in `router.use` counts for what comes after it at the same path.
  const guarded = new Set<unknown>();
  for (const { handle, rawPath, slash, route } of layers) {
    if (guards.has(handle)) {
      if (slash) {
        return open;
      }
      if (typeof rawPath === 'string') {
        guarded.add(rawPath);
      }
    } else if (route) {
      const methods = new Set(route.stack.map(({ method }) => method));
      for (const method of methods) {
        const first = route.stack.find((layer) => !layer.method || layer.method === method);
        if (guards.has(sure(first).handle)) {
          continue;
        }
        open.push(`${method?.toUpperCase() ?? 'ALL'} ${route.path}`);
      }
    } else if (handle.stack && !guarded.has(rawPath)) {
      open.push(...findOpenRoutes(handle.stack));
    }
  }
  return open;
}

/**
 * The second check, for what `refuseOpenRoutes` cannot see: a handler inside `router.use`, and a
 * list that forgot `request.user.reach`. It looks at the moment an answer starts, and sends an error
 * in its place. What the handler already changed stays changed.
 */
export const checkAnswers: RequestHandler = (request, response, next) => {
  replaceAnswer(response, () => {
    const by = letIn.get(request);
    const route = `${request.method} ${request.originalUrl.split('?')[0]}`;
    if (!by) {
      return `${route} answered without allow('…'), which says who may use it.`;
    }
    if (!by.reach || hasReached(request.user, by.reach)) {
      return;
    }
    return `${route} answered without request.user.reach('${by.reach}', …) in a query, so it could show the items of others. For an answer without such items, use allow('${by.reach}', { reach: false }).`;
  });
  next();
};

/**
 * Sends an error instead of an answer when `findProblem` returns one. It does not throw, because an
 * error in the middle of sending a file would stop all of Vocator.
 */
function replaceAnswer(response: Response, findProblem: () => string | undefined) {
  const { writeHead, end } = response;
  let problem: string | undefined;
  let started = false;

  /** Whether the answer is held back. Refusals and errors always go through. */
  function heldBack(status: number) {
    if (started) {
      return Boolean(problem);
    }
    started = true;
    problem = status < 400 ? findProblem() : undefined;
    if (!problem) {
      return false;
    }
    console.error(problem);
    response.locals.problem = problem;
    for (const name of response.getHeaderNames()) {
      if (/^(content-(?!security)|etag|last-modified|location)/.test(name)) {
        response.removeHeader(name);
      }
    }
    const message = 'Something went wrong. The log of Vocator says more.';
    writeHead.call(response, 500, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    end.call(response, JSON.stringify({ message, code: 'server-error' }), 'utf8');
    return true;
  }

  for (const name of ['writeHead', 'flushHeaders', 'write', 'end'] as const) {
    const original = response[name] as (...args: unknown[]) => unknown;
    Object.assign(response, {
      [name](...args: unknown[]) {
        const status = name === 'writeHead' ? Number(args[0]) : response.statusCode;
        if (heldBack(status)) {
          return name === 'write' ? true : response;
        }
        return original.apply(response, args);
      },
    });
  }
}
