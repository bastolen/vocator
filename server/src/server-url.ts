import { z } from 'zod';

import { fail } from './errors.ts';

/** How to reach a server for email, and who logs in there. */
export interface Server {
  host: string;
  port: number;
  /** `tls` is encrypted from the start. With `starttls` the server first switches to it. */
  security: 'tls' | 'starttls';
  user: string;
  password: string;
}

const isHost = (host: string) => /^([\w.-]+|\[[\da-f:.]+\])$/i.test(host);

/** Nobody can listen in between, so only this one may do without encryption. */
export const isThisComputer = (host: string) =>
  host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);

const Typed = z.union([
  z.object({ url: z.string().trim().min(1) }),
  z.object({
    host: z.string().trim(),
    port: z.int().min(1).max(65535).optional(),
    security: z.enum(['tls', 'starttls']),
    user: z.string().trim().max(500),
    password: z.string().max(1000),
  }),
]);

/** The settings of a server in one address, such as `smtps://name:password@smtp.example.com`. */
export function serverUrl(scheme: 'smtp' | 'imap', ports: Record<Server['security'], number>) {
  const rule = z
    .string()
    .max(6000, 'is too long.')
    .transform((text, context): Server => {
      // It can have a password in it, so a message does not repeat it.
      const wrong = (message: string) => {
        context.addIssue({ code: 'custom', message });
        return z.NEVER;
      };
      if (!URL.canParse(text)) {
        return wrong('is not an address of a mail server.');
      }
      const url = new URL(text);
      if (![`${scheme}:`, `${scheme}s:`].includes(url.protocol)) {
        return wrong(`has to start with ${scheme}:// or ${scheme}s://`);
      }
      // Some programs read settings from there, also ones that switch the encryption off. It can also
      // be the rest of a password, and then the name before it is not the mail server.
      if (url.search || url.hash || !['', '/'].includes(url.pathname)) {
        return wrong(
          'cannot have a question mark, # or / behind the server. Write those in the password as %3F, %23 and %2F.',
        );
      }
      if (!isHost(url.hostname)) {
        return wrong('is not an address of a mail server.');
      }
      const security = url.protocol === `${scheme}s:` ? 'tls' : 'starttls';
      return {
        host: url.hostname.replace(/^\[|\]$/g, ''),
        port: Number(url.port) || ports[security],
        security,
        user: decode(url.username),
        password: decode(url.password),
      };
    });

  function write({ host, port, security, user, password }: Server) {
    const login = user && `${encodeURIComponent(user)}:${encodeURIComponent(password)}@`;
    const name = host.includes(':') ? `[${host}]` : host;
    return `${security === 'tls' ? `${scheme}s` : scheme}://${login}${name}:${port}`;
  }

  return {
    rule,
    /** Makes the address of what someone typed. Without a password, it takes the saved one. */
    complete(input: unknown, saved?: Server) {
      const typed = Typed.parse(input);
      let server: Server;
      if ('url' in typed) {
        const { data } = rule.safeParse(typed.url);
        if (!data) {
          throw fail(400, `This is not an ${scheme.toUpperCase()} URL.`, `${scheme}-url`);
        }
        server = data;
      } else {
        const host = typed.host.replace(/^\[|\]$/g, '');
        if (!isHost(host.includes(':') ? `[${host}]` : host)) {
          throw fail(400, 'This is not the name of a mail server.', `${scheme}-host`);
        }
        server = { ...typed, host, port: typed.port ?? ports[typed.security] };
      }
      if (!server.user) {
        server.password = '';
      } else if (!server.password) {
        const same = (['host', 'port', 'security', 'user'] as const).every(
          (key) => saved?.[key] === server[key],
        );
        if (!same || !saved?.password) {
          throw fail(400, 'Give the password for this mail server.', 'password-needed');
        }
        server.password = saved.password;
      }
      return write(server);
    },
  };
}

/** What a screen shows of it. */
export const describeServer = ({ password, ...server }: Server) => ({
  ...server,
  hasPassword: Boolean(password),
  local: isThisComputer(server.host),
});

/** A % that does not belong to a code is just a %. */
function decode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
