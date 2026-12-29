import type { ContactVisit, PluginContext } from '@vocator/plugin-kit/server';

import { log } from './store.ts';

/** Keeps every visit in the log, also those that this plugin adds itself. */
export function addVisits({ db, whenContactVisits }: PluginContext) {
  whenContactVisits((visit) =>
    log(db, 'whenContactVisits', { contactId: visit.contactId, detail: describe(visit) }),
  );
}

function describe({ website, at, page, event, plugin }: ContactVisit) {
  const what = page
    ? [page.title, page.address, page.source, page.utm.utm_source]
    : [event?.kind, event?.name, event?.address, JSON.stringify(event?.details)];
  return [website, at.toISOString(), ...what, plugin].filter(Boolean).join(', ');
}

/** A page now, and something that happened an hour ago. Gives whether website tracking is on. */
export async function addTestVisit({ addVisit }: PluginContext, contactId: string) {
  const visit = { contactId, website: 'test-plugin.example.com' };
  const isAdded = await addVisit({
    ...visit,
    page: {
      ...{ address: '/test', title: 'Test page', source: 'example.com' },
      utm: { utm_source: 'test-plugin' },
    },
  });
  await addVisit({
    ...{ ...visit, at: new Date(Date.now() - 60 * 60 * 1000) },
    event: { name: 'Test event', address: '/test', details: { color: 'red' } },
  });
  return isAdded;
}
