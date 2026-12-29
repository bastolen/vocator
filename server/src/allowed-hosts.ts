import { z } from 'zod';

import { mostHosts, readHost, writeHost } from './host-names.ts';
import type { Settings } from './settings.ts';

/** Hosts with a comma or a new line between them. */
export const AllowedHosts = z.string().transform((text, context) => {
  const hosts = new Set<string>();
  for (const typed of text.split(/[\n,]/).filter((typed) => typed.trim())) {
    const host = readHost(typed);
    if (host) {
      hosts.add(writeHost(host));
    } else {
      context.addIssue({
        code: 'custom',
        message: 'has to be domains, IP addresses or subnets, such as *.example.com or 10.0.0.0/24',
      });
    }
  }
  if (hosts.size > mostHosts) {
    context.addIssue({ code: 'custom', message: `can have at most ${mostHosts} hosts` });
  }
  return [...hosts];
});

/** The hosts that Vocator may send requests to. Without any, it sends them nowhere. */
export function openAllowedHosts(settings: Settings) {
  const group = settings({
    name: 'allowed-hosts',
    settings: { hosts: { env: 'ALLOWED_HOSTS', rule: AllowedHosts } },
  });
  return { ...group, current: async () => (await group.read())?.hosts ?? [] };
}
