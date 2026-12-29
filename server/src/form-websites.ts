import { z } from 'zod';

import { mostWebsites, readWebsite } from './form-place.ts';
import type { Settings } from './settings.ts';

/** Names of websites with a comma or a new line between them. An empty text is for every website. */
export const FormWebsites = z.string().transform((text, context) => {
  const names = text.split(/[\n,]/).filter((name) => name.trim());
  const websites = new Set<string>();
  for (const name of names) {
    const website = readWebsite(name);
    if (website) {
      websites.add(website);
    } else {
      context.addIssue({ code: 'custom', message: 'has to be websites, such as example.com' });
    }
  }
  if (websites.size > mostWebsites) {
    context.addIssue({ code: 'custom', message: `can have at most ${mostWebsites} websites` });
  }
  return [...websites];
});

/** Which websites may show the forms of this Vocator. Without any, that is every website. */
export function openFormWebsites(settings: Settings) {
  const group = settings({
    name: 'form-websites',
    settings: { websites: { env: 'FORM_WEBSITES', rule: FormWebsites } },
  });
  return { ...group, current: async () => (await group.read())?.websites ?? [] };
}
