import { sql } from 'kysely';

import type { ServerPlugin } from '@vocator/plugin-kit/server';

import { addApiRequests } from './api-requests.ts';
import { badgeInEmail, badgeOnPage } from './badge-block.ts';
import { badgePattern } from './badge-pattern.ts';
import { enoughStep, pointsStep } from './campaign-steps.ts';
import { colorsQuestion } from './colors-question.ts';
import { addContactFields, addForContacts, addRules } from './contact-parts.ts';
import { liveBlock } from './live-block.ts';
import { mailProvider } from './mail-provider.ts';
import { addPlannedLines } from './planned.ts';
import { addRoutes, type Give } from './routes.ts';
import { addPoints, levelOf, log, migrations, pointsOf, readSettings } from './store.ts';
import { addThings } from './things.ts';
import { addVisits } from './visits.ts';

/**
 * Uses everything that a plugin can do, to find out before a release what is broken. It does nothing
 * useful, so look at `examples/hello` for how to make a plugin. `server/src/test-plugin.test.ts`
 * fails when something new for plugins is not in here yet.
 */
const plugin: ServerPlugin = async (vocator) => {
  const { db } = vocator;
  await vocator.migrate(migrations);

  /** Gives points, and says it in the timeline. It gives how many there are now. */
  const give: Give = async (db, contactId, { points, reason, userId, why }) => {
    const now = await addPoints(db, contactId, points, reason);
    await log(db, 'points', { contactId, userId, detail: reason });
    const event = await vocator.addContactEvent(db, {
      ...{ contactId, kind: 'points', userId, why },
      ...{ what: String(points), detail: reason },
    });
    await vocator.giveScorePoints(db, 'points', { contactId, event });
    return now;
  };
  /** The same, and starts the campaigns that begin with it. */
  const giveAndStart: Give = async (db, contactId, given) => {
    const points = await give(db, contactId, given);
    const at = new Date();
    await vocator.startCampaigns(db, 'points', {
      ...{ contactId, once: crypto.randomUUID() },
      values: {
        ...{ reason: given.reason, points, at, day: at.toISOString().slice(0, 10) },
        first: points === given.points,
      },
    });
    return points;
  };

  addRoutes(vocator, giveAndStart);
  addApiRequests(vocator);
  addRules(vocator);
  addForContacts(vocator);
  addVisits(vocator);
  addPlannedLines(vocator);
  addThings(vocator);
  await addContactFields(vocator);

  vocator.addContactAction('points', async (db, { contactIds, userId }) => {
    for (const contactId of contactIds) {
      await giveAndStart(db, contactId, { points: 1, reason: 'List', userId });
    }
  });

  vocator.addEmailBlock('badge', badgeInEmail);
  vocator.addPageBlock('badge', badgeOnPage);
  vocator.addPageBlock('live', liveBlock);
  vocator.addEmailPattern('badge', badgePattern);
  vocator.addMergeValues('test-plugin', async (db, contactId) => {
    const points = await pointsOf(db, contactId);
    return points ? { points: String(points), level: levelOf(points) } : {};
  });

  vocator.addFormQuestion('colors', colorsQuestion);
  vocator.addSpamCheck('word', async ({ answers }) => {
    const { spamWord } = await readSettings(db);
    return Object.values(answers).some((answer) => String(answer).includes(spamWord));
  });
  vocator.addFormAction('points', async (db, { contactId, settings }) => {
    if (contactId) {
      const points = Number.parseInt(settings.points ?? '', 10) || 1;
      await giveAndStart(db, contactId, { points, reason: settings.reason || 'Form' });
    }
  });
  vocator.addFormAction('log', (db, { contactId, form }) =>
    log(db, 'addFormAction', { contactId, detail: form.name }),
  );

  // Empty the log to get the step back.
  const isStepDone = async () =>
    Boolean(
      await db
        .selectFrom('testPluginLog')
        .select('id')
        .where('hook', '=', 'addSetupStep')
        .limit(1)
        .executeTakeFirst(),
    );
  vocator.addSetupStep('try', { done: isStepDone });
  vocator.addServerCheck('step', async () => {
    const fine = await isStepDone();
    return {
      ...{ fine, title: 'Test plugin', titles: { nl: 'Testplugin' } },
      text: fine ? 'Its test step is done.' : 'Its test step is not done yet.',
      texts: { nl: fine ? 'De teststap is klaar.' : 'De teststap is nog niet klaar.' },
    };
  });

  vocator.addCampaignStep('points', pointsStep(give));
  vocator.addCampaignStep('enough', enoughStep);

  vocator.addMailProvider(mailProvider(db));
  vocator.addBinKind('email', {
    async restore(db, id) {
      const email = db.updateTable('testPluginEmails').set({ deletedAt: null });
      await email.where('id', '=', id).execute();
      await log(db, 'addBinKind', { detail: 'restore' });
    },
    async erase(db, id) {
      await db.deleteFrom('testPluginEmails').where('id', '=', id).execute();
      await log(db, 'addBinKind', { detail: 'erase' });
    },
  });
  vocator.holdBackEmails(async (db, { contactId }) => {
    const { rows } = await sql`
      select from contacts where id = ${contactId}
        and fields -> 'test_plugin_hold' = 'true'`.execute(db);
    return rows.length
      ? { text: 'The test plugin holds it back', texts: { nl: 'De testplugin houdt hem tegen' } }
      : undefined;
  });
  // With "test-plugin" in the name of an email.
  vocator.addEmailWarning('name', ({ name }) =>
    name.includes('test-plugin')
      ? {
          text: 'The test plugin has a warning about this email.',
          texts: { nl: 'De testplugin heeft een waarschuwing over deze e-mail.' },
          at: 'subject',
        }
      : undefined,
  );
  vocator.whenEmailSent(({ contactId, name }) =>
    log(db, 'whenEmailSent', { contactId, detail: name }),
  );
  vocator.whenEmailClicked(({ contactId, link, opened }) =>
    log(db, 'whenEmailClicked', { contactId, detail: opened ?? link }),
  );
  vocator.whenEmailBounced(({ contactId, bounce }) =>
    log(db, 'whenEmailBounced', { contactId, detail: bounce?.reason ?? 'spam' }),
  );

  vocator.addDashboardPart('top', {
    dependsOn: ['contacts.view'],
    reach: false,
    load: ({ db, reach }) =>
      db
        .selectFrom('testPluginPoints')
        .innerJoin('contacts', 'contacts.id', 'contactId')
        .select(['contacts.id', 'email', 'points'])
        .where(reach('contacts.view', 'contacts.ownerId'))
        .orderBy('points', 'desc')
        .limit(5)
        .execute(),
  });
  vocator.addDashboardPart('used', {
    load: ({ db, reach }) =>
      db
        .selectFrom('testPluginLog')
        .select(['hook', sql<number>`count(*)::int`.as('times')])
        .where(reach('test-plugin.view', 'testPluginLog.userId'))
        .groupBy('hook')
        .orderBy('hook')
        .execute(),
  });
  // Always there, so nobody can miss that this plugin is on a server where it does not belong.
  vocator.addAttention('installed', {
    async load({ db }) {
      const { lines } = await db
        .selectFrom('testPluginLog')
        .select(sql<number>`count(*)::int`.as('lines'))
        .executeTakeFirstOrThrow();
      return [
        {
          ...{ level: 'warning', icon: 'warning' },
          text: 'The test plugin is installed',
          texts: { nl: 'De testplugin is geïnstalleerd' },
          detail: '{count} lines in its log. Counted: {at}. Remove it with {command}.',
          details: {
            nl: '{count} regels in het logboek. Geteld: {at}. Verwijder hem met {command}.',
          },
          values: {
            ...{ count: lines, at: { at: new Date() } },
            command: { code: 'plugin:remove vocator-plugin-test' },
          },
          ...{ action: 'Open', actions: { nl: 'Openen' }, to: '/plugins/test-plugin' },
        },
      ];
    },
  });
};

export default plugin;
